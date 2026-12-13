import { IBestIcon } from '@ibestservices/ibest-ui';
import { BotTheme } from '../common/BotTheme';
import { BotMarkdown, copyPlainText } from './BotMarkdown';

function splitImBubbles(reply: string): string[] {
    const parts = reply.split('|||').map((item: string): string => item.trim()).filter((item: string): boolean => item.length > 0);
    return parts.length > 0 ? parts : [reply];
}

@Component
export struct BotWelcome {
    onPick: (text: string) => void = () => {};
    onMemory: () => void = () => {};

    @Builder
    private chip(label: string, text: string) {
        Button({ type: ButtonType.Normal }) {
            Row({ space: 6 }) {
                Text(label).fontSize(13).fontWeight(FontWeight.Medium).fontColor(BotTheme.onSecondaryContainer);
            }
        }
        .height(38).padding({ left: 16, right: 16 }).borderRadius(19)
        .backgroundColor(BotTheme.secondaryContainer)
        .onClick(() => {
            if (text.length > 0) {
                this.onPick(text);
            } else {
                this.onMemory();
            }
        });
    }

    build() {
        Column({ space: 14 }) {
            Column() {
                Image($r('app.media.bot_orbit')).width(56).height(56).draggable(false);
            }
            .width(84).height(84).borderRadius(28).backgroundColor(BotTheme.primaryContainer)
            .justifyContent(FlexAlign.Center);

            Text('今天聊点什么？').fontSize(26).fontWeight(FontWeight.Bold).fontColor(BotTheme.ink);
            Text('每条消息都是独立实时链，可随时连发、补充或纠正。')
                .fontSize(13).fontColor(BotTheme.muted).lineHeight(20).textAlign(TextAlign.Center)
                .padding({ left: 16, right: 16 });

            Row({ space: 8 }) {
                this.chip('理一理想法', '帮我理一理这个想法：');
                this.chip('记下待办', '请帮我记住这件事：');
                this.chip('翻看记忆', '');
            }
            .justifyContent(FlexAlign.Center).margin({ top: 6 });
        }
        .width('100%').padding({ top: 36, bottom: 20 });
    }
}

@Component
export struct BotExchange {
    @Prop message: string = '';
    @Prop reply: string = '';
    @Prop streaming: boolean = false;
    @Prop statusHint: string = '';
    onRegenerate?: () => void;

    private bubbleRadius(index: number, total: number): BorderRadiuses {
        if (total === 1) {
            return { topLeft: 20, topRight: 20, bottomLeft: 6, bottomRight: 20 };
        }

        if (index === 0) {
            return { topLeft: 20, topRight: 20, bottomLeft: 6, bottomRight: 20 };
        }

        if (index === total - 1) {
            return { topLeft: 6, topRight: 20, bottomLeft: 20, bottomRight: 20 };
        }

        return { topLeft: 6, topRight: 20, bottomLeft: 6, bottomRight: 20 };
    }

