"""把云文件原图规范化为模型可接收的图片输入。

原图直接 base64 会让同一轮内每次工具续跑都重发十几 MB 的 data URL,
所以这里统一解码、等比缩放并重编码; 无损格式的小图保持原始字节, 不做无意义的有损转换。

JPEG 一律重编码: 手机/相机照片带 EXIF 方向标记与 GPS 信息, 不重编码会导致模型看到
旋转过的画面, 并把这些隐私元数据一并发给上游。
"""

from dataclasses import dataclass
from io import BytesIO
from typing import Tuple

from PIL import Image, ImageOps


MAX_EDGE_PX = 2048
JPEG_QUALITY = 85
SMALL_IMAGE_BYTES = 2 * 1024 * 1024
PASSTHROUGH_MIMES = {"image/png", "image/webp"}


@dataclass(frozen=True)
class NormalizedImageInput:
    """规范化后的图片输入。"""

    mime: str
    data: bytes
    width: int
    height: int
    original_bytes: int

    @property
    def size(self) -> int:
        return len(self.data)


def normalize_image_input(mime: str, raw: bytes) -> NormalizedImageInput:
    """返回长边不超过 `MAX_EDGE_PX` 的模型图片输入。"""
    if not raw:
        raise ValueError("图片原始内容为空。")

    source_mime = str(mime or "").strip().lower()

    with Image.open(BytesIO(raw)) as opened:
        opened.load()
        image = ImageOps.exif_transpose(opened)
        width, height = image.size

        if _can_passthrough(source_mime, width, height, len(raw)):
            return NormalizedImageInput(source_mime, raw, width, height, len(raw))

        flattened = _flatten_to_rgb(image)
        resized = _resize_within_limit(flattened)
        output = BytesIO()
        resized.save(output, format="JPEG", quality=JPEG_QUALITY, optimize=True)

        return NormalizedImageInput(
            "image/jpeg",
            output.getvalue(),
            resized.width,
            resized.height,
            len(raw),
        )


def _can_passthrough(mime: str, width: int, height: int, byte_size: int) -> bool:
    """无损格式且已满足尺寸与体积约束时直接透传, 避免重复有损编码。"""
    if mime not in PASSTHROUGH_MIMES:
        return False

    if max(width, height) > MAX_EDGE_PX:
        return False

    return byte_size <= SMALL_IMAGE_BYTES


def _flatten_to_rgb(image: Image.Image) -> Image.Image:
    """把带透明通道的图片铺到白底上, 避免转成 JPEG 后透明区变黑。"""
    has_alpha = image.mode in {"RGBA", "LA"} or (image.mode == "P" and "transparency" in image.info)

    if not has_alpha:
        return image.convert("RGB")

    rgba = image.convert("RGBA")
    canvas = Image.new("RGB", rgba.size, (255, 255, 255))
    canvas.paste(rgba, mask=rgba.getchannel("A"))

    return canvas


def _resize_within_limit(image: Image.Image) -> Image.Image:
    """按长边等比缩放; 已经足够小时不放大。"""
    longest = max(image.size)

    if longest <= MAX_EDGE_PX:
        return image

    scale = MAX_EDGE_PX / float(longest)
    target: Tuple[int, int] = (
        max(1, round(image.width * scale)),
        max(1, round(image.height * scale)),
    )

    return image.resize(target, Image.Resampling.LANCZOS)
