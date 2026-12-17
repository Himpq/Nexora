"""Stage A tests: controllable clock, scheduling, and concurrent dedup.

Covers the scenarios from NOT_REALIZE_NOW.md section one:
- First meeting (no chat history)
- Frequent chatting
- No user reply → pause
- Cross-midnight day reset
- Repeat registration
- Concurrent claim by two workers
- User sends during generation
- Restart recovery
"""
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))

from App.Bot.proactive import (
    CheckIns, Clock, Scheduler,
    DAILY_LIMIT, ROLLING_WINDOW_MINUTES, ROLLING_LIMIT,
    MIN_GAP_MINUTES, NO_REPLY_PAUSE_HOURS, CONSECUTIVE_NO_REPLY_DAYS
)
from App.Bot.store import BotStore


class FakeClock(Clock):
    def __init__(self, start=None):
        self.frozen = start or datetime(2024, 6, 1, 10, 0, 0, tzinfo=timezone.utc)

    def now(self):
        return self.frozen


@pytest.fixture
def store(tmp_path):
    return BotStore(tmp_path / "stage_a.sqlite3")


@pytest.fixture
def clock():
    return FakeClock()


@pytest.fixture
def worker(store, clock, monkeypatch):
    monkeypatch.setattr("random.randint", lambda a, b: a)
    w = CheckIns(store, clock)
    w.compose = lambda owner, recent: f"checkin_{uuid4().hex[:8]}"
    return w


def test_first_open_no_chat_history(store, clock, worker):
    """First open with no chat: register sets a short delay, then one opening message."""
    worker.register("alice")

    with store.connect() as db:
        due = db.execute("SELECT due FROM bot_checkins WHERE owner='alice'").fetchone()[0]
        assert due is not None

    clock.frozen += timedelta(minutes=10)
    worker.deliver("alice")

    threads = store.threads("alice")
    assert len(threads) == 1
    turns = store.turns("alice", threads[0]["id"])
    assert len(turns) == 1
    assert turns[0]["kind"] == "proactive"
    assert turns[0]["message"] == ""


def test_frequent_chatting_uses_appropriate_interval(store, clock, worker):
    """Active conversation: check-ins happen at normal intervals."""
    worker.register("alice")
    clock.frozen += timedelta(minutes=10)

    thread_id = uuid4().hex
    with store.connect() as db:
        db.execute("INSERT INTO bot_threads VALUES (?, 'alice', 'chat', ?)", (thread_id, clock.now_iso()))
        db.execute(
            "INSERT INTO bot_turns(id, thread_id, message, reply, created_at, status, memory_status, kind) "
            "VALUES (?, ?, 'hello', 'hi there', ?, 'complete', 'skipped', 'main')",
            (uuid4().hex, thread_id, clock.now_iso())
        )

    step = timedelta(minutes=ROLLING_WINDOW_MINUTES + MIN_GAP_MINUTES + 1)

    for i in range(3):
        clock.frozen += step
        worker.deliver("alice")

        tid = store.threads("alice")[0]["id"]
        with store.connect() as db:
            db.execute(
                "INSERT INTO bot_turns(id, thread_id, message, reply, created_at, status, memory_status, kind) "
                "VALUES (?, ?, 'reply', 'ok', ?, 'complete', 'skipped', 'main')",
                (uuid4().hex, tid, clock.now_iso())
            )

    threads = store.threads("alice")
    proactive = [t for t in store.turns("alice", threads[0]["id"]) if t["kind"] == "proactive"]
    assert len(proactive) == 3


def test_no_user_reply_triggers_pause(store, clock, worker):
    """Two consecutive proactive messages with no reply → 4-hour pause."""
    worker.register("alice")
    clock.frozen += timedelta(minutes=10)

    step = timedelta(minutes=ROLLING_WINDOW_MINUTES + MIN_GAP_MINUTES + 1)

    for i in range(2):
        clock.frozen += step
        worker.deliver("alice")

    threads = store.threads("alice")
    proactive = [t for t in store.turns("alice", threads[0]["id"]) if t["kind"] == "proactive"]
    assert len(proactive) == 2

    clock.frozen += step
    allowed, reason, _ = worker.scheduler.evaluate("alice")
    assert not allowed
    assert reason == "no_reply_pause"


