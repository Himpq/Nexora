// BotPage.ets - Bot 聊天覆盖层页面
// 单 thread 模式：自动恢复最近对话，不支持多 thread 切换
// 复用 AppState 登录态 + HttpUtil 全局会话，不自行管理连接

import { common } from '@kit.AbilityKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { promptAction } from '@kit.ArkUI';
import { AppState } from '../../common/AppState';
import { BotApi } from '../../common/BotApi';
import { BotStreamHandle, readBotStream } from '../../common/BotStream';
import { BotActiveTask, BotEvent, BotMemory, BotThread, BotTurn } from '../../common/BotTypes';
import { FontSize, Motion, Radius, Shadow, Size, Space } from '../../common/DesignToken';
import { PreferencesUtil } from '../../common/PreferencesUtil';
import { MarkdownView } from '../chat/MarkdownBlock';

// 将回复按 ||| 分隔符拆分为多个气泡
function splitImBubbles(reply: string): string[] {
    const parts: string[] = reply.split('|||').map((item: string): string => item.trim())
        .filter((item: string): boolean => item.length > 0);

    return parts.length > 0 ? parts : [reply];
}

// 分段气泡的圆角：连续气泡间用小圆角，首尾用大圆角，模拟 IM 聊天效果
function bubbleRadius(index: number, total: number): BorderRadiuses {
    if (total === 1) {
        return { topLeft: Radius.lg, topRight: Radius.lg, bottomLeft: Radius.xs, bottomRight: Radius.lg };
    }

    if (index === 0) {
        return { topLeft: Radius.lg, topRight: Radius.lg, bottomLeft: Radius.xs, bottomRight: Radius.lg };
    }

    if (index === total - 1) {
        return { topLeft: Radius.xs, topRight: Radius.lg, bottomLeft: Radius.lg, bottomRight: Radius.lg };
    }

    return { topLeft: Radius.xs, topRight: Radius.lg, bottomLeft: Radius.xs, bottomRight: Radius.lg };
}

// 复制纯文本到剪贴板
function copyPlainText(text: string): void {
    const data = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, text);
    pasteboard.getSystemPasteboard().setData(data).then((): void => {
        promptAction.showToast({ message: '已复制' });
    });
}

@Component
export struct BotPage {
    app: AppState = AppState.shared;
    onBack: () => void = () => {};

    @State private threadId: string = '';
    @State private draft: string = '';
    @State private chatStyle: string = 'im';
    @State private turns: BotTurn[] = [];
    @State private activeTasks: BotActiveTask[] = [];
    @State private statusNotice: string = '';
    @State private memories: BotMemory[] = [];
    @State private sources: BotMemory[] = [];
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

    // 自动恢复最近对话：加载 thread 列表，打开最近的一个
    private async bootstrap(): Promise<void> {
        try {
            const ctx: common.UIAbilityContext = getContext(this) as common.UIAbilityContext;
            const savedStyle: string = await PreferencesUtil.loadString(ctx, 'bot_chat_style', '');

            if (savedStyle.length > 0) {
                this.chatStyle = savedStyle;
            }

            const threads: BotThread[] = await BotApi.threads();

            // 自动恢复最近的 thread
            if (threads.length > 0) {
                const recent: BotThread = threads[0];
                this.threadId = recent.id;
                this.turns = await BotApi.turns(recent.id);
                this.chatScroll.scrollEdge(Edge.Bottom);
            }
        } catch (error) {
            this.errorText = (error as Error).message;
        }
    }

    // 从记忆面板跳转到原对话
    private async openThread(id: string, turnId: string = ''): Promise<void> {
        this.busy = true;
        this.errorText = '';
        this.abortAllTasks();

        try {
            const turns: BotTurn[] = await BotApi.turns(id);
            this.threadId = id;
            this.turns = turns;
            this.showMemorySheet = false;
            this.chatScroll.scrollEdge(Edge.Bottom);
        } catch (error) {
            this.errorText = (error as Error).message;
        } finally {
            this.busy = false;
        }
    }

    // 中止所有进行中的流
    private abortAllTasks(): void {
        this.streamHandles.forEach((handle: BotStreamHandle): void => handle.abort());
        this.streamHandles.clear();
        this.activeTasks = [];
    }

    // 停止活跃任务，保留已有内容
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

    // 发送消息：支持并行（不阻塞后续发送）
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

    // ---------- UI 区域 ----------

