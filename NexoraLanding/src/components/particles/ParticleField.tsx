import { useEffect, useRef } from "react";
import { ParticleSystem } from "./ParticleSystem";
import "./particle-field.css";

/** 首屏与收尾区域共用的粒子背景，鼠标在父容器内移动时粒子会避让。 */
export function ParticleField() {
    const canvas = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const system = new ParticleSystem(canvas.current!);
        system.mount();

        return () => system.destroy();
    }, []);

    return <canvas ref={canvas} className="particle-field" aria-hidden="true" />;
}