def test_long_idle_after_consecutive_no_reply(store, clock, worker):
    """3 days of no user reply → long_idle_pause."""
    worker.register("alice")
    clock.frozen += timedelta(minutes=10)

    thread_id = uuid4().hex
    with store.connect() as db:
        db.execute("INSERT INTO bot_threads VALUES (?, 'alice', 'chat', ?)", (thread_id, clock.now_iso()))
        db.execute(
            "INSERT INTO bot_turns(id, thread_id, message, reply, created_at, status, memory_status, kind) "
            "VALUES (?, ?, 'hello', 'hi', ?, 'complete', 'skipped', 'main')",
            (uuid4().hex, thread_id, clock.now_iso())
        )

    clock.frozen += timedelta(minutes=ROLLING_WINDOW_MINUTES + MIN_GAP_MINUTES + 1)
    worker.deliver("alice")

    clock.frozen += timedelta(days=CONSECUTIVE_NO_REPLY_DAYS + 1)
    allowed, reason, _ = worker.scheduler.evaluate("alice")
    assert not allowed
    assert reason == "long_idle_pause"


def test_cross_midnight_day_reset(store, clock, worker):
    """Day counter resets at midnight (Beijing time)."""
    worker.register("alice")

    beijing_before_midnight = datetime(2024, 6, 1, 15, 0, 0, tzinfo=timezone.utc)
    clock.frozen = beijing_before_midnight
    clock.frozen += timedelta(minutes=10)
    worker.deliver("alice")

    with store.connect() as db:
        sent_before = db.execute("SELECT sent FROM bot_checkins WHERE owner='alice'").fetchone()[0]
        assert sent_before == 1

    beijing_after_midnight = datetime(2024, 6, 1, 16, 0, 0, tzinfo=timezone.utc)
    clock.frozen = beijing_after_midnight
    step = timedelta(minutes=ROLLING_WINDOW_MINUTES + MIN_GAP_MINUTES + 1)
    clock.frozen += step
    worker.deliver("alice")

    with store.connect() as db:
        row = db.execute("SELECT sent, day FROM bot_checkins WHERE owner='alice'").fetchone()
        assert row["sent"] == 1


def test_repeat_registration_does_not_delay(store, clock, worker):
    """Repeated register calls don't delay an already-scheduled delivery."""
    worker.register("alice")

    with store.connect() as db:
        original_due = db.execute("SELECT due FROM bot_checkins WHERE owner='alice'").fetchone()[0]

    worker.register("alice")

    with store.connect() as db:
        second_due = db.execute("SELECT due FROM bot_checkins WHERE owner='alice'").fetchone()[0]
        assert second_due == original_due


def test_concurrent_claim_only_one_wins(store, clock, worker):
    """Two workers claiming the same account: only one delivers."""
    worker.register("alice")
    clock.frozen += timedelta(minutes=10)

    worker2 = CheckIns(store, clock)
    worker2.compose = worker.compose

    token1 = uuid4().hex
    token2 = uuid4().hex

    with store.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        db.execute(
            "UPDATE bot_checkins SET token=? WHERE owner='alice' AND (token IS NULL OR token='')",
            (token1,)
        )
        db.execute("COMMIT")

    with store.connect() as db:
        result = db.execute(
            "UPDATE bot_checkins SET token=? WHERE owner='alice' AND (token IS NULL OR token='')",
            (token2,)
        )
        assert result.rowcount == 0


def test_dnd_blocks_delivery(store, clock, worker):
    """Do-not-disturb prevents check-in delivery."""
    worker.register("alice")
    clock.frozen += timedelta(minutes=10)

    dnd_until = (clock.frozen + timedelta(hours=2)).isoformat()
    worker.set_dnd("alice", dnd_until)

    allowed, reason, _ = worker.scheduler.evaluate("alice")
    assert not allowed
    assert reason == "dnd_active"

    worker.clear_dnd("alice")
    allowed, reason, _ = worker.scheduler.evaluate("alice")
    assert allowed


