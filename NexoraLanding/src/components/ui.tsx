import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "../utils/cn";

export function useInView<T extends Element>(threshold = 0.15) {
    const ref = useRef<T | null>(null);
    const [inView, setInView] = useState(false);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const io = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    setInView(true);
                    io.disconnect();
                }
            },
            { threshold }
        );
        io.observe(el);
        return () => io.disconnect();
    }, [threshold]);
    return [ref, inView] as const;
}

export function Reveal({
    children,
    delay = 0,
    className,
    as: Tag = "div",
}: {
    children: ReactNode;
    delay?: number;
    className?: string;
    as?: "div" | "section" | "li" | "article";
}) {
    const [ref, inView] = useInView<HTMLDivElement>(0.12);
    return (
        <Tag
            ref={ref as never}
            className={cn("reveal", inView && "is-in", className)}
            style={{ "--delay": `${delay}ms` } as CSSProperties}
        >
            {children}
        </Tag>
    );
}

/* Nexora 按钮：曜石质感高对比主按钮与微磨砂白底次按钮 */
export function PrimaryButton({ children, href, onClick }: { children: ReactNode; href?: string; onClick?: () => void }) {
    const cls =
        "group relative inline-flex h-12 items-center gap-2.5 rounded-full bg-[#0f172a] px-6 text-[15px] font-medium text-white shadow-[0_4px_18px_-4px_rgba(15,23,42,0.35)] transition-all duration-200 hover:bg-[#1e293b] hover:shadow-[0_8px_24px_-4px_rgba(15,23,42,0.45)] hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.98]";
    const inner = (
        <>
            {children}
            <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
        </>
    );

    return href ? (
        <a href={href} className={cls} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
            {inner}
        </a>
    ) : (
        <button onClick={onClick} className={cls}>
            {inner}
        </button>
    );
}

export function SecondaryButton({ children, href }: { children: ReactNode; href: string }) {
    return (
        <a
            href={href}
            target={href.startsWith("http") ? "_blank" : undefined}
            rel="noreferrer"
            className="inline-flex h-12 items-center gap-2 rounded-full border border-slate-200 bg-white/90 px-6 text-[15px] font-medium text-slate-900 shadow-[0_2px_8px_rgba(15,23,42,0.04)] backdrop-blur transition-all duration-200 hover:border-slate-300 hover:bg-white hover:-translate-y-0.5 active:translate-y-0"
        >
            {children}
        </a>
    );
}

export function SectionHeader({
    title,
    desc,
    center,
    className,
}: {
    title: ReactNode;
    desc?: ReactNode;
    center?: boolean;
    className?: string;
}) {
    return (
        <Reveal className={cn("max-w-3xl", center && "mx-auto text-center", className)}>
            <h2 className="text-[32px] font-bold leading-[1.12] tracking-[-0.035em] text-slate-900 md:text-[46px]">{title}</h2>
            {desc && <p className="mt-4 text-[16px] leading-relaxed text-slate-600 md:text-[17.5px]">{desc}</p>}
        </Reveal>
    );
}

/* ---------- icons (stroke, 1.7) ---------- */
type IconProps = { className?: string };
const base = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    viewBox: "0 0 24 24",
};

export const ArrowRight = ({ className }: IconProps) => (
    <svg {...base} className={className}><path d="M5 12h14M13 6l6 6-6 6" /></svg>
);
export const GithubIcon = ({ className }: IconProps) => (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
        <path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
);
export const ChatIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><path d="M4 5h16v11H8l-4 4V5Z" /><path d="M8 10h8M8 13h5" /></svg>
);
export const DbIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><ellipse cx="12" cy="5.5" rx="7" ry="2.5" /><path d="M5 5.5v13c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-13M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5" /></svg>
);
export const MailIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3.5 6.5 8.5 6 8.5-6" /></svg>
);
export const CloudIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 9.1 4.5 4.5 0 0 0 7 18Z" /></svg>
);
export const SearchIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></svg>
);
export const TerminalIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m7 9 3 3-3 3M12.5 15H17" /></svg>
);
export const UsersIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><circle cx="9" cy="8" r="3.2" /><path d="M3 20c.6-3.4 3-5.2 6-5.2s5.4 1.8 6 5.2M16 4.9a3.2 3.2 0 0 1 0 6.2M18 14.9c1.6.6 2.7 2.3 3 5.1" /></svg>
);
export const ToolIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><path d="M14.7 6.3a4 4 0 0 0 5 5L21 13l-8 8-3-3 6.3-6.3M14.7 6.3 13 4.6a4 4 0 0 0-5.6 5.6L3 14.6 5.4 17" /></svg>
);
export const BookIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z" /><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5" /></svg>
);
export const GraphIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><circle cx="6" cy="6" r="2.5" /><circle cx="18" cy="7" r="2.5" /><circle cx="12" cy="18" r="2.5" /><path d="m8.2 7.2 7.4-.2M7.2 8.2l3.7 7.6M16.8 9.2l-3.6 6.6" /></svg>
);
export const ShieldIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><path d="M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6L12 3Z" /><path d="m9 12 2 2 4-4" /></svg>
);
export const PlugIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0V8ZM12 17v4" /></svg>
);
export const PhoneIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><rect x="7" y="2.5" width="10" height="19" rx="2.2" /><path d="M11 18.5h2" /></svg>
);
export const LayersIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 13 9 5 9-5" /></svg>
);
export const CheckIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
);

export const CopyIcon = ({ className }: IconProps) => (
    <svg {...base} className={className}><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></svg>
);
