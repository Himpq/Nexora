import json
import sys
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from uuid import uuid4

import pytest
from flask import Flask


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "api"))

from App.Bot import routes, service
from App.Bot.store import BotStore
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
    monkeypatch.setattr(session_auth, "load_users", lambda: {"alice": {}, "bob": {}})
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


def test_bot_recalls_across_fresh_context_and_keeps_owners_isolated(app, monkeypatch):
    saved = threading.Event()
    inputs = []

    def model_events(model, payload, rounds):
        if rounds == 1:
            summary = "比赛报名截止周五" if payload["user_message"] == "比赛报名截止周五" else ""
            model.handlers["save_memory_summary"]({"summary": summary})
            yield {"type": "done", "content": ""}
            return

        inputs.append(payload)
        message = payload["current_message"]

        if message == "报名什么时候截止？":
            records = json.loads(model.handlers["search_memory"]({"query": "报名截止"}))
            reply = records[0]["summary"] if records else "没有找到相关回忆"
        else:
            reply = "收到"

        yield {"type": "content", "content": reply}
        yield {"type": "done", "content": reply}

    monkeypatch.setattr(service, "create_model", FakeModel)
    monkeypatch.setattr(service, "model_events", model_events)
    real_extract = service.BotChat.extract_memory

    def observe_memory(bot, turn_id):
        real_extract(bot, turn_id)

        if bot.store.search("alice", "报名截止"):
            saved.set()

    monkeypatch.setattr(service.BotChat, "extract_memory", observe_memory)
    assert app.test_client().get("/api/bot/memories").status_code == 401
    alice = client_for(app, "alice")
    bob = client_for(app, "bob")
    first = parse_events(alice.post("/api/bot/chat", json={"message": "比赛报名截止周五"}))
    assert [event["type"] for event in first] == ["start", "delta", "done"]
    assert saved.wait(timeout=3)
    first_thread = first[0]["thread_id"]

    parse_events(alice.post("/api/bot/chat", json={"message": "好的", "thread_id": first_thread}))
    assert inputs[-1]["recent_turns"] == [{"message": "比赛报名截止周五", "reply": "收到"}]

    second = parse_events(alice.post("/api/bot/chat", json={"message": "报名什么时候截止？"}))
    assert inputs[-1]["recent_turns"] == []
    source = second[-1]["sources"][0]
    assert second[-1]["reply"] == "比赛报名截止周五"
    assert source["thread_id"] == first_thread
    assert source["turn_id"] == first[0]["turn_id"]
    assert alice.get("/api/bot/memories?q=报名截止").json["memories"] == [source]
    assert bob.get("/api/bot/memories?q=报名截止").json["memories"] == []
    assert bob.get(f"/api/bot/threads/{first_thread}/turns").status_code == 404
    assert bob.delete(f"/api/bot/memories/{source['id']}").status_code == 404
    assert alice.delete(f"/api/bot/memories/{source['id']}").status_code == 200
    assert alice.get("/api/bot/memories?q=报名截止").json["memories"] == []
    assert alice.get(f"/api/bot/threads/{first_thread}/turns").json["turns"][0]["message"] == "比赛报名截止周五"


def test_pending_memory_can_be_claimed_after_reopening_database(tmp_path):
    path = tmp_path / "bot.sqlite3"
    store = BotStore(path)
    turn_id = uuid4().hex
    thread_id, _ = store.begin("alice", None, "Keep this", turn_id)

    with pytest.raises(FileExistsError):
        store.begin("alice", thread_id, "Duplicate turn", turn_id)

    concurrent_id = uuid4().hex
    same_thread, _ = store.begin("alice", thread_id, "Concurrent turn", concurrent_id)
    assert same_thread == thread_id
    assert store.finish(concurrent_id, "complete", "Side okay", "model")

    assert store.finish(turn_id, "complete", "Okay", "model")
    reopened = BotStore(path)
    assert reopened.pending_memories("alice") == [turn_id, concurrent_id]
    assert reopened.pending_memories("bob") == []
    job = reopened.claim_memory(turn_id)
    assert job["message"] == "Keep this"
    assert store.claim_memory(turn_id) is None
    reopened.finish_memory(turn_id, job["memory_lease"], "saved", "Keep this")
    assert reopened.pending_memories("alice") == [concurrent_id]
    assert reopened.search("alice", "keep")[0]["turn_id"] == turn_id


