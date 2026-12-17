"""Integration tests covering end-to-end proactive messaging flows.

These tests verify the full pipeline: scheduler → candidate selection →
reminder delivery → DND re-check → message delivery → reminder/watchlist status update.
"""
import json
import sys
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pytest
from flask import Flask


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))

from App.Bot import routes, service
from App.Bot.store import BotStore, timestamp
from basis.Permission import session_auth


class FakeModel:
    def __init__(self, *args, **kwargs):
        self.model_name = "test-model"
        self.provider = "test"
        self.handlers = {}

    def _provider_use_responses_api(self, provider):
        return True

    def register_external_function_tool(self, definition, handler):
        self.handlers[definition["name"]] = handler

    def configure_external_tool_execution(self, **kwargs):
        self.options = kwargs


@pytest.fixture
def app(tmp_path, monkeypatch):
    app = Flask(__name__)
    app.config.update(TESTING=True, SECRET_KEY="bot-test-only", BOT_DATABASE_PATH=tmp_path / "bot.sqlite3")
    app.register_blueprint(routes.bot_bp)
    monkeypatch.setattr(session_auth, "load_users", lambda: {"alice": {}})
    with ThreadPoolExecutor(max_workers=2) as pool:
        monkeypatch.setattr(service, "MEMORY_WORKER", pool)
        yield app


def client_for(app, owner):
    client = app.test_client()

    with client.session_transaction() as session:
        session["username"] = owner

    return client


def parse_events(response):
    assert response.status_code == 200
    return [json.loads(frame.removeprefix("data: ")) for frame in response.get_data(as_text=True).strip().split("\n\n")]


# ---------- P0: Token 崩溃恢复 ----------

def test_token_released_after_compose_exception(app, monkeypatch):
    """模型生成异常时 token 必须释放，后续调度可以正常领取。"""
    from App.Bot.proactive import CheckIns, Clock

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    clock = Clock()
    checkins = CheckIns(store, clock)

    alice = client_for(app, "alice")
    alice.post("/api/bot/proactive", json={"enabled": True})

    with store.connect() as db:
        db.execute("UPDATE bot_checkins SET due=?", (clock.now_iso(timedelta(minutes=-1)),))

    def failing_compose(owner, recent):
        raise RuntimeError("model timeout")

    monkeypatch.setattr(CheckIns, "compose", staticmethod(failing_compose))

    checkins.deliver("alice")

    with store.connect() as db:
        row = db.execute("SELECT token FROM bot_checkins WHERE owner='alice'").fetchone()
        assert row["token"] is None or row["token"] == ""

    def ok_compose(owner, recent):
        return "你好呀"

    monkeypatch.setattr(CheckIns, "compose", staticmethod(ok_compose))

    with store.connect() as db:
        db.execute("UPDATE bot_checkins SET due=?", (clock.now_iso(timedelta(minutes=-1)),))

    checkins.deliver("alice")

    with store.connect() as db:
        rows = db.execute("""SELECT reply FROM bot_turns WHERE kind='proactive' AND status='complete'""").fetchall()
        assert any(row["reply"] == "你好呀" for row in rows)


def test_stale_token_cleared_on_next_claim(app, monkeypatch):
    """过期 token 在下次领取时被自动清理，不会永久阻塞。"""
    from App.Bot.proactive import CheckIns, Clock, TOKEN_EXPIRY_MINUTES

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    clock = Clock()
    checkins = CheckIns(store, clock)

    alice = client_for(app, "alice")
    alice.post("/api/bot/proactive", json={"enabled": True})

    stale_token = "stale_token_123"
    old_time = clock.now_iso(timedelta(minutes=-TOKEN_EXPIRY_MINUTES - 5))

    with store.connect() as db:
        db.execute("UPDATE bot_checkins SET token=?, due=? WHERE owner='alice'",
                    (stale_token, old_time))

    def ok_compose(owner, recent):
        return "恢复后的消息"

    monkeypatch.setattr(CheckIns, "compose", staticmethod(ok_compose))

    checkins.deliver("alice")

    with store.connect() as db:
        rows = db.execute("""SELECT reply FROM bot_turns WHERE kind='proactive' AND status='complete'""").fetchall()
        assert any(row["reply"] == "恢复后的消息" for row in rows)


# ---------- P0: DND 时序问题 ----------

