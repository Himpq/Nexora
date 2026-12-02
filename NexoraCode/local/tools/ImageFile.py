"""
NexoraCode.local.tools.ImageFile — 本地图片文件识别

文件读取工具不能把图片按文本解码：这里只用文件头魔数判断是否为图片，
并计算整文件 sha256 作为版本锁。图片的缩放、编码与模型输入见
model/ImageInputs.py，工具层不保存 base64。
"""

from __future__ import annotations

import hashlib
from pathlib import Path


# 魔数足够强、不需要扩展名配合的格式。
_IMAGE_SIGNATURES = (
    (b"\x89PNG\r\n\x1a\n", "image/png"),
    (b"\xff\xd8\xff", "image/jpeg"),
    (b"GIF87a", "image/gif"),
    (b"GIF89a", "image/gif"),
)

# BMP/TIFF 的魔数较短或容易与文本撞车，必须同时匹配扩展名。
_EXTENSION_GATED_SIGNATURES = (
    (b"BM", "image/bmp", {".bmp", ".dib"}),
    (b"II*\x00", "image/tiff", {".tif", ".tiff"}),
    (b"MM\x00*", "image/tiff", {".tif", ".tiff"}),
)


def detect_image_mime(path: Path) -> str:
    """按文件头识别图片 MIME；不是图片返回空串。

    只做识别，不验证图片能否完整解码。编码失败由 model/ImageInputs.py
    在真正准备模型输入时抛错，工具结果会明确带回该错误。
    """

    try:
        with path.open("rb") as file_obj:
            head = file_obj.read(16)
    except OSError:
        return ""

    for signature, mime in _IMAGE_SIGNATURES:
        if head.startswith(signature):
            return mime

    if len(head) >= 12 and head.startswith(b"RIFF") and head[8:12] == b"WEBP":
        return "image/webp"

    suffix = path.suffix.lower()

    for signature, mime, suffixes in _EXTENSION_GATED_SIGNATURES:
        if suffix in suffixes and head.startswith(signature):
            return mime

    return ""


def sha256_file(path: Path) -> str:
    """流式计算整文件 sha256，避免把大图片一次性读进内存。"""

    digest = hashlib.sha256()

    with path.open("rb") as file_obj:
        while True:
            chunk = file_obj.read(1024 * 1024)

            if not chunk:
                break

            digest.update(chunk)

    return digest.hexdigest()
