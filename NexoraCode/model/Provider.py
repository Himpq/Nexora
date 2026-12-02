"""
NexoraCode.model.Provider — 本地模型 Provider（OpenAI 兼容）

对话完全在本地驱动，只调用户配置的模型服务商（Provider）API：
- 兼容任意 OpenAI /chat/completions 端点（deepseek / volcengine / ollama / vllm / openai 等）
- 支持流式输出与 function tools（tool_calls delta 聚合）
- 支持多个 Provider 列表，配置见 data/providers.json

对外提供：
- ProviderConfig: 单个 provider 配置
- ProviderClient: 流式 chat 客户端（yield 增量事件）
- load_providers / save_providers / get_default_provider / load_provider: 配置读写
"""

from __future__ import annotations

import codecs
import json
import os
import re
import threading
import time
import uuid
from typing import Any, Generator, List, Optional
from urllib.parse import urlsplit

import requests

from core.config import config, get_app_root
from .RetrySettings import DEFAULT_ERROR_RETRY_COUNT, configured_retry_count
from .TokenEstimator import TokenEstimator
from .ThinkingProtocol import apply_thinking_protocol, normalize_thinking_protocol


def _infer_provider_name(base_url: str, model: str) -> str:
    """name 为空时，用 base_url 域名（或模型名）作为默认显示名，避免落到 provider_id 编码。"""
    try:
        from urllib.parse import urlparse

        host = (urlparse(base_url or "").hostname or "").strip()

        if host:
            return host.replace("www.", "")
    except Exception:
        pass

    model_text = str(model or "").strip()

    if model_text:
        return model_text.split("/")[-1].split(":")[0]

    return "自定义供应商"


class ProviderConfig:
    def __init__(
        self,
        *,
        provider_id: str = "",
        name: str = "",
        base_url: str = "",
        api_key: str = "",
        model: str = "",
        temperature: float = 0.7,
        max_tokens: int = 4096,
        context_window: int = 128000,
        timeout_seconds: float = 120.0,
        thinking_protocol: str = "none",
        template_id: str = "custom",
    ):
        self.provider_id = str(provider_id or "").strip() or f"p_{uuid.uuid4().hex[:8]}"
        self.base_url = str(base_url or "").strip().rstrip("/")
        self.api_key = str(api_key or "").strip()
        self.model = str(model or "").strip()
        self.name = str(name or "").strip() or _infer_provider_name(self.base_url, self.model)
        self.temperature = float(temperature or 0.7)
        self.max_tokens = int(max_tokens or 4096)
        self.context_window = int(context_window or 0)
        self.timeout_seconds = float(timeout_seconds or 120.0)
        self.thinking_protocol = normalize_thinking_protocol(thinking_protocol)
        self.template_id = str(template_id or "custom").strip() or "custom"

    def is_configured(self) -> bool:
        return bool(self.base_url) and bool(self.model)

    def to_dict(self) -> dict:
        return {
            "id": self.provider_id,
            "name": self.name,
            "base_url": self.base_url,
            "api_key": self.api_key,
            "model": self.model,
            "temperature": self.temperature,
            "max_tokens": self.max_tokens,
            "context_window": self.context_window,
            "timeout_seconds": self.timeout_seconds,
            "thinking_protocol": self.thinking_protocol,
            "template_id": self.template_id,
        }

    def to_public_dict(self) -> dict:
        """对外展示（不回显 api_key 明文）。"""
        return {
            "id": self.provider_id,
            "name": self.name,
            "base_url": self.base_url,
            "model": self.model,
            "temperature": self.temperature,
            "max_tokens": self.max_tokens,
            "context_window": self.context_window,
            "has_api_key": bool(self.api_key),
            "thinking_protocol": self.thinking_protocol,
            "template_id": self.template_id,
        }

    @classmethod
    def from_dict(cls, data: Any) -> "ProviderConfig":
        payload = data if isinstance(data, dict) else {}
        return cls(
            provider_id=str(payload.get("id") or payload.get("provider_id") or ""),
            name=str(payload.get("name") or ""),
            base_url=str(payload.get("base_url") or ""),
            api_key=str(payload.get("api_key") or ""),
            model=str(payload.get("model") or ""),
            temperature=payload.get("temperature", 0.7),
            max_tokens=payload.get("max_tokens", 4096),
            context_window=payload.get("context_window", 128000),
            timeout_seconds=payload.get("timeout_seconds", 120.0),
            thinking_protocol=payload.get("thinking_protocol", "none"),
            template_id=payload.get("template_id", "custom"),
        )