def test_parallel_chains_share_active_context_and_thread_management(app, monkeypatch):
    store = BotStore(app.config["BOT_DATABASE_PATH"])
    first_turn = uuid4().hex
    thread_id, _ = store.begin("alice", None, "周五下午开会", first_turn)
    assert store.finish(first_turn, "complete", "好的，记在周五下午。", "model")

    seen_payloads = []
    first_started = threading.Event()
    allow_first_finish = threading.Event()

    def model_events(model, payload, rounds):
        if rounds == 1:
            model.handlers["save_memory_summary"]({"summary": ""})
            yield {"type": "done", "content": ""}
            return

        seen_payloads.append(payload)

        if payload["current_message"] == "帮我写个周报":
            yield {"type": "content", "content": "好的，正在写"}
            first_started.set()
            assert allow_first_finish.wait(timeout=3)
            yield {"type": "done", "content": "好的，正在写完"}
            return

        yield {"type": "content", "content": "收到|||已按新要求调整"}
        yield {"type": "done", "content": "收到|||已按新要求调整"}

    monkeypatch.setattr(service, "create_model", FakeModel)
    monkeypatch.setattr(service, "model_events", model_events)

    alice_a = client_for(app, "alice")
    alice_b = client_for(app, "alice")
    first_result = {}

    def run_first():
        first_result["events"] = parse_events(alice_a.post("/api/bot/chat", json={
            "message": "帮我写个周报", "thread_id": thread_id, "style": "im", "status_events": True
        }))

    worker = threading.Thread(target=run_first)
    worker.start()
    assert first_started.wait(timeout=3)

    second_events = parse_events(alice_b.post("/api/bot/chat", json={
        "message": "改成只写三点", "thread_id": thread_id, "style": "im", "status_events": True
    }))
    allow_first_finish.set()
    worker.join(timeout=3)

    assert [e["type"] for e in second_events] == ["start", "status", "status", "delta", "done"]
    assert second_events[1]["stage"] == "coordinating"
    assert seen_payloads[-1]["active_chains"] == [{"message": "帮我写个周报", "partial_reply": "好的，正在写"}]

    assert alice_b.patch(f"/api/bot/threads/{thread_id}", json={"title": "新标题"}).status_code == 200
    assert alice_b.get("/api/bot/threads").json["threads"][0]["title"] == "新标题"
    assert alice_b.delete(f"/api/bot/threads/{thread_id}").status_code == 200
    assert alice_b.get("/api/bot/threads").json["threads"] == []


def test_exa_results_and_failures():
    model = FakeModel()
    events = []
    service.register_web_search_tool(model, True, events)
    search = model.handlers["web_search"]

    for result in [{"success": True, "results": [{"title": "ArkUI"}]},
                   {"success": True, "results": []}, {"success": False, "error": "timeout"}]:
        model.tool_executor = SimpleNamespace(handlers={"exa_web_search": lambda args: json.dumps(result)})
        response = json.loads(search({"query": "ArkUI"}))

        if result["success"]:
            assert response["results"] == result["results"]
        else:
            assert "error" in response and "results" not in response

    assert events[0]["stage"] == "searching_web"


def test_proactive_account_and_delivery(app, monkeypatch):
    from App.Bot.proactive import CheckIns

    alice = client_for(app, "alice")
    bob = client_for(app, "bob")
    url = "/api/bot/proactive"
    assert alice.post(url, json={}).json["enabled"]
    assert bob.post(url, json={"enabled": False}).json["enabled"] is True
    assert bob.post(url, json={}).json["enabled"] is True
    assert alice.post(url, json={"enabled": 1}).status_code == 400
    store = BotStore(app.config["BOT_DATABASE_PATH"])
    worker = CheckIns(store)

    with store.connect() as db:
        db.execute("UPDATE bot_checkins SET due='' WHERE owner='alice'")

    monkeypatch.setattr(worker, "compose", lambda owner, recent: "来聊聊新点子？")
    worker.run()
    worker.run()
    thread = store.threads("alice")[0]["id"]
    turns = store.turns("alice", thread)
    assert len(turns) == 1 and turns[0]["kind"] == "proactive" and not turns[0]["message"]
    assert not store.threads("bob")


def test_checkin_limit_and_repeat_visits(tmp_path, monkeypatch):
    from App.Bot.proactive import CheckIns, Clock, DAILY_LIMIT, ROLLING_WINDOW_MINUTES, MIN_GAP_MINUTES

    store = BotStore(tmp_path / "checkins.sqlite3")

    base_time = datetime(2024, 6, 1, 0, 0, 0, tzinfo=timezone.utc)

    class FakeClock(Clock):
        def __init__(self):
            self.frozen = base_time

        def now(self):
            return self.frozen

    clock = FakeClock()
    worker = CheckIns(store, clock)

    monkeypatch.setattr("random.randint", lambda a, b: a)
    worker.register("alice")

    step = timedelta(minutes=ROLLING_WINDOW_MINUTES + MIN_GAP_MINUTES + 1)
    msgCounter = [0]

    def compose(owner, recent):
        msgCounter[0] += 1
        return f"unique_msg_{msgCounter[0]}"

    monkeypatch.setattr(worker, "compose", compose)

    for i in range(DAILY_LIMIT + 1):
        clock.frozen = base_time + timedelta(minutes=10) + step * i
        worker.deliver("alice")

        if i < DAILY_LIMIT - 1:
            thread_id = store.threads("alice")[0]["id"]
            with store.connect() as db:
                db.execute(
                    "INSERT INTO bot_turns(id, thread_id, message, reply, created_at, status, memory_status, kind) "
                    "VALUES (?, ?, 'reply', 'ok', ?, 'complete', 'skipped', 'main')",
                    (uuid4().hex, thread_id, clock.now_iso())
                )

    thread = store.threads("alice")[0]["id"]
    turns = store.turns("alice", thread)
    assert len([t for t in turns if t["kind"] == "proactive"]) == DAILY_LIMIT
