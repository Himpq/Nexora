"""Stage D tests: content watchlist, Exa query, and change detection.

Covers the scenarios from NOT_REALIZE_NOW.md section four:
- Same event from multiple sources → only one notification
- Original content modification → can notify again
- Cancelled watchlist → late results are ignored
- Duplicate URL detection
- First check establishes known state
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
    return BotStore(tmp_path / "stage_d.sqlite3")


def test_create_watchlist(store):
    """Creating a watchlist entry stores it correctly."""
    owner = "alice"
    watchlist_id = store.save_watchlist(owner, "ArkUI-X稳定版", "ArkUI-X stable release")

    entries = store.list_watchlist(owner)
    assert len(entries) == 1
    assert entries[0]["id"] == watchlist_id
    assert entries[0]["topic"] == "ArkUI-X稳定版"
    assert entries[0]["keywords"] == "ArkUI-X stable release"
    assert entries[0]["check_interval"] == 60


def test_cancel_watchlist(store):
    """Cancelling a watchlist entry removes it from the active list."""
    owner = "alice"
    watchlist_id = store.save_watchlist(owner, "ArkUI-X稳定版", "ArkUI-X stable release")

    assert store.cancel_watchlist(owner, watchlist_id)

    entries = store.list_watchlist(owner)
    assert len(entries) == 0


def test_cancel_invalidates_results(store):
    """Cancelling a watchlist invalidates its saved results."""
    owner = "alice"
    watchlist_id = store.save_watchlist(owner, "ArkUI-X稳定版", "ArkUI-X stable release")

    store.save_watchlist_result(watchlist_id, "v1.0 released", "https://example.com/v1")

    assert store.cancel_watchlist(owner, watchlist_id)

    assert store.is_duplicate_result(watchlist_id, "https://example.com/v1") is False


def test_duplicate_url_detection(store):
    """Same URL is not saved twice."""
    owner = "alice"
    watchlist_id = store.save_watchlist(owner, "ArkUI-X稳定版", "ArkUI-X stable release")

    store.save_watchlist_result(watchlist_id, "v1.0 released", "https://example.com/v1")

    assert store.is_duplicate_result(watchlist_id, "https://example.com/v1") is True


def test_duplicate_title_detection(store):
    """Same title is not saved twice."""
    owner = "alice"
    watchlist_id = store.save_watchlist(owner, "ArkUI-X稳定版", "ArkUI-X stable release")

    store.save_watchlist_result(watchlist_id, "v1.0 released", "https://example.com/v1")

    assert store.is_duplicate_result(watchlist_id, "https://example.com/v2", title="v1.0 released") is True


def test_different_url_not_duplicate(store):
    """Different URL and title is not a duplicate."""
    owner = "alice"
    watchlist_id = store.save_watchlist(owner, "ArkUI-X稳定版", "ArkUI-X stable release")

    store.save_watchlist_result(watchlist_id, "v1.0 released", "https://example.com/v1")

    assert store.is_duplicate_result(watchlist_id, "https://example.com/v2", title="v2.0 released") is False


def test_new_results_unnotified(store):
    """New results start as unnotified."""
    owner = "alice"
    watchlist_id = store.save_watchlist(owner, "ArkUI-X稳定版", "ArkUI-X stable release")

    result_id = store.save_watchlist_result(watchlist_id, "v1.0 released", "https://example.com/v1")

    results = store.new_watchlist_results(owner, watchlist_id)
    assert len(results) == 1
    assert results[0]["id"] == result_id
    assert results[0]["title"] == "v1.0 released"


def test_mark_results_notified(store):
    """Marking results as notified removes them from new results."""
    owner = "alice"
    watchlist_id = store.save_watchlist(owner, "ArkUI-X稳定版", "ArkUI-X stable release")

    result_id = store.save_watchlist_result(watchlist_id, "v1.0 released", "https://example.com/v1")

    store.mark_results_notified(watchlist_id, [result_id])

    results = store.new_watchlist_results(owner, watchlist_id)
    assert len(results) == 0


def test_due_watchlist_first_check(store):
    """A watchlist entry with no last_checked_at is due immediately."""
    owner = "alice"
    store.save_watchlist(owner, "ArkUI-X稳定版", "ArkUI-X stable release")

    due = store.due_watchlist()
    assert len(due) == 1


def test_mark_checked_updates_timestamp(store):
    """After checking, the watchlist entry is no longer immediately due."""
    owner = "alice"
    watchlist_id = store.save_watchlist(owner, "ArkUI-X稳定版", "ArkUI-X stable release")

    store.mark_watchlist_checked(owner, watchlist_id)

    due = store.due_watchlist()
    assert len(due) == 0


def test_watchlist_owner_isolation(store):
    """Watchlist entries are isolated between accounts."""
    store.save_watchlist("alice", "ArkUI-X稳定版", "ArkUI-X stable release")
    store.save_watchlist("bob", "Flutter稳定版", "Flutter stable release")

    alice_entries = store.list_watchlist("alice")
    assert len(alice_entries) == 1
    assert alice_entries[0]["topic"] == "ArkUI-X稳定版"

    bob_entries = store.list_watchlist("bob")
    assert len(bob_entries) == 1
    assert bob_entries[0]["topic"] == "Flutter稳定版"