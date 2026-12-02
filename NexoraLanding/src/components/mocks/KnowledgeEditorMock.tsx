import { Fragment, useState } from "react";
import "./knowledge-editor.css";

type ViewMode = "preview" | "edit" | "split";

const DOCUMENT_TITLE = "知识库模型Token开销优化指南";

const SAMPLE = `# ${DOCUMENT_TITLE}

## 1. 背景

知识库中的资料越多，越需要控制每次送入模型的内容。只检索与问题相关的段落，可以减少重复上下文。

## 2. 核心概念

将资料按主题分段，检索时选取相关内容。记录每次请求的 Token 用量，再调整分段长度和召回数量。`;

const ICONS = {
    heading: "M5 4v16M19 4v16M5 12h14",
    bold: "M6 4h7a4 4 0 0 1 0 8H6m0 0h8a4 4 0 0 1 0 8H6V4",
    italic: "M10 4h9M5 20h9M15 4 9 20",
    strike: "M17 5a7 7 0 0 0-8-1c-4 2-3 6 1 7m-3 7a7 7 0 0 0 8 1c3-2 3-4 0-6M3 12h18",
    quote: "M4 6h6v7H4v-3c0-3 2-5 5-5M14 6h6v7h-6v-3c0-3 2-5 5-5",
    list: "M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1",
    ordered: "M10 6h11M10 12h11M10 18h11M3 4h2v5M3 9h4M3 14c4-2 5 1 1 4l-1 2h4",
    link: "m10 13 4-4M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 1 1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0",
    image: "M3 3h18v18H3zM3 17l6-6 4 4 3-3 5 5M7 7h1",
    table: "M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18",
    preview: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
    split: "M3 4h18v16H3zM12 4v16",
    save: "M4 3h13l4 4v14H3V3zM7 3v6h10V3M7 21v-8h10v8",
    settings: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2",
    back: "M19 12H5m7-7-7 7 7 7",
    trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7",
    fullscreen: "M9 3H3v6M15 3h6v6M3 15v6h6M21 15v6h-6M3 3l6 6M21 3l-6 6M3 21l6-6M21 21l-6-6",
};

/** 用单色 SVG 对齐内部 Markdown 编辑器的工具栏。 */
function EditorIcon({ name }: { name: keyof typeof ICONS }) {
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>;
}

/** 固定示例正文，展示内部编辑器的排版层级。 */
function SamplePreview() {
    return (
        <article className="editor-sample-preview">
            <h2>{DOCUMENT_TITLE}</h2>
            <h3>1. 背景</h3>
            <p>知识库中的资料越多，越需要控制每次送入模型的内容。只检索与问题相关的段落，可以减少重复上下文。</p>
            <h3>2. 核心概念</h3>
            <p>将资料按主题分段，检索时选取相关内容。记录每次请求的 Token 用量，再调整分段长度和召回数量。</p>
        </article>
    );
}

/** 展示内部编辑器的预览、源码与分屏状态，不连接用户知识库。 */
export function KnowledgeEditorMock() {
    const [mode, setMode] = useState<ViewMode>("preview");
    const tools = ["heading", "bold", "italic", "strike", "quote", "list", "ordered", "link", "image", "table"] as const;
    const labels = ["标题", "粗体", "斜体", "删除线", "引用", "无序列表", "有序列表", "链接", "图片", "表格"];

    return (
        <section className="editor-sample" aria-label="知识库 Markdown 编辑器示例">
            <header className="editor-sample-header">
                <div className="editor-sample-actions" aria-hidden="true">
                    <span title="返回"><EditorIcon name="back" /></span>
                    <span title="设置"><EditorIcon name="settings" /></span>
                    <span title="保存"><EditorIcon name="save" /></span>
                    <span title="删除" className="editor-sample-danger"><EditorIcon name="trash" /></span>
                </div>
                <strong>{DOCUMENT_TITLE}</strong>
            </header>
            <div className="editor-sample-toolbar" aria-label="编辑器工具栏">
                <div className="editor-sample-format" aria-hidden="true">
                    {tools.map((name, index) => (
                        <Fragment key={name}>
                            <span title={labels[index]}><EditorIcon name={name} /></span>
                            {name === "strike" && <i className="editor-sample-divider" />}
                        </Fragment>
                    ))}
                </div>
                <div className="editor-sample-modes">
                    <i className="editor-sample-divider" aria-hidden="true" />
                    <button type="button" title="预览" aria-label="预览" aria-pressed={mode === "preview"} onClick={() => setMode(mode === "preview" ? "edit" : "preview")}><EditorIcon name="preview" /></button>
                    <button type="button" title="分屏" aria-label="分屏" aria-pressed={mode === "split"} onClick={() => setMode(mode === "split" ? "edit" : "split")}><EditorIcon name="split" /></button>
                    <span title="全屏" aria-hidden="true"><EditorIcon name="fullscreen" /></span>
                </div>
            </div>
            <div className={`editor-sample-body editor-sample-${mode}`}>
                {mode !== "preview" && <pre className="editor-sample-source" aria-label="Markdown 示例源码">{SAMPLE}</pre>}
                {mode !== "edit" && <SamplePreview />}
            </div>
        </section>
    );
}
