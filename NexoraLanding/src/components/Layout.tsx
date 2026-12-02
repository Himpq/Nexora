import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { GithubIcon } from "./ui";
import { cn } from "../utils/cn";

export type Route = "nexora" | "code" | "learning";

export const ROUTES: { id: Route; label: string }[] = [
    { id: "nexora", label: "Nexora" },
    { id: "code", label: "NexoraCode" },
    { id: "learning", label: "NexoraLearning" },
];

export const REPO = "https://github.com/Himpq/Nexora";

/** 顶部导航：白色毛玻璃，当前页面用滑动胶囊高亮。 */
export function Header({ route, onNavigate }: { route: Route; onNavigate: (r: Route) => void }) {
    const navRef = useRef<HTMLDivElement>(null);
    const [pill, setPill] = useState({ left: 0, width: 0 });
    const [scrolled, setScrolled] = useState(false);

    /* 胶囊位置跟随当前路由按钮，窗口缩放时重新测量 */
    useLayoutEffect(() => {
        const update = () => {
            const el = navRef.current?.querySelector<HTMLButtonElement>(`[data-route="${route}"]`);
            if (el) setPill({ left: el.offsetLeft, width: el.offsetWidth });
        };
        update();
        window.addEventListener("resize", update);
        return () => window.removeEventListener("resize", update);
    }, [route]);

    useEffect(() => {
        const onScroll = () => setScrolled(window.scrollY > 8);
        onScroll();
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => window.removeEventListener("scroll", onScroll);
    }, []);

    return (
        <header
            className={cn(
                "sticky top-0 z-40 border-b backdrop-blur-[18px] transition-colors duration-200",
                scrolled ? "border-[#eceef1] bg-white/[0.86]" : "border-transparent bg-white/60"
            )}
        >
            <div className="mx-auto flex h-[68px] max-w-[1280px] items-center gap-8 px-5 md:px-10">
                <button onClick={() => onNavigate("nexora")} className="flex shrink-0 items-baseline text-[22px] font-semibold leading-none tracking-[-0.03em] text-ink">
                    Nexora
                    <span className="brand-mark inline-block w-[36px] overflow-hidden text-left text-[#9aa0a6]" />
                </button>

                <nav ref={navRef} className="relative hidden items-center md:flex">
                    <span
                        className="absolute top-0 h-full rounded-full border border-slate-200/80 bg-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] transition-all duration-300 ease-out"
                        style={{ left: pill.left, width: pill.width }}
                    />

                    {ROUTES.map((r) => (
                        <button
                            key={r.id}
                            data-route={r.id}
                            onClick={() => onNavigate(r.id)}
                            className={cn(
                                "relative rounded-full px-4 py-2 text-[14px] font-medium transition-colors duration-150",
                                route === r.id ? "text-slate-900" : "text-slate-500 hover:text-slate-900"
                            )}
                        >
                            {r.label}
                        </button>
                    ))}
                </nav>

                <div className="ml-auto flex items-center gap-2.5">
                    <a
                        href={REPO}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="GitHub Repository"
                        className="grid h-10 w-10 place-items-center rounded-full text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                    >
                        <GithubIcon className="h-[18px] w-[18px]" />
                    </a>
                    <a
                        href="/login"
                        className="hidden h-10 items-center rounded-full bg-[#0f172a] px-5 text-[14px] font-medium text-white shadow-sm transition-all hover:bg-[#1e293b] hover:shadow hover:-translate-y-0.5 active:translate-y-0 sm:inline-flex"
                    >
                        进入 Nexora
                    </a>
                </div>
            </div>

            {/* mobile nav */}
            <div className="flex gap-1.5 border-t border-[#eceef1] px-4 py-2 md:hidden">
                {ROUTES.map((r) => (
                    <button
                        key={r.id}
                        onClick={() => onNavigate(r.id)}
                        className={cn(
                            "rounded-full px-3 py-1 text-[12.5px] font-medium transition-colors",
                            route === r.id ? "bg-[#121317] text-white" : "text-[#5f6368]"
                        )}
                    >
                        {r.label}
                    </button>
                ))}
            </div>
        </header>
    );
}

export function Footer({ onNavigate }: { onNavigate: (r: Route) => void }) {
    return (
        <footer className="border-t border-[#eceef1] bg-[#f8f9fa]">
            <div className="mx-auto grid max-w-[1280px] gap-10 px-5 py-16 md:grid-cols-[1.5fr_1fr_1fr_1fr] md:px-10">
                <div>
                    <div className="text-[22px] font-semibold tracking-[-0.03em] text-ink">
                        Nexora<span className="text-[#9aa0a6]">.</span>
                    </div>
                    <p className="mt-3 max-w-xs text-[14px] leading-relaxed text-muted">
                        管理对话、知识库和常用工具，可连接在电脑上运行的 NexoraCode。
                    </p>
                </div>
                <FooterCol title="服务模块">
                    {ROUTES.map((r) => (
                        <button key={r.id} onClick={() => onNavigate(r.id)} className="text-left hover:text-ink">
                            {r.label}
                        </button>
                    ))}
                </FooterCol>
                <FooterCol title="子服务">
                    <span>Nexora</span>
                    <span>NexoraDB (ChromaDB)</span>
                    <span>NexoraMail (SMTP/IMAP)</span>
                    <span>NexoraSearch (Playwright)</span>
                </FooterCol>
                <FooterCol title="文档与资源">
                    <a href={REPO} target="_blank" rel="noreferrer" className="hover:text-ink">GitHub 仓库</a>
                    <a href={`${REPO}/blob/main/CONFIG.md`} target="_blank" rel="noreferrer" className="hover:text-ink">运行时配置说明</a>
                    <a href={`${REPO}/blob/main/NEXORALEARNING_API.md`} target="_blank" rel="noreferrer" className="hover:text-ink">Learning API 规范</a>
                    <a href="/login" target="_blank" rel="noreferrer" className="hover:text-ink">进入 Nexora</a>
                </FooterCol>
            </div>
            <div className="mx-auto flex max-w-[1280px] flex-col gap-2 border-t border-[#e3e5e8] px-5 py-5 font-mono text-[12px] text-[#80868b] md:flex-row md:justify-between md:px-10">
                <span>Himpq / Nexora Open Source Project</span>
                <span>MIT License · 自托管环境请妥善管理数据与备份</span>
            </div>
        </footer>
    );
}

function FooterCol({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <div>
            <div className="mb-4 text-[13px] font-medium text-ink">{title}</div>
            <div className="flex flex-col gap-2.5 text-[14px] text-muted">{children}</div>
        </div>
    );
}
