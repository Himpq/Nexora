import common from '@ohos.app.ability.common';
import { BotApi } from '../common/BotApi';
import { BotPrefs } from '../common/BotPrefs';
import { BotStreamHandle } from '../common/BotStream';
import { BotTheme } from '../common/BotTheme';
import { ActiveTask, BotEvent, BotMemory, BotThread, BotTurn } from '../common/BotTypes';
import { BotComposer, BotExchange, BotWelcome } from '../components/BotChatView';
import { BotIconButton, BotTopStatusPill } from '../components/BotChrome';
import { BotLogin } from '../components/BotLogin';
import { BotMemoryList } from '../components/BotMemoryList';

@Entry
@Component
struct Index {
    private api: BotApi = new BotApi();
    private prefs: BotPrefs = new BotPrefs();
    private chatScroll: Scroller = new Scroller();
    private streamHandles: Map<string, BotStreamHandle> = new Map<string, BotStreamHandle>();
    private taskSeq: number = 0;

    @State private initializing: boolean = true;
    @State private username: string = '';
    @State private server: string = '';
    @State private loggedIn: boolean = false;
    @State private busy: boolean = false;
    @State private errorText: string = '';

    @State private showDrawer: boolean = false;
    @State private showMemorySheet: boolean = false;
    @State private showAccountSheet: boolean = false;
    @State private showSources: boolean = false;

    @State private threadId: string = '';
    @State private focusedTurn: string = '';
    @State private draft: string = '';
    @State private chatStyle: string = 'im';

    @State private threads: BotThread[] = [];
    @State private threadFilter: string = '';
    @State private renamingId: string = '';
    @State private renameText: string = '';

    @State private turns: BotTurn[] = [];
    @State private activeTasks: ActiveTask[] = [];
    @State private statusNotice: string = '';
    @State private memories: BotMemory[] = [];
    @State private sources: BotMemory[] = [];

    aboutToAppear(): void {
        void this.bootstrap();
    }

    private async bootstrap(): Promise<void> {
        try {
            const context = getContext(this) as common.UIAbilityContext;
            await this.prefs.init(context);
            const saved = await this.prefs.load();
            this.chatStyle = saved.style;

            if (saved.cookie.length > 0 && saved.username.length > 0) {
                this.api.restore(saved.server, saved.cookie);
                this.threads = await this.api.threads();
                this.server = saved.server;
                this.username = saved.username;
                this.loggedIn = true;
            }
        } catch (error) {
            this.api.logout();
            await this.prefs.clearSession();
        } finally {
            this.initializing = false;
        }
    }

    private async login(server: string, username: string, password: string): Promise<void> {
        this.busy = true;
        this.errorText = '';

        try {
            await this.api.login(server, username, password);
            this.threads = await this.api.threads();
            this.username = username;
            this.server = this.api.getBaseUrl();
            await this.prefs.saveSession(this.server, username, this.api.getCookie());
            this.loggedIn = true;
        } catch (error) {
            this.errorText = (error as Error).message;
        } finally {
            this.busy = false;
        }
    }

    private async logout(): Promise<void> {
        this.abortAllTasks();
        this.api.logout();
        await this.prefs.clearSession();
        this.newChat();
        this.username = '';
        this.server = '';
        this.threads = [];
        this.memories = [];
        this.showAccountSheet = false;
        this.showDrawer = false;
        this.loggedIn = false;
    }

    private abortAllTasks(): void {
        this.streamHandles.forEach((handle: BotStreamHandle) => handle.abort());
        this.streamHandles.clear();
        this.activeTasks = [];
    }

