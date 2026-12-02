import { useState } from "react";
import { CheckIcon, CopyIcon } from "./ui";

/** 深色终端卡片：在浅色页面中作为对比强调，支持一键复制命令。 */
export function Terminal({ title, lines }: { title: string; lines: string[] }) {
    const [copied, setCopied] = useState(false);

    const copy = () => {
        const text = lines.filter((l) => !l.startsWith("#")).join("\n");
        navigator.clipboard?.writeText(text).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
        });
    };

    return (
        <div className="overflow-hidden rounded-[20px] bg-[#121317] shadow-[0_30px_60px_-20px_rgba(18,19,23,0.45)]">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3 font-mono text-[12px]">
                <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                    <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                    <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                    <span className="ml-3 text-white/45">{title}</span>
                </div>

                <button
                    onClick={copy}
                    aria-label="复制命令"
                    className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-white/50 transition-colors hover:bg-white/[0.08] hover:text-white"
                >
                    {copied ? <CheckIcon className="h-3.5 w-3.5" /> : <CopyIcon className="h-3.5 w-3.5" />}
                    {copied ? "已复制" : "复制"}
                </button>
            </div>

            <pre className="overflow-x-auto px-5 py-5 font-mono text-[13px] leading-[1.9]">
                {lines.map((l, i) =>
                    l.startsWith("#") ? (
                        <div key={i} className="text-white/30">{l}</div>
                    ) : (
                        <div key={i}>
                            <span className="select-none text-[#7c9cff]">$ </span>
                            <span className="text-white/90">{l}</span>
                        </div>
                    )
                )}
            </pre>
        </div>
    );
}
