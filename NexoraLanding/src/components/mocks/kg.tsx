import { useState } from "react";
import { useInView } from "../ui";

/**
  * NexoraLearning 知识节点图谱（frontend/assets/knowledge_graph.js 的 sample 样式）
  * center #2f54eb / chapter #1890ff
  * 难度：入门 #52c41a · 进阶 #fa8c16 · 高级 #f5222d
  */
const NODES = [
    { id: "c", label: "数据结构", kind: "center", x: 280, y: 168, r: 38 },
    { id: "ch1", label: "树", kind: "chapter", x: 140, y: 92, r: 24 },
    { id: "ch2", label: "图", kind: "chapter", x: 420, y: 88, r: 24 },
    { id: "ch3", label: "排序", kind: "chapter", x: 430, y: 250, r: 24 },
    { id: "n1", label: "BST", kind: "concept", diff: "中等", x: 70, y: 168, r: 16 },
    { id: "n2", label: "AVL", kind: "concept", diff: "进阶", x: 118, y: 250, r: 16 },
    { id: "n3", label: "遍历", kind: "concept", diff: "基础", x: 210, y: 48, r: 16 },
    { id: "n4", label: "堆", kind: "concept", diff: "中等", x: 250, y: 268, r: 16 },
    { id: "n5", label: "最短路", kind: "concept", diff: "进阶", x: 510, y: 150, r: 16 },
    { id: "n6", label: "快排", kind: "concept", diff: "基础", x: 340, y: 300, r: 16 },
];

const EDGES: [string, string, "h" | "p" | "r"][] = [
    ["c", "ch1", "h"],
    ["c", "ch2", "h"],
    ["c", "ch3", "h"],
    ["ch1", "n1", "h"],
    ["ch1", "n2", "h"],
    ["ch1", "n3", "h"],
    ["ch1", "n4", "r"],
    ["ch2", "n5", "h"],
    ["ch3", "n6", "h"],
    ["n1", "n2", "p"],
    ["n3", "n1", "p"],
];

const KIND_FILL: Record<string, string> = {
    center: "#2f54eb",
    chapter: "#1890ff",
    基础: "#52c41a",
    中等: "#fa8c16",
    进阶: "#f5222d",
};

const EDGE_COLOR = { h: "#c5d0dc", p: "#1971c2", r: "#7048e8" };

function fillOf(n: (typeof NODES)[number]) {
    if (n.kind === "concept") return KIND_FILL[n.diff ?? "基础"];
    return KIND_FILL[n.kind];
}

