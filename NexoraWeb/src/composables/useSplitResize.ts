/**
 * useSplitResize.ts — 面板分界线拖拽调整宽度
 *
 * 用于「主区 | 右侧面板」之间的竖向分界线:向左拖变宽,向右拖变窄。
 *
 * 性能:拖拽中把宽度交给调用方的 applyWidth 直写 DOM(非响应式),
 * 避免每帧触发整个面板重渲染;松手时提交一次到响应式状态并持久化。
 */

import { onBeforeUnmount, ref } from 'vue'

export interface SplitResizeOptions {
    /** 读取当前宽度(拖拽起点) */
    getWidth: () => number
    /** 拖拽中每帧调用:调用方负责把宽度写到 DOM */
    applyWidth: (width: number) => void
    /** 提交最终宽度(松手时调用一次) */
    commitWidth: (width: number) => void
    /** 宽度边界 */
    min: number
    max: number
}

export function useSplitResize(options: SplitResizeOptions) {
    const dragging = ref(false)

    let startX = 0
    let startWidth = 0
    let currentWidth = 0
    let moveHandler: ((event: PointerEvent) => void) | null = null
    let stopHandler: (() => void) | null = null

    /** 拖拽中按位移计算新宽度:向左移动(x 减小)则变宽 */
    function resolveWidth(clientX: number): number {
        const next = startWidth + (startX - clientX)

        return Math.max(options.min, Math.min(options.max, Math.round(next)))
    }

    function stop(): void {
        if (moveHandler) {
            window.removeEventListener('pointermove', moveHandler)
            moveHandler = null
        }

        if (stopHandler) {
            window.removeEventListener('pointerup', stopHandler)
            stopHandler = null
        }

        if (!dragging.value) {
            return
        }

        dragging.value = false
        document.body.classList.remove('subagent-split-resizing')
        options.commitWidth(currentWidth)
    }

    function start(event: PointerEvent): void {
        event.preventDefault()

        startX = event.clientX
        startWidth = options.getWidth()
        currentWidth = startWidth
        dragging.value = true
        document.body.classList.add('subagent-split-resizing')

        moveHandler = (moveEvent: PointerEvent) => {
            currentWidth = resolveWidth(moveEvent.clientX)
            options.applyWidth(currentWidth)
        }

        stopHandler = () => stop()

        window.addEventListener('pointermove', moveHandler)
        window.addEventListener('pointerup', stopHandler)
    }

    onBeforeUnmount(() => stop())

    return { dragging, start }
}
