"""
NexoraCode.model.Present — 工具结果 Markdown 呈现

把本地工具返回的结构化 dict（目录列表 / 代码扫描 / 文件读取 / 文件修改 / 搜索匹配 / 命令输出）
渲染为简洁的 Markdown 文本喂给模型，替代整段 JSON dump（opencode 风格）。

输出格式与云端 ToolResultPresenter 对齐（## 标题 + - Field: 值），
前端 tool-usage 卡片据此解析标题 / File / Lines / Mode 等字段做折叠与 diff 统计展示。

对外提供：
- present_tool_result(detail): 任意工具结果 → Markdown 文本
"""

from __future__ import annotations

import json
import os
from typing import Any


# code_scan 符号地图单次呈现的符号行上限，超出部分折叠为省略提示。
CODE_SCAN_SYMBOL_LINE_LIMIT = 800
# file_read 正文单次呈现上限（与云端 Presenter._fenced_text limit 一致）。
FILE_READ_CONTENT_LIMIT = 12000
# patch diff 呈现上限。
PATCH_DIFF_LIMIT = 12000
# 搜索命中单次呈现条数上限（与云端 Presenter 的 matches[:50] 一致）。
MATCH_RESULT_LIMIT = 50


def present_tool_result(detail: Any) -> str:
    """把工具结果转成简洁 Markdown；未知结构回退为精简字段渲染。"""
    if isinstance(detail, str):
        return detail

    if detail is None:
        return ""

    if not isinstance(detail, dict):
        return _compact_scalar(detail)

    entries = detail.get("entries")

    if isinstance(entries, list):
        return _present_entries(entries, detail)

    # code_scan 的 files 是「文件 → 符号列表」结构；非空列表要求首项带 symbols 才判定，
    # 空列表靠 scanned_files/root 字段识别，避免误伤其他恰好返回 files 字段的工具。
    files = detail.get("files")
    is_code_scan = isinstance(files, list) and (
        (
            bool(files)
            and isinstance(files[0], dict)
            and isinstance(files[0].get("symbols"), list)
        )
        or (
            not files
            and ("scanned_files" in detail or "root" in detail)
        )
    )

    if is_code_scan:
        return _present_code_scan(files, detail)

    matches = detail.get("matches")

    if isinstance(matches, list):
        return _present_matches(matches, detail)

    # 图片读取只返回元信息，二进制由 model/ImageInputs 负责，绝不写进工具文本。
    if str(detail.get("content_type") or "").strip().lower() == "image":
        return _present_image_read(detail)

    # 文件读取 / 文件修改走云端同款结构化呈现（前端依赖 ## 标题与 - Field 解析）。
    if _is_file_read_detail(detail):
        return _present_file_read(detail)

    if _is_file_patch_detail(detail):
        return _present_file_patch(detail)

    if _is_file_probe_detail(detail):
        return _present_file_probe(detail)

    # 浏览器工具：脚本返回值与页面操作信息要单独呈现，
    # 否则 _present_fields 会跳过 result/dom 等嵌套结构，前端只剩 page_id。
    if _is_browser_detail(detail):
        return _present_browser(detail)

    # 命令执行走云端同款结构（前端按 ## Shell Command 标题解析 exit/command 摘要）。
    if detail.get("stdout") is not None or detail.get("stderr") is not None or detail.get("returncode") is not None:
        return _present_shell_exec(detail)

    # 子代理派发结果：前端要从结果里解析 conversation_id 绑定进度面板，
    # 必须输出 JSON，不能走 _present_fields 的 key: value 文本行。
    if _is_subagent_detail(detail):
        return json.dumps(detail, ensure_ascii=False)

    # 子代理列表/状态：children 与 recent 都是嵌套结构，_present_fields 会整体跳过，
    # 模型只能看到 running/message_count 这类标量，等于拿不到子代理清单。
    if _is_subagent_list_detail(detail):
        return json.dumps(detail, ensure_ascii=False)

    return _present_fields(detail)


def _is_subagent_detail(detail: dict) -> bool:
    """子代理派发结果判定：带 conversation_id 且同时有 name（区别于其他工具的会话字段）。"""
    return bool(
        str(detail.get("conversation_id") or "").strip()
        and str(detail.get("name") or "").strip()
    )


def _is_subagent_list_detail(detail: dict) -> bool:
    """子代理列表/状态判定：带 children 列表，或带 recent 列表。"""
    return isinstance(detail.get("children"), list) or isinstance(detail.get("recent"), list)


