import { ModelEntryMock } from "../components/mocks/ModelEntryMock";
import { ComponentOrbit } from "../components/ComponentOrbit";
import { KnowledgeEditorMock } from "../components/mocks/KnowledgeEditorMock";
import type { Route } from "../components/Layout";
import { REPO } from "../components/Layout";
import { MoreProducts } from "../components/MoreProducts";
import { ChatMock } from "../components/mocks/nexora";
import { MailCenterMock, ScheduledMock } from "../components/mocks/views";
import { MapInChatMock } from "../components/mocks/map";
import { ProductHero } from "../components/sections/ProductHero";
import { FeatureList, FeatureRow } from "../components/sections/FeatureRow";
import { DeploySection } from "../components/sections/DeploySection";
import { ShowcaseStage } from "../components/showcase/ShowcaseStage";
import { GithubIcon, PrimaryButton, SecondaryButton, SectionHeader } from "../components/ui";

const PROVIDERS = ["Volcengine", "DashScope", "OpenAI", "Ollama", "OpenAI 兼容接口", "ChromaDB", "Playwright"];

export default function NexoraPage({ onNavigate }: { onNavigate: (r: Route) => void }) {
    return (
        <main className="page-in">
            <ProductHero
                title={
                    <>
                        自己部署的
                        <br />
                        <span className="bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-700 bg-clip-text text-transparent">
                            AI 服务平台
                        </span>
                    </>
                }
                desc="在同一界面使用模型、管理对话和知识库。邮件与搜索可单独部署，模型支持火山引擎、百炼、OpenAI 和 Ollama。"
                actions={
                    <>
                        <PrimaryButton href="/login">在线演示</PrimaryButton>
                        <SecondaryButton href={REPO}>
                            <GithubIcon className="h-4 w-4" /> GitHub
                        </SecondaryButton>
                    </>
                }
                visual={<ShowcaseStage tilt tone="sky"><ChatMock /></ShowcaseStage>}
            />

            {/* 模型与依赖跑马灯 */}
            <section className="border-y border-slate-200/70 bg-slate-50/50 py-5">
                <div className="relative overflow-hidden [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]">
                    <div className="marquee flex w-max gap-14 whitespace-nowrap text-[14.5px] font-medium text-slate-500">
                        {[...PROVIDERS, ...PROVIDERS].map((p, i) => (
                            <span key={i} className="flex items-center gap-14">
                                {p}
                                <span className="h-1 w-1 rounded-full bg-slate-300" />
                            </span>
                        ))}
                    </div>
                </div>
            </section>

            <section className="mx-auto max-w-[1280px] px-5 pb-16 pt-28 md:px-10">
                <SectionHeader
                    center
                    title="一个核心，按需组合"
                    desc="Nexora 主服务负责对话与账号，其余组件独立部署、随时接入。"
                />
                <ComponentOrbit />
            </section>

            <FeatureList>
                <FeatureRow
                    title="模型入口"
                    desc="管理 Provider 和模型配置，查看上下文长度、额度与超额处理策略。"
                    visual={<ShowcaseStage tone="violet"><ModelEntryMock /></ShowcaseStage>}
                />
                <FeatureRow
                    reverse
                    title="知识库"
                    desc="用 Markdown 编辑和整理文档，支持预览、分屏与协作编辑。保存的资料可以在对话中检索。"
                    visual={<ShowcaseStage tone="mint"><KnowledgeEditorMock /></ShowcaseStage>}
                />
                <FeatureRow
                    title="邮件中心"
                    desc="在邮件中心查看和回复邮件，也可以在对话中查信、发信。邮件服务单独部署，需要域名和 25 端口。"
                    visual={
                        <ShowcaseStage tone="sand" width={760}>
                            <div className="rounded-lg border border-[#eaeaea] bg-white"><MailCenterMock /></div>
                        </ShowcaseStage>
                    }
                />
                <FeatureRow
                    reverse
                    title="定时任务"
                    desc="设置执行时间和任务内容，定期整理资料或生成摘要。结果保存在对话中，方便继续查看和提问。"
                    visual={<ShowcaseStage tone="sky"><ScheduledMock /></ShowcaseStage>}
                />
                <FeatureRow
                    title="地图"
                    desc="搜索到的地点显示在聊天记录中。放大查看具体位置，缩小后合并相邻地点。"
                    visual={<ShowcaseStage tone="mint"><MapInChatMock /></ShowcaseStage>}
                />
            </FeatureList>

            <DeploySection
                title="三行命令，启动 Nexora"
                desc="安装依赖并启动主服务，其余组件按需配置。"
                terminalTitle="~/Nexora"
                lines={[
                    "git clone https://github.com/Himpq/Nexora.git",
                    "cd Nexora && pip install -r requirements.txt",
                    "cd ChatDBServer && python server.py",
                ]}
            />

            <MoreProducts current="nexora" onNavigate={onNavigate} />
        </main>
    );
}
