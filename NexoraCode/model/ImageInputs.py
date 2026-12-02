"""
NexoraCode.model.ImageInputs — 本地图片作为模型输入的持久化与材料化

设计约束（直接决定 prompt cache 命中）：
- 会话历史只存图片元信息，不存 base64；请求构建时按元信息重新生成 data URL。
- 同一 path + sha256 + 编码器版本必须生成完全相同的 data URL，否则图片处
  会成为缓存断点，图片之后的整段对话全部失效。
- 图片消息由 ContextManager 固定在工具组之后插入，位置不随轮次漂移。

对外提供：
- LocalImageEncoder: 读取、缩放、编码单张图片
- ImageMaterializer: 按元信息材料化 data URL，带进程内 LRU
- build_tool_image_result: 工具结果 + 待落盘图片元信息
- build_user_message: 把一组图片元信息拼成一条独立 user 消息
"""

from __future__ import annotations

import base64
import hashlib
import io
import threading
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from PIL import Image, ImageOps


# 编码器版本：修改缩放/编码参数时必须递增，让旧缓存自动失效。
IMAGE_ENCODER_VERSION = 1

# 单张图片进入模型前的上限（用户已确认：1568px / 1.5MB）。
MAX_IMAGE_SIDE = 1568
MAX_IMAGE_BYTES = 1536 * 1024

# 当前请求内所有图片的总预算；超出后不再附加，并在图片消息里明确说明。
MAX_IMAGE_BYTES_PER_REQUEST = 8 * 1024 * 1024

# 源文件上限：超过这个体积直接拒绝，避免 Pillow 解码时吃光内存。
MAX_SOURCE_IMAGE_BYTES = 64 * 1024 * 1024

# 进程内 data URL 缓存上限，避免跨轮重复编码同一张大图。
_IMAGE_CACHE_MAX_BYTES = 64 * 1024 * 1024

# 可直接透传的格式：不重新编码，保证截图文字不被二次压缩破坏。
_PASSTHROUGH_FORMATS = {
    "PNG": "image/png",
    "JPEG": "image/jpeg",
    "WEBP": "image/webp",
}

# 需要重编码时依次尝试的 (最长边, JPEG 质量)。
_JPEG_VARIANTS = (
    (MAX_IMAGE_SIDE, 90),
    (1280, 85),
    (1024, 80),
)


@dataclass(frozen=True)
class ImageAttachment:
    """一张已编码图片：data URL 只存在于进程内，不落盘。"""

    source_path: str
    mime: str
    width: int
    height: int
    size: int
    sha256: str
    name: str
    data_url: str

    def to_metadata(self) -> dict:
        """落盘/请求消息只保留可重建图片的元信息，不含 base64。"""

        return {
            "path": self.source_path,
            "mime": self.mime,
            "width": int(self.width),
            "height": int(self.height),
            "size": int(self.size),
            "sha256": self.sha256,
            "name": self.name,
        }