_PROVIDERS_PATH = get_app_root() / "data" / "providers.json"
_LEGACY_PROVIDER_PATH = get_app_root() / "data" / "provider.json"
_PROVIDER_LOCK = threading.RLock()


def _default_storage() -> dict:
    return {"default_id": "", "providers": []}


def load_providers() -> List[ProviderConfig]:
    with _PROVIDER_LOCK:
        if _PROVIDERS_PATH.is_file():
            try:
                with open(_PROVIDERS_PATH, "r", encoding="utf-8") as f:
                    data = json.load(f)
            except Exception:
                data = {}
        else:
            data = {}

        raw_list = data.get("providers") if isinstance(data, dict) else None

        if not isinstance(raw_list, list) or not raw_list:
            return _migrate_legacy_provider()

        return [ProviderConfig.from_dict(item) for item in raw_list if isinstance(item, dict)]


def validate_context_budget(providers: List[ProviderConfig]) -> None:
    """窗口必须为正数且大于单次输出上限，否则任何请求都无法在窗口内构建。

    上下文压缩按 window - max_tokens 预留输入预算，非法窗口只能让全部对话失败，
    因此在设置保存入口拒绝，而不是等到运行期报错。只校验用户输入，不放在
    save_providers：旧版配置迁移在读取路径上调用它，校验会让读取整体失败。
    """
    for provider in providers:
        label = provider.name or provider.model

        if provider.context_window <= 0:
            raise ValueError(f"模型「{label}」的上下文窗口必须大于 0")

        if provider.max_tokens <= 0:
            raise ValueError(f"模型「{label}」的单次输出上限必须大于 0")

        if provider.max_tokens >= provider.context_window:
            raise ValueError(
                f"模型「{label}」的单次输出上限 {provider.max_tokens} "
                f"必须小于上下文窗口 {provider.context_window}"
            )


def save_providers(providers: List[ProviderConfig], default_id: str = "") -> None:
    _PROVIDERS_PATH.parent.mkdir(parents=True, exist_ok=True)
    default_id = str(default_id or "").strip()

    if not default_id and providers:
        default_id = providers[0].provider_id

    payload = {
        "default_id": default_id,
        "providers": [provider.to_dict() for provider in providers],
    }

    with _PROVIDER_LOCK:
        with open(_PROVIDERS_PATH, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)


