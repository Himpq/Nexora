// BotPage.ets - Bot 聊天覆盖层页面
// 单 thread 模式：自动恢复最近对话，不支持多 thread 切换
// 复用 AppState 登录态 + HttpUtil 全局会话，不自行管理连接

import { AppState } from '../../common/AppState';
import { BotDelivery } from '../../common/BotDelivery';
import { BotApi } from '../../common/BotApi';
import { BotStreamHandle, readBotStream } from '../../common/BotStream';
import { BotActiveTask, BotEvent, BotMemory, BotThread, BotTurn, MemoryTab, StructuredMemory, ReminderItem, WatchlistItem } from '../../common/BotTypes';
import { FontSize, Motion, Radius, Shadow, Size, Space } from '../../common/DesignToken';
import { MarkdownView } from '../chat/MarkdownBlock';
import { MemoryList } from './MemoryList';
import { WatchlistList } from './WatchlistList';
import { ReminderList } from './ReminderList';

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

@Component
export struct BotPage {
    app: AppState = AppState.shared;
    @Prop @Watch('onResumeBot') visible: boolean = false;
    @StorageProp('botImePixels') @Watch('onKeyboardFrame') private keyboard: number = 0;

    @StorageProp('botForegroundAt') @Watch('onResumeBot') private foregroundAt: number = 0;
    @State private threadId: string = '';
    @State private draft: string = '';
    @State private turns: BotTurn[] = [];
    @State private activeTasks: BotActiveTask[] = [];
    @State private statusNotice: string = '';
    @State private memories: BotMemory[] = [];
    @State private sources: BotMemory[] = [];
    @Link showMemorySheet: boolean;
    @State private showSources: boolean = false;
    @State private errorText: string = '';
    @State private busy: boolean = false;

    // 阶段E：记忆面板三 tab
    @State private memoryTab: MemoryTab = 'memories';
    @State private structuredMemories: StructuredMemory[] = [];
    @State private reminderItems: ReminderItem[] = [];
    @State private watchlistItems: WatchlistItem[] = [];

    // 阶段E：增量拉取
    private fetchedSeq: number = 0;
    private pollTimer: number = -1;
    private pollGeneration: number = 0;
    private pollError: string = '';

    // 阶段E：未读标记
    @State private unreadCount: number = 0;

    // 阶段E：新消息提示（用户翻历史时不抢滚动位置）
    @State private showNewMessages: boolean = false;

    // 注册后由云端安排主动消息，再次进入不改发送时间。
    private async registerCheckIns(): Promise<void> {

        try {
            await BotApi.registerCheckIns();
        } catch (error) {
            this.errorText = (error as Error).message;
        }
    }

    private chatScroll: Scroller = new Scroller();
    private streamHandles: Map<string, BotStreamHandle> = new Map<string, BotStreamHandle>();
    private deliveries: Map<string, BotDelivery> = new Map<string, BotDelivery>();
    private following: boolean = true;
    private keyboardTimer: number = -1;

    // 键盘过渡只调整当前页面，停止变化后再校正一次滚动位置。
    private onKeyboardFrame(): void {
        clearTimeout(this.keyboardTimer);

        if (this.keyboard > 0 && this.following) {
            this.keyboardTimer = setTimeout((): void => this.followLatest(), 64);
        }
    }

    // 内容高度包含 Markdown 异步排版。用户上翻时不抢滚动位置。
    private followLatest(): void {

        if (this.visible && this.following && !this.showMemorySheet) {
            this.chatScroll.scrollEdge(Edge.Bottom);
        }
    }

    aboutToDisappear(): void {
        this.stopPolling();
        clearTimeout(this.keyboardTimer);
        this.abortAllTasks();
    }

    private taskSeq: number = 0;

    aboutToAppear(): void {
        this.onResumeBot();
        void this.registerCheckIns();
    }

    // 页面隐藏或切到后台时使在途响应失效，避免旧请求写回。
    private stopPolling(): void {
        this.pollGeneration += 1;
        clearTimeout(this.pollTimer);
    }

    private onResumeBot(): void {
        this.stopPolling();

        if (this.visible && this.foregroundAt > 0) {
            void this.pollTurns(this.pollGeneration);
        }
    }

    // 请求完成后再计时，避免网络慢时并发轮询。
    private async pollTurns(generation: number): Promise<void> {

        if (!this.busy && this.activeTasks.length === 0) {
            await this.refreshTurns(generation);
        }

        if (generation === this.pollGeneration) {
            this.pollTimer = setTimeout((): void => {
                void this.pollTurns(generation);
            }, 8000);
        }
    }