def test_dnd_set_during_compose_blocks_delivery(app, monkeypatch):
    """模型生成期间用户开启免打扰，发送前必须重新检查 DND。"""
    from App.Bot.proactive import CheckIns, Clock

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    clock = Clock()
    checkins = CheckIns(store, clock)

    alice = client_for(app, "alice")
    alice.post("/api/bot/proactive", json={"enabled": True})

    with store.connect() as db:
        db.execute("UPDATE bot_checkins SET due=?", (clock.now_iso(timedelta(minutes=-1)),))

    def slow_compose(owner, recent):
        alice.post("/api/bot/dnd", json={"until": clock.now_iso(timedelta(hours=2))})
        return "这条消息不应该发出去"

    monkeypatch.setattr(CheckIns, "compose", staticmethod(slow_compose))

    checkins.deliver("alice")

    with store.connect() as db:
        rows = db.execute("""SELECT reply FROM bot_turns WHERE kind='proactive' AND status='complete'""").fetchall()
        assert not any("不应该发出去" in row["reply"] for row in rows)


# ---------- P0: 记忆系统统一 ----------

def test_structured_memory_visible_to_chat_search(app):
    """新面板手动添加的记忆，聊天模型 search() 必须能检索到。"""
    alice = client_for(app, "alice")

    response = alice.post("/api/bot/memories/structured", json={
        "type": "fact",
        "topic": "工作",
        "value": "Alice 在华为云工作"
    })
    assert response.status_code == 200

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    results = store.search("alice", "华为云")

    assert len(results) >= 1
    assert any("华为云" in r["summary"] for r in results)


def test_delete_structured_memory_removes_from_chat_search(app):
    """在新面板删除记忆后，聊天模型不能再检索到它。"""
    alice = client_for(app, "alice")

    response = alice.post("/api/bot/memories/structured", json={
        "type": "fact",
        "topic": "工作",
        "value": "Alice 在华为云工作"
    })
    memory_id = response.get_json()["id"]

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    results = store.search("alice", "华为云")
    assert len(results) >= 1

    response = alice.delete(f"/api/bot/memories/structured/{memory_id}")
    assert response.status_code == 200

    results = store.search("alice", "华为云")
    assert len(results) == 0


def test_auto_extracted_memory_visible_in_structured_panel(app, monkeypatch):
    """聊天自动提取的记忆，在新面板中必须可见。"""
    saved = threading.Event()

    def model_events(model, payload, rounds):
        if rounds == 1:
            model.handlers["save_memory_summary"]({"summary": "比赛报名截止周五"})
            yield {"type": "done", "content": ""}
            return

        yield {"type": "content", "content": "收到"}
        yield {"type": "done", "content": "收到"}

    monkeypatch.setattr(service, "create_model", FakeModel)
    monkeypatch.setattr(service, "model_events", model_events)

    real_extract = service.BotChat.extract_memory

    def observe_memory(bot, turn_id):
        real_extract(bot, turn_id)
        saved.set()

    monkeypatch.setattr(service.BotChat, "extract_memory", observe_memory)

    alice = client_for(app, "alice")
    events = parse_events(alice.post("/api/bot/chat", json={
        "message": "比赛报名截止周五", "turn_id": uuid4().hex, "kind": "main", "style": "im"
    }))

    assert saved.wait(timeout=3)

    response = alice.get("/api/bot/memories/structured")
    assert response.status_code == 200
    memories = response.get_json()["memories"]
    assert any("比赛报名截止周五" in m["value"] for m in memories)


# ---------- P0: 到期提醒实际发送 ----------

def test_due_reminder_delivered_via_proactive(app, monkeypatch):
    """到期提醒必须通过主动消息实际发送，而不只是生成普通闲聊。"""
    from App.Bot.proactive import CheckIns, Clock
    from App.Bot.candidates import CandidateSelector, CandidateGenerator

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    clock = Clock()
    checkins = CheckIns(store, clock)

    alice = client_for(app, "alice")
    alice.post("/api/bot/proactive", json={"enabled": True})

    store.save_reminder("alice", "提交比赛报名", clock.now_iso(timedelta(minutes=-10)))

    with store.connect() as db:
        db.execute("UPDATE bot_checkins SET due=?", (clock.now_iso(timedelta(minutes=-1)),))

    def mock_select_and_compose(self, owner, recent_turns):
        generator = CandidateGenerator(self.store)
        candidates = generator.generate(owner)

        reminder_candidates = [c for c in candidates if c["source"] == "reminder"]
        assert len(reminder_candidates) >= 1
        assert reminder_candidates[0]["topic"] == "提交比赛报名"

        return "提醒你：提交比赛报名", reminder_candidates[0], None

    monkeypatch.setattr(CandidateSelector, "select_and_compose", mock_select_and_compose)

    checkins.deliver("alice")

    with store.connect() as db:
        rows = db.execute("""SELECT reply FROM bot_turns WHERE kind='proactive' AND status='complete'""").fetchall()
        assert any("提交比赛报名" in row["reply"] for row in rows)

    reminders = store.list_reminders("alice")
    assert all(r["status"] == "delivered" for r in reminders)


