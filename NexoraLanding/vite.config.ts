import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// 页面独立构建到 Flask 静态目录，业务前端和服务端路由无需变更。
export default defineConfig({
    plugins: [react(), tailwindcss()],
    base: "/static/introduce/",
    resolve: {
        alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    build: {
        outDir: "../ChatDBServer/static/introduce",
        emptyOutDir: true,
    },
});
