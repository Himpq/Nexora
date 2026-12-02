/**
 * clipboardImage.ts — 剪贴板图片粘贴（NexoraCode 桌面端专用）
 *
 * 聊天输入框没有原生 paste 处理，Ctrl+V 图片时浏览器把文件丢给 textarea，
 * textarea 不接收文件，结果什么都没发生。
 *
 * 剪贴板里的图片是内存 Blob，没有磁盘路径，无法直接作为 local_file 附件，
 * 因此先 POST 到本地服务落盘到 data/paste/，再按 local_file 走统一渲染链路。
 */

import type { AttachmentInput } from '@/api/attachments'

/** 只处理图片，其余剪贴板内容交给浏览器默认行为 */
const IMAGE_MIME_PREFIX = 'image/'

/** 剪贴板里的图片按 mime 推断扩展名，落盘文件名由后端生成 */
const MIME_SUFFIX: Record<string, string> = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/gif': '.gif',
    'image/webp': '.webp',
    'image/bmp': '.bmp',
}

/** 从剪贴板事件里取出所有图片文件 */
export function readClipboardImages(event: ClipboardEvent): File[] {
    const items = event.clipboardData?.items

    if (!items) {
        return []
    }

    const files: File[] = []

    for (const item of Array.from(items)) {
        if (item.kind !== 'file') {
            continue
        }

        if (!String(item.type || '').startsWith(IMAGE_MIME_PREFIX)) {
            continue
        }

        const file = item.getAsFile()

        if (file) {
            files.push(file)
        }
    }

    return files
}

/** 给没有文件名的 Blob 补一个带扩展名的名字，后端按扩展名判定类型 */
function withImageName(file: File): File {
    if (file.name) {
        return file
    }

    const suffix = MIME_SUFFIX[file.type] || '.png'

    return new File([file], `paste${suffix}`, { type: file.type })
}

/**
 * 把剪贴板图片上传到本地服务临时目录。
 *
 * 返回可直接并进待发送列表的 local_file 附件。
 */
export async function uploadClipboardImage(file: File): Promise<AttachmentInput> {
    const formData = new FormData()

    formData.append('file', withImageName(file))

    const response = await fetch('/nc/api/paste-image', {
        method: 'POST',
        body: formData,
    })

    const data = await response.json().catch(() => null) as
        | { success?: boolean; path?: string; name?: string; size?: number; message?: string }
        | null

    if (!response.ok || !data || !data.success || !data.path) {
        throw new Error(data?.message || '粘贴图片失败')
    }

    const name = String(data.name || '').trim() || 'paste.png'

    return {
        type: 'local_file',
        name,
        original_name: name,
        local_path: String(data.path),
        size: Number(data.size || 0),
    }
}