# ---------- P1: 内容关注去重识别更新 ----------

def test_watchlist_same_url_different_version_not_duplicate(app):
    """同 URL 但 version_tag 变化的结果不算重复，应识别为内容更新。"""
    store = BotStore(app.config["BOT_DATABASE_PATH"])

    watchlist_id = store.save_watchlist("alice", "项目版本", "project release")

    store.save_watchlist_result(watchlist_id, "项目 v1.0 发布", "https://example.com/release",
                                 version_tag="v1.0")

    is_dup = store.is_duplicate_result(watchlist_id, "https://example.com/release",
                                        "项目 v1.0 发布", version_tag="v2.0")
    assert is_dup is False

    is_dup = store.is_duplicate_result(watchlist_id, "https://example.com/release",
                                        "项目 v1.0 发布", version_tag="v1.0")
    assert is_dup is True


def test_watchlist_same_url_different_key_facts_not_duplicate(app):
    """同 URL 但 key_facts 变化的结果不算重复。"""
    store = BotStore(app.config["BOT_DATABASE_PATH"])

    watchlist_id = store.save_watchlist("alice", "赛事截止", "deadline")

    store.save_watchlist_result(watchlist_id, "赛事截止周五", "https://example.com/deadline",
                                 key_facts="截止日期：周五")

    is_dup = store.is_duplicate_result(watchlist_id, "https://example.com/deadline",
                                        "赛事截止周一", key_facts="截止日期：周一")
    assert is_dup is False


# ---------- P1: Android 消息去重 ----------

def test_incremental_fetch_no_duplicate_ids(app, monkeypatch):
    """增量拉取不会返回已拉取过的消息（按 sequence 过滤）。"""

    def model_events(model, payload, rounds):
        yield {"type": "content", "content": "收到"}
        yield {"type": "done", "content": "收到"}

    monkeypatch.setattr(service, "create_model", FakeModel)
    monkeypatch.setattr(service, "model_events", model_events)

    alice = client_for(app, "alice")
    turn_id = uuid4().hex
    events = parse_events(alice.post("/api/bot/chat", json={
        "message": "第一条", "turn_id": turn_id, "kind": "main", "style": "im"
    }))
    thread_id = events[0]["thread_id"]

    turns_all = alice.get(f"/api/bot/threads/{thread_id}/turns").get_json()["turns"]
    assert len(turns_all) == 1
    last_seq = turns_all[-1]["sequence"]

    turns_inc = alice.get(f"/api/bot/threads/{thread_id}/turns?since={last_seq}").get_json()["turns"]
    assert len(turns_inc) == 0

    turn_id_2 = uuid4().hex
    parse_events(alice.post("/api/bot/chat", json={
        "message": "第二条", "turn_id": turn_id_2, "thread_id": thread_id, "kind": "main", "style": "im"
    }))

    turns_new = alice.get(f"/api/bot/threads/{thread_id}/turns?since={last_seq}").get_json()["turns"]
    assert len(turns_new) == 1
    assert turns_new[0]["message"] == "第二条"

    turns_all_2 = alice.get(f"/api/bot/threads/{thread_id}/turns").get_json()["turns"]
    assert len(turns_all_2) == 2
    ids = [t["id"] for t in turns_all_2]
    assert len(ids) == len(set(ids))


# ---------- P0: 取消提醒后不发送 ----------

