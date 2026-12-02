"""
NexoraCode.model.LocalAttachments — 本地附件归一化

桌面端拖入/选择的文件带的是真实磁盘路径（local_path），不经过上传，
因此模型需要知道这些路径并用 local_* 工具去读。

本模块只做两件事：
1. 把前端传来的附件条目归一化成落盘 metadata（前端回放展示用）。
2. 生成一条 system 提示，告诉模型本轮用户附了哪些本地文件。
"""

from __future__ import annotations

from typing import Any


MAX_ATTACHMENTS = 64


def normalize_local_attachments(raw_items: Any) -> list[dict]:
    """把附件条目归一化为落盘结构，只保留本地文件条目。"""
    if not isinstance(raw_items, list):
        return []

    rows: list[dict] = []

    for item in raw_items:

        if not isinstance(item, dict):
            continue

        local_path = str(item.get("local_path") or "").strip()

        if not local_path:
            continue

        name = str(item.get("name") or "").strip() or local_path

        rows.append({
            "type": "local_file",
            "name": name,
            "local_path": local_path,
        })

        if len(rows) >= MAX_ATTACHMENTS:
            break

    return rows


def collect_local_attachment_paths(raw_items: Any) -> list[str]:
    """取出本轮附件里的本地路径，按出现顺序去重。"""
    paths: list[str] = []
    seen: set[str] = set()

    for row in normalize_local_attachments(raw_items):
        path = row["local_path"]

        if path in seen:
            continue

        seen.add(path)
        paths.append(path)

    return paths


def build_local_attachment_notice(paths: list[str]) -> str:
    """生成本轮附件提示：告知模型这些文件已由用户附上，需要时用工具读取。

    对齐云端 build_cloud_file_sandbox_paths_prompt 的结构，
    但这里的路径是用户机器上的真实磁盘路径，用 local_* 工具读取。
    提示以 system 消息紧跟在用户消息之后，随历史一起保留，
    后续轮次模型仍能看到用户当时附了哪些文件。
    """
    cleaned = [str(path or "").strip() for path in (paths or []) if str(path or "").strip()]

    if not cleaned:
        return ""

    lines = "\n".join(f"- {path}" for path in cleaned)

    return f"""## 本地文件
用户附带了以下本地文件（已存在的磁盘路径，未经上传）。
需要文件内容时，用 local_file_read / local_file_list / local_text_search 等工具按上述路径读取，不要猜测内容。

图片文件（png/jpg/jpeg/gif/webp/bmp）用 local_file_read 读取后，系统会把原图附到本次模型请求。
如果服务商不支持图片输入，工具结果会原样带回服务商错误；此时不要根据文件名或元数据猜测图片内容。

<LOCAL_FILES>
{lines}
</LOCAL_FILES>"""
