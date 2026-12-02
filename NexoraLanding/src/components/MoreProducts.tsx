import { ROUTES, type Route } from "./Layout";
import { ArrowRight, Reveal, SectionHeader } from "./ui";

const BLURB: Record<Route, string> = {
    nexora: "对话、知识库、邮件和模型接入",
    code: "在电脑上修改项目文件、运行命令",
    learning: "按章节阅读教材、查看批注和完成测验",
};

/** 页面底部的其他产品入口：圆角卡片，悬停微升并带光泽边框。 */
export function MoreProducts({ current, onNavigate }: { current: Route; onNavigate: (r: Route) => void }) {
    const others = ROUTES.filter((r) => r.id !== current);

    return (
        <section className="mx-auto max-w-[1280px] px-5 pb-32 md:px-10">
            <SectionHeader title="相关模块" />

            <div className="mt-10 grid gap-5 md:grid-cols-2">
                {others.map((r, i) => (
                    <Reveal key={r.id} delay={i * 80}>
                        <button
                            onClick={() => onNavigate(r.id)}
                            className="group flex min-h-[190px] w-full flex-col justify-between rounded-[28px] border border-slate-200/70 bg-gradient-to-b from-slate-50 to-slate-100/80 p-8 text-left shadow-[0_4px_16px_rgba(15,23,42,0.03)] transition-all duration-300 hover:-translate-y-1 hover:border-slate-300 hover:shadow-[0_12px_28px_rgba(15,23,42,0.08)]"
                        >
                            <span className="text-[26px] font-semibold tracking-[-0.03em] text-slate-900">{r.label}</span>

                            <div className="flex items-end justify-between gap-6">
                                <p className="text-[15px] leading-relaxed text-slate-600">{BLURB[r.id]}</p>
                                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-800 shadow-sm transition-colors duration-300 group-hover:border-slate-900 group-hover:bg-slate-900 group-hover:text-white">
                                    <ArrowRight className="h-4 w-4" />
                                </span>
                            </div>
                        </button>
                    </Reveal>
                ))}
            </div>
        </section>
    );
}