def test_cancelled_reminder_not_delivered(app, monkeypatch):
    """模型生成期间用户取消提醒，发送前重新检查提醒状态，不发消息。"""
    from App.Bot.proactive import CheckIns, Clock
    from App.Bot.candidates import CandidateSelector, CandidateGenerator

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    clock = Clock()
    checkins = CheckIns(store, clock)

    alice = client_for(app, "alice")
    alice.post("/api/bot/proactive", json={"enabled": True})

    reminder_id = store.save_reminder("alice", "提交比赛报名", clock.now_iso(timedelta(minutes=-10)))

    with store.connect() as db:
        db.execute("UPDATE bot_checkins SET due=?", (clock.now_iso(timedelta(minutes=-1)),))

    def mock_select_and_compose(self, owner, recent_turns):
        generator = CandidateGenerator(self.store)
        candidates = generator.generate(owner)
        reminder_candidates = [c for c in candidates if c["source"] == "reminder"]
        return "提醒你：提交比赛报名", reminder_candidates[0], None

    monkeypatch.setattr(CandidateSelector, "select_and_compose", mock_select_and_compose)

    store.cancel_reminder("alice", reminder_id)
    monkeypatch.setattr(CheckIns, "compose", staticmethod(lambda *args: "SKIP"))

    checkins.deliver("alice")

    with store.connect() as db:
        rows = db.execute("""SELECT reply FROM bot_turns WHERE kind='proactive' AND status='complete'""").fetchall()
        assert not any("提交比赛报名" in row["reply"] for row in rows)


# ---------- P0: 中国时区提醒正常触发 ----------

def test_china_timezone_reminder_triggers(app, monkeypatch):
    """北京时间格式的提醒 due_at 应被正确识别为已到期。"""
    from App.Bot.proactive import CheckIns, Clock
    from App.Bot.candidates import CandidateSelector, CandidateGenerator

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    clock = Clock()
    checkins = CheckIns(store, clock)

    alice = client_for(app, "alice")
    alice.post("/api/bot/proactive", json={"enabled": True})

    now_utc = datetime.now(timezone.utc)
    china_past = (now_utc - timedelta(minutes=10)).astimezone(timezone(timedelta(hours=8)))
    china_iso = china_past.isoformat(timespec="seconds")

    store.save_reminder("alice", "开会提醒", china_iso)

    due = store.due_reminders("alice", clock.now_iso())
    assert len(due) == 1
    assert due[0]["topic"] == "开会提醒"


# ---------- P1: 关注同一网页内容不变不重复通知 ----------

def test_watchlist_same_content_no_repeat_notification():
    """同一 URL 内容不变时，不应重复保存结果或重复通知。"""
    store = BotStore(Path(tempfile.mkdtemp()) / "watchlist.sqlite3")
    watchlist_id = store.save_watchlist("alice", "项目动态", "project news")

    store.save_watchlist_result(watchlist_id, "项目 v1.0", "https://example.com",
                                 version_tag="2024-01-01", key_facts="snippet A")

    is_dup = store.is_duplicate_result(watchlist_id, "https://example.com",
                                        "项目 v1.0", version_tag="2024-01-01", key_facts="snippet A")
    assert is_dup

    is_dup = store.is_duplicate_result(watchlist_id, "https://example.com",
                                        "项目 v1.0", version_tag="2024-01-01", key_facts="snippet B")
    assert not is_dup

    store.save_watchlist_result(watchlist_id, "项目 v1.0", "https://example.com",
                                 version_tag="2024-01-01", key_facts="snippet B")

    is_dup = store.is_duplicate_result(watchlist_id, "https://example.com",
                                        "项目 v1.0", version_tag="2024-01-01", key_facts="snippet B")
    assert is_dup

    is_dup = store.is_duplicate_result(watchlist_id, "https://example.com",
                                        "项目 v1.0", version_tag="2024-01-01", key_facts="snippet A")
    assert not is_dup


# ---------- P1: 模型 SKIP 后不强行聊天 ----------

def test_model_skip_respected(app, monkeypatch):
    """候选选择器模型返回 SKIP 时，不应回退到 compose 发闲聊。"""
    from App.Bot.proactive import CheckIns, Clock
    from App.Bot.candidates import CandidateSelector

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    clock = Clock()
    checkins = CheckIns(store, clock)

    alice = client_for(app, "alice")
    alice.post("/api/bot/proactive", json={"enabled": True})

    store.save_reminder("alice", "测试提醒", clock.now_iso(timedelta(minutes=-10)))

    with store.connect() as db:
        db.execute("UPDATE bot_checkins SET due=?", (clock.now_iso(timedelta(minutes=-1)),))

    def mock_select_and_compose(self, owner, recent_turns):
        return None, None, "skip"

    monkeypatch.setattr(CandidateSelector, "select_and_compose", mock_select_and_compose)

    compose_called = [False]

    def tracking_compose(owner, recent):
        compose_called[0] = True
        return "闲聊消息"

    monkeypatch.setattr(CheckIns, "compose", staticmethod(tracking_compose))

    checkins.deliver("alice")

    assert not compose_called[0]

    with store.connect() as db:
        rows = db.execute("""SELECT reply FROM bot_turns WHERE kind='proactive' AND status='complete'""").fetchall()
        assert not any("闲聊消息" in row["reply"] for row in rows)


