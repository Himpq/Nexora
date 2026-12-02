import { useState } from "react";
import { cn } from "../../utils/cn";

/**
  * 对话里的地图卡片（NexoraWeb nexora-map-card + callouts/clusters）
  * 放大：左右侧栏贴边标签 + 折线连到红色坐标点
  * 缩小：近距离的点合并成红色聚合圆圈
  */

type Poi = { id: string; name: string; x: number; y: number; side: "left" | "right"; row: number };

const POIS: Poi[] = [
    { id: "p1", name: "中关村地铁站", x: 196, y: 196, side: "left", row: 0 },
    { id: "p2", name: "海淀图书城", x: 243, y: 124, side: "left", row: 1 },
    { id: "p3", name: "创业大街", x: 286, y: 150, side: "left", row: 2 },
    { id: "p4", name: "北大东南门", x: 352, y: 92, side: "right", row: 0 },
    { id: "p5", name: "中关村壹号", x: 398, y: 182, side: "right", row: 1 },
    { id: "p6", name: "苏州街", x: 424, y: 238, side: "right", row: 2 },
];

/* 缩小后按距离合并的聚合圈 */
const CLUSTERS = [
    { id: "c1", x: 242, y: 157, r: 46, items: ["中关村地铁站", "海淀图书城", "创业大街"] },
    { id: "c2", x: 392, y: 170, r: 52, items: ["北大东南门", "中关村壹号", "苏州街"] },
];

const W = 620;
const H = 330;
const TAG_WIDTH = 112;
const TAG_INSET = 12;
const TAG_H = 30;
const TAG_TOP = 26;
const TAG_GAP = 8;

/** 标签矩形和折线端点共用 SVG 坐标，整张示例缩放时保持精确连接。 */
function tagBounds(p: Poi) {
    return {
        x: p.side === "left" ? TAG_INSET : W - TAG_INSET - TAG_WIDTH,
        y: TAG_TOP + p.row * (TAG_H + TAG_GAP),
    };
}

function tagAnchor(p: Poi) {
    const bounds = tagBounds(p);

    return {
        x: bounds.x + (p.side === "left" ? TAG_WIDTH : 0),
        y: bounds.y + TAG_H / 2,
    };
}

function BaseMap() {
    return (
        <>
            <rect width={W} height={H} fill="#f2f0ea" />
            <path d="M-10 268 C110 252 190 286 310 272 C430 258 520 288 630 268 V340 H-10 Z" fill="#aad3df" />
            <rect x="54" y="38" width="118" height="74" rx="5" fill="#d6e8c8" />
            <rect x="470" y="40" width="120" height="66" rx="5" fill="#d6e8c8" />
            <rect x="92" y="200" width="78" height="52" rx="5" fill="#e8e4da" />
            <g stroke="#e3ddd0" strokeWidth="11" fill="none">
                <path d="M0 160 H620" />
                <path d="M320 -10 V340" />
                <path d="M0 76 H620" />
                <path d="M150 -10 V340" />
            </g>
            <g stroke="#ffffff" strokeWidth="8" fill="none">
                <path d="M0 160 H620" />
                <path d="M320 -10 V340" />
                <path d="M0 76 H620" />
                <path d="M150 -10 V340" />
            </g>
            <path d="M-10 160 H630" stroke="#f7c948" strokeWidth="5.5" fill="none" />
            <path d="M320 -10 V340" stroke="#f7c948" strokeWidth="5.5" fill="none" />
            <g stroke="#ffffff" strokeWidth="3.5" fill="none">
                <path d="M0 118 H620 M0 212 H620 M60 -10 V340 M230 -10 V340 M400 -10 V340 M500 -10 V340" />
            </g>
            <g fill="#9aa0a8" fontSize="10.5">
                <text x="16" y="154">中关村大街</text>
                <text x="330" y="70">海淀大街</text>
                <text x="158" y="112">丹棱街</text>
                <text x="408" y="206">苏州街</text>
            </g>
        </>
    );
}

