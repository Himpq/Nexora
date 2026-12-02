import "./mock-layout.css";
import { useInView } from "../ui";
import { cn } from "../../utils/cn";

/* 网页侧栏「电脑项目」（RemoteSidebarSection） */
export function RemoteSidebarMock() {
    const [ref, inView] = useInView<HTMLDivElement>(0.2);
    const devices = [
        { name: "工作台机", online: true, projects: [{ name: "scheduler", count: 3 }, { name: "nexora-web", count: 1 }] },
        { name: "家用 NAS", online: true, projects: [{ name: "backup-scripts", count: 1 }] },
        { name: "测试机 A", online: false, projects: [] },
    ];

    return (
        <div ref={ref} className="w-full max-w-[260px] border border-[#d8dade] bg-[#050505] p-3">
            <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-[13px] font-semibold text-white">电脑项目</span>
                <span className="grid h-[22px] w-[22px] place-items-center rounded-[5px] text-[13px] text-[#a0a0a0]">+</span>
            </div>
            <div className="space-y-0.5">
                {devices.map((d, di) => (
                    <div
                        key={d.name}
                        className={cn("transition-all duration-500", inView ? "translate-x-0 opacity-100" : "-translate-x-2 opacity-0")}
                        style={{ transitionDelay: `${di * 110}ms` }}
                    >
                        <div className="flex min-h-8 items-center gap-2 rounded-md px-2 py-1.5">
                            <span className={cn("h-[7px] w-[7px] shrink-0 rounded-full", d.online ? "bg-[#16a34a]" : "bg-white/25")} />
                            <span className="min-w-0 flex-1 truncate text-[13px] text-[#d8d8d8]">{d.name}</span>
                            {d.online && d.projects.length > 0 && (
                                <span className="rounded-full bg-white/[0.09] px-[5px] text-[10.5px] leading-4 text-white/85">
                                    {d.projects.length}
                                </span>
                            )}
                        </div>
                        {d.online &&
                            d.projects.map((p) => (
                                <div key={p.name} className="flex min-h-7 items-center gap-2 py-1 pl-7 pr-2">
                                    <span className="text-[12px] text-white/40">▤</span>
                                    <span className="min-w-0 flex-1 truncate text-[12.5px] text-[#d8d8d8]">{p.name}</span>
                                    <span className="rounded-full bg-white/[0.09] px-[5px] text-[10.5px] leading-4 text-white/85">{p.count}</span>
                                </div>
                            ))}
                    </div>
                ))}
            </div>
        </div>
    );
}

/* 网页「远程连接」弹窗（RemoteConnectionModal） */
export function PairingMock() {
    return (
        <div className="product-window overflow-hidden rounded-lg border border-[#d8dade] bg-white text-[#111]">
            <div className="flex items-center justify-between border-b border-[#eaeaea] px-5 py-3">
                <span className="text-[15px] font-semibold">远程连接</span>
                <span className="text-[18px] text-[#999]">×</span>
            </div>
            <div className="flex flex-col gap-4 px-6 py-4">
                <div className="flex items-center gap-3.5 rounded-[10px] border border-[#86efac] bg-[#e8f5e9] px-[18px] py-4">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#2e7d32] shadow-[0_0_0_4px_#86efac]" />
                    <div className="min-w-0 flex-1">
                        <strong className="block text-[15px] font-bold text-[#2e7d32]">1 台电脑在线</strong>
                        <span className="block text-[12.5px] text-[#666]">工作台机 · 可下发任务</span>
                    </div>
                    <span className="rounded-md border border-[#eaeaea] bg-white px-2.5 py-1 text-[12px] text-[#111]">刷新</span>
                </div>

                <p className="m-0 text-[12.5px] leading-relaxed text-[#666]">
                    电脑端 NexoraCode 主动连接本服务器，任务与历史留在电脑本地，服务器只做转发。
                </p>

                <div className="grid gap-3.5 mock-pairing-grid">
                    <section className="flex flex-col gap-2 rounded-[10px] border border-[#eaeaea] p-4">
                        <h3 className="m-0 text-[13px] font-bold">服务器地址</h3>
                        <p className="m-0 text-[12px] text-[#666]">填入电脑端 设置 → 远程连接</p>
                        <div className="mt-auto flex items-center gap-2">
                            <code className="min-w-0 flex-1 overflow-hidden text-ellipsis rounded-md border border-[#eaeaea] bg-[#f4f4f4] px-2.5 py-2 font-mono text-[12px]">
                                https://chat.himpqblog.cn
                            </code>
                            <span className="shrink-0 rounded-md border border-[#eaeaea] px-2 py-1.5 text-[12px]">复制</span>
                        </div>
                    </section>
                    <section className="flex flex-col gap-2 rounded-[10px] border border-[#eaeaea] p-4">
                        <h3 className="m-0 text-[13px] font-bold">配对码</h3>
                        <p className="m-0 text-[12px] text-[#666]">4:32 后失效</p>
                        <code className="mt-auto block rounded-md border border-[#eaeaea] bg-[#f4f4f4] py-2 text-center font-mono text-[20px] font-bold tracking-[0.14em] text-[#2563eb]">
                            4F7Q2M9X
                        </code>
                    </section>
                </div>

                <section>
                    <h3 className="mb-2 text-[13px] font-bold">已绑定电脑</h3>
                    <ul className="divide-y divide-[#eaeaea] overflow-hidden rounded-[10px] border border-[#eaeaea]">
                        {[
                            { name: "工作台机", online: true, id: "d8c2…a1" },
                            { name: "测试机 A", online: false, id: "9b10…e4" },
                        ].map((d) => (
                            <li key={d.name} className="flex items-center gap-3 px-3.5 py-3">
                                <span className={cn("h-2 w-2 rounded-full", d.online ? "bg-[#2e7d32]" : "bg-[#999]")} />
                                <span className="min-w-0 flex-1">
                                    <span className="block text-[13.5px] font-medium">{d.name}</span>
                                    <span className="block text-[12px] text-[#666]">
                                        {d.online ? "已连接，可下发任务" : "未连接，任务与历史不可用"}
                                        <code className="ml-2 font-mono text-[11px]">{d.id}</code>
                                    </span>
                                </span>
                                <span className="text-[12px] text-[#666]">解除绑定</span>
                            </li>
                        ))}
                    </ul>
                </section>
            </div>
        </div>
    );
}