class LocalImageEncoder:
    """把本地图片编码成模型可接收的 data URL。

    优先透传原始 PNG/JPEG/WebP；需要缩放或格式不支持时才重新编码。
    重新编码固定使用同一组参数，保证同一文件每次生成相同字节。
    """

    def encode(self, path: str, expected_sha256: str = "") -> ImageAttachment:
        image_path = Path(str(path or "").strip())

        if not image_path.is_file():
            raise ValueError(f"图片文件不存在：{image_path}")

        stat_result = image_path.stat()

        if stat_result.st_size > MAX_SOURCE_IMAGE_BYTES:
            raise ValueError(
                f"图片文件过大（{stat_result.st_size} bytes），"
                f"上限 {MAX_SOURCE_IMAGE_BYTES} bytes"
            )

        raw_bytes = image_path.read_bytes()
        sha256_value = hashlib.sha256(raw_bytes).hexdigest()

        if expected_sha256 and sha256_value != expected_sha256:
            raise ValueError("图片文件已修改，请重新调用 local_file_read 读取")

        try:
            with Image.open(io.BytesIO(raw_bytes)) as opened:
                image_format = str(opened.format or "").upper()
                orientation = self._exif_orientation(opened)
                frame_count = int(getattr(opened, "n_frames", 1) or 1)
                transposed = ImageOps.exif_transpose(opened)
                transposed.load()
                width, height = transposed.size

                if self._can_passthrough(
                    image_format,
                    orientation,
                    frame_count,
                    width,
                    height,
                    len(raw_bytes),
                ):
                    mime = _PASSTHROUGH_FORMATS[image_format]

                    return ImageAttachment(
                        source_path=str(image_path),
                        mime=mime,
                        width=width,
                        height=height,
                        size=len(raw_bytes),
                        sha256=sha256_value,
                        name=image_path.name,
                        data_url=_build_data_url(raw_bytes, mime),
                    )

                encoded_bytes, encoded_mime, encoded_width, encoded_height = self._reencode(transposed)
        except Image.DecompressionBombError as exc:
            raise ValueError("图片像素过大，无法安全解码") from exc
        except (OSError, ValueError) as exc:
            raise ValueError(f"图片无法解码：{exc}") from exc

        return ImageAttachment(
            source_path=str(image_path),
            mime=encoded_mime,
            width=encoded_width,
            height=encoded_height,
            size=len(encoded_bytes),
            sha256=sha256_value,
            name=image_path.name,
            data_url=_build_data_url(encoded_bytes, encoded_mime),
        )

    @staticmethod
    def _exif_orientation(image: Image.Image) -> int:
        """读 EXIF 方向；读不到按 1 处理，不把它当成图片失败。"""

        try:
            return int(image.getexif().get(274, 1) or 1)
        except Exception:
            return 1

    @staticmethod
    def _can_passthrough(
        image_format: str,
        orientation: int,
        frame_count: int,
        width: int,
        height: int,
        raw_size: int,
    ) -> bool:
        """只有格式、方向、帧数、尺寸、体积全部满足时才透传原字节。"""

        if image_format not in _PASSTHROUGH_FORMATS:
            return False

        if orientation != 1 or frame_count > 1:
            return False

        if max(width, height) > MAX_IMAGE_SIDE:
            return False

        return raw_size <= MAX_IMAGE_BYTES

    def _reencode(self, image: Image.Image) -> tuple[bytes, str, int, int]:
        """缩放并编码；返回 (bytes, mime, width, height)。"""

        working = image.copy()
        working.thumbnail((MAX_IMAGE_SIDE, MAX_IMAGE_SIDE), Image.Resampling.LANCZOS)

        if _has_alpha(working):
            png_bytes = _encode_png(working.convert("RGBA"))

            if len(png_bytes) <= MAX_IMAGE_BYTES:
                return png_bytes, "image/png", working.width, working.height

            working = _flatten_alpha(working)

        rgb_image = working.convert("RGB")

        for max_side, quality in _JPEG_VARIANTS:
            candidate = rgb_image.copy()
            candidate.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            jpeg_bytes = _encode_jpeg(candidate, quality)

            if len(jpeg_bytes) <= MAX_IMAGE_BYTES:
                return jpeg_bytes, "image/jpeg", candidate.width, candidate.height

        raise ValueError(
            f"图片压缩后仍超过 {MAX_IMAGE_BYTES // 1024} KB；"
            "请先在本地缩小图片后重新读取"
        )


