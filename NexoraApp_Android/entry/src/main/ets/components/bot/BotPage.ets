// BotPage.ets - Bot 聊天覆盖层页面
// 与 MailPage/NotesPage 同级的全屏覆盖层，由 MainChat 条件挂载
// 复用 AppState 登录态 + HttpUtil 全局会话，不自行管理连接

import { common } from '@kit.AbilityKit';
import { AppState } from '../../common/AppState';
import { BotApi } from '../../common/BotApi';
import { BotStreamHandle, readBotStream } from '../../common/BotStream';
import { BotActiveTask, BotEvent, BotMemory, BotThread, BotTurn } from '../../common/BotTypes';
import { FontSize, Motion, Radius, Shadow, Size, Space } from '../../common/DesignToken';
import { PreferencesUtil } from '../../common/PreferencesUtil';
import { MarkdownView } from '../chat/MarkdownBlock';

function splitImBubbles(reply: string): string[] {
    const parts: string[] = reply.split('|||').map((item: string): string => item.trim())
        .filter((item: string): boolean => item.length > 0);

    return parts.length > 0 ? parts : [reply];
}

@Component
export struct BotPage {
    app: AppState = AppState.shared;
    onBack: () => void = () => {};

    @State private threadId: string = '';
    @State private focusedTurn: string = '';
    @State private draft: string = '';
    @State private chatStyle: string = 'im';

    @State private threads: BotThread[] = [];
    @State private threadFilter: string = '';
    @State private renamingId: string = '';
    @State private renameText: string = '';

    @State private turns: BotTurn[] = [];
    @State private activeTasks: BotActiveTask[] = [];
    @State private statusNotice: string = '';
    @State private memories: BotMemory[] = [];
    @State private sources: BotMemory[] = [];

    @State private showDrawer: boolean = false;
    @State private showMemorySheet: boolean = false;
    @State private showSources: boolean = false;
    @State private errorText: string = '';
    @State private busy: boolean = false;

    private chatScroll: Scroller = new Scroller();
    private streamHandles: Map<string, BotStreamHandle> = new Map<string, BotStreamHandle>();
    private taskSeq: number = 0;

    aboutToAppear(): void {
        void this.bootstrap();
    }

    private async bootstrap(): Promise<void> {
        try {
            this.threads = await BotApi.threads();
            const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
            const savedStyle: string = await PreferencesUtil.loadString(ctx, 'bot_chat_style', '');

            if (savedStyle.length > 0) {
                this.chatStyle = savedStyle;
            }
        } catch (error) {
            this.errorText = (error as Error).message;
        }
    }


    // ---------- 行为 ----------

    private newChat(): void {
        this.abortAllTasks();
        this.threadId = '';
        this.focusedTurn = '';
        this.draft = '';
        this.turns = [];
        this.sources = [];
        this.errorText = '';
        this.showDrawer = false;
    }

    private async refreshThreads(): Promise<void> {
        try {
            this.threads = await BotApi.threads();
            const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
            const savedStyle: string = await PreferencesUtil.loadString(ctx, 'bot_chat_style', '');

            if (savedStyle.length > 0) {
                this.chatStyle = savedStyle;
            }
        } catch (error) {
            this.errorText = (error as Error).message;
        }
    }

    private async openThread(id: string, turnId: string = ''): Promise<void> {
        this.busy = true;
        this.errorText = '';
        this.abortAllTasks();

        try {
            const turns: BotTurn[] = await BotApi.turns(id);
            this.threadId = id;
            this.focusedTurn = turnId;
            this.draft = '';
            this.sources = [];
            this.turns = turns;
            this.showDrawer = false;
            this.showMemorySheet = false;
        } catch (error) {
            this.errorText = (error as Error).message;
        } finally {
            this.busy = false;
        }
    }

    private async renameThreadItem(id: string): Promise<void> {
        const title: string = this.renameText.trim();

        if (title.length === 0) {
            return;
        }

        try {
            await BotApi.renameThread(id, title);
            this.renamingId = '';
            await this.refreshThreads();
        } catch (error) {
            this.errorText = (error as Error).message;
        }
    }

    private async deleteThreadItem(id: string): Promise<void> {
        try {
            await BotApi.deleteThread(id);

            if (this.threadId === id) {
                this.newChat();
            }

            await this.refreshThreads();
        } catch (error) {
            this.errorText = (error as Error).message;
        }
    }

