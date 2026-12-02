import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Menu,
  Search,
  X,
  Inbox,
  Star,
  MailOpen,
  Send,
  Trash2,
  PenSquare,
  LogOut,
  Mail,
} from "lucide-react";
import { api, formatFullDate } from "./api/client";
import NexoraLogo from "./components/NexoraLogo";
import LoginView from "./components/LoginView";
import MailList from "./components/MailList";
import MailDetail from "./components/MailDetail";
import ComposeModal from "./components/ComposeModal";
import LiveStatus from "./components/LiveStatus";

const FOLDERS = [
  { id: "inbox", label: "收件箱", icon: Inbox, countKey: "unread" },
  { id: "starred", label: "已加星标", icon: Star, countKey: "starred" },
  { id: "unread", label: "未读邮件", icon: MailOpen, countKey: "unread" },
  { id: "sent", label: "已发送", icon: Send, countKey: "sent" },
  { id: "trash", label: "回收站", icon: Trash2, countKey: "trash" },
];

export default function App() {
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [folder, setFolder] = useState("inbox");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [offset, setOffset] = useState(0);
  const limit = 50;

  const [mails, setMails] = useState([]);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ inbox: 0, unread: 0, starred: 0, sent: 0, trash: 0 });
  const [listLoading, setListLoading] = useState(false);

  const [selectedKeys, setSelectedKeys] = useState(new Set());
  const [activeMail, setActiveMail] = useState(null);
  const [detailStatus, setDetailStatus] = useState("loading");
  const detailRequest = useRef(null);
  const pendingReads = useRef(new Map());

  const [composeOpen, setComposeOpen] = useState(false);
  const [composeInit, setComposeInit] = useState(null);

  const [wsConnected, setWsConnected] = useState(false);
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((message, type = "info") => {
    setToast({ message, type });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true));
  }, []);

  const loadMails = useCallback(
    async (opts = {}) => {
      if (!user) return;
      const targetFolder = opts.folder ?? folder;
      const targetQ = opts.q ?? searchQuery;
      const targetOffset = opts.offset ?? offset;
      setListLoading(true);
      try {
        const res = await api.listMails({
          folder: targetFolder,
          q: targetQ,
          offset: targetOffset,
          limit,
        });
        setMails(res.mails || []);
        setTotal(res.total || 0);
        if (res.counts) setCounts(res.counts);
      } catch (err) {
        if (err.status === 401) {
          setUser(null);
        } else {
          showToast(err.message || "加载邮件失败", "error");
        }
      } finally {
        setListLoading(false);
      }
    },
    [user, folder, searchQuery, offset, showToast]
  );

  useEffect(() => {
    if (user) {
      loadMails();
    }
  }, [user, loadMails]);

  const latestLoadMails = useRef(loadMails);
  useEffect(() => {
    latestLoadMails.current = loadMails;
  }, [loadMails]);

  // Debounced search
  useEffect(() => {
    const t = setTimeout(() => {
      setOffset(0);
      setSearchQuery(searchInput.trim());
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // WebSocket live updates
  useEffect(() => {
    setWsConnected(false);
    if (!user) return undefined;
    let ws;
    let closed = false;
    let reconnectTimer = null;

    function connect() {
      if (closed) return;
      ws = new WebSocket(api.wsUrl());
      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) {
          reconnectTimer = setTimeout(connect, 5000);
        }
      };
      ws.onerror = () => {
        setWsConnected(false);
      };
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "ready") setWsConnected(true);

          if (msg.type === "mail_event") {
            latestLoadMails.current();
            showToast("收到新邮件动态，已自动刷新", "info");
          }
        } catch {
          // ignore
        }
      };
    }

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws.onclose = null;
      ws.onerror = null;
      ws.onmessage = null;
      ws.close();
    };
  }, [user, showToast]);

  function closeMail() {
    detailRequest.current?.abort();
    setActiveMail(null);
  }

  function handleSelectFolder(nextFolder) {
    setFolder(nextFolder);
    setOffset(0);
    closeMail();
    setSelectedKeys(new Set());
  }

  // 打开详情时先展示列表已有的信息，已读写入独立于正文显示。
  async function handleOpenMail(mail) {
    detailRequest.current?.abort();
    const request = new AbortController();
    detailRequest.current = request;
    setDetailStatus("loading");
    setActiveMail(mail);

    try {
      const { mail: fullMail } = await api.getMail(mail.box, mail.id, request.signal);
      if (request.signal.aborted) return;

      setActiveMail(fullMail);
      setDetailStatus("ready");
      if (fullMail.box === "inbox" && !fullMail.is_read) markOpenedMailRead(fullMail);
    } catch (err) {
      if (request.signal.aborted) return;

      setDetailStatus("error");
      console.warn("NexoraMail: detail request failed", { status: err.status, error: err.name });
    }
  }

  function markOpenedMailRead(mail) {
    const reads = pendingReads.current;
    if (reads.has(mail.id)) return;

    const isCurrentSession = () => pendingReads.current === reads;
    const read = api.markRead(mail.box, mail.id, true)
      .then(() => {
        if (!isCurrentSession()) return;

        setMails((prev) =>
          prev.map((m) => (m.box === mail.box && m.id === mail.id ? { ...m, is_read: true } : m))
        );
        setActiveMail((prev) =>
          prev?.box === mail.box && prev.id === mail.id ? { ...prev, is_read: true } : prev
        );
        setCounts((c) => ({ ...c, unread: Math.max(0, (c.unread || 0) - 1) }));
      })
      .catch((err) => {
        if (isCurrentSession()) showToast(err.message || "标为已读失败", "error");
      })
      .finally(() => reads.delete(mail.id));
    reads.set(mail.id, read);
  }

  async function handleToggleStar(mail) {
    const next = !mail.is_starred;
    try {
      await api.markStar(mail.box, mail.id, next);
      setMails((prev) =>
        prev.map((m) => (m.box === mail.box && m.id === mail.id ? { ...m, is_starred: next } : m))
      );
      if (activeMail && activeMail.box === mail.box && activeMail.id === mail.id) {
        setActiveMail((prev) => ({ ...prev, is_starred: next }));
      }
      loadMails();
    } catch (err) {
      showToast(err.message || "操作失败", "error");
    }
  }

  async function handleToggleRead(mail) {
    const next = !mail.is_read;
    try {
      await api.markRead(mail.box, mail.id, next);
      loadMails();
    } catch (err) {
      showToast(err.message || "操作失败", "error");
    }
  }

  async function handleMarkUnread(mail) {
    try {
      await pendingReads.current.get(mail.id);
      await api.markRead(mail.box, mail.id, false);
      closeMail();
      loadMails();
      showToast("已标为未读", "info");
    } catch (err) {
      showToast(err.message || "操作失败", "error");
    }
  }

  async function handleTrash(mail) {
    try {
      await api.trashMail(mail.box, mail.id);
      if (activeMail && activeMail.id === mail.id) closeMail();
      loadMails();
      showToast("已移至回收站", "info");
    } catch (err) {
      showToast(err.message || "操作失败", "error");
    }
  }

  async function handleRestore(mail) {
    try {
      await api.restoreMail(mail.box, mail.id);
      if (activeMail && activeMail.id === mail.id) closeMail();
      loadMails();
      showToast("已还原邮件", "success");
    } catch (err) {
      showToast(err.message || "还原失败", "error");
    }
  }

  async function handlePermanentDelete(mail) {
    if (!window.confirm("确定要彻底删除这封邮件吗？删除后无法恢复。")) return;
    try {
      await api.deleteMailPermanent(mail.box, mail.id);
      if (activeMail && activeMail.id === mail.id) closeMail();
      loadMails();
      showToast("已彻底删除", "info");
    } catch (err) {
      showToast(err.message || "删除失败", "error");
    }
  }

  function handleToggleSelect(mail) {
    const key = `${mail.box}:${mail.id}`;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function handleToggleSelectAll() {
    const allSelected = mails.length > 0 && mails.every((m) => selectedKeys.has(`${m.box}:${m.id}`));
    if (allSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(mails.map((m) => `${m.box}:${m.id}`)));
    }
  }

  async function handleBatchAction(action) {
    if (action === "delete" && !window.confirm(`确定彻底删除选中的 ${selectedKeys.size} 封邮件吗？`)) {
      return;
    }
    const items = Array.from(selectedKeys).map((k) => {
      const [box, ...rest] = k.split(":");
      return { box, id: rest.join(":") };
    });
    try {
      await api.batchAction(action, items);
      setSelectedKeys(new Set());
      loadMails();
      showToast("批量操作已完成", "success");
    } catch (err) {
      showToast(err.message || "批量操作失败", "error");
    }
  }

  function openCompose(init = null) {
    setComposeInit(init);
    setComposeOpen(true);
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function buildQuoteHeader(mail) {
    return `\n\n------------------ 原始邮件 ------------------\n发件人: ${mail.sender}\n时间: ${formatFullDate(
      mail.timestamp
    )}\n收件人: ${mail.recipient}\n主题: ${mail.subject || "(无主题)"}\n\n${mail.content_text || ""}`;
  }

  function buildQuoteHtml(mail) {
    const inner = mail.content_html
      ? mail.content_html
      : `<pre style="white-space:pre-wrap;font-family:inherit;margin:0;">${escapeHtml(mail.content_text || "")}</pre>`;
    return `<br/><br/><div style="border-left:3px solid #2563EB;padding-left:12px;color:#5F6368;margin-top:8px;"><div style="font-size:12px;margin-bottom:8px;"><b>发件人:</b> ${escapeHtml(
      mail.sender
    )}<br/><b>时间:</b> ${escapeHtml(formatFullDate(mail.timestamp))}<br/><b>收件人:</b> ${escapeHtml(
      mail.recipient
    )}<br/><b>主题:</b> ${escapeHtml(mail.subject || "(无主题)")}</div>${inner}</div>`;
  }

  function handleReply(mail) {
    const subj = (mail.subject || "").startsWith("Re:") ? mail.subject : `Re: ${mail.subject || ""}`;
    openCompose({
      to: mail.reply_to || mail.sender,
      subject: subj,
      body: buildQuoteHeader(mail),
      body_html: buildQuoteHtml(mail),
      in_reply_to: mail.message_id || "",
      references: mail.message_id || "",
    });
  }

  function handleReplyAll(mail) {
    const subj = (mail.subject || "").startsWith("Re:") ? mail.subject : `Re: ${mail.subject || ""}`;
    openCompose({
      to: mail.reply_to || mail.sender,
      cc: mail.cc || "",
      subject: subj,
      body: buildQuoteHeader(mail),
      body_html: buildQuoteHtml(mail),
      in_reply_to: mail.message_id || "",
      references: mail.message_id || "",
    });
  }

  function handleForward(mail) {
    const subj = (mail.subject || "").startsWith("Fwd:") ? mail.subject : `Fwd: ${mail.subject || ""}`;
    openCompose({
      to: "",
      subject: subj,
      body: buildQuoteHeader(mail),
      body_html: buildQuoteHtml(mail),
    });
  }

  async function handleLogout() {
    await api.logout().catch(() => {});
    setUser(null);
    closeMail();
    pendingReads.current = new Map();
    setMails([]);
  }

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#F6F8FC] flex items-center justify-center text-sm text-[#5F6368]">
        正在检查登录状态...
      </div>
    );
  }

  if (!user) {
    return <LoginView onLogin={(u) => setUser(u)} />;
  }

  return (
    <div className="h-screen flex flex-col bg-[#F6F8FC] text-[#1F1F1F] overflow-hidden">
      {/* Top Bar */}
      <header className="h-16 px-4 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-[200px]">
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="p-2.5 rounded-full hover:bg-[#E8EDF5] text-[#5F6368] transition"
            title="展开/收起侧栏"
          >
            <Menu className="w-5 h-5" />
          </button>
          <NexoraLogo />
        </div>

        {/* Gmail Search Pill */}
        <div className="flex-1 min-w-0 max-w-2xl">
          <div className="relative flex items-center bg-[#EAF1FB] focus-within:bg-white focus-within:shadow-md rounded-full px-4 py-2 transition border border-transparent focus-within:border-[#E1E5EA]">
            <Search className="w-4 h-4 text-[#5F6368] mr-3 shrink-0" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="搜索邮件主题、发件人或正文..."
              className="flex-1 min-w-0 bg-transparent text-sm focus:outline-none text-[#1F1F1F] placeholder:text-[#5F6368]"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                className="p-1 rounded-full hover:bg-black/5 text-[#5F6368]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* User Info & WS indicator */}
        <div className="flex items-center gap-2.5 shrink-0">
          <LiveStatus connected={wsConnected} />

          <div className="hidden md:flex flex-col items-end leading-tight">
            <span className="text-xs font-medium text-[#1F1F1F]">{user.username}</span>
            <span className="text-[11px] text-[#5F6368]">{user.email}</span>
          </div>

          <div className="w-8 h-8 rounded-full bg-[#0B57D0] text-white flex items-center justify-center text-sm font-medium">
            {user.username.charAt(0).toUpperCase()}
          </div>

          <button
            type="button"
            onClick={handleLogout}
            title="退出登录"
            className="p-2 rounded-full hover:bg-[#E8EDF5] text-[#5F6368] transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 flex min-h-0 px-3 pb-3 gap-3">
        {/* Sidebar */}
        {sidebarOpen && (
          <aside className="w-60 shrink-0 flex flex-col gap-3 pr-1">
            <button
              type="button"
              onClick={() => openCompose(null)}
              className="inline-flex items-center gap-3 bg-[#C2E7FF] hover:bg-[#B3DEFF] hover:shadow-md text-[#001D35] font-medium text-sm px-5 py-3.5 rounded-2xl w-fit transition shadow-sm ml-1"
            >
              <PenSquare className="w-4 h-4" />
              <span>写邮件</span>
            </button>

            <nav className="flex flex-col gap-0.5">
              {FOLDERS.map((item) => {
                const Icon = item.icon;
                const active = folder === item.id;
                const badge = counts[item.countKey] || 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectFolder(item.id)}
                    className={`flex items-center justify-between px-4 py-2 rounded-full text-sm transition ${
                      active
                        ? "bg-[#D3E3FD] text-[#001D35] font-semibold"
                        : "text-[#444746] hover:bg-[#E8EDF5]"
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {badge > 0 && (
                      <span className={`text-xs ${active ? "font-semibold" : "text-[#5F6368]"}`}>
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>
        )}

        {/* Mail Pane */}
        <main className="flex-1 min-w-0 min-h-0">
          {activeMail ? (
            <MailDetail
              key={`${activeMail.box}/${activeMail.id}`}
              mail={activeMail}
              status={detailStatus}
              onRetry={() => handleOpenMail(activeMail)}
              folder={folder}
              onBack={closeMail}
              onToggleStar={handleToggleStar}
              onMarkUnread={handleMarkUnread}
              onTrash={handleTrash}
              onRestore={handleRestore}
              onPermanentDelete={handlePermanentDelete}
              onReply={handleReply}
              onReplyAll={handleReplyAll}
              onForward={handleForward}
            />
          ) : (
            <MailList
              folder={folder}
              mails={mails}
              total={total}
              offset={offset}
              limit={limit}
              loading={listLoading}
              selectedKeys={selectedKeys}
              onToggleSelect={handleToggleSelect}
              onToggleSelectAll={handleToggleSelectAll}
              onOpenMail={handleOpenMail}
              onToggleStar={handleToggleStar}
              onToggleRead={handleToggleRead}
              onTrash={handleTrash}
              onRestore={handleRestore}
              onPermanentDelete={handlePermanentDelete}
              onBatchAction={handleBatchAction}
              onRefresh={() => loadMails()}
              onPageChange={(nextOffset) => setOffset(nextOffset)}
            />
          )}
        </main>
      </div>

      {/* Compose Floating Modal */}
      <ComposeModal
        open={composeOpen}
        initialData={composeInit}
        senderEmail={user.email}
        onClose={() => setComposeOpen(false)}
        onSent={() => loadMails()}
        onToast={showToast}
      />

      {/* Bottom-left Gmail Snackbar */}
      {toast && (
        <div
          className={`fixed bottom-5 left-5 z-50 px-4 py-2.5 rounded-xl text-sm shadow-lg text-white ${
            toast.type === "error"
              ? "bg-red-600"
              : toast.type === "success"
              ? "bg-[#1F1F1F]"
              : "bg-[#303030]"
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
