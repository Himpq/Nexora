"""
NexoraCode.core.local_files — 本地图片读取与剪贴板临时落盘

聊天界面在 iframe 内，附件是 type=local_file 的磁盘路径，浏览器无法直接
把绝对路径塞进 <img src>。这里提供两个能力：

- GET  /nc/api/local-image?path=...   按路径读出本地图片字节，供缩略图/大图渲染
- POST /nc/api/paste-image            剪贴板图片 Blob 落盘到 data/paste/，返回路径

两个接口都走 PathGuard 准入：只放行 allowed_dirs / 项目根 / 会话临时授权内的路径，
敏感路径一律拒绝，不做任何兜底放行。
"""

from __future__ import annotations

import mimetypes
import uuid
from pathlib import Path

from flask import Response, jsonify, request

from core.config import get_app_root
from local.PathGuard import build_permission_required, is_sensitive_path, resolve_allowed_path


# 只允许图片类型：这两个接口专供图片预览与粘贴，不接受任意文件读取。
IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"}

# 剪贴板图片落盘目录，与会话数据同级，随 data/ 一起清理。
PASTE_DIR_NAME = "paste"


def paste_dir() -> Path:
    """剪贴板图片目录，不存在时创建。"""

    target = get_app_root() / "data" / PASTE_DIR_NAME
    target.mkdir(parents=True, exist_ok=True)

    return target


def _image_mime(path: Path) -> str:
    mime, _ = mimetypes.guess_type(str(path))

    if mime and mime.startswith("image/"):
        return mime

    return "application/octet-stream"


def _is_inside_paste_dir(path: Path) -> bool:
    """判断路径是否落在剪贴板目录内。该目录由应用自己写入，无需用户授权。"""

    try:
        path.relative_to(paste_dir().resolve())
        return True
    except ValueError:
        return False


def _resolve_image_path(raw_path: str) -> tuple[Path | None, Response | None]:
    """
    校验并解析图片路径。

    返回 (路径, None) 表示通过；返回 (None, 响应) 表示应当直接返回该错误响应。
    """

    text = str(raw_path or "").strip()

    if not text:
        return None, (jsonify({"success": False, "message": "path is required"}), 400)

    try:
        resolved = Path(text).resolve()
    except Exception as exc:
        return None, (jsonify({"success": False, "message": f"invalid path: {exc}"}), 400)

    # data/paste 是应用自己写入的剪贴板目录，属于可信根，不走用户授权。
    if not _is_inside_paste_dir(resolved):
        _, error = resolve_allowed_path(text, context=None, access="read")

        if error:
            # 敏感路径与越权路径都走统一的 permission_required 结构，前端据此提示。
            return None, (jsonify(build_permission_required(text, operation="read", sensitive=is_sensitive_path(resolved))), 403)

    if resolved.suffix.lower() not in IMAGE_SUFFIXES:
        return None, (jsonify({"success": False, "message": "unsupported image type"}), 415)

    if not resolved.is_file():
        return None, (jsonify({"success": False, "message": "file not found"}), 404)

    return resolved, None


def register_local_file_routes(app) -> None:
    """把本地图片相关路由挂到 Flask app 上。"""

    @app.route("/nc/api/local-image", methods=["GET"])
    def nc_local_image():
        """按磁盘路径返回图片字节，供聊天附件缩略图与大图预览使用。"""

        resolved, error_response = _resolve_image_path(request.args.get("path", ""))

        if error_response is not None:
            return error_response

        try:
            data = resolved.read_bytes()
        except Exception as exc:
            return jsonify({"success": False, "message": f"read failed: {exc}"}), 500

        resp = Response(data, status=200, mimetype=_image_mime(resolved))
        # 路径内容可能被外部修改，用 no-store 保证每次都是最新内容。
        resp.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        return resp

    @app.route("/nc/api/paste-image", methods=["POST"])
    def nc_paste_image():
        """
        接收剪贴板图片并落盘。

        剪贴板里的图片是内存 Blob，没有磁盘路径，无法作为 local_file 附件，
        因此先写入 data/paste/，之后与拖入文件走同一套 local_file 渲染链路。
        """

        upload = request.files.get("file")

        if upload is None:
            return jsonify({"success": False, "message": "file is required"}), 400

        original_name = str(upload.filename or "").strip()
        suffix = Path(original_name).suffix.lower()

        if suffix not in IMAGE_SUFFIXES:
            return jsonify({"success": False, "message": "unsupported image type"}), 415

        target = paste_dir() / f"{uuid.uuid4().hex}{suffix}"

        try:
            upload.save(str(target))
        except Exception as exc:
            return jsonify({"success": False, "message": f"save failed: {exc}"}), 500

        return jsonify({
            "success": True,
            "path": str(target),
            "name": original_name or target.name,
            "size": target.stat().st_size,
        })