def _is_file_read_detail(detail: dict) -> bool:
    """file_read 判定：带 content + 文件元信息（sha256 / total_chars / mode 至少其一）。"""
    content = detail.get("content")

    if not isinstance(content, str):
        return False

    return bool(
        detail.get("sha256")
        or detail.get("total_chars") is not None
        or detail.get("mode")
        or detail.get("path")
    )


def _is_file_patch_detail(detail: dict) -> bool:
    """file_patch 判定：带 patch / edits 或 preview_id / confirm_preview_id 相关字段。"""
    return bool(
        detail.get("preview_id")
        or detail.get("confirmed_preview_id")
        or detail.get("requires_confirm") is not None
        or detail.get("dry_run") is not None
        or detail.get("changed") is not None
        or detail.get("old_sha256")
        or detail.get("new_sha256")
        or detail.get("diff") is not None
    )


def _is_file_probe_detail(detail: dict) -> bool:
    """file_probe 判定：带 readable/writable + 文件元信息，无 content。"""
    return bool(
        detail.get("readable") is not None
        and detail.get("writable") is not None
        and detail.get("path")
    )


def _language_for_path(path: Any) -> str:
    ext = os.path.splitext(str(path or ""))[1].lower()
    mapping = {
        ".py": "python",
        ".js": "javascript",
        ".jsx": "jsx",
        ".ts": "typescript",
        ".tsx": "tsx",
        ".json": "json",
        ".md": "markdown",
        ".html": "html",
        ".css": "css",
        ".xml": "xml",
        ".yaml": "yaml",
        ".yml": "yaml",
        ".toml": "toml",
        ".ps1": "powershell",
        ".sh": "bash",
        ".bat": "bat",
        ".sql": "sql",
    }
    return mapping.get(ext, "text")


def _clip(text: Any, limit: int = 12000) -> str:
    value = str(text or "")

    if len(value) <= limit:
        return value

    head = max(0, int(limit * 0.65))
    tail = max(0, limit - head)
    omitted = len(value) - head - tail

    return (
        value[:head]
        + f"\n\n...[omitted {omitted} chars]...\n\n"
        + value[-tail:]
    )


def _fenced_text(text: Any, language: str = "text", limit: int = 12000) -> str:
    content = _clip(text, limit=limit)
    fence = "```"

    if "```" in content:
        fence = "````"

    lang = str(language or "text").strip()
    return f"{fence}{lang}\n{content}\n{fence}"


def _short_hash(value: Any) -> str:
    text = str(value or "").strip()

    if len(text) <= 16:
        return text

    return f"{text[:12]}...{text[-8:]}"


def _as_bool_text(value: Any) -> str:
    return "yes" if bool(value) else "no"


def _extract_file_label(detail: dict) -> str:
    return str(detail.get("path") or detail.get("file") or "(unknown)")


def _present_image_read(detail: dict) -> str:
    """图片读取结果：只呈现元信息，正文由独立的 user 图片消息承载。"""

    success = detail.get("success", True) is not False and not detail.get("error")
    file_label = _extract_file_label(detail)
    lines = [
        "## Image Read" if success else "## Image Read Failed",
        "",
        f"- File: `{file_label}`",
    ]

    if detail.get("mime"):
        lines.append(f"- MIME: `{detail.get('mime')}`")

    if detail.get("size") is not None:
        lines.append(f"- Size: {detail.get('size')} bytes")

    width = detail.get("width")
    height = detail.get("height")

    if width is not None and height is not None:
        lines.append(f"- Dimensions: {width} x {height}")

    if detail.get("sha256"):
        lines.append(f"- SHA256: `{detail.get('sha256')}`")

    if detail.get("image_attached"):
        lines.append("- Image Input: attached")

    if detail.get("message"):
        lines.append(f"- Note: {detail.get('message')}")

    if not success:
        lines.extend([
            "",
            f"- Reason: {detail.get('message') or detail.get('error') or 'unknown error'}",
        ])

    return "\n".join(lines).strip()


