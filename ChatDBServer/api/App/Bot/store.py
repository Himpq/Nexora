import re
import sqlite3
from contextlib import closing, contextmanager
from datetime import datetime, timedelta, timezone
from uuid import uuid4


SCHEMA = """
CREATE TABLE IF NOT EXISTS bot_threads (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS bot_threads_owner ON bot_threads(owner, created_at);
CREATE TABLE IF NOT EXISTS bot_turns (
    sequence INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE,
    thread_id TEXT NOT NULL REFERENCES bot_threads(id),
    message TEXT NOT NULL, reply TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'running', memory_status TEXT NOT NULL DEFAULT 'waiting',
    summary TEXT, memory_id TEXT UNIQUE, memory_model TEXT, memory_lease TEXT,
    kind TEXT NOT NULL DEFAULT 'main'
);
CREATE INDEX IF NOT EXISTS bot_turns_thread ON bot_turns(thread_id, sequence);
CREATE TABLE IF NOT EXISTS bot_memories (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'fact', topic TEXT NOT NULL DEFAULT '',
    value TEXT NOT NULL, source_thread TEXT, source_turn TEXT,
    created_at TEXT NOT NULL, modified_at TEXT NOT NULL,
    expires_at TEXT, status TEXT NOT NULL DEFAULT 'active', version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS bot_memories_owner ON bot_memories(owner, status, type);
CREATE INDEX IF NOT EXISTS bot_memories_topic ON bot_memories(owner, topic, status);
CREATE TABLE IF NOT EXISTS bot_reminders (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL,
    topic TEXT NOT NULL, due_at TEXT NOT NULL,
    source_thread TEXT, source_turn TEXT,
    created_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active',
    delivered_at TEXT
);
CREATE INDEX IF NOT EXISTS bot_reminders_owner ON bot_reminders(owner, status, due_at);
CREATE TABLE IF NOT EXISTS bot_candidates (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL,
    source TEXT NOT NULL, topic TEXT NOT NULL, event_id TEXT,
    created_at TEXT NOT NULL, expires_at TEXT,
    last_mentioned_at TEXT, status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS bot_candidates_owner ON bot_candidates(owner, status);
CREATE TABLE IF NOT EXISTS bot_watchlist (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL,
    topic TEXT NOT NULL, keywords TEXT NOT NULL,
    source_filter TEXT, exclude_filter TEXT,
    check_interval INTEGER NOT NULL DEFAULT 60,
    timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    expires_at TEXT, created_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    last_checked_at TEXT, last_notified_content TEXT
);
CREATE INDEX IF NOT EXISTS bot_watchlist_owner ON bot_watchlist(owner, status);
CREATE TABLE IF NOT EXISTS bot_watchlist_results (
    id TEXT PRIMARY KEY, watchlist_id TEXT NOT NULL,
    title TEXT, url TEXT, published_at TEXT,
    discovered_at TEXT NOT NULL, version_tag TEXT,
    key_facts TEXT, notified INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'new'
);
CREATE INDEX IF NOT EXISTS bot_watchlist_results_wl ON bot_watchlist_results(watchlist_id, status);
"""


def timestamp(after=timedelta()):
    return (datetime.now(timezone.utc) + after).isoformat(timespec="seconds")


def search_terms(query):
    """Build keyword terms from English words and adjacent Chinese characters."""
    tokens = re.findall(r"[a-z0-9]+|[㐀-鿿]+", query.casefold())
    terms = []

    for token in tokens:
        if token.isascii() or len(token) == 1:
            terms.append(token)
        else:
            terms.extend(token[index:index + 2] for index in range(len(token) - 1))

    return [term for term in dict.fromkeys(terms) if term not in {"我想", "请问", "什么", "可以", "一下", "the", "what", "when", "about", "is", "my"}][:24]


