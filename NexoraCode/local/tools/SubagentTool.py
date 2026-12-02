"""
NexoraCode.local.tools.SubagentTool — 子代理编排工具

四个工具，按方向拆开而不是靠参数区分，避免模型用错：

- local_subagent_start          父代理派发子代理（create + 启动任务）
- local_subagent_status         查询子代理当前进度（只读）
- local_subagent_send_to_child  父代理给子代理发消息（子代理已结束则启用新一轮）
- local_subagent_send_to_parent 子代理给父代理发消息（父代理下一轮可见）

命名约定：
父代理用自己起的 name 指代子代理，不需要记会话 id。
工具结果里会带 conversation_id，前端据此把工具行与子代理面板绑定。

写入方向说明：
- 发给子代理：直接 append 到子会话历史。子代理若正在跑，它下一轮会读到；
  若已结束，调 start_task 启用新一轮。
- 发给父代理：直接 append 到父会话历史。父代理若正在 loop，随下一轮可见；
  若已结束，只落盘不触发（父代理的下一轮由用户发起）。
"""

from __future__ import annotations

import time
import uuid

from ..Tool import LocalTool, ToolContext


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def _start_task(body: dict) -> dict:
    """延迟导入任务入口：避免工具模块在导入期就拉起路由依赖。"""

    from model.TaskService import start_task

    return start_task(body)


class SubagentToolBase(LocalTool):
    """子代理工具的公共部分：服务实例与父会话解析。"""

    def service(self):
        from model.SubagentService import SubagentService

        return SubagentService()

    def require_conversation(self, context: ToolContext) -> str:
        """工具必须在某个会话内执行，否则无法确定父/子关系。"""

        cid = str(context.conversation_id or "").strip()

        if not cid:
            raise ValueError("当前不在会话内，无法操作子代理")

        return cid


class SubagentStartTool(SubagentToolBase):
    name = "local_subagent_start"
    description = (
        "派发一个子代理去独立完成一项任务。子代理是完整执行的独立会话，拥有与你相同的项目路径、"
        "模型与权限模式，会自己调用工具直到给出结论。派发后立刻返回，不会等待它完成；"
        "之后用 local_subagent_status 查看进度。名称由你自己起，同一会话内不能重名。"
        "子代理不能再派发子代理。"
    )
    parameters = {
        "type": "object",
        "properties": {
            "name": {
                "type": "string",
                "description": "子代理名称，你自己起，用于后续引用。例如「依赖梳理」「写入链路追踪」。",
            },
            "role": {
                "type": "string",
                "description": "一句话说明这个子代理负责什么，会显示在进度面板上。",
            },
            "task": {
                "type": "string",
                "description": "交给子代理执行的完整任务描述。它看不到你与用户的对话，任务要写清楚背景与目标。",
            },
        },
        "required": ["name", "task"],
    }
    permission_operation = "write"

    def run(self, args: dict, context: ToolContext) -> dict:
        from model.SubagentService import SubagentError

        try:
            parent_id = self.require_conversation(context)
            result = self.service().spawn(
                parent_conversation_id=parent_id,
                name=str(args.get("name") or ""),
                role=str(args.get("role") or ""),
                task=str(args.get("task") or ""),
                start_task=_start_task,
            )
        except (SubagentError, ValueError) as error:
            return {"success": False, "error": str(error)}

        # 直接返回业务字段：ToolExecutor 会统一包成 {"success": True, "result": <这里>}，
        # 再套一层 success/result 会让前端与模型看到双层结构。
        return {
            "conversation_id": result["conversation_id"],
            "name": result["name"],
            "message": f"子代理「{result['name']}」已派发并开始执行。",
        }


class SubagentStatusTool(SubagentToolBase):
    name = "local_subagent_status"
    description = (
        "查询子代理的当前进度。不传 name 时列出当前会话下全部子代理（含已完成的）；"
        "传 name 时返回该子代理的状态与最近几条消息摘要。"
    )
    parameters = {
        "type": "object",
        "properties": {
            "name": {
                "type": "string",
                "description": "子代理名称。省略则列出全部子代理。",
            },
        },
        "required": [],
    }
    permission_operation = "read"

    def run(self, args: dict, context: ToolContext) -> dict:
        from model.SubagentService import SubagentError

        try:
            parent_id = self.require_conversation(context)
            service = self.service()
            name = str(args.get("name") or "").strip()

            if not name:
                # 与派发工具一致：直接返回业务字段，ToolExecutor 统一包 success/result
                return {"children": service.list_children(parent_id)}

            child_id = service.resolve_child(parent_id, name)
        except (SubagentError, ValueError) as error:
            return {"success": False, "error": str(error)}

        conversation = service.store.get(child_id) or {}
        messages = conversation.get("messages") if isinstance(conversation.get("messages"), list) else []

        return {
            "conversation_id": child_id,
            "name": name,
            "running": service.is_running(child_id),
            "finished": bool(conversation.get("metadata", {}).get("subagent", {}).get("finished")),
            "message_count": len(messages),
            "recent": _recent_messages(messages),
        }


