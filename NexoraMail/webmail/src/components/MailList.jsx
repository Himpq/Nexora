import React from "react";
import {
  CheckSquare,
  Square,
  Star,
  Trash2,
  MailOpen,
  Mail,
  RotateCcw,
  Paperclip,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Inbox,
} from "lucide-react";
import { extractDisplayName, formatMailDate } from "../api/client";

export default function MailList({
  folder,
  mails,
  total,
  offset,
  limit,
  loading,
  selectedKeys,
  onToggleSelect,
  onToggleSelectAll,
  onOpenMail,
  onToggleStar,
  onToggleRead,
  onTrash,
  onRestore,
  onPermanentDelete,
  onBatchAction,
  onRefresh,
  onPageChange,
}) {
  const allSelected = mails.length > 0 && mails.every((m) => selectedKeys.has(`${m.box}:${m.id}`));
  const hasSelection = selectedKeys.size > 0;
  const startNum = total === 0 ? 0 : offset + 1;
  const endNum = Math.min(offset + mails.length, total);

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl border border-[#E1E5EA] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-[#E1E5EA] min-h-[48px] bg-white">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleSelectAll}
            title={allSelected ? "取消全选" : "全选当前页"}
            className="p-2 rounded-full hover:bg-[#F2F6FC] text-[#5F6368] transition"
          >
            {allSelected ? (
              <CheckSquare className="w-4 h-4 text-[#0B57D0]" />
            ) : (
              <Square className="w-4 h-4" />
            )}
          </button>

          {!hasSelection ? (
            <button
              type="button"
              onClick={onRefresh}
              title="刷新"
              className="p-2 rounded-full hover:bg-[#F2F6FC] text-[#5F6368] transition"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin text-[#0B57D0]" : ""}`} />
            </button>
          ) : (
            <div className="flex items-center gap-1 ml-1">
              <button
                type="button"
                onClick={() => onBatchAction("read")}
                title="标为已读"
                className="p-2 rounded-full hover:bg-[#F2F6FC] text-[#5F6368] transition"
              >
                <MailOpen className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onBatchAction("unread")}
                title="标为未读"
                className="p-2 rounded-full hover:bg-[#F2F6FC] text-[#5F6368] transition"
              >
                <Mail className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onBatchAction("star")}
                title="加上星标"
                className="p-2 rounded-full hover:bg-[#F2F6FC] text-[#5F6368] transition"
              >
                <Star className="w-4 h-4" />
              </button>
              {folder === "trash" ? (
                <>
                  <button
                    type="button"
                    onClick={() => onBatchAction("restore")}
                    title="还原到原位置"
                    className="p-2 rounded-full hover:bg-[#F2F6FC] text-[#5F6368] transition"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onBatchAction("delete")}
                    title="彻底删除"
                    className="p-2 rounded-full hover:bg-red-50 text-red-600 transition"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onBatchAction("trash")}
                  title="移至回收站"
                  className="p-2 rounded-full hover:bg-[#F2F6FC] text-[#5F6368] transition"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              <span className="text-xs text-[#5F6368] ml-2">已选 {selectedKeys.size} 封</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-[#5F6368]">
          <span>
            {startNum}-{endNum} / {total}
          </span>
          <div className="flex items-center">
            <button
              type="button"
              disabled={offset <= 0}
              onClick={() => onPageChange(Math.max(0, offset - limit))}
              className="p-1.5 rounded-full hover:bg-[#F2F6FC] disabled:opacity-35 transition"
              title="上一页"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={offset + limit >= total}
              onClick={() => onPageChange(offset + limit)}
              className="p-1.5 rounded-full hover:bg-[#F2F6FC] disabled:opacity-35 transition"
              title="下一页"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[#F1F3F4]">
        {loading && mails.length === 0 ? (
          <div className="py-20 text-center text-sm text-[#5F6368]">正在加载邮件...</div>
        ) : mails.length === 0 ? (
          <div className="py-24 flex flex-col items-center justify-center text-[#5F6368]">
            <Inbox className="w-12 h-12 mb-3 text-[#C4C7C5]" />
            <p className="text-sm font-medium">当前文件夹暂无邮件</p>
          </div>
        ) : (
          mails.map((mail) => {
            const key = `${mail.box}:${mail.id}`;
            const isSelected = selectedKeys.has(key);
            const isUnread = !mail.is_read && mail.box !== "sent";
            const party = mail.box === "sent" ? `收件人: ${extractDisplayName(mail.recipient)}` : extractDisplayName(mail.sender);

            return (
              <div
                key={key}
                onClick={() => onOpenMail(mail)}
                className={`group flex items-center gap-2 px-4 py-2.5 cursor-pointer transition select-none ${
                  isSelected
                    ? "bg-[#C2DBFF]/45"
                    : isUnread
                    ? "bg-white hover:bg-[#F2F6FC]"
                    : "bg-[#F8FAFD] hover:bg-[#F2F6FC]"
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleSelect(mail);
                  }}
                  className="p-1 rounded hover:bg-black/5 text-[#5F6368] shrink-0"
                >
                  {isSelected ? (
                    <CheckSquare className="w-4 h-4 text-[#0B57D0]" />
                  ) : (
                    <Square className="w-4 h-4 opacity-60 group-hover:opacity-100" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleStar(mail);
                  }}
                  className="p-1 rounded hover:bg-black/5 shrink-0"
                  title={mail.is_starred ? "取消星标" : "加星标"}
                >
                  <Star
                    className={`w-4 h-4 transition ${
                      mail.is_starred
                        ? "fill-[#F4B400] text-[#F4B400]"
                        : "text-[#C4C7C5] group-hover:text-[#5F6368]"
                    }`}
                  />
                </button>

                <div
                  className={`w-40 sm:w-48 truncate text-sm shrink-0 ${
                    isUnread ? "font-semibold text-[#1F1F1F]" : "font-normal text-[#444746]"
                  }`}
                >
                  {party}
                </div>

                <div className="flex-1 min-w-0 flex items-center gap-2 text-sm">
                  <span
                    className={`truncate ${
                      isUnread ? "font-semibold text-[#1F1F1F]" : "font-normal text-[#1F1F1F]"
                    }`}
                  >
                    {mail.subject || "(无主题)"}
                  </span>
                  {mail.preview_text && (
                    <span className="truncate text-[#5F6368] font-normal hidden sm:inline">
                      — {mail.preview_text}
                    </span>
                  )}
                </div>

                {mail.has_attachments && (
                  <span
                    className="inline-flex items-center gap-1 text-xs text-[#5F6368] bg-[#EFF3F8] px-2 py-0.5 rounded-full shrink-0"
                    title={`${mail.attachment_count} 个附件`}
                  >
                    <Paperclip className="w-3 h-3" />
                    <span className="hidden md:inline">{mail.attachment_count}</span>
                  </span>
                )}

                <div className="w-24 flex items-center justify-end shrink-0">
                  <div className="hidden group-hover:flex items-center gap-1">
                    {folder === "trash" ? (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRestore(mail);
                          }}
                          title="还原"
                          className="p-1.5 rounded-full hover:bg-black/5 text-[#5F6368]"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onPermanentDelete(mail);
                          }}
                          title="彻底删除"
                          className="p-1.5 rounded-full hover:bg-red-50 text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleRead(mail);
                          }}
                          title={mail.is_read ? "标为未读" : "标为已读"}
                          className="p-1.5 rounded-full hover:bg-black/5 text-[#5F6368]"
                        >
                          {mail.is_read ? <Mail className="w-3.5 h-3.5" /> : <MailOpen className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTrash(mail);
                          }}
                          title="移至回收站"
                          className="p-1.5 rounded-full hover:bg-black/5 text-[#5F6368]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                  <span
                    className={`text-xs group-hover:hidden ${
                      isUnread ? "font-semibold text-[#1F1F1F]" : "text-[#5F6368]"
                    }`}
                  >
                    {formatMailDate(mail.timestamp)}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}