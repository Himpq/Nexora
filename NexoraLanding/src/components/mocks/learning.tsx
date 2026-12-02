import "./mock-layout.css";
import { useState } from "react";
import { useStepper } from "../hooks";
import { useInView, CheckIcon } from "../ui";
import { cn } from "../../utils/cn";

const READER_STEPS = [1400, 1800, 2400, 3400];

export function ReaderMock() {
    const [ref, inView] = useInView<HTMLDivElement>(0.2);
    const step = useStepper(READER_STEPS, inView);
    const [pick, setPick] = useState<number | null>(null);
    const showQuiz = step >= 2;

    return (
        <div ref={ref} className="product-window overflow-hidden rounded-lg border border-[#d8dade] bg-[#f4f5f7] text-[#1c1f26]">
            {/* Reader header */}
            <div className="flex h-10 items-center gap-3 border-b border-[#e1e4ea] bg-white px-4 font-mono text-[12px]">
                <span className="font-bold">Algorithms & Data Structures</span>
                <span className="mock-reader-chapter text-[#64748b]">/ Chapter 4: Binary Trees</span>
                <span className="mock-reader-progress ml-auto items-center gap-2 text-[#64748b]">
                    Progress:
                    <span className="h-1.5 w-16 bg-[#e2e8f0]">
                        <span className="block h-full bg-[#1e293b] transition-[width] duration-500" style={{ width: step >= 3 ? "64%" : "52%" }} />
                    </span>
                    <span>64%</span>
                </span>
            </div>

            <div className="flex h-[400px] text-[13px]">
                <aside className="mock-reader-outline w-[160px] shrink-0 border-r border-[#e1e4ea] bg-[#fafbfc] p-3 font-mono">
                    <div className="mb-2 text-[10.5px] uppercase tracking-wider text-[#94a3b8]">OUTLINE</div>
                    {[
                        ["4.1 树的基本术语", true],
                        ["4.2 二叉树与遍历", true],
                        ["4.3 二叉搜索树性质", false],
                        ["4.4 平衡二叉树 (AVL)", false],
                        ["4.5 红黑树与 B+ 树", false],
                    ].map(([t, d], i) => (
                        <div key={t as string} className={cn("mb-1 flex items-center gap-1.5 px-2 py-1 text-[11.5px]", i === 2 ? "bg-white font-bold text-black border border-[#e2e8f0]" : "text-[#64748b]")}>
                            {d ? <CheckIcon className="h-3 w-3 text-emerald-600" /> : <span className="h-2 w-2 border border-[#cbd5e1]" />}
                            <span className="truncate">{t as string}</span>
                        </div>
                    ))}
                </aside>

                <article className="relative min-w-0 flex-1 overflow-hidden bg-white p-6 leading-[1.8]">
                    <h4 className="mb-3 font-mono text-[15px] font-bold">4.3 二叉搜索树 (BST) 的性质</h4>
                    <p className="text-[#334155]">
                        二叉搜索树中，任一结点左子树所有键值均小于该结点，右子树所有键值均大于该结点。
                        <mark className={cn("px-1 transition-colors duration-500", step >= 1 ? "bg-amber-100 text-[#0f172a]" : "bg-transparent text-[#334155]")}>
                            对其进行中序遍历可得到严格单调递增序列
                        </mark>
                        ，该单调性可作为判定树合法性的核心不变量。
                    </p>
                    <p className="mt-2 text-[#94a3b8]">检索操作的时间复杂度依赖于树的高度 h，在平衡状态下为 O(log n)……</p>

                    {step >= 1 && (
                        <div className="row-in mt-4 border-l-2 border-amber-500 bg-[#fffbeb] p-3 text-[12px] leading-relaxed text-[#78350f]">
                            <div className="font-mono font-bold text-[#b45309]">ANNOTATION (精读批注)</div>
                            注意：仅校验当前结点与其左右子结点的键值大小不足以保证全局 BST 特性，必须在递归中传递并收紧上下界区间 (min, max)。
                        </div>
                    )}
                </article>

                <aside className="mock-reader-quiz w-[220px] shrink-0 flex-col border-l border-[#e1e4ea] bg-[#fafbfc] p-3">
                    <div className="mb-2 font-mono text-[10.5px] uppercase tracking-wider text-[#94a3b8]">QUIZ & REINFORCE</div>
                    {showQuiz ? (
                        <div className="row-in border border-[#e2e8f0] bg-white p-3">
                            <p className="text-[12px] font-semibold leading-relaxed">对合法的 BST 执行哪种遍历能直接输出有序键值？</p>
                            <div className="mt-2 space-y-1">
                                {["前序遍历 (Pre-order)", "中序遍历 (In-order)", "后序遍历 (Post-order)"].map((o, i) => {
                                    const chosen = pick ?? (step >= 3 ? 1 : null);
                                    return (
                                        <button
                                            key={o}
                                            onClick={() => setPick(i)}
                                            className={cn(
                                                "flex w-full items-center justify-between border px-2 py-1 text-left font-mono text-[11px] transition-colors",
                                                chosen === i
                                                    ? i === 1 ? "border-emerald-500 bg-emerald-50 text-emerald-800 font-bold" : "border-rose-400 bg-rose-50 text-rose-700"
                                                    : "border-[#e2e8f0] hover:bg-[#f8fafc]"
                                            )}
                                        >
                                            <span>{o}</span>
                                            {chosen === i && <span>{i === 1 ? "✓" : "×"}</span>}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            <div className="h-14 animate-pulse bg-[#e2e8f0]" />
                            <div className="h-6 animate-pulse bg-[#e2e8f0]" />
                        </div>
                    )}
                    <div className="mt-auto border border-[#cbd5e1] bg-[#1e293b] p-2.5 font-mono text-[11px] leading-relaxed text-white/90">
                        <div className="text-white/40">COGNITIVE_FEEDBACK</div>
                        知识点「二叉树递归遍历」掌握度达 78%，可进入平衡树章节。
                    </div>
                </aside>
            </div>
        </div>
    );
}

/* ---------- 教材处理流水线 ---------- */
const STAGES = [
    { t: "读取教材文件", d: "提取 PDF、EPUB 和 Markdown 中的正文" },
    { t: "整理章节目录", d: "识别章节层级，整理对应正文" },
    { t: "生成章节摘要", d: "汇总各章内容，标注主要概念" },
    { t: "生成批注与测验", d: "标注定理和易错点，生成随堂测验" },
    { t: "保存学习内容", d: "保存摘要、思维导图与题目" },
];
const PIPE_STEPS = [1100, 1100, 1100, 1100, 2200];

export function PipelineMock() {
    const [ref, inView] = useInView<HTMLDivElement>(0.3);
    const step = useStepper(PIPE_STEPS, inView);
    return (
        <div ref={ref} className="learning-pipeline border border-white/10 bg-[#0d0d0d] p-6">
            <div className="space-y-4">
                {STAGES.map((s, i) => {
                    const state = i < step ? "done" : i === step ? "run" : "todo";
                    return (
                        <div key={s.t} className="flex items-start gap-3.5 border-b border-white/[0.05] pb-3 last:border-0 last:pb-0">
                            <span
                                className={cn(
                                    "grid h-6 w-6 shrink-0 place-items-center font-mono text-[11px]",
                                    state === "done" && "bg-white text-black font-bold",
                                    state === "run" && "border border-white text-white",
                                    state === "todo" && "border border-white/20 text-white/30"
                                )}
                            >
                                {state === "done" ? <CheckIcon className="h-3.5 w-3.5 text-black" /> : i + 1}
                            </span>
                            <div className="min-w-0 flex-1">
                                <div className={cn("text-[14px] font-semibold", state === "todo" ? "text-white/40" : "text-white")}>
                                    {s.t}
                                </div>
                                <div className="text-[12px] text-[#9e9e98]">{s.d}</div>
                            </div>
                            {state === "run" && <span className="pulse-dot font-mono text-[11px] text-white">RUNNING</span>}
                        </div>
                    );
                })}
            </div>
            <div className="mt-5 border-t border-white/[0.08] pt-3 font-mono text-[11px] text-white/40">
                处理进度会保存，中断后可以继续。
            </div>
        </div>
    );
}

/* ---------- 学习看板（frontend/index.html workbench-grid） ---------- */
const KICKERS = ["课程进度", "学习资源", "模拟练习", "动态中心"];

const COURSES = [
    { title: "数据结构与算法", teacher: "张老师", books: 3, hours: 12.9, pct: 64 },
    { title: "线性代数", teacher: "李老师", books: 1, hours: 6.2, pct: 38 },
    { title: "计算机网络", teacher: "王老师", books: 2, hours: 1.8, pct: 12 },
    { title: "机器学习基础", teacher: "陈老师", books: 2, hours: 8.4, pct: 51 },
];

export function DashboardMock() {
    const [ref, inView] = useInView<HTMLDivElement>(0.15);
    const [tab, setTab] = useState(0);

    return (
        <div
            ref={ref}
            className="learning-dashboard product-window overflow-hidden rounded-lg border border-[#d8dade] bg-white text-[#111] shadow-[0_8px_18px_rgba(17,17,17,0.04)]"
        >
            <div className="grid mock-dashboard-grid">
                {/* 左：progress-panel */}
                <section className="min-w-0 border-r border-[#e7e7e7]">
                    <header className="flex items-center gap-3 border-b border-[#e7e7e7] px-4 py-3.5">
                        <div className="flex min-w-0 flex-1 gap-6 overflow-hidden">
                            {KICKERS.map((k, i) => (
                                <button
                                    key={k}
                                    onClick={() => setTab(i)}
                                    className={cn(
                                        "shrink-0 border-b-4 pb-2.5 text-[16px] font-bold leading-[1.2] tracking-[0.02em] transition-colors",
                                        tab === i ? "border-[#111] text-[#111]" : "border-transparent text-[#667085]"
                                    )}
                                >
                                    {k}
                                </button>
                            ))}
                        </div>
                        <span className="shrink-0 text-[15px] text-[#667085]">☰</span>
                    </header>

                    <div className="learning-course-grid grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-0 p-3">
                        {COURSES.map((c, i) => (
                            <div
                                key={c.title}
                                className={cn(
                                    "learning-course-card m-1 min-h-[82px] rounded-[14px] border border-[#e7e7e7] bg-white p-2.5 transition-all duration-500",
                                    inView ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"
                                )}
                                style={{ transitionDelay: `${120 + i * 90}ms` }}
                            >
                                <div className="flex gap-2.5">
                                    <span className="grid h-[58px] w-[41px] shrink-0 place-items-center bg-[#eef1f4] text-[18px] text-[#6b7280]">
                                        ▤
                                    </span>
                                    <div className="min-w-0 flex-1">
                                        <div className="truncate text-[12px] font-bold leading-[1.2] text-[#111]">{c.title}</div>
                                        <div className="mt-1 truncate text-[11px] text-[#667085]">{c.teacher} · {c.books} 本教材</div>
                                    </div>
                                </div>
                                <p className="learning-course-hours text-[12px] text-[#667085]">已学习 {c.hours} 小时</p>
                                <div className="learning-course-progress mt-2 flex items-center gap-2">
                                    <div className="h-[5px] min-w-0 flex-1 overflow-hidden rounded-full bg-[#e4e4e4]">
                                        <div
                                            className="h-full rounded-full bg-[#111] transition-[width] duration-[900ms] ease-out"
                                            style={{ width: inView ? `${c.pct}%` : "0%", transitionDelay: `${400 + i * 90}ms` }}
                                        />
                                    </div>
                                    <span className="shrink-0 font-mono text-[11px] text-[#667085]">{c.pct}%</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </section>

                {/* 右：dashboard-focus-card */}
                <aside className="min-w-0 bg-white">
                    <div className="border-b border-[#e7e7e7] px-4 py-3.5 text-[16px] font-bold text-[#111]">当前进度</div>
                    <div className="cursor-pointer px-4 py-4 transition-colors hover:bg-[#f4f5f7]">
                        <div className="text-[11px] text-[#667085]">正在读</div>
                        <div className="mt-1 text-[17px] font-bold leading-tight text-[#111]">数据结构与算法</div>
                        <div className="mt-0.5 text-[12.5px] text-[#667085]">4.3 二叉搜索树</div>

                        <div className="mt-4 flex items-end justify-between gap-3">
                            <div className="grid gap-[3px]">
                                <strong className="text-[18px] leading-none text-[#111]">12.9</strong>
                                <span className="text-[11px] text-[#667085]">本周小时</span>
                            </div>
                            <div className="grid gap-[3px]">
                                <strong className="text-[18px] leading-none text-[#111]">4</strong>
                                <span className="text-[11px] text-[#667085]">在学课程</span>
                            </div>
                            <div className="grid gap-[3px]">
                                <strong className="text-[18px] leading-none text-[#111]">86</strong>
                                <span className="text-[11px] text-[#667085]">已完成题</span>
                            </div>
                        </div>

                        <div className="mt-5 inline-flex min-h-[34px] items-center px-[13px] text-[13px] font-semibold text-[#111] ring-1 ring-[#d5d5d5]">
                            继续阅读
                        </div>
                    </div>
                </aside>
            </div>
        </div>
    );
}
