import "./learning-showcase.css";
import "./learning-page.css";
import type { Route } from "../components/Layout";
import { REPO } from "../components/Layout";
import { MoreProducts } from "../components/MoreProducts";
import { KnowledgeGraphMock } from "../components/mocks/kg";
import { DashboardMock, PipelineMock, ReaderMock } from "../components/mocks/learning";
import { ProductHero } from "../components/sections/ProductHero";
import { FeatureList, FeatureRow } from "../components/sections/FeatureRow";
import { ShowcaseStage } from "../components/showcase/ShowcaseStage";
import { GithubIcon, PrimaryButton, Reveal, SecondaryButton, SectionHeader } from "../components/ui";

const MODES = [
    ["粗读", "识别教材结构，整理各章内容与摘要。"],
    ["精读", "按小节标注定义、定理和易错点，生成批注与测验。"],
    ["个性化", "根据阅读进度与答题情况，调整后续章节和练习。"],
];

export default function LearningPage({ onNavigate }: { onNavigate: (r: Route) => void }) {
    return (
        <main className="page-in">
            <ProductHero
                title={
                    <>
                        教材阅读
                        <br />
                        <span className="bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-700 bg-clip-text text-transparent">
                            与课程学习
                        </span>
                    </>
                }
                desc="按章节阅读教材、查看批注和完成测验。遇到问题可在原文旁提问，下次继续上次的阅读进度。"
                actions={
                    <>
                        <PrimaryButton href="/login">在线体验</PrimaryButton>
                        <SecondaryButton href={`${REPO}/blob/main/NEXORALEARNING_API.md`}>
                            <GithubIcon className="h-4 w-4" /> API 文档
                        </SecondaryButton>
                    </>
                }
                visual={<ShowcaseStage tilt tone="mint" width={1040}><ReaderMock /></ShowcaseStage>}
            />

            {/* 教材处理的三个阶段卡片 */}
            <section className="learning-modes">
                <SectionHeader
                    center
                    title="教材处理流程"
                    desc="上传教材后，依次整理章节、生成摘要，再展开批注与测验。"
                />

                <ol className="learning-modes__list">
                    {MODES.map(([name, desc], i) => (
                        <Reveal key={name} delay={i * 80} as="li" className="learning-modes__card">
                            <span className="learning-modes__name">{name}</span>
                            <span className="learning-modes__desc">{desc}</span>
                        </Reveal>
                    ))}
                </ol>
            </section>

            <FeatureList>
                <FeatureRow
                    title="学习看板"
                    desc="查看课程进度和每周学习时长，点击继续阅读，回到上次读到的小节。"
                    visual={<ShowcaseStage tone="sky"><DashboardMock /></ShowcaseStage>}
                />
                <FeatureRow
                    reverse
                    title="教材处理"
                    desc="查看教材解析的当前步骤与处理状态，中断后可以继续。"
                    visual={<ShowcaseStage tone="ink"><PipelineMock /></ShowcaseStage>}
                />
                <FeatureRow
                    title="知识图谱"
                    desc="查看章节与概念之间的关系，悬停节点可查看内容和难度。"
                    visual={<ShowcaseStage tone="violet"><KnowledgeGraphMock /></ShowcaseStage>}
                />
            </FeatureList>

            <section className="learning-entry">
                <SectionHeader
                    center
                    title="在 Nexora 中使用"
                    desc="从 Nexora 中打开学习页面，使用同一账号阅读教材和提问。"
                />
            </section>

            <MoreProducts current="learning" onNavigate={onNavigate} />
        </main>
    );
}
