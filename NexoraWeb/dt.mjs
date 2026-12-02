import { readToolDiff } from './src/stream/toolDiff.ts'

const markdown = [
    '## File Modified Success',
    '',
    '- File: `NexoraCode/ui/usage-heap.css`',
    '- Changed: yes',
    '- Edits: 2',
    '- Hunks: 1',
    '- Lines: +7 / -3',
    '- SHA256: `8b8f5852f70d0daf` -> `ab7eb50739effbf2`',
    '',
    '### Result Diff',
    '',
    '```diff',
    '@@ -126,6 +126,10 @@',
    ' .usage-heap-block.is-today {',
    '     box-shadow: inset 0 0 0 1px rgba(91, 141, 239, 0.9);',
    ' }',
    '-',
    '-/* 当天格子 */',
    '-/* 不用动画 */',
    '+/* 今天标记 */',
    '+/* 用描边 */',
    '+.usage-heap-week.is-today {',
    '+    box-shadow: 0 0 0 1px rgba(91, 141, 239, 0.55);',
    '+}',
    '```',
].join('\n')

const diff = readToolDiff(markdown)

diff.lines.forEach((l) => {
    const o = l.oldLine === null ? '  - ' : String(l.oldLine).padStart(4)
    const n = l.newLine === null ? '  - ' : String(l.newLine).padStart(4)
    console.log(l.kind.padEnd(8), o, n, JSON.stringify(l.text))
})
