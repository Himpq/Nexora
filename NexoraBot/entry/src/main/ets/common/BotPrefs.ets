import preferences from '@ohos.data.preferences';
import common from '@ohos.app.ability.common';

export interface SavedSession {
    server: string;
    username: string;
    cookie: string;
    style: string;
}

const PREF_NAME = 'nexora_bot_prefs';

export class BotPrefs {
    private store: preferences.Preferences | null = null;

    async init(context: common.Context): Promise<void> {
        if (this.store === null) {
            this.store = await preferences.getPreferences(context, PREF_NAME);
        }
    }

    async load(): Promise<SavedSession> {
        if (this.store === null) {
            return { server: 'https://chat.himpqblog.cn', username: '', cookie: '', style: 'im' };
        }

        const server = await this.store.get('server', 'https://chat.himpqblog.cn') as string;
        const username = await this.store.get('username', '') as string;
        const cookie = await this.store.get('cookie', '') as string;
        const style = await this.store.get('style', 'im') as string;
        return { server, username, cookie, style };
    }

    async saveSession(server: string, username: string, cookie: string): Promise<void> {
        if (this.store === null) {
            return;
        }

        await this.store.put('server', server);
        await this.store.put('username', username);
        await this.store.put('cookie', cookie);
        await this.store.flush();
    }

    async saveStyle(style: string): Promise<void> {
        if (this.store === null) {
            return;
        }

        await this.store.put('style', style);
        await this.store.flush();
    }

    async clearSession(): Promise<void> {
        if (this.store === null) {
            return;
        }

        await this.store.put('cookie', '');
        await this.store.put('username', '');
        await this.store.flush();
    }
}