def _present_file_read(detail: dict) -> str:
    """云端 _render_file_read 同款：标题 + 元信息 + 截断正文，前端据此解析。"""
    success = detail.get("success", True) is not False and not detail.get("error")
    file_label = _extract_file_label(detail)
    lines = [
        "## File Read" if success else "## File Read Failed",
        "",
        f"- File: `{file_label}`",
    ]

    if detail.get("mode"):
        lines.append(f"- Mode: `{detail.get('mode')}`")

    if detail.get("sha256"):
        lines.append(f"- SHA256: `{str(detail.get('sha256') or '').strip()}`")

    if detail.get("size") is not None:
        lines.append(f"- Size: {detail.get('size')} bytes")

    if detail.get("total_chars") is not None:
        lines.append(f"- Total Chars: {detail.get('total_chars')}")

    if detail.get("returned_chars") is not None:
        lines.append(f"- Returned Chars: {detail.get('returned_chars')}")

    if detail.get("returned_line_count") is not None:
        lines.append(f"- Returned Lines: {detail.get('returned_line_count')}")

    slice_obj = detail.get("slice") if isinstance(detail.get("slice"), dict) else {}

    if slice_obj:
        slice_bits = [f"{key}={value}" for key, value in slice_obj.items()]
        lines.append(f"- Slice: {', '.join(slice_bits)}")

    if "truncated" in detail:
        lines.append(f"- Truncated: {_as_bool_text(detail.get('truncated'))}")

    if not success:
        lines.extend(["", f"- Reason: {detail.get('message') or detail.get('error') or 'unknown error'}"])
        return "\n".join(lines).strip()

    lines.extend([
        "",
        "### Content",
        "",
        _fenced_text(detail.get("content", ""), language=_language_for_path(file_label), limit=FILE_READ_CONTENT_LIMIT),
    ])
    return "\n".join(lines).strip()


def _is_browser_detail(detail: dict) -> bool:
    """浏览器工具判定：带 page_id，且带页面快照特征或错误信息。

    错误返回只有 page_id + error，也要走统一标题，
    否则会落到 _present_fields 输出零散的 key: value 行。
    """
    if detail.get("page_id") is None:
        return False

    return any(
        key in detail
        for key in ("url", "title", "nodes", "content", "result", "dom", "error")
    )


def _present_browser(detail: dict) -> str:
    """浏览器工具结果：页面信息 + 脚本返回值 + 操作后快照。

    脚本返回值是 browser_page_eval 的核心产出，必须完整呈现；
    页面快照只给标题/URL/节点数摘要，避免整段 DOM 文本淹没返回值。
    """
    page_id = detail.get("page_id")
    has_error = bool(detail.get("error"))
    snapshot = detail.get("dom") if isinstance(detail.get("dom"), dict) else detail
    title = str(snapshot.get("title") or "").strip()
    url = str(snapshot.get("url") or "").strip()
    nodes = snapshot.get("nodes")
    lines = [
        "## Browser Page Failed" if has_error else "## Browser Page Completed",
        "",
        f"- Page ID: `{page_id}`",
    ]

    if title:
        lines.append(f"- Title: {title}")

    if url:
        lines.append(f"- URL: `{url}`")

    if isinstance(nodes, list):
        lines.append(f"- Nodes: {len(nodes)}")

    if has_error:
        lines.extend(["", f"- Reason: {detail.get('error')}"])
        return "\n".join(lines).strip()

    # 脚本返回值：字符串原样，其余结构走 JSON，前端按脚本输出块渲染。
    if "result" in detail:
        lines.extend(["", "### Script Result", ""])
        lines.append(_fenced_script_result(detail.get("result")))

    return "\n".join(lines).strip()


def _fenced_script_result(value: Any) -> str:
    """脚本返回值转代码围栏：字符串直接放，其余 JSON 化。"""
    if isinstance(value, str):
        text = value
    else:
        text = json.dumps(value, ensure_ascii=False, indent=2)

    if not text.strip():
        return "```text\n(empty)\n```"

    limit = 8000

    if len(text) > limit:
        text = f"{text[:limit]}...(共 {len(text)} 字符，已截断)"

    return f"```json\n{text}\n```" if not isinstance(value, str) else f"```text\n{text}\n```"