    private async loadMemories(query: string, deleteId: string = ''): Promise<void> {
        this.busy = true;
        this.errorText = '';
        this.showMemorySheet = true;

        try {
            if (deleteId.length > 0) {
                await BotApi.deleteMemory(deleteId);
            }

            this.memories = await BotApi.memories(query);
        } catch (error) {
            this.errorText = (error as Error).message;
        } finally {
            this.busy = false;
        }
    }

    private abortAllTasks(): void {
        this.streamHandles.forEach((handle: BotStreamHandle): void => handle.abort());
        this.streamHandles.clear();
        this.activeTasks = [];
    }

    private stopActiveTasks(): void {
        if (this.activeTasks.length === 0) {
            return;
        }

        const preserved: BotTurn[] = [];

        for (const task of this.activeTasks) {
            const handle: BotStreamHandle | undefined = this.streamHandles.get(task.id);

            if (handle !== undefined) {
                handle.abort();
                this.streamHandles.delete(task.id);
            }

            if (task.reply.trim().length > 0) {
                const stoppedTurn: BotTurn = {
                    id: 'stopped_' + task.id,
                    message: task.message,
                    reply: task.reply,
                    status: 'complete',
                    memory_status: 'skipped',
                    kind: 'main'
                };
                preserved.push(stoppedTurn);
            }
        }

        if (preserved.length > 0) {
            this.turns = this.turns.concat(preserved);
        }

        this.activeTasks = [];
        this.flashNotice('已停止生成');
    }

    private flashNotice(text: string): void {
        this.statusNotice = text;
        setTimeout((): void => {
            if (this.statusNotice === text) {
                this.statusNotice = '';
            }
        }, 2800);
    }

    private updateTask(taskId: string, updater: (task: BotActiveTask) => BotActiveTask): void {
        this.activeTasks = this.activeTasks.map((t: BotActiveTask): BotActiveTask =>
            t.id === taskId ? updater(t) : t);
    }

    private async send(overrideText?: string): Promise<void> {
        const text: string = (overrideText ?? this.draft).trim();

        if (text.length === 0) {
            return;
        }

        if (overrideText === undefined) {
            this.draft = '';
        }

        this.errorText = '';
        this.taskSeq += 1;
        const localId: string = 'task_' + this.taskSeq;
        const hasPeers: boolean = this.activeTasks.length > 0;
        const initialTask: BotActiveTask = {
            id: localId,
            kind: 'main',
            message: text,
            reply: '',
            statusText: hasPeers ? '正结合上一条内容协同处理…' : '正在连接…',
            stage: hasPeers ? 'coordinating' : 'thinking'
        };
        this.activeTasks = this.activeTasks.concat([initialTask]);
        this.chatScroll.scrollEdge(Edge.Bottom);
        let turnId: string = '';
        let completed: boolean = false;

        try {
            await readBotStream(
                this.threadId,
                text,
                'main',
                this.chatStyle,
                (event: BotEvent): void => {
                    if (event.type === 'start') {
                        if (this.threadId.length === 0) {
                            this.threadId = event.thread_id ?? '';
                            void this.refreshThreads();
                        }

                        turnId = event.turn_id ?? '';
                    } else if (event.type === 'status') {
                        const nextText: string = event.text ?? '处理中…';
                        const nextStage: string = event.stage ?? 'thinking';
                        this.updateTask(localId, (t: BotActiveTask): BotActiveTask => {
                            const updated: BotActiveTask = {
                                id: t.id, kind: t.kind, message: t.message, reply: t.reply,
                                statusText: nextText, stage: nextStage
                            };
                            return updated;
                        });
                    } else if (event.type === 'delta') {
                        const chunk: string = event.text ?? '';
                        this.updateTask(localId, (t: BotActiveTask): BotActiveTask => {
                            const updated: BotActiveTask = {
                                id: t.id, kind: t.kind, message: t.message, reply: t.reply + chunk,
                                statusText: '正在回复…', stage: 'writing'
                            };
                            return updated;
                        });
                        this.chatScroll.scrollEdge(Edge.Bottom);
                    } else if (event.type === 'done') {
                        completed = true;
                        const turn: BotTurn = {
                            id: turnId,
                            message: text,
                            reply: event.reply ?? '',
                            status: 'complete',
                            memory_status: 'pending',
                            kind: 'main'
                        };
                        this.turns = this.turns.concat([turn]);

                        if (event.sources !== undefined && event.sources.length > 0) {
                            this.sources = event.sources;
                        }

                        this.flashNotice('后台正在整理记忆');
                    }
                },
                (handle: BotStreamHandle): void => {
                    this.streamHandles.set(localId, handle);
                }
            );
        } catch (error) {
            if (!completed) {
                this.errorText = (error as Error).message;

                if (overrideText === undefined && this.draft.length === 0) {
                    this.draft = text;
                }
            }
        } finally {
            this.streamHandles.delete(localId);
            this.activeTasks = this.activeTasks.filter((t: BotActiveTask): boolean => t.id !== localId);
        }
    }

