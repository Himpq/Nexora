import json
from functools import lru_cache
from pathlib import Path
from uuid import uuid4

from flask import Blueprint, Response, current_app, jsonify, request, session


bot_bp = Blueprint("bot", __name__, url_prefix="/api/bot")


@lru_cache(maxsize=4)
def bot_chat(path):
    from App.Bot.service import BotChat
    from App.Bot.store import BotStore

    return BotChat(BotStore(path))


def current_bot():
    path = current_app.config.get("BOT_DATABASE_PATH", Path(current_app.root_path) / "data" / "bot" / "chat.sqlite3")
    return bot_chat(Path(path))


def error(message, status):
    return jsonify(success=False, message=message), status


def is_identifier(value):
    return isinstance(value, str) and len(value) == 32 and all(char in "0123456789abcdef" for char in value)


@bot_bp.before_request
def authorize_bot_request():
    from basis.Permission import require_login

    return require_login(lambda: None)()


@bot_bp.post("/proactive")
def proactive():
    """Register Android visits. Older clients may still send their former toggle."""
    from App.Bot.proactive import CheckIns

    payload = request.get_json(silent=True)

    if not isinstance(payload, dict) or ("enabled" in payload and type(payload["enabled"]) is not bool):
        return error("主动消息设置无效", 400)

    CheckIns(current_bot().store).register(session["username"])
    return jsonify(enabled=True)


@bot_bp.post("/chat")
def chat():
    payload = request.get_json(silent=True)

    if not isinstance(payload, dict):
        return error("请求必须是 JSON 对象。", 400)

    message = payload.get("message")
    thread_id = payload.get("thread_id")
    turn_id = payload.get("turn_id", uuid4().hex)
    kind = payload.get("kind", "main")
    style = payload.get("style", "default")
    status_events = bool(payload.get("status_events", False))

    if not isinstance(message, str) or not message.strip() or len(message) > 6000:
        return error("消息长度应为 1 到 6000 个字符。", 400)

    if not is_identifier(turn_id) or (thread_id is not None and not is_identifier(thread_id)):
        return error("对话或消息 ID 格式错误。", 400)

    if kind not in ("main", "btw"):
        return error("对话类型无效。", 400)

    if style not in ("default", "im"):
        return error("回复风格无效。", 400)

    owner = session["username"]
    bot = current_bot()
    message = message.strip()
    bot.resume_pending_memories(owner)

    try:
        thread_id, recent = bot.store.begin(owner, thread_id, message, turn_id, kind=kind)
    except LookupError:
        return error("找不到该对话。", 404)
    except FileExistsError:
        return error("这条消息已提交，或当前对话正在回复。", 409)

    def events():
        for event in bot.stream(owner, thread_id, turn_id, message, recent,
                                kind=kind, style=style, status_events=status_events):
            yield "data: " + json.dumps(event, ensure_ascii=False) + "\n\n"

    return Response(events(), mimetype="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@bot_bp.get("/threads")
def list_threads():
    return jsonify(threads=current_bot().store.threads(session["username"]))


@bot_bp.get("/threads/<thread_id>/turns")
def list_turns(thread_id):
    try:
        turns = current_bot().store.turns(session["username"], thread_id)
    except LookupError:
        return error("找不到该对话。", 404)

    return jsonify(turns=turns)


@bot_bp.patch("/threads/<thread_id>")
@bot_bp.post("/threads/<thread_id>/rename")
def rename_thread(thread_id):
    payload = request.get_json(silent=True)

    if not isinstance(payload, dict) or not isinstance(payload.get("title"), str):
        return error("请提供有效的对话标题。", 400)

    title = payload["title"].strip()[:60]

    if not title:
        return error("对话标题不能为空。", 400)

    if not current_bot().store.rename_thread(session["username"], thread_id, title):
        return error("找不到该对话。", 404)

    return jsonify(success=True, title=title)


@bot_bp.delete("/threads/<thread_id>")
def delete_thread(thread_id):
    if not current_bot().store.delete_thread(session["username"], thread_id):
        return error("找不到该对话。", 404)

    return jsonify(success=True)


@bot_bp.get("/memories")
def list_memories():
    query = request.args.get("q", "").strip()

    if len(query) > 160:
        return error("搜索内容最多 160 个字符。", 400)

    bot = current_bot()
    owner = session["username"]
    bot.resume_pending_memories(owner)
    return jsonify(memories=bot.store.search(owner, query))


@bot_bp.delete("/memories/<memory_id>")
def delete_memory(memory_id):
    if not current_bot().store.delete_memory(session["username"], memory_id):
        return error("找不到该回忆。", 404)

    return jsonify(success=True)