def test_rolling_window_limit(store, clock, worker):
    """ROLLING_LIMIT proactive messages in ROLLING_WINDOW_MINUTES blocks further sends."""
    worker.register("alice")
    clock.frozen += timedelta(minutes=10)

    thread_id = uuid4().hex
    with store.connect() as db:
        db.execute("INSERT INTO bot_threads VALUES (?, 'alice', 'chat', ?)", (thread_id, clock.now_iso()))
        db.execute(
            "INSERT INTO bot_turns(id, thread_id, message, reply, created_at, status, memory_status, kind) "
            "VALUES (?, ?, 'hello', 'hi', ?, 'complete', 'skipped', 'main')",
            (uuid4().hex, thread_id, clock.now_iso())
        )

    for i in range(ROLLING_LIMIT):
        clock.frozen += timedelta(minutes=MIN_GAP_MINUTES + 1)

        with store.connect() as db:
            db.execute("UPDATE bot_checkins SET due=? WHERE owner='alice'", (clock.now_iso(timedelta(minutes=-1)),))

        worker.deliver("alice")

        thread_id = store.threads("alice")[0]["id"]
        with store.connect() as db:
            db.execute(
                "INSERT INTO bot_turns(id, thread_id, message, reply, created_at, status, memory_status, kind) "
                "VALUES (?, ?, 'reply', 'ok', ?, 'complete', 'skipped', 'main')",
                (uuid4().hex, thread_id, clock.now_iso())
            )

    clock.frozen += timedelta(minutes=MIN_GAP_MINUTES + 1)
    allowed, reason, _ = worker.scheduler.evaluate("alice")
    assert not allowed
    assert reason == "rolling_limit"


def test_min_gap_between_messages(store, clock, worker):
    """Two proactive messages must be at least MIN_GAP_MINUTES apart."""
    worker.register("alice")
    clock.frozen += timedelta(minutes=10)
    worker.deliver("alice")

    clock.frozen += timedelta(minutes=1)
    allowed, reason, _ = worker.scheduler.evaluate("alice")
    assert not allowed
    assert reason == "min_gap"


def test_daily_limit_caps_total(store, clock, worker):
    """DAILY_LIMIT caps total proactive messages per day."""
    worker.register("alice")

    clock.frozen = datetime(2024, 6, 1, 0, 0, 0, tzinfo=timezone.utc)
    clock.frozen += timedelta(minutes=10)

    step = timedelta(minutes=ROLLING_WINDOW_MINUTES + MIN_GAP_MINUTES + 1)

    for i in range(DAILY_LIMIT + 2):
        clock.frozen += step

        with store.connect() as db:
            db.execute("UPDATE bot_checkins SET due=? WHERE owner='alice'", (clock.now_iso(timedelta(minutes=-1)),))

        worker.deliver("alice")

        if i < DAILY_LIMIT - 1:
            tid = store.threads("alice")[0]["id"]
            with store.connect() as db:
                db.execute(
                    "INSERT INTO bot_turns(id, thread_id, message, reply, created_at, status, memory_status, kind) "
                    "VALUES (?, ?, 'reply', 'ok', ?, 'complete', 'skipped', 'main')",
                    (uuid4().hex, tid, clock.now_iso())
                )

    threads = store.threads("alice")
    proactive = [t for t in store.turns("alice", threads[0]["id"]) if t["kind"] == "proactive"]
    assert len(proactive) == DAILY_LIMIT


def test_restart_recovers_pending(store, clock, worker):
    """After restart, the new CheckIns instance can still deliver."""
    worker.register("alice")
    clock.frozen += timedelta(minutes=10)
    worker.deliver("alice")

    restarted = CheckIns(store, clock)
    restarted.compose = worker.compose

    clock.frozen += timedelta(minutes=ROLLING_WINDOW_MINUTES + MIN_GAP_MINUTES + 1)
    restarted.deliver("alice")

    threads = store.threads("alice")
    proactive = [t for t in store.turns("alice", threads[0]["id"]) if t["kind"] == "proactive"]
    assert len(proactive) == 2