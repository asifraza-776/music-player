package com.melodysphere.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import android.view.KeyEvent;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import androidx.media.session.MediaButtonReceiver;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MediaPlaybackService extends Service {
    public static final String CHANNEL_ID = "melodysphere_playback";
    public static final int NOTIFICATION_ID = 1001;

    public static final String ACTION_UPDATE = "com.melodysphere.app.ACTION_UPDATE";
    public static final String ACTION_UPDATE_PROGRESS = "com.melodysphere.app.ACTION_UPDATE_PROGRESS";
    public static final String ACTION_STOP_SERVICE = "com.melodysphere.app.ACTION_STOP_SERVICE";
    public static final String ACTION_PLAY = "com.melodysphere.app.ACTION_PLAY";
    public static final String ACTION_PAUSE = "com.melodysphere.app.ACTION_PAUSE";
    public static final String ACTION_NEXT = "com.melodysphere.app.ACTION_NEXT";
    public static final String ACTION_PREV = "com.melodysphere.app.ACTION_PREV";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_IMAGE = "image";
    public static final String EXTRA_PLAYING = "playing";
    public static final String EXTRA_POSITION_MS = "position_ms";
    public static final String EXTRA_DURATION_MS = "duration_ms";

    public interface ActionListener {
        void onMediaAction(String action);
    }

    private static volatile ActionListener actionListener;
    private static volatile boolean servicePlaying = false;

    public static void setActionListener(ActionListener listener) {
        actionListener = listener;
    }

    public static boolean isCurrentlyPlaying() {
        return servicePlaying;
    }

    private MediaSessionCompat mediaSession;
    private PowerManager.WakeLock wakeLock;
    private final ExecutorService artExecutor = Executors.newSingleThreadExecutor();

    private String currentTitle = "MelodySphere";
    private String currentArtist = "Stream Free Music";
    private String currentImageUrl = "";
    private Bitmap currentArtBitmap = null;
    private boolean isPlaying = false;
    private long currentPositionMs = 0L;
    private long currentDurationMs = 0L;

    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                if (isPlaying) {
                    dispatchAction("pause");
                }
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();

        ComponentName mbrComponent = new ComponentName(this, MediaButtonReceiver.class);
        Intent mediaButtonIntent = new Intent(Intent.ACTION_MEDIA_BUTTON);
        mediaButtonIntent.setComponent(mbrComponent);
        PendingIntent mbrPendingIntent = PendingIntent.getBroadcast(
                this,
                0,
                mediaButtonIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        mediaSession = new MediaSessionCompat(this, "MelodySphereMediaSession", mbrComponent, mbrPendingIntent);
        mediaSession.setMediaButtonReceiver(mbrPendingIntent);
        mediaSession.setFlags(
                MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS
                        | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS
        );
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public boolean onMediaButtonEvent(Intent mediaButtonEvent) {
                if (mediaButtonEvent != null) {
                    KeyEvent keyEvent = mediaButtonEvent.getParcelableExtra(Intent.EXTRA_KEY_EVENT);
                    if (keyEvent != null) {
                        int keyCode = keyEvent.getKeyCode();
                        boolean isHandledKey = keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
                                || keyCode == KeyEvent.KEYCODE_HEADSETHOOK
                                || keyCode == KeyEvent.KEYCODE_MEDIA_PLAY
                                || keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE
                                || keyCode == KeyEvent.KEYCODE_MEDIA_NEXT
                                || keyCode == KeyEvent.KEYCODE_MEDIA_PREVIOUS
                                || keyCode == KeyEvent.KEYCODE_MEDIA_STOP;
                        if (isHandledKey) {
                            if (keyEvent.getAction() == KeyEvent.ACTION_DOWN && keyEvent.getRepeatCount() == 0) {
                                if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || keyCode == KeyEvent.KEYCODE_HEADSETHOOK) {
                                    dispatchAction(isPlaying ? "pause" : "play");
                                } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PLAY) {
                                    dispatchAction("play");
                                } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PAUSE) {
                                    dispatchAction("pause");
                                } else if (keyCode == KeyEvent.KEYCODE_MEDIA_NEXT) {
                                    dispatchAction("next");
                                } else if (keyCode == KeyEvent.KEYCODE_MEDIA_PREVIOUS) {
                                    dispatchAction("prev");
                                } else if (keyCode == KeyEvent.KEYCODE_MEDIA_STOP) {
                                    dispatchAction("stop");
                                }
                            }
                            return true;
                        }
                    }
                }
                return super.onMediaButtonEvent(mediaButtonEvent);
            }

            @Override
            public void onPlay() {
                isPlaying = true;
                servicePlaying = true;
                updatePlaybackStateOnly();
                dispatchAction("play");
            }

            @Override
            public void onPause() {
                isPlaying = false;
                servicePlaying = false;
                updatePlaybackStateOnly();
                dispatchAction("pause");
            }

            @Override
            public void onSkipToNext() {
                dispatchAction("next");
            }

            @Override
            public void onSkipToPrevious() {
                dispatchAction("prev");
            }

            @Override
            public void onSeekTo(long pos) {
                currentPositionMs = Math.max(0L, pos);
                updatePlaybackStateOnly();
                dispatchAction("seek:" + currentPositionMs);
            }

            @Override
            public void onStop() {
                isPlaying = false;
                servicePlaying = false;
                dispatchAction("stop");
                stopForeground(true);
                stopSelf();
            }
        });
        mediaSession.setActive(true);

        IntentFilter noisyFilter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(noisyReceiver, noisyFilter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(noisyReceiver, noisyFilter);
        }

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MelodySphere::MediaWakeLock");
            wakeLock.setReferenceCounted(false);
        }
    }

    private void dispatchAction(String action) {
        if (actionListener != null) {
            actionListener.onMediaAction(action);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;

        if (Intent.ACTION_MEDIA_BUTTON.equals(intent.getAction())) {
            MediaButtonReceiver.handleIntent(mediaSession, intent);
            return START_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_PLAY.equals(action)) {
            dispatchAction("play");
            return START_STICKY;
        } else if (ACTION_PAUSE.equals(action)) {
            dispatchAction("pause");
            return START_STICKY;
        } else if (ACTION_NEXT.equals(action)) {
            dispatchAction("next");
            return START_STICKY;
        } else if (ACTION_PREV.equals(action)) {
            dispatchAction("prev");
            return START_STICKY;
        } else if (ACTION_STOP_SERVICE.equals(action)) {
            isPlaying = false;
            servicePlaying = false;
            releaseWakeLock();
            stopForeground(true);
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ACTION_UPDATE_PROGRESS.equals(action)) {
            long posMs = intent.getLongExtra(EXTRA_POSITION_MS, currentPositionMs);
            long durMs = intent.getLongExtra(EXTRA_DURATION_MS, currentDurationMs);
            boolean playingNow = intent.getBooleanExtra(EXTRA_PLAYING, isPlaying);
            boolean durationChanged = durMs > 0 && durMs != currentDurationMs;
            currentPositionMs = Math.max(0L, posMs);
            if (durMs > 0) currentDurationMs = durMs;
            isPlaying = playingNow;
            servicePlaying = playingNow;
            if (durationChanged) {
                updateMediaMetadataOnly();
            }
            updatePlaybackStateOnly();
            return START_STICKY;
        }

        if (ACTION_UPDATE.equals(action)) {
            String title = intent.getStringExtra(EXTRA_TITLE);
            String artist = intent.getStringExtra(EXTRA_ARTIST);
            String image = intent.getStringExtra(EXTRA_IMAGE);
            isPlaying = intent.getBooleanExtra(EXTRA_PLAYING, false);
            servicePlaying = isPlaying;

            if (title != null && !title.isEmpty() && !title.equals(currentTitle)) {
                currentTitle = title;
                currentPositionMs = 0L;
                currentDurationMs = 0L;
            }
            if (artist != null && !artist.isEmpty()) currentArtist = artist;

            if (isPlaying) {
                acquireWakeLock();
            } else {
                releaseWakeLock();
            }

            String nextImg = image != null ? image : "";
            if (!nextImg.equals(currentImageUrl)) {
                currentImageUrl = nextImg;
                currentArtBitmap = null;
                if (!nextImg.isEmpty()) {
                    loadAlbumArtAsync(nextImg);
                }
            }

            updateMediaSessionAndNotification();
        }

        return START_STICKY;
    }

    private void loadAlbumArtAsync(final String urlStr) {
        artExecutor.execute(() -> {
            try {
                URL url = new URL(urlStr);
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(4000);
                conn.setReadTimeout(4000);
                conn.setDoInput(true);
                conn.connect();
                try (InputStream is = conn.getInputStream()) {
                    Bitmap bmp = BitmapFactory.decodeStream(is);
                    if (bmp != null && urlStr.equals(currentImageUrl)) {
                        currentArtBitmap = bmp;
                        updateMediaSessionAndNotification();
                    }
                }
            } catch (Exception ignored) {
            }
        });
    }

    private void updateMediaMetadataOnly() {
        Bitmap largeIcon = currentArtBitmap != null
                ? currentArtBitmap
                : BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);

        MediaMetadataCompat.Builder metaBuilder = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentTitle)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentArtist)
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, "MelodySphere");
        if (currentDurationMs > 0) {
            metaBuilder.putLong(MediaMetadataCompat.METADATA_KEY_DURATION, currentDurationMs);
        }
        if (largeIcon != null) {
            metaBuilder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, largeIcon);
        }
        mediaSession.setMetadata(metaBuilder.build());
    }

    private void updatePlaybackStateOnly() {
        long actions = PlaybackStateCompat.ACTION_PLAY
                | PlaybackStateCompat.ACTION_PAUSE
                | PlaybackStateCompat.ACTION_PLAY_PAUSE
                | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
                | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
                | PlaybackStateCompat.ACTION_SEEK_TO
                | PlaybackStateCompat.ACTION_STOP;

        int state = isPlaying ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED;
        mediaSession.setPlaybackState(new PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(state, currentPositionMs, isPlaying ? 1.0f : 0f)
                .build());
        if (isPlaying && !mediaSession.isActive()) {
            mediaSession.setActive(true);
        }
    }

    private void updateMediaSessionAndNotification() {
        Bitmap largeIcon = currentArtBitmap != null
                ? currentArtBitmap
                : BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);

        updateMediaMetadataOnly();
        updatePlaybackStateOnly();

        Intent openAppIntent = new Intent(this, MainActivity.class);
        openAppIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                this,
                0,
                openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent prevPending = buildActionIntent(ACTION_PREV, 1);
        PendingIntent playPausePending = buildActionIntent(isPlaying ? ACTION_PAUSE : ACTION_PLAY, 2);
        PendingIntent nextPending = buildActionIntent(ACTION_NEXT, 3);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_music)
                .setContentTitle(currentTitle)
                .setContentText(currentArtist)
                .setSubText("MelodySphere")
                .setLargeIcon(largeIcon)
                .setContentIntent(contentIntent)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(isPlaying)
                .setShowWhen(false)
                .addAction(android.R.drawable.ic_media_previous, "Previous", prevPending)
                .addAction(
                        isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                        isPlaying ? "Pause" : "Play",
                        playPausePending
                )
                .addAction(android.R.drawable.ic_media_next, "Next", nextPending)
                .setStyle(new MediaStyle()
                        .setMediaSession(mediaSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));

        Notification notification = builder.build();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private PendingIntent buildActionIntent(String action, int requestCode) {
        Intent i = new Intent(this, MediaPlaybackService.class);
        i.setAction(action);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return PendingIntent.getForegroundService(
                    this,
                    requestCode,
                    i,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
        }
        return PendingIntent.getService(
                this,
                requestCode,
                i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(4 * 60 * 60 * 1000L);
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "MelodySphere Playback",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Lock screen and notification media controls");
            channel.setShowBadge(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.createNotificationChannel(channel);
            }
        }
    }

    @Override
    public void onDestroy() {
        try {
            unregisterReceiver(noisyReceiver);
        } catch (Exception ignored) {
        }
        releaseWakeLock();
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
        }
        artExecutor.shutdownNow();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