    private completedPrefix(turns: BotTurn[]): BotTurn[] {
        // running 轮次完成时序号不变，游标必须停在第一条未完成消息之前。
        const incoming: BotTurn[] = [];

        for (const turn of turns) {

            if (turn.status === 'running') {
                break;
            }

            if (turn.sequence !== undefined) {
                this.fetchedSeq = turn.sequence;
            }

            incoming.push(turn);
        }

        return incoming;
    }

    private async refreshTurns(generation: number): Promise<void> {
        const sequence: number = this.taskSeq;
        const original: string = this.threadId;

        try {
            let target: string = original;

            if (target.length === 0) {
                const threads: BotThread[] = await BotApi.threads();

                if (threads.length === 0) {
                    return;
                }

                target = threads[0].id;
            }

            const isFirstLoad: boolean = original.length === 0;
            const sinceSeq: number = isFirstLoad ? 0 : this.fetchedSeq;
            const newTurns: BotTurn[] = await BotApi.turns(target, sinceSeq);

            // 请求期间用户可能已切换会话或开始发送，不能用旧快照覆盖。
            if (generation !== this.pollGeneration || sequence !== this.taskSeq || original !== this.threadId || this.busy) {
                return;
            }

            if (this.pollError.length > 0 && this.errorText === this.pollError) {
                this.errorText = '';
            }

            this.threadId = target;

            const incoming: BotTurn[] = this.completedPrefix(newTurns);

            if (isFirstLoad) {
                this.following = true;
                this.turns = incoming;
                return;
            }

            if (incoming.length === 0) {
                return;
            }

            const ids: Set<string> = new Set(this.turns.map((item: BotTurn): string => item.id));
            const added: BotTurn[] = incoming.filter((item: BotTurn): boolean => !ids.has(item.id));

            if (added.length > 0) {
                this.turns = this.turns.concat(added);

                if (!this.following) {
                    this.unreadCount += added.length;
                    this.showNewMessages = true;
                }
            }
        } catch (error) {

            if (generation === this.pollGeneration && sequence === this.taskSeq) {
                this.pollError = (error as Error).message;
                this.errorText = this.pollError;
            }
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
            this.fetchedSeq = 0;
            this.turns = this.completedPrefix(turns);
            this.unreadCount = 0;
            this.showNewMessages = false;
            this.showMemorySheet = false;
            this.following = true;
        } catch (error) {
            this.errorText = (error as Error).message;
        } finally {
            this.busy = false;
        }
    }

    // 中止所有进行中的流
    private cancelDeliveries(): void {
        this.deliveries.forEach((delivery: BotDelivery): void => delivery.cancel());
        this.deliveries.clear();
    }

    private abortAllTasks(): void {
        this.cancelDeliveries();
        this.streamHandles.forEach((handle: BotStreamHandle): void => handle.abort());
        this.streamHandles.clear();
        this.activeTasks = [];
    }