    // 顶部栏：返回 + Bot活动状态 + 记忆
    @Builder
    private topBar() {
        Row({ space: Space.sm }) {
            Button({ type: ButtonType.Normal }) {
                Image($r('app.media.ic_back'))
                    .width(Size.icon).height(Size.icon)
                    .fillColor($r('app.color.icon_secondary'));
            }
            .width(Size.touchTarget).height(Size.touchTarget)
            .backgroundColor(Color.Transparent)
            .onClick(() => this.onBack());

            // Bot 活动状态：无任务时显示标题，有任务时显示状态
            Row({ space: Space.xs }) {
                if (this.activeTasks.length === 0) {
                    Text('Nexora Bot')
                        .fontSize(FontSize.title)
                        .fontWeight(FontWeight.Bold)
                        .fontColor($r('app.color.text_primary'));
                } else if (this.activeTasks.length === 1) {
                    LoadingProgress()
                        .width(Size.iconSmall).height(Size.iconSmall)
                        .color($r('app.color.brand_primary'));
                    Text(this.activeTasks[0].statusText)
                        .fontSize(FontSize.body)
                        .fontColor($r('app.color.text_primary'))
                        .maxLines(1)
                        .textOverflow({ overflow: TextOverflow.Ellipsis });
                } else {
                    // 多任务并行：每个任务一个状态指示
                    ForEach(this.activeTasks, (task: BotActiveTask) => {
                        Row({ space: Space.xxs }) {
                            Circle()
                                .width(6).height(6)
                                .fill(task.stage === 'writing' ? $r('app.color.brand_primary') :
                                    task.stage === 'coordinating' ? $r('app.color.text_brand') :
                                    $r('app.color.text_tertiary'));
                            Text(task.statusText)
                                .fontSize(FontSize.caption)
                                .fontColor($r('app.color.text_secondary'))
                                .maxLines(1)
                                .textOverflow({ overflow: TextOverflow.Ellipsis })
                                .constraintSize({ maxWidth: 80 });
                        }
                    }, (task: BotActiveTask) => task.id);
                }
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
        }
        .width('100%').height(50).padding({ left: Space.sm, right: Space.sm });
    }

    // 状态提示条（临时通知，如"已停止生成"、"后台正在整理记忆"）
    @Builder
    private statusPill() {
        if (this.statusNotice.length > 0) {
            Row() {
                Text(this.statusNotice)
                    .fontSize(FontSize.small)
                    .fontColor($r('app.color.text_brand'));
            }
            .padding({ left: Space.md, right: Space.md, top: Space.xs, bottom: Space.xs })
            .borderRadius(Radius.full)
            .backgroundColor($r('app.color.brand_soft'))
            .transition(TransitionEffect.OPACITY);
        }
    }

    // 欢迎视图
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

    // 单条消息交换视图：用户气泡 + Bot回复气泡
    @Builder
    private exchangeView(message: string, reply: string, streaming: boolean, statusHint: string,
        showActions: boolean, onRegenerate?: () => void) {
        Column({ space: Space.sm }) {
            // 用户消息气泡（右对齐）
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

            // Bot 回复气泡（左对齐）
            if (reply.length === 0 && streaming) {
                // 流式接收中：显示加载指示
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
                // 已有回复内容：分段气泡渲染
                Column({ space: Space.xxs }) {
                    ForEach(splitImBubbles(reply), (part: string, idx: number) => {
                        Column() {
                            MarkdownView({ source: part });
                        }
                        .width('100%')
                        .padding({ left: Space.md, right: Space.md, top: Space.sm, bottom: Space.sm })
                        .borderRadius(bubbleRadius(idx, splitImBubbles(reply).length))
                        .backgroundColor($r('app.color.bg_sunken'))
                        .alignSelf(ItemAlign.Start);
                    }, (part: string, idx: number) => idx + '_' + part.length)

                    // 操作按钮：复制、重试
                    if (showActions) {
                        Row({ space: Space.xs }) {
                            Button('复制', { type: ButtonType.Normal })
                                .height(28).padding({ left: Space.sm, right: Space.sm }).borderRadius(Radius.full)
                                .fontSize(FontSize.caption)
                                .fontColor($r('app.color.text_secondary'))
                                .backgroundColor($r('app.color.bg_sunken'))
                                .onClick(() => copyPlainText(reply.replace(/\|\|\|/g, '\n')));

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

    // 输入栏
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
                .onFocus(() => this.chatScroll.scrollEdge(Edge.Bottom))
                .onChange((value: string) => this.draft = value);

            Row({ space: Space.sm }) {
                // 回复风格切换：消息式（im）vs 完整回复（default）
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

                // 有活跃任务且输入框空时显示停止按钮，否则显示发送按钮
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

    // 聊天主体
    @Builder
    private chatBody() {
        Column() {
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

            Scroll(this.chatScroll) {
                Column({ space: Space.xl }) {
                    if (this.turns.length === 0 && this.activeTasks.length === 0) {
                        this.welcomeView();
                    }

                    ForEach(this.turns, (turn: BotTurn) => {
                        this.exchangeView(
                            turn.message,
                            turn.status === 'failed' ? '这条回复未完成。' : turn.reply,
                            false, '', true,
                            () => void this.send(turn.message)
                        );
                    }, (turn: BotTurn) => turn.id);

                    ForEach(this.activeTasks, (task: BotActiveTask) => {
                        this.exchangeView(task.message, task.reply, true, task.statusText, false);
                    }, (task: BotActiveTask) => task.id);

                    // 关联记忆来源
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

            this.composerBar();
        }
        .width('100%').layoutWeight(1)
        .padding({ top: Space.sm, left: Space.lg, right: Space.lg, bottom: Space.sm })
        .backgroundColor($r('app.color.bg_page'));
    }

    // 记忆面板内容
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
        Column() {
            this.chatBody();

            // 记忆面板覆盖层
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