def get_default_provider() -> ProviderConfig:
    providers = load_providers()

    if not providers:
        return ProviderConfig()

    default_id = ""

    try:
        with open(_PROVIDERS_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        default_id = str(data.get("default_id") or "") if isinstance(data, dict) else ""
    except Exception:
        default_id = ""

    if default_id:
        for provider in providers:
            if provider.provider_id == default_id:
                return provider

    return providers[0]


def load_provider() -> ProviderConfig:
    """兼容旧接口：返回默认 Provider（未配置返回空配置）。"""
    return get_default_provider()


def _migrate_legacy_provider() -> List[ProviderConfig]:
    """旧版单配置 provider.json 迁移为列表。"""
    if not _LEGACY_PROVIDER_PATH.is_file():
        return []

    try:
        with open(_LEGACY_PROVIDER_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)

        config = ProviderConfig.from_dict(data)

        if not config.base_url:
            return []
    except Exception:
        return []

    save_providers([config], default_id=config.provider_id)

    try:
        _LEGACY_PROVIDER_PATH.unlink()
    except Exception:
        pass

    return [config]


def read_provider_error_detail(upstream: Any) -> str:
    """把上游错误响应压成一行可读文案。

    上游（火山方舟 / OpenAI 兼容网关等）统一返回
    {"error": {"code": ..., "message": ..., "type": ...}}，把整段 JSON 原样塞给用户
    没有任何信息量，只剩一堵带 request id 的墙。解析出 code + message；
    不是这个结构（或解析失败）才退回原文，行为与原来一致。
    """
    try:
        detail = upstream.text[:2000]
    except Exception:
        return ""

    try:
        payload = json.loads(detail)
    except (TypeError, ValueError):
        return detail

    error = payload.get("error") if isinstance(payload, dict) else None

    if not isinstance(error, dict):
        return detail

    code = str(error.get("code") or "").strip()
    message = str(error.get("message") or "").strip()

    if not message:
        return detail

    return f"{code}：{message}" if code else message


class ProviderError(Exception):
    pass


def _is_cache_hit_key(key: str) -> bool:
    """只把「读缓存」认作命中，避免把缓存写入量当成命中而错误扣减输入。"""
    text = str(key or "").lower()

    if "cache" not in text or "token" not in text:
        return False

    if any(marker in text for marker in ("creation", "create", "write")):
        return False

    return "read" in text or "cached" in text


def _scan_cached_tokens(u: dict) -> tuple[int, str]:
    """启发式扫描 usage 各层字典，兼容自定义命名的兼容端点。"""
    best = 0
    best_key = ""

    for container_name in ("prompt_tokens_details", "input_tokens_details", "top"):
        container = u if container_name == "top" else u.get(container_name)

        if not isinstance(container, dict):
            continue

        for key, value in container.items():
            if not _is_cache_hit_key(key):
                continue

            try:
                number = int(value)
            except (TypeError, ValueError):
                continue

            if number > best:
                best = number
                best_key = f"{container_name}.{key}" if container_name != "top" else str(key)

    return best, best_key


def _extract_cached_tokens(u: dict) -> tuple[int, str]:
    """从 usage 提取缓存命中 token 与命中的上游字段名，覆盖主流 provider。

    - OpenAI / OpenRouter: prompt_tokens_details.cached_tokens、input_tokens_details.cached_tokens
    - DeepSeek:            prompt_cache_hit_tokens
    - Anthropic 风格:      cache_read_input_tokens / cache_read_tokens（顶层或 input_tokens_details 内）
    - 部分网关:            顶层 cached_tokens / input_cached_tokens

    固定候选键都未命中时退回启发式扫描，兼容自定义命名的兼容端点。
    """
    prompt_details = u.get("prompt_tokens_details") if isinstance(u.get("prompt_tokens_details"), dict) else {}
    input_details = u.get("input_tokens_details") if isinstance(u.get("input_tokens_details"), dict) else {}

    candidates = (
        ("prompt_tokens_details.cached_tokens", prompt_details.get("cached_tokens")),
        ("input_tokens_details.cached_tokens", input_details.get("cached_tokens")),
        ("input_tokens_details.cache_read_input_tokens", input_details.get("cache_read_input_tokens")),
        ("input_tokens_details.cache_read_tokens", input_details.get("cache_read_tokens")),
        ("cached_tokens", u.get("cached_tokens")),
        ("input_cached_tokens", u.get("input_cached_tokens")),
        ("prompt_cache_hit_tokens", u.get("prompt_cache_hit_tokens")),
        ("cache_read_input_tokens", u.get("cache_read_input_tokens")),
        ("cache_read_tokens", u.get("cache_read_tokens")),
    )

    for name, value in candidates:
        if value is None:
            continue

        try:
            number = int(value)
        except (TypeError, ValueError):
            continue

        if number > 0:
            return number, name

    return _scan_cached_tokens(u)


def _extract_cache_miss_tokens(u: dict) -> int:
    """只提取「未命中」量，用于反推命中量。

    缓存写入量（cache_creation / cache_write）是新增计费而不是未命中：
    DeepSeek 的 prompt_cache_miss_tokens 与 prompt_tokens 同口径（命中+未命中），
    而 Anthropic 的 input_tokens 本身已排除缓存部分，两种语义不能混用，
    否则会把写入量当成未命中量，虚增缓存命中率。
    """
    input_details = u.get("input_tokens_details") if isinstance(u.get("input_tokens_details"), dict) else {}

    candidates = (
        u.get("prompt_cache_miss_tokens"),
        u.get("cache_miss_input_tokens"),
        input_details.get("prompt_cache_miss_tokens"),
        input_details.get("cache_miss_input_tokens"),
    )

    for value in candidates:
        if value is None:
            continue

        try:
            number = int(value)
        except (TypeError, ValueError):
            continue

        if number > 0:
            return number

    return 0


def _extract_uncached_tokens(u: dict) -> int:
    """提取缓存未命中（新增计费）token，DeepSeek / Anthropic / 网关风格字段。"""
    prompt_details = u.get("prompt_tokens_details") if isinstance(u.get("prompt_tokens_details"), dict) else {}
    input_details = u.get("input_tokens_details") if isinstance(u.get("input_tokens_details"), dict) else {}

    candidates = (
        ("top", u.get("prompt_cache_miss_tokens")),
        ("prompt_details", prompt_details.get("prompt_cache_miss_tokens")),
        ("prompt_details", prompt_details.get("cache_miss_input_tokens")),
        ("top", u.get("cache_creation_input_tokens")),
        ("top", u.get("cache_write_input_tokens")),
        ("top", u.get("created_cache_tokens")),
        ("prompt_details", prompt_details.get("cache_creation_input_tokens")),
        ("prompt_details", prompt_details.get("cache_write_input_tokens")),
        ("prompt_details", prompt_details.get("created_cache_tokens")),
        ("input_details", input_details.get("cache_creation_input_tokens")),
        ("input_details", input_details.get("cache_write_input_tokens")),
        ("input_details", input_details.get("created_cache_tokens")),
    )

    for _, value in candidates:
        if value is None:
            continue

        try:
            number = int(value)
        except (TypeError, ValueError):
            continue

        if number > 0:
            return number

    return 0


def _extract_cache_creation_tokens(u: dict) -> int:
    """提取缓存写入量（Anthropic cache_creation / 兼容网关 cache_write / created_cache_tokens）。

    写入量是新增计费，不是命中；单独取出来用于还原 Anthropic 的原始输入总量。
    """

    prompt_details = u.get("prompt_tokens_details") if isinstance(u.get("prompt_tokens_details"), dict) else {}
    input_details = u.get("input_tokens_details") if isinstance(u.get("input_tokens_details"), dict) else {}

    candidates = (
        u.get("cache_creation_input_tokens"),
        u.get("cache_write_input_tokens"),
        u.get("created_cache_tokens"),
        prompt_details.get("cache_creation_input_tokens"),
        prompt_details.get("cache_write_input_tokens"),
        prompt_details.get("created_cache_tokens"),
        input_details.get("cache_creation_input_tokens"),
        input_details.get("cache_write_input_tokens"),
        input_details.get("created_cache_tokens"),
    )

    for value in candidates:
        if value is None:
            continue

        try:
            number = int(value)
        except (TypeError, ValueError):
            continue

        if number > 0:
            return number

    return 0


def describe_usage(raw_usage_obj, max_chars: int = 800) -> str:
    """把原始 usage 压成一行，供 [LocalCache] 日志核对厂商字段口径。

    只保留标量字段与一层嵌套字典（prompt_tokens_details / input_tokens_details
    等），未知字段也原样列出——学校 API 这类网关常把缓存字段藏在自定义键里，
    只看归一化结果无法判断到底是读缓存还是写缓存。
    """

    if not isinstance(raw_usage_obj, dict) or not raw_usage_obj:
        return "-"

    parts = []

    for key in sorted(raw_usage_obj):
        value = raw_usage_obj[key]

        if isinstance(value, dict):
            nested = ",".join(
                f"{nested_key}={nested_value}"
                for nested_key, nested_value in sorted(value.items())
                if isinstance(nested_value, (int, float, bool, str))
            )

            if nested:
                parts.append(f"{key}{{{nested}}}")
        elif isinstance(value, (int, float, bool, str)):
            parts.append(f"{key}={value}")

    text = ",".join(parts)

    if len(text) > max_chars:
        text = text[:max_chars] + "..."

    return text or "-"


def _extract_usage_io(raw_usage_obj) -> dict:
    """从上游 usage 对象提取 input/output/cached/cost 统计（对齐云端口径）。

    Anthropic 原生口径的 input_tokens 不含缓存读写：原始输入必须加上
    cache_read + cache_creation，否则命中量会被 raw_input 钳到 0，命中率虚高。
    OpenAI / DeepSeek 的 prompt_tokens 已包含缓存部分，保持原口径。
    """
    u = raw_usage_obj if isinstance(raw_usage_obj, dict) else {}

    def _safe_int(value, default=0):
        try:
            return int(value)
        except (TypeError, ValueError):
            return default

    def _safe_float(value, default=0.0):
        try:
            return float(value)
        except (TypeError, ValueError):
            return default

    has_prompt_tokens = "prompt_tokens" in u and u.get("prompt_tokens") is not None
    has_input_tokens = "input_tokens" in u and u.get("input_tokens") is not None
    prompt_tokens = _safe_int(u.get("prompt_tokens", 0))
    input_tokens = _safe_int(u.get("input_tokens", 0))
    raw_input = prompt_tokens if has_prompt_tokens else input_tokens
    output = _safe_int(u.get("completion_tokens", u.get("output_tokens", 0)))
    total = _safe_int(u.get("total_tokens", 0))
    cached, cached_source = _extract_cached_tokens(u)
    uncached = _extract_uncached_tokens(u)
    cache_creation = _extract_cache_creation_tokens(u)
    reasoning = 0

    # Anthropic 原生口径：input_tokens 只是未缓存部分，原始输入要把缓存读写加回来。
    # input_tokens 可以为 0（整段命中缓存），只要字段存在就按该口径还原。
    anthropic_style = (
        not has_prompt_tokens
        and has_input_tokens
        and (cached > 0 or cache_creation > 0)
    )

    if anthropic_style:
        raw_input = input_tokens + cached + cache_creation
        uncached = input_tokens + cache_creation

        # 只有确实读到缓存时才标记命中来源；仅写入（creation）不是命中。
        if cached > 0 and not cached_source:
            cached_source = "cache_read_input_tokens"

    completion_details = u.get("completion_tokens_details") if isinstance(u.get("completion_tokens_details"), dict) else {}
    output_details = u.get("output_tokens_details") if isinstance(u.get("output_tokens_details"), dict) else {}
    reasoning = _safe_int(completion_details.get("reasoning_tokens", 0))
    if reasoning <= 0:
        reasoning = _safe_int(output_details.get("reasoning_tokens", 0))

    cost = _safe_float(u.get("total_cost", u.get("cost", 0.0)))

    # 只在厂商明确回报未命中量时反推命中量，写入量不参与推导。
    if cached <= 0:
        miss = _extract_cache_miss_tokens(u)

        if miss > 0:
            cached = max(0, raw_input - miss)
            cached_source = "derived_from_cache_miss"

    # 缓存命中量不得超过上游原始输入，否则命中率为负。
    cached = min(cached, max(0, raw_input))

    # 合计口径 = 原始输入 + 输出；部分厂商不返回 total_tokens，由此补齐。
    if total <= 0:
        total = raw_input + output

    return {
        "raw_input": max(0, raw_input),
        "cached_input": max(0, cached),
        "cached_tokens_source": cached_source,
        "uncached_input": max(0, uncached),
        "effective_input": max(0, raw_input - cached),
        "output": max(0, output),
        "total": max(0, total),
        "reasoning_tokens": max(0, reasoning),
        "cost": max(0.0, cost),
    }


class ProviderClient:
    """OpenAI 兼容流式 chat 客户端。

    stream_chat() 逐 token 返回增量事件 dict：
    - {"type": "content", "delta": "..."}            正文增量
    - {"type": "tool_call", "index": 0, "id": "call_x", "name": "tool", "arguments_delta": "{\\"..."} 工具调用增量
    - {"type": "finish", "finish_reason": "stop" | "tool_calls"}
    """

    def __init__(self, config: ProviderConfig):
        self.config = config
        self._session = requests.Session()
        self._cancel_event = threading.Event()
        self._current_response = None
        self._response_lock = threading.Lock()

    def cancel(self) -> None:
        """请求外部中止：关闭当前流式响应，使阻塞读立即返回。"""
        self._cancel_event.set()

        with self._response_lock:
            response = self._current_response

        if response is not None:
            try:
                response.close()
            except Exception:
                pass

    def reset(self) -> None:
        self._cancel_event = threading.Event()

    def _completions_url(self) -> str:
        base = str(self.config.base_url or "").strip().rstrip("/")

        try:
            parsed = urlsplit(base)
            parsed.port
        except ValueError as exc:
            raise ProviderError("Provider base_url is invalid") from exc

        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.query
            or parsed.fragment
        ):
            raise ProviderError("Provider base_url must be an http(s) URL without credentials, query, or fragment")

        if base.endswith("/chat/completions"):
            return base

        # 火山方舟等供应商 base_url 自带版本段（/api/v3、/v1、/v2），
        # 直接拼 /chat/completions，避免重复追加 /v1 导致 404。
        if re.search(r"/v\d+$", base):
            return f"{base}/chat/completions"

        return f"{base}/v1/chat/completions"

    def _headers(self) -> dict:
        headers = {"Content-Type": "application/json"}

        if self.config.api_key:
            headers["Authorization"] = f"Bearer {self.config.api_key}"

        return headers

    @staticmethod
    def _build_continuation_messages(messages: list[dict], partial_content: str) -> list[dict]:
        """保留原请求前缀，并把已输出正文作为续写上下文追加。"""
        retry_messages = list(messages)

        if partial_content:
            retry_messages.extend(
                [
                    {"role": "assistant", "content": partial_content},
                    {
                        "role": "user",
                        "content": (
                            "上一条 assistant 回复因连接中断而未完成。请从它最后一个字符之后继续完成原任务，"
                            "不要重复、改写或总结已经输出的内容。如果需要，可以继续调用工具。只输出尚未完成的部分。"
                        ),
                    },
                ]
            )

        return retry_messages

    def stream_chat(
        self,
        messages: list[dict],
        tools: Optional[list[dict]] = None,
        tool_choice: Any = "auto",
        max_tokens: Optional[int] = None,
        enable_thinking: bool | None = None,
        auto_retry: bool = True,
    ) -> Generator[dict, None, None]:
        """流式发送请求；断流后携带已输出正文续写，并只交付完整尝试的工具元数据。

        auto_retry=False 用于图片请求首包前的失败：由 AgentLoop 先回退本轮图片，
        不应在这里先重试 5 次，否则用户要等完整退避链才看到回退结果。
        """
        if not self.config.is_configured():
            raise ProviderError("Provider 未配置：请先在设置中填写 base_url / model")

        base_messages = list(messages)
        payload: dict[str, Any] = {
            "model": self.config.model,
            "messages": base_messages,
            "stream": True,
            "temperature": self.config.temperature,
            "max_tokens": self.config.max_tokens if max_tokens is None else max_tokens,
            "stream_options": {"include_usage": True},
        }

        if enable_thinking is not None:
            apply_thinking_protocol(payload, self.config.thinking_protocol, enable_thinking)

        if tools:
            payload["tools"] = tools

        if tools and tool_choice is not None:
            payload["tool_choice"] = tool_choice

        retry_limit = configured_retry_count(
            config,
            "local_auto_retry_count",
            DEFAULT_ERROR_RETRY_COUNT,
        )
        retry_index = 0
        partial_content_parts: list[str] = []
        base_input_token_count: int | None = None
        base_output_token_limit = int(payload["max_tokens"])

        while True:
            partial_content = "".join(partial_content_parts)
            retry_payload = dict(payload)
            retry_payload["messages"] = self._build_continuation_messages(base_messages, partial_content)

            if partial_content:
                if base_input_token_count is None:
                    base_input_token_count = TokenEstimator.count(
                        {"messages": base_messages, "tools": tools or []}
                    )

                retry_input_token_count = TokenEstimator.count(
                    {"messages": retry_payload["messages"], "tools": tools or []}
                )
                added_input_tokens = max(0, retry_input_token_count - base_input_token_count)
                remaining_output_tokens = base_output_token_limit - added_input_tokens

                if remaining_output_tokens <= 0:
                    raise ProviderError(
                        "已输出内容占满本次请求预算，无法安全续写；请重新发送原请求。"
                    )

                retry_payload["max_tokens"] = remaining_output_tokens

            # 工具调用、finish 和 usage 只在一次流完整结束后交付，避免断流重试时
            # 把不完整的工具参数或失败尝试的 usage 混入最终响应。
            deferred_events: list[dict] = []
            visible_output_started = False
            attempt_content_parts: list[str] = []

            try:
                for event in self._stream_chat_once(retry_payload):
                    event_type = str(event.get("type") or "")

                    if event_type == "content":
                        delta = str(event.get("delta") or "")

                        if delta:
                            visible_output_started = True
                            attempt_content_parts.append(delta)

                        yield event
                        continue

                    if event_type == "reasoning_content":
                        if str(event.get("delta") or ""):
                            visible_output_started = True

                        yield event
                        continue

                    if event_type in {"tool_call", "usage", "finish"}:
                        deferred_events.append(event)
                        continue

                    yield event
            except Exception as exc:
                if any(event.get("type") == "finish" for event in deferred_events):
                    for deferred_event in deferred_events:
                        yield deferred_event

                    return

                if not auto_retry or self._cancel_event.is_set() or retry_index >= retry_limit:
                    raise

                partial_content_parts.extend(attempt_content_parts)
                retry_index += 1
                delay_seconds = min(0.25 * (2 ** (retry_index - 1)), 1.0)
                print(
                    f"[LocalProvider] auto_retry provider={self.config.name} model={self.config.model} "
                    f"retry={retry_index}/{retry_limit} wait={delay_seconds:.2f}s "
                    f"visible_output={int(visible_output_started)} "
                    f"continuation_chars={sum(len(part) for part in partial_content_parts)} "
                    f"error={type(exc).__name__}: {str(exc)[:240]}"
                )

                # 显式推一条事件，让用户看到"正在重试"而不是干等。
                yield {
                    "type": "auto_retry",
                    "reason": str(exc),
                    "attempt": retry_index,
                    "limit": retry_limit,
                    "delay_ms": int(delay_seconds * 1000),
                }

                if self._cancel_event.wait(delay_seconds):
                    raise

                continue

            for deferred_event in deferred_events:
                yield deferred_event

            return

    def _post_interruptible(self, url: str, *, headers: dict, json_body: dict) -> requests.Response:
        """发起上游请求，但可被 cancel() 立即打断。

        requests 的同步 post 在连接/等待响应头阶段无法响应取消：用户点了停止，
        线程仍要等满 timeout（默认 120s）才返回。这里把 post 放到后台线程执行，
        主线程按短间隔轮询取消事件；一旦取消就立即抛错，不等 post 自然结束。
        后台线程为 daemon，连接最终失败/成功都不影响主流程退出。
        """
        result: dict[str, Any] = {}

        def _do_post() -> None:
            try:
                result["response"] = self._session.post(
                    url,
                    headers=headers,
                    json=json_body,
                    timeout=self.config.timeout_seconds,
                    stream=True,
                    allow_redirects=False,
                )
            except Exception as exc:  # noqa: BLE001 - 原样带回主线程再包装
                result["error"] = exc

        worker = threading.Thread(target=_do_post, name="nc-provider-connect", daemon=True)
        worker.start()

        while worker.is_alive():
            if self._cancel_event.is_set():
                raise ProviderError("__STREAM_CANCELLED__")

            worker.join(timeout=0.1)

        if self._cancel_event.is_set():
            raise ProviderError("__STREAM_CANCELLED__")

        if "error" in result:
            raise ProviderError(f"Provider 请求失败: {result['error']}") from result["error"]

        return result["response"]

    def _stream_chat_once(self, payload: dict[str, Any]) -> Generator[dict, None, None]:
        """执行一次上游流请求；重试与半截输出保护由 stream_chat 统一处理。"""
        upstream = self._post_interruptible(
            self._completions_url(),
            headers=self._headers(),
            json_body=payload,
        )

        status_code = int(upstream.status_code or 0)

        if 300 <= status_code < 400:
            upstream.close()
            raise ProviderError("Provider redirected; update the configured base_url to the final endpoint")

        if status_code >= 400:
            detail = read_provider_error_detail(upstream)
            upstream.close()
            raise ProviderError(f"Provider HTTP {upstream.status_code}: {detail}")

        if not getattr(upstream, "raw", None):
            upstream.close()
            raise ProviderError("Provider 未返回流式响应")

        with self._response_lock:
            self._current_response = upstream

        try:
            yield from self._iter_sse(upstream)
        finally:
            with self._response_lock:
                if self._current_response is upstream:
                    self._current_response = None

    def _iter_sse(self, upstream: requests.Response) -> Generator[dict, None, None]:
        raw = getattr(upstream, "raw", None)
        buffer = ""
        # 增量解码：避免逐字节 decode 丢多字节 UTF-8（中文 3 字节会被单字节 decode 丢弃）。
        decoder = codecs.getincrementaldecoder("utf-8")(errors="ignore")

        def _read_chunks():
            if raw is not None and hasattr(raw, "stream"):
                for chunk in raw.stream(amt=1, decode_content=False):
                    if self._cancel_event.is_set():
                        break

                    yield chunk
            else:
                for chunk in upstream.iter_content(chunk_size=1):
                    if self._cancel_event.is_set():
                        break

                    yield chunk

        try:
            for chunk in _read_chunks():
                if not chunk:
                    continue

                buffer += decoder.decode(chunk)

                while "\n" in buffer:
                    line, buffer = buffer.split("\n", 1)
                    line = line.strip()

                    if not line.startswith("data:"):
                        continue

                    data = line[5:].strip()

                    if data == "[DONE]":
                        return

                    try:
                        event = json.loads(data)
                    except Exception:
                        continue

                    error_payload = event.get("error")

                    if error_payload:
                        if isinstance(error_payload, dict):
                            error_details = [
                                str(error_payload.get(key) or "").strip()
                                for key in ("code", "type", "message")
                            ]
                            error_detail = " / ".join(part for part in error_details if part)
                        else:
                            error_detail = str(error_payload).strip()

                        raise ProviderError(f"Provider 流式请求错误: {error_detail or '未提供错误详情'}")

                    usage = event.get("usage")

                    if usage:
                        yield {"type": "usage", "usage": usage}

                    choices = event.get("choices") or []

                    if not choices:
                        continue

                    choice = choices[0]
                    delta = choice.get("delta") or {}

                    content = delta.get("content")

                    if content:
                        yield {"type": "content", "delta": content}

                    # 推理模型的思考过程走独立字段，避免界面在思考期间长时间空白。
                    # 上游口径不统一：GLM-5-Base / DeepSeek-R1 用 reasoning_content，
                    # DeepSeek-V4-Flash 等用 reasoning，两个字段都要读，否则思考内容被丢弃。
                    reasoning = delta.get("reasoning_content") or delta.get("reasoning")

                    if reasoning:
                        yield {"type": "reasoning_content", "delta": reasoning}

                    tool_calls = delta.get("tool_calls")

                    if tool_calls:
                        for call in tool_calls:
                            yield {
                                "type": "tool_call",
                                "index": int(call.get("index", 0) or 0),
                                "id": str(call.get("id") or ""),
                                "name": str(((call.get("function") or {}).get("name")) or ""),
                                "arguments_delta": str(((call.get("function") or {}).get("arguments")) or ""),
                            }

                    finish_reason = choice.get("finish_reason")

                    if finish_reason:
                        yield {"type": "finish", "finish_reason": str(finish_reason)}
        finally:
            try:
                upstream.close()
            except Exception:
                pass
