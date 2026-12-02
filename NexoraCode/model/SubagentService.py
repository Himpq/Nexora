"""
NexoraCode.model.SubagentService — 子代理会话管理

子代理 = 一个带 metadata.subagent 标记的普通会话，复用 start_task + AgentLoop 完整执行。
本模块只负责「会话层面的编排」，不参与模型调用：

- spawn:            创建子代理会话并启动它的任务
- resolve_child:    按父代理起的名称反查子代理会话 id
- list_children:    列出某父会话下的全部子代理（含已完成的）
- mark_finished:    子代理任务正常跑完后置完成标记
- read_parent_id:   从会话 metadata 读父会话 id（判断自己是不是子代理）

设计约束：
- 只允许一层：子代理会话不能再派发子代理，spawn 入口直接拒绝。
- 权限继承：子会话复制父会话的 permission_mode 与审批模型，不单独设置。
- 模型继承：子会话复制父会话的 model_name。
- 项目继承：子会话复制父会话的 metadata.nexoracode_project，
  system prompt 与路径守卫都依赖它。

命名规则：
父代理用 name 指代子代理，不用记会话 id。name 在同一父会话内唯一，
重名时 spawn 直接报错，避免 resolve_child 产生歧义。
"""

from __future__ import annotations

import time
import uuid

from .ConversationStore import ConversationStore


# 子代理名称长度上限：模型自己起名，限制长度避免脏数据
_NAME_MAX_CHARS = 40
_ROLE_MAX_CHARS = 200
_TASK_MAX_CHARS = 20000


class SubagentError(Exception):
    """子代理编排失败（参数非法 / 层级越界 / 找不到目标）。"""


def _clean_text(value: object, max_chars: int) -> str:
    text = str(value or "").strip()

    return text[:max_chars]


def read_parent_id(conversation: dict | None) -> str:
    """从会话 metadata 读父会话 id；不是子代理会话时返回空串。"""

    if not isinstance(conversation, dict):
        return ""

    metadata = conversation.get("metadata")

    if not isinstance(metadata, dict):
        return ""

    subagent = metadata.get("subagent")

    if not isinstance(subagent, dict):
        return ""

    return str(subagent.get("parent_conversation_id") or "").strip()


def read_subagent_meta(conversation: dict | None) -> dict:
    """读子代理归属信息；不是子代理会话时返回空字典。"""

    if not isinstance(conversation, dict):
        return {}

    metadata = conversation.get("metadata")

    if not isinstance(metadata, dict):
        return {}

    subagent = metadata.get("subagent")

    return dict(subagent) if isinstance(subagent, dict) else {}