    private filteredThreads(): BotThread[] {
        const q: string = this.threadFilter.trim().toLowerCase();

        if (q.length === 0) {
            return this.threads;
        }

        return this.threads.filter((t: BotThread): boolean => t.title.toLowerCase().includes(q));
    }

    // ---------- UI 区域 ----------

    @Builder
    private topBar() {
        Row({ space: Space.sm }) {
            Button({ type: ButtonType.Normal }) {
                Image($r('app.media.ic_list'))
                    .width(Size.icon).height(Size.icon)
                    .fillColor($r('app.color.icon_secondary'));
            }
            .width(Size.touchTarget).height(Size.touchTarget)
            .backgroundColor(Color.Transparent)
            .onClick(() => {
                this.showDrawer = !this.showDrawer;

                if (this.showDrawer) {
                    void this.refreshThreads();
                }
            });

            Row({ space: Space.xs }) {
                Text('Nexora Bot')
                    .fontSize(FontSize.title)
                    .fontWeight(FontWeight.Bold)
                    .fontColor($r('app.color.text_primary'));
            }
            .layoutWeight(1).justifyContent(FlexAlign.Center);

            Button({ type: ButtonType.Normal }) {
                Image($r('app.media.ic_book'))
                    .width(Size.icon).height(Size.icon)
                    .fillColor($r('app.color.icon_secondary'));
            }
            .width(Size.touchTarget).height(Size.touchTarget)
            .backgroundColor(Color.Transparent)
            .onClick(() => void this.loadMemories(''));

            Button({ type: ButtonType.Normal }) {
                Image($r('app.media.ic_plus'))
                    .width(Size.icon).height(Size.icon)
                    .fillColor($r('app.color.icon_secondary'));
            }
            .width(Size.touchTarget).height(Size.touchTarget)
            .backgroundColor(Color.Transparent)
            .onClick(() => this.newChat());

            Button({ type: ButtonType.Normal }) {
                Image($r('app.media.ic_back'))
                    .width(Size.icon).height(Size.icon)
                    .fillColor($r('app.color.icon_secondary'));
            }
            .width(Size.touchTarget).height(Size.touchTarget)
            .backgroundColor(Color.Transparent)
            .onClick(() => this.onBack());
        }
        .width('100%').height(50).padding({ left: Space.sm, right: Space.sm });
    }

    @Builder
    private statusPill() {
        if (this.activeTasks.length > 0 || this.statusNotice.length > 0) {
            Row({ space: Space.xs }) {
                if (this.activeTasks.length > 0) {
                    LoadingProgress()
                        .width(Size.iconSmall).height(Size.iconSmall)
                        .color($r('app.color.brand_primary'));
                    Text(this.activeTasks[0].statusText)
                        .fontSize(FontSize.small)
                        .fontColor($r('app.color.text_secondary'));
                }

                if (this.statusNotice.length > 0) {
                    Text(this.statusNotice)
                        .fontSize(FontSize.small)
                        .fontColor($r('app.color.text_brand'));
                }
            }
            .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
            .borderRadius(Radius.full)
            .backgroundColor($r('app.color.brand_soft'));
        }
    }

