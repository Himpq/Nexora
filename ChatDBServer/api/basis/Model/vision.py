"""模型图片输入能力解析。

`cloud_file_read` 命中图片时, 只有模型确实能接收图片才把原图附进上下文。
判定来源有且只有两级, 顺序不可颠倒:

1. `models.json` 中该模型的显式 `vision` 声明(管理员在模型管理里勾选), 代表部署时确认过的真实能力;
2. Provider Adapter 的能力探测(模型名/上游元数据启发式), 只对公开命名规范的模型可靠。

自建中转的模型名(如 `DeepSeek-V4-Flash`)不含任何视觉标记, 第二级必然误判为不支持,
因此显式声明必须拥有最高优先级。
"""

from dataclasses import dataclass
from typing import Any, Dict


@dataclass(frozen=True)
class VisionInputCapability:
    """一次图片输入能力判定的结果与来源。"""

    supported: bool
    source: str

    def describe(self) -> str:
        return f"supported={self.supported} source={self.source}"


def resolve_vision_input_capability(
    *,
    config: Dict[str, Any],
    model_name: str,
    provider_adapter: Any,
) -> VisionInputCapability:
    """解析当前模型能否接收图片输入。"""
    models = config.get("models", {}) if isinstance(config, dict) else {}
    model_entry = models.get(model_name, {}) if isinstance(models, dict) else {}

    if isinstance(model_entry, dict):
        declared = model_entry.get("vision")

        if isinstance(declared, bool):
            return VisionInputCapability(declared, "model_config")

    checker = getattr(provider_adapter, "supports_vision_input", None)
    supported = bool(checker(model_name)) if callable(checker) else False

    return VisionInputCapability(supported, "provider_probe")
