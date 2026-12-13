import { BotTheme } from '../common/BotTheme';

@Component
export struct BotLogin {
    @Prop busy: boolean = false;
    @Prop errorText: string = '';
    @State private server: string = 'https://chat.himpqblog.cn';
    @State private username: string = '';
    @State private password: string = '';
    @State private showServer: boolean = false;
    onLogin: (server: string, username: string, password: string) => void = () => {};

    build() {
        Scroll() {
            Column({ space: 20 }) {
                Column({ space: 10 }) {
                    Column() {
                        Image($r('app.media.bot_orbit')).width(56).height(56).draggable(false);
                    }
                    .width(84).height(84).borderRadius(28).backgroundColor(BotTheme.primaryContainer)
                    .justifyContent(FlexAlign.Center);

                    Text('Nexora Bot').fontSize(32).fontWeight(FontWeight.Bold).fontColor(BotTheme.ink);
                    Text('登录 Nexora 账号，开启多端同步的实时对话。')
                        .fontSize(14).fontColor(BotTheme.muted).textAlign(TextAlign.Center);
                }
                .width('100%');

                Column({ space: 14 }) {
                    TextInput({ placeholder: 'Nexora 账号', text: this.username })
                        .height(50).borderRadius(16).padding({ left: 16, right: 16 })
                        .backgroundColor(BotTheme.surfaceLow).fontColor(BotTheme.ink)
                        .onChange((value: string) => this.username = value);

                    TextInput({ placeholder: '密码', text: this.password })
                        .type(InputType.Password).height(50).borderRadius(16).padding({ left: 16, right: 16 })
                        .backgroundColor(BotTheme.surfaceLow).fontColor(BotTheme.ink)
                        .onChange((value: string) => this.password = value);

                    if (this.errorText.length > 0) {
                        Text(this.errorText).fontColor(BotTheme.error).fontSize(13).lineHeight(19)
                            .width('100%').padding(12).borderRadius(14).backgroundColor(BotTheme.errorContainer);
                    }

                    Button(this.busy ? '正在登录…' : '登录')
                        .width('100%').height(50).borderRadius(25)
                        .fontSize(15).fontWeight(FontWeight.Medium)
                        .fontColor(BotTheme.onPrimary).backgroundColor(BotTheme.primary)
                        .enabled(!this.busy && this.username.trim().length > 0 && this.password.length > 0)
                        .onClick(() => {
                            this.onLogin(this.server, this.username.trim(), this.password);
                            this.password = '';
                        });
                }
                .width('100%').padding(20).borderRadius(28).alignItems(HorizontalAlign.Start)
                .backgroundColor(BotTheme.surfaceContainer);

                Button(this.showServer ? '收起服务器地址' : '配置服务器地址', { type: ButtonType.Normal })
                    .height(36).padding({ left: 14, right: 14 }).borderRadius(18)
                    .fontSize(13).fontColor(BotTheme.onSecondaryContainer).backgroundColor(BotTheme.secondaryContainer)
                    .onClick(() => this.showServer = !this.showServer);

                if (this.showServer) {
                    TextInput({ placeholder: 'HTTPS 服务器地址', text: this.server })
                        .height(48).borderRadius(16).padding({ left: 16, right: 16 })
                        .backgroundColor(BotTheme.surfaceContainer).fontColor(BotTheme.ink)
                        .onChange((value: string) => this.server = value);
                }
            }
            .width('100%').constraintSize({ maxWidth: 400 }).padding({ top: 44, bottom: 24 });
        }
        .width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
        .edgeEffect(EdgeEffect.Spring);
    }
}