export function KnowledgeGraphMock() {
    const [ref, inView] = useInView<HTMLDivElement>(0.15);
    const [hover, setHover] = useState<string>("n1");
    const active = NODES.find((n) => n.id === hover) ?? NODES[4];

    return (
        <div ref={ref} className="overflow-hidden rounded-lg border border-[#d8e0ea] bg-white">
            <div className="flex min-h-16 items-center gap-4 border-b border-[#d8e0ea] px-4 py-2.5">
                <div className="min-w-0">
                    <div className="text-[11px] font-extrabold text-[#1971c2]">知识图谱</div>
                    <div className="truncate text-[16px] font-bold text-[#172033]">数据结构与算法</div>
                </div>
                <div className="ml-auto flex h-[34px] max-w-[180px] items-center rounded-md border border-[#dbe3ec] bg-white px-2.5 text-[13px] font-semibold text-[#172033]" aria-label="当前课程">
                    数据结构与算法
                </div>
                <div className="flex h-[34px] w-[180px] items-center rounded-md border border-[#dbe3ec] px-2.5 text-[13px] text-[#667085]">
                    搜索节点…
                </div>
            </div>

            <div className="learning-graph-canvas relative overflow-hidden bg-[#f5f8fc]">
                <div
                    className="absolute inset-0"
                    style={{
                        backgroundImage:
                            "linear-gradient(rgba(148,163,184,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.1) 1px, transparent 1px)",
                        backgroundSize: "28px 28px",
                    }}
                />
                <svg viewBox="0 0 560 340" className="absolute inset-0 h-full w-full">
                    {EDGES.map(([a, b, t], i) => {
                        const A = NODES.find((n) => n.id === a)!;
                        const B = NODES.find((n) => n.id === b)!;
                        return (
                            <line
                                key={i}
                                x1={A.x}
                                y1={A.y}
                                x2={B.x}
                                y2={B.y}
                                stroke={EDGE_COLOR[t]}
                                strokeWidth={t === "h" ? 1.4 : 1.8}
                                strokeDasharray={t === "r" ? "4 4" : undefined}
                                opacity={inView ? 1 : 0}
                                style={{ transition: `opacity 500ms ease ${80 + i * 40}ms` }}
                            />
                        );
                    })}
                    {NODES.map((n, i) => {
                        const fill = fillOf(n);
                        const isCenter = n.kind === "center";
                        const lit = hover === n.id;
                        return (
                            <g
                                key={n.id}
                                onMouseEnter={() => setHover(n.id)}
                                style={{
                                    cursor: "pointer",
                                    opacity: inView ? 1 : 0,
                                    transformOrigin: `${n.x}px ${n.y}px`,
                                    transition: `opacity 400ms ease ${150 + i * 40}ms`,
                                }}
                            >
                                <circle
                                    cx={n.x}
                                    cy={n.y}
                                    r={lit ? n.r + 3 : n.r}
                                    fill={isCenter ? fill : "#fff"}
                                    stroke={fill}
                                    strokeWidth={isCenter ? 0 : 2.4}
                                />
                                <text
                                    x={n.x}
                                    y={n.y + (isCenter ? 5 : 4)}
                                    textAnchor="middle"
                                    fontSize={isCenter ? 13 : n.kind === "chapter" ? 12 : 11}
                                    fontWeight={600}
                                    fill={isCenter ? "#fff" : "#25304a"}
                                >
                                    {n.label}
                                </text>
                            </g>
                        );
                    })}
                </svg>

                <div className="absolute bottom-4 left-4 z-10 flex items-center gap-3.5 rounded-full border border-[#d8e0ea] bg-white/94 px-3.5 py-2 shadow-[0_4px_14px_rgba(15,31,61,0.08)]">
                    {[
                        ["#1890ff", "课程"],
                        ["#52c41a", "入门"],
                        ["#fa8c16", "进阶"],
                        ["#f5222d", "高级"],
                    ].map(([c, l]) => (
                        <span key={l} className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#3c465e]">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />
                            {l}
                        </span>
                    ))}
                </div>

                <aside className="absolute right-4 top-4 z-10 w-[240px] overflow-hidden rounded-[10px] border border-[#d8e0ea] bg-white shadow-[0_10px_30px_rgba(15,31,61,0.14)]">
                    <div className="p-4">
                        <div className="mb-2 flex items-center justify-between">
                            <div className="text-[15px] font-bold text-[#172033]">{active.label}</div>
                            {active.diff && (
                                <span
                                    className="rounded px-1.5 py-0.5 text-[11px] font-bold text-white"
                                    style={{ background: fillOf(active) }}
                                >
                                    {active.diff === "基础" ? "入门" : active.diff === "中等" ? "进阶" : "高级"}
                                </span>
                            )}
                        </div>
                        <p className="text-[12.5px] leading-relaxed text-[#667085]">
                            {active.kind === "center"
                                ? "课程中心节点。粗读完成后由章节和概念展开。"
                                : active.kind === "chapter"
                                    ? "章节节点，挂着本节的概念和下级知识点。"
                                    : "概念节点。颜色表示标注的难度，连线是前置 / 关联关系。"}
                        </p>
                    </div>
                </aside>
            </div>
        </div>
    );
}
