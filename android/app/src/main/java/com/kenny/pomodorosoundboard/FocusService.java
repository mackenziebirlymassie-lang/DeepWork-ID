package com.kenny.pomodorosoundboard;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

public class FocusService extends Service {

    public static final String ACTION_START = "com.kenny.pomodorosoundboard.ACTION_START";
    public static final String ACTION_STOP = "com.kenny.pomodorosoundboard.ACTION_STOP";
    public static final String ACTION_TOGGLE = "com.kenny.pomodorosoundboard.ACTION_TOGGLE";
    public static final String ACTION_STOP_ALL = "com.kenny.pomodorosoundboard.ACTION_STOP_ALL";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_TEXT = "text";
    public static final String EXTRA_RUNNING = "running";

    private static final String CHANNEL_ID = "deepwork_session";
    private static final int NOTIF_ID = 1001;
    private static final long WAKELOCK_TIMEOUT_MS = 4L * 60L * 60L * 1000L;

    private PowerManager.WakeLock wakeLock;

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "Focus Session",
                    NotificationManager.IMPORTANCE_LOW
                );
                ch.setDescription("Keeps DeepWork timer and ambient soundboard running in background");
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
        }
    }

    public static Notification buildNotification(Context ctx, String title, String text, boolean running) {
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

        Intent openIntent = new Intent(ctx, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(ctx, 0, openIntent, piFlags);

        Intent toggleIntent = new Intent(ctx, FocusService.class);
        toggleIntent.setAction(ACTION_TOGGLE);
        PendingIntent togglePi = PendingIntent.getService(ctx, 1, toggleIntent, piFlags);

        Intent stopIntent = new Intent(ctx, FocusService.class);
        stopIntent.setAction(ACTION_STOP_ALL);
        PendingIntent stopPi = PendingIntent.getService(ctx, 2, stopIntent, piFlags);

        Notification.Builder builder = (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O)
            ? new Notification.Builder(ctx, CHANNEL_ID)
            : new Notification.Builder(ctx);

        return builder
            .setContentTitle(title != null ? title : "DeepWork")
            .setContentText(text != null ? text : "Focus session active")
            .setSmallIcon(R.drawable.ic_stat_focus)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(openPi)
            .addAction(new Notification.Action.Builder(null, running ? "Pause" : "Resume", togglePi).build())
            .addAction(new Notification.Action.Builder(null, "Stop", stopPi).build())
            .build();
    }

    public static void updateLiveNotification(Context ctx, String title, String text, boolean running) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIF_ID, buildNotification(ctx, title, text, running));
            }
        } catch (Exception ignored) {}
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_TOGGLE.equals(action)) {
            MainActivity.dispatchNativeAction("toggle");
            return START_NOT_STICKY;
        }
        if (ACTION_STOP_ALL.equals(action)) {
            MainActivity.dispatchNativeAction("stop");
            releaseWakeLock();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_STOP.equals(action)) {
            releaseWakeLock();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }

        String title = (intent != null && intent.getStringExtra(EXTRA_TITLE) != null)
            ? intent.getStringExtra(EXTRA_TITLE)
            : "DeepWork";
        String text = (intent != null && intent.getStringExtra(EXTRA_TEXT) != null)
            ? intent.getStringExtra(EXTRA_TEXT)
            : "Focus session active";
        boolean running = intent == null || intent.getBooleanExtra(EXTRA_RUNNING, true);

        Notification notif = buildNotification(this, title, text, running);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIF_ID, notif);
            }
        } catch (Exception ignored) {
            stopSelf();
            return START_NOT_STICKY;
        }

        acquireWakeLock();
        return START_NOT_STICKY;
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "DeepWork::SessionWakeLock");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(WAKELOCK_TIMEOUT_MS);
            }
        } catch (Exception ignored) {}
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        releaseWakeLock();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
