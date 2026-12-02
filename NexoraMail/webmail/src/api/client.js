const BASE = "/api/webmail";

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    credentials: "include",
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  me: () => request("/auth/me"),
  login: (username, password, group = "default") =>
    request("/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password, group }),
    }),
  logout: () => request("/auth/logout", { method: "POST" }),
  listMails: ({ folder = "inbox", q = "", offset = 0, limit = 50 } = {}) => {
    const params = new URLSearchParams({
      folder,
      q,
      offset: String(offset),
      limit: String(limit),
    });
    return request(`/mails?${params.toString()}`);
  },
  getMail: (box, id, signal) =>
    request(`/mails/${encodeURIComponent(box)}/${encodeURIComponent(id)}`, { signal }),
  markRead: (box, id, isRead) =>
    request(`/mails/${encodeURIComponent(box)}/${encodeURIComponent(id)}/read`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_read: isRead }),
    }),
  markStar: (box, id, isStarred) =>
    request(`/mails/${encodeURIComponent(box)}/${encodeURIComponent(id)}/star`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_starred: isStarred }),
    }),
  trashMail: (box, id) =>
    request(`/mails/${encodeURIComponent(box)}/${encodeURIComponent(id)}/trash`, {
      method: "POST",
    }),
  restoreMail: (box, id) =>
    request(`/mails/${encodeURIComponent(box)}/${encodeURIComponent(id)}/restore`, {
      method: "POST",
    }),
  deleteMailPermanent: (box, id) =>
    request(`/mails/${encodeURIComponent(box)}/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  batchAction: (action, items) =>
    request("/mails/batch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, items }),
    }),
  sendMail: async ({ to, cc, subject, body_text, body_html, in_reply_to, references, files = [] }) => {
    const form = new FormData();
    form.append("to", to || "");
    if (cc) form.append("cc", cc);
    form.append("subject", subject || "");
    form.append("body_text", body_text || "");
    if (body_html) form.append("body_html", body_html);
    if (in_reply_to) form.append("in_reply_to", in_reply_to);
    if (references) form.append("references", references);
    for (const f of files) {
      form.append("files", f);
    }
    return request("/send", {
      method: "POST",
      body: form,
    });
  },
  attachmentUrl: (box, id, partIndex, inline = false) => {
    const base = `${BASE}/mails/${encodeURIComponent(box)}/${encodeURIComponent(id)}/attachments/${partIndex}`;
    return inline ? `${base}?inline=1` : base;
  },
  wsUrl: () => {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.host}${BASE}/ws`;
  },
};

export function formatMailDate(ts) {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  }
  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}`;
}

export function formatFullDate(ts) {
  if (!ts) return "";
  return new Date(ts * 1000).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${idx === 0 ? val : val.toFixed(1)} ${units[idx]}`;
}

export function extractDisplayName(addr) {
  if (!addr) return "(未知)";
  const match = String(addr).match(/^"?([^"<]+)"?\s*<([^>]+)>$/);
  if (match) return match[1].trim() || match[2].trim();
  return String(addr).replace(/[<>]/g, "").trim() || "(未知)";
}