    private stopActiveTasks(): void {
        if (this.activeTasks.length === 0) {
            return;
        }

        const preserved: BotTurn[] = [];

        for (const task of this.activeTasks) {
            const handle = this.streamHandles.get(task.id);

            if (handle !== undefined) {
                handle.abort();
                this.streamHandles.delete(task.id);
            }

            if (task.reply.trim().length > 0) {
                preserved.push({
                    id: `stopped_${task.id}`,
                    message: task.message,
                    reply: task.reply,
                    status: 'complete',
                    memory_status: 'skipped',
                    kind: 'main'
                });
            }
        }

        if (preserved.length > 0) {
            this.turns = [...this.turns, ...preserved];
        }

        this.activeTasks = [];
        this.flashNotice('已停止生成');
    }

    private flashNotice(text: string): void {
        this.statusNotice = text;
        setTimeout(() => {
            if (this.statusNotice === text) {
                this.statusNotice = '';
            }
        }, 2800);
    }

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
            this.threads = await this.api.threads();
        } catch (error) {
            this.errorText = (error as Error).message;
        }
    }

    private async openThread(id: string, turnId: string = ''): Promise<void> {
        this.busy = true;
        this.errorText = '';
        this.abortAllTasks();

        try {
            const turns = await this.api.turns(id);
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
        const title = this.renameText.trim();

        if (title.length === 0) {
            return;
        }

        try {
            await this.api.renameThread(id, title);
            this.renamingId = '';
            await this.refreshThreads();
        } catch (error) {
            this.errorText = (error as Error).message;
        }
    }

    private async deleteThreadItem(id: string): Promise<void> {
        try {
            await this.api.deleteThread(id);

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
                await this.api.deleteMemory(deleteId);
            }

            this.memories = await this.api.memories(query);
        } catch (error) {
            this.errorText = (error as Error).message;
        } finally {
            this.busy = false;
        }
    }

    private updateTask(taskId: string, updater: (task: ActiveTask) => ActiveTask): void {
        this.activeTasks = this.activeTasks.map((t: ActiveTask): ActiveTask => t.id === taskId ? updater(t) : t);
    }

    private async send(overrideText?: string): Promise<void> {
        const text = (overrideText ?? this.draft).trim();

        if (text.length === 0) {
            return;
        }

        if (overrideText === undefined) {
            this.draft = '';
        }

        this.errorText = '';
        this.taskSeq += 1;
        const localId = `task_${this.taskSeq}`;
        const hasPeers = this.activeTasks.length > 0;
        const initialTask: ActiveTask = {
            id: localId,
            kind: 'main',
            message: text,
            reply: '',
            statusText: hasPeers ? '正结合上一条内容协同处理…' : '正在连接…',
            stage: hasPeers ? 'coordinating' : 'thinking'
        };
        this.activeTasks = [...this.activeTasks, initialTask];
        this.chatScroll.scrollEdge(Edge.Bottom);
        let turnId = '';
        let completed = false;

        try {
            await this.api.send(
                this.threadId,
                text,
                'main',
                this.chatStyle,
                (event: BotEvent) => {
                    if (event.type === 'start') {
                        if (this.threadId.length === 0) {
                            this.threadId = event.thread_id ?? '';
                            void this.refreshThreads();
                        }

                        turnId = event.turn_id ?? '';
                    } else if (event.type === 'status') {
                        const nextText = event.text ?? '处理中…';
                        const nextStage = event.stage ?? 'thinking';
                        this.updateTask(localId, (t: ActiveTask): ActiveTask => ({
                            id: t.id, kind: t.kind, message: t.message, reply: t.reply,
                            statusText: nextText, stage: nextStage
                        }));
                    } else if (event.type === 'delta') {
                        const chunk = event.text ?? '';
                        this.updateTask(localId, (t: ActiveTask): ActiveTask => ({
                            id: t.id, kind: t.kind, message: t.message, reply: t.reply + chunk,
                            statusText: '正在回复…', stage: 'writing'
                        }));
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
                        this.turns = [...this.turns, turn];

                        if (event.sources !== undefined && event.sources.length > 0) {
                            this.sources = event.sources;
                        }

                        this.flashNotice('后台正在整理记忆');
                    }
                },
                (handle: BotStreamHandle) => {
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
            this.activeTasks = this.activeTasks.filter((t: ActiveTask): boolean => t.id !== localId);
        }
    }

    private filteredThreads(): BotThread[] {
        const q = this.threadFilter.trim().toLowerCase();

        if (q.length === 0) {
            return this.threads;
        }

        return this.threads.filter((t: BotThread): boolean => t.title.toLowerCase().includes(q));
    }

    @Builder
    private drawerPanel() {
        Column({ space: 12 }) {
            Row({ space: 10 }) {
                Text('历史对话').fontSize(20).fontWeight(FontWeight.Bold).fontColor(BotTheme.ink);
                Blank();
                Button('新对话', { type: ButtonType.Normal })
                    .height(36).padding({ left: 14, right: 14 }).borderRadius(18)
                    .fontSize(13).fontWeight(FontWeight.Medium)
                    .fontColor(BotTheme.onPrimaryContainer).backgroundColor(BotTheme.primaryContainer)
                    .onClick(() => this.newChat());
            }
            .width('100%');

            TextInput({ placeholder: '筛选历史对话…', text: this.threadFilter })
                .height(40).borderRadius(20).padding({ left: 14, right: 14 })
                .fontSize(13).backgroundColor(BotTheme.surfaceContainer).fontColor(BotTheme.ink)
                .onChange((val: string) => this.threadFilter = val);

            List({ space: 6 }) {
                if (this.filteredThreads().length === 0) {
                    ListItem() {
                        Text('暂无对话记录').fontSize(13).fontColor(BotTheme.muted).padding(12);
                    }
                }

                ForEach(this.filteredThreads(), (thread: BotThread) => {
                    ListItem() {
                        Column({ space: 6 }) {
                            if (this.renamingId === thread.id) {
                                Row({ space: 6 }) {
                                    TextInput({ text: this.renameText })
                                        .layoutWeight(1).height(36).borderRadius(12)
                                        .backgroundColor(BotTheme.card).fontSize(13)
                                        .onChange((v: string) => this.renameText = v);
                                    Button('保存', { type: ButtonType.Normal })
                                        .height(34).padding({ left: 10, right: 10 }).borderRadius(12)
                                        .fontSize(12).backgroundColor(BotTheme.primary).fontColor(BotTheme.onPrimary)
                                        .onClick(() => void this.renameThreadItem(thread.id));
                                }
                            } else {
                                Row({ space: 8 }) {
                                    Column({ space: 2 }) {
                                        Text(thread.title).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                                            .fontSize(14).fontWeight(this.threadId === thread.id ? FontWeight.Bold : FontWeight.Normal)
                                            .fontColor(this.threadId === thread.id ? BotTheme.onPrimaryContainer : BotTheme.ink);

                                        if (thread.created_at !== undefined) {
                                            Text(thread.created_at.slice(0, 10)).fontSize(11).fontColor(BotTheme.muted);
                                        }
                                    }
                                    .layoutWeight(1).alignItems(HorizontalAlign.Start)
                                    .onClick(() => void this.openThread(thread.id));

                                    Button('改名', { type: ButtonType.Normal })
                                        .height(26).padding({ left: 8, right: 8 }).borderRadius(10)
                                        .fontSize(11).fontColor(BotTheme.muted).backgroundColor(Color.Transparent)
                                        .onClick(() => {
                                            this.renamingId = thread.id;
                                            this.renameText = thread.title;
                                        });

                                    Button('删', { type: ButtonType.Normal })
                                        .height(26).padding({ left: 8, right: 8 }).borderRadius(10)
                                        .fontSize(11).fontColor(BotTheme.error).backgroundColor(Color.Transparent)
                                        .onClick(() => void this.deleteThreadItem(thread.id));
                                }
                                .width('100%');
                            }
                        }
                        .width('100%').padding({ left: 12, right: 8, top: 10, bottom: 10 })
                        .borderRadius(16)
                        .backgroundColor(this.threadId === thread.id ? BotTheme.primaryContainer : Color.Transparent);
                    }
                }, (thread: BotThread) => thread.id)
            }
            .layoutWeight(1).width('100%').scrollBar(BarState.Off).edgeEffect(EdgeEffect.Spring);

            Row({ space: 8 }) {
                Button('回忆库', { type: ButtonType.Normal })
                    .layoutWeight(1).height(42).borderRadius(16)
                    .fontSize(13).fontWeight(FontWeight.Medium)
                    .fontColor(BotTheme.onSecondaryContainer).backgroundColor(BotTheme.secondaryContainer)
                    .onClick(() => {
                        this.showDrawer = false;
                        void this.loadMemories('');
                    });

                Button(this.username.length > 0 ? this.username : '账号', { type: ButtonType.Normal })
                    .layoutWeight(1).height(42).borderRadius(16)
                    .fontSize(13).fontWeight(FontWeight.Medium)
                    .fontColor(BotTheme.ink).backgroundColor(BotTheme.surfaceContainer)
                    .onClick(() => {
                        this.showDrawer = false;
                        this.showAccountSheet = true;
                    });
            }
            .width('100%');
        }
        .width('100%').height('100%').padding({ top: 18, left: 14, right: 14, bottom: 16 })
        .backgroundColor(BotTheme.surfaceLow);
    }

    @Builder
    private memorySheetContent() {
        Column({ space: 12 }) {
            Text('过往回忆').fontSize(22).fontWeight(FontWeight.Bold).fontColor(BotTheme.ink).width('100%');
            BotMemoryList({
                memories: this.memories,
                busy: this.busy,
                onSearch: (query: string) => void this.loadMemories(query),
                onOpen: (memory: BotMemory) => void this.openThread(memory.thread_id, memory.turn_id),
                onDelete: (id: string, query: string) => void this.loadMemories(query, id)
            });
        }
        .width('100%').layoutWeight(1).padding({ top: 12, left: 16, right: 16, bottom: 16 })
        .backgroundColor(BotTheme.surface);
    }

    @Builder
    private accountSheetContent() {
        Column({ space: 16 }) {
            Text('账号与偏好').fontSize(22).fontWeight(FontWeight.Bold).fontColor(BotTheme.ink).width('100%');

            Column({ space: 6 }) {
                Text(this.username).fontSize(17).fontWeight(FontWeight.Bold).fontColor(BotTheme.ink);
                Text(this.server).fontSize(13).fontColor(BotTheme.muted);
            }
            .width('100%').padding(16).borderRadius(20).backgroundColor(BotTheme.surfaceContainer)
            .alignItems(HorizontalAlign.Start);

            Column({ space: 10 }) {
                Text('默认回复风格').fontSize(14).fontWeight(FontWeight.Medium).fontColor(BotTheme.ink);
                Row({ space: 8 }) {
                    Button('消息式多气泡', { type: ButtonType.Normal })
                        .layoutWeight(1).height(40).borderRadius(20).fontSize(13)
                        .fontColor(this.chatStyle === 'im' ? BotTheme.onPrimaryContainer : BotTheme.muted)
                        .backgroundColor(this.chatStyle === 'im' ? BotTheme.primaryContainer : BotTheme.surfaceLow)
                        .onClick(() => {
                            this.chatStyle = 'im';
                            void this.prefs.saveStyle('im');
                        });
                    Button('完整长文', { type: ButtonType.Normal })
                        .layoutWeight(1).height(40).borderRadius(20).fontSize(13)
                        .fontColor(this.chatStyle === 'default' ? BotTheme.onPrimaryContainer : BotTheme.muted)
                        .backgroundColor(this.chatStyle === 'default' ? BotTheme.primaryContainer : BotTheme.surfaceLow)
                        .onClick(() => {
                            this.chatStyle = 'default';
                            void this.prefs.saveStyle('default');
                        });
                }
            }
            .width('100%').padding(16).borderRadius(20).backgroundColor(BotTheme.surfaceContainer)
            .alignItems(HorizontalAlign.Start);

            Button('退出登录', { type: ButtonType.Normal })
                .width('100%').height(46).borderRadius(23)
                .fontColor(BotTheme.error).backgroundColor(BotTheme.errorContainer)
                .onClick(() => void this.logout());
        }
        .width('100%').padding({ top: 12, left: 16, right: 16, bottom: 24 })
        .backgroundColor(BotTheme.surface);
    }

    @Builder
    private topBar() {
        Column({ space: 6 }) {
            Row({ space: 8 }) {
                BotIconButton({
                    iconName: 'wap-nav',
                    label: '历史对话',
                    active: this.showDrawer,
                    available: true,
                    action: () => {
                        this.showDrawer = !this.showDrawer;

                        if (this.showDrawer) {
                            void this.refreshThreads();
                        }
                    }
                });

                Row({ space: 6 }) {
                    Image($r('app.media.bot_orbit')).width(20).height(20).draggable(false);
                    Text('Nexora Bot').fontSize(17).fontWeight(FontWeight.Bold).fontColor(BotTheme.ink);
                }
                .layoutWeight(1).justifyContent(FlexAlign.Center)
                .onClick(() => this.showAccountSheet = true);

                BotIconButton({
                    iconName: 'bookmark-o',
                    label: '回忆库',
                    available: !this.busy,
                    action: () => void this.loadMemories('')
                });

                BotIconButton({
                    iconName: 'plus',
                    label: '新对话',
                    available: true,
                    action: () => this.newChat()
                });
            }
            .width('100%').height(46);

            BotTopStatusPill({ tasks: this.activeTasks, notice: this.statusNotice });
        }
        .width('100%').alignItems(HorizontalAlign.Center);
    }

    @Builder
    private chatBody() {
        Column({ space: 10 }) {
            this.topBar();

            if (this.errorText.length > 0) {
                Text(this.errorText).fontColor(BotTheme.error).fontSize(13).lineHeight(19)
                    .width('100%').padding(12).borderRadius(16).backgroundColor(BotTheme.errorContainer);
            }

            if (this.focusedTurn.length > 0) {
                Button('查看完整对话', { type: ButtonType.Normal })
                    .height(34).padding({ left: 14, right: 14 }).borderRadius(17)
                    .fontSize(13).backgroundColor(BotTheme.secondaryContainer).fontColor(BotTheme.onSecondaryContainer)
                    .alignSelf(ItemAlign.Start).onClick(() => this.focusedTurn = '');
            }

            Scroll(this.chatScroll) {
                Column({ space: 20 }) {
                    if (this.turns.length === 0 && this.activeTasks.length === 0) {
                        BotWelcome({
                            onPick: (value: string) => this.draft = value,
                            onMemory: () => void this.loadMemories('')
                        });
                    }

                    ForEach(this.turns, (turn: BotTurn) => {
                        if (this.focusedTurn.length === 0 || this.focusedTurn === turn.id) {
                            BotExchange({
                                message: turn.message,
                                reply: turn.status === 'failed' ? '这条回复未完成。' : turn.reply,
                                streaming: false,
                                onRegenerate: () => void this.send(turn.message)
                            });
                        }
                    }, (turn: BotTurn) => turn.id);

                    ForEach(this.activeTasks, (task: ActiveTask) => {
                        BotExchange({
                            message: task.message,
                            reply: task.reply,
                            streaming: true,
                            statusHint: task.statusText
                        });
                    }, (task: ActiveTask) => task.id);

                    if (this.sources.length > 0) {
                        Column({ space: 8 }) {
                            Button(`关联了 ${this.sources.length} 条过往回忆 ${this.showSources ? '▾' : '›'}`, { type: ButtonType.Normal })
                                .height(32).padding({ left: 12, right: 12 }).borderRadius(16)
                                .fontSize(12).fontWeight(FontWeight.Medium)
                                .fontColor(BotTheme.onSecondaryContainer).backgroundColor(BotTheme.secondaryContainer)
                                .onClick(() => this.showSources = !this.showSources);

                            if (this.showSources) {
                                ForEach(this.sources, (source: BotMemory) => {
                                    Button({ type: ButtonType.Normal }) {
                                        Row({ space: 8 }) {
                                            Image($r('app.media.bot_memory')).width(16).height(16).draggable(false);
                                            Text(source.summary).fontSize(13).fontColor(BotTheme.ink).layoutWeight(1)
                                                .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis });
                                            Image($r('app.media.bot_next')).width(14).height(14).draggable(false);
                                        }
                                        .width('100%');
                                    }
                                    .width('100%').padding(12).borderRadius(16).backgroundColor(BotTheme.surfaceContainer)
                                    .onClick(() => void this.openThread(source.thread_id, source.turn_id));
                                }, (source: BotMemory) => source.id);
                            }
                        }
                        .width('100%').alignItems(HorizontalAlign.Start);
                    }
                }
                .width('100%').padding({ top: 6, bottom: 18 });
            }
            .layoutWeight(1).width('100%').align(Alignment.Top).scrollBar(BarState.Off)
            .edgeEffect(EdgeEffect.Spring);

            if (this.focusedTurn.length === 0) {
                BotComposer({
                    draft: this.$draft,
                    chatStyle: this.$chatStyle,
                    activeCount: this.activeTasks.length,
                    onSend: () => void this.send(),
                    onStop: () => this.stopActiveTasks(),
                    onToggleStyle: () => {
                        this.chatStyle = this.chatStyle === 'im' ? 'default' : 'im';
                        void this.prefs.saveStyle(this.chatStyle);
                    }
                });
            }
        }
        .width('100%').height('100%').padding({ top: 10, left: 16, right: 16, bottom: 10 })
        .backgroundColor(BotTheme.surface);
    }

    build() {
        Column() {
            if (this.initializing) {
                Column() {
                    LoadingProgress().width(36).height(36).color(BotTheme.primary);
                }
                .width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor(BotTheme.surface);
            } else if (!this.loggedIn) {
                Column() {
                    BotLogin({
                        busy: this.busy,
                        errorText: this.errorText,
                        onLogin: (server: string, user: string, password: string) => void this.login(server, user, password)
                    });
                }
                .width('100%').height('100%').padding({ left: 16, right: 16 }).backgroundColor(BotTheme.surface);
            } else {
                Stack({ alignContent: Alignment.TopStart }) {
                    this.chatBody();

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

                    if (this.showMemorySheet || this.showAccountSheet) {
                        Column()
                            .width('100%').height('100%')
                            .backgroundColor('#52000000')
                            .transition(TransitionEffect.OPACITY)
                            .onClick(() => {
                                this.showMemorySheet = false;
                                this.showAccountSheet = false;
                            });

                        Column() {
                            Column()
                                .width(36).height(4).borderRadius(2)
                                .backgroundColor(BotTheme.faint)
                                .margin({ top: 10, bottom: 4 });

                            if (this.showMemorySheet) {
                                this.memorySheetContent();
                            } else {
                                this.accountSheetContent();
                            }
                        }
                        .width('100%')
                        .height(this.showMemorySheet ? '84%' : '56%')
                        .position({ x: 0, y: this.showMemorySheet ? '16%' : '44%' })
                        .borderRadius({ topLeft: 28, topRight: 28 })
                        .backgroundColor(BotTheme.surface)
                        .clip(true)
                        .transition(TransitionEffect.translate({ y: 400 }));
                    }
                }
                .width('100%').height('100%');
            }
        }
        .width('100%').height('100%').backgroundColor(BotTheme.surface);
    }
}