class ImageMaterializer:
    """按图片元信息生成 data URL，并在进程内缓存编码结果。

    缓存键包含 mtime/size/sha256/编码器版本：文件一旦变化，旧缓存不会被复用，
    同时 sha256 校验会拒绝把变更后的图片冒充成历史图片发给模型。
    """

    def __init__(self) -> None:
        self._encoder = LocalImageEncoder()
        self._lock = threading.RLock()
        self._cache: "OrderedDict[tuple, ImageAttachment]" = OrderedDict()
        self._cache_bytes = 0

    def prepare(self, path: str, expected_sha256: str = "") -> ImageAttachment:
        image_path = Path(str(path or "").strip())

        try:
            stat_result = image_path.stat()
        except OSError as exc:
            raise ValueError(f"图片文件无法访问：{image_path}") from exc

        cache_key = (
            str(image_path.resolve()),
            int(stat_result.st_mtime_ns),
            int(stat_result.st_size),
            str(expected_sha256 or "").strip(),
            IMAGE_ENCODER_VERSION,
        )

        with self._lock:
            cached = self._cache.get(cache_key)

            if cached is not None:
                self._cache.move_to_end(cache_key)
                return cached

        attachment = self._encoder.encode(str(image_path), expected_sha256=expected_sha256)
        cache_size = len(attachment.data_url)

        with self._lock:
            self._cache[cache_key] = attachment
            self._cache_bytes += cache_size
            self._cache.move_to_end(cache_key)

            while self._cache_bytes > _IMAGE_CACHE_MAX_BYTES and len(self._cache) > 1:
                _, evicted = self._cache.popitem(last=False)
                self._cache_bytes -= len(evicted.data_url)

        return attachment

    def materialize(self, metadata: dict) -> tuple[str, str]:
        """返回 (data URL, 错误文本)。成功时错误文本为空串。"""

        path = str(metadata.get("path") or "").strip()

        if not path:
            return "", "图片元信息缺少路径"

        try:
            attachment = self.prepare(path, str(metadata.get("sha256") or "").strip())
        except Exception as exc:
            return "", str(exc)

        return attachment.data_url, ""


def build_tool_image_result(detail: Any, materializer: ImageMaterializer) -> dict:
    """把工具结果转成模型可见文本 + 待落盘图片元信息。

    非图片工具结果原样交给 Present；图片结果在这里完成编码，避免 base64
    进入 ToolExecutor 的长字符串截断逻辑。
    """

    from .Present import present_tool_result

    if not isinstance(detail, dict):
        return {"success": True, "content": present_tool_result(detail), "image_inputs": []}

    if str(detail.get("content_type") or "").strip().lower() != "image":
        return {"success": True, "content": present_tool_result(detail), "image_inputs": []}

    path = str(detail.get("path") or "").strip()

    if not path:
        return {"success": False, "content": "图片读取结果缺少路径", "image_inputs": []}

    try:
        attachment = materializer.prepare(path, str(detail.get("sha256") or "").strip())
    except Exception as exc:
        return {"success": False, "content": f"图片无法作为模型输入：{exc}", "image_inputs": []}

    detail["width"] = attachment.width
    detail["height"] = attachment.height
    detail["image_mime"] = attachment.mime
    detail["image_input_size"] = attachment.size
    detail["image_attached"] = True

    return {
        "success": True,
        "content": present_tool_result(detail),
        "image_inputs": [attachment.to_metadata()],
    }