class BotStore:
    def __init__(self, path):
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)

        with self.connect() as db:
            db.executescript(SCHEMA)
            db.execute("BEGIN IMMEDIATE")
            self._migrate(db)

    def _migrate(self, db):
        columns = {row["name"] for row in db.execute("PRAGMA table_info(bot_turns)").fetchall()}

        if "kind" not in columns:
            db.execute("ALTER TABLE bot_turns ADD COLUMN kind TEXT NOT NULL DEFAULT 'main'")

        db.execute("DROP INDEX IF EXISTS bot_turns_active")

        # SCHEMA creates missing tables. Only migrations for existing databases belong here.
        watch_columns = {row["name"] for row in db.execute("PRAGMA table_info(bot_watchlist)")}

        if "retry_at" not in watch_columns:
            db.execute("ALTER TABLE bot_watchlist ADD COLUMN retry_at TEXT")

        if "failures" not in watch_columns:
            db.execute("ALTER TABLE bot_watchlist ADD COLUMN failures INTEGER NOT NULL DEFAULT 0")

        # 已有的带偏移时间也要按同一 UTC 格式排序。
        for item in db.execute("""SELECT id, due_at FROM bot_reminders
                WHERE status='active' AND due_at NOT LIKE '%+00:00'""").fetchall():

            try:
                due = self.normalize_to_utc(item["due_at"])
            except ValueError:
                db.execute("UPDATE bot_reminders SET status='invalid' WHERE id=?", (item["id"],))
                continue

            db.execute("UPDATE bot_reminders SET due_at=? WHERE id=?", (due, item["id"]))

        self._migrate_summaries_to_memories(db)

    @staticmethod
    def _migrate_summaries_to_memories(db):
        """Migrate existing bot_turns.summary records into bot_memories, preserving IDs."""
        rows = db.execute("""SELECT t.memory_id, b.owner, t.thread_id, t.id, t.summary, t.created_at
            FROM bot_turns t JOIN bot_threads b ON b.id = t.thread_id
            WHERE t.memory_status = 'saved' AND t.summary IS NOT NULL
            AND t.memory_id NOT IN (SELECT id FROM bot_memories)""").fetchall()

        for row in rows:
            db.execute("""INSERT INTO bot_memories(id, owner, type, topic, value, source_thread, source_turn,
                created_at, modified_at, status)
                VALUES (?, ?, 'fact', '', ?, ?, ?, ?, ?, 'active')""",
                (row["memory_id"], row["owner"], row["summary"], row["thread_id"], row["id"],
                 row["created_at"], row["created_at"]))

    @contextmanager
    def connect(self):
        with closing(sqlite3.connect(self.path, timeout=10)) as db, db:
            db.row_factory = sqlite3.Row
            db.execute("PRAGMA foreign_keys = ON")
            yield db

    def threads(self, owner):
        with self.connect() as db:
            rows = db.execute("SELECT id, title, created_at FROM bot_threads WHERE owner = ? ORDER BY created_at DESC, rowid DESC LIMIT 100", (owner,))
            return [dict(row) for row in rows]

    def turns(self, owner, thread_id, since_seq=0):
        with self.connect() as db:
            if not db.execute("SELECT 1 FROM bot_threads WHERE owner = ? AND id = ?", (owner, thread_id)).fetchone():
                raise LookupError(thread_id)

            rows = db.execute("""SELECT id, message, reply, status, memory_status, kind, created_at, sequence
                FROM bot_turns WHERE thread_id = ? AND sequence > ? ORDER BY sequence""", (thread_id, since_seq))
            return [dict(row) for row in rows]

    def rename_thread(self, owner, thread_id, title):
        with self.connect() as db:
            result = db.execute("UPDATE bot_threads SET title = ? WHERE owner = ? AND id = ?", (title, owner, thread_id))
            return result.rowcount == 1

    def delete_thread(self, owner, thread_id):
        with self.connect() as db:
            if not db.execute("SELECT 1 FROM bot_threads WHERE owner = ? AND id = ?", (owner, thread_id)).fetchone():
                return False

            db.execute("DELETE FROM bot_turns WHERE thread_id = ?", (thread_id,))
            # 清理关联的结构化记忆，防止删除会话后记忆仍可被检索
            db.execute("UPDATE bot_memories SET status = 'deleted', modified_at = ? WHERE source_thread = ? AND owner = ?",
                       (timestamp(), thread_id, owner))
            db.execute("DELETE FROM bot_threads WHERE owner = ? AND id = ?", (owner, thread_id))
            return True

    def begin(self, owner, thread_id, message, turn_id, kind="main"):
        """Reserve a turn and snapshot the recent successful turns in one transaction."""
        now = timestamp()

        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")

            if db.execute("SELECT 1 FROM bot_turns WHERE id = ?", (turn_id,)).fetchone():
                raise FileExistsError("duplicate turn")

            if thread_id:
                if not db.execute("SELECT 1 FROM bot_threads WHERE owner = ? AND id = ?", (owner, thread_id)).fetchone():
                    raise LookupError(thread_id)
            else:
                thread_id = uuid4().hex
                db.execute("INSERT INTO bot_threads VALUES (?, ?, ?, ?)", (thread_id, owner, message[:40], now))

            expired = timestamp(timedelta(minutes=-30))
            db.execute("""UPDATE bot_turns SET status = 'failed', memory_status = 'skipped'
                WHERE thread_id = ? AND status = 'running' AND created_at < ?""", (thread_id, expired))

            recent = db.execute("""SELECT message, reply FROM bot_turns WHERE thread_id = ? AND status = 'complete'
                ORDER BY sequence DESC LIMIT 4""", (thread_id,)).fetchall()
            db.execute("INSERT INTO bot_turns(id, thread_id, message, created_at, kind) VALUES (?, ?, ?, ?, ?)",
                       (turn_id, thread_id, message, now, kind))

        return thread_id, [{"message": row["message"][-600:], "reply": row["reply"][-900:]} for row in reversed(recent)]

    def finish(self, turn_id, status, reply, memory_model=None, *, extract=True):
        memory_status = "pending" if status == "complete" and extract else "skipped"

        with self.connect() as db:
            result = db.execute("""UPDATE bot_turns SET status = ?, reply = ?, memory_status = ?, memory_model = ?
                WHERE id = ? AND status = 'running'""", (status, reply, memory_status, memory_model, turn_id))
            return result.rowcount == 1

    def pending_memories(self, owner):
        with self.connect() as db:
            rows = db.execute("""SELECT t.id FROM bot_turns t JOIN bot_threads b ON b.id = t.thread_id
                WHERE b.owner = ? AND t.memory_status = 'pending' AND (t.memory_lease IS NULL OR t.memory_lease < ?)
                ORDER BY t.sequence LIMIT 12""", (owner, timestamp()))
            return [row["id"] for row in rows]

    def claim_memory(self, turn_id):
        """Reserve saved turn data for a worker, with an expiry if the process exits."""
        lease = timestamp(timedelta(minutes=15))

        with self.connect() as db:
            claimed = db.execute("""UPDATE bot_turns SET memory_lease = ? WHERE id = ? AND memory_status = 'pending'
                AND (memory_lease IS NULL OR memory_lease < ?)""", (lease, turn_id, timestamp()))

            if claimed.rowcount == 0:
                return None

            row = db.execute("""SELECT b.owner, t.message, t.reply, t.memory_model, t.memory_lease
                FROM bot_turns t JOIN bot_threads b ON b.id = t.thread_id WHERE t.id = ?""", (turn_id,)).fetchone()
            return dict(row)

    def finish_memory(self, turn_id, lease, status, summary=None):
        memory_id = uuid4().hex if summary else None

        with self.connect() as db:
            result = db.execute("""UPDATE bot_turns SET memory_status = ?, summary = ?, memory_id = ?, memory_lease = NULL
                WHERE id = ? AND memory_status = 'pending' AND memory_lease = ?""",
                       (status, summary, memory_id, turn_id, lease))

            # 只有 UPDATE 成功（rowcount > 0）才写入 bot_memories，防止过期任务回写
            if result.rowcount > 0 and status == "saved" and summary:
                row = db.execute("""SELECT b.owner, t.thread_id, t.created_at
                    FROM bot_turns t JOIN bot_threads b ON b.id = t.thread_id
                    WHERE t.id = ?""", (turn_id,)).fetchone()

                if row:
                    now = timestamp()
                    db.execute("""INSERT INTO bot_memories(id, owner, type, topic, value,
                        source_thread, source_turn, created_at, modified_at, status)
                        VALUES (?, ?, 'fact', '', ?, ?, ?, ?, ?, 'active')""",
                        (memory_id, row["owner"], summary, row["thread_id"], turn_id,
                         row["created_at"], now))

    def search(self, owner, query, limit=20):
        """Rank matching memories from bot_memories for the authenticated account."""
        terms = search_terms(query)
        score = " + ".join("(instr(lower(m.value), ?) > 0) + (instr(lower(m.topic), ?) > 0)" for _ in terms) if terms else "0"
        minimum = 1 if query else 0

        with self.connect() as db:
            rows = db.execute(f"""SELECT id, thread_id, turn_id, summary, created_at FROM (
                SELECT m.id AS id, m.source_thread AS thread_id, m.source_turn AS turn_id,
                       m.value AS summary, m.created_at, m.modified_at,
                       {score} AS score
                FROM bot_memories m
                WHERE m.owner = ? AND m.status = 'active'
                AND (m.expires_at IS NULL OR m.expires_at > ?)
            ) WHERE score >= ? ORDER BY score DESC, modified_at DESC LIMIT ?""",
                (*[t for term in terms for t in (term, term)], owner, timestamp(), minimum, limit))
            return [dict(row) for row in rows]

    def delete_memory(self, owner, memory_id):
        with self.connect() as db:
            result = db.execute("""UPDATE bot_turns SET memory_status = 'deleted', summary = NULL, memory_id = NULL
                WHERE memory_id = ? AND thread_id IN (SELECT id FROM bot_threads WHERE owner = ?)""", (memory_id, owner))
            db.execute("UPDATE bot_memories SET status = 'deleted', modified_at = ? WHERE id = ? AND owner = ?",
                       (timestamp(), memory_id, owner))
            return result.rowcount == 1 or db.execute("SELECT 1 FROM bot_memories WHERE id = ? AND owner = ? AND status = 'deleted'",
                                                       (memory_id, owner)).fetchone() is not None

    def save_memory(self, owner, memory_type, topic, value, source_thread=None, source_turn=None, expires_at=None):
        """Insert a new memory entry. Single-value facts replace the existing active one."""
        memory_id = uuid4().hex
        now = timestamp()

        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")

            if memory_type == "fact":
                existing = db.execute("""SELECT id FROM bot_memories
                    WHERE owner = ? AND type = 'fact' AND topic = ? AND status = 'active'""",
                    (owner, topic)).fetchone()

                if existing:
                    db.execute("UPDATE bot_memories SET status = 'superseded', modified_at = ? WHERE id = ?",
                               (now, existing["id"]))

            db.execute("""INSERT INTO bot_memories(id, owner, type, topic, value, source_thread, source_turn,
                created_at, modified_at, expires_at, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')""",
                (memory_id, owner, memory_type, topic, value, source_thread, source_turn, now, now, expires_at))

        return memory_id

    def update_memory(self, owner, memory_id, value, expires_at=None):
        """Update a memory's value, incrementing version for conflict detection."""
        now = timestamp()

        with self.connect() as db:
            result = db.execute("""UPDATE bot_memories SET value = ?, expires_at = ?, modified_at = ?, version = version + 1
                WHERE id = ? AND owner = ? AND status = 'active'""",
                (value, expires_at, now, memory_id, owner))
            return result.rowcount == 1

    def delete_structured_memory(self, owner, memory_id):
        """Delete a memory from bot_memories and cancel dependent proactive candidates."""
        now = timestamp()

        with self.connect() as db:
            result = db.execute("UPDATE bot_memories SET status = 'deleted', modified_at = ? WHERE id = ? AND owner = ?",
                                (now, memory_id, owner))
            return result.rowcount == 1

    def search_structured_memories(self, owner, query, limit=5):
        """Search active memories by keyword, prioritizing confirmed facts and relevant topics."""
        terms = search_terms(query)
        score = " + ".join("(instr(lower(m.value), ?) > 0) + (instr(lower(m.topic), ?) > 0)" for _ in terms) if terms else "0"
        minimum = 1 if query else 0

        with self.connect() as db:
            rows = db.execute(f"""SELECT id, type, topic, value, source_thread, source_turn,
                created_at, modified_at, expires_at, version FROM (
                SELECT m.*, {score} AS score
                FROM bot_memories m
                WHERE m.owner = ? AND m.status = 'active'
                AND (m.expires_at IS NULL OR m.expires_at > ?)
            ) WHERE score >= ? ORDER BY
                CASE type WHEN 'fact' THEN 0 WHEN 'preference' THEN 1 WHEN 'todo' THEN 2 WHEN 'interest' THEN 3 ELSE 4 END,
                score DESC, modified_at DESC LIMIT ?""",
                (*[t for term in terms for t in (term, term)], owner, timestamp(), minimum, limit))
            return [dict(row) for row in rows]

    def list_structured_memories(self, owner, memory_type=None):
        """List all active memories for an account, optionally filtered by type."""
        with self.connect() as db:
            if memory_type:
                rows = db.execute("""SELECT id, type, topic, value, source_thread, source_turn,
                    created_at, modified_at, expires_at, version
                    FROM bot_memories WHERE owner = ? AND status = 'active' AND type = ?
                    ORDER BY modified_at DESC""", (owner, memory_type))
            else:
                rows = db.execute("""SELECT id, type, topic, value, source_thread, source_turn,
                    created_at, modified_at, expires_at, version
                    FROM bot_memories WHERE owner = ? AND status = 'active'
                    ORDER BY modified_at DESC""", (owner,))
            return [dict(row) for row in rows]

    def get_memory_source(self, owner, memory_id):
        """Get the source thread and turn for a memory, for jump-to-original functionality."""
        with self.connect() as db:
            row = db.execute("""SELECT m.source_thread, m.source_turn, m.value, m.type, m.topic,
                m.created_at, m.modified_at
                FROM bot_memories m WHERE m.id = ? AND m.owner = ?""",
                (memory_id, owner)).fetchone()
            return dict(row) if row else None

    # ---------- Reminders ----------

    def save_reminder(self, owner, topic, due_at, source_thread=None, source_turn=None):
        """Create a scheduled reminder for the account.

        due_at is normalized to UTC before storage to ensure consistent
        timezone comparison in due_reminders().
        """
        reminder_id = uuid4().hex
        now = timestamp()

        normalized_due_at = self.normalize_to_utc(due_at)

        with self.connect() as db:
            db.execute("""INSERT INTO bot_reminders(id, owner, topic, due_at, source_thread, source_turn, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (reminder_id, owner, topic, normalized_due_at, source_thread, source_turn, now))

        return reminder_id

    @staticmethod
    def normalize_to_utc(iso_time):
        """Convert any ISO 8601 time string to UTC for consistent storage and comparison."""
        if not isinstance(iso_time, str) or not re.search(r"[T ]\d{2}:\d{2}", iso_time):
            raise ValueError("需要日期和时间")

        dt = datetime.fromisoformat(iso_time)

        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone(timedelta(hours=8)))

        return dt.astimezone(timezone.utc).isoformat(timespec="seconds")

    def due_reminders(self, owner, now_iso=None):
        """Get all active reminders that are due."""
        now_iso = now_iso or timestamp()

        with self.connect() as db:
            rows = db.execute("""SELECT id, topic, due_at, source_thread, source_turn, created_at
                FROM bot_reminders WHERE owner = ? AND status = 'active' AND due_at <= ?
                ORDER BY due_at""", (owner, now_iso))
            return [dict(row) for row in rows]

    def reschedule_reminder(self, owner, reminder_id, due_at):
        """Change only an outstanding reminder belonging to this account."""
        with self.connect() as db:
            changed = db.execute("""UPDATE bot_reminders SET due_at=?
                WHERE owner=? AND id=? AND status='active'""",
                (self.normalize_to_utc(due_at), owner, reminder_id))
            return changed.rowcount == 1

    def deliver_reminder(self, owner, reminder_id):
        """Mark a reminder as delivered."""
        now = timestamp()

        with self.connect() as db:
            result = db.execute("UPDATE bot_reminders SET status = 'delivered', delivered_at = ? WHERE id = ? AND owner = ? AND status = 'active'",
                                (now, reminder_id, owner))
            return result.rowcount == 1

    def cancel_reminder(self, owner, reminder_id):
        """Cancel a reminder."""
        with self.connect() as db:
            result = db.execute("UPDATE bot_reminders SET status = 'cancelled' WHERE id = ? AND owner = ? AND status = 'active'",
                                (reminder_id, owner))
            return result.rowcount == 1

    def list_reminders(self, owner):
        """List all active reminders for an account."""
        with self.connect() as db:
            rows = db.execute("""SELECT id, topic, due_at, source_thread, source_turn, created_at, status
                FROM bot_reminders WHERE owner = ? AND status = 'active'
                ORDER BY due_at""", (owner,))
            return [dict(row) for row in rows]

    # ---------- Candidates ----------

    def save_candidate(self, owner, source, topic, event_id=None, expires_at=None):
        """Create a proactive message candidate."""
        candidate_id = uuid4().hex
        now = timestamp()

        with self.connect() as db:
            db.execute("""INSERT INTO bot_candidates(id, owner, source, topic, event_id, created_at, expires_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (candidate_id, owner, source, topic, event_id, now, expires_at))

        return candidate_id

    def pending_candidates(self, owner):
        """Get all pending candidates for an account."""
        now = timestamp()

        with self.connect() as db:
            rows = db.execute("""SELECT id, source, topic, event_id, created_at, expires_at, last_mentioned_at
                FROM bot_candidates WHERE owner = ? AND status = 'pending'
                AND (expires_at IS NULL OR expires_at > ?)
                ORDER BY created_at""", (owner, now))
            return [dict(row) for row in rows]

    def mark_candidate_sent(self, owner, candidate_id):
        """Mark a candidate as sent (consumed)."""
        now = timestamp()

        with self.connect() as db:
            result = db.execute("UPDATE bot_candidates SET status = 'sent', last_mentioned_at = ? WHERE id = ? AND owner = ? AND status = 'pending'",
                                (now, candidate_id, owner))
            return result.rowcount == 1

    def mark_candidate_skipped(self, owner, candidate_id):
        """Mark a candidate as skipped."""
        with self.connect() as db:
            result = db.execute("UPDATE bot_candidates SET status = 'skipped' WHERE id = ? AND owner = ? AND status = 'pending'",
                                (candidate_id, owner))
            return result.rowcount == 1

    def dedup_candidate(self, owner, event_id, topic):
        """Check if a candidate with the same event_id or similar topic already exists."""
        with self.connect() as db:
            existing = db.execute("""SELECT id FROM bot_candidates
                WHERE owner = ? AND status = 'pending'
                AND (event_id = ? OR topic = ?)""",
                (owner, event_id or '', topic)).fetchone()
            return existing is not None

    # ---------- Watchlist ----------

    def save_watchlist(self, owner, topic, keywords, source_filter=None, exclude_filter=None,
                       check_interval=60, expires_at=None):
        """Create a watchlist entry for continuous content monitoring."""
        watchlist_id = uuid4().hex
        now = timestamp()

        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            existing = db.execute("""SELECT id FROM bot_watchlist WHERE owner=? AND topic=? AND keywords=?
                AND source_filter IS ? AND exclude_filter IS ? AND status='active'
                AND (expires_at IS NULL OR expires_at>?)""",
                (owner, topic, keywords, source_filter, exclude_filter, now)).fetchone()

            if existing:
                db.execute("UPDATE bot_watchlist SET check_interval=?, expires_at=? WHERE id=?",
                           (check_interval, expires_at, existing["id"]))
                return existing["id"]

            db.execute("""INSERT INTO bot_watchlist(id, owner, topic, keywords,
                source_filter, exclude_filter, check_interval, expires_at, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (watchlist_id, owner, topic, keywords,
                 source_filter, exclude_filter, check_interval, expires_at, now))

        return watchlist_id

    def list_watchlist(self, owner):
        """List all active watchlist entries for an account."""
        with self.connect() as db:
            rows = db.execute("""SELECT id, topic, keywords, source_filter, exclude_filter,
                check_interval, timezone, expires_at, created_at, status,
                last_checked_at, last_notified_content
                FROM bot_watchlist WHERE owner = ? AND status = 'active'
                ORDER BY created_at DESC""", (owner,))
            return [dict(row) for row in rows]

    def edit_watchlist(self, owner, watchlist_id, keywords):
        """A new query starts a fresh baseline and invalidates pending notifications."""
        with self.connect() as db:
            changed = db.execute("""UPDATE bot_watchlist SET keywords=?, last_checked_at=NULL,
                last_notified_content=NULL, failures=0, retry_at=NULL WHERE id=? AND owner=? AND status='active'""",
                (keywords, watchlist_id, owner))

            if changed.rowcount:
                db.execute("UPDATE bot_watchlist_results SET status='invalidated' WHERE watchlist_id=?", (watchlist_id,))

            return changed.rowcount == 1

    def cancel_watchlist(self, owner, watchlist_id):
        """Cancel a watchlist entry."""
        with self.connect() as db:
            result = db.execute("UPDATE bot_watchlist SET status = 'cancelled' WHERE id = ? AND owner = ? AND status = 'active'",
                                (watchlist_id, owner))

            if not result.rowcount:
                return False

            db.execute("UPDATE bot_watchlist_results SET status = 'invalidated' WHERE watchlist_id = ?",
                       (watchlist_id,))

            return result.rowcount == 1

    def due_watchlist(self, now_iso=None):
        """Get all watchlist entries that need checking."""
        now_iso = now_iso or timestamp()
        now = datetime.fromisoformat(now_iso)

        with self.connect() as db:
            rows = db.execute("""SELECT w.id, w.owner, w.topic, w.keywords,
                w.source_filter, w.exclude_filter, w.check_interval,
                w.last_checked_at, w.last_notified_content
                FROM bot_watchlist w WHERE w.status = 'active'
                AND (w.expires_at IS NULL OR w.expires_at > ?) AND (w.retry_at IS NULL OR w.retry_at<=?)
                ORDER BY w.last_checked_at NULLS FIRST""", (now_iso, now_iso)).fetchall()

        due = []

        for row in rows:
            if row["last_checked_at"] is None:
                due.append(dict(row))
                continue

            last_checked = datetime.fromisoformat(row["last_checked_at"])

            if last_checked.tzinfo is None:
                last_checked = last_checked.replace(tzinfo=timezone.utc)

            interval = timedelta(minutes=row["check_interval"])

            if last_checked + interval <= now:
                due.append(dict(row))

        return due

    def mark_watchlist_checked(self, owner, watchlist_id):
        """Update the last_checked_at timestamp for a watchlist entry."""
        now = timestamp()

        with self.connect() as db:
            db.execute("UPDATE bot_watchlist SET last_checked_at = ? WHERE id = ? AND owner = ?",
                       (now, watchlist_id, owner))

    @staticmethod
    def _insert_result(db, watchlist_id, title, url, published_at, version_tag, key_facts, baseline=False):
        result_id = uuid4().hex
        db.execute("""INSERT INTO bot_watchlist_results(id, watchlist_id, title, url,
            published_at, discovered_at, version_tag, key_facts, notified)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (result_id, watchlist_id, title, url, published_at, timestamp(), version_tag, key_facts, int(baseline)))
        return result_id

    def save_watchlist_result(self, watchlist_id, title, url, published_at=None,
                              version_tag=None, key_facts=None):
        with self.connect() as db:
            return self._insert_result(db, watchlist_id, title, url, published_at, version_tag, key_facts)

    @staticmethod
    def _duplicate(db, watchlist_id, url, title, version_tag, key_facts):
        """Compare the most recent revision, preferring the exact URL over a matching headline."""
        old = db.execute("""SELECT version_tag, key_facts FROM bot_watchlist_results
            WHERE watchlist_id=? AND status!='invalidated' AND (url=? OR (title=? AND title!=''))
            ORDER BY (url=?) DESC, rowid DESC LIMIT 1""", (watchlist_id, url, title, url)).fetchone()

        if not old or (key_facts and key_facts != old["key_facts"]):
            return False

        return not (version_tag and old["version_tag"] and version_tag != old["version_tag"])

    def is_duplicate_result(self, watchlist_id, url, title=None, version_tag=None, key_facts=None):
        with self.connect() as db:
            return self._duplicate(db, watchlist_id, url, title, version_tag, key_facts)

    def defer_watch_check(self, entry):
        """Back off independently of successful observations and preserve the previous baseline."""
        with self.connect() as db:
            db.execute("""UPDATE bot_watchlist SET failures=MIN(failures+1, 3),
                retry_at=CASE failures WHEN 0 THEN ? WHEN 1 THEN ? ELSE ? END
                WHERE owner=? AND id=? AND keywords=? AND status='active' AND last_checked_at IS ?""",
                (timestamp(timedelta(minutes=5)), timestamp(timedelta(minutes=15)), timestamp(timedelta(hours=1)),
                 entry["owner"], entry["id"], entry["keywords"], entry.get("last_checked_at")))

    def record_watch_check(self, entry, results):
        """Commit the whole search at once. A cancelled or edited subscription invalidates the response."""
        wid = entry["id"]

        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            current = db.execute("""SELECT last_checked_at FROM bot_watchlist WHERE owner=? AND id=? AND keywords=?
                AND status='active' AND (expires_at IS NULL OR expires_at>?)""",
                (entry["owner"], wid, entry["keywords"], timestamp())).fetchone()

            if not current or current["last_checked_at"] != entry.get("last_checked_at"):
                return

            for title, url, published, facts in results:

                if self._duplicate(db, wid, url, title, published, facts):
                    continue

                db.execute("UPDATE bot_watchlist_results SET notified=1 WHERE watchlist_id=? AND url=?", (wid, url))
                self._insert_result(db, wid, title, url, published, published, facts, current["last_checked_at"] is None)

            db.execute("UPDATE bot_watchlist SET last_checked_at=?, failures=0, retry_at=NULL WHERE id=?", (timestamp(), wid))

    def new_watchlist_results(self, owner, watchlist_id):
        """Include the preceding published text so the model can explain the change."""
        with self.connect() as db:
            rows = db.execute("""SELECT r.id, r.title, r.url, r.published_at, r.discovered_at,
                r.version_tag, r.key_facts,
                (SELECT prev.key_facts FROM bot_watchlist_results prev
                 WHERE prev.watchlist_id=r.watchlist_id AND prev.url=r.url AND prev.rowid<r.rowid
                 ORDER BY prev.rowid DESC LIMIT 1) AS previous_facts
                FROM bot_watchlist_results r JOIN bot_watchlist w ON w.id=r.watchlist_id
                WHERE w.owner=? AND w.id=? AND w.status='active' AND (w.expires_at IS NULL OR w.expires_at>?)
                AND r.status='new' AND r.notified=0 ORDER BY r.rowid LIMIT 6""",
                (owner, watchlist_id, timestamp()))
            return [dict(row) for row in rows]

    def mark_results_notified(self, watchlist_id, result_ids):
        """Mark results as notified and update last_notified_content."""
        now = timestamp()

        with self.connect() as db:
            for result_id in result_ids:
                db.execute("UPDATE bot_watchlist_results SET notified = 1 WHERE id = ?",
                           (result_id,))

            db.execute("UPDATE bot_watchlist SET last_notified_content = ? WHERE id = ?",
                       (now, watchlist_id))