    @Builder
    private welcomeView() {
        Column({ space: Space.lg }) {
            Column() {
                Image($r('app.media.ic_spark'))
                    .width(48).height(48)
                    .fillColor($r('app.color.brand_primary'));
            }
            .width(80).height(80).borderRadius(Radius.xl)
            .backgroundColor($r('app.color.brand_soft'))
            .justifyContent(FlexAlign.Center);

            Text('今天聊点什么？')
                .fontSize(FontSize.display)
                .fontWeight(FontWeight.Bold)
                .fontColor($r('app.color.text_primary'));

            Text('每条消息都是独立实时链，可随时连发、补充或纠正。')
                .fontSize(FontSize.small)
                .fontColor($r('app.color.text_secondary'))
                .textAlign(TextAlign.Center)
                .padding({ left: Space.lg, right: Space.lg });

            Row({ space: Space.sm }) {
                Button('理一理想法', { type: ButtonType.Normal })
                    .height(38).padding({ left: Space.lg, right: Space.lg }).borderRadius(Radius.full)
                    .fontSize(FontSize.small).fontWeight(FontWeight.Medium)
                    .fontColor($r('app.color.text_brand'))
                    .backgroundColor($r('app.color.brand_soft'))
                    .onClick(() => this.draft = '帮我理一理这个想法：');

                Button('记下待办', { type: ButtonType.Normal })
                    .height(38).padding({ left: Space.lg, right: Space.lg }).borderRadius(Radius.full)
                    .fontSize(FontSize.small).fontWeight(FontWeight.Medium)
                    .fontColor($r('app.color.text_brand'))
                    .backgroundColor($r('app.color.brand_soft'))
                    .onClick(() => this.draft = '请帮我记住这件事：');

                Button('翻看记忆', { type: ButtonType.Normal })
                    .height(38).padding({ left: Space.lg, right: Space.lg }).borderRadius(Radius.full)
                    .fontSize(FontSize.small).fontWeight(FontWeight.Medium)
                    .fontColor($r('app.color.text_brand'))
                    .backgroundColor($r('app.color.brand_soft'))
                    .onClick(() => void this.loadMemories(''));
            }
            .justifyContent(FlexAlign.Center).margin({ top: Space.sm });
        }
        .width('100%').padding({ top: Space.xxxl, bottom: Space.xl })
        .alignItems(HorizontalAlign.Center);
    }

    @Builder
    private exchangeView(message: string, reply: string, streaming: boolean, statusHint: string,
        showActions: boolean, onRegenerate?: () => void) {
        Column({ space: Space.sm }) {
            // 用户消息气泡
            Row() {
                Text(message)
                    .fontSize(FontSize.body)
                    .fontColor($r('app.color.text_inverse'))
                    .backgroundColor($r('app.color.brand_primary'))
                    .padding({ left: Space.md, right: Space.md, top: Space.sm, bottom: Space.sm })
                    .borderRadius({ topLeft: Radius.lg, topRight: Radius.lg, bottomLeft: Radius.lg, bottomRight: Radius.xs })
                    .constraintSize({ maxWidth: '82%' })
                    .copyOption(CopyOptions.LocalDevice);
            }
            .width('100%').justifyContent(FlexAlign.End);

            // Bot 回复气泡
            if (reply.length === 0 && streaming) {
                Row({ space: Space.xs }) {
                    LoadingProgress()
                        .width(Size.iconSmall).height(Size.iconSmall)
                        .color($r('app.color.brand_primary'));
                    Text(statusHint.length > 0 ? statusHint : '正在思考…')
                        .fontSize(FontSize.small)
                        .fontColor($r('app.color.text_secondary'));
                }
                .padding({ left: Space.md, right: Space.md, top: Space.sm, bottom: Space.sm })
                .borderRadius(Radius.lg)
                .backgroundColor($r('app.color.bg_sunken'))
                .alignSelf(ItemAlign.Start);
            } else {
                Column({ space: Space.xs }) {
                    ForEach(splitImBubbles(reply), (part: string) => {
                        Column() {
                            MarkdownView({ source: part });
                        }
                        .padding({ left: Space.md, right: Space.md, top: Space.sm, bottom: Space.sm })
                        .borderRadius(Radius.lg)
                        .backgroundColor($r('app.color.bg_sunken'))
                        .constraintSize({ maxWidth: '90%' })
                        .alignSelf(ItemAlign.Start);
                    }, (part: string, idx: number) => idx + '_' + part.length)

                    if (showActions) {
                        Row({ space: Space.xs }) {
                            Button('复制', { type: ButtonType.Normal })
                                .height(28).padding({ left: Space.sm, right: Space.sm }).borderRadius(Radius.full)
                                .fontSize(FontSize.caption)
                                .fontColor($r('app.color.text_secondary'))
                                .backgroundColor($r('app.color.bg_sunken'))
                                .onClick(() => {
                                    // 复制纯文本到剪贴板
                                    const text: string = reply.replace(/\|\|\|/g, '\n');
                                    // 简化：用系统剪贴板 API
                                });

                            if (onRegenerate !== undefined) {
                                Button('重试', { type: ButtonType.Normal })
                                    .height(28).padding({ left: Space.sm, right: Space.sm }).borderRadius(Radius.full)
                                    .fontSize(FontSize.caption)
                                    .fontColor($r('app.color.text_secondary'))
                                    .backgroundColor($r('app.color.bg_sunken'))
                                    .onClick(() => {
                                        if (onRegenerate !== undefined) {
                                            onRegenerate();
                                        }
                                    });
                            }
                        }
                        .padding({ top: Space.xxs });
                    }
                }
                .width('100%').alignItems(HorizontalAlign.Start);
            }
        }
        .width('100%');
    }

