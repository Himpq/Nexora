// BotSearchBar.ets - Bot 对话内消息搜索栏
// 在已加载的消息和回复中查找关键词，支持上一条/下一条跳转

import { FontSize, Radius, Size, Space } from '../../common/DesignToken';

// 搜索匹配结果：turnId + 命中的文本片段类型（message 或 reply）
export interface SearchMatch {
    turnId: string;
    field: string;
}

// 在 turns 中搜索关键词，返回所有匹配项
export function searchInTurns(
    turns: { id: string; message: string; reply: string }[],
    keyword: string
): SearchMatch[] {
    if (keyword.trim().length === 0) {
        return [];
    }

    const lowerKeyword: string = keyword.toLowerCase();
    const matches: SearchMatch[] = [];

    for (const turn of turns) {
        if (turn.message.toLowerCase().indexOf(lowerKeyword) >= 0) {
            matches.push({ turnId: turn.id, field: 'message' });
        }

        if (turn.reply.toLowerCase().indexOf(lowerKeyword) >= 0) {
            matches.push({ turnId: turn.id, field: 'reply' });
        }
    }

    return matches;
}

@Component
export struct BotSearchBar {
    @State keyword: string = '';
    @State matchIndex: number = 0;
    matches: SearchMatch[] = [];
    onExit: () => void = () => {};
    onNavigate: (turnId: string) => void = (_turnId: string) => {};

    private updateMatches(turns: { id: string; message: string; reply: string }[]): void {
        this.matches = searchInTurns(turns, this.keyword);
        this.matchIndex = 0;

        if (this.matches.length > 0) {
            this.onNavigate(this.matches[0].turnId);
        }
    }

    // 外部调用：设置关键词并搜索
    setKeyword(turns: { id: string; message: string; reply: string }[], keyword: string): void {
        this.keyword = keyword;
        this.updateMatches(turns);
    }

    // 外部调用：turns 变化时刷新匹配（保持当前选中）
    refreshMatches(turns: { id: string; message: string; reply: string }[]): void {
        const prevSelectedId: string = this.matches.length > 0
            ? this.matches[this.matchIndex].turnId
            : '';

        this.matches = searchInTurns(turns, this.keyword);

        if (this.matches.length === 0) {
            this.matchIndex = 0;
            return;
        }

        // 尝试保持当前选中的消息
        const foundIdx: number = this.matches.findIndex((m: SearchMatch): boolean =>
            m.turnId === prevSelectedId);

        if (foundIdx >= 0) {
            this.matchIndex = foundIdx;
        } else {
            this.matchIndex = Math.min(this.matchIndex, this.matches.length - 1);
        }
    }

    private goPrev(): void {
        if (this.matches.length === 0) {
            return;
        }

        this.matchIndex = (this.matchIndex - 1 + this.matches.length) % this.matches.length;
        this.onNavigate(this.matches[this.matchIndex].turnId);
    }

    private goNext(): void {
        if (this.matches.length === 0) {
            return;
        }

        this.matchIndex = (this.matchIndex + 1) % this.matches.length;
        this.onNavigate(this.matches[this.matchIndex].turnId);
    }

    build() {
        Row({ space: Space.sm }) {
            TextInput({ placeholder: '搜索对话内容…', text: this.keyword })
                .height(36)
                .fontSize(FontSize.small)
                .fontColor($r('app.color.text_primary'))
                .placeholderColor($r('app.color.text_tertiary'))
                .backgroundColor($r('app.color.bg_sunken'))
                .borderRadius(Radius.lg)
                .layoutWeight(1)
                .onChange((value: string) => {
                    this.keyword = value;
                });

            if (this.keyword.trim().length > 0) {
                Text(this.matches.length > 0
                    ? (this.matchIndex + 1) + '/' + this.matches.length
                    : '0/0')
                    .fontSize(FontSize.caption)
                    .fontColor($r('app.color.text_secondary'))
                    .constraintSize({ minWidth: 40 })
                    .textAlign(TextAlign.Center);
            }

            Button({ type: ButtonType.Normal }) {
                Image($r('app.media.ic_chevron_up'))
                    .width(Size.iconSmall).height(Size.iconSmall)
                    .fillColor($r('app.color.icon_secondary'));
            }
            .width(32).height(32)
            .backgroundColor(Color.Transparent)
            .enabled(this.matches.length > 0)
            .onClick(() => this.goPrev());

            Button({ type: ButtonType.Normal }) {
                Image($r('app.media.ic_chevron_down'))
                    .width(Size.iconSmall).height(Size.iconSmall)
                    .fillColor($r('app.color.icon_secondary'));
            }
            .width(32).height(32)
            .backgroundColor(Color.Transparent)
            .enabled(this.matches.length > 0)
            .onClick(() => this.goNext());

            Button({ type: ButtonType.Normal }) {
                Image($r('app.media.ic_close'))
                    .width(Size.iconSmall).height(Size.iconSmall)
                    .fillColor($r('app.color.icon_secondary'));
            }
            .width(32).height(32)
            .backgroundColor(Color.Transparent)
            .onClick(() => this.onExit());
        }
        .width('100%')
        .height(50)
        .padding({ left: Space.sm, right: Space.sm })
        .backgroundColor($r('app.color.bg_card'));
    }
}