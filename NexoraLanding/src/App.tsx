import { useCallback, useEffect, useState } from "react";
import { Footer, Header, ROUTES, type Route } from "./components/Layout";
import { ClosingCta } from "./components/sections/ClosingCta";
import NexoraPage from "./pages/NexoraPage";
import CodePage from "./pages/CodePage";
import LearningPage from "./pages/LearningPage";

const TITLES: Record<Route, string> = {
    nexora: "Nexora | 对话与知识库",
    code: "NexoraCode | 本地开发助手",
    learning: "NexoraLearning | 教材与课程学习",
};

function readHash(): Route {
    const h = window.location.hash.replace(/^#\/?/, "");
    return (ROUTES.find((r) => r.id === h)?.id ?? "nexora") as Route;
}

export default function App() {
    const [route, setRoute] = useState<Route>(readHash);

    useEffect(() => {
        const onHash = () => setRoute(readHash());
        window.addEventListener("hashchange", onHash);
        return () => window.removeEventListener("hashchange", onHash);
    }, []);

    useEffect(() => {
        document.title = TITLES[route];
    }, [route]);

    const navigate = useCallback((r: Route) => {
        if (r !== readHash()) window.location.hash = `/${r}`;
        window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }, []);

    return (
        <div className="min-h-screen bg-white">
            <Header route={route} onNavigate={navigate} />
            {route === "nexora" && <NexoraPage key="nexora" onNavigate={navigate} />}
            {route === "code" && <CodePage key="code" onNavigate={navigate} />}
            {route === "learning" && <LearningPage key="learning" onNavigate={navigate} />}
            <ClosingCta />
            <Footer onNavigate={navigate} />
        </div>
    );
}
