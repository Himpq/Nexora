/**
 * localFileDrop.ts — 桌面端拖入文件的路径接收
 *
 * NexoraCode 的聊天界面运行在 iframe 内，而浏览器安全策略让 iframe 内的
 * drop 事件拿不到文件真实路径（File.path / pywebviewFullPath 恒为 null）。
 * 只有 pywebview 的 DOM API 在顶层元素上注册的 drop 才能拿到真实磁盘路径。
 *
 * 因此 main.py 在窗口顶层铺了一层拖放接收器（#nc-drop-catcher），
 * 拿到路径后 postMessage 给本 iframe。本模块负责接收并转成附件。
 */

import type { AttachmentInput } from '@/api/attachments'

/** 顶层接收器发来的消息类型，与 main.py 的 dispatchDroppedPaths 保持一致。 */
const DROPPED_FILES_MESSAGE = 'nexora-local-files-dropped'

export type LocalFileDropHandler = (attachments: AttachmentInput[]) => void

/**
 * 在 iframe 内全局阻止拖放的默认行为。
 *
 * 不阻止 dragover 时浏览器会把拖入的文件当成导航目标，直接弹出下载。
 * 但 drop 不能 preventDefault：顶层接收器要靠它穿透到顶层才能拿到真实路径，
 * 在 iframe 里吃掉 drop 会让顶层永远收不到。
 */
function installDragGuard(): () => void {
    function onDragOver(event: DragEvent): void {
        if (!event.dataTransfer) {
            return
        }

        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
    }

    document.addEventListener('dragover', onDragOver, true)

    return () => {
        document.removeEventListener('dragover', onDragOver, true)
    }
}

/** 从绝对路径取文件名（兼容 Windows 反斜杠与 POSIX 斜杠）。 */
function fileNameFromPath(path: string): string {
    const parts = String(path || '').split(/[\\/]/).filter(Boolean)

    return parts.length ? parts[parts.length - 1] : String(path || '')
}

/** 把真实磁盘路径转成附件条目。 */
export function buildLocalFileAttachments(paths: string[]): AttachmentInput[] {
    const seen = new Set<string>()
    const attachments: AttachmentInput[] = []

    for (const raw of paths) {
        const path = String(raw || '').trim()

        if (!path || seen.has(path)) {
            continue
        }

        seen.add(path)

        const name = fileNameFromPath(path)

        attachments.push({
            type: 'local_file',
            name,
            original_name: name,
            local_path: path,
        })
    }

    return attachments
}

/**
 * 监听顶层接收器转来的拖入路径。
 *
 * 返回取消函数，组件卸载时调用。仅接受同源消息，避免其他窗口注入。
 */
export function listenLocalFileDrop(handler: LocalFileDropHandler): () => void {
    const removeDragGuard = installDragGuard()

    function onMessage(event: MessageEvent): void {
        if (event.origin !== window.location.origin) {
            return
        }

        const data = event.data as { type?: string; paths?: unknown } | null

        if (!data || data.type !== DROPPED_FILES_MESSAGE) {
            return
        }

        const paths = Array.isArray(data.paths) ? data.paths.map((item) => String(item || '')) : []
        const attachments = buildLocalFileAttachments(paths)

        if (!attachments.length) {
            return
        }

        handler(attachments)
    }

    window.addEventListener('message', onMessage)

    return () => {
        window.removeEventListener('message', onMessage)
        removeDragGuard()
    }
}