export function MapCardMock({ zoomed: initial = true }: { zoomed?: boolean }) {
    const [zoomed, setZoomed] = useState(initial);
    const [active, setActive] = useState<string | null>(null);

    return (
        <div className="nexora-map-card overflow-hidden rounded-lg border border-[#eaeaea] bg-white">
            <div className="flex items-center justify-between gap-3 border-b border-[#eaeaea] bg-[#f4f4f4] px-3 py-2.5">
                <div className="truncate text-[14px] font-bold leading-[1.35] text-[#111]">中关村 · 6 个地点</div>
            </div>

            <div className="relative bg-[#f4f4f4]">
                <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block h-auto w-full" aria-label="中关村周边地点地图">
                    <g
                        style={{
                            transform: zoomed ? "none" : "scale(0.72)",
                            transformOrigin: `${W / 2}px ${H / 2}px`,
                            transition: "transform 450ms cubic-bezier(.16,1,.3,1)",
                        }}
                    >
                        <BaseMap />
                    </g>

                    {/* 缩小：聚合红圈 */}
                    <g style={{ opacity: zoomed ? 0 : 1, transition: "opacity 300ms ease" }} pointerEvents={zoomed ? "none" : "auto"}>
                        {CLUSTERS.map((c) => {
                            const cx = (c.x - W / 2) * 0.72 + W / 2;
                            const cy = (c.y - H / 2) * 0.72 + H / 2;
                            return (
                                <g key={c.id}>
                                    <circle cx={cx} cy={cy} r={c.r * 0.72} fill="none" stroke="rgba(255,255,255,0.86)" strokeWidth="5" />
                                    <circle cx={cx} cy={cy} r={c.r * 0.72} fill="none" stroke="#d52239" strokeWidth="2" />
                                    <circle cx={cx} cy={cy} r="12" fill="#fff" stroke="#d52239" strokeWidth="1.5" />
                                    <text x={cx} y={cy + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="#d52239">
                                        {c.items.length}
                                    </text>
                                </g>
                            );
                        })}
                    </g>

                    {/* 放大：折线 + 坐标点 */}
                    <g
                        className={active ? "has-active" : undefined}
                        style={{ opacity: zoomed ? 1 : 0, transition: "opacity 300ms ease" }}
                        pointerEvents={zoomed ? "auto" : "none"}
                    >
                        {POIS.map((p) => {
                            const a = tagAnchor(p);
                            const elbowX = p.side === "left" ? a.x + 26 : a.x - 26;
                            const d = `M${a.x} ${a.y} H${elbowX} L${p.x} ${p.y}`;
                            const dim = active !== null && active !== p.id;
                            return (
                                <g key={p.id} style={{ opacity: dim ? 0.35 : 1, transition: "opacity 150ms ease" }}>
                                    <path d={d} fill="none" stroke="rgba(255,255,255,0.86)" strokeWidth="5" strokeLinecap="square" />
                                    <path data-poi-line={p.id} data-tag-anchor-x={a.x} data-tag-anchor-y={a.y} d={d} fill="none" stroke="#d52239" strokeWidth={active === p.id ? 2.5 : 2} strokeLinecap="square" />
                                    <circle cx={p.x} cy={p.y} r="4.5" fill="#ed1735" stroke="#b61529" strokeWidth="1" />
                                </g>
                            );
                        })}
                    </g>
                    {/* 标签与连接线位于同一个 viewBox，不再叠加独立 HTML 标签栏。 */}
                    <g
                        style={{ opacity: zoomed ? 1 : 0, transition: "opacity 300ms ease" }}
                        pointerEvents={zoomed ? "auto" : "none"}
                    >
                        {POIS.map((p) => {
                            const bounds = tagBounds(p);

                            return (
                                <foreignObject key={p.id} x={bounds.x} y={bounds.y} width={TAG_WIDTH} height={TAG_H} data-poi-tag={p.id} data-poi-side={p.side}>
                                    <button
                                        type="button"
                                        disabled={!zoomed}
                                        onMouseEnter={() => setActive(p.id)}
                                        onMouseLeave={() => setActive(null)}
                                        onFocus={() => setActive(p.id)}
                                        onBlur={() => setActive(null)}
                                        aria-label={`高亮地点：${p.name}`}
                                        className={cn(
                                            "flex h-full w-full items-center rounded border bg-white px-2 text-left text-[12px] font-semibold leading-[18px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#d52239]",
                                            active === p.id ? "border-[#d52239] text-[#d52239]" : "border-[#cfd3d9] text-[#172338]"
                                        )}
                                    >
                                        <span className="truncate">{p.name}</span>
                                    </button>
                                </foreignObject>
                            );
                        })}
                    </g>
                </svg>

                {/* 缩放控件 */}
                <div className="absolute bottom-3 right-3 flex flex-col overflow-hidden rounded-md border border-[#d8dade] bg-white shadow-sm">
                    <button
                        type="button"
                        onClick={() => setZoomed(true)}
                        aria-label="放大地图"
                        className={cn("grid h-8 w-8 place-items-center", zoomed ? "text-[#ccc]" : "text-[#444] hover:bg-[#f4f4f4]")}
                        disabled={zoomed}
                    >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
                    </button>
                    <span className="h-px bg-[#e6e8ea]" />
                    <button
                        type="button"
                        onClick={() => setZoomed(false)}
                        aria-label="缩小地图"
                        className={cn("grid h-8 w-8 place-items-center", zoomed ? "text-[#444] hover:bg-[#f4f4f4]" : "text-[#ccc]")}
                        disabled={!zoomed}
                    >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M5 12h14" /></svg>
                    </button>
                </div>
            </div>

        </div>
    );
}

/* ============ 嵌入 NexoraWeb 对话界面 ============ */
export function MapInChatMock() {
    return (
        <div className="overflow-hidden rounded-lg border border-[#d8dade] bg-white shadow-[0_24px_80px_-32px_rgba(0,0,0,0.45)]">
            <div className="flex text-[13px]">
                <aside className="flex w-[180px] shrink-0 flex-col bg-[#050505] text-[#a0a0a0]">
                    <div className="px-5 py-5 text-[17px] font-semibold tracking-[-0.5px] text-white">
                        Nexora<span className="text-[#555]">.</span>
                    </div>
                    <div className="px-2.5 pb-3">
                        <div className="flex min-h-9 items-center gap-2.5 rounded-md px-3 py-2 text-[13px] font-medium text-white">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg> New Chat
                        </div>
                    </div>
                    <div className="flex-1 px-2.5">
                        {["中关村周边地点", "周报整理", "限流策略"].map((t, i) => (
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
                    <div className="flex items-center gap-2.5 border-t border-[#1a1a1a] px-4 py-3.5">
                        <span className="grid h-7 w-7 place-items-center rounded-full bg-[#333] text-[11px] font-semibold text-white">H</span>
                        <span className="text-[13px] font-medium text-white">himpq</span>
                    </div>
                </aside>

                <div className="flex min-w-0 flex-1 flex-col bg-white">
                    <header className="flex h-[48px] shrink-0 items-center border-b border-[#eaeaea] px-5">
                        <span className="flex items-center gap-1.5 text-[14px] font-semibold text-[#111]">
                            qwen-plus
                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#8a8a8a" strokeWidth="2"><path d="M6 9l6 6 6-6" /></svg>
                        </span>
                        <span className="flex-1 truncate px-4 text-center text-[14px] font-medium text-black">中关村周边地点</span>
                        <span className="w-10" />
                    </header>

                    <div className="space-y-2.5 px-6 py-3">
                        <div className="flex justify-end">
                            <div className="max-w-[80%] rounded-[20px_20px_4px_20px] bg-[#f4f4f4] px-4 py-2 text-[14.5px] leading-relaxed text-black">
                                帮我看看中关村附近有哪些地点
                            </div>
                        </div>

                        <div className="flex gap-2.5">
                            <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-black text-[12px] font-semibold text-white">N</span>
                            <div className="min-w-0 flex-1 space-y-2.5">
                                <p className="text-[14.5px] leading-relaxed text-[#111]">
                                    找到 6 个地点，已标在地图上：
                                </p>
                                <MapCardMock />
                            </div>
                        </div>
                    </div>

                    <div className="px-6 pb-3">
                        <div className="rounded-xl border border-[#e0e0e0] bg-white px-4 py-2 shadow-[0_5px_20px_rgba(0,0,0,0.03)]">
                            <div className="flex items-end gap-3">
                                <span className="flex-1 py-1 text-[14.5px] text-[#999]">给 Nexora 发送消息</span>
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
