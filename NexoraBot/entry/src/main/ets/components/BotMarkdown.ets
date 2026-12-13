import pasteboard from '@ohos.pasteboard';
import promptAction from '@ohos.promptAction';
import { Markdown, MarkdownController } from '@luvi/lv-markdown-in';
import { BotTheme } from '../common/BotTheme';

export function copyPlainText(text: string): void {
    const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, text);
    pasteboard.getSystemPasteboard().setData(data).then(() => {
        promptAction.showToast({ message: '已复制' });
    }).catch(() => {});
}

@Component
export struct BotMarkdown {
    @Prop content: string = '';
    @Prop fontSize: number = 15;
    @Prop inkColor: string = BotTheme.ink;
    private controller: MarkdownController = new MarkdownController();

    aboutToAppear(): void {
        this.controller
            .setTextColor(this.inkColor)
            .setTextSize(this.fontSize)
            .setTextLineHeight(this.fontSize + 8)
            .setTitleColor(BotTheme.ink)
            .setInlineCodeColor(BotTheme.primary)
            .setInlineCodeBackgroundColor(BotTheme.primaryContainer)
            .setQuoteTextColor(BotTheme.muted)
            .setQuoteBorderColor(BotTheme.primary)
            .setQuoteBackgroundColor(BotTheme.surfaceLow)
            .setCodeCopyListener((code: string) => {
                copyPlainText(code);
            });
    }

    build() {
        Markdown({ text: this.content, controller: this.controller });
    }
}
