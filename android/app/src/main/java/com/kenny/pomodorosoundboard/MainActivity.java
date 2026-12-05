package com.kenny.pomodorosoundboard;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

public class MainActivity extends Activity {

    private static final String RELEASES_API = "https://api.github.com/repos/mackenziebirlymassie-lang/DeepWork-ID/releases/latest";
    private static volatile MainActivity activeInstance = null;
    private WebView webView;
    private volatile boolean isWorking = false;
    private boolean notifPermRequested = false;
    private boolean sessionServiceRunning = false;

    public static void dispatchNativeAction(final String action) {
        final MainActivity act = activeInstance;
        if (act == null) return;
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (act.webView != null) {
                    act.webView.evaluateJavascript(
                        "window.__onNativeTimerAction && window.__onNativeTimerAction('" + action + "');",
                        null
                    );
                }
            }
        });
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        activeInstance = this;

        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.parseColor("#0B0B0D"));
        window.setNavigationBarColor(Color.parseColor("#0B0B0D"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0B0B0D"));

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);

        webView.addJavascriptInterface(new UpdaterBridge(), "AndroidUpdater");
        webView.addJavascriptInterface(new NativeBridge(), "AndroidNative");
        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient());

        setContentView(webView);
        webView.loadUrl("file:///android_asset/index.html");
    }

    private String getInstalledVersionName() {
        try {
            PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
            return info.versionName != null ? info.versionName : "1.0.0";
        } catch (Exception e) {
            return "1.0.0";
        }
    }

    private int compareVersions(String remote, String local) {
        String[] rParts = remote.replaceFirst("^v", "").split("\\.");
        String[] lParts = local.replaceFirst("^v", "").split("\\.");
        int len = Math.max(rParts.length, lParts.length);
        for (int i = 0; i < len; i++) {
            int r = i < rParts.length ? parseIntSafe(rParts[i]) : 0;
            int l = i < lParts.length ? parseIntSafe(lParts[i]) : 0;
            if (r != l) return Integer.compare(r, l);
        }
        return 0;
    }

    private int parseIntSafe(String s) {
        try {
            return Integer.parseInt(s.replaceAll("[^0-9]", ""));
        } catch (Exception e) {
            return 0;
        }
    }

    private void emitUpdateEvent(final JSONObject payload) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (webView != null) {
                    webView.evaluateJavascript(
                        "window.__onUpdateStatus && window.__onUpdateStatus(" + payload.toString() + ");",
                        null
                    );
                }
            }
        });
    }

    private void installApkFile(File apkFile) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (!getPackageManager().canRequestPackageInstalls()) {
                try {
                    JSONObject obj = new JSONObject();
                    obj.put("state", "permission");
                    emitUpdateEvent(obj);
                } catch (Exception ignored) {}
                return;
            }
        }
        Uri contentUri = Uri.parse("content://" + getPackageName() + ApkFileProvider.AUTHORITY_SUFFIX + "/update.apk");
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(contentUri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        startActivity(intent);
    }

    public class UpdaterBridge {

        @JavascriptInterface
        public String getAppVersion() {
            return getInstalledVersionName();
        }

        @JavascriptInterface
        public void checkForUpdate(final boolean silent) {
            if (isWorking) return;
            isWorking = true;
            new Thread(new Runnable() {
                @Override
                public void run() {
                    HttpURLConnection conn = null;
                    try {
                        URL url = new URL(RELEASES_API);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setRequestMethod("GET");
                        conn.setConnectTimeout(6000);
                        conn.setReadTimeout(6000);
                        conn.setRequestProperty("Accept", "application/vnd.github+json");
                        conn.setRequestProperty("User-Agent", "DeepWork-Android");

                        int code = conn.getResponseCode();
                        if (code != 200) {
                            throw new Exception("HTTP " + code);
                        }

                        BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()));
                        StringBuilder sb = new StringBuilder();
                        String line;
                        while ((line = reader.readLine()) != null) {
                            sb.append(line);
                        }
                        reader.close();

                        JSONObject rel = new JSONObject(sb.toString());
                        String tag = rel.optString("tag_name", "");
                        String localVer = getInstalledVersionName();
                        String apkUrl = "";

                        JSONArray assets = rel.optJSONArray("assets");
                        if (assets != null) {
                            for (int i = 0; i < assets.length(); i++) {
                                JSONObject asset = assets.getJSONObject(i);
                                String name = asset.optString("name", "");
                                if (name.endsWith(".apk")) {
                                    apkUrl = asset.optString("browser_download_url", "");
                                    break;
                                }
                            }
                        }

                        JSONObject out = new JSONObject();
                        out.put("silent", silent);
                        out.put("current", localVer);
                        out.put("latest", tag.replaceFirst("^v", ""));
                        if (!apkUrl.isEmpty() && compareVersions(tag, localVer) > 0) {
                            out.put("state", "available");
                            out.put("url", apkUrl);
                        } else {
                            out.put("state", "uptodate");
                        }
                        emitUpdateEvent(out);
                    } catch (Exception e) {
                        if (!silent) {
                            try {
                                JSONObject err = new JSONObject();
                                err.put("state", "error");
                                err.put("message", e.getMessage() != null ? e.getMessage() : "Offline");
                                emitUpdateEvent(err);
                            } catch (Exception ignored) {}
                        }
                    } finally {
                        if (conn != null) conn.disconnect();
                        isWorking = false;
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void downloadAndInstall(final String apkUrl) {
            if (isWorking || apkUrl == null || !apkUrl.startsWith("https://")) return;
            isWorking = true;
            new Thread(new Runnable() {
                @Override
                public void run() {
                    HttpURLConnection conn = null;
                    try {
                        String currentUrl = apkUrl;
                        int code = 0;
                        for (int hop = 0; hop < 5; hop++) {
                            if (conn != null) conn.disconnect();
                            URL url = new URL(currentUrl);
                            conn = (HttpURLConnection) url.openConnection();
                            conn.setInstanceFollowRedirects(false);
                            conn.setConnectTimeout(10000);
                            conn.setReadTimeout(15000);
                            conn.setRequestProperty("User-Agent", "DeepWork-Android");
                            code = conn.getResponseCode();
                            if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                                String next = conn.getHeaderField("Location");
                                if (next == null || !next.startsWith("https://")) {
                                    throw new Exception("Invalid redirect");
                                }
                                currentUrl = next;
                            } else {
                                break;
                            }
                        }
                        if (code != 200) {
                            throw new Exception("Download HTTP " + code);
                        }

                        int total = conn.getContentLength();
                        File tmpFile = new File(getCacheDir(), "update.apk.tmp");
                        File outFile = new File(getCacheDir(), "update.apk");
                        InputStream in = conn.getInputStream();
                        FileOutputStream fos = new FileOutputStream(tmpFile);
                        byte[] buf = new byte[8192];
                        int read;
                        long downloaded = 0;
                        int lastPct = -1;
                        boolean validHeader = false;

                        while ((read = in.read(buf)) != -1) {
                            if (downloaded == 0 && read >= 2) {
                                validHeader = (buf[0] == 0x50 && buf[1] == 0x4B);
                            }
                            fos.write(buf, 0, read);
                            downloaded += read;
                            if (total > 0) {
                                int pct = (int) ((downloaded * 100L) / total);
                                if (pct != lastPct && (pct % 5 == 0 || pct == 100)) {
                                    lastPct = pct;
                                    JSONObject p = new JSONObject();
                                    p.put("state", "downloading");
                                    p.put("progress", pct);
                                    emitUpdateEvent(p);
                                }
                            }
                        }
                        fos.flush();
                        fos.close();
                        in.close();

                        if (!validHeader || downloaded < 1024) {
                            tmpFile.delete();
                            throw new Exception("Invalid APK file");
                        }
                        if (outFile.exists()) outFile.delete();
                        if (!tmpFile.renameTo(outFile)) {
                            throw new Exception("Failed to stage APK");
                        }

                        JSONObject done = new JSONObject();
                        done.put("state", "ready");
                        emitUpdateEvent(done);
                        installApkFile(outFile);
                    } catch (Exception e) {
                        try {
                            JSONObject err = new JSONObject();
                            err.put("state", "error");
                            err.put("message", e.getMessage() != null ? e.getMessage() : "Download failed");
                            emitUpdateEvent(err);
                        } catch (Exception ignored) {}
                    } finally {
                        if (conn != null) conn.disconnect();
                        isWorking = false;
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void openInstallSettings() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + getPackageName())
                );
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            }
        }

        @JavascriptInterface
        public void retryInstall() {
            File apkFile = new File(getCacheDir(), "update.apk");
            if (apkFile.exists()) {
                installApkFile(apkFile);
            }
        }
    }

    public class NativeBridge {

        @JavascriptInterface
        public void setKeepScreenOn(final boolean enabled) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (enabled) {
                        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    } else {
                        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    }
                }
            });
        }

        @JavascriptInterface
        public void vibrate(final int pattern) {
            try {
                Vibrator v;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    VibratorManager vm = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                    v = vm != null ? vm.getDefaultVibrator() : null;
                } else {
                    v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                }
                if (v == null || !v.hasVibrator()) return;
                if (pattern == 1) {
                    long[] timings = {0, 140, 90, 140, 90, 260};
                    int[] amps = {0, 180, 0, 210, 0, 255};
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        v.vibrate(VibrationEffect.createWaveform(timings, amps, -1));
                    } else {
                        v.vibrate(timings, -1);
                    }
                } else {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        v.vibrate(VibrationEffect.createOneShot(12, 80));
                    } else {
                        v.vibrate(12);
                    }
                }
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void setSessionActive(final boolean active, final String title, final String text) {
            setSessionState(active, title, text, true);
        }

        @JavascriptInterface
        public void setSessionState(final boolean active, final String title, final String text, final boolean running) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    try {
                        if (active) {
                            if (Build.VERSION.SDK_INT >= 33 && !notifPermRequested) {
                                if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                                    notifPermRequested = true;
                                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 100);
                                }
                            }
                            Intent i = new Intent(MainActivity.this, FocusService.class);
                            i.setAction(FocusService.ACTION_START);
                            i.putExtra(FocusService.EXTRA_TITLE, title != null ? title : "DeepWork");
                            i.putExtra(FocusService.EXTRA_TEXT, text != null ? text : "Focus session active");
                            i.putExtra(FocusService.EXTRA_RUNNING, running);
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                                startForegroundService(i);
                            } else {
                                startService(i);
                            }
                            sessionServiceRunning = true;
                        } else if (sessionServiceRunning) {
                            stopService(new Intent(MainActivity.this, FocusService.class));
                            sessionServiceRunning = false;
                        }
                    } catch (Exception ignored) {}
                }
            });
        }

        @JavascriptInterface
        public void updateNotification(final String title, final String text, final boolean running) {
            if (!sessionServiceRunning) return;
            FocusService.updateLiveNotification(MainActivity.this, title, text, running);
        }
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        if (sessionServiceRunning) {
            try {
                stopService(new Intent(this, FocusService.class));
            } catch (Exception ignored) {}
            sessionServiceRunning = false;
        }
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
