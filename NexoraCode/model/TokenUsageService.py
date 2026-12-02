"""Token 用量按天聚合。

数据源是本地会话文件里的 assistant 消息 metadata：

    io_tokens_cumulative  单次请求内跨工具轮次的累计用量
    response_trace_id     请求分组标识
    round_index           该请求内的轮次序号
    timestamp             消息时间（ISO 字符串或 Unix 浮点，部分消息缺失）

同一次请求会落多条 assistant 消息（每个工具轮次一条），每条都带 cumulative。
cumulative 在请求内单调递增，所以「该请求的总用量」= 最后一轮的 cumulative.total。
直接把所有消息的 cumulative 相加会把同一请求重复计几十次。

消息自身没有 timestamp 时，归到所属会话的 created_at 那天：这些消息确实产生在
那个会话里，按会话创建日归属是唯一有依据的定位方式，不是猜测。
"""

import datetime
import glob
import json
import os


class TokenUsageService:
    """从本地会话文件聚合按天 Token 用量。"""

    def __init__(self, conversations_dir: str):
        self._conversations_dir = conversations_dir

    def daily_totals(self) -> dict:
        """返回 {"days": [{"date": "YYYY-MM-DD", "tokens": int}, ...], "total": int}。

        只返回有实际用量的日期，缺失的日期由前端日历图渲染成空白格。
        """
        by_day: dict[str, int] = {}

        for path in self._conversation_files():
            for day, tokens in self._conversation_daily(path).items():
                by_day[day] = by_day.get(day, 0) + tokens

        days = [
            {"date": day, "tokens": by_day[day]}
            for day in sorted(by_day)
        ]

        return {"days": days, "total": sum(by_day.values())}

    def _conversation_files(self) -> list[str]:
        pattern = os.path.join(self._conversations_dir, "*.json")

        return [
            path for path in glob.glob(pattern)
            if os.path.basename(path) != "index.json"
        ]

    def _conversation_daily(self, path: str) -> dict[str, int]:
        """聚合单个会话文件里每个请求的用量，按日期归并。"""
        conversation = self._load(path)

        if conversation is None:
            return {}

        fallback_day = self._format_day(conversation.get("created_at"))
        file_key = os.path.basename(path)
        requests: dict[str, dict] = {}

        for index, message in enumerate(conversation.get("messages") or []):
            record = self._read_usage_record(message, file_key, index)

            if record is None:
                continue

            trace_id, round_index, total, day = record
            current = requests.get(trace_id)

            # 只保留轮次最大的那条：它的 cumulative 覆盖了整个请求。
            if current is None or round_index >= current["round"]:
                requests[trace_id] = {"round": round_index, "total": total, "day": day}

        by_day: dict[str, int] = {}

        for request in requests.values():
            day = request["day"] or fallback_day

            if not day:
                continue

            by_day[day] = by_day.get(day, 0) + request["total"]

        return by_day

    @staticmethod
    def _load(path: str) -> dict | None:
        try:
            with open(path, encoding="utf-8") as handle:
                data = json.load(handle)
        except (OSError, json.JSONDecodeError):
            return None

        return data if isinstance(data, dict) else None

    @staticmethod
    def _read_usage_record(message: object, file_key: str, index: int) -> tuple[str, int, int, str] | None:
        """从单条消息里取出 (trace_id, round_index, total_tokens, day)。

        没有 cumulative 的消息（用户消息、工具结果）不参与统计，返回 None。
        """
        if not isinstance(message, dict):
            return None

        metadata = message.get("metadata")

        if not isinstance(metadata, dict):
            return None

        cumulative = metadata.get("io_tokens_cumulative")

        if not isinstance(cumulative, dict):
            return None

        trace_id = str(metadata.get("response_trace_id") or "").strip()
        total = max(0, int(cumulative.get("total") or 0))
        round_index = max(0, int(metadata.get("round_index") or 0))
        day = TokenUsageService._format_day(message.get("timestamp"))

        # 没有 trace_id 的老数据：用「文件 + 消息下标」当唯一键，避免互相覆盖。
        if not trace_id:
            trace_id = "%s#%d" % (file_key, index)

        return trace_id, round_index, total, day

    @staticmethod
    def _format_day(raw: object) -> str:
        """把两种时间格式统一成 YYYY-MM-DD；无法识别时返回空串。"""
        if raw is None or raw == "":
            return ""

        if isinstance(raw, (int, float)):
            return datetime.datetime.fromtimestamp(float(raw)).strftime("%Y-%m-%d")

        try:
            return datetime.datetime.fromisoformat(str(raw).strip()).strftime("%Y-%m-%d")
        except ValueError:
            return ""
