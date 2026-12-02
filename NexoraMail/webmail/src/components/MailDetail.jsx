import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Star,
  Trash2,
  RotateCcw,
  Mail,
  Reply,
  ReplyAll,
  Forward,
  Paperclip,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  X,
  Code,
} from "lucide-react";
import { api, extractDisplayName, formatBytes, formatFullDate } from "../api/client";
import MailHtmlBody from "./MailHtmlBody";

const AVATAR_COLORS = [
  "bg-[#2563EB]",
  "bg-[#188038]",
  "bg-[#D93025]",
  "bg-[#E37400]",
  "bg-[#8430CE]",
  "bg-[#007B83]",
];

function getAvatarColor(name) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function isImageAttachment(att) {
  const ct = (att.content_type || "").toLowerCase();
  const fn = (att.filename || "").toLowerCase();
  return ct.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp|svg)$/.test(fn);
}

function isPdfAttachment(att) {
  const ct = (att.content_type || "").toLowerCase();
  const fn = (att.filename || "").toLowerCase();
  return ct === "application/pdf" || fn.endsWith(".pdf");
}

export default function MailDetail({
  mail,
  status,
  onRetry,
  folder,
  onBack,
  onToggleStar,
  onMarkUnread,
  onTrash,
  onRestore,
  onPermanentDelete,
  onReply,
  onReplyAll,
  onForward,
}) {
  const [viewMode, setViewMode] = useState("html");
  const [previewAtt, setPreviewAtt] = useState(null);

  useEffect(() => {
    setViewMode(mail?.content_html ? "html" : "text");
    setPreviewAtt(null);
  }, [mail?.id, mail?.box, Boolean(mail?.content_html)]);

  const resolvedHtml = useMemo(() => {
    if (!mail?.content_html) return "";
    let html = mail.content_html;
    const atts = mail.attachments || [];
    if (atts.length > 0) {
      const cidMap = {};
      for (const att of atts) {
        if (att.content_id) {
          cidMap[att.content_id.replace(/^<|>$/g, "").toLowerCase()] =
            `${window.location.origin}${api.attachmentUrl(mail.box, mail.id, att.part_index, true)}`;
        }
      }
      html = html.replace(/(["']?)cid:([^"'\s>]+)\1/gi, (m, q, cid) => {
        const key = String(cid || "").replace(/^<|>$/g, "").toLowerCase();
        return cidMap[key] ? `${q || ""}${cidMap[key]}${q || ""}` : m;
      });
    }
    return html;
  }, [mail?.content_html, mail?.attachments, mail?.box, mail?.id]);

  const ready = status === "ready";
  const displayName = extractDisplayName(mail.sender);
  const initial = displayName.charAt(0).toUpperCase() || "M";
  const attachments = mail.attachments || [];
  const hasHtml = Boolean(resolvedHtml);

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl border border-[#E1E5EA] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-[#E1E5EA] min-h-[48px]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onBack}
            title="返回"
            className="p-2 rounded-full hover:bg-[#F2F6FC] text-[#5F6368] transition"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onReply(mail)}
            disabled={!ready}
            title="回复 (Re:)"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full enabled:hover:bg-[#EAF1FB] text-[#2563EB] text-xs font-medium transition disabled:opacity-50"
          >
            <Reply className="w-4 h-4" />
            <span>回复</span>
          </button>

          {folder === "trash" || mail.is_deleted ? (
            <>
              <button
                type="button"
                onClick={() => onRestore(mail)}
                title="还原"
                className="p-2 rounded-full hover:bg-[#F2F6FC] text-[#5F6368] transition"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onPermanentDelete(mail)}
                title="彻底删除"
                className="p-2 rounded-full hover:bg-red-50 text-red-600 transition"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onTrash(mail)}
              title="移至回收站"
              className="p-2 rounded-full hover:bg-[#F2F6FC] text-[#5F6368] transition"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          {mail.box !== "sent" && (
            <button
              type="button"
              onClick={() => onMarkUnread(mail)}
              disabled={!ready}
              title="标为未读"
              className="p-2 rounded-full enabled:hover:bg-[#F2F6FC] text-[#5F6368] transition disabled:opacity-50"
            >
              <Mail className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => onToggleStar(mail)}
            title={mail.is_starred ? "取消星标" : "加星标"}
            className="p-2 rounded-full hover:bg-[#F2F6FC] transition"
          >
            <Star
              className={`w-4 h-4 ${
                mail.is_starred ? "fill-[#F4B400] text-[#F4B400]" : "text-[#5F6368]"
              }`}
            />
          </button>
        </div>

        {hasHtml && (
          <button
            type="button"
            onClick={() => setViewMode(viewMode === "html" ? "text" : "html")}
            className="inline-flex items-center gap-1.5 text-xs text-[#5F6368] hover:text-[#1F1F1F] px-3 py-1.5 rounded-full hover:bg-[#F2F6FC] transition"
          >
            <Code className="w-3.5 h-3.5" />
            {viewMode === "html" ? "纯文本视图" : "富文本视图"}
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        <div className="flex items-start justify-between gap-4 mb-6">
          <h2 className="text-xl font-normal text-[#1F1F1F] leading-snug">
            {mail.subject || "(无主题)"}
          </h2>
          <span className="text-xs px-2.5 py-1 rounded-md bg-[#F0F4F9] text-[#444746] shrink-0">
            {mail.box === "sent" ? "已发送" : "收件箱"}
          </span>
        </div>

        <div className="flex items-start justify-between gap-4 mb-6">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-full text-white flex items-center justify-center font-medium text-sm shrink-0 ${getAvatarColor(
                displayName
              )}`}
            >
              {initial}
            </div>
            <div className="min-w-0">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-sm font-semibold text-[#1F1F1F]">{displayName}</span>
                <span className="text-xs text-[#5F6368] truncate">{mail.sender}</span>
              </div>
              <div className="text-xs text-[#5F6368] mt-0.5 truncate">
                发送至 {mail.recipient || "我"}
                {mail.cc ? ` · 抄送: ${mail.cc}` : ""}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-xs text-[#5F6368]">{formatFullDate(mail.timestamp)}</span>
            <button
              type="button"
              onClick={() => onReply(mail)}
              disabled={!ready}
              title="回复"
              className="p-1.5 rounded-full enabled:hover:bg-[#F2F6FC] text-[#5F6368] transition disabled:opacity-50"
            >
              <Reply className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="mb-6" aria-busy={status === "loading"}>
          {!ready ? (
            <div className="rounded-xl border border-[#E1E5EA] bg-[#F8FAFD] p-4">
              {mail.preview_text && (
                <p className="mb-3 whitespace-pre-wrap break-words text-sm text-[#444746]">
                  {mail.preview_text}
                </p>
              )}
              {status === "loading" ? (
                <p role="status" className="text-sm text-[#5F6368]">正在加载正文…</p>
              ) : (
                <div className="flex items-center gap-3 text-sm">
                  <p role="alert" className="text-[#5F6368]">正文加载失败</p>
                  <button type="button" onClick={onRetry} className="font-medium text-[#0B57D0] hover:underline">
                    重新加载
                  </button>
                </div>
              )}
            </div>
          ) : (
            viewMode === "html" && hasHtml ? (
              <MailHtmlBody html={resolvedHtml} />
            ) : (
              <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-[#1F1F1F]">
                {mail.content_text || "(无正文内容)"}
              </pre>
            )
          )}
        </div>

        {ready && attachments.length > 0 && (
          <div className="border-t border-[#E1E5EA] pt-4 mb-6">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#5F6368] mb-3">
              <Paperclip className="w-3.5 h-3.5" />
              <span>{attachments.length} 个附件</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {attachments.map((att) => {
                const isImg = isImageAttachment(att);
                const isPreviewable = isImg || isPdfAttachment(att);
                const downloadHref = api.attachmentUrl(mail.box, mail.id, att.part_index, false);
                const inlineHref = api.attachmentUrl(mail.box, mail.id, att.part_index, true);

                return (
                  <div
                    key={att.part_index}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-[#E1E5EA] bg-[#F8FAFD] hover:bg-[#F2F6FC] transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isImg ? (
                        <img
                          src={inlineHref}
                          alt={att.filename}
                          className="w-9 h-9 rounded-lg object-cover border border-[#E1E5EA] shrink-0 cursor-pointer"
                          onClick={() => setPreviewAtt({ ...att, url: inlineHref })}
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-[#D3E3FD] text-[#2563EB] flex items-center justify-center shrink-0">
                          <FileText className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#1F1F1F] truncate" title={att.filename}>
                          {att.filename}
                        </div>
                        <div className="text-[11px] text-[#5F6368]">{formatBytes(att.size)}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isPreviewable && (
                        <button
                          type="button"
                          onClick={() => setPreviewAtt({ ...att, url: inlineHref })}
                          title="预览"
                          className="p-1.5 rounded-full hover:bg-black/5 text-[#5F6368]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <a
                        href={downloadHref}
                        download={att.filename}
                        title="下载"
                        className="p-1.5 rounded-full hover:bg-black/5 text-[#2563EB]"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {ready && <div className="flex items-center gap-2.5 pt-2">
          <button
            type="button"
            onClick={() => onReply(mail)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-[#C4C7C5] text-sm font-medium text-[#444746] hover:bg-[#F2F6FC] transition"
          >
            <Reply className="w-4 h-4" />
            回复
          </button>
          <button
            type="button"
            onClick={() => onReplyAll(mail)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-[#C4C7C5] text-sm font-medium text-[#444746] hover:bg-[#F2F6FC] transition"
          >
            <ReplyAll className="w-4 h-4" />
            全部回复
          </button>
          <button
            type="button"
            onClick={() => onForward(mail)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full border border-[#C4C7C5] text-sm font-medium text-[#444746] hover:bg-[#F2F6FC] transition"
          >
            <Forward className="w-4 h-4" />
            转发
          </button>
        </div>}
      </div>

      {previewAtt && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
          onClick={() => setPreviewAtt(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#E1E5EA]">
              <span className="text-sm font-medium truncate">{previewAtt.filename}</span>
              <button
                type="button"
                onClick={() => setPreviewAtt(null)}
                className="p-1.5 rounded-full hover:bg-[#F2F6FC] text-[#5F6368]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4 flex items-center justify-center bg-[#F8FAFD]">
              {isImageAttachment(previewAtt) ? (
                <img src={previewAtt.url} alt={previewAtt.filename} className="max-w-full max-h-[70vh] rounded" />
              ) : (
                <iframe src={previewAtt.url} title={previewAtt.filename} className="w-full h-[70vh] border-0" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
