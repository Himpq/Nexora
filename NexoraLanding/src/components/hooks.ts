import { useEffect, useState } from "react";

/** 逐字输出文本；active 为 false 时重置 */
export function useTypewriter(text: string, active: boolean, speed = 28) {
    const [n, setN] = useState(0);
    useEffect(() => {
        if (!active) {
            setN(0);
            return;
        }
        if (n >= text.length) return;
        const t = setTimeout(() => setN((v) => v + 1), speed);
        return () => clearTimeout(t);
    }, [active, n, text, speed]);
    return { out: text.slice(0, n), done: n >= text.length };
}

/** 按时间表循环推进步骤：durations[i] 为第 i 步停留时长 */
export function useStepper(durations: number[], active = true) {
    const [step, setStep] = useState(0);
    useEffect(() => {
        if (!active) return;
        const t = setTimeout(() => setStep((s) => (s + 1) % durations.length), durations[step]);
        return () => clearTimeout(t);
    }, [step, active, durations]);
    return step;
}
