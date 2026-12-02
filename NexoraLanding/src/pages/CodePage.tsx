import "./code-page.css";
import type { Route } from "../components/Layout";
import { REPO } from "../components/Layout";
import { MoreProducts } from "../components/MoreProducts";
import { CodeWindowMock, ToolsMock } from "../components/mocks/code";
import { PairingMock, RemoteSidebarMock } from "../components/mocks/remote";
import { ProductHero } from "../components/sections/ProductHero";
import { FeatureList, FeatureRow } from "../components/sections/FeatureRow";
import { DeploySection } from "../components/sections/DeploySection";
import { ShowcaseStage } from "../components/showcase/ShowcaseStage";
import { GithubIcon, PlugIcon, PrimaryButton, Reveal, SecondaryButton, SectionHeader, ShieldIcon, TerminalIcon } from "../components/ui";

export default function CodePage({ onNavigate }: { onNavigate: (r: Route) => void }) {
    return (
        <main className="page-in">
            <ProductHero
                title={
                    <>
                        本机运行的
                        <br />
                        <span className="bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-700 bg-clip-text text-transparent">
                            开发助手
                        </span>
                    </>
                }
                desc="在项目目录中查找和修改文件、运行命令、预览网页。任务在电脑上执行，文件访问与操作确认由权限设置控制。"
                actions={
                    <>
                        <PrimaryButton href={`${REPO}/tree/main/NexoraCode`}>查看源码</PrimaryButton>
                        <SecondaryButton href={`${REPO}/blob/main/NexoraCode/REMOTE_AGENT.md`}>
                            <GithubIcon className="h-4 w-4" /> 远程连接
                        </SecondaryButton>
                    </>
                }
                visual={<ShowcaseStage tilt tone="violet"><CodeWindowMock /></ShowcaseStage>}
            />

            <FeatureList>
                <FeatureRow
                    title="工具权限"
                    desc="选择只读、操作确认、自动审批或完全访问。可设置新会话的默认权限，也可为每个会话单独调整。"
                    visual={<ShowcaseStage tone="sky" width={900}><ToolsMock /></ShowcaseStage>}
                />
                <FeatureRow
                    reverse
                    title="远程连接"
                    desc="在电脑端填入服务器地址和网页生成的配对码，即可从网页或手机发送任务。任务与历史保存在电脑上。"
                    visual={<ShowcaseStage tone="mint" width={760}><PairingMock /></ShowcaseStage>}
                />
            </FeatureList>

            {/* 设备与项目便当格 */}
            <section className="code-bento">
                <SectionHeader title="多台电脑，一处管理" />

                <div className="code-bento__grid">
                    <Reveal className="code-bento__card code-bento__card--ink">
                        <RemoteSidebarMock />
                    </Reveal>

                    <Reveal delay={80} className="code-bento__card">
                        <TerminalIcon className="code-bento__icon" />
                        <h3 className="code-bento__title">电脑项目</h3>
                        <p className="code-bento__desc">按设备查看已授权的项目和相关会话。从网页或手机选择项目后，任务由对应电脑执行。</p>
                    </Reveal>

                    <Reveal delay={140} className="code-bento__card">
                        <PlugIcon className="code-bento__icon" />
                        <h3 className="code-bento__title">本地插件</h3>
                        <p className="code-bento__desc">插件可以添加工具、设置项和侧栏面板。在设置中启用后，按自己的工作方式使用。</p>
                    </Reveal>
                </div>

                <Reveal className="code-bento__notice">
                    <ShieldIcon className="h-5 w-5 shrink-0 text-[#b06000]" />
                    <p>NexoraCode 会真实修改文件、执行命令，目前没有沙箱。请在可控目录下使用并保持备份。</p>
                </Reveal>
            </section>

            <DeploySection
                title="在电脑上启动"
                desc="进入 NexoraCode 目录，安装依赖后运行主程序。"
                terminalTitle="~/Nexora/NexoraCode"
                lines={["cd NexoraCode", "pip install -r requirements.txt", "python main.py"]}
            />

            <MoreProducts current="code" onNavigate={onNavigate} />
        </main>
    );
}
