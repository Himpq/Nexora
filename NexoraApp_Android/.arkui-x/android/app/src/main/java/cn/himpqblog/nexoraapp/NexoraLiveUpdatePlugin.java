package cn.himpqblog.nexoraapp;

import android.content.Context;
import android.util.Log;

import ohos.ace.adapter.IArkUIXPlugin;
import ohos.ace.adapter.PluginContext;

/**
 * Registers the Android bridge for ongoing answer notifications.
 */
public final class NexoraLiveUpdatePlugin implements IArkUIXPlugin {
    private static final String TAG = "NexoraLiveUpdate";

    private NexoraLiveUpdateBridge bridge;
    private MainActivity activity;

    @Override
    public void onRegistry(PluginContext pluginContext) {
        Context context = pluginContext.getContext();

        if (!(context instanceof MainActivity)) {
            throw new IllegalStateException("Live update bridge requires MainActivity context");
        }

        activity = (MainActivity) context;
        bridge = new NexoraLiveUpdateBridge(
                (MainActivity) context,
                pluginContext.getBridgeManager());
        activity.keyboardBridge = bridge;
        Log.i(TAG, "ArkUI-X live update bridge registered");
    }

    @Override
    public void onUnRegistry(PluginContext pluginContext) {
        if (bridge != null) {
            activity.keyboardBridge = null;
            activity = null;
            bridge.release();
            bridge = null;
            Log.i(TAG, "ArkUI-X live update bridge released");
        }
    }
}