class SubagentSendToChildTool(SubagentToolBase):
    name = "local_subagent_send_to_child"
    description = (
        "给指定子代理发一条消息。子代理正在执行时会读到这条消息并据此调整；"
        "子代理已经结束时，这条消息会启用它的新一轮执行。用于补充要求、纠正方向或要求提权。"
    )
    parameters = {
        "type": "object",
        "properties": {
            "name": {
                "type": "string",
                "description": "子代理名称。",
            },
            "message": {
                "type": "string",
                "description": "要发给子代理的内容。",
            },
        },
        "required": ["name", "message"],
    }
    permission_operation = "write"

    def run(self, args: dict, context: ToolContext) -> dict:
        from model.SubagentService import SubagentError

        text = str(args.get("message") or "").strip()

        if not text:
            return {"success": False, "error": "消息内容不能为空"}

        try:
            parent_id = self.require_conversation(context)
            service = self.service()
            child_id = service.resolve_child(parent_id, str(args.get("name") or ""))
        except (SubagentError, ValueError) as error:
            return {"success": False, "error": str(error)}

        service.store.append_message(child_id, {
            "role": "user",
            "content": text,
            "timestamp": _now(),
            "metadata": {"from_parent": True},
        })

        # 子代理已结束才启用新一轮；正在跑时它下一轮会自然读到这条消息
        triggered = False

        if not service.is_running(child_id):
            _start_task({
                "request_id": uuid.uuid4().hex,
                "conversation_id": child_id,
                "message": text,
                "skip_user_message": True,
            })
            triggered = True

        return {
            "conversation_id": child_id,
            "name": str(args.get("name") or "").strip(),
            "triggered": triggered,
            "message": "已发送，子代理已启用新一轮执行。" if triggered else "已发送，子代理会在下一轮读到。",
        }


class SubagentSendToParentTool(SubagentToolBase):
    name = "local_subagent_send_to_parent"
    description = (
        "作为子代理，向派发你的父代理汇报进度、提问或申请权限。"
        "父代理正在执行时会读到这条消息；已经结束时只落盘，等它下次执行时可见。"
        "只能在子代理会话内调用。"
    )
    parameters = {
        "type": "object",
        "properties": {
            "message": {
                "type": "string",
                "description": "要汇报或询问的内容。",
            },
        },
        "required": ["message"],
    }
    permission_operation = "write"

    def run(self, args: dict, context: ToolContext) -> dict:
        from model.SubagentService import read_parent_id

        text = str(args.get("message") or "").strip()

        if not text:
            return {"success": False, "error": "消息内容不能为空"}

        try:
            child_id = self.require_conversation(context)
        except ValueError as error:
            return {"success": False, "error": str(error)}

        service = self.service()
        child = service.store.get(child_id) or {}
        parent_id = read_parent_id(child)

        if not parent_id:
            return {"success": False, "error": "当前会话不是子代理，没有可汇报的父代理"}

        service.store.append_message(parent_id, {
            "role": "user",
            "content": text,
            "timestamp": _now(),
            "metadata": {
                "from_subagent": True,
                "subagent_conversation_id": child_id,
            },
        })

        return {
            "parent_conversation_id": parent_id,
            "running": service.is_running(parent_id),
            "message": "已发送给父代理。",
        }


def _recent_messages(messages: list, limit: int = 3) -> list[dict]:
    """取最近几条有实质内容的消息，压成短摘要给模型看。

    只取 user 与 assistant 的正文：工具结果动辄上千字符的目录列表，
    塞进上下文既占 token 又看不出子代理的进展。
    """

    rows = []

    for message in reversed(messages):
        if len(rows) >= limit:
            break

        if not isinstance(message, dict):
            continue

        if str(message.get("role") or "") not in {"user", "assistant"}:
            continue

        content = str(message.get("content") or "").strip()

        if not content:
            continue

        rows.append({
            "role": str(message.get("role") or ""),
            "content": content[:400],
        })

    rows.reverse()

    return rows
