"""
InferenceLimit.py — PAPI Key 模型推理限额的纯配置归一化

独立于 Permission / TokenUsage 包，避免两个包初始化时互相导入。
"""

from typing import Any, Dict

INFERENCE_LIMIT_PERIODS = {"total", "daily", "monthly"}
DEFAULT_INFERENCE_LIMIT: Dict[str, Any] = {"period": "monthly", "tokens": 0}


def normalize_inference_limit(raw_limit: Any) -> Dict[str, Any]:
    """归一化模型推理限额：period 仅接受 total/daily/monthly，tokens<=0 表示不限制。"""
    data = raw_limit if isinstance(raw_limit, dict) else {}
    period = str(data.get("period") or DEFAULT_INFERENCE_LIMIT["period"]).strip().lower()

    if period not in INFERENCE_LIMIT_PERIODS:
        period = str(DEFAULT_INFERENCE_LIMIT["period"])

    try:
        tokens = max(0, int(float(data.get("tokens") or 0)))
    except Exception:
        tokens = 0

    return {"period": period, "tokens": tokens}
