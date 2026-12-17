import { AbilityConstant, ConfigurationConstant, UIAbility, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
// 注意：KeyboardAvoidMode 与 SDK 中组件属性用全局枚举（component/common.d.ts，仅 DEFAULT/NONE）同名，
// 直接 import 会被全局声明遮蔽导致取不到 RESIZE，故用别名绑定 UIContext 版（含 OFFSET/RESIZE/...）
import { KeyboardAvoidMode as KeyboardAvoid, window } from '@kit.ArkUI';
import { chatStream } from '../common/ChatStreamClient';
import { LiveViewController } from '../common/LiveViewController';

const DOMAIN = 0x0000;

export default class EntryAbility extends UIAbility {
    onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
        hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onCreate');
        LiveViewController.shared.initialize();
    }

    onDestroy(): void {
        hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onDestroy');
    }

    onWindowStageCreate(windowStage: window.WindowStage): void {
        hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onWindowStageCreate');

        windowStage.loadContent('pages/Index', (err) => {
            if (err.code) {
                hilog.error(DOMAIN, 'testTag', 'Failed to load the content. Cause: %{public}s', JSON.stringify(err));
                return;
            }
            hilog.info(DOMAIN, 'testTag', 'Succeeded in loading the content.');
            // 主窗口就绪后再统一配置键盘避让与系统栏外观（loadContent 完成前拿不到主窗口）
            this.applyWindowChrome(windowStage);
        });

        try {
            this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET);
        } catch (err) {
            hilog.error(DOMAIN, 'testTag', 'Failed to set colorMode. Cause: %{public}s', JSON.stringify(err));
        }
    }

    // 键盘与系统栏统一配置：
    // 1. 键盘避让由 Android 层 MainActivity 通过 逐帧传递键盘高度给 Index（ArkUI 引擎设为 NONE）
    // 2. 状态栏/导航栏（手势条）颜色对齐页面底色，消除底部白边；深浅两套色值取自 color.json
    private applyWindowChrome(windowStage: window.WindowStage): void {
        try {
            const win: window.Window = windowStage.getMainWindowSync();

            // NONE 模式：ArkUI 引擎不处理键盘避让，由 Android 层 逐帧传递键盘高度给 Index 实现
            // OFFSET/RESIZE 在 ArkUI-X Android 上行为异常（中间留黑屏），故不用
            win.getUIContext().setKeyboardAvoidMode(KeyboardAvoid.NONE);

            const isDark: boolean = this.context.config.colorMode === ConfigurationConstant.ColorMode.COLOR_MODE_DARK;
            const barBg: string = isDark ? '#0E1015' : '#F4F5F9';
            const barContent: string = isDark ? '#9AA1B0' : '#676E7D';

            win.setWindowSystemBarProperties({
                statusBarColor: barBg,
                statusBarContentColor: barContent,
                navigationBarColor: barBg,
                navigationBarContentColor: barContent
            });
            hilog.info(DOMAIN, 'testTag', 'window chrome applied, dark=%{public}s', isDark ? 'yes' : 'no');
        } catch (err) {
            hilog.error(DOMAIN, 'testTag', 'applyWindowChrome failed: %{public}s', JSON.stringify(err));
        }
    }

    onWindowStageDestroy(): void {
        hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onWindowStageDestroy');
    }

    onForeground(): void {
        AppStorage.setOrCreate<number>('botForegroundAt', Date.now());
        hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onForeground');

        if (!chatStream.isStreaming) {
            LiveViewController.shared.stop();
        }
    }

    onBackground(): void {
        AppStorage.setOrCreate<number>('botForegroundAt', 0);
        hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onBackground');

        if (chatStream.isStreaming) {
            LiveViewController.shared.startGenerating();
        }
    }
}