def build_user_message(
    image_metadata: list[dict],
    materializer: ImageMaterializer,
    max_bytes: int,
) -> tuple[dict | None, int]:
    """把一组图片元信息拼成独立 user 消息；返回 (消息, 实际占用字节)。

    消息内容只由元信息、文件内容和预算决定，不含时间戳/轮次等动态字段，
    保证同一历史每次构建出完全相同的字节。
    """

    if not image_metadata:
        return None, 0

    entries: list[tuple[dict, str]] = []
    failures: list[tuple[dict, str]] = []
    seen: set[tuple[str, str]] = set()
    used_bytes = 0

    for metadata in image_metadata:
        path = str(metadata.get("path") or "").strip()
        sha256_value = str(metadata.get("sha256") or "").strip()
        dedup_key = (path, sha256_value)

        if not path or dedup_key in seen:
            continue

        seen.add(dedup_key)
        data_url, error = materializer.materialize(metadata)

        if error:
            failures.append((metadata, error))
            continue

        image_bytes = int(metadata.get("size") or 0)

        if used_bytes + image_bytes > max_bytes:
            failures.append((metadata, "本次请求图片总大小超过上限"))
            continue

        entries.append((metadata, data_url))
        used_bytes += image_bytes

    if not entries and not failures:
        return None, 0

    lines: list[str] = []

    if entries:
        lines.append("以下图片由 local_file_read 读取：")

        for index, (metadata, _) in enumerate(entries, 1):
            lines.append(
                f"{index}. `{metadata.get('path')}` "
                f"({metadata.get('mime')}, {metadata.get('width')}x{metadata.get('height')})"
            )

    if failures:
        if lines:
            lines.append("")

        lines.append("以下图片未能附加给模型：")

        for metadata, error in failures:
            lines.append(
                f"- `{metadata.get('path')}`：{error}。"
                "请重新调用 local_file_read 读取，或先在本地缩小图片。"
            )

    content: list[dict] = [{"type": "text", "text": "\n".join(lines)}]

    for _, data_url in entries:
        content.append({"type": "image_url", "image_url": {"url": data_url}})

    return {"role": "user", "content": content}, used_bytes


def collect_image_metadata(message: dict) -> list[dict]:
    """从 tool 消息 metadata 中取出图片元信息。"""

    metadata = message.get("metadata")

    if not isinstance(metadata, dict):
        return []

    items = metadata.get("image_inputs")

    if not isinstance(items, list):
        return []

    return [
        dict(item)
        for item in items
        if isinstance(item, dict) and str(item.get("path") or "").strip()
    ]


def count_image_parts(messages: list[dict]) -> int:
    """统计请求消息中的图片分片数量。"""

    count = 0

    for message in messages:
        content = message.get("content")

        if not isinstance(content, list):
            continue

        for part in content:
            if isinstance(part, dict) and str(part.get("type") or "") in {"image_url", "input_image"}:
                count += 1

    return count


def has_image_parts(messages: list[dict]) -> bool:
    return count_image_parts(messages) > 0


def image_payload_chars(messages: list[dict]) -> int:
    """统计 base64 图片载荷字符数，只用于日志，避免把整段 base64 打出来。"""

    total = 0

    for message in messages:
        content = message.get("content")

        if not isinstance(content, list):
            continue

        for part in content:
            if not isinstance(part, dict) or str(part.get("type") or "") not in {"image_url", "input_image"}:
                continue

            image_url = part.get("image_url")

            if isinstance(image_url, dict):
                total += len(str(image_url.get("url") or ""))
            else:
                total += len(str(image_url or ""))

    return total


_DEFAULT_MATERIALIZER = ImageMaterializer()


def get_default_materializer() -> ImageMaterializer:
    """全局材料化器：AgentLoop、ContextManager 与权限续跑共用同一份编码缓存。"""

    return _DEFAULT_MATERIALIZER


def _has_alpha(image: Image.Image) -> bool:
    if image.mode in {"RGBA", "LA"}:
        return True

    return image.mode == "P" and "transparency" in image.info


def _flatten_alpha(image: Image.Image) -> Image.Image:
    """把透明背景压到白底，供不支持 alpha 的 JPEG 使用。"""

    rgba = image.convert("RGBA")
    background = Image.new("RGB", rgba.size, (255, 255, 255))
    background.paste(rgba, mask=rgba.getchannel("A"))
    return background


def _encode_png(image: Image.Image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=False)
    return buffer.getvalue()


def _encode_jpeg(image: Image.Image, quality: int) -> bytes:
    buffer = io.BytesIO()
    image.save(
        buffer,
        format="JPEG",
        quality=quality,
        optimize=True,
        progressive=False,
        subsampling=2,
    )
    return buffer.getvalue()


def _build_data_url(data: bytes, mime: str) -> str:
    encoded = base64.b64encode(data).decode("ascii")
    return f"data:{mime};base64,{encoded}"