def _present_file_patch(detail: dict) -> str:
    """云端 _render_file_patch 同款：标题 + 元信息 + diff，前端据此渲染修改统计。"""
    success = detail.get("success", True) is not False and not detail.get("error")
    changed = bool(detail.get("changed", False))
    file_label = str(detail.get("path") or detail.get("file") or "(unknown)")
    success_title = "## File Patch Preview" if detail.get("dry_run") else "## File Modified Success"
    lines = [
        success_title if success else "## File Modify Failed",
        "",
        f"- File: `{file_label}`",
        f"- Changed: {_as_bool_text(changed)}",
    ]

    if detail.get("dry_run") is not None:
        lines.append(f"- Dry Run: {_as_bool_text(detail.get('dry_run'))}")

    if detail.get("requires_confirm") is not None:
        lines.append(f"- Requires Confirm: {_as_bool_text(detail.get('requires_confirm'))}")

    if detail.get("preview_id"):
        lines.append(f"- Preview ID: `{detail.get('preview_id')}`")

    if detail.get("confirmed_preview_id"):
        lines.append(f"- Confirmed Preview ID: `{detail.get('confirmed_preview_id')}`")

    if detail.get("mode"):
        lines.append(f"- Mode: `{detail.get('mode')}`")

    if detail.get("edit_count") is not None:
        lines.append(f"- Edits: {detail.get('edit_count')}")

    if detail.get("hunk_count") is not None:
        lines.append(f"- Hunks: {detail.get('hunk_count')}")

    if not detail.get("dry_run") and (
        detail.get("added_lines") is not None or detail.get("removed_lines") is not None
    ):
        lines.append(f"- Lines: +{detail.get('added_lines', 0)} / -{detail.get('removed_lines', 0)}")

    if detail.get("old_sha256") or detail.get("new_sha256"):
        lines.append(
            f"- SHA256: `{_short_hash(detail.get('old_sha256'))}` -> `{_short_hash(detail.get('new_sha256'))}`"
        )

    if not success:
        lines.extend(["", f"- Reason: {detail.get('error') or detail.get('message') or 'unknown error'}"])
        return "\n".join(lines).strip()

    diff_text = detail.get("diff")

    if isinstance(diff_text, str) and diff_text.strip():
        lines.extend([
            "",
            "### Result Diff",
            "",
            _fenced_text(diff_text, language="diff", limit=PATCH_DIFF_LIMIT),
        ])

    return "\n".join(lines).strip()


def _present_file_probe(detail: dict) -> str:
    """云端 _render_local_file_probe 同款：探测文件元信息。"""
    success = detail.get("success", True) is not False and not detail.get("error")
    file_label = str(detail.get("path") or "(unknown)")
    lines = [
        "## Local File Probe" if success else "## Local File Probe Failed",
        "",
        f"- File: `{file_label}`",
    ]

    if detail.get("readable") is not None:
        lines.append(f"- Readable: {_as_bool_text(detail.get('readable'))}")

    if detail.get("writable") is not None:
        lines.append(f"- Writable: {_as_bool_text(detail.get('writable'))}")

    if detail.get("size") is not None:
        lines.append(f"- Size: {detail.get('size')} bytes")

    encoding_hint = detail.get("encoding_hint")

    if encoding_hint:
        lines.append(f"- Encoding Hint: `{encoding_hint}`")

    if detail.get("bom") is not None:
        lines.append(f"- BOM: `{detail.get('bom') or ''}`")

    if detail.get("line_separator"):
        lines.append(f"- Line Separator: `{detail.get('line_separator')}`")

    if detail.get("has_trailing_newline") is not None:
        lines.append(f"- Trailing Newline: {_as_bool_text(detail.get('has_trailing_newline'))}")

    if detail.get("sha256"):
        lines.append(f"- SHA256: `{str(detail.get('sha256') or '').strip()}`")

    if not success:
        lines.extend(["", f"- Reason: {detail.get('message') or detail.get('error') or 'unknown error'}"])
        return "\n".join(lines).strip()

    return "\n".join(lines).strip()


def _present_shell_exec(detail: dict) -> str:
    """云端 _render_shell_exec 同款：标题 + Command/Exit Code + STDOUT/STDERR。"""
    has_error = bool(detail.get("error"))
    returncode = detail.get("returncode")
    success = (not has_error) and (returncode in (0, "0", None))
    lines = [
        "## Shell Command Completed" if success else "## Shell Command Failed",
        "",
    ]

    if detail.get("command"):
        lines.append(f"- Command: `{detail.get('command')}`")

    if detail.get("cwd"):
        lines.append(f"- CWD: `{detail.get('cwd')}`")

    if returncode is not None:
        lines.append(f"- Exit Code: `{returncode}`")

    if has_error:
        lines.extend(["", f"- Reason: {detail.get('error')}"])

    stdout = str(detail.get("stdout") or "")
    stderr = str(detail.get("stderr") or "")

    if stdout:
        lines.extend([
            "",
            "### STDOUT",
            "",
            _fenced_text(stdout, language="text", limit=8000),
        ])

    if stderr:
        lines.extend([
            "",
            "### STDERR",
            "",
            _fenced_text(stderr, language="text", limit=8000),
        ])

    return "\n".join(lines).strip()


