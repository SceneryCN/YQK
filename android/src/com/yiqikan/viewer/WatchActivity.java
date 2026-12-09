package com.yiqikan.viewer;

import android.app.Activity;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

public final class WatchActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String WATCH_PATH = "/viewer/watch.html";
    private FrameLayout root;
    private WebView player;
    private RoomDnsSockets roomDns;
    private View fullscreenView;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private int orientationBeforeFullscreen;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(16, 14, 21));
        player = new WebView(this);
        player.setBackgroundColor(Color.rgb(16, 14, 21));
        WebSettings settings = player.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setUseWideViewPort(true);
        applySystemTextScale(getResources().getConfiguration());

        player.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                return !isAppOrigin(url) || !WATCH_PATH.equals(url.getPath());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String mime = isAppOrigin(url) ? mimeType(url.getPath()) : null;
                if (mime != null) {
                    try {
                        return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null,
                            getAssets().open(url.getPath().substring(1)));
                    } catch (IOException ignored) {
                        // Return a local 404 when a packaged asset is missing.
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });

        player.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                request.deny();
            }

            @Override
            public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullscreenView != null) {
                    callback.onCustomViewHidden();
                    return;
                }
                fullscreenView = view;
                fullscreenCallback = callback;
                orientationBeforeFullscreen = getRequestedOrientation();
                player.setVisibility(View.INVISIBLE);
                root.addView(view, new FrameLayout.LayoutParams(-1, -1));
                setFullscreenBars(true);
                setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            }

            @Override
            public void onHideCustomView() {
                exitFullscreen();
            }
        });

        roomDns = new RoomDnsSockets(player);
        player.addJavascriptInterface(roomDns, "yiqikanRoomDns");
        root.addView(player, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);
        player.loadUrl(ORIGIN + WATCH_PATH);
    }

    private static String mimeType(String path) {
        if (path == null) return null;
        return switch (path) {
            case WATCH_PATH -> "text/html";
            case "/viewer/style.css", "/viewer/watch.css", "/viewer/settings.css" -> "text/css";
            case "/viewer/watch.js", "/viewer/appearance.js", "/viewer/common.js", "/viewer/rtc.js", "/viewer/service-check.js", "/viewer/native-socket.js", "/viewer/stun-picker.js", "/viewer/stun-presets.js" -> "text/javascript";
            case "/viewer/cinema-backdrop.jpg" -> "image/jpeg";
            default -> null;
        };
    }

    private static boolean isAppOrigin(Uri url) {
        return "https".equals(url.getScheme())
            && "appassets.androidplatform.net".equals(url.getHost()) && url.getPort() == -1;
    }

    private void setFullscreenBars(boolean enabled) {
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller == null) return;
            if (enabled) {
                controller.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(WindowInsets.Type.systemBars());
            } else {
                controller.show(WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(enabled
                ? View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                : View.SYSTEM_UI_FLAG_VISIBLE);
        }
    }

    private void exitFullscreen() {
        if (fullscreenView == null) return;
        root.removeView(fullscreenView);
        fullscreenView = null;
        player.setVisibility(View.VISIBLE);
        setFullscreenBars(false);
        if (!isFinishing() && !isDestroyed()) setRequestedOrientation(orientationBeforeFullscreen);
        WebChromeClient.CustomViewCallback callback = fullscreenCallback;
        fullscreenCallback = null;
        callback.onCustomViewHidden();
    }

    @Override
    public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        applySystemTextScale(configuration);
    }

    private void applySystemTextScale(Configuration configuration) {
        player.getSettings().setTextZoom(Math.round(configuration.fontScale * 100));
    }

    @Override
    public void onBackPressed() {
        if (fullscreenView != null) {
            exitFullscreen();
        } else {
            player.evaluateJavascript("""
                (() => {
                  const dialog = document.getElementById('connection-dialog');
                  if (dialog && dialog.open) { dialog.close(); return true; }
                  const leave = document.getElementById('leave');
                  if (leave && !leave.hidden) { leave.click(); return true; }
                  return false;
                })()
                """, handled -> {
                if (!Boolean.parseBoolean(handled) && !isFinishing()) finish();
            });
        }
    }

    @Override
    protected void onDestroy() {
        exitFullscreen();
        roomDns.destroy();
        player.removeJavascriptInterface("yiqikanRoomDns");
        ((ViewGroup) player.getParent()).removeView(player);
        player.destroy();
        super.onDestroy();
    }
}