    @Builder
    private composerBar() {
        Column({ space: Space.xs }) {
            TextArea({
                placeholder: this.activeTasks.length > 0 ? '可继续发消息补充或纠正…' : '发消息给 Nexora…',
                text: this.draft
            })
                .maxLength(6000)
                .fontSize(FontSize.body)
                .fontColor($r('app.color.text_primary'))
                .placeholderColor($r('app.color.text_tertiary'))
                .backgroundColor(Color.Transparent)
                .width('100%')
                .constraintSize({ minHeight: 42, maxHeight: 128 })
                .padding({ left: Space.sm, right: Space.sm, top: Space.xs, bottom: 0 })
                .onChange((value: string) => this.draft = value);

            Row({ space: Space.sm }) {
                Button(this.chatStyle === 'im' ? '消息式回复' : '完整回复', { type: ButtonType.Normal })
                    .height(30).padding({ left: Space.md, right: Space.md }).borderRadius(Radius.full)
                    .fontSize(FontSize.caption).fontWeight(FontWeight.Medium)
                    .fontColor(this.chatStyle === 'im' ? $r('app.color.text_brand') : $r('app.color.text_secondary'))
                    .backgroundColor(this.chatStyle === 'im' ? $r('app.color.brand_soft') : $r('app.color.bg_sunken'))
                    .onClick(() => {
                        this.chatStyle = this.chatStyle === 'im' ? 'default' : 'im';
                        const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
                        void PreferencesUtil.saveString(ctx, 'bot_chat_style', this.chatStyle);
                    });

                Blank();

                if (this.activeTasks.length > 0 && this.draft.trim().length === 0) {
                    Button('停止', { type: ButtonType.Normal })
                        .height(Size.sendButton).padding({ left: Space.lg, right: Space.lg }).borderRadius(Radius.full)
                        .fontSize(FontSize.small).fontWeight(FontWeight.Medium)
                        .fontColor($r('app.color.text_danger'))
                        .backgroundColor($r('app.color.bg_danger_soft'))
                        .onClick(() => this.stopActiveTasks());
                } else {
                    Button({ type: ButtonType.Circle }) {
                        Image($r('app.media.ic_send'))
                            .width(Size.icon).height(Size.icon)
                            .fillColor(this.draft.trim().length === 0 ? $r('app.color.text_tertiary') : $r('app.color.text_inverse'));
                    }
                    .width(Size.sendButton).height(Size.sendButton)
                    .backgroundColor(this.draft.trim().length === 0 ? $r('app.color.bg_sunken') : $r('app.color.brand_primary'))
                    .enabled(this.draft.trim().length > 0)
                    .onClick(() => void this.send());
                }
            }
            .width('100%').padding({ left: Space.xs, right: Space.xs, bottom: Space.xxs });
        }
        .width('100%').padding({ left: Space.md, right: Space.md, top: Space.sm, bottom: Space.sm })
        .borderRadius(Radius.xl)
        .backgroundColor($r('app.color.bg_card'))
        .shadow(Shadow.card);
    }