class SubagentService:
    """子代理会话的创建、查找与完成标记。"""

    def __init__(self, store: ConversationStore | None = None):
        self.store = store or ConversationStore()

    def list_children(self, parent_conversation_id: str) -> list[dict]:
        """列出该父会话下的全部子代理（含已完成的），按更新时间倒序。

        直接扫会话索引的 metadata，不读会话正文：列表只需要名称与状态。
        """

        parent_id = str(parent_conversation_id or "").strip()

        if not parent_id:
            return []

        children = []

        for item in self.store.list():
            metadata = item.get("metadata")

            if not isinstance(metadata, dict):
                continue

            subagent = metadata.get("subagent")

            if not isinstance(subagent, dict):
                continue

            if str(subagent.get("parent_conversation_id") or "").strip() != parent_id:
                continue

            children.append({
                "conversation_id": str(item.get("conversation_id") or ""),
                "name": str(subagent.get("name") or "").strip() or str(item.get("title") or ""),
                "role": str(subagent.get("role") or "").strip(),
                "finished": subagent.get("finished") is True,
                "updated_at": item.get("updated_at"),
            })

        children.sort(key=lambda row: str(row.get("updated_at") or ""), reverse=True)

        return children

    def resolve_child(self, parent_conversation_id: str, name: str) -> str:
        """按父代理起的名称反查子代理会话 id。

        找不到时抛 SubagentError，并把该父会话下已有的名称列出来，
        让模型自己纠正，而不是让它猜。
        """

        target = _clean_text(name, _NAME_MAX_CHARS)

        if not target:
            raise SubagentError("子代理名称不能为空")

        children = self.list_children(parent_conversation_id)
        matched = [row for row in children if row["name"] == target]

        if len(matched) == 1:
            return matched[0]["conversation_id"]

        available = "、".join(row["name"] for row in children) or "（无）"

        if not matched:
            raise SubagentError(f"找不到名为「{target}」的子代理。当前可用：{available}")

        raise SubagentError(f"名称「{target}」对应多个子代理，无法确定目标。当前可用：{available}")

    def spawn(
        self,
        *,
        parent_conversation_id: str,
        name: str,
        role: str,
        task: str,
        start_task,
    ) -> dict:
        """创建子代理会话并启动它的任务，返回 {conversation_id, name}。

        start_task 由调用方注入（TaskService.start_task），避免本模块反向依赖路由层。
        """

        parent_id = str(parent_conversation_id or "").strip()

        if not parent_id:
            raise SubagentError("缺少父会话，无法派发子代理")

        parent = self.store.get(parent_id)

        if parent is None:
            raise SubagentError("父会话不存在，无法派发子代理")

        # 只允许一层：父会话本身已是子代理时直接拒绝
        if read_parent_id(parent):
            raise SubagentError("子代理不能再派发子代理，请把该任务并入自己的执行流程")

        clean_name = _clean_text(name, _NAME_MAX_CHARS)
        clean_role = _clean_text(role, _ROLE_MAX_CHARS)
        clean_task = _clean_text(task, _TASK_MAX_CHARS)

        if not clean_name:
            raise SubagentError("子代理名称不能为空")

        if not clean_task:
            raise SubagentError("子代理任务内容不能为空")

        # 名称在同一父会话内必须唯一：resolve_child 靠名称定位，重名会让后续消息发错人
        existing = self.list_children(parent_id)

        if any(row["name"] == clean_name for row in existing):
            available = "、".join(row["name"] for row in existing)

            raise SubagentError(f"名称「{clean_name}」已被占用，请换一个名称。当前已有：{available}")

        parent_metadata = parent.get("metadata") if isinstance(parent.get("metadata"), dict) else {}
        parent_settings = self.store.get_settings(parent_id)

        # 项目根必须继承：system prompt 的项目路径段与路径守卫都读它
        child_metadata = {
            "subagent": {
                "parent_conversation_id": parent_id,
                "name": clean_name,
                "role": clean_role,
                "created_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
                "finished": False,
            },
        }

        if isinstance(parent_metadata.get("nexoracode_project"), dict):
            child_metadata["nexoracode_project"] = dict(parent_metadata["nexoracode_project"])

        child = self.store.create(clean_name, child_metadata)
        child_id = str(child.get("conversation_id") or "")

        # 权限与模型都继承父会话，子代理不单独配置
        self.store.save_settings(child_id, {
            "model_name": str(parent_settings.get("model_name") or "").strip(),
            "permission_mode": str(parent_settings.get("permission_mode") or "").strip(),
            "approval_model_id": str(parent_settings.get("approval_model_id") or "").strip(),
        })

        start_task({
            "request_id": uuid.uuid4().hex,
            "conversation_id": child_id,
            "message": clean_task,
        })

        return {"conversation_id": child_id, "name": clean_name}

    def mark_finished(self, conversation_id: str) -> None:
        """子代理任务正常跑完后置完成标记，前端据此停止轮询并显示「已完成」。"""

        cid = str(conversation_id or "").strip()

        if not cid:
            return

        conversation = self.store.get(cid)

        if conversation is None:
            return

        subagent = read_subagent_meta(conversation)

        if not subagent:
            return

        subagent["finished"] = True
        subagent["finished_at"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        self.store.update_metadata(cid, {"subagent": subagent})

    def is_running(self, conversation_id: str) -> bool:
        """该会话当前是否有运行中的任务（用于决定要不要触发新一轮）。"""

        from .StreamRuntime import list_sessions

        cid = str(conversation_id or "").strip()

        if not cid:
            return False

        return any(
            row.get("status") in {"running", "cancelling"}
            for row in list_sessions(conversation_ids=[cid])
        )
