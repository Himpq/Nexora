import json
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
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


def send_and_get_thread(client, message, thread_id=""):
    turn_id = uuid4().hex
    payload = {"message": message, "turn_id": turn_id, "kind": "main", "style": "im"}

    if thread_id:
        payload["thread_id"] = thread_id

    events = parse_events(client.post("/api/bot/chat", json=payload))
    return events[0]["thread_id"], events


def complete_turns(client, thread_id):
    response = client.get(f"/api/bot/threads/{thread_id}/turns")
    assert response.status_code == 200
    return response.get_json()["turns"]


# ---------- 增量拉取测试 ----------

def test_turns_return_sequence_field(app, monkeypatch):
    """turns 响应包含 sequence 字段，客户端可据此追踪增量位置。"""

    def model_events(model, payload, rounds):
        yield {"type": "content", "content": "回复1"}
        yield {"type": "done", "content": "回复1"}

    monkeypatch.setattr(service, "create_model", FakeModel)
    monkeypatch.setattr(service, "model_events", model_events)

    alice = client_for(app, "alice")
    thread_id, _ = send_and_get_thread(alice, "第一条消息")

    turns = complete_turns(alice, thread_id)
    assert len(turns) == 1
    assert "sequence" in turns[0]
    assert turns[0]["sequence"] >= 1


def test_incremental_fetch_with_since_param(app, monkeypatch):
    """since=N 只返回 sequence > N 的 turns，避免全量拉取。"""

    def model_events(model, payload, rounds):
        yield {"type": "content", "content": "收到"}
        yield {"type": "done", "content": "收到"}

    monkeypatch.setattr(service, "create_model", FakeModel)
    monkeypatch.setattr(service, "model_events", model_events)

    alice = client_for(app, "alice")

    thread_id, _ = send_and_get_thread(alice, "第一条")
    turns_after_1 = complete_turns(alice, thread_id)
    assert len(turns_after_1) == 1
    last_seq = turns_after_1[-1]["sequence"]

    send_and_get_thread(alice, "第二条", thread_id=thread_id)

    response = alice.get(f"/api/bot/threads/{thread_id}/turns?since={last_seq}")
    assert response.status_code == 200
    new_turns = response.get_json()["turns"]
    assert len(new_turns) == 1
    assert new_turns[0]["message"] == "第二条"
    assert new_turns[0]["sequence"] > last_seq


def test_incremental_fetch_since_zero_returns_all(app, monkeypatch):
    """since=0 等价于全量拉取。"""

    def model_events(model, payload, rounds):
        yield {"type": "content", "content": "收到"}
        yield {"type": "done", "content": "收到"}

    monkeypatch.setattr(service, "create_model", FakeModel)
    monkeypatch.setattr(service, "model_events", model_events)

    alice = client_for(app, "alice")
    thread_id, _ = send_and_get_thread(alice, "消息")

    response = alice.get(f"/api/bot/threads/{thread_id}/turns?since=0")
    assert response.status_code == 200
    turns = response.get_json()["turns"]
    assert len(turns) >= 1


def test_incremental_fetch_no_new_turns_returns_empty(app, monkeypatch):
    """since=最大序号 时返回空列表。"""

    def model_events(model, payload, rounds):
        yield {"type": "content", "content": "收到"}
        yield {"type": "done", "content": "收到"}

    monkeypatch.setattr(service, "create_model", FakeModel)
    monkeypatch.setattr(service, "model_events", model_events)

    alice = client_for(app, "alice")
    thread_id, _ = send_and_get_thread(alice, "消息")

    turns = complete_turns(alice, thread_id)
    last_seq = turns[-1]["sequence"]

    response = alice.get(f"/api/bot/threads/{thread_id}/turns?since={last_seq}")
    assert response.status_code == 200
    assert response.get_json()["turns"] == []


def test_incremental_fetch_isolates_by_thread(app, monkeypatch):
    """增量拉取按 thread 隔离，不会返回其他 thread 的消息。"""

    def model_events(model, payload, rounds):
        yield {"type": "content", "content": "收到"}
        yield {"type": "done", "content": "收到"}

    monkeypatch.setattr(service, "create_model", FakeModel)
    monkeypatch.setattr(service, "model_events", model_events)

    alice = client_for(app, "alice")

    thread_1, _ = send_and_get_thread(alice, "线程1消息")
    thread_2, _ = send_and_get_thread(alice, "线程2消息")

    turns_1 = complete_turns(alice, thread_1)
    last_seq_1 = turns_1[-1]["sequence"]

    response = alice.get(f"/api/bot/threads/{thread_1}/turns?since={last_seq_1}")
    assert response.status_code == 200
    new_turns = response.get_json()["turns"]
    assert len(new_turns) == 0


def test_incremental_fetch_isolates_by_owner(app, monkeypatch):
    """增量拉取按 owner 隔离。"""

    def model_events(model, payload, rounds):
        yield {"type": "content", "content": "收到"}
        yield {"type": "done", "content": "收到"}

    monkeypatch.setattr(service, "create_model", FakeModel)
    monkeypatch.setattr(service, "model_events", model_events)

    alice = client_for(app, "alice")
    bob = client_for(app, "bob")

    thread_id, _ = send_and_get_thread(alice, "Alice的消息")

    response = bob.get(f"/api/bot/threads/{thread_id}/turns?since=0")
    assert response.status_code == 404
