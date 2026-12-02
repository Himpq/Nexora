import { useLayoutEffect, useRef } from "react";

const MAIL_STYLES = `
    html { overflow-y: hidden !important; }
    body {
        margin: 0;
        padding: 4px 0;
        font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Microsoft YaHei", sans-serif;
        color: #1f1f1f;
        word-break: break-word;
    }
    img { max-width: 100%; height: auto; }
    table { max-width: 100%; }
    pre { white-space: pre-wrap; }
`;

export default function MailHtmlBody({ html }) {
    const frameRef = useRef(null);
    const documentHtml = `<!doctype html><html><head><meta charset="utf-8">
        <base href="${window.location.origin}/" target="_blank">
        <style>${MAIL_STYLES}</style>
        </head><body>${html}</body></html>`;

    useLayoutEffect(() => {
        const frame = frameRef.current;
        let pendingFrame;
        let observer;
        frame.style.visibility = "hidden";

        // srcdoc exposes the body before images and other resources finish loading.
        function observeBody() {
            const doc = frame.contentDocument;

            if (doc?.URL !== "about:srcdoc" || !doc.body) {
                pendingFrame = requestAnimationFrame(observeBody);
                return;
            }

            const body = doc.body;

            function resize() {
                const height = `${Math.ceil(Math.max(body.scrollHeight, body.getBoundingClientRect().height))}px`;

                if (frame.style.height !== height) {
                    frame.style.height = height;
                }
            }

            resize();
            frame.style.visibility = "visible";
            observer = new ResizeObserver(resize);
            observer.observe(body);
        }

        pendingFrame = requestAnimationFrame(observeBody);

        return () => {
            cancelAnimationFrame(pendingFrame);
            observer?.disconnect();
        };
    }, [documentHtml]);

    return (
        <iframe
            ref={frameRef}
            title="mail-body"
            sandbox="allow-same-origin allow-popups"
            srcDoc={documentHtml}
            className="invisible block w-full border-0"
        />
    );
}