def _present_entries(entries: list, detail: dict) -> str:
    lines = []

    for item in entries:
        if not isinstance(item, dict):
            lines.append(f"- {item}")
            continue

        name = str(item.get("name") or "").strip()
        is_dir = str(item.get("type") or "").strip() == "dir"
        size = item.get("size")
        size_text = f" ({size} B)" if isinstance(size, (int, float)) else ""
        lines.append(f"[dir]  {name}" if is_dir else f"- {name}{size_text}")

    header = _build_tree_header(detail)

    if lines:
        body = "\n".join(lines)
        return f"{header}\n\n{body}" if header else body

    empty = _present_empty_entries(detail)

    return f"{header}\n\n{empty}" if header else empty


def _build_tree_header(detail: dict) -> str:
    """local_file_search_tree 的 Markdown 标题头（## File Tree + - Field: 值）。

    仅在该工具的结果结构上生成：entry_count / scanned_entries 是它独有的字段，
    local_file_list 只有 count，不会误命中，保持其原有纯列表输出不变。
    """
    entry_count = detail.get("entry_count")
    scanned = detail.get("scanned_entries")

    if not isinstance(entry_count, int) and not isinstance(scanned, int):
        return ""

    header = ["## File Tree"]
    path = str(detail.get("path") or "").strip()

    if path:
        header.append(f"- Path: `{path}`")

    if isinstance(entry_count, int):
        header.append(f"- Entries: {entry_count}")

    if isinstance(scanned, int):
        header.append(f"- Scanned: {scanned}")

    pattern = str(detail.get("pattern") or "").strip()

    if pattern and pattern != "*":
        header.append(f"- Pattern: {pattern}")

    if detail.get("truncated") is True:
        header.append("- Truncated: yes")

    return "\n".join(header)


def _present_empty_entries(detail: dict) -> str:
    """条目为空时的文案：必须区分「目录真空」和「pattern 过滤后为空」。

    两者对模型是完全不同的信息。说成空目录会让模型认定目录里什么都没有，
    转而去猜并不存在的路径（历史里出现过反复读 Server/resources/Server.py 的情况）。
    """
    pattern = str(detail.get("pattern") or "").strip()
    scanned = detail.get("scanned_entries")

    # 没传 pattern 语义的工具（entries 为空即真的空），保持原样。
    if not pattern:
        return "(空目录)"

    if isinstance(scanned, (int, float)) and scanned > 0:
        return (f"(目录非空：{int(scanned)} 个条目都没有匹配 `{pattern}`；"
                f"去掉 pattern 或放宽它再看)")

    if pattern not in ("*", ""):
        return f"(没有匹配 `{pattern}` 的条目；该范围内未发现其它条目)"

    return "(空目录)"


def _present_code_scan(files: list, detail: dict) -> str:
    """把 local_code_scan 的符号地图渲染为紧凑 Markdown，替代被丢弃的 files 列表。

    输出结构：每个文件一行标题（相对路径 + 语言），下面每行一个符号：
        `type name (line)`，如 `function  _clamp (line 45)`、`method  Class.method (line 12)`。
    符号行超过 CODE_SCAN_SYMBOL_LINE_LIMIT 时折叠为省略提示，避免撑爆上下文。
    """

    root = str(detail.get("root") or "").strip()
    scanned_files = detail.get("scanned_files")
    total_symbols = detail.get("total_symbols")
    truncated = bool(detail.get("truncated"))

    header = ["## Code Scan Map"]

    if root:
        header.append(f"- Root: `{root}`")

    meta_parts = []
    if isinstance(scanned_files, int):
        meta_parts.append(f"Files: {scanned_files}")

    if isinstance(total_symbols, int):
        meta_parts.append(f"Symbols: {total_symbols}")

    if truncated:
        meta_parts.append("Truncated: yes")

    if meta_parts:
        header.append(f"- {' | '.join(meta_parts)}")

    lines: list[str] = []
    shown = 0
    folded_files = 0

    for entry in files:
        if not isinstance(entry, dict):
            continue

        symbols = entry.get("symbols")

        if not isinstance(symbols, list) or not symbols:
            continue

        relative = str(entry.get("file") or "").strip()
        language = str(entry.get("language") or "").strip()
        lines.append("")
        lines.append(f"**{relative}**" + (f" [{language}]" if language else ""))

        for symbol in symbols:
            if not isinstance(symbol, dict):
                continue

            if shown >= CODE_SCAN_SYMBOL_LINE_LIMIT:
                folded_files += 1
                continue

            symbol_type = str(symbol.get("type") or "").strip()
            symbol_name = str(symbol.get("name") or "").strip()
            line_no = symbol.get("line")
            label = symbol_name

            if symbol_type:
                label = f"{symbol_type}  {label}"

            if isinstance(line_no, (int, float)):
                label = f"{label} (line {int(line_no)})"

            lines.append(f"- {label}")
            shown += 1

    if not lines:
        return "\n".join(header) + "\n\n(无符号)"

    if folded_files:
        lines.extend([
            "",
            f"... 剩余 {folded_files} 个符号未显示，请用 local_file_read 按行号分段精读目标位置。",
        ])

    return "\n".join(header + lines)


