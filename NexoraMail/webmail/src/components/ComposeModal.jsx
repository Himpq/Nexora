import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Minus,
  Square,
  Copy,
  Paperclip,
  Send,
  FileText,
  Trash2,
  Bold,
  Italic,
  Underline,
  List,
  Link as LinkIcon,
  RemoveFormatting,
  Type,
} from "lucide-react";
import { api, formatBytes } from "../api/client";

export default function ComposeModal({
  open,
  initialData,
  senderEmail,
  onClose,
  onSent,
  onToast,
}) {
  const [minimized, setMinimized] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [showCc, setShowCc] = useState(false);
  const [richMode, setRichMode] = useState(true);
  const [to, setTo] = useState("");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [inReplyTo, setInReplyTo] = useState("");
  const [references, setReferences] = useState("");
  const [files, setFiles] = useState([]);
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef(null);
  const editorRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setMinimized(false);
    setRichMode(true);
    setTo(initialData?.to || "");
    setCc(initialData?.cc || "");
    setShowCc(Boolean(initialData?.cc));
    setSubject(initialData?.subject || "");
    setBodyText(initialData?.body || "");
    setInReplyTo(initialData?.in_reply_to || "");
    setReferences(initialData?.references || "");
    setFiles([]);
    setTimeout(() => {
      if (editorRef.current) {
        editorRef.current.innerHTML = initialData?.body_html || "";
        editorRef.current.focus();
      }
    }, 0);
  }, [open, initialData]);

  if (!open) return null;

  function execCmd(cmd, value = null) {
    if (!editorRef.current) return;
    editorRef.current.focus();
    document.execCommand(cmd, false, value);
  }

  function handleInsertLink() {
    const url = window.prompt("输入链接地址 (https://...):", "https://");
    if (url && url.trim()) {
      execCmd("createLink", url.trim());
    }
  }

  function toggleRichMode() {
    if (richMode) {
      const text = editorRef.current ? editorRef.current.innerText : bodyText;
      setBodyText(text);
      setRichMode(false);
    } else {
      setRichMode(true);
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerText = bodyText;
        }
      }, 0);
    }
  }

  function addFiles(fileList) {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    setFiles((prev) => [...prev, ...incoming]);
  }

  function removeFile(idx) {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSend(e) {
    e.preventDefault();
    if (!to.trim()) {
      onToast("请填写收件人邮箱", "error");
      return;
    }
    const finalHtml = richMode && editorRef.current ? editorRef.current.innerHTML : "";
    const finalText = richMode && editorRef.current ? editorRef.current.innerText : bodyText;

    setSending(true);
    try {
      await api.sendMail({
        to: to.trim(),
        cc: cc.trim(),
        subject: subject.trim() || "(无主题)",
        body_text: finalText,
        body_html: finalHtml,
        in_reply_to: inReplyTo,
        references,
        files,
      });
      onToast("邮件已发送", "success");
      onSent();
      onClose();
    } catch (err) {
      onToast(err.message || "发送失败", "error");
    } finally {
      setSending(false);
    }
  }

  const sizeClass = maximized
    ? "inset-6 sm:inset-10 w-auto h-auto"
    : minimized
    ? "bottom-0 right-6 w-80 h-11"
    : "bottom-0 right-4 sm:right-8 w-[calc(100vw-2rem)] sm:w-[600px] h-[540px]";

  return (
    <div
      className={`fixed z-40 bg-white rounded-t-2xl ${
        maximized ? "rounded-b-2xl" : ""
      } shadow-2xl border border-[#C4C7C5] flex flex-col overflow-hidden transition-all ${sizeClass}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        addFiles(e.dataTransfer.files);
      }}
    >
      <div
        onClick={() => minimized && setMinimized(false)}
        className="flex items-center justify-between px-4 py-2.5 bg-[#F2F6FC] border-b border-[#E1E5EA] cursor-pointer select-none"
      >
        <span className="text-sm font-medium text-[#1F1F1F] truncate">
          {subject.trim() ? subject : "新邮件"}
        </span>
        <div className="flex items-center -mr-2" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => {
              setMinimized(!minimized);
              if (maximized) setMaximized(false);
            }}
            className="w-8 h-7 flex items-center justify-center rounded hover:bg-[#E1E5EA] text-[#444746] transition"
            title={minimized ? "恢复" : "最小化"}
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setMaximized(!maximized);
              setMinimized(false);
            }}
            className="w-8 h-7 flex items-center justify-center rounded hover:bg-[#E1E5EA] text-[#444746] transition"
            title={maximized ? "向下还原" : "最大化"}
          >
            {maximized ? <Copy className="w-3 h-3" /> : <Square className="w-3 h-3" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-7 flex items-center justify-center rounded hover:bg-[#E81123] hover:text-white text-[#444746] transition"
            title="关闭"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <form
        onSubmit={handleSend}
        className={minimized ? "hidden" : "flex-1 flex flex-col min-h-0 relative"}
      >
          {dragging && (
            <div className="absolute inset-0 z-20 bg-[#D3E3FD]/80 border-2 border-dashed border-[#2563EB] flex items-center justify-center text-sm font-medium text-[#2563EB]">
              松开即可添加附件
            </div>
          )}

          <div className="px-4 py-1.5 border-b border-[#F1F3F4] flex items-center justify-between text-xs text-[#5F6368]">
            <span>发件人: {senderEmail}</span>
            {!showCc && (
              <button
                type="button"
                onClick={() => setShowCc(true)}
                className="hover:text-[#2563EB] font-medium"
              >
                抄送
              </button>
            )}
          </div>

          <div className="px-4 border-b border-[#F1F3F4] flex items-center gap-2">
            <span className="text-xs text-[#5F6368] w-10 shrink-0">收件人</span>
            <input
              type="text"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="多个收件人请用逗号分隔"
              className="flex-1 py-2 text-sm focus:outline-none"
            />
          </div>

          {showCc && (
            <div className="px-4 border-b border-[#F1F3F4] flex items-center gap-2">
              <span className="text-xs text-[#5F6368] w-10 shrink-0">抄送</span>
              <input
                type="text"
                value={cc}
                onChange={(e) => setCc(e.target.value)}
                placeholder="抄送邮箱（可选）"
                className="flex-1 py-2 text-sm focus:outline-none"
              />
            </div>
          )}

          <div className="px-4 border-b border-[#F1F3F4]">
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="主题"
              className="w-full py-2 text-sm focus:outline-none"
            />
          </div>

          {richMode ? (
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              className="flex-1 px-4 py-3 text-sm overflow-y-auto focus:outline-none leading-relaxed"
            />
          ) : (
            <textarea
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              placeholder="输入邮件正文..."
              className="flex-1 px-4 py-3 text-sm resize-none focus:outline-none leading-relaxed"
            />
          )}

          {files.length > 0 && (
            <div className="px-4 py-2 border-t border-[#F1F3F4] max-h-28 overflow-y-auto flex flex-wrap gap-2 bg-[#F8FAFD]">
              {files.map((f, idx) => (
                <div
                  key={`${f.name}-${idx}`}
                  className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-white border border-[#E1E5EA] text-xs"
                >
                  <FileText className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
                  <span className="max-w-[140px] truncate">{f.name}</span>
                  <span className="text-[#5F6368]">{formatBytes(f.size)}</span>
                  <button
                    type="button"
                    onClick={() => removeFile(idx)}
                    className="text-[#5F6368] hover:text-red-600"
                    title="移除附件"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Rich text formatting bar */}
          <div className="px-3 py-1.5 border-t border-[#F1F3F4] flex items-center justify-between bg-[#F8FAFD]">
            <div className="flex items-center gap-0.5">
              {richMode && (
                <>
                  <button
                    type="button"
                    onClick={() => execCmd("bold")}
                    title="加粗"
                    className="p-1.5 rounded hover:bg-[#E8EDF5] text-[#444746]"
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => execCmd("italic")}
                    title="斜体"
                    className="p-1.5 rounded hover:bg-[#E8EDF5] text-[#444746]"
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => execCmd("underline")}
                    title="下划线"
                    className="p-1.5 rounded hover:bg-[#E8EDF5] text-[#444746]"
                  >
                    <Underline className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => execCmd("insertUnorderedList")}
                    title="项目符号"
                    className="p-1.5 rounded hover:bg-[#E8EDF5] text-[#444746]"
                  >
                    <List className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleInsertLink}
                    title="插入链接"
                    className="p-1.5 rounded hover:bg-[#E8EDF5] text-[#444746]"
                  >
                    <LinkIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => execCmd("removeFormat")}
                    title="清除格式"
                    className="p-1.5 rounded hover:bg-[#E8EDF5] text-[#444746]"
                  >
                    <RemoveFormatting className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={toggleRichMode}
              className="inline-flex items-center gap-1 text-[11px] text-[#5F6368] hover:text-[#1F1F1F] px-2 py-1 rounded hover:bg-[#E8EDF5]"
            >
              <Type className="w-3 h-3" />
              {richMode ? "切换纯文本" : "切换富文本"}
            </button>
          </div>

          <div className="px-4 py-2.5 border-t border-[#E1E5EA] flex items-center justify-between bg-white">
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={sending}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-full bg-[#2E5BFF] hover:bg-[#1E4AD9] disabled:opacity-60 text-white text-sm font-medium transition shadow-sm"
              >
                <Send className="w-3.5 h-3.5" />
                {sending ? "发送中..." : "发送"}
              </button>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="添加附件"
                className="p-2 rounded-full hover:bg-[#F2F6FC] text-[#5F6368] transition"
              >
                <Paperclip className="w-4 h-4" />
              </button>
            </div>

            <span className="text-[11px] text-[#5F6368] hidden sm:inline">默认富文本模式 · 支持拖拽附件</span>
          </div>
      </form>
    </div>
  );
}