// ReminderList.ets - 提醒/待办列表组件
// 展示用户设置的提醒，支持取消

import { ReminderItem } from '../../common/BotTypes';
import { FontSize, Radius, Shadow, Space } from '../../common/DesignToken';

@Component
export struct ReminderList {
    @Prop items: ReminderItem[] = [];
    @Prop busy: boolean = false;
    onCancel?: (id: string) => void = undefined;

    // 判断提醒是否已到期
    private isOverdue(dueAt: string): boolean {
        return new Date(dueAt).getTime() < Date.now();
    }

    build() {
        if (this.items.length === 0) {
            Column() {
                Text('告诉 Bot 你要记住什么事，她会按时提醒你')
                    .fontSize(FontSize.small)
                    .fontColor($r('app.color.text_tertiary'))
                    .textAlign(TextAlign.Center)
                    .padding(Space.xl);
            }
            .width('100%');
        } else {
            List({ space: Space.sm }) {
                ForEach(this.items, (item: ReminderItem) => {
                    ListItem() {
                        Column({ space: Space.sm }) {
                            Row({ space: Space.xs }) {
                                if (this.isOverdue(item.due_at)) {
                                    Text('已到期')
                                        .fontSize(FontSize.caption)
                                        .fontColor($r('app.color.text_danger'))
                                        .padding({ left: Space.xs, right: Space.xs, top: 2, bottom: 2 })
                                        .borderRadius(Radius.full)
                                        .backgroundColor($r('app.color.bg_danger_soft'));
                                } else {
                                    Text('待提醒')
                                        .fontSize(FontSize.caption)
                                        .fontColor($r('app.color.text_brand'))
                                        .padding({ left: Space.xs, right: Space.xs, top: 2, bottom: 2 })
                                        .borderRadius(Radius.full)
                                        .backgroundColor($r('app.color.brand_soft'));
                                }

                                Text(item.topic)
                                    .fontSize(FontSize.body)
                                    .fontWeight(FontWeight.Medium)
                                    .fontColor($r('app.color.text_primary'))
                                    .layoutWeight(1)
                                    .maxLines(1)
                                    .textOverflow({ overflow: TextOverflow.Ellipsis });

                                Button('取消', { type: ButtonType.Normal })
                                    .height(28)
                                    .padding({ left: Space.sm, right: Space.sm })
                                    .borderRadius(Radius.full)
                                    .fontSize(FontSize.caption)
                                    .fontColor($r('app.color.text_danger'))
                                    .backgroundColor($r('app.color.bg_danger_soft'))
                                    .enabled(!this.busy)
                                    .onClick(() => {
                                        if (this.onCancel !== undefined) {
                                            this.onCancel(item.id);
                                        }
                                    });
                            }
                            .width('100%');

                            Text(item.due_at.slice(0, 16))
                                .fontSize(FontSize.small)
                                .fontColor($r('app.color.text_secondary'))
                                .width('100%');
                        }
                        .width('100%')
                        .padding(Space.lg)
                        .borderRadius(Radius.lg)
                        .backgroundColor($r('app.color.bg_card'))
                        .shadow(Shadow.card)
                        .alignItems(HorizontalAlign.Start);
                    }
                }, (item: ReminderItem) => item.id)
            }
            .layoutWeight(1)
            .width('100%')
            .scrollBar(BarState.Off)
            .edgeEffect(EdgeEffect.Spring);
        }
    }
}