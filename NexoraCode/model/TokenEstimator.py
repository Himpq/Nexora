"""Count serialized local requests with tiktoken's cl100k_base encoding."""

from functools import lru_cache
import json
import re


class TokenEstimator:
    _ENCODING_NAME = "cl100k_base"

    # 图片以 data URL 形式内联在请求里：base64 本身不是文本 token，
    # 直接按字符计数会让一张 1MB 图虚增几十万 token，触发错误的压缩/裁剪。
    # 这里把载荷替换成短占位符，再按图片数量补一个固定预算。
    _DATA_IMAGE_PATTERN = re.compile(
        r"data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=_-]+"
    )
    IMAGE_INPUT_TOKEN_ESTIMATE = 1600

    @classmethod
    def count(cls, value) -> int:
        serialized = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
        masked, image_count = cls.mask_data_image_urls(serialized)
        text_tokens = len(cls._encoding().encode_ordinary(masked))

        return text_tokens + image_count * cls.IMAGE_INPUT_TOKEN_ESTIMATE

    @classmethod
    def serialized_length(cls, value) -> int:
        """返回脱敏后的请求字符数，供日志与 metadata 使用。"""

        serialized = json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=str)
        masked, _ = cls.mask_data_image_urls(serialized)

        return len(masked)

    @classmethod
    def mask_data_image_urls(cls, text: str) -> tuple[str, int]:
        """把 data:image base64 替换成短占位符，返回 (脱敏文本, 图片数量)。"""

        replaced_count = 0

        def _replace(match: re.Match) -> str:
            nonlocal replaced_count
            replaced_count += 1
            raw = str(match.group(0) or "")
            comma_index = raw.find(",")
            payload_length = max(0, len(raw) - comma_index - 1) if comma_index >= 0 else 0

            return f"data:image/*;base64,[omitted:{payload_length}]"

        masked = cls._DATA_IMAGE_PATTERN.sub(_replace, str(text or ""))

        return masked, replaced_count

    @staticmethod
    @lru_cache(maxsize=1)
    def _encoding():
        try:
            import tiktoken
        except ModuleNotFoundError as exc:
            raise RuntimeError(
                "NexoraCode token estimation requires tiktoken; install NexoraCode requirements"
            ) from exc

        return tiktoken.get_encoding(TokenEstimator._ENCODING_NAME)
