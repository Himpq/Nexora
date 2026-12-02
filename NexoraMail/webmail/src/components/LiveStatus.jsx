export default function LiveStatus({ connected }) {
    const label = connected ? "实时推送已连接" : "实时推送连接中";

    return (
        <span className="inline-flex items-center justify-center h-6 w-6" role="status" title={label}>
            <span
                aria-hidden="true"
                className={`h-2.5 w-2.5 rounded-full ${connected ? "bg-emerald-600" : "bg-amber-500"}`}
            />
            <span className="sr-only">{label}</span>
        </span>
    );
}