    // 停止活跃任务，保留已有内容
    private stopActiveTasks(): void {
        if (this.activeTasks.length === 0) {
            return;
        }

        this.cancelDeliveries();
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
    private async send(): Promise<void> {
        const text: string = this.draft.trim();

        if (text.length === 0) {
            return;
        }

        this.draft = '';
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
        this.following = true;
        this.activeTasks = this.activeTasks.concat([initialTask]);
        let result: BotEvent | undefined = undefined;
        const publish = (reply: string): void => {
            this.updateTask(localId, (task: BotActiveTask): BotActiveTask => {
                const updated: BotActiveTask = {
                    id: task.id, kind: task.kind, message: task.message, reply: reply,
                    statusText: '正在回复…', stage: 'writing'
                };
                return updated;
            });
        };
        const delivery = new BotDelivery(publish);
        this.deliveries.set(localId, delivery);

        let turnId: string = '';
        let completed: boolean = false;

        try {
            await readBotStream(
                this.threadId,
                text,
                'main',
                'im',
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
                        delivery.append(event.text ?? '');
                    } else if (event.type === 'done') {
                        completed = true;
                        result = event;
                    }
                },
                (handle: BotStreamHandle): void => {
                    this.streamHandles.set(localId, handle);
                }
            );
            this.streamHandles.delete(localId);
            const finalEvent = result as BotEvent | undefined;

            if (finalEvent === undefined || !this.deliveries.has(localId)) {
                return;
            }

            const reply: string = finalEvent.reply ?? '';

            await delivery.finish(reply);

            if (!this.deliveries.has(localId)) {
                return;
            }

            const turn: BotTurn = {
                id: turnId, message: text, reply: reply, status: 'complete',
                memory_status: 'pending', kind: 'main'
            };
            this.turns = this.turns.concat([turn]);

            if (finalEvent.sources !== undefined && finalEvent.sources.length > 0) {
                this.sources = finalEvent.sources;
            }

            this.flashNotice('后台正在整理记忆');
        } catch (error) {
            if (!completed) {
                this.errorText = (error as Error).message;

                if (this.draft.length === 0) {
                    this.draft = text;
                }
            }
        } finally {
            delivery.cancel();
            this.deliveries.delete(localId);
            this.streamHandles.delete(localId);
            this.activeTasks = this.activeTasks.filter((t: BotActiveTask): boolean => t.id !== localId);
        }
    }

    // 打开记忆面板，加载当前 tab 的数据
    private async openMemoryPanel(): Promise<void> {
        this.getUIContext().getFocusController().clearFocus();
        this.showMemorySheet = true;
        await this.loadMemoryTabData();
    }

    // 加载当前 tab 对应的数据
    private async loadMemoryTabData(): Promise<void> {
        this.busy = true;
        this.errorText = '';

        try {
            if (this.memoryTab === 'memories') {
                this.structuredMemories = await BotApi.structuredMemories();
            } else if (this.memoryTab === 'watchlist') {
                this.watchlistItems = await BotApi.watchlist();
            } else if (this.memoryTab === 'reminders') {
                this.reminderItems = await BotApi.reminders();
            }
        } catch (error) {
            this.errorText = (error as Error).message;
        } finally {
            this.busy = false;
        }
    }

    // 删除结构化记忆后刷新列表
    private async deleteStructuredMemory(id: string): Promise<void> {
        this.busy = true;
        this.errorText = '';

        try {
            await BotApi.deleteStructuredMemory(id);
            this.structuredMemories = await BotApi.structuredMemories();
        } catch (error) {
            this.errorText = (error as Error).message;
        } finally {
            this.busy = false;
        }
    }

    // 取消提醒后刷新列表
    private async cancelReminder(id: string): Promise<void> {
        this.busy = true;
        this.errorText = '';

        try {
            await BotApi.cancelReminder(id);
            this.reminderItems = await BotApi.reminders();
        } catch (error) {
            this.errorText = (error as Error).message;
        } finally {
            this.busy = false;
        }
    }

    // 取消关注后刷新列表
    private async cancelWatchlist(id: string): Promise<void> {
        this.busy = true;
        this.errorText = '';

        try {
            await BotApi.cancelWatchlist(id);
            this.watchlistItems = await BotApi.watchlist();
        } catch (error) {
            this.errorText = (error as Error).message;
        } finally {
            this.busy = false;
        }
    }

    // 点击"有新消息"按钮：滚动到底部并清除未读
    private jumpToNewMessages(): void {
        this.following = true;
        this.unreadCount = 0;
        this.showNewMessages = false;
        this.followLatest();
    }

    // ---------- UI 区域 ----------

    // 顶部栏：返回 + Bot活动状态 + 记忆（带未读标记）
    @Builder
    private topBar() {
        Row({ space: Space.sm }) {
            Blank().width(Size.touchTarget);

            // Bot 活动状态：无任务时显示标题，有任务时显示状态
            Row({ space: Space.xs }) {
                if (this.activeTasks.length === 0) {
                    Text('Nexora Bot')
                        .fontSize(FontSize.title)
                        .fontWeight(FontWeight.Bold)
                        .fontColor($r('app.color.text_primary'));

                    // 未读标记：有未读消息时在标题旁显示红点
                    if (this.unreadCount > 0) {
                        Text(this.unreadCount > 99 ? '99+' : this.unreadCount.toString())
                            .fontSize(FontSize.caption)
                            .fontColor($r('app.color.text_inverse'))
                            .padding({ left: Space.xs, right: Space.xs, top: 1, bottom: 1 })
                            .borderRadius(Radius.full)
                            .backgroundColor($r('app.color.text_danger'));
                    }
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
            .onClick(() => void this.openMemoryPanel());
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
            .transition(TransitionEffect.OPACITY.animation({ duration: Motion.durationFast, curve: Motion.easeOut }));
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
                    .onClick(() => void this.openMemoryPanel());
            }
            .justifyContent(FlexAlign.Center).margin({ top: Space.sm });
        }
        .width('100%').padding({ top: Space.xxxl, bottom: Space.xl })
        .alignItems(HorizontalAlign.Center);
    }

    // 单条消息交换视图：用户气泡 + Bot回复气泡
    @Builder
    private exchangeView(message: string, reply: string, streaming: boolean, statusHint: string) {
        Column({ space: Space.sm }) {
            // 用户消息气泡（右对齐）
            if (message.length > 0) {
                Row() {
                    Text(message)
                        .fontSize(FontSize.body)
                        .fontColor($r('app.color.text_inverse'))
                        .backgroundColor($r('app.color.brand_primary'))
                        .padding({ left: Space.md, right: Space.md, top: Space.sm, bottom: Space.sm })
                        .borderRadius({ topLeft: Radius.lg, topRight: Radius.lg, bottomLeft: Radius.lg, bottomRight: Radius.xs })
                        .constraintSize({ maxWidth: '82%' });
                }
                .width('100%').justifyContent(FlexAlign.End);
            }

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
                }
                .width('100%').alignItems(HorizontalAlign.Start);
            }
        }
        .width('100%');
    }

    // 输入栏
    @Builder
    private composerBar() {
        Row({ space: Space.sm }) {
            TextArea({
                placeholder: this.activeTasks.length > 0 ? '可继续发消息补充或纠正…' : '发消息给 Nexora…',
                text: this.draft
            })
                .maxLength(6000)
                .fontSize(FontSize.body)
                .fontColor($r('app.color.text_primary'))
                .placeholderColor($r('app.color.text_tertiary'))
                .backgroundColor(Color.Transparent)
                .layoutWeight(1)
                .constraintSize({ minHeight: 42, maxHeight: 128 })
                .padding({ left: Space.sm, right: Space.sm, top: Space.sm, bottom: Space.sm })
                .onChange((value: string) => this.draft = value);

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
                            false, ''
                        );
                    }, (turn: BotTurn) => turn.id);

                    ForEach(this.activeTasks, (task: BotActiveTask) => {
                        this.exchangeView(task.message, task.reply, true, task.statusText);
                    }, (task: BotActiveTask) => task.id + ':' + task.statusText + ':' + task.reply.length);

                    // 关联记忆来源
                    if (this.sources.length > 0) {
                        Column({ space: Space.sm }) {
                            Button('关联了 ' + this.sources.length + ' 条过往回忆 ' + (this.showSources ? '▾' : '›'),
                                { type: ButtonType.Normal })
                                .height(32).padding({ left: Space.md, right: Space.md }).borderRadius(Radius.full)
                                .fontSize(FontSize.caption).fontWeight(FontWeight.Medium)
                                .fontColor($r('app.color.text_brand'))
                                .backgroundColor($r('app.color.brand_soft'))
                                .onClick(() => {
                                    animateTo({ duration: Motion.durationBase, curve: Motion.easeOut }, () => {
                                        this.showSources = !this.showSources;
                                    });
                                });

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
                .width('100%').padding({ top: Space.xs, bottom: Space.lg })
                // 滚动只改变位置。仅在消息排版改变内容高度时跟随。
                .onAreaChange((previous: Area, current: Area) => {

                    if (previous.height !== current.height) {
                        this.followLatest();
                    }
                });
            }
            .layoutWeight(1).width('100%').align(Alignment.Top)
            .scrollBar(BarState.Off).edgeEffect(EdgeEffect.Spring)
            .onTouch((event: TouchEvent) => {

                if (event.type === TouchType.Move && this.following) {
                    clearTimeout(this.keyboardTimer);
                    this.following = false;
                }
            })
            .onScrollStop(() => {
                this.following = this.chatScroll.isAtEnd();

                // 用户滚到底部时清除未读标记
                if (this.following) {
                    this.unreadCount = 0;
                    this.showNewMessages = false;
                }
            });

            // 新消息提示入口：用户翻历史时，底部显示"有新消息"按钮
            if (this.showNewMessages) {
                Button(this.unreadCount > 0 ? this.unreadCount + ' 条新消息 ↓' : '新消息 ↓',
                    { type: ButtonType.Normal })
                    .height(36)
                    .padding({ left: Space.lg, right: Space.lg })
                    .borderRadius(Radius.full)
                    .fontSize(FontSize.small)
                    .fontWeight(FontWeight.Medium)
                    .fontColor($r('app.color.text_inverse'))
                    .backgroundColor($r('app.color.brand_primary'))
                    .shadow(Shadow.card)
                    .onClick(() => this.jumpToNewMessages())
                    .transition(TransitionEffect.OPACITY.animation({ duration: Motion.durationFast, curve: Motion.easeOut }));
            }

            this.composerBar();
        }
        .width('100%').layoutWeight(1)
        .padding({ top: Space.sm, left: Space.lg, right: Space.lg, bottom: Space.sm })
        .backgroundColor($r('app.color.bg_page'));
    }

    // 记忆面板 tab 栏
    @Builder
    private memoryTabBar() {
        Row({ space: Space.sm }) {
            ForEach([
                { tab: 'memories', label: '记忆' },
                { tab: 'watchlist', label: '关注' },
                { tab: 'reminders', label: '待办' }
            ], (item: Record<string, string>) => {
                Button(item['label'], { type: ButtonType.Normal })
                    .height(36)
                    .padding({ left: Space.lg, right: Space.lg })
                    .borderRadius(Radius.full)
                    .fontSize(FontSize.small)
                    .fontWeight(this.memoryTab === item['tab'] ? FontWeight.Bold : FontWeight.Normal)
                    .fontColor(this.memoryTab === item['tab'] ? $r('app.color.text_inverse') : $r('app.color.text_secondary'))
                    .backgroundColor(this.memoryTab === item['tab'] ? $r('app.color.brand_primary') : $r('app.color.bg_sunken'))
                    .onClick(() => {
                        this.memoryTab = item['tab'] as MemoryTab;
                        void this.loadMemoryTabData();
                    });
            }, (item: Record<string, string>) => item['tab']);
        }
        .width('100%')
        .justifyContent(FlexAlign.Center)
        .padding({ top: Space.sm, bottom: Space.sm });
    }

    // 记忆面板内容
    @Builder
    private memorySheetContent() {
        Column({ space: Space.md }) {
            this.memoryTabBar();

            if (this.memoryTab === 'memories') {
                MemoryList({
                    memories: this.structuredMemories,
                    busy: this.busy,
                    onDelete: (id: string) => void this.deleteStructuredMemory(id),
                    onOpenSource: (threadId: string, turnId: string) => void this.openThread(threadId, turnId)
                });
            } else if (this.memoryTab === 'watchlist') {
                WatchlistList({
                    items: this.watchlistItems,
                    busy: this.busy,
                    onCancel: (id: string) => void this.cancelWatchlist(id)
                });
            } else if (this.memoryTab === 'reminders') {
                ReminderList({
                    items: this.reminderItems,
                    busy: this.busy,
                    onCancel: (id: string) => void this.cancelReminder(id)
                });
            }
        }
        .width('100%').layoutWeight(1)
        .padding({ top: Space.md, left: Space.lg, right: Space.lg, bottom: Space.lg })
        .backgroundColor($r('app.color.bg_page'));
    }

    build() {
        Stack({ alignContent: Alignment.Bottom }) {
            Column() {
                this.chatBody();
            }
            .width('100%').height('100%');

            // 记忆面板覆盖层
            if (this.showMemorySheet) {
                Column()
                    .width('100%').height('100%')
                    .backgroundColor('#52000000')
                    .transition(TransitionEffect.OPACITY.animation({ duration: Motion.durationFast, curve: Motion.easeOut }))
                    .onClick(() => this.showMemorySheet = false);

                Column() {
                    Column()
                        .width(36).height(4).borderRadius(2)
                        .backgroundColor($r('app.color.divider'))
                        .margin({ top: Space.sm, bottom: Space.xs });

                    this.memorySheetContent();
                }
                .width('100%').height('84%')
                .borderRadius({ topLeft: Radius.xl, topRight: Radius.xl })
                .backgroundColor($r('app.color.bg_page'))
                .clip(true)
                .transition(TransitionEffect.translate({ y: '100%' })
                    .animation({ duration: Motion.durationBase, curve: Motion.easeOut }));
            }
        }
        .width('100%').height('100%')
        .padding({ bottom: this.keyboard + 'px' })
        .clip(true).backgroundColor($r('app.color.bg_page'));
    }
}
