package cn.himpqblog.nexoraapp;

import android.view.View;
import android.view.Window;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsAnimationCompat;
import androidx.core.view.WindowInsetsCompat;

import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.IntConsumer;

/** Only system bars affect SurfaceView bounds. Deliver animated IME pixels to ArkUI. */
final class KeyboardInsets extends WindowInsetsAnimationCompat.Callback {
    private final Set<WindowInsetsAnimationCompat> running = new HashSet<>();
    private final IntConsumer publish;
    private int target;
    private int last;

    private KeyboardInsets(IntConsumer publish) {
        super(DISPATCH_MODE_CONTINUE_ON_SUBTREE);
        this.publish = publish;
    }

    static void install(Window window, View content, IntConsumer publish) {
        WindowCompat.setDecorFitsSystemWindows(window, false);
        KeyboardInsets callback = new KeyboardInsets(publish);
        ViewCompat.setWindowInsetsAnimationCallback(content, callback);
        ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            callback.target = height(insets);

            // Android dispatches final layout before the first animation frame.
            if (callback.running.isEmpty()) {
                callback.update(callback.target);
            }

            return insets;
        });
        ViewCompat.requestApplyInsets(content);
    }

    private static int height(WindowInsetsCompat insets) {
        return Math.max(0, insets.getInsets(WindowInsetsCompat.Type.ime()).bottom
                - insets.getInsets(WindowInsetsCompat.Type.systemBars()).bottom);
    }

    private void update(int pixels) {

        if (pixels != last) {
            last = pixels;
            publish.accept(pixels);
        }
    }

    @Override
    public void onPrepare(WindowInsetsAnimationCompat animation) {

        if ((animation.getTypeMask() & WindowInsetsCompat.Type.ime()) != 0) {
            running.add(animation);
        }
    }

    @Override
    public WindowInsetsCompat onProgress(WindowInsetsCompat insets, List<WindowInsetsAnimationCompat> animations) {

        if (!running.isEmpty()) {
            update(height(insets));
        }

        return insets;
    }

    @Override
    public void onEnd(WindowInsetsAnimationCompat animation) {

        if (running.remove(animation) && running.isEmpty()) {
            update(target);
        }
    }
}
