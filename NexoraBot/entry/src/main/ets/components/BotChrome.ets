import { IBestIcon } from '@ibestservices/ibest-ui';
import { ActiveTask } from '../common/BotTypes';
import { BotTheme } from '../common/BotTheme';

@Component
export struct BotIconButton {
    @Prop iconName: string = 'arrow';
    @Prop label: string = '';
    @Prop active: boolean = false;
    @Prop available: boolean = true;
    action: () => void = () => {};

    build() {
        Button({ type: ButtonType.Circle }) {
            IBestIcon({
                name: this.iconName,
                iconSize: 20,
                color: this.active ? BotTheme.onPrimaryContainer : BotTheme.ink
            });
        }
        .width(40).height(40)
        .backgroundColor(this.active ? BotTheme.primaryContainer : BotTheme.surfaceLow)
        .accessibilityText(this.label)
        .enabled(this.available)
        .onClick(() => this.action());
    }
}

@Component
export struct BotTopStatusPill {
    @Prop tasks: ActiveTask[] = [];
    @Prop notice: string = '';

    private labelText(): string {
        if (this.tasks.length > 1) {
            const latest = this.tasks[this.tasks.length - 1];
            return `${this.tasks.length} 条消息链协同中 · ${latest.statusText}`;
        }

        if (this.tasks.length === 1) {
            return this.tasks[0].statusText;
        }

        return this.notice;
    }

    build() {
        if (this.tasks.length > 0 || this.notice.length > 0) {
            Row({ space: 8 }) {
                if (this.tasks.length > 0) {
                    LoadingProgress().width(14).height(14).color(BotTheme.onTertiaryContainer);
                } else {
                    Column().width(7).height(7).borderRadius(4).backgroundColor(BotTheme.primary);
                }

                Text(this.labelText()).fontSize(12).fontWeight(FontWeight.Medium)
                    .fontColor(this.tasks.length > 0 ? BotTheme.onTertiaryContainer : BotTheme.onSecondaryContainer)
                    .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis });
            }
            .padding({ left: 12, right: 14, top: 6, bottom: 6 })
            .borderRadius(16)
            .backgroundColor(this.tasks.length > 0 ? BotTheme.tertiaryContainer : BotTheme.secondaryContainer)
            .shadow({ radius: 10, color: '#14000000', offsetY: 3 })
            .transition(TransitionEffect.OPACITY.combine(TransitionEffect.translate({ y: -8 })));
        }
    }
}
