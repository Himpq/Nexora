import { readFile, writeFile } from "node:fs/promises";

// 仅发布构建入口到模板；脚本和样式保留为独立静态资源，避免 Jinja 解析脚本内容。
const root = new URL("../../", import.meta.url);
const html = await readFile(new URL("ChatDBServer/static/introduce/index.html", root), "utf8");
await writeFile(new URL("ChatDBServer/templates/public_site/landing.html", root), html.replace(/\r\n?/g, "\n"), "utf8");
console.log("Updated public_site/landing.html from the introduction build.");