    @Builder
    private chatBody() {
        Column({ space: Space.sm }) {
            this.topBar();
            this.statusPill();

            if (this.errorText.length > 0) {
                Text(this.errorText)
                    .fontSize(FontSize.small)
                    .fontColor($r('app.color.text_danger'))
                    .width('100%').padding(Space.md)
                    .borderRadius(Radius.lg)
                    .backgroundColor($r('app.color.bg_danger_soft'));
            }

            if (this.focusedTurn.length > 0) {
                Button('查看完整对话', { type: ButtonType.Normal })
                    .height(34).padding({ left: Space.md, right: Space.md }).borderRadius(Radius.full)
                    .fontSize(FontSize.small)
                    .fontColor($r('app.color.text_brand'))
                    .backgroundColor($r('app.color.brand_soft'))
                    .alignSelf(ItemAlign.Start)
                    .onClick(() => this.focusedTurn = '');
            }

            Scroll(this.chatScroll) {
                Column({ space: Space.xl }) {
                    if (this.turns.length === 0 && this.activeTasks.length === 0) {
                        this.welcomeView();
                    }

                    ForEach(this.turns, (turn: BotTurn) => {
                        if (this.focusedTurn.length === 0 || this.focusedTurn === turn.id) {
                            this.exchangeView(
                                turn.message,
                                turn.status === 'failed' ? '这条回复未完成。' : turn.reply,
                                false, '', true,
                                () => void this.send(turn.message)
                            );
                        }
                    }, (turn: BotTurn) => turn.id);

                    ForEach(this.activeTasks, (task: BotActiveTask) => {
                        this.exchangeView(task.message, task.reply, true, task.statusText, false);
                    }, (task: BotActiveTask) => task.id);

                    if (this.sources.length > 0) {
                        Column({ space: Space.sm }) {
                            Button('关联了 ' + this.sources.length + ' 条过往回忆 ' + (this.showSources ? '▾' : '›'),
                                { type: ButtonType.Normal })
                                .height(32).padding({ left: Space.md, right: Space.md }).borderRadius(Radius.full)
                                .fontSize(FontSize.caption).fontWeight(FontWeight.Medium)
                                .fontColor($r('app.color.text_brand'))
                                .backgroundColor($r('app.color.brand_soft'))
                                .onClick(() => this.showSources = !this.showSources);

                            if (this.showSources) {
                                ForEach(this.sources, (source: BotMemory) => {
                                    Button({ type: ButtonType.Normal }) {
                                        Row({ space: Space.sm }) {
                                            Image($r('app.media.ic_book'))
                                                .width(Size.iconSmall).height(Size.iconSmall)
                                                .fillColor($r('app.color.icon_secondary'));
                                            Text(source.summary)
                                                .fontSize(FontSize.small)
                                                .fontColor($r('app.color.text_primary'))
                                                .layoutWeight(1)
                                                .maxLines(2)
                                                .textOverflow({ overflow: TextOverflow.Ellipsis });
                                        }
                                        .width('100%');
                                    }
                                    .width('100%').padding(Space.md).borderRadius(Radius.lg)
                                    .backgroundColor($r('app.color.bg_sunken'))
                                    .onClick(() => void this.openThread(source.thread_id, source.turn_id));
                                }, (source: BotMemory) => source.id);
                            }
                        }
                        .width('100%').alignItems(HorizontalAlign.Start);
                    }
                }
                .width('100%').padding({ top: Space.xs, bottom: Space.lg });
            }
            .layoutWeight(1).width('100%').align(Alignment.Top)
            .scrollBar(BarState.Off).edgeEffect(EdgeEffect.Spring);

            if (this.focusedTurn.length === 0) {
                this.composerBar();
            }
        }
        .width('100%').height('100%')
        .padding({ top: Space.sm, left: Space.lg, right: Space.lg, bottom: Space.sm })
        .backgroundColor($r('app.color.bg_page'));
    }

