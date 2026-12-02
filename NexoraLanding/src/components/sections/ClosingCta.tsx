import { REPO } from "../Layout";
import { ParticleField } from "../particles/ParticleField";
import { GithubIcon, PrimaryButton, Reveal, SecondaryButton } from "../ui";
import "./hero.css";
import "./closing-cta.css";

/** 页面收尾的行动号召，复用首屏粒子场形成首尾呼应。 */
export function ClosingCta() {
    return (
        <section className="closing-cta">
            <ParticleField />

            <div className="closing-cta__inner">
                <Reveal>
                    <h2 className="closing-cta__title">
                        把 AI 服务
                        <br />
                        <span className="bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-700 bg-clip-text text-transparent">
                            握在自己手里
                        </span>
                    </h2>
                </Reveal>

                <Reveal delay={80}>
                    <p className="closing-cta__desc">开源、自托管、按需组合。几分钟即可在你的服务器上运行 Nexora。</p>
                </Reveal>

                <Reveal delay={140} className="product-hero__actions">
                    <PrimaryButton href="/login">进入 Nexora</PrimaryButton>
                    <SecondaryButton href={REPO}>
                        <GithubIcon className="h-4 w-4" /> Star on GitHub
                    </SecondaryButton>
                </Reveal>
            </div>
        </section>
    );
}
