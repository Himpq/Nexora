import { createPortal } from "react-dom";
import "./mock-layout.css";
import { useEffect, useRef, useState } from "react";
import { useStepper, useTypewriter } from "../hooks";
import { useInView, CheckIcon } from "../ui";
import { cn } from "../../utils/cn";

const STEPS = [1000, 1100, 1700, 1800, 1500, 4200, 2400];
const SUMMARY = "已把 pytz 换成 zoneinfo。12 个测试全过，requirements.txt 里那一行也删了。";

export function CodeWindowMock() {
    const [ref, inView] = useInView<HTMLDivElement>(0.2);
    const step = useStepper(STEPS, inView);
    const { out, done } = useTypewriter(SUMMARY, step >= 5, 24);
    const bodyRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const el = bodyRef.current;
        if (!el) return;
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }, [step, out]);

    return (
        <div ref={ref} className="product-window overflow-hidden rounded-lg border border-[#d8dade] bg-white shadow-[0_24px_80px_-32px_rgba(0,0,0,0.45)]">
            <div className="flex h-9 items-center bg-[#050505] px-3 text-[12px]">
                <span className="font-semibold tracking-[-0.3px] text-white">
                    Nexora<span className="text-[#5b8def]">.</span>Code
                </span>
                <span className="ml-3 truncate text-[#888]">~/projects/scheduler</span>
                <div className="ml-auto flex h-full text-[#666]">
                    {["—", "□", "×"].map((c) => (
                        <span key={c} className="grid h-full w-10 place-items-center">{c}</span>
                    ))}
                </div>
            </div>

            {/* 标题栏 36px 与正文 504px 合计 540px，与 Nexora 首屏窗口一致。 */}
            <div className="flex h-[504px] text-[13px]">
                <aside className="mock-responsive-sidebar w-[200px] shrink-0 flex-col bg-[#050505] text-[#a0a0a0]">
                    <div className="px-4 py-4 text-[16px] font-semibold tracking-[-0.4px] text-white">
                        Nexora<span className="text-[#555]">.</span>Code
                    </div>
                    <div className="px-2 pb-3">
                        <div className="flex min-h-10 items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium text-white">
                            <span className="text-[#f59e0b]">+</span> New Chat
                        </div>
                    </div>
                    <div className="flex-1 px-2">
                        {["时区模块重构", "CI 脚本修复", "单元测试补充"].map((t, i) => (
                            <div
                                key={t}
                                className={cn(
                                    "mb-0.5 truncate rounded-md px-3 py-2 text-[13px]",
                                    i === 0 ? "bg-white font-medium text-black" : "text-[#a0a0a0]"
                                )}
                            >
                                {t}
                            </div>
                        ))}
                    </div>
                    <div className="flex items-center gap-2.5 border-t border-[#1a1a1a] px-4 py-3">
                        <span className="grid h-8 w-8 place-items-center rounded-full bg-[#333] text-[12px] font-semibold text-white">H</span>
                        <span className="text-[13px] font-medium text-white">himpq</span>
                    </div>
                </aside>

                <div className="flex min-w-0 flex-1 flex-col bg-white">
                    <header className="flex h-[52px] shrink-0 items-center border-b border-[#eaeaea] px-4">
                        <div className="text-[14px] font-semibold text-[#111]">deepseek-v3</div>
                        <div className="min-w-0 flex-1 truncate px-3 text-center text-[13px] font-medium text-black">时区模块重构</div>
                        <div className="w-16" />
                    </header>

                    <div ref={bodyRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5">
                        <div className="flex justify-end">
                            <div className="row-in max-w-[88%] rounded-[20px_20px_4px_20px] bg-[#f4f4f4] px-4 py-2.5 text-[14px] leading-relaxed text-black">
                                把 utils/date.py 的时区处理换成 zoneinfo，然后跑一下测试
                            </div>
                        </div>

                        <div className="flex gap-3">
                            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-black text-[12px] font-semibold text-white">N</span>
                            <div className="min-w-0 flex-1 space-y-2.5">
                                {step >= 1 && <Step label="FileTool.read" arg="utils/date.py" done={step >= 2} />}
                                {step >= 2 && (
                                    <div className="row-in overflow-hidden rounded-lg border border-[#eaeaea] font-mono text-[12px]">
                                        <div className="flex items-center justify-between bg-[#f7f7f8] px-3 py-1.5 text-[#666]">
                                            <span>utils/date.py</span>
                                            <span className="text-[#2e7d32]">+2 −3</span>
                                        </div>
                                        <div className="bg-[#fafafa] px-3 py-2 leading-[1.65]">
                                            <div className="text-[#c0392b]">- import pytz</div>
                                            <div className="text-[#2e7d32]">+ from zoneinfo import ZoneInfo</div>
                                            <div className="text-[#999]">&nbsp; def to_local(dt, tz="Asia/Shanghai"):</div>
                                            <div className="text-[#c0392b]">-     return dt.astimezone(pytz.timezone(tz))</div>
                                            <div className="text-[#2e7d32]">+     return dt.astimezone(ZoneInfo(tz))</div>
                                        </div>
                                    </div>
                                )}
                                {step >= 3 && (
                                    <div className="row-in overflow-hidden rounded-lg border border-[#eaeaea] bg-white">
                                        <div className="flex items-center justify-between border-b border-[#eaeaea] bg-[#f7f7f8] px-3 py-2">
                                            <span className="text-[12.5px] font-semibold text-[#111]">ShellTool 需要确认</span>
                                            <span className="text-[11px] text-[#666]">写入 / 命令 / 网络确认</span>
                                        </div>
                                        <div className="px-3 py-2.5">
                                            <code className="block rounded-md border border-[#eaeaea] bg-[#f4f4f4] px-2.5 py-2 font-mono text-[12px] text-[#111]">
                                                pytest tests/ -q
                                            </code>
                                            <div className="mt-2.5 flex flex-wrap gap-2">
                                                <span className={cn("rounded-md px-2.5 py-1 text-[12px]", step >= 4 ? "bg-[#111] text-white" : "border border-[#111] text-[#111]")}>
                                                    允许一次
                                                </span>
                                                <span className="rounded-md border border-[#eaeaea] px-2.5 py-1 text-[12px] text-[#666]">本会话允许</span>
                                                <span className="px-2.5 py-1 text-[12px] text-[#b42318]">拒绝</span>
                                            </div>
                                        </div>
                                    </div>
                                )}
                                {step >= 4 && (
                                    <div className="row-in rounded-lg bg-[#111] px-3 py-2 font-mono text-[12px] leading-[1.65] text-[#d6d6dc]">
                                        $ pytest tests/ -q<br />
                                        ............ <span className="text-[#7fdca4]">12 passed</span> in 0.72s
                                    </div>
                                )}
                                {step >= 5 && (
                                    <p className={cn("text-[14px] leading-relaxed text-[#111]", !done && "caret")}>{out}</p>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="shrink-0 px-5 pb-5">
                        <div className="flex items-end gap-3 rounded-xl border border-[#e0e0e0] px-4 py-3">
                            <span className="flex-1 text-[14px] text-[#999]">描述你要做的事…</span>
                            <span className="grid h-8 w-8 place-items-center rounded-md bg-black text-white">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

function Step({ label, arg, done }: { label: string; arg: string; done: boolean }) {
    return (
        <div className="row-in flex items-center gap-2 text-[13px] text-[#6b7280]">
            {done ? <CheckIcon className="h-3.5 w-3.5 text-[#2e7d32]" /> : <span className="pulse-dot h-2 w-2 rounded-full bg-[#d1d5db]" />}
            <span>{label}</span>
            <span className="truncate text-[#9ca3af]">{arg}</span>
        </div>
    );
}

/* ============ 设置 → 工具权限（NexoraCode/ui/settings.html） ============ */
function ModeIcon({ id, className }: { id: string; className?: string }) {
    const common = {
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.9,
        strokeLinecap: "round" as const,
        strokeLinejoin: "round" as const,
        className,
    };
    if (id === "read_only")
        return (
            <svg {...common}>
                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2V3Z" />
                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7V3Z" />
            </svg>
        );
    if (id === "confirm")
        return (
            <svg {...common}>
                <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
                <circle cx="12" cy="12" r="3" />
            </svg>
        );
    return (
        <svg {...common}>
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
        </svg>
    );
}

const MODES = [
    { id: "read_only", name: "只读", desc: "只允许读取和查看信息", color: "#22c55e", tint: "rgba(34,197,94,0.12)" },
    { id: "confirm", name: "写入 / 命令 / 网络确认", desc: "写入文件、执行命令或发起插件网络请求前询问", color: "#3b82f6", tint: "rgba(59,130,246,0.12)" },
    { id: "auto", name: "自动审批", desc: "由设置中的模型判断每项操作", color: "#eab308", tint: "rgba(234,179,8,0.14)" },
    { id: "full", name: "完全访问", desc: "直接执行 Agent 工具操作", color: "#ef4444", tint: "rgba(239,68,68,0.12)" },
];

const NAV = ["通用", "模型 Provider", "对话", "错误处理", "工具权限", "远程连接", "插件", "关于"];

export function ToolsMock() {
    const [mode, setMode] = useState("confirm");
    const [open, setOpen] = useState(false);
    const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number; width: number; maxHeight: number } | null>(null);
    const btnRef = useRef<HTMLButtonElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const current = MODES.find((m) => m.id === mode)!;

    useEffect(() => {
        if (!open) return;
        const place = () => {
            const r = btnRef.current?.getBoundingClientRect();
            if (!r) return;
            const w = Math.min(300, window.innerWidth - 16);
            const below = window.innerHeight - r.bottom;
            const above = r.top;
            const upward = above > below;

            // 菜单在空余较多的一侧展开，长内容在菜单内部滚动。
            setPos({
                top: upward ? undefined : r.bottom + 6,
                bottom: upward ? window.innerHeight - r.top + 6 : undefined,
                left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)),
                width: w,
                maxHeight: Math.max(above, below) - 14,
            });
        };
        place();
        const close = (e: Event) => {
            const t = e.target as Node;
            if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
            setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
        const onScroll = (event: Event) => {
            if (menuRef.current?.contains(event.target as Node)) {
                return;
            }

            setOpen(false);
        };
        window.addEventListener("resize", place);
        document.addEventListener("scroll", onScroll, true);
        document.addEventListener("mousedown", close);
        document.addEventListener("keydown", onKey);
        return () => {
            window.removeEventListener("resize", place);
            document.removeEventListener("scroll", onScroll, true);
            document.removeEventListener("mousedown", close);
            document.removeEventListener("keydown", onKey);
        };
    }, [open ]);

    return (
        <div className="product-window overflow-hidden rounded-lg border border-[#d8dade] bg-white text-[#111]">
            <div className="flex h-9 items-center bg-[#050505] px-3 text-[12px] text-[#a0a0a0]">
                <span className="font-semibold tracking-[-0.4px] text-[#e0e3e9]">
                    Nexora<span className="text-[#5b8def]">.</span>Code
                </span>
                <span className="flex-1 text-center text-[12px]">设置</span>
                <span className="w-16" />
            </div>
            <div className="flex h-[560px]">
                <aside className="mock-responsive-sidebar w-[190px] shrink-0 flex-col bg-[#050505] p-3 text-[#a0a0a0]">
                    {NAV.map((n) => (
                        <div
                            key={n}
                            className={cn(
                                "mb-0.5 rounded-[7px] px-3 py-2 text-[13px]",
                                n === "工具权限" ? "bg-white font-semibold text-black" : "text-[#a0a0a0]"
                            )}
                        >
                            {n}
                        </div>
                    ))}
                </aside>

                <div className="mock-settings-content min-w-0 flex-1 overflow-y-auto bg-white px-8 py-7">
                    <h1 className="text-left text-[26px] font-semibold text-[#111]">默认工具权限</h1>
                    <p className="mt-1.5 max-w-lg text-left text-[13px] leading-relaxed text-[#666]">
                        这里设置的是新建会话的默认权限。每个会话都有自己独立的权限，进入会话后可在输入框旁的权限菜单里单独调整，互不影响；修改这里不会改变已有会话。
                    </p>

                    <div className="mt-3.5 grid items-center gap-4 border-t border-[#eaeaea] py-3 mock-permission-row">
                        <div>
                            <div className="text-[14px] font-semibold">权限模式</div>
                            <div className="mt-0.5 text-[13px] text-[#666]">新建会话的初始工具权限。</div>
                        </div>
                        <button
                            ref={btnRef}
                            type="button"
                            onClick={() => setOpen((v) => !v)}
                            aria-expanded={open}
                            className="flex w-full items-center gap-2.5 rounded-lg border border-[#e0e0e0] bg-white px-3 py-2 text-left"
                        >
                            <span
                                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg"
                                style={{ color: current.color, background: current.tint }}
                            >
                                <ModeIcon id={current.id} className="h-[15px] w-[15px]" />
                            </span>
                            <span className="min-w-0 flex-1">
                                <strong className="block truncate text-[13px]">{current.name}</strong>
                                <small className="block truncate text-[11.5px] text-[#666]">{current.desc}</small>
                            </span>
                            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="shrink-0 text-[#666]">
                                <path d="m5 7.5 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                        </button>
                    </div>

                    {mode === "auto" && (
                        <div className="grid items-center gap-4 border-t border-[#eaeaea] py-3.5 mock-permission-row">
                            <div>
                                <div className="text-[14px] font-semibold">默认自动审批模型</div>
                                <div className="mt-0.5 text-[13px] text-[#666]">用于判断工具操作是否允许执行。</div>
                            </div>
                            <div className="rounded-lg border border-[#e0e0e0] px-3 py-2">
                                <strong className="block text-[13px]">qwen-plus</strong>
                                <small className="text-[11.5px] text-[#666]">DashScope</small>
                            </div>
                        </div>
                    )}

                    <p className="mt-2 text-[12.5px] leading-relaxed text-[#666]">
                        纯只读工具（读取、列目录、搜索、代码扫描）不会走审批模型，直接放行。
                    </p>
                </div>
            </div>

            {open && pos && createPortal(
                <div
                    ref={menuRef}
                    role="menu"
                    className="row-in fixed z-50 overflow-x-hidden overflow-y-auto rounded-xl border border-[#eaeaea] bg-white p-2 shadow-[0_12px_34px_rgba(18,28,42,0.16)]"
                    style={{ top: pos.top, bottom: pos.bottom, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }}
                >
                    <div className="px-2.5 pb-1.5 pt-1 text-[12px] font-semibold text-[#666]">工具权限</div>
                    {MODES.map((m) => (
                        <button
                            key={m.id}
                            type="button"
                            role="menuitemradio"
                            aria-checked={mode === m.id}
                            onClick={() => {
                                setMode(m.id);
                                setOpen(false);
                            }}
                            className="flex min-h-12 w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-[#f7f7f8]"
                            style={mode === m.id ? { background: m.tint } : undefined}
                        >
                            <span
                                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg"
                                style={{ color: m.color, background: m.tint }}
                            >
                                <ModeIcon id={m.id} className="h-[15px] w-[15px]" />
                            </span>
                            <span className="min-w-0 flex-1">
                                <strong className="block text-[13px]">{m.name}</strong>
                                <small className="block text-[11.5px] leading-snug text-[#666]">{m.desc}</small>
                            </span>
                            {mode === m.id && (
                                <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 text-[#111]">
                                    <path d="m4 10 4 4 8-8" />
                                </svg>
                            )}
                        </button>
                    ))}
                </div>,
                document.body
            )}
        </div>
    );
}
