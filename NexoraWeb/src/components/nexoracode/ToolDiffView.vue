<!--
  ToolDiffView.vue — 工具结果 diff 渲染（NexoraCode 本地模式专用）

  后端把文件修改结果输出成「标题 + 元信息 + ```diff 围栏」，
  这里一次性渲染成一个卡片：文件路径、增删统计、hash 变化、具体 diff。

  行号两列各自独立计算宽度，避免 126/126 粘在一起；
  diff 区域不设内嵌滚动，长 diff 交给外层工具输出面板统一滚动。
  云端网页版不渲染这个组件，样式与行为互不影响。
-->
<script setup lang="ts">
    import { computed } from 'vue'

    import { readToolDiff } from '@/stream/toolDiff'
    import type { DiffLine } from '@/stream/toolDiff'

    const props = defineProps<{
        /** 工具结果 markdown 原文（含元信息与 ```diff 围栏） */
        markdownText: string
    }>()

    const diff = computed(() => readToolDiff(props.markdownText))

    const meta = computed(() => diff.value?.meta ?? null)

    /** 行号列宽：按所有行号里最大的位数算，单列显示 */
    const gutterWidth = computed(() => {
        let max = 0

        diff.value?.lines.forEach((line) => {
            max = Math.max(max, line.oldLine || 0, line.newLine || 0)
        })

        return `${Math.max(2, String(max).length)}ch`
    })

    /** hash 只显示前 8 位，够区分且不占宽 */
    function shortHash(value: string): string {
        return value ? value.slice(0, 8) : ''
    }

    /**
     * 单列行号：新增行与上下文行取新文件行号，删除行取旧文件行号。
     *
     * 只显示一列，避免新旧两列数字相同被看成重复。
     */
    function lineNumber(line: DiffLine): string {
        const value = line.kind === 'remove' ? line.oldLine : line.newLine

        return value === null ? '' : String(value)
    }
</script>

<template>
    <div v-if="diff && meta" class="tool-diff">
        <!-- 头部：文件 + 增删统计 -->
        <div class="tool-diff-head">
            <span class="tool-diff-file" :title="meta.file">{{ meta.file || '(unknown)' }}</span>
            <span class="tool-diff-stats">
                <span class="tool-diff-stat tool-diff-stat-add">+{{ diff.added }}</span>
                <span class="tool-diff-stat tool-diff-stat-remove">-{{ diff.removed }}</span>
            </span>
        </div>

        <!-- 元信息：hash 变化 / 编辑次数 / 预览标记 -->
        <div v-if="meta.oldHash || meta.newHash || meta.edits !== null || meta.dryRun" class="tool-diff-meta">
            <span v-if="meta.oldHash || meta.newHash" class="tool-diff-meta-item">
                <span class="tool-diff-meta-key">SHA256</span>
                <code v-if="meta.oldHash" class="tool-diff-hash">{{ shortHash(meta.oldHash) }}</code>
                <span v-if="meta.oldHash && meta.newHash" class="tool-diff-arrow" aria-hidden="true">→</span>
                <code v-if="meta.newHash" class="tool-diff-hash">{{ shortHash(meta.newHash) }}</code>
            </span>
            <span v-if="meta.edits !== null" class="tool-diff-meta-item">
                <span class="tool-diff-meta-key">Edits</span>
                <span>{{ meta.edits }}</span>
            </span>
            <span v-if="meta.hunks !== null" class="tool-diff-meta-item">
                <span class="tool-diff-meta-key">Hunks</span>
                <span>{{ meta.hunks }}</span>
            </span>
            <span v-if="meta.dryRun" class="tool-diff-meta-item tool-diff-meta-preview">预览未落盘</span>
        </div>

        <!-- diff 主体：不加内嵌滚动，交给外层工具输出面板 -->
        <div class="tool-diff-body">
            <div
                v-for="(line, index) in diff.lines"
                :key="index"
                class="tool-diff-line"
                :class="`is-${line.kind}`"
            >
                <span class="tool-diff-gutter" :style="{ width: gutterWidth }">{{ lineNumber(line) }}</span>
                <span class="tool-diff-mark" aria-hidden="true">{{ line.kind === 'add' ? '+' : line.kind === 'remove' ? '-' : '' }}</span>
                <span class="tool-diff-text">{{ line.text }}</span>
            </div>
        </div>
    </div>
</template>