    build() {
        Column({ space: 10 }) {
            // User bubble
            Row() {
                Text(this.message).fontSize(15).lineHeight(22)
                    .fontColor(BotTheme.onPrimaryContainer)
                    .backgroundColor(BotTheme.primaryContainer)
                    .padding({ left: 15, right: 15, top: 10, bottom: 10 })
                    .borderRadius({ topLeft: 20, topRight: 20, bottomLeft: 20, bottomRight: 6 })
                    .constraintSize({ maxWidth: '82%' })
                    .copyOption(CopyOptions.LocalDevice);
            }
            .width('100%').justifyContent(FlexAlign.End);

            // Bot response bubbles (IM-style multi-bubble)
            if (this.reply.length === 0 && this.streaming) {
                Row({ space: 8 }) {
                    LoadingProgress().width(16).height(16).color(BotTheme.primary);
                    Text(this.statusHint.length > 0 ? this.statusHint : '正在思考…')
                        .fontSize(13).fontColor(BotTheme.muted);
                }
                .padding({ left: 14, right: 14, top: 10, bottom: 10 })
                .borderRadius(18).backgroundColor(BotTheme.surfaceContainer)
                .alignSelf(ItemAlign.Start);
            } else {
                Column({ space: 4 }) {
                    ForEach(splitImBubbles(this.reply), (part: string, idx: number) => {
                        Column() {
                            BotMarkdown({ content: part, fontSize: 15, inkColor: BotTheme.ink });
                        }
                        .padding({ left: 15, right: 15, top: 11, bottom: 11 })
                        .borderRadius(this.bubbleRadius(idx, splitImBubbles(this.reply).length))
                        .backgroundColor(BotTheme.surfaceContainer)
                        .constraintSize({ maxWidth: '90%' })
                        .alignSelf(ItemAlign.Start)
                        .transition(TransitionEffect.OPACITY.combine(TransitionEffect.translate({ y: 6 })));
                    }, (part: string, idx: number) => `${idx}_${part.length}`)

                    if (!this.streaming && this.reply.length > 0) {
                        Row({ space: 6 }) {
                            Button('复制', { type: ButtonType.Normal })
                                .height(28).padding({ left: 10, right: 10 }).borderRadius(14)
                                .fontSize(11).fontColor(BotTheme.muted).backgroundColor(BotTheme.surfaceLow)
                                .onClick(() => copyPlainText(this.reply.replace(/\|\|\|/g, '\n')));

                            if (this.onRegenerate !== undefined) {
                                Button('重试', { type: ButtonType.Normal })
                                    .height(28).padding({ left: 10, right: 10 }).borderRadius(14)
                                    .fontSize(11).fontColor(BotTheme.muted).backgroundColor(BotTheme.surfaceLow)
                                    .onClick(() => {
                                        if (this.onRegenerate !== undefined) {
                                            this.onRegenerate();
                                        }
                                    });
                            }
                        }
                        .padding({ top: 4 });
                    }
                }
                .width('100%').alignItems(HorizontalAlign.Start);
            }
        }
        .width('100%');
    }
}

@Component
export struct BotComposer {
    @Link draft: string;
    @Link chatStyle: string;
    @Prop activeCount: number = 0;
    onSend: () => void = () => {};
    onStop: () => void = () => {};
    onToggleStyle: () => void = () => {};

    build() {
        Column({ space: 6 }) {
            TextArea({
                placeholder: this.activeCount > 0 ? '可继续发消息补充或纠正…' : '发消息给 Nexora…',
                text: this.draft
            })
                .maxLength(6000).fontSize(15).fontColor(BotTheme.ink).placeholderColor(BotTheme.muted)
                .backgroundColor(Color.Transparent).width('100%')
                .constraintSize({ minHeight: 42, maxHeight: 128 })
                .padding({ left: 8, right: 8, top: 6, bottom: 2 })
                .onChange((value: string) => this.draft = value);

            Row({ space: 8 }) {
                Button(this.chatStyle === 'im' ? '消息式回复' : '完整回复', { type: ButtonType.Normal })
                    .height(30).padding({ left: 12, right: 12 }).borderRadius(15)
                    .fontSize(12).fontWeight(FontWeight.Medium)
                    .fontColor(this.chatStyle === 'im' ? BotTheme.onPrimaryContainer : BotTheme.muted)
                    .backgroundColor(this.chatStyle === 'im' ? BotTheme.primaryContainer : BotTheme.surfaceLow)
                    .onClick(() => this.onToggleStyle());

                Blank();

                if (this.activeCount > 0 && this.draft.trim().length === 0) {
                    Button('停止', { type: ButtonType.Normal })
                        .height(36).padding({ left: 16, right: 16 }).borderRadius(18)
                        .fontSize(13).fontWeight(FontWeight.Medium)
                        .fontColor(BotTheme.error).backgroundColor(BotTheme.errorContainer)
                        .onClick(() => this.onStop());
                } else {
                    Button({ type: ButtonType.Circle }) {
                        IBestIcon({
                            name: 'arrow-up',
                            iconSize: 18,
                            color: this.draft.trim().length === 0 ? BotTheme.muted : BotTheme.onPrimary
                        });
                    }
                    .width(38).height(38).accessibilityText('发送')
                    .backgroundColor(this.draft.trim().length === 0 ? BotTheme.surfaceHigh : BotTheme.primary)
                    .enabled(this.draft.trim().length > 0)
                    .onClick(() => this.onSend());
                }
            }
            .width('100%').padding({ left: 6, right: 4, bottom: 2 });
        }
        .width('100%').padding({ left: 10, right: 10, top: 8, bottom: 8 })
        .borderRadius(26).backgroundColor(BotTheme.card)
        .shadow({ radius: 16, color: '#16000000', offsetY: 4 });
    }
}
