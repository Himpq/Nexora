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
            self._migrate(db)

    def _migrate(self, db):
        columns = {row["name"] for row in db.execute("PRAGMA table_info(bot_turns)").fetchall()}

        if "kind" not in columns:
            db.execute("ALTER TABLE bot_turns ADD COLUMN kind TEXT NOT NULL DEFAULT 'main'")

        db.execute("DROP INDEX IF EXISTS bot_turns_active")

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

    def turns(self, owner, thread_id):
        with self.connect() as db:
            if not db.execute("SELECT 1 FROM bot_threads WHERE owner = ? AND id = ?", (owner, thread_id)).fetchone():
                raise LookupError(thread_id)

            rows = db.execute("""SELECT id, message, reply, status, memory_status, kind, created_at
                FROM bot_turns WHERE thread_id = ? ORDER BY sequence""", (thread_id,))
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

    def finish(self, turn_id, status, reply, memory_model=None):
        memory_status = "pending" if status == "complete" else "skipped"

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
            db.execute("""UPDATE bot_turns SET memory_status = ?, summary = ?, memory_id = ?, memory_lease = NULL
                WHERE id = ? AND memory_status = 'pending' AND memory_lease = ?""",
                       (status, summary, memory_id, turn_id, lease))

    def search(self, owner, query, limit=20):
        """Rank matching summaries for the authenticated account."""
        terms = search_terms(query)
        score = " + ".join("(instr(lower(t.summary), ?) > 0)" for _ in terms) if terms else "0"
        minimum = 1 if query else 0

        with self.connect() as db:
            rows = db.execute(f"""SELECT id, thread_id, turn_id, summary, created_at FROM (
                SELECT t.memory_id AS id, t.thread_id, t.id AS turn_id, t.summary, t.created_at,
                       t.sequence, {score} AS score
                FROM bot_turns t JOIN bot_threads b ON b.id = t.thread_id
                WHERE b.owner = ? AND t.memory_status = 'saved'
            ) WHERE score >= ? ORDER BY score DESC, sequence DESC LIMIT ?""", (*terms, owner, minimum, limit))
            return [dict(row) for row in rows]

    def delete_memory(self, owner, memory_id):
        with self.connect() as db:
            result = db.execute("""UPDATE bot_turns SET memory_status = 'deleted', summary = NULL, memory_id = NULL
                WHERE memory_id = ? AND thread_id IN (SELECT id FROM bot_threads WHERE owner = ?)""", (memory_id, owner))
            return result.rowcount == 1