    @Builder
    private drawerPanel() {
        Column({ space: Space.md }) {
            Row({ space: Space.sm }) {
                Text('历史对话')
                    .fontSize(FontSize.title)
                    .fontWeight(FontWeight.Bold)
                    .fontColor($r('app.color.text_primary'));
                Blank();
                Button('新对话', { type: ButtonType.Normal })
                    .height(36).padding({ left: Space.md, right: Space.md }).borderRadius(Radius.full)
                    .fontSize(FontSize.small).fontWeight(FontWeight.Medium)
                    .fontColor($r('app.color.text_brand'))
                    .backgroundColor($r('app.color.brand_soft'))
                    .onClick(() => this.newChat());
            }
            .width('100%');

            TextInput({ placeholder: '筛选历史对话…', text: this.threadFilter })
                .height(40).borderRadius(Radius.lg).padding({ left: Space.md, right: Space.md })
                .fontSize(FontSize.small)
                .backgroundColor($r('app.color.bg_sunken'))
                .fontColor($r('app.color.text_primary'))
                .onChange((val: string) => this.threadFilter = val);

            List({ space: Space.xs }) {
                if (this.filteredThreads().length === 0) {
                    ListItem() {
                        Text('暂无对话记录')
                            .fontSize(FontSize.small)
                            .fontColor($r('app.color.text_tertiary'))
                            .padding(Space.md);
                    }
                }

                ForEach(this.filteredThreads(), (thread: BotThread) => {
                    ListItem() {
                        Column({ space: Space.xs }) {
                            if (this.renamingId === thread.id) {
                                Row({ space: Space.xs }) {
                                    TextInput({ text: this.renameText })
                                        .layoutWeight(1).height(36).borderRadius(Radius.md)
                                        .backgroundColor($r('app.color.bg_card')).fontSize(FontSize.small)
                                        .onChange((v: string) => this.renameText = v);
                                    Button('保存', { type: ButtonType.Normal })
                                        .height(34).padding({ left: Space.sm, right: Space.sm }).borderRadius(Radius.md)
                                        .fontSize(FontSize.caption)
                                        .backgroundColor($r('app.color.brand_primary'))
                                        .fontColor($r('app.color.text_inverse'))
                                        .onClick(() => void this.renameThreadItem(thread.id));
                                }
                            } else {
                                Row({ space: Space.sm }) {
                                    Column({ space: Space.xxs }) {
                                        Text(thread.title)
                                            .maxLines(1)
                                            .textOverflow({ overflow: TextOverflow.Ellipsis })
                                            .fontSize(FontSize.body)
                                            .fontWeight(this.threadId === thread.id ? FontWeight.Bold : FontWeight.Regular)
                                            .fontColor(this.threadId === thread.id
                                                ? $r('app.color.text_brand') : $r('app.color.text_primary'));

                                        if (thread.created_at !== undefined) {
                                            Text(thread.created_at.slice(0, 10))
                                                .fontSize(FontSize.caption)
                                                .fontColor($r('app.color.text_tertiary'));
                                        }
                                    }
                                    .layoutWeight(1).alignItems(HorizontalAlign.Start)
                                    .onClick(() => void this.openThread(thread.id));

                                    Button('改名', { type: ButtonType.Normal })
                                        .height(26).padding({ left: Space.xs, right: Space.xs }).borderRadius(Radius.sm)
                                        .fontSize(FontSize.caption)
                                        .fontColor($r('app.color.text_tertiary'))
                                        .backgroundColor(Color.Transparent)
                                        .onClick(() => {
                                            this.renamingId = thread.id;
                                            this.renameText = thread.title;
                                        });

                                    Button('删', { type: ButtonType.Normal })
                                        .height(26).padding({ left: Space.xs, right: Space.xs }).borderRadius(Radius.sm)
                                        .fontSize(FontSize.caption)
                                        .fontColor($r('app.color.text_danger'))
                                        .backgroundColor(Color.Transparent)
                                        .onClick(() => void this.deleteThreadItem(thread.id));
                                }
                                .width('100%');
                            }
                        }
                        .width('100%').padding({ left: Space.md, right: Space.xs, top: Space.sm, bottom: Space.sm })
                        .borderRadius(Radius.lg)
                        .backgroundColor(this.threadId === thread.id ? $r('app.color.brand_soft') : Color.Transparent);
                    }
                }, (thread: BotThread) => thread.id)
            }
            .layoutWeight(1).width('100%').scrollBar(BarState.Off).edgeEffect(EdgeEffect.Spring);

            Row({ space: Space.sm }) {
                Button('回忆库', { type: ButtonType.Normal })
                    .layoutWeight(1).height(42).borderRadius(Radius.lg)
                    .fontSize(FontSize.small).fontWeight(FontWeight.Medium)
                    .fontColor($r('app.color.text_brand'))
                    .backgroundColor($r('app.color.brand_soft'))
                    .onClick(() => {
                        this.showDrawer = false;
                        void this.loadMemories('');
                    });
            }
            .width('100%');
        }
        .width('100%').height('100%')
        .padding({ top: Space.xl, left: Space.md, right: Space.md, bottom: Space.lg })
        .backgroundColor($r('app.color.bg_page'));
    }

