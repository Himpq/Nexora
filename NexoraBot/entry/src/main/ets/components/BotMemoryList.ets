import { IBestEmpty, IBestIcon, IBestSearch } from '@ibestservices/ibest-ui';
import { BotMemory } from '../common/BotTypes';
import { BotTheme } from '../common/BotTheme';
import { BotIconButton } from './BotChrome';

@Component
export struct BotMemoryList {
    @Prop memories: BotMemory[] = [];
    @Prop busy: boolean = false;
    @State private query: string = '';
    @State private deleting: string = '';
    onSearch: (query: string) => void = () => {};
    onOpen: (memory: BotMemory) => void = () => {};
    onDelete: (id: string, query: string) => void = () => {};

    @Builder
    private card(memory: BotMemory) {
        Column({ space: 10 }) {
            Row({ space: 8 }) {
                IBestIcon({ name: 'bookmark-o', iconSize: 16, color: BotTheme.primary });

                if (memory.created_at !== undefined) {
                    Text(memory.created_at.slice(0, 10)).fontSize(12).fontColor(BotTheme.muted);
                }

                Blank();

                if (this.deleting !== memory.id) {
                    BotIconButton({ iconName: 'delete-o', label: '删除回忆',
                        available: !this.busy, action: () => this.deleting = memory.id });
                }
            }
            .width('100%');

            Text(memory.summary).fontSize(15).lineHeight(22).fontColor(BotTheme.ink).width('100%');

            if (this.deleting === memory.id) {
                Row({ space: 8 }) {
                    Button('确认删除', { type: ButtonType.Normal })
                        .height(34).padding({ left: 14, right: 14 }).borderRadius(17)
                        .fontSize(13).backgroundColor(BotTheme.errorContainer).fontColor(BotTheme.error)
                        .enabled(!this.busy).onClick(() => {
                            this.onDelete(memory.id, this.query);
                            this.deleting = '';
                        });
                    Button('取消', { type: ButtonType.Normal })
                        .height(34).padding({ left: 14, right: 14 }).borderRadius(17)
                        .fontSize(13).backgroundColor(BotTheme.surfaceHigh).fontColor(BotTheme.ink)
                        .onClick(() => this.deleting = '');
                }
            } else {
                Button('回到原对话', { type: ButtonType.Normal })
                    .height(34).padding({ left: 14, right: 14 }).borderRadius(17)
                    .fontSize(12).fontWeight(FontWeight.Medium)
                    .backgroundColor(BotTheme.primaryContainer).fontColor(BotTheme.onPrimaryContainer)
                    .enabled(!this.busy).onClick(() => this.onOpen(memory));
            }
        }
        .width('100%').padding(16).borderRadius(20).backgroundColor(BotTheme.card)
        .shadow({ radius: 10, color: '#0E000000', offsetY: 2 })
        .alignItems(HorizontalAlign.Start);
    }

    build() {
        Column({ space: 12 }) {
            IBestSearch({
                value: this.$query,
                placeholder: '搜索聊过的事、日期或关键词…',
                isRound: true,
                showRightButton: true,
                rightButtonText: this.busy ? '查找中' : '搜索',
                outBgColor: BotTheme.surface,
                innerBgColor: BotTheme.surfaceContainer,
                onSearch: () => {
                    if (!this.busy) {
                        this.onSearch(this.query);
                    }
                },
                onRightButtonClick: () => {
                    if (!this.busy) {
                        this.onSearch(this.query);
                    }
                }
            });

            if (this.memories.length === 0 && !this.busy) {
                IBestEmpty({
                    description: this.query.trim().length > 0 ? '没有找到匹配的回忆' : '对话结束后，重要信息会自动整理到这里'
                });
            }

            List({ space: 10 }) {
                ForEach(this.memories, (memory: BotMemory) => {
                    ListItem() {
                        this.card(memory);
                    }
                }, (memory: BotMemory) => memory.id);
            }
            .layoutWeight(1).width('100%').scrollBar(BarState.Off).edgeEffect(EdgeEffect.Spring);
        }
        .layoutWeight(1).width('100%');
    }
}
