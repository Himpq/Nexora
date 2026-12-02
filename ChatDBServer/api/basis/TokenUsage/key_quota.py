"""
key_quota.py — PAPI Key 模型推理限额

职责：
- 归一化 Key 的 inference_limit（周期 + token 上限，0 表示不限制）
- 按 Key 的 token_log 汇总当前周期已用 token
- 为 PAPI 入口提供推理请求准入判定

周期按服务器本地时区的自然日 / 自然月计算，时间戳比较使用绝对 epoch。
token_log 采用增量读取缓存：首次读取历史日志，后续只消费新增行，避免每次请求
重扫整份日志。
"""

import json
import os
import threading
import time
from datetime import datetime, timedelta
from typing import Any, Dict, Optional

from basis.InferenceLimit import normalize_inference_limit

from .token_logger import papi_token_log_path_for_key
from .usage_logs import usage_record_total_tokens


# path -> {offset, total_tokens, day_key, day_tokens, month_key, month_tokens}
_KEY_USAGE_CACHE: Dict[str, Dict[str, Any]] = {}
_KEY_USAGE_LOCK = threading.RLock()


def _record_epoch_seconds(record: Any) -> float:
    """解析 token_log 记录时间，优先毫秒时间戳，其次 ISO / 本地时间字符串。"""
    item = record if isinstance(record, dict) else {}

    try:
        milliseconds = float(item.get("timestamp_ms") or 0)
    except Exception:
        milliseconds = 0.0

    if milliseconds > 0:
        return milliseconds / 1000

    raw = str(item.get("timestamp") or item.get("time") or "").strip()

    if not raw:
        return 0.0

    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        return dt.timestamp()
    except Exception:
        pass

    try:
        return datetime.strptime(raw, "%Y-%m-%d %H:%M:%S").timestamp()
    except Exception:
        return 0.0


def _period_keys(now_ts: float):
    now = datetime.fromtimestamp(now_ts)

    return now.strftime("%Y-%m-%d"), now.strftime("%Y-%m")


def _new_cache_entry(day_key: str, month_key: str) -> Dict[str, Any]:
    return {
        "offset": 0,
        "total_tokens": 0,
        "day_key": day_key,
        "day_tokens": 0,
        "month_key": month_key,
        "month_tokens": 0,
    }


def _consume_new_lines(entry: Dict[str, Any], path: str, day_key: str, month_key: str) -> None:
    """从上次 offset 继续读取完整行，累计总量与当日/当月用量。"""
    try:
        file_size = os.path.getsize(path)
    except OSError:
        return

    if file_size < int(entry.get("offset") or 0):
        # 文件被压缩或重写：从头重建，避免旧 offset 读到错误位置。
        entry.update(_new_cache_entry(day_key, month_key))

    offset = int(entry.get("offset") or 0)

    if file_size <= offset:
        return

    with open(path, "rb") as f:
        f.seek(offset)
        chunk = f.read(file_size - offset)

    last_newline = chunk.rfind(b"\n")

    if last_newline < 0:
        return

    complete = chunk[: last_newline + 1]
    entry["offset"] = offset + len(complete)

    for raw_line in complete.splitlines():
        line = raw_line.strip()

        if not line:
            continue

        try:
            record = json.loads(line.decode("utf-8", errors="replace"))
        except Exception:
            continue

        if not isinstance(record, dict):
            continue

        tokens = usage_record_total_tokens(record)
        entry["total_tokens"] += tokens

        if not tokens:
            continue

        record_time = datetime.fromtimestamp(_record_epoch_seconds(record))

        if record_time.strftime("%Y-%m-%d") == day_key:
            entry["day_tokens"] += tokens

        if record_time.strftime("%Y-%m") == month_key:
            entry["month_tokens"] += tokens


def _read_key_usage(key_id: Any, now_ts: float) -> Dict[str, Any]:
    path = papi_token_log_path_for_key(key_id)
    day_key, month_key = _period_keys(now_ts)

    with _KEY_USAGE_LOCK:
        entry = _KEY_USAGE_CACHE.get(path)

        if entry is None:
            entry = _new_cache_entry(day_key, month_key)
            _KEY_USAGE_CACHE[path] = entry

        if entry.get("day_key") != day_key:
            entry["day_key"] = day_key
            entry["day_tokens"] = 0

        if entry.get("month_key") != month_key:
            entry["month_key"] = month_key
            entry["month_tokens"] = 0

        _consume_new_lines(entry, path, day_key, month_key)

        return dict(entry)


def _period_resets_at(period: str, now_ts: float) -> str:
    """按服务器本地时区返回周期重置时间；累计周期为空。"""
    now = datetime.fromtimestamp(now_ts)

    if period == "daily":
        reset = datetime(now.year, now.month, now.day) + timedelta(days=1)
        return reset.strftime("%Y-%m-%dT%H:%M:%S")

    if period == "monthly":
        reset = datetime(now.year + 1, 1, 1) if now.month == 12 else datetime(now.year, now.month + 1, 1)
        return reset.strftime("%Y-%m-%dT%H:%M:%S")

    return ""


def get_key_inference_usage(
    key_id: Any,
    raw_limit: Any,
    *,
    now_ts: Optional[float] = None,
) -> Dict[str, Any]:
    """汇总单个 Key 在限额周期内的已用 token。"""
    limit = normalize_inference_limit(raw_limit)
    limit_tokens = int(limit.get("tokens", 0) or 0)
    period = str(limit.get("period") or "monthly")
    now_value = float(now_ts if now_ts is not None else time.time())
    resets_at = _period_resets_at(period, now_value)

    used_tokens = 0
    key_text = str(key_id or "").strip()

    if key_text:
        cached = _read_key_usage(key_text, now_value)

        if period == "daily":
            used_tokens = int(cached.get("day_tokens") or 0)
        elif period == "monthly":
            used_tokens = int(cached.get("month_tokens") or 0)
        else:
            used_tokens = int(cached.get("total_tokens") or 0)

    is_limited = limit_tokens > 0
    remaining_tokens = max(0, limit_tokens - used_tokens) if is_limited else None

    return {
        "period": period,
        "limit_tokens": limit_tokens,
        "used_tokens": used_tokens,
        "remaining_tokens": remaining_tokens,
        "is_limited": is_limited,
        "is_exhausted": bool(is_limited and used_tokens >= limit_tokens),
        "resets_at": resets_at,
    }


def is_inference_generation_path(request_path: Any) -> bool:
    """仅实际产生 token 消耗的推理入口受限额约束（模型列表等只读接口不受影响）。"""
    path = str(request_path or "").strip().lower()

    return (
        "/completions" in path
        or "/responses" in path
        or "/learning/chat" in path
    )


def check_key_inference_quota(key_state: Any) -> Dict[str, Any]:
    """判定 Key 当前是否还能发起模型推理请求。未设置限额时不做日志扫描。"""
    state = key_state if isinstance(key_state, dict) else {}
    limit = normalize_inference_limit(state.get("inference_limit"))

    if int(limit.get("tokens", 0) or 0) <= 0:
        return {
            "allowed": True,
            "status": 200,
            "message": "",
            "usage": {
                "period": limit.get("period"),
                "limit_tokens": 0,
                "used_tokens": 0,
                "remaining_tokens": None,
                "is_limited": False,
                "is_exhausted": False,
                "resets_at": "",
            },
        }

    usage = get_key_inference_usage(state.get("id"), limit)

    if not bool(usage.get("is_exhausted")):
        return {"allowed": True, "status": 200, "message": "", "usage": usage}

    return {
        "allowed": False,
        "status": 403,
        "code": "inference_quota_exceeded",
        "message": (
            "API Key inference quota exhausted: "
            f"{usage.get('used_tokens', 0)}/{usage.get('limit_tokens', 0)} tokens "
            f"({usage.get('period', 'monthly')})"
        ),
        "usage": usage,
    }