# ---------- P1: 提醒不受闲聊额度限制 ----------

def test_reminder_bypasses_chat_limits(app, monkeypatch):
    """到期提醒应绕过闲聊额度限制，且 sent 不递增。"""
    from App.Bot.proactive import CheckIns, Clock, DAILY_LIMIT
    from App.Bot.candidates import CandidateSelector, CandidateGenerator

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    clock = Clock()
    checkins = CheckIns(store, clock)

    alice = client_for(app, "alice")
    alice.post("/api/bot/proactive", json={"enabled": True})

    with store.connect() as db:
        db.execute("UPDATE bot_checkins SET sent=?, day=?", (DAILY_LIMIT, clock.today()))

    store.save_reminder("alice", "紧急提醒", clock.now_iso(timedelta(minutes=-10)))

    def mock_select_and_compose(self, owner, recent_turns):
        generator = CandidateGenerator(self.store)
        candidates = generator.generate(owner)
        reminder_candidates = [c for c in candidates if c["source"] == "reminder"]
        return "紧急提醒：马上处理", reminder_candidates[0], None

    monkeypatch.setattr(CandidateSelector, "select_and_compose", mock_select_and_compose)

    checkins.deliver("alice")

    with store.connect() as db:
        rows = db.execute("""SELECT reply FROM bot_turns WHERE kind='proactive' AND status='complete'""").fetchall()
        assert any("紧急提醒" in row["reply"] for row in rows)

        sent_row = db.execute("SELECT sent FROM bot_checkins WHERE owner='alice'").fetchone()
        assert sent_row["sent"] == DAILY_LIMIT


def test_worker_sends_all_due_before_news_even_during_chat_cooldown(app, monkeypatch):
    from App.Bot.proactive import CheckIns, DAILY_LIMIT
    from App.Bot.watchlist import WatchlistChecker

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    worker = CheckIns(store)
    worker.register("alice")
    thread, _ = store.begin("alice", None, "刚才在聊天", "recent")
    store.finish("recent", "complete", "好")
    watch = store.save_watchlist("alice", "项目", "project")
    store.save_watchlist_result(watch, "发布", "https://example.org/news")
    monkeypatch.setattr(WatchlistChecker, "_search_exa", lambda *args: [])
    monkeypatch.setattr(service, "create_model", lambda *args: pytest.fail("提醒不应调用模型"))

    with store.connect() as db:
        db.execute("UPDATE bot_checkins SET sent=?, day=?", (DAILY_LIMIT, worker.clock.today()))

    for topic in ["甲", "乙"]:
        store.save_reminder("alice", topic, timestamp(timedelta(minutes=-1)))

    worker.run()
    worker.run()
    assert [t["reply"] for t in store.turns("alice", thread)[1:]] == ["提醒你：甲", "提醒你：乙"]
    assert not store.list_reminders("alice")
    assert len(store.new_watchlist_results("alice", watch)) == 1


def test_reminder_http_time_validation(app):
    client = client_for(app, "alice")
    url = "/api/bot/reminders"

    for bad in ["invalid", "2029-01-01", 123, None]:
        assert client.post(url, json={"topic": "演示", "due_at": bad}).status_code == 400

    for offset in ["", "+08:00", "Z"]:
        assert client.post(url, json={"topic": "演示", "due_at": "2030-01-02T15:00:00" + offset}).status_code == 200

    values = [item["due_at"] for item in client.get(url).json["reminders"]]
    assert values == ["2030-01-02T07:00:00+00:00"] * 2 + ["2030-01-02T15:00:00+00:00"]


def test_watch_baseline_revisions_and_notification_input(app, monkeypatch):
    from App.Bot.watchlist import WatchlistChecker
    from App.Bot.proactive import CheckIns

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    worker = CheckIns(store)
    worker.register("alice")
    wid = store.save_watchlist("alice", "截止日期", "deadline")
    checker = WatchlistChecker(store)
    payloads = []

    class NotificationModel:
        def sendMessage(self, payload, **kwargs):
            payloads.append(json.loads(payload))
            yield {"type": "done", "content": "改期了 https://example.org/notice"}

    monkeypatch.setattr(service, "create_model", lambda *args: NotificationModel())

    for day, count in [("Friday", 0), ("Monday", 1), ("Monday", 0), ("Monday", 0), ("Friday", 1)]:
        monkeypatch.setattr(checker, "_search_exa", lambda *args: [
            {"url": "https://example.org/notice", "title": "公告", "snippet": day, "highlights": [day]}
        ])
        checker._check_entry(store.list_watchlist("alice")[0] | {"owner": "alice"})
        results = store.new_watchlist_results("alice", wid)
        assert len(results) == count

        if results:
            worker._generate_message("alice", [])
            store.mark_results_notified(wid, [r["id"] for r in results])

    assert "Friday" in payloads[0]["results"][0]["previous_facts"]
    assert "Monday" in payloads[0]["results"][0]["key_facts"]


