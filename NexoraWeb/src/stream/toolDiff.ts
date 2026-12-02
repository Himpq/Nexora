/**
 * toolDiff.ts — 工具结果 diff 解析（NexoraCode 本地模式专用）
 *
 * 后端 Present._present_file_patch 输出：
 *   ## File Modified Success
 *   - File: `path`
 *   - Changed: yes
 *   - Lines: +12 / -3
 *   - SHA256: `abc12345` -> `def67890`
 *   ### Result Diff
 *   ```diff
 *   @@ -1,3 +1,4 @@
 *    context
 *   -removed
 *   +added
 *   ```
 *
 * 这里把 ```diff 围栏拆成带行类型的行，并把标题与元信息一并解析，
 * 供前端在一个卡片里完整展示「改了哪个文件、增删多少、hash 变化、具体 diff」。
 * 只在 NexoraCode 模式使用，云端网页版不受影响。
 */

/** diff 行类型：新增 / 删除 / 上下文 / 区块头 */
export type DiffLineKind = 'add' | 'remove' | 'context' | 'hunk'

export interface DiffLine {
    kind: DiffLineKind
    /** 行首标记（+ - 空格）之后的正文 */
    text: string
    /** 原始行号（旧文件侧），仅 context/remove 有 */
    oldLine: number | null
    /** 原始行号（新文件侧），仅 context/add 有 */
    newLine: number | null
}

/** 文件修改元信息，对应后端 `- Key: value` 行 */
export interface ToolDiffMeta {
    /** 标题（## File Modified Success 等） */
    title: string
    /** 文件路径 */
    file: string
    /** 是否实际改动 */
    changed: boolean
    /** 新增行数 */
    added: number
    /** 删除行数 */
    removed: number
    /** 旧文件 hash */
    oldHash: string
    /** 新文件 hash */
    newHash: string
    /** 编辑次数 */
    edits: number | null
    /** hunk 数量 */
    hunks: number | null
    /** 是否预览（未落盘） */
    dryRun: boolean
}

export interface ToolDiff {
    meta: ToolDiffMeta
    lines: DiffLine[]
    added: number
    removed: number
}

/** 从 markdown 里取出 ```diff 围栏内容；没有则返回空串 */
export function extractDiffFence(markdownText: string): string {
    const text = String(markdownText || '')
    const match = /```diff\r?\n([\s\S]*?)```/.exec(text)

    return match ? match[1] : ''
}

/** 取 markdown 里首个 `## ` 标题文本 */
function readTitle(markdownText: string): string {
    const match = /^##\s+(.+)$/m.exec(markdownText)

    return match ? match[1].trim() : ''
}

/** 读取 `- Key: value` 形式的字段值；不存在返回空串 */
function readField(markdownText: string, key: string): string {
    const pattern = new RegExp(`^-\\s*${key}:\\s*(.+)$`, 'm')
    const match = pattern.exec(markdownText)

    return match ? match[1].trim() : ''
}

