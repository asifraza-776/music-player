package com.melodysphere.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private String pendingAuthCallbackUrl = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(
                        this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        2001
                );
            }
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            webView.addJavascriptInterface(new MelodyMediaBridge(), "MelodyAndroidMedia");
        }

        MediaPlaybackService.setActionListener(action -> runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                String safeAction = action.replace("'", "");
                getBridge().getWebView().evaluateJavascript(
                        "window.__melodyNativeMediaAction && window.__melodyNativeMediaAction('" + safeAction + "');",
                        null
                );
            }
        }));

        handleAuthIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleAuthIntent(intent);
    }

    private void handleAuthIntent(Intent intent) {
        if (intent == null || intent.getData() == null) return;
        Uri data = intent.getData();
        if ("com.melodysphere.app".equals(data.getScheme()) && "auth-callback".equals(data.getHost())) {
            String callbackUrl = data.toString();
            pendingAuthCallbackUrl = callbackUrl;
            dispatchAuthCallbackToWebView(callbackUrl);
        }
    }

    private void dispatchAuthCallbackToWebView(String callbackUrl) {
        if (callbackUrl == null || getBridge() == null || getBridge().getWebView() == null) return;
        final String escaped = callbackUrl.replace("\\", "\\\\").replace("'", "\\'");
        runOnUiThread(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(
                        "if(window.__melodyHandleNativeAuthCallback){window.__melodyHandleNativeAuthCallback('" + escaped + "');}",
                        null
                );
            }
        });
    }

    private class MelodyMediaBridge {
        @JavascriptInterface
        public void updateMetadata(String title, String artist, String imageUrl, boolean isPlaying) {
            Intent intent = new Intent(MainActivity.this, MediaPlaybackService.class);
            intent.setAction(MediaPlaybackService.ACTION_UPDATE);
            intent.putExtra(MediaPlaybackService.EXTRA_TITLE, title);
            intent.putExtra(MediaPlaybackService.EXTRA_ARTIST, artist);
            intent.putExtra(MediaPlaybackService.EXTRA_IMAGE, imageUrl);
            intent.putExtra(MediaPlaybackService.EXTRA_PLAYING, isPlaying);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(intent);
            } else {
                startService(intent);
            }
        }

        @JavascriptInterface
        public void updateProgress(long positionMs, long durationMs, boolean isPlaying) {
            try {
                Intent intent = new Intent(MainActivity.this, MediaPlaybackService.class);
                intent.setAction(MediaPlaybackService.ACTION_UPDATE_PROGRESS);
                intent.putExtra(MediaPlaybackService.EXTRA_POSITION_MS, positionMs);
                intent.putExtra(MediaPlaybackService.EXTRA_DURATION_MS, durationMs);
                intent.putExtra(MediaPlaybackService.EXTRA_PLAYING, isPlaying);
                startService(intent);
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void stopService() {
            Intent intent = new Intent(MainActivity.this, MediaPlaybackService.class);
            intent.setAction(MediaPlaybackService.ACTION_STOP_SERVICE);
            startService(intent);
        }

        @JavascriptInterface
        public void openExternalAuth(String authUrl) {
            if (authUrl == null || authUrl.isEmpty()) return;
            runOnUiThread(() -> {
                CustomTabsIntent customTabsIntent = new CustomTabsIntent.Builder()
                        .setShowTitle(true)
                        .build();
                customTabsIntent.launchUrl(MainActivity.this, Uri.parse(authUrl));
            });
        }

        @JavascriptInterface
        public String consumePendingAuthCallback() {
            String url = pendingAuthCallbackUrl;
            pendingAuthCallbackUrl = null;
            return url != null ? url : "";
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        if (MediaPlaybackService.isCurrentlyPlaying() && getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().onResume();
            getBridge().getWebView().resumeTimers();
        }
    }

    @Override
    public void onDestroy() {
        MediaPlaybackService.setActionListener(null);
        super.onDestroy();
    }
}
