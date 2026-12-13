package cn.himpqblog.nexorabot;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;

import ohos.stage.ability.adapter.StageActivity;

public class EntryEntryAbilityActivity extends StageActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        setInstanceName("cn.himpqblog.nexorabot:entry:EntryAbility:");
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        if (window != null) {
            int surfaceColor = Color.parseColor("#FAF8FF");
            window.setStatusBarColor(surfaceColor);
            window.setNavigationBarColor(surfaceColor);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                int flags = window.getDecorView().getSystemUiVisibility();
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
                }
                window.getDecorView().setSystemUiVisibility(flags);
            }
        }
    }
}