/** 去掉字段值里的所有反引号（`old` -> `new` 分割后两侧各带一个） */
function unquote(value: string): string {
    return value.replace(/`/g, '').trim()
}

/** 后端输出短 hash 形如 `678422af7489...c7d8cfda`，取省略号前的主干 */
function readShortHash(value: string): string {
    const text = unquote(value)

    if (!text) {
        return ''
    }

    return text.split('...')[0].trim()
}

/** 读取整数型字段；缺失或非法返回 null */
function readIntField(markdownText: string, key: string): number | null {
    const raw = readField(markdownText, key)

    if (!raw) {
        return null
    }

    const value = Number(raw)

    return Number.isFinite(value) ? value : null
}

/**
 * 解析 `- SHA256: `old` -> `new`` 形式的两段 hash。
 * 老数据可能只有单段，此时作为新 hash 返回。
 */
function readHashPair(markdownText: string): { oldHash: string; newHash: string } {
    const raw = readField(markdownText, 'SHA256')

    if (!raw) {
        return { oldHash: '', newHash: '' }
    }

    const parts = raw.split('->')

    if (parts.length === 1) {
        return { oldHash: '', newHash: readShortHash(parts[0]) }
    }

    return { oldHash: readShortHash(parts[0]), newHash: readShortHash(parts[1]) }
}

/** 解析 `- Lines: +12 / -3` 形式的增删统计 */
function readLineStat(markdownText: string): { added: number; removed: number } {
    const raw = readField(markdownText, 'Lines')
    const match = /\+(\d+)\s*\/\s*-(\d+)/.exec(raw)

    if (!match) {
        return { added: 0, removed: 0 }
    }

    return { added: Number(match[1]), removed: Number(match[2]) }
}

/** 从工具结果 markdown 解析文件修改元信息 */
export function readDiffMeta(markdownText: string): ToolDiffMeta {
    const text = String(markdownText || '')
    const stat = readLineStat(text)
    const hash = readHashPair(text)

    return {
        title: readTitle(text),
        file: unquote(readField(text, 'File')),
        changed: /^yes$/i.test(readField(text, 'Changed')),
        added: stat.added,
        removed: stat.removed,
        oldHash: hash.oldHash,
        newHash: hash.newHash,
        edits: readIntField(text, 'Edits'),
        hunks: readIntField(text, 'Hunks'),
        dryRun: /^yes$/i.test(readField(text, 'Dry Run')),
    }
}

/** 解析 @@ -a,b +c,d @@ 区块头，返回两侧起始行号 */
function parseHunkHeader(line: string): { oldStart: number; newStart: number } | null {
    const match = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(line)

    if (!match) {
        return null
    }

    return { oldStart: Number(match[1]), newStart: Number(match[2]) }
}

/**
 * 解析 diff 文本为带行号的行列表。
 *
 * 行号按 @@ 区块头推进：上下文行两侧都加，删除行只加旧侧，新增行只加新侧。
 * `--- a/x` / `+++ b/x` 文件头跳过，它们的 + - 是文件名前缀不是增删行。
 * 没有区块头的裸 diff（如手写对比）行号留空，仍按首字符分类。
 */
export function parseToolDiff(diffText: string): DiffLine[] {
    const lines: DiffLine[] = []
    let oldLine = 0
    let newLine = 0

    String(diffText || '')
        .replace(/\r\n/g, '\n')
        .split('\n')
        .forEach((raw) => {
            if (!raw) {
                return
            }

            if (raw.startsWith('--- ') || raw.startsWith('+++ ')) {
                return
            }

            const header = parseHunkHeader(raw)

            if (header) {
                oldLine = header.oldStart
                newLine = header.newStart
                lines.push({ kind: 'hunk', text: raw, oldLine: null, newLine: null })

                return
            }

            const marker = raw.charAt(0)
            const text = raw.slice(1)

            if (marker === '+') {
                lines.push({ kind: 'add', text, oldLine: null, newLine: newLine || null })
                newLine += 1

                return
            }

            if (marker === '-') {
                lines.push({ kind: 'remove', text, oldLine: oldLine || null, newLine: null })
                oldLine += 1

                return
            }

            lines.push({
                kind: 'context',
                text: marker === ' ' ? text : raw,
                oldLine: oldLine || null,
                newLine: newLine || null,
            })
            oldLine += 1
            newLine += 1
        })

    return lines
}

/**
 * 从工具结果 markdown 解析完整 diff 视图数据。
 *
 * 元信息的增删统计优先用后端 `- Lines:` 行（它是权威值）；
 * 缺失时按实际 diff 行数兜底统计，保证头部数字与内容一致。
 */
export function readToolDiff(markdownText: string): ToolDiff | null {
    const fence = extractDiffFence(markdownText)
    const meta = readDiffMeta(markdownText)

    if (!fence.trim()) {
        return null
    }

    const lines = parseToolDiff(fence)
    const counted = lines.reduce(
        (acc, line) => {
            if (line.kind === 'add') {
                acc.added += 1
            } else if (line.kind === 'remove') {
                acc.removed += 1
            }

            return acc
        },
        { added: 0, removed: 0 }
    )

    return {
        meta,
        lines,
        added: meta.added || counted.added,
        removed: meta.removed || counted.removed,
    }
}
