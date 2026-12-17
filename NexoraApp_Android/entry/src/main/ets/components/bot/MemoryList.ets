// MemoryList.ets - 结构化记忆列表组件
// 展示 fact/preference/todo/interest/short_term 类型的记忆，支持删除和跳转

import { StructuredMemory } from '../../common/BotTypes';
import { FontSize, Radius, Shadow, Space } from '../../common/DesignToken';

@Component
export struct MemoryList {
    @Prop memories: StructuredMemory[] = [];
    @Prop busy: boolean = false;
    onDelete?: (id: string) => void = undefined;
    onOpenSource?: (threadId: string, turnId: string) => void = undefined;

    // 记忆类型标签颜色映射
    @Builder
    private typeBadge(type: string) {
        Text(type)
            .fontSize(FontSize.caption)
            .fontColor($r('app.color.text_brand'))
            .padding({ left: Space.xs, right: Space.xs, top: 2, bottom: 2 })
            .borderRadius(Radius.full)
            .backgroundColor($r('app.color.brand_soft'));
    }

    build() {
        if (this.memories.length === 0) {
            Column() {
                Text('对话结束后，重要信息会自动整理到这里')
                    .fontSize(FontSize.small)
                    .fontColor($r('app.color.text_tertiary'))
                    .textAlign(TextAlign.Center)
                    .padding(Space.xl);
            }
            .width('100%');
        } else {
            List({ space: Space.sm }) {
                ForEach(this.memories, (memory: StructuredMemory) => {
                    ListItem() {
                        Column({ space: Space.sm }) {
                            Row({ space: Space.xs }) {
                                this.typeBadge(memory.type);

                                Text(memory.topic)
                                    .fontSize(FontSize.caption)
                                    .fontColor($r('app.color.text_secondary'))
                                    .layoutWeight(1)
                                    .maxLines(1)
                                    .textOverflow({ overflow: TextOverflow.Ellipsis });

                                if (memory.created_at !== undefined) {
                                    Text(memory.created_at.slice(0, 10))
                                        .fontSize(FontSize.caption)
                                        .fontColor($r('app.color.text_tertiary'));
                                }

                                Button('删除', { type: ButtonType.Normal })
                                    .height(28)
                                    .padding({ left: Space.sm, right: Space.sm })
                                    .borderRadius(Radius.full)
                                    .fontSize(FontSize.caption)
                                    .fontColor($r('app.color.text_danger'))
                                    .backgroundColor($r('app.color.bg_danger_soft'))
                                    .enabled(!this.busy)
                                    .onClick(() => {
                                        if (this.onDelete !== undefined) {
                                            this.onDelete(memory.id);
                                        }
                                    });
                            }
                            .width('100%');

                            Text(memory.value)
                                .fontSize(FontSize.body)
                                .fontColor($r('app.color.text_primary'))
                                .width('100%');

                            if (memory.source_thread !== undefined && this.onOpenSource !== undefined) {
                                Button('回到原对话', { type: ButtonType.Normal })
                                    .height(34)
                                    .padding({ left: Space.md, right: Space.md })
                                    .borderRadius(Radius.full)
                                    .fontSize(FontSize.caption)
                                    .fontWeight(FontWeight.Medium)
                                    .fontColor($r('app.color.text_brand'))
                                    .backgroundColor($r('app.color.brand_soft'))
                                    .enabled(!this.busy)
                                    .onClick(() => {
                                        if (this.onOpenSource !== undefined) {
                                            this.onOpenSource(memory.source_thread ?? '', memory.source_turn ?? '');
                                        }
                                    });
                            }
                        }
                        .width('100%')
                        .padding(Space.lg)
                        .borderRadius(Radius.lg)
                        .backgroundColor($r('app.color.bg_card'))
                        .shadow(Shadow.card)
                        .alignItems(HorizontalAlign.Start);
                    }
                }, (memory: StructuredMemory) => memory.id)
            }
            .layoutWeight(1)
            .width('100%')
            .scrollBar(BarState.Off)
            .edgeEffect(EdgeEffect.Spring);
        }
    }
}