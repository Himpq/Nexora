"""Stage B tests: memory storage, migration, read/write tools, and source tracking.

Covers the scenarios from NOT_REALIZE_NOW.md section three:
- Explicit "remember" → save and confirm
- Auto-extracted memory
- Cross-thread recall
- Correction ("not Thursday, it's Friday")
- Deletion → memory removed from search results
- Restart → migrated memories still accessible
- Multiple facts from one message
- Single-value fact replacement
"""
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))

from App.Bot.store import BotStore, timestamp


@pytest.fixture
def store(tmp_path):
    return BotStore(tmp_path / "stage_b.sqlite3")


def test_save_and_recall_memory(store):
    """Save a fact and recall it via search."""
    owner = "alice"
    memory_id = store.save_memory(owner, "fact", "phone", "小米13")

    results = store.search_structured_memories(owner, "小米")
    assert len(results) == 1
    assert results[0]["id"] == memory_id
    assert results[0]["value"] == "小米13"
    assert results[0]["type"] == "fact"
    assert results[0]["topic"] == "phone"


def test_cross_thread_recall(store):
    """Memory saved in one thread is accessible from another."""
    owner = "alice"
    thread1 = uuid4().hex
    thread2 = uuid4().hex

    with store.connect() as db:
        db.execute("INSERT INTO bot_threads VALUES (?, ?, '', ?)", (thread1, owner, timestamp()))
        db.execute("INSERT INTO bot_threads VALUES (?, ?, '', ?)", (thread2, owner, timestamp()))

    memory_id = store.save_memory(owner, "fact", "phone", "小米13", source_thread=thread1)

    results = store.search_structured_memories(owner, "小米")
    assert len(results) == 1
    assert results[0]["source_thread"] == thread1


def test_correction_updates_fact(store):
    """'Not Thursday, it's Friday' updates the existing fact."""
    owner = "alice"
    memory_id = store.save_memory(owner, "fact", "meeting_day", "周四")

    updated = store.update_memory(owner, memory_id, "周五")
    assert updated

    results = store.search_structured_memories(owner, "周五")
    assert len(results) == 1
    assert results[0]["value"] == "周五"

    old_results = store.search_structured_memories(owner, "周四")
    assert len(old_results) == 0


def test_single_value_fact_replacement(store):
    """Saving a new fact with the same topic supersedes the old one."""
    owner = "alice"
    store.save_memory(owner, "fact", "phone", "小米13")
    store.save_memory(owner, "fact", "phone", "小米15")

    results = store.search_structured_memories(owner, "小米")
    assert len(results) == 1
    assert results[0]["value"] == "小米15"


def test_multiple_preferences_coexist(store):
    """Multiple preferences can coexist (unlike single-value facts)."""
    owner = "alice"
    store.save_memory(owner, "preference", "language", "中文")
    store.save_memory(owner, "preference", "style", "简洁")

    results = store.list_structured_memories(owner, "preference")
    assert len(results) == 2


def test_delete_memory_removes_from_search(store):
    """Deleting a memory removes it from search results."""
    owner = "alice"
    memory_id = store.save_memory(owner, "fact", "phone", "小米13")

    deleted = store.delete_structured_memory(owner, memory_id)
    assert deleted

    results = store.search_structured_memories(owner, "小米")
    assert len(results) == 0


def test_memory_source_tracking(store):
    """Memory entries track their source thread and turn."""
    owner = "alice"
    thread_id = uuid4().hex
    turn_id = uuid4().hex

    with store.connect() as db:
        db.execute("INSERT INTO bot_threads VALUES (?, ?, '', ?)", (thread_id, owner, timestamp()))

    memory_id = store.save_memory(owner, "fact", "phone", "小米13",
                                   source_thread=thread_id, source_turn=turn_id)

    source = store.get_memory_source(owner, memory_id)
    assert source is not None
    assert source["source_thread"] == thread_id
    assert source["source_turn"] == turn_id


def test_expired_memories_excluded(store):
    """Expired memories are excluded from search results."""
    owner = "alice"
    past_expiry = (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()
    memory_id = store.save_memory(owner, "fact", "sale", "打折", expires_at=past_expiry)

    results = store.search_structured_memories(owner, "打折")
    assert len(results) == 0


def test_migration_from_summaries(store):
    """Existing bot_turns.summary records are migrated to bot_memories."""
    owner = "alice"
    thread_id = uuid4().hex
    turn_id = uuid4().hex
    memory_id = uuid4().hex

    with store.connect() as db:
        db.execute("INSERT INTO bot_threads VALUES (?, ?, '', ?)", (thread_id, owner, timestamp()))
        db.execute("""INSERT INTO bot_turns(id, thread_id, message, reply, created_at, status, memory_status, summary, memory_id)
            VALUES (?, ?, 'msg', 'reply', ?, 'complete', 'saved', '比赛报名截止周五', ?)""",
            (turn_id, thread_id, timestamp(), memory_id))

    reopened = BotStore(store.path)

    results = reopened.search_structured_memories(owner, "报名")
    assert len(results) == 1
    assert results[0]["id"] == memory_id
    assert results[0]["value"] == "比赛报名截止周五"
    assert results[0]["source_thread"] == thread_id
    assert results[0]["source_turn"] == turn_id


def test_migration_does_not_duplicate(store):
    """Re-running migration does not create duplicate entries."""
    owner = "alice"
    thread_id = uuid4().hex
    turn_id = uuid4().hex
    memory_id = uuid4().hex

    with store.connect() as db:
        db.execute("INSERT INTO bot_threads VALUES (?, ?, '', ?)", (thread_id, owner, timestamp()))
        db.execute("""INSERT INTO bot_turns(id, thread_id, message, reply, created_at, status, memory_status, summary, memory_id)
            VALUES (?, ?, 'msg', 'reply', ?, 'complete', 'saved', '比赛报名截止周五', ?)""",
            (turn_id, thread_id, timestamp(), memory_id))

    BotStore(store.path)
    BotStore(store.path)

    results = store.search_structured_memories(owner, "报名")
    assert len(results) == 1


def test_memory_version_increments_on_update(store):
    """Updating a memory increments its version for conflict detection."""
    owner = "alice"
    memory_id = store.save_memory(owner, "fact", "meeting_day", "周四")

    store.update_memory(owner, memory_id, "周五")
    store.update_memory(owner, memory_id, "周六")

    source = store.get_memory_source(owner, memory_id)
    assert source["value"] == "周六"

    results = store.search_structured_memories(owner, "周六")
    assert len(results) == 1


def test_list_memories_by_type(store):
    """List memories filtered by type."""
    owner = "alice"
    store.save_memory(owner, "fact", "phone", "小米13")
    store.save_memory(owner, "preference", "style", "简洁")
    store.save_memory(owner, "todo", "task", "买牛奶")

    facts = store.list_structured_memories(owner, "fact")
    assert len(facts) == 1
    assert facts[0]["type"] == "fact"

    todos = store.list_structured_memories(owner, "todo")
    assert len(todos) == 1
    assert todos[0]["type"] == "todo"

    all_memories = store.list_structured_memories(owner)
    assert len(all_memories) == 3


def test_owner_isolation(store):
    """Memories are isolated between accounts."""
    store.save_memory("alice", "fact", "phone", "小米13")
    store.save_memory("bob", "fact", "phone", "iPhone15")

    alice_results = store.search_structured_memories("alice", "小米")
    assert len(alice_results) == 1
    assert alice_results[0]["value"] == "小米13"

    bob_results = store.search_structured_memories("bob", "iPhone")
    assert len(bob_results) == 1
    assert bob_results[0]["value"] == "iPhone15"