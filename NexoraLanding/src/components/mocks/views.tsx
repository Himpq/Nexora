import "./mock-layout.css";
import { useState } from "react";
import { useInView } from "../ui";
import { cn } from "../../utils/cn";

/* ============ 邮件中心（NexoraWeb MailCenterView） ============ */
const MAILS = [
    { from: "NexoraMail", subject: "周报摘要 · 2026-W14", time: "09:41", unread: true },
    { from: "lin", subject: "Re: 嵌入模型选型结论", time: "08:12", unread: true },
    { from: "chen", subject: "知识库权限文档已更新", time: "昨天", unread: false },
    { from: "CI", subject: "scheduler #482 passed", time: "昨天", unread: false },
    { from: "admin", subject: "服务器维护通知", time: "04-02", unread: false },
    { from: "lin", subject: "项目资料补充", time: "04-01", unread: false },
    { from: "chen", subject: "本周会议安排", time: "03-31", unread: false },
];

export function MailCenterMock() {
    const [ref, inView] = useInView<HTMLDivElement>(0.2);
    const [folder, setFolder] = useState(0);
    const folders = [
        { name: "收件箱", count: 12 },
        { name: "已发送", count: 0 },
        { name: "草稿", count: 3 },
    ];

    return (
        <div ref={ref} className="product-window mock-mail-window mx-auto max-w-[800px] px-6 py-7">
            <div className="mock-mail-header flex items-start justify-between gap-4">
                <div>
                    <h1 className="text-[28px] font-semibold leading-[1.2] text-[#111]">Mail</h1>
                    <div className="mt-1.5 flex items-center gap-2 text-[13px] text-[#666]">
                        共 15 封
                        <span className="rounded-full bg-[#fdecec] px-2 py-0.5 text-[12px] leading-[18px] text-[#c0392b]">2 未读</span>
                    </div>
                </div>
                <div className="mock-mail-search flex h-10 w-[240px] items-center gap-2 rounded-full border border-[#eaeaea] bg-[#f4f4f4] px-4 text-[14px] text-[#666]">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <circle cx="11" cy="11" r="7" />
                        <path d="m20 20-3.5-3.5" />
                    </svg>
                    搜索邮件
                </div>
            </div>

            <div className="mt-5 flex gap-1.5 border-b border-[#eaeaea] pb-3">
                {folders.map((f, i) => (
                    <button
                        key={f.name}
                        onClick={() => setFolder(i)}
                        className={cn(
                            "flex h-8 items-center gap-2 rounded-full px-3.5 text-[13px] transition-colors",
                            folder === i
                                ? "border border-[#eaeaea] bg-[#f4f4f4] text-[#111]"
                                : "border border-transparent text-[#666] hover:bg-[#f7f7f8]"
                        )}
                    >
                        {f.name}
                        {f.count > 0 && (
                            <span className="min-w-[18px] rounded-full bg-[#f7f7f8] px-1 text-center text-[12px] text-[#666]">{f.count}</span>
                        )}
                    </button>
                ))}
            </div>

            <ul className="divide-y divide-[#eaeaea]">
                {MAILS.map((m, i) => (
                    <li
                        key={m.subject}
                        className={cn(
                            "flex items-center gap-3 px-1 py-3 transition-opacity duration-500",
                            inView ? "opacity-100" : "opacity-0"
                        )}
                        style={{ transitionDelay: `${i * 60}ms` }}
                    >
                        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", m.unread ? "bg-[#dc2626]" : "bg-transparent")} />
                        <span className={cn("w-[92px] shrink-0 truncate text-[13px]", m.unread ? "font-semibold text-[#111]" : "text-[#666]")}>
                            {m.from}
                        </span>
                        <span className={cn("min-w-0 flex-1 truncate text-[13.5px]", m.unread ? "font-medium text-[#111]" : "text-[#111]")}>
                            {m.subject}
                        </span>
                        <span className="shrink-0 text-[12px] text-[#999]">{m.time}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/* ============ 定时任务（ScheduledTasksView） ============ */
const TASKS = [
    { title: "机器学习论文周报", schedule: "每周一 09:00", next: "下次 04-14 09:00", enabled: true },
    { title: "知识库增量摘要", schedule: "每周三、五 21:30", next: "下次 04-16 21:30", enabled: true },
    { title: "服务器状态巡检", schedule: "每天 08:00", next: "已暂停", enabled: false },
];

export function ScheduledMock() {
    const [sel, setSel] = useState(0);
    const t = TASKS[sel];

    return (
        <div className="product-window rounded-lg border border-[#d8dade] bg-white p-5 text-[#111]">
            <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                    <h1 className="text-[20px] font-semibold">定时任务</h1>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-[#666]">
                        结果追加到创建时的对话；原对话删了会自动新建输出会话。
                    </p>
                </div>
                <span className="shrink-0 rounded-[7px] bg-[#111] px-3 py-2 text-[13px] text-white">新建任务</span>
            </div>

            <div className="mock-task-layout grid min-h-[440px] gap-3">
                <aside className="mock-task-list rounded-xl border border-[#eaeaea] p-2">
                    {TASKS.map((item, i) => (
                        <button
                            key={item.title}
                            onClick={() => setSel(i)}
                            className={cn(
                                "mb-0.5 flex w-full flex-col gap-[3px] rounded-lg px-3 py-2.5 text-left",
                                sel === i ? "bg-[#f7f7f8]" : "hover:bg-[#f7f7f8]"
                            )}
                        >
                            <strong className="text-[13.5px]">{item.title}</strong>
                            <span className="text-[12px] text-[#666]">{item.schedule}</span>
                            <small className="text-[12px] text-[#666]">{item.next}</small>
                        </button>
                    ))}
                </aside>

                <div className="rounded-xl border border-[#eaeaea] p-5">
                    <div className="flex items-start justify-between gap-3">
                        <div>
                            <h2 className="text-[17px] font-semibold">{t.title}</h2>
                            <p className="mt-1 text-[13px] text-[#666]">{t.schedule}</p>
                        </div>
                        <span className={cn("text-[12px]", t.enabled ? "text-[#167b4d]" : "text-[#666]")}>
                            {t.enabled ? "运行中" : "已暂停"}
                        </span>
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-[#eaeaea] bg-[#f4f4f4] px-3 py-3">
                        <div>
                            <strong className="text-[13px]">当前输出会话</strong>
                            <div className="mt-0.5 text-[12px] text-[#666]">每次执行的结果会追加到这里</div>
                        </div>
                        <span className="rounded-md border border-[#e0e0e0] bg-white px-2.5 py-1.5 text-[12px]">打开会话</span>
                    </div>

                    <div className="mt-4 border-l-[3px] border-[#2563eb] bg-[#f4f4f4] px-3 py-2.5 text-[13px] leading-relaxed text-[#666]">
                        检索本周新论文，对照知识库里的笔记写一份摘要，发到输出会话。
                    </div>
                </div>
            </div>
        </div>
    );
}