def _present_matches(matches: list, detail: dict) -> str:
    lines = []

    for match in matches[:MATCH_RESULT_LIMIT]:
        if not isinstance(match, dict):
            lines.append(f"- {match}")
            continue

        path = str(match.get("path") or match.get("file") or "").strip()
        line_number = match.get("line_number") or match.get("line")
        line_text = str(match.get("line") or match.get("line_text") or match.get("text") or "").strip()
        prefix = ""

        if path or line_number:
            prefix = f"{path}:{line_number}"

        # 工具层已按命中点窗口裁剪超长行（压缩产物），此处只补一个可见标记，
        # 让模型知道该行不完整、需要时自行 local_file_read 精读，不再二次截断。
        if match.get("line_truncated") is True:
            line_text = f"{line_text}  [该行过长，已按命中点裁剪，完整内容请用 local_file_read 精读]"

        if prefix:
            lines.append(f"{prefix}  {line_text}" if line_text else prefix)
        else:
            lines.append(line_text or "-")

    if len(matches) > MATCH_RESULT_LIMIT:
        # 命中结果整段进历史且每轮重发，不封顶时一次宽泛搜索就能吃掉整个窗口。
        lines.append(f"... 另有 {len(matches) - MATCH_RESULT_LIMIT} 条匹配未显示 ...")

    result = "\n".join(lines) if lines else "(无匹配)"

    query = str(detail.get("query") or "").strip()
    match_count = detail.get("match_count")

    # 结构化标题头：前端 tool-usage 卡片据此提取 Query/Matches/Files 等字段做折叠摘要，
    # 与 _present_code_scan 的 "## Code Scan Map" 同款做法。
    header = _build_search_header(detail, query, match_count)

    if query and isinstance(match_count, int):
        result = f"query={query} match_count={match_count}\n\n{result}"

    if header:
        return f"{header}\n\n{result}"

    return result


def _build_search_header(detail: dict, query: str, match_count: Any) -> str:
    """搜索类结果的 Markdown 标题头（## Text Search + - Field: 值）。

    `- Field: 值` 行由前端 extractMarkdownField 解析；路径用反引号包裹避免
    Windows 反斜杠被 Markdown 吃掉，前端 cleanExecutionFlowMarkdownValue 会剥掉反引号。
    """
    if not query and not isinstance(match_count, int):
        return ""

    header = ["## Text Search"]

    if query:
        header.append(f"- Query: `{query}`")

    scope = str(detail.get("scope") or "").strip()

    if scope:
        header.append(f"- Scope: {scope}")

    path = str(detail.get("path") or "").strip()

    if path:
        header.append(f"- Path: `{path}`")

    meta_parts = []

    if isinstance(match_count, int):
        header.append(f"- Matches: {match_count}")

    scanned = detail.get("scanned_files")

    if isinstance(scanned, int):
        header.append(f"- Files: {scanned}")

    mode = str(detail.get("mode") or "").strip()

    if mode:
        header.append(f"- Mode: {mode}")

    if detail.get("truncated") is True:
        header.append("- Truncated: yes")

    return "\n".join(header)


def _present_fields(detail: dict) -> str:
    parts = []

    for key, value in detail.items():
        if value is None:
            continue

        # 跳过嵌套结构，避免整段 JSON；上层已有 entries/matches/content/stdout 分支覆盖。
        if isinstance(value, (dict, list)):
            continue

        parts.append(f"{key}: {value}")

    if parts:
        return "\n".join(parts)

    return _compact_scalar(detail)


def _compact_scalar(value: Any) -> str:
    text = str(value)
    limit = 1000

    if len(text) <= limit:
        return text

    return f"{text[:limit]}...(共 {len(text)} 字符，已截断)"
