// WatchlistList.ets - 持续关注列表组件
// 展示用户关注的话题，支持取消关注

import { WatchlistItem } from '../../common/BotTypes';
import { FontSize, Radius, Shadow, Space } from '../../common/DesignToken';

@Component
export struct WatchlistList {
    @Prop items: WatchlistItem[] = [];
    @Prop busy: boolean = false;
    onCancel?: (id: string) => void = undefined;

    build() {
        if (this.items.length === 0) {
            Column() {
                Text('告诉 Bot 你关注什么，她会定期帮你查')
                    .fontSize(FontSize.small)
                    .fontColor($r('app.color.text_tertiary'))
                    .textAlign(TextAlign.Center)
                    .padding(Space.xl);
            }
            .width('100%');
        } else {
            List({ space: Space.sm }) {
                ForEach(this.items, (item: WatchlistItem) => {
                    ListItem() {
                        Column({ space: Space.sm }) {
                            Row({ space: Space.xs }) {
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

                            Text(item.keywords)
                                .fontSize(FontSize.small)
                                .fontColor($r('app.color.text_secondary'))
                                .width('100%');

                            Row({ space: Space.xs }) {
                                Text('每 ' + item.check_interval + ' 分钟检查')
                                    .fontSize(FontSize.caption)
                                    .fontColor($r('app.color.text_tertiary'));

                                if (item.last_checked_at !== undefined) {
                                    Text('上次: ' + item.last_checked_at.slice(0, 16))
                                        .fontSize(FontSize.caption)
                                        .fontColor($r('app.color.text_tertiary'));
                                }

                                if (item.last_notified_content !== undefined && item.last_notified_content.length > 0) {
                                    Text('有新动态')
                                        .fontSize(FontSize.caption)
                                        .fontColor($r('app.color.text_brand'));
                                }
                            }
                            .width('100%');
                        }
                        .width('100%')
                        .padding(Space.lg)
                        .borderRadius(Radius.lg)
                        .backgroundColor($r('app.color.bg_card'))
                        .shadow(Shadow.card)
                        .alignItems(HorizontalAlign.Start);
                    }
                }, (item: WatchlistItem) => item.id)
            }
            .layoutWeight(1)
            .width('100%')
            .scrollBar(BarState.Off)
            .edgeEffect(EdgeEffect.Spring);
        }
    }
}