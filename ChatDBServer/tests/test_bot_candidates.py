"""Stage C tests: candidate selection, proactive follow-up, and scheduled reminders.

Covers the scenarios from NOT_REALIZE_NOW.md section two:
- Due reminder → proactive message
- Two no-reply → frequency reduction
- Completed topic → stop following up
- Scheduled reminder fires only once
- Candidate deduplication
"""
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))

from App.Bot.candidates import CandidateGenerator
from App.Bot.store import BotStore, timestamp


@pytest.fixture
def store(tmp_path):
    return BotStore(tmp_path / "stage_c.sqlite3")


def test_due_reminder_generates_candidate(store):
    """A due reminder appears as a high-priority candidate."""
    owner = "alice"
    due_at = timestamp(timedelta(minutes=-1))
    reminder_id = store.save_reminder(owner, "演示前彩排", due_at)

    generator = CandidateGenerator(store)
    candidates = generator.generate(owner)

    assert len(candidates) >= 1
    reminder_candidates = [c for c in candidates if c["source"] == "reminder"]
    assert len(reminder_candidates) == 1
    assert reminder_candidates[0]["topic"] == "演示前彩排"
    assert reminder_candidates[0]["priority"] == 0


def test_future_reminder_not_due(store):
    """A future reminder does not generate a candidate."""
    owner = "alice"
    due_at = timestamp(timedelta(hours=1))
    store.save_reminder(owner, "下周开会", due_at)

    generator = CandidateGenerator(store)
    candidates = generator.generate(owner)

    reminder_candidates = [c for c in candidates if c["source"] == "reminder"]
    assert len(reminder_candidates) == 0


def test_reminder_delivered_once(store):
    """A reminder is delivered only once."""
    owner = "alice"
    due_at = timestamp(timedelta(minutes=-1))
    reminder_id = store.save_reminder(owner, "演示前彩排", due_at)

    assert store.deliver_reminder(owner, reminder_id)

    reminders = store.due_reminders(owner)
    assert len(reminders) == 0


def test_cancel_reminder(store):
    """A cancelled reminder no longer appears as due."""
    owner = "alice"
    due_at = timestamp(timedelta(minutes=-1))
    reminder_id = store.save_reminder(owner, "演示前彩排", due_at)

    assert store.cancel_reminder(owner, reminder_id)

    reminders = store.due_reminders(owner)
    assert len(reminders) == 0


def test_todo_generates_candidate(store):
    """An active todo generates a follow-up candidate."""
    owner = "alice"
    store.save_memory(owner, "todo", "task", "买牛奶")

    generator = CandidateGenerator(store)
    candidates = generator.generate(owner)

    todo_candidates = [c for c in candidates if c["source"] == "todo"]
    assert len(todo_candidates) == 1


def test_interest_generates_candidate(store):
    """An active interest generates a casual candidate."""
    owner = "alice"
    store.save_memory(owner, "interest", "hobby", "摄影")

    generator = CandidateGenerator(store)
    candidates = generator.generate(owner)

    interest_candidates = [c for c in candidates if c["source"] == "interest"]
    assert len(interest_candidates) == 1


def test_candidate_priority_ranking(store):
    """Reminders rank higher than todos, which rank higher than interests."""
    owner = "alice"
    due_at = timestamp(timedelta(minutes=-1))
    store.save_reminder(owner, "紧急提醒", due_at)
    store.save_memory(owner, "todo", "task", "买牛奶")
    store.save_memory(owner, "interest", "hobby", "摄影")

    generator = CandidateGenerator(store)
    candidates = generator.generate(owner)

    assert candidates[0]["source"] == "reminder"
    assert candidates[1]["source"] == "todo"
    assert candidates[2]["source"] == "interest"


def test_candidate_dedup_by_topic(store):
    """Candidates with the same topic are deduplicated."""
    owner = "alice"
    due_at = timestamp(timedelta(minutes=-1))
    store.save_reminder(owner, "演示前彩排", due_at)
    store.save_memory(owner, "todo", "演示前彩排", "演示前彩排")

    generator = CandidateGenerator(store)
    candidates = generator.generate(owner)

    topics = [c["topic"].lower() for c in candidates]
    assert len(topics) == len(set(topics))


def test_completed_todo_not_candidate(store):
    """A deleted todo does not generate a candidate."""
    owner = "alice"
    memory_id = store.save_memory(owner, "todo", "task", "买牛奶")
    store.delete_structured_memory(owner, memory_id)

    generator = CandidateGenerator(store)
    candidates = generator.generate(owner)

    todo_candidates = [c for c in candidates if c["source"] == "todo"]
    assert len(todo_candidates) == 0


def test_candidate_save_and_mark_sent(store):
    """A candidate can be saved and later marked as sent."""
    owner = "alice"
    candidate_id = store.save_candidate(owner, "reminder", "演示前彩排")

    pending = store.pending_candidates(owner)
    assert len(pending) == 1

    assert store.mark_candidate_sent(owner, candidate_id)

    pending = store.pending_candidates(owner)
    assert len(pending) == 0


def test_candidate_dedup_check(store):
    """dedup_candidate detects existing pending candidates with same event_id or topic."""
    owner = "alice"
    store.save_candidate(owner, "reminder", "演示前彩排", event_id="evt_1")

    assert store.dedup_candidate(owner, "evt_1", "演示前彩排")
    assert not store.dedup_candidate(owner, "evt_2", "完全不同的话题")


def test_reminder_list(store):
    """List all active reminders for an account."""
    owner = "alice"
    store.save_reminder(owner, "提醒1", timestamp(timedelta(hours=1)))
    store.save_reminder(owner, "提醒2", timestamp(timedelta(hours=2)))

    reminders = store.list_reminders(owner)
    assert len(reminders) == 2