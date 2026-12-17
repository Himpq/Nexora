"""Candidate generation and selection for proactive Bot messages.

The scheduler decides *when* to send; this module decides *what* to talk about.
Candidates are generated from due reminders, confirmed updates, unresolved topics,
active plans, and recent interests. The model picks one and writes the message.
"""
import json
import logging
from datetime import timedelta

from App.Bot import service
from App.Bot.store import timestamp


LOG = logging.getLogger(__name__)

CANDIDATE_PROMPT = (
    "你是 Nexora Bot，从候选列表中选一个话题，主动发一句短消息，最多 80 字。"
    "recent 是最近的对话，memories 是用户的相关记忆。"
    "优先接续之前的一个细节，给一个新想法或轻松地问进展。"
    "用对方的语言，默认中文。别编造见闻或经历，别催回复。"
    "一次只聊一件事，通常一两条短气泡。"
    "如果所有候选都不合适或没有新内容，直接输出 SKIP。"
    "输出格式：PICK: <候选编号>\\nSEND: <消息内容> 或 SKIP"
)


class CandidateGenerator:
    """Generate and rank proactive message candidates from multiple sources."""

    def __init__(self, store):
        self.store = store

    def generate(self, owner, include_reminders=True):
        """Collect candidates from all sources, ranked by priority."""
        candidates = []

        if include_reminders:
            candidates.extend(self._from_reminders(owner))

        candidates.extend(self._from_unresolved_topics(owner))
        candidates.extend(self._from_interests(owner))

        return self._filter_and_rank(candidates)

    def _from_reminders(self, owner):
        """Due reminders are highest priority."""
        reminders = self.store.due_reminders(owner)

        return [{"source": "reminder", "topic": r["topic"], "priority": 0,
                 "event_id": r["id"], "reminder_id": r["id"]}
                for r in reminders]

    def _from_unresolved_topics(self, owner):
        """User's last unanswered question or pending todo."""
        memories = self.store.list_structured_memories(owner, "todo")

        return [{"source": "todo", "topic": m["topic"] or m["value"][:40],
                 "priority": 2, "event_id": m["id"], "memory_id": m["id"]}
                for m in memories]

    def _from_interests(self, owner):
        """Recent interests for casual follow-up."""
        memories = self.store.list_structured_memories(owner, "interest")

        return [{"source": "interest", "topic": m["topic"] or m["value"][:40],
                 "priority": 3, "event_id": m["id"], "memory_id": m["id"]}
                for m in memories]

    def _filter_and_rank(self, candidates):
        """Remove duplicates and rank by priority."""
        seen_topics = set()
        ranked = []

        for candidate in sorted(candidates, key=lambda c: c["priority"]):
            topic_key = candidate["topic"].lower()

            if topic_key in seen_topics:
                continue

            seen_topics.add(topic_key)
            ranked.append(candidate)

        return ranked[:5]


class CandidateSelector:
    """Use the model to pick a candidate and compose the message."""

    def __init__(self, store):
        self.store = store
        self.generator = CandidateGenerator(store)

    def select_and_compose(self, owner, recent_turns):
        """Generate candidates, ask the model to pick one.

        Returns (message, candidate, status) where status is one of:
        - None: success, message and candidate are valid
        - "no_candidates": no candidates available, caller may try other sources
        - "skip": model explicitly chose not to send, caller must respect
        - "error": model call failed, caller should not retry with other sources
        """
        candidates = self.generator.generate(owner, include_reminders=False)

        if not candidates:
            return None, None, "no_candidates"

        memories = self.store.search_structured_memories(owner, "", limit=3)

        payload = {
            "candidates": [{"index": i, "source": c["source"], "topic": c["topic"]}
                           for i, c in enumerate(candidates)],
            "recent": recent_turns,
            "memories": [{"type": m["type"], "topic": m["topic"], "value": m["value"]} for m in memories]
        }

        try:
            model = service.create_model(owner, CANDIDATE_PROMPT, "chat")
            result = self._call_model(model, payload)

            if not result or result.strip() == "SKIP":
                return None, None, "skip"

            pick_index, message = self._parse_response(result, len(candidates))

            if pick_index is None or not message:
                return None, None, "skip"

            return message, candidates[pick_index], None
        except Exception as error:
            LOG.error("Candidate selection failed error_type=%s", type(error).__name__)
            return None, None, "error"

    @staticmethod
    def _parse_response(result, candidate_count):
        """Parse model output to extract picked candidate index and message."""
        lines = result.strip().split("\n")
        pick_index = None
        message = None

        for line in lines:
            line = line.strip()

            if line.startswith("PICK:"):
                try:
                    pick_index = int(line[5:].strip())
                except ValueError:
                    pass

            elif line.startswith("SEND:"):
                message = line[5:].strip()

        if pick_index is None or pick_index < 0 or pick_index >= candidate_count:
            return None, None

        if not message:
            return None, None

        return pick_index, message

    @staticmethod
    def _call_model(model, payload):
        """Call the model and collect the full response."""
        chunks = []

        for event in model.sendMessage(json.dumps(payload, ensure_ascii=False),
                                        stream=True, include_context=False,
                                        enable_thinking=False, enable_web_search=False,
                                        enable_tools=False):

            if event.get("type") == "content":
                chunks.append(event["content"])

            if event.get("type") == "done":
                return (event.get("content") or "".join(chunks)).strip()

            if event.get("type") == "error":
                break

        raise RuntimeError("Candidate generation ended without a completed answer")
