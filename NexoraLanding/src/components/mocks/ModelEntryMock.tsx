import "./model-entry.css";

const ICONS = {
    aliyun: new URL("../../assets/provider-icons/aliyun.png", import.meta.url).href,
    volcengine: new URL("../../assets/provider-icons/volcengine.png", import.meta.url).href,
    openai: new URL("../../assets/provider-icons/openai.png", import.meta.url).href,
    ollama: new URL("../../assets/provider-icons/ollama.svg", import.meta.url).href,
    deepseek: new URL("../../assets/provider-icons/deepseek.svg", import.meta.url).href,
    zhipu: new URL("../../assets/provider-icons/zhipu.svg", import.meta.url).href,
};

const PROVIDERS = [
    { name: "aliyun", type: "dashscope", icon: ICONS.aliyun, policy: "停用模型", selected: false },
    { name: "volcengine", type: "volcengine", icon: ICONS.volcengine, policy: "停用模型", selected: false },
    { name: "实验室", type: "ollama", icon: ICONS.ollama, policy: "无操作", selected: true },
    { name: "usst", type: "openai", icon: ICONS.openai, policy: "停用模型", selected: false },
];

const MODELS = [
    { name: "deepseek-r1:32b (Deepseek-R1:32B)", context: "131,072", icon: ICONS.deepseek, state: "available", balance: "剩 1,140", total: "共 1,140" },
    { name: "deepseek-r1:7b (Deepseek-R1:7b)", context: "131,072", icon: ICONS.deepseek, state: "empty", balance: "", total: "共 0" },
    { name: "glm-4.7-flash:latest (glm-4.7-flash:latest)", context: "202,752", icon: ICONS.zhipu, state: "overdrawn", balance: "负 6,691", total: "共 514" },
];

/** 按历史介绍页还原 Provider 列表与模型额度卡片，使用固定示例数据。 */
export function ModelEntryMock() {
    return (
        <section className="model-entry-sample" aria-label="模型入口示例">
            <header className="model-entry-topbar">Provider Console</header>
            <div className="model-entry-layout">
                <aside className="model-entry-providers" aria-label="Provider 列表">
                    {PROVIDERS.map((provider) => (
                        <div key={provider.name} className={`model-entry-provider${provider.selected ? " is-selected" : ""}`}>
                            <img src={provider.icon} alt="" />
                            <div className="model-entry-provider-copy">
                                <strong>{provider.name}</strong>
                                <p>api_type: {provider.type}</p>
                                <div className="model-entry-policy">
                                    <span>超额策略</span>
                                    <span className="model-entry-policy-value">
                                        {provider.policy}
                                        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
                                    </span>
                                </div>
                            </div>
                        </div>
                    ))}
                </aside>
                <div className="model-entry-models" aria-label="模型与额度">
                    {MODELS.map((model) => (
                        <article key={model.name} className={`model-entry-model is-${model.state}`}>
                            <img src={model.icon} alt="" />
                            <div className="model-entry-model-copy">
                                <div className="model-entry-model-title"><span className="model-entry-status" aria-hidden="true" /><h3>{model.name}</h3></div>
                                <p>上下文 {model.context} tokens</p>
                                <div className="model-entry-meter" aria-hidden="true"><span /><i /></div>
                                <div className="model-entry-values"><span>{model.balance}</span><strong>{model.total}</strong></div>
                            </div>
                        </article>
                    ))}
                </div>
            </div>
        </section>
    );
}
