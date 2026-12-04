package com.desphyxia.dashduel.tv;

import android.app.Activity;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.SparseArray;
import android.util.SparseIntArray;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;

/**
 * Dash Duel on a TV: the game (bundled in the APK's assets), full screen.
 *
 * Controller input is forwarded to the page as window.ddPad.native(pad, kind, index, value),
 * in the browser's "standard gamepad" numbering, because the TV's browser view
 * doesn't pass controllers to the page by itself. Same approach as Ghost League's TV app.
 */
public class MainActivity extends Activity {
    static final String GAME_URL = "file:///android_asset/game/index.html";
    /** The page checks this to know it runs in the TV app. */
    static final String UA_MARK = " DashDuelTV/1";

    private WebView web;
    /** Android input device id -> pad number (0, 1, ...) in the order first used. */
    private final SparseIntArray padOf = new SparseIntArray();
    /** Pad number -> Android input device id (for rumble). */
    private final SparseIntArray deviceOf = new SparseIntArray();
    /** Last values sent per pad: 4 stick axes, then hat x/y. */
    private final SparseArray<float[]> lastAxes = new SparseArray<>();

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON | WindowManager.LayoutParams.FLAG_FULLSCREEN);

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setUserAgentString(s.getUserAgentString() + UA_MARK);
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new TvBridge(), "ddTv");
        web.setBackgroundColor(0xff000000);
        setContentView(web);
        hideSystemBars();
        web.loadUrl(GAME_URL);
    }

    @Override
    protected void onPause() {
        super.onPause();
        // Leaving the app (Home button): pause the match and stop the music.
        web.evaluateJavascript("window.ddPad && window.ddPad.suspend && window.ddPad.suspend()", null);
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @SuppressWarnings("deprecation")
    private void hideSystemBars() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    /** Called from the page (window.ddTv). */
    class TvBridge {
        /** Rumbles a pad's controller, if it has a motor the TV can drive. */
        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public void rumble(int pad, int ms, float strength) {
            int id = deviceOf.get(pad, -1);
            if (id < 0) return;
            InputDevice dev = InputDevice.getDevice(id);
            if (dev == null) return;
            Vibrator v = dev.getVibrator();
            if (v == null || !v.hasVibrator()) return;
            try {
                if (Build.VERSION.SDK_INT >= 26) {
                    int amp = Math.max(1, Math.min(255, Math.round(strength * 255)));
                    v.vibrate(VibrationEffect.createOneShot(ms, amp));
                } else {
                    v.vibrate(ms);
                }
            } catch (RuntimeException ignored) {
                // Some TVs refuse controller vibration; the game plays fine without it.
            }
        }
    }

    // --- Back -----------------------------------------------------------------

    /** The game goes back a step if it can (pause, lobby); in the lobby the app closes. */
    private void back() {
        web.evaluateJavascript("(window.ddPad && window.ddPad.back()) ? 'y' : 'n'", result -> {
            if (result == null || !result.contains("y")) finish();
        });
    }

    // --- Controller -------------------------------------------------------------

    private static boolean isPad(int source) {
        return (source & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
                || (source & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK;
    }

    private int pad(int deviceId) {
        int p = padOf.get(deviceId, -1);
        if (p < 0) {
            p = padOf.size();
            padOf.put(deviceId, p);
            deviceOf.put(p, deviceId);
        }
        return p;
    }

    /** Android key code -> standard gamepad button number, or -1. */
    private static int buttonFor(int code) {
        switch (code) {
            case KeyEvent.KEYCODE_BUTTON_A: return 0;      // PS4 cross
            case KeyEvent.KEYCODE_BUTTON_B: return 1;      // circle
            case KeyEvent.KEYCODE_BUTTON_X: return 2;      // square
            case KeyEvent.KEYCODE_BUTTON_Y: return 3;      // triangle
            case KeyEvent.KEYCODE_BUTTON_L1: return 4;
            case KeyEvent.KEYCODE_BUTTON_R1: return 5;
            case KeyEvent.KEYCODE_BUTTON_L2: return 6;
            case KeyEvent.KEYCODE_BUTTON_R2: return 7;
            case KeyEvent.KEYCODE_BUTTON_SELECT: return 8; // share
            case KeyEvent.KEYCODE_BUTTON_START: return 9;  // options
            case KeyEvent.KEYCODE_BUTTON_THUMBL: return 10;
            case KeyEvent.KEYCODE_BUTTON_THUMBR: return 11;
            case KeyEvent.KEYCODE_DPAD_UP: return 12;
            case KeyEvent.KEYCODE_DPAD_DOWN: return 13;
            case KeyEvent.KEYCODE_DPAD_LEFT: return 14;
            case KeyEvent.KEYCODE_DPAD_RIGHT: return 15;
            default: return -1;
        }
    }

    private void send(String js) {
        web.evaluateJavascript("if (window.ddPad) {" + js + "}", null);
    }

    private static String call(int pad, char kind, int index, float value) {
        return "window.ddPad.native(" + pad + ",'" + kind + "'," + index + "," + value + ");";
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int code = e.getKeyCode();
        boolean down = e.getAction() == KeyEvent.ACTION_DOWN;
        boolean fromPad = isPad(e.getSource());

        // The remote's Back: one step back in the game (pause -> lobby -> close).
        if (code == KeyEvent.KEYCODE_BACK && !fromPad) {
            if (!down) back();
            return true;
        }
        if (fromPad) {
            int b = buttonFor(code);
            if (b >= 0) {
                if (e.getRepeatCount() == 0) send(call(pad(e.getDeviceId()), 'b', b, down ? 1 : 0));
                return true;
            }
            // Other controller keys (e.g. a Back synthesized from ○): swallow, ○ is handled above.
            if (code == KeyEvent.KEYCODE_BACK) return true;
        }
        // Everything else (the TV remote's arrows and OK) goes to the page as usual.
        return super.dispatchKeyEvent(e);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent e) {
        if ((e.getSource() & InputDevice.SOURCE_JOYSTICK) != InputDevice.SOURCE_JOYSTICK || e.getAction() != MotionEvent.ACTION_MOVE) {
            return super.dispatchGenericMotionEvent(e);
        }
        int p = pad(e.getDeviceId());
        float[] now = {
                e.getAxisValue(MotionEvent.AXIS_X),
                e.getAxisValue(MotionEvent.AXIS_Y),
                e.getAxisValue(MotionEvent.AXIS_Z),
                e.getAxisValue(MotionEvent.AXIS_RZ),
                e.getAxisValue(MotionEvent.AXIS_HAT_X),
                e.getAxisValue(MotionEvent.AXIS_HAT_Y),
        };
        float[] was = lastAxes.get(p);
        if (was == null) {
            was = new float[now.length];
            lastAxes.put(p, was);
        }
        StringBuilder js = new StringBuilder();
        for (int i = 0; i < 4; i++) {
            if (Math.abs(now[i] - was[i]) > 0.01f) js.append(call(p, 'a', i, now[i]));
        }
        // D-pad as a hat (PS4 on Android): -1/0/1 per direction.
        if (Math.round(now[4]) != Math.round(was[4])) {
            js.append(call(p, 'b', 14, now[4] < -0.5f ? 1 : 0)).append(call(p, 'b', 15, now[4] > 0.5f ? 1 : 0));
        }
        if (Math.round(now[5]) != Math.round(was[5])) {
            js.append(call(p, 'b', 12, now[5] < -0.5f ? 1 : 0)).append(call(p, 'b', 13, now[5] > 0.5f ? 1 : 0));
        }
        // L2 / R2 come only as their button key events. The trigger axes aren't
        // used: on some TVs the right stick is reported on them, resting half way.
        System.arraycopy(now, 0, was, 0, now.length);
        if (js.length() > 0) send(js.toString());
        return true;
    }
}
