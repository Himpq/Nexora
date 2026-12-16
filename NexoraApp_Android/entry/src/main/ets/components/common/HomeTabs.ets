import { Motion, Radius, Space } from '../../common/DesignToken';

export enum HomeTab {
    Chat,
    Bot,
    Computer
}

@Component
export struct HomeTabs {
    @Prop selected: HomeTab = HomeTab.Chat;
    onSelect: (tab: HomeTab) => void = () => {};
    @StorageProp('navInset') private inset: number = 0;

    @Builder
    private item(tab: HomeTab, label: string, icon: Resource) {
        Column({ space: 2 }) {
            Stack() {
                Column()
                    .width(54).height(27).borderRadius(Radius.full)
                    .backgroundColor($r('app.color.brand_soft'))
                    .opacity(this.selected === tab ? 1 : 0)
                    .animation({ duration: Motion.durationFast, curve: Motion.easeOut });

                Image(icon).width(21).height(21)
                    .fillColor(this.selected === tab ? $r('app.color.icon_brand') : $r('app.color.icon_secondary'));
            }
            .width(56).height(28);

            Text(label).fontSize(11)
                .fontWeight(this.selected === tab ? FontWeight.Medium : FontWeight.Regular)
                .fontColor(this.selected === tab ? $r('app.color.text_brand') : $r('app.color.text_secondary'));
        }
        .layoutWeight(1).height(56).justifyContent(FlexAlign.Center)
        .accessibilityText(label)
        .onClick(() => this.onSelect(tab));
    }

    build() {
        Column() {
            Row() {
                this.item(HomeTab.Chat, '聊天', $r('app.media.ic_chat'));
                this.item(HomeTab.Bot, 'Bot', $r('app.media.ic_spark'));
                this.item(HomeTab.Computer, '电脑', $r('app.media.ic_computer'));
            }
            .width('100%').height(56).padding({ left: Space.md, right: Space.md });
        }
        .width('100%').height(56 - this.inset).clip(true)
        .backgroundColor($r('app.color.bg_page'));
    }
}