def test_failed_search_keeps_baseline_and_waits(app, monkeypatch):
    from App.Bot.watchlist import WatchlistChecker

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    store.save_watchlist("alice", "公告", "news")
    checker = WatchlistChecker(store)

    def timeout(*args):
        raise TimeoutError()

    monkeypatch.setattr(checker, "_search_exa", timeout)
    checker.check_due({"alice"})
    assert store.list_watchlist("alice")[0]["last_checked_at"] is None
    assert store.due_watchlist() == []
    assert len(store.due_watchlist(timestamp(timedelta(minutes=6)))) == 1


def test_actions_registered_in_interactive_chat(app, monkeypatch):
    store = BotStore(app.config["BOT_DATABASE_PATH"])
    client = client_for(app, "alice")
    replies = []

    def events(model, payload, rounds):
        manage = model.handlers["bot_manage"]

        def call(action, **params):
            return json.loads(manage({"action": action, **params}))

        reminder = call("remind", topic="演示", time="2099-01-01T09:00")
        assert call("remind", topic="演示", time="2099-01-01T09:00") == reminder
        call("reschedule", id=reminder["result"], time="2099-01-01T20:00")
        replies.append(call("list_reminders"))
        watch = call("watch", topic="ArkUI", value="ArkUI news")
        call("edit_watch", id=watch["result"], value="ArkUI stable")
        item = call("remember", topic="手机", value="小米 13")
        call("correct", id=item["result"], value="小米 15")
        call("mute", time="2099-01-01T21:00")
        yield {"type": "done", "content": "已经改好了"}

    monkeypatch.setattr(service, "create_model", FakeModel)
    monkeypatch.setattr(service, "model_events", events)
    response = parse_events(client.post("/api/bot/chat", json={"message": "设置演示提醒并更正手机型号"}))
    assert response[-1]["type"] == "done"
    assert len(replies[0]) == 1 and replies[0][0]["due_at"] == "2099-01-01T12:00:00+00:00"
    assert store.list_watchlist("alice")[0]["keywords"] == "ArkUI stable"
    assert [m["value"] for m in store.list_structured_memories("alice")] == ["小米 15"]
    assert not store.pending_memories("alice")

    with store.connect() as db:
        assert db.execute("SELECT dnd_until FROM bot_checkins").fetchone()[0] == "2099-01-01T13:00:00+00:00"


def test_skip_gets_one_model_call_across_two_worker_ticks(app, monkeypatch):
    from App.Bot.proactive import CheckIns

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    worker = CheckIns(store)
    worker.register("alice")
    store.save_memory("alice", "interest", "摄影", "风景")
    calls = []

    class SkippingModel:
        def sendMessage(self, payload, **kwargs):
            calls.append(json.loads(payload))
            yield {"type": "done", "content": "SKIP"}

    monkeypatch.setattr(service, "create_model", lambda *args: SkippingModel())

    with store.connect() as db:
        db.execute("UPDATE bot_checkins SET due=''")

    worker.run()
    worker.run()
    assert len(calls) == 1 and calls[0]["candidates"]
    assert not store.threads("alice")


def test_management_does_not_change_other_account_or_create_duplicates(app):
    from App.Bot.actions import BotActions

    store = BotStore(app.config["BOT_DATABASE_PATH"])
    alice = BotActions(store, "alice", "thread", "turn")
    wid = store.save_watchlist("bob", "公告", "release")
    store.save_watchlist_result(wid, "公告", "https://example.org")
    rid = store.save_reminder("bob", "meeting", "2099-01-01T12:00")

    for action, item in [("unwatch", wid), ("cancel_reminder", rid)]:
        assert not json.loads(alice.handle({"action": action, "id": item}))["success"]

    assert len(store.new_watchlist_results("bob", wid)) == 1
    assert len(store.list_reminders("bob")) == 1
    assert store.save_watchlist("bob", "公告", "release") == wid
    assert len(store.list_watchlist("bob")) == 1
