import { Terminal } from "../Terminal";
import { Reveal, SectionHeader } from "../ui";
import "./deploy.css";

/** 部署说明：左侧标题与说明，右侧深色终端卡片。 */
export function DeploySection({
    title,
    desc,
    terminalTitle,
    lines,
}: {
    title: string;
    desc: string;
    terminalTitle: string;
    lines: string[];
}) {
    return (
        <section className="deploy-section">
            <div className="deploy-section__inner">
                <SectionHeader title={title} desc={desc} />

                <Reveal delay={100}>
                    <Terminal title={terminalTitle} lines={lines} />
                </Reveal>
            </div>
        </section>
    );
}
