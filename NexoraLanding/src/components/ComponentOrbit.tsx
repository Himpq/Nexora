import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import "./component-orbit.css";

const COMPONENTS = [
    {
        name: "NexoraDB",
        type: "知识与记忆",
        description: "存储知识库向量和对话记忆，提供相似内容检索。",
        dependency: "连接 Nexora 主服务，配置嵌入模型与向量存储。",
        icon: "database",
    },
    {
        name: "NexoraMail",
        type: "邮件服务",
        description: "集中收取、阅读和发送邮件，也能在对话中调用邮件工具。",
        dependency: "连接 Nexora 主服务，配置邮件域名与邮件服务。",
        icon: "mail",
    },
    {
        name: "NexoraSearch",
        type: "网页搜索",
        description: "搜索网页并提取正文，供对话检索和引用。",
        dependency: "连接 Nexora 主服务，需要浏览器运行环境与网络访问。",
        icon: "search",
    },
    {
        name: "NexoraCode",
        type: "本地执行",
        description: "在电脑上读取和修改文件、运行命令，任务按项目保存。",
        dependency: "在执行设备运行 NexoraCode，并连接 Nexora 主服务。",
        icon: "code",
    },
    {
        name: "NexoraNetdisk",
        type: "文件存储",
        description: "管理上传文件与存储空间，为文件访问和共享提供独立服务。",
        dependency: "连接 Nexora 主服务，配置文件存储目录与访问权限。",
        icon: "folder",
    },
] as const;

type IconName = (typeof COMPONENTS)[number]["icon"];

/** 组件图使用统一的线性图标，保持黑白页面的视觉一致性。 */
function ComponentIcon({ name }: { name: IconName }) {
    const paths: Record<IconName, ReactNode> = {
        database: <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0" /></>,
        mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 6 9 7 9-7" /></>,
        search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></>,
        code: <><path d="m8 6-6 6 6 6m8-12 6 6-6 6m-3-15-2 18" /></>,
        folder: <><path d="M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /></>,
    };

    return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {paths[name]}
        </svg>
    );
}

/** 选择轨道节点只切换右侧说明；鼠标与键盘操作时暂停全部轨道。 */
export function ComponentOrbit() {
    const [selectedIndex, setSelectedIndex] = useState(0);
    const selected = COMPONENTS[selectedIndex];

    return (
        <div className="component-orbit">
            <div className="component-orbit__diagram" role="group" aria-label="围绕 Nexora 的五个独立组件">
                <div className="component-orbit__stage">
                    <div className="component-orbit__inner-ring" aria-hidden="true" />
                    <div className="component-orbit__core">
                        <svg viewBox="0 0 28 28" fill="none" aria-hidden="true"><path d="M7 21V7l14 14V7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        <strong>Nexora</strong>
                        <span>主服务</span>
                    </div>
                    {COMPONENTS.map((component, index) => (
                        <div key={component.name} className="component-orbit__arm" style={{ "--orbit-delay": `${index * -8}s`, "--orbit-angle": `${index * 72}deg` } as CSSProperties}>
                            <div className="component-orbit__position">
                                <button
                                    type="button"
                                    className={`component-orbit__node${selectedIndex === index ? " is-selected" : ""}`}
                                    aria-pressed={selectedIndex === index}
                                    aria-controls="component-orbit-detail"
                                    onClick={() => setSelectedIndex(index)}
                                >
                                    <ComponentIcon name={component.icon} />
                                    <span>{component.name}</span>
                                </button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
            <div className="component-orbit__detail" id="component-orbit-detail" aria-live="polite" aria-atomic="true">
                <div className="component-orbit__detail-heading">
                    <ComponentIcon name={selected.icon} />
                    <h3>{selected.name}</h3>
                </div>
                <div className="component-orbit__type">{selected.type}</div>
                <p className="component-orbit__description">{selected.description}</p>
                <div className="component-orbit__dependency">
                    <span>连接方式</span>
                    <p>{selected.dependency}</p>
                </div>
            </div>
        </div>
    );
}