    @Builder
    private memorySheetContent() {
        Column({ space: Space.md }) {
            Text('过往回忆')
                .fontSize(FontSize.titleLarge)
                .fontWeight(FontWeight.Bold)
                .fontColor($r('app.color.text_primary'))
                .width('100%');

            TextInput({ placeholder: '搜索聊过的事、日期或关键词…' })
                .height(40).borderRadius(Radius.lg).padding({ left: Space.md, right: Space.md })
                .fontSize(FontSize.small)
                .backgroundColor($r('app.color.bg_sunken'))
                .fontColor($r('app.color.text_primary'))
                .onChange((val: string) => {
                    if (val.trim().length > 0) {
                        void this.loadMemories(val);
                    }
                });

            if (this.memories.length === 0 && !this.busy) {
                Text('对话结束后，重要信息会自动整理到这里')
                    .fontSize(FontSize.small)
                    .fontColor($r('app.color.text_tertiary'))
                    .width('100%').textAlign(TextAlign.Center)
                    .padding(Space.xl);
            }

            List({ space: Space.sm }) {
                ForEach(this.memories, (memory: BotMemory) => {
                    ListItem() {
                        Column({ space: Space.sm }) {
                            Row({ space: Space.xs }) {
                                if (memory.created_at !== undefined) {
                                    Text(memory.created_at.slice(0, 10))
                                        .fontSize(FontSize.caption)
                                        .fontColor($r('app.color.text_tertiary'));
                                }
                                Blank();
                                Button('删除', { type: ButtonType.Normal })
                                    .height(28).padding({ left: Space.sm, right: Space.sm }).borderRadius(Radius.full)
                                    .fontSize(FontSize.caption)
                                    .fontColor($r('app.color.text_danger'))
                                    .backgroundColor($r('app.color.bg_danger_soft'))
                                    .enabled(!this.busy)
                                    .onClick(() => void this.loadMemories('', memory.id));
                            }
                            .width('100%');

                            Text(memory.summary)
                                .fontSize(FontSize.body)
                                .fontColor($r('app.color.text_primary'))
                                .width('100%');

                            Button('回到原对话', { type: ButtonType.Normal })
                                .height(34).padding({ left: Space.md, right: Space.md }).borderRadius(Radius.full)
                                .fontSize(FontSize.caption).fontWeight(FontWeight.Medium)
                                .fontColor($r('app.color.text_brand'))
                                .backgroundColor($r('app.color.brand_soft'))
                                .enabled(!this.busy)
                                .onClick(() => void this.openThread(memory.thread_id, memory.turn_id));
                        }
                        .width('100%').padding(Space.lg).borderRadius(Radius.lg)
                        .backgroundColor($r('app.color.bg_card'))
                        .shadow(Shadow.card)
                        .alignItems(HorizontalAlign.Start);
                    }
                }, (memory: BotMemory) => memory.id)
            }
            .layoutWeight(1).width('100%').scrollBar(BarState.Off).edgeEffect(EdgeEffect.Spring);
        }
        .width('100%').layoutWeight(1)
        .padding({ top: Space.md, left: Space.lg, right: Space.lg, bottom: Space.lg })
        .backgroundColor($r('app.color.bg_page'));
    }

    build() {
        Stack({ alignContent: Alignment.TopStart }) {
            this.chatBody();

            // 对话列表抽屉层
            if (this.showDrawer) {
                Column()
                    .width('100%').height('100%')
                    .backgroundColor('#52000000')
                    .transition(TransitionEffect.OPACITY)
                    .onClick(() => this.showDrawer = false);

                Column() {
                    this.drawerPanel();
                }
                .width(286).height('100%')
                .transition(TransitionEffect.translate({ x: -286 }));
            }

            // 记忆面板层
            if (this.showMemorySheet) {
                Column()
                    .width('100%').height('100%')
                    .backgroundColor('#52000000')
                    .transition(TransitionEffect.OPACITY)
                    .onClick(() => this.showMemorySheet = false);

                Column() {
                    Column()
                        .width(36).height(4).borderRadius(2)
                        .backgroundColor($r('app.color.divider'))
                        .margin({ top: Space.sm, bottom: Space.xs });

                    this.memorySheetContent();
                }
                .width('100%').height('84%')
                .position({ x: 0, y: '16%' })
                .borderRadius({ topLeft: Radius.xl, topRight: Radius.xl })
                .backgroundColor($r('app.color.bg_page'))
                .clip(true)
                .transition(TransitionEffect.translate({ y: 400 }));
            }
        }
        .width('100%').height('100%');
    }
}