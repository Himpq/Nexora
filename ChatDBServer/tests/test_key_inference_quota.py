import json
import sys
import time
from pathlib import Path


API_ROOT = Path(__file__).resolve().parents[1] / "api"

if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))


def _write_log(root: Path, key_id: str, rows: list, *, append: bool = False) -> None:
    from basis.TokenUsage import token_logger

    path = Path(token_logger.papi_token_log_path_for_key(key_id))
    path.parent.mkdir(parents=True, exist_ok=True)
    mode = "a" if append else "w"

    with path.open(mode, encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row) + "\n")


def test_inference_usage_respects_period(tmp_path, monkeypatch):
    from basis.TokenUsage import token_logger
    from basis.TokenUsage.key_quota import get_key_inference_usage

    monkeypatch.setattr(token_logger, "PAPI_LOG_ROOT", str(tmp_path))

    now = time.time()
    _write_log(tmp_path, "pak_test", [
        {"timestamp_ms": int(now * 1000), "input_tokens": 20, "output_tokens": 40},
        {"timestamp_ms": int((now - 86400 * 40) * 1000), "input_tokens": 400, "output_tokens": 500},
    ])

    daily = get_key_inference_usage("pak_test", {"period": "daily", "tokens": 100})
    total = get_key_inference_usage("pak_test", {"period": "total", "tokens": 950})

    assert daily["used_tokens"] == 60
    assert daily["remaining_tokens"] == 40
    assert daily["is_exhausted"] is False
    assert total["used_tokens"] == 960
    assert total["is_exhausted"] is True

    # 增量缓存：追加新行后只读取新增部分并累加
    _write_log(tmp_path, "pak_test", [
        {"timestamp_ms": int(time.time() * 1000), "input_tokens": 10, "output_tokens": 5},
    ], append=True)

    updated = get_key_inference_usage("pak_test", {"period": "daily", "tokens": 100})

    assert updated["used_tokens"] == 75


def test_unlimited_key_skips_usage_scan(monkeypatch):
    from basis.TokenUsage import key_quota

    def _unexpected(*_args, **_kwargs):
        raise AssertionError("unlimited key must not read token logs")

    monkeypatch.setattr(key_quota, "get_key_inference_usage", _unexpected)

    result = key_quota.check_key_inference_quota({
        "id": "pak_test",
        "inference_limit": {"period": "monthly", "tokens": 0},
    })

    assert result["allowed"] is True
    assert result["usage"]["is_limited"] is False


def test_exhausted_key_is_blocked(monkeypatch):
    from basis.TokenUsage import key_quota

    monkeypatch.setattr(key_quota, "get_key_inference_usage", lambda *_args, **_kwargs: {
        "period": "daily",
        "limit_tokens": 50,
        "used_tokens": 60,
        "remaining_tokens": 0,
        "is_limited": True,
        "is_exhausted": True,
        "resets_at": "",
    })

    result = key_quota.check_key_inference_quota({
        "id": "pak_test",
        "inference_limit": {"period": "daily", "tokens": 50},
    })

    assert result["allowed"] is False
    assert result["status"] == 403
    assert result["code"] == "inference_quota_exceeded"


def test_generation_path_filter_excludes_model_listing():
    from basis.TokenUsage.key_quota import is_inference_generation_path

    assert is_inference_generation_path("/api/papi/chat/completions") is True
    assert is_inference_generation_path("/api/papi/v1/responses") is True
    assert is_inference_generation_path("/api/papi/learning/chat") is True
    assert is_inference_generation_path("/api/papi/models") is False
    assert is_inference_generation_path("/api/papi/v1") is False
