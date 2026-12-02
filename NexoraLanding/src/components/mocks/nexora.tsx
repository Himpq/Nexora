import "./mock-layout.css";
import type { ReactNode } from "react";
import { useStepper, useTypewriter } from "../hooks";
import { useInView, CheckIcon } from "../ui";
import { cn } from "../../utils/cn";

const CHAT_STEPS = [900, 1300, 1300, 5200, 2600];
const ANSWER =
    "已在「项目周报」知识库中匹配到 3 篇相关记录，整理成摘要后发到了 lin@team.cn。主要进展：已完成检索服务部署，并整理了嵌入模型的配置说明。";

export function ChatMock() {
    const [ref, inView] = useInView<HTMLDivElement>(0.2);
    const step = useStepper(CHAT_STEPS, inView);
    const { out, done } = useTypewriter(ANSWER, step >= 3, 24);

    return (
        <div ref={ref} className="product-window overflow-hidden rounded-lg border border-[#d8dade] bg-white shadow-[0_24px_80px_-32px_rgba(0,0,0,0.45)]">
            <div className="flex h-[540px] text-[13px]">
                <aside className="mock-responsive-sidebar w-[220px] shrink-0 flex-col bg-[#050505] text-[#a0a0a0]">
                    <div className="px-5 py-5">
                        <div className="text-[18px] font-semibold tracking-[-0.5px] text-white">
                            Nexora<span className="text-[#555]">.</span>
                        </div>
                    </div>
                    <div className="relative px-2.5 pb-4 after:absolute after:inset-x-[18px] after:bottom-0 after:h-px after:bg-[#1a1a1a]">
                        <ToolbarItem active icon={<PlusIcon className="text-[#f59e0b]" />} label="New Chat" />
                        <ToolbarItem icon={<WindowIcon className="text-[#3b82f6]" />} label="Workspaces" />
                        <ToolbarItem icon={<FolderIcon />} label="Files" />
                        <ToolbarItem icon={<BookMiniIcon />} label="Knowledge" />
                    </div>
                    <div className="flex-1 overflow-hidden px-2.5 pt-3">
                        {["周报整理与邮件投递", "向量库迁移方案评估", "API 网关限流策略"].map((t, i) => (
                            <div
                                key={t}
                                className={cn(
                                    "mb-0.5 truncate rounded-md px-3 py-2.5 text-[13px]",
                                    i === 0 ? "bg-white font-medium text-black" : "text-[#a0a0a0]"
                                )}
                            >
                                {t}
                            </div>
                        ))}
                    </div>
                    <div className="flex items-center gap-3 border-t border-[#1a1a1a] px-4 py-3.5">
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-[#333] text-[12px] font-semibold text-white">H</span>
                        <span className="truncate text-[14px] font-medium text-white">himpq</span>
                    </div>
                </aside>

                <div className="flex min-w-0 flex-1 flex-col bg-white">
                    <header className="flex h-[60px] items-center border-b border-[#eaeaea] px-5">
                        <div className="flex min-w-0 items-center gap-2.5">
                            <button className="grid h-8 w-8 place-items-center rounded text-[#666] hover:bg-black/[0.08]">
                                <SidebarToggleIcon />
                            </button>
                            <div className="flex items-center gap-1.5 text-[14px] font-semibold text-[#111]">
                                qwen-plus
                                <span className="text-[11px] font-normal text-[#999]">DashScope</span>
                                <ChevronIcon />
                            </div>
                        </div>
                        <div className="flex-1 truncate px-4 text-center text-[14px] font-medium text-black">
                            周报整理与邮件投递
                        </div>
                        <div className="flex w-[120px] items-center justify-end gap-1">
                            <HeaderIcon>
                                <NotesIcon />
                            </HeaderIcon>
                            <HeaderIcon>
                                <BookOpenIcon />
                            </HeaderIcon>
                        </div>
                    </header>

                    <div className="flex-1 space-y-6 overflow-hidden px-10 py-8">
                        <div className="mx-auto w-full max-w-[800px] space-y-6">
                            <div className="flex justify-end">
                                <div className="row-in max-w-[85%] rounded-[20px_20px_4px_20px] bg-[#f4f4f4] px-4 py-2.5 text-[15px] leading-relaxed text-black">
                                    检索这周的项目进展记录，整理摘要并发送邮件给 lin@team.cn
                                </div>
                            </div>

                            <div className="flex gap-4">
                                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-black text-[13px] font-semibold text-white">N</span>
                                <div className="min-w-0 flex-1 space-y-2 pt-0.5">
                                    {step >= 1 && <FlowRow name="knowledge_search" arg="项目进展 2026-W14" done={step >= 2} />}
                                    {step >= 2 && <FlowRow name="send_email" arg="lin@team.cn" done={step >= 3} />}
                                    {step >= 3 && (
                                        <p className={cn("text-[15px] leading-relaxed text-[#111]", !done && "caret")}>{out}</p>
                                    )}
                                    {step >= 3 && done && <div className="pt-1 text-[11px] font-medium text-[#999]">qwen-plus</div>}
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="px-8 pb-6">
                        <div className="mx-auto max-w-[800px] rounded-xl border border-[#e0e0e0] bg-white px-4 py-3 shadow-[0_5px_20px_rgba(0,0,0,0.03)]">
                            <div className="mb-2 flex items-center gap-4 border-b border-[#f5f5f5] pb-2 text-[12px] text-[#666]">
                                <span>Thinking</span>
                                <span>Search</span>
                            </div>
                            <div className="flex items-end gap-3">
                                <span className="flex-1 py-1 text-[15px] text-[#999]">给 Nexora 发送消息</span>
                                <span className="grid h-8 w-8 place-items-center rounded-md bg-black text-white">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

function ToolbarItem({ icon, label, active }: { icon: ReactNode; label: string; active?: boolean }) {
    return (
        <div className={cn("mb-0.5 flex min-h-10 items-center gap-2.5 rounded-md px-3 py-2.5 text-[13px] font-medium text-white", active && "bg-[#1a1a1a]")}>
            <span className="grid h-4 w-4 place-items-center text-[14px]">{icon}</span>
            {label}
        </div>
    );
}

function HeaderIcon({ children }: { children: ReactNode }) {
    return <span className="grid h-9 w-9 place-items-center rounded-lg text-[#666]">{children}</span>;
}

function FlowRow({ name, arg, done }: { name: string; arg: string; done: boolean }) {
    return (
        <div className="row-in relative flex items-center gap-2.5 py-0.5 text-[13px] text-[#6b7280]">
            <span className={cn("h-2 w-2 rounded-full", done ? "bg-[#111]" : "pulse-dot bg-[#d1d5db]")} />
            <span>{name}</span>
            <span className="truncate text-[#9ca3af]">{arg}</span>
            {done && <CheckIcon className="ml-auto h-3.5 w-3.5 text-[#2e7d32]" />}
        </div>
    );
}

function PlusIcon({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 16 16" className={cn("h-3.5 w-3.5", className)} fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M8 3v10M3 8h10" />
        </svg>
    );
}
function WindowIcon({ className }: { className?: string }) {
    return (
        <svg viewBox="0 0 16 16" className={cn("h-3.5 w-3.5", className)} fill="none" stroke="currentColor" strokeWidth="1.6">
            <rect x="2" y="3" width="12" height="10" rx="1.5" />
            <path d="M2 6h12" />
        </svg>
    );
}
function FolderIcon() {
    return (
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M2 4.5h4l1.2 1.5H14v7H2z" />
        </svg>
    );
}
function BookMiniIcon() {
    return (
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M3 3.5h5a2 2 0 0 1 2 2v7H5a2 2 0 0 0-2 2zM10 3.5h3v9a2 2 0 0 1-2 2h-1" />
        </svg>
    );
}
function SidebarToggleIcon() {
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path d="M9 3v18" />
        </svg>
    );
}
function ChevronIcon() {
    return (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#8a8a8a" strokeWidth="2">
            <path d="M6 9l6 6 6-6" />
        </svg>
    );
}
function NotesIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M4 3h12a2 2 0 0 1 2 2v12l-4 4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
            <path d="M14 21v-4h4M8 9h6M8 13h6" />
        </svg>
    );
}
function BookOpenIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
            <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
        </svg>
    );
}
