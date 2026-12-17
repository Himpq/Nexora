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


@bot_bp.post("/dnd")
def set_dnd():
    """Set do-not-disturb until a specific time."""
    from App.Bot.proactive import CheckIns

    payload = request.get_json(silent=True)

    if not isinstance(payload, dict) or not isinstance(payload.get("until"), str):
        return error("请提供有效的免打扰截止时间。", 400)

    try:
        CheckIns(current_bot().store).set_dnd(session["username"], payload["until"])
    except ValueError:
        return error("请提供有效的免打扰截止时间。", 400)

    return jsonify(success=True)


@bot_bp.delete("/dnd")
def clear_dnd():
    """Clear do-not-disturb for the current account."""
    from App.Bot.proactive import CheckIns

    CheckIns(current_bot().store).clear_dnd(session["username"])
    return jsonify(success=True)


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
    since_seq = request.args.get("since", "0", type=int)

    try:
        turns = current_bot().store.turns(session["username"], thread_id, since_seq=since_seq)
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


@bot_bp.get("/memories/structured")
def list_structured_memories():
    """List active structured memories, optionally filtered by type."""
    memory_type = request.args.get("type", "").strip()

    if memory_type and memory_type not in ("fact", "preference", "todo", "interest", "short_term"):
        return error("记忆类型无效。", 400)

    memories = current_bot().store.list_structured_memories(session["username"], memory_type or None)
    return jsonify(memories=memories)


@bot_bp.post("/memories/structured")
def save_structured_memory():
    """Save a new structured memory entry."""
    payload = request.get_json(silent=True)

    if not isinstance(payload, dict):
        return error("请求必须是 JSON 对象。", 400)

    memory_type = payload.get("type", "fact")
    topic = payload.get("topic", "").strip()
    value = payload.get("value", "").strip()

    if memory_type not in ("fact", "preference", "todo", "interest", "short_term"):
        return error("记忆类型无效。", 400)

    if not value:
        return error("记忆内容不能为空。", 400)

    if len(value) > 420:
        return error("记忆内容最多 420 个字符。", 400)

    owner = session["username"]
    memory_id = current_bot().store.save_memory(
        owner, memory_type, topic, value,
        source_thread=payload.get("source_thread"),
        source_turn=payload.get("source_turn"),
        expires_at=payload.get("expires_at")
    )
    return jsonify(success=True, id=memory_id)


@bot_bp.patch("/memories/structured/<memory_id>")
def update_structured_memory(memory_id):
    """Update a structured memory's value."""
    payload = request.get_json(silent=True)

    if not isinstance(payload, dict) or not isinstance(payload.get("value"), str):
        return error("请提供有效的记忆内容。", 400)

    value = payload["value"].strip()

    if not value:
        return error("记忆内容不能为空。", 400)

    if len(value) > 420:
        return error("记忆内容最多 420 个字符。", 400)

    if not current_bot().store.update_memory(session["username"], memory_id, value, payload.get("expires_at")):
        return error("找不到该记忆。", 404)

    return jsonify(success=True)


@bot_bp.delete("/memories/structured/<memory_id>")
def delete_structured_memory(memory_id):
    """Delete a structured memory entry."""
    if not current_bot().store.delete_structured_memory(session["username"], memory_id):
        return error("找不到该记忆。", 404)

    return jsonify(success=True)


@bot_bp.get("/memories/structured/<memory_id>/source")
def get_memory_source(memory_id):
    """Get the source thread and turn for a memory."""
    source = current_bot().store.get_memory_source(session["username"], memory_id)

    if source is None:
        return error("找不到该记忆。", 404)

    return jsonify(source=source)


@bot_bp.get("/reminders")
def list_reminders():
    """List all active reminders for the current account."""
    reminders = current_bot().store.list_reminders(session["username"])
    return jsonify(reminders=reminders)


@bot_bp.post("/reminders")
def save_reminder():
    """Create a new reminder."""
    payload = request.get_json(silent=True)

    if not isinstance(payload, dict):
        return error("请求必须是 JSON 对象。", 400)

    topic = payload.get("topic")
    due_at = payload.get("due_at")

    if not isinstance(topic, str) or not topic.strip() or len(topic) > 420:
        return error("提醒主题需为 1 到 420 个字符。", 400)

    owner = session["username"]
    store = current_bot().store

    try:
        reminder_id = store.save_reminder(
            owner, topic.strip(), due_at,
            source_thread=payload.get("source_thread"),
            source_turn=payload.get("source_turn")
        )
    except ValueError:
        return error("请提供有效的提醒日期和时间，未指定时区时按北京时间处理。", 400)

    return jsonify(success=True, id=reminder_id)


@bot_bp.delete("/reminders/<reminder_id>")
def cancel_reminder(reminder_id):
    """Cancel a reminder."""
    if not current_bot().store.cancel_reminder(session["username"], reminder_id):
        return error("找不到该提醒。", 404)

    return jsonify(success=True)


@bot_bp.get("/watchlist")
def list_watchlist():
    """List all active watchlist entries for the current account."""
    watchlist = current_bot().store.list_watchlist(session["username"])
    return jsonify(watchlist=watchlist)


@bot_bp.post("/watchlist")
def save_watchlist():
    """Create a new watchlist entry."""
    payload = request.get_json(silent=True)

    if not isinstance(payload, dict):
        return error("请求必须是 JSON 对象。", 400)

    topic = payload.get("topic", "").strip()
    keywords = payload.get("keywords", "").strip()

    if not topic:
        return error("关注主题不能为空。", 400)

    if not keywords:
        return error("搜索关键词不能为空。", 400)

    interval = payload.get("check_interval", 60)

    if type(interval) is not int or interval < 15 or interval > 1440:
        return error("检查间隔应为 15 到 1440 分钟。", 400)

    owner = session["username"]
    watchlist_id = current_bot().store.save_watchlist(
        owner, topic, keywords,
        source_filter=payload.get("source_filter"),
        exclude_filter=payload.get("exclude_filter"),
        check_interval=interval,
        expires_at=payload.get("expires_at")
    )
    return jsonify(success=True, id=watchlist_id)


@bot_bp.delete("/watchlist/<watchlist_id>")
def cancel_watchlist(watchlist_id):
    """Cancel a watchlist entry."""
    if not current_bot().store.cancel_watchlist(session["username"], watchlist_id):
        return error("找不到该关注项。", 404)

    return jsonify(success=True)
