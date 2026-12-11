package io.github.danielnoam.waypage.share;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.audiofx.LoudnessEnhancer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import java.util.Locale;

/**
 * Reads a page aloud with the screen off (0.27.0). A foreground service of
 * type mediaPlayback owns the TextToSpeech engine and the list of
 * paragraphs, so the reading goes on when the phone locks and the WebView
 * sleeps. Its notification, a media session, carries previous, play or
 * pause, next and stop, on the lock screen too. Its session is Car's,
 * shared with audiobooks, so Android Auto shows it.
 *
 * SpeechPlugin hands it a Job and gets each paragraph's start back through
 * the Listener; both run in the app's process, so nothing is parcelled.
 */
public class SpeechService extends Service {

    static final String PLAY = "play", PAUSE = "pause", RESUME = "resume", NEXT = "next", PREV = "prev", STOP = "stop", SEEK = "seek", RATE = "rate", VOLUME = "volume", SLEEP = "sleep", SLEEP_MORE = "sleepmore", NEXT_CLIP = "nextclip", PREV_CLIP = "prevclip";
    private static final String CHANNEL = "waypage-aloud";
    private static final int NOTE = 27;

    static class Job {
        String[] items;
        int start;
        String lang, voice, engine, title, subtitle, key, album, cover;
        // Started from the car with the app closed (Car.heardClip).
        boolean car;
        int[] blocks;
        int track, tracks;
        // A favourite, as the app or the car's list had it when it started.
        boolean fav;
        float rate = 1f;
        // Allow mixing (1.42.0): no audio focus, so other apps play on.
        boolean mix;
        // Volume under Allow mixing: 0 to 2, 1 is the voice as it comes.
        float volume = 1f;
    }

    interface Listener {
        void onProgress(String key, int index, String state, boolean thinking);
    }
    // The sleep timer's end (ms since 1970, 0 for off), told to the app
    // when it's set from the lock screen or runs out (1.36.0).
    interface SleepListener {
        void onSleep(long at);
    }
    static SleepListener sleepListener;
    static long sleepAt;

    static Job pending;
    // The clip to read when this one ends (1.23.0), queued by the app
    // while it's awake, so going on needs no WebView: put away, the app's
    // page can't draw the next clip to read it.
    static Job queued;
    static String queuedAfter;
    static Listener listener;
    static SpeechService running;

    private final Handler main = new Handler(Looper.getMainLooper());
    // The sleep timer (1.32.0): pauses where it got to, so it can go on.
    private final Runnable sleeper = () -> { setSleep(0); pause(); };
    private TextToSpeech tts;
    private boolean ready;
    private String engine = "";
    private int ttsGen;
    private Job job;
    private int index;
    private int generation;
    private int ahead = -1;
    private String state = "stopped";
    private MediaSession session;
    private PowerManager.WakeLock wake;
    private AudioManager audio;
    private AudioFocusRequest focus;
    // Paused by a call or another app's sound, to go on when it's over.
    private boolean pausedForFocus;
    // The voice's own audio session, so a LoudnessEnhancer on it can lift
    // it above the engine's loudest (TextToSpeech's volume stops at 1).
    private int voiceSession;
    private LoudnessEnhancer louder;

    static void send(Context ctx, String action, Integer value, Float rate) {
        Intent i = new Intent(ctx, SpeechService.class).setAction(action);
        if (value != null) i.putExtra("value", value.intValue());
        if (rate != null) i.putExtra("rate", rate.floatValue());
        if (PLAY.equals(action) && Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i);
        else if (running != null || PLAY.equals(action)) ctx.startService(i);
    }

    private final Car.Player controls = new Car.Player() {
        @Override public void play() { resume(); }
        @Override public void pause() { SpeechService.this.pause(); }
        @Override public void next() { step(1); }
        @Override public void prev() { step(-1); }
        @Override public void forward() { step(1); }
        @Override public void rewind() { step(-1); }
        @Override public void seekTo(long ms) { seekTime(ms); }
        @Override public void stop() { finish("stopped"); }
        @Override public void custom(String action) {
            if (SLEEP_MORE.equals(action)) sleepMore();
            else if (NEXT_CLIP.equals(action)) clip(1);
            else if (PREV_CLIP.equals(action)) clip(-1);
            else if (Car.FAV.equals(action) && job != null) { job.fav = Car.toggleFav(SpeechService.this, job.key, job.fav); report(); }
        }
        @Override public void toQueueItem(long id) {}
    };

    // Narrate reading with Waypage's own engine (Kokoro, Piper), which
    // Save the narration waits for; ownTurns counts the pieces it asked for.
    static volatile int ownTurns;
    static boolean ownBusy() {
        SpeechService s = running;
        return s != null && "playing".equals(s.state) && s.getPackageName().equals(s.engine);
    }

    static String stateOf() { return running == null ? "stopped" : running.state; }
    static int indexOf() { return running == null ? -1 : running.index; }
    static String keyOf() { return running == null || running.job == null ? "" : running.job.key; }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onCreate() {
        super.onCreate();
        running = this;
        audio = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        session = Car.session(this);
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        wake = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "waypage:aloud");
        wake.setReferenceCounted(false);
        makeTts(pending != null ? pending.engine : "");
    }

    // The speech engine picked in the app (1.33.0), or the phone's default
    // when none is; one that won't start falls back to the default.
    private void makeTts(String want) {
        final String e = want == null ? "" : want;
        if (tts != null && e.equals(engine)) return;
        if (tts != null) tts.shutdown();
        engine = e;
        ready = false;
        final int gen = ++ttsGen;
        TextToSpeech.OnInitListener done = (status) -> main.post(() -> {
            if (gen != ttsGen) return;
            if (status != TextToSpeech.SUCCESS) {
                if (!e.isEmpty()) { if (tts != null) tts.shutdown(); tts = null; makeTts(""); return; }
                tts = null;
                finish("error");
                return;
            }
            ready = true;
            tts.setAudioAttributes(attributes());
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                @Override public void onStart(String id) {}
                // The first sound of a piece: the engine has stopped
                // thinking about it (Narrate's ring round Pause).
                @Override public void onAudioAvailable(String id, byte[] audio) {
                    if (id.equals(lastVoiced)) return;
                    lastVoiced = id;
                    main.post(() -> voicedNow(id));
                }
                @Override public void onDone(String id) { main.post(() -> said(id)); }
                @Override public void onError(String id) { main.post(() -> said(id)); }
            });
            if (job != null && "playing".equals(state)) speakCurrent();
        });
        tts = e.isEmpty() ? new TextToSpeech(this, done) : new TextToSpeech(this, done, e);
    }

    private static AudioAttributes attributes() {
        return new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (PLAY.equals(action)) {
            // Foreground first: Android stops a service that doesn't say so
            // within seconds of startForegroundService.
            job = pending;
            keptIndex = -1;
            pending = null;
            if (job == null || job.items == null || job.items.length == 0) {
                foreground();
                finish("stopped");
                return START_NOT_STICKY;
            }
            index = Math.max(0, Math.min(job.start, job.items.length - 1));
            state = "playing";
            Car.playing(controls);
            if (job.car) Car.queueAfter(this, job.key);
            foreground();
            makeTts(job.engine);
            play();
        } else if (PAUSE.equals(action)) pause();
        else if (RESUME.equals(action)) resume();
        else if (NEXT.equals(action)) step(1);
        else if (PREV.equals(action)) step(-1);
        else if (SEEK.equals(action) && intent != null) move(intent.getIntExtra("value", index));
        else if (RATE.equals(action) && intent != null && job != null) {
            job.rate = intent.getFloatExtra("rate", job.rate);
            if ("playing".equals(state)) play();
        } else if (VOLUME.equals(action) && intent != null && job != null) {
            job.volume = intent.getFloatExtra("rate", job.volume);
            if ("playing".equals(state)) play();
        } else if (SLEEP.equals(action) && intent != null) {
            int seconds = intent.getIntExtra("value", 0);
            setSleep(seconds > 0 ? System.currentTimeMillis() + seconds * 1000L : 0);
        } else if (SLEEP_MORE.equals(action)) sleepMore(); else if (STOP.equals(action)) finish("stopped");
        return START_NOT_STICKY;
    }

    private void setSleep(long at) {
        main.removeCallbacks(sleeper);
        sleepAt = at;
        if (at > 0) main.postDelayed(sleeper, Math.max(0, at - System.currentTimeMillis()));
        if (sleepListener != null) sleepListener.onSleep(at);
    }
    // Sleep 15 min from the notification or lock screen: 15 minutes from
    // now, or 15 more on a timer already running.
    private void sleepMore() {
        long now = System.currentTimeMillis();
        setSleep(Math.max(now, sleepAt) + 15 * 60000L);
        if ("paused".equals(state)) resume();
        else report();
    }

    private void play() {
        state = "playing";
        if (job != null && job.mix) dropFocus();
        else if (!takeFocus()) {
            state = "paused";
            report();
            return;
        }
        wake.acquire(60 * 60 * 1000L);
        hushOn();
        speakCurrent();
    }

    private void speakCurrent() {
        if (!ready || job == null) return;
        generation++;
        voiced.clear();
        thinking = true;
        loadingLater();
        applyVoice();
        tts.setSpeechRate(job.rate);
        String id = generation + ":" + index;
        String text = job.items[index];
        makeAhead(index);
        if (tts.speak(text, TextToSpeech.QUEUE_FLUSH, params(), id) != TextToSpeech.SUCCESS) {
            main.postDelayed(() -> said(id), 300);
        }
        guard(id, text);
        report();
        queueAhead();
    }

    // Some engines say nothing back for a piece they can't voice, which
    // left the reading stuck there: after well over its length, go on.
    // Counted from the piece's first sound once it has one, so a piece
    // that took a while to make (Piper or Kokoro after a skip) isn't cut
    // off partway through; Waypage's own engine gets two minutes to make it.
    private String guardId = "";
    private int guardLength;
    private long guardFrom;
    // An anonymous class, not a lambda: it posts itself again, and a
    // lambda can't name the field it is being assigned to.
    private final Runnable guardRun = new Runnable() {
        @Override public void run() {
            if (job == null || !guardId.equals(generation + ":" + index) || !"playing".equals(state)) return;
            if (!voiced.contains(guardId) && getPackageName().equals(engine) && System.currentTimeMillis() - guardFrom < 120000) {
                main.postDelayed(this, 5000);
                return;
            }
            said(guardId);
        }
    };
    private void guard(String id, String text) {
        guardId = id;
        guardLength = text.length();
        guardFrom = System.currentTimeMillis();
        armGuard();
    }
    private void armGuard() {
        main.removeCallbacks(guardRun);
        main.postDelayed(guardRun, 8000 + (long) (guardLength * 160 / Math.max(0.5f, job == null ? 1f : job.rate)));
    }

    // Waypage's own engine (Kokoro and Piper voices) makes a piece as soon as it's asked for
    // here, not when Android hands it over (Kokoro.take).
    private void makeAhead(int n) { makeAhead(n, 0); }

    // With more after it, it keeps going past n until about a minute of
    // sound is asked for, so a long paragraph after a short one is
    // already made when it comes (the engine makes them in order).
    private static final int AHEAD_CHARS = 60 * 15, AHEAD_MOST = 8;
    private void makeAhead(int n, int more) {
        if (!getPackageName().equals(engine) || !Kokoro.ready(this)) return;
        ownTurns++;
        Locale l = job.lang != null && !job.lang.isEmpty() ? Locale.forLanguageTag(job.lang) : Locale.getDefault();
        Kokoro.Pick pick = Kokoro.pick(this, job.voice, l);
        if (pick == null) return;
        float speed = Kokoro.speedOf((int) (job.rate * 100));
        Kokoro.take(this, job.items[n], pick, speed);
        int chars = 0, budget = (int) (AHEAD_CHARS * Math.max(1f, job.rate));
        for (int i = n + 1; i <= n + more && i < job.items.length && chars < budget; i++) {
            Kokoro.take(this, job.items[i], pick, speed);
            chars += job.items[i].length();
        }
    }

    // The next piece goes to the engine while this one plays, so it's
    // made by the time this one ends: a slower engine (Kokoro) paused
    // at every paragraph while it made the next.
    private void queueAhead() {
        int n = index + 1;
        ahead = -1;
        if (job == null || n >= job.items.length) return;
        makeAhead(n, AHEAD_MOST);
        if (tts.speak(job.items[n], TextToSpeech.QUEUE_ADD, params(), generation + ":" + n) == TextToSpeech.SUCCESS) ahead = n;
    }

    // Below 1 the engine turns the piece down; above 1 it plays in this
    // service's session, lifted by up to 6 dB (2x) with a limiter.
    private Bundle params() {
        Bundle b = new Bundle();
        float v = job == null ? 1f : Math.max(0f, Math.min(2f, job.volume));
        b.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, Math.min(1f, v));
        if (voiceSession == 0 && audio != null) voiceSession = audio.generateAudioSessionId();
        if (voiceSession > 0) b.putInt(TextToSpeech.Engine.KEY_PARAM_SESSION_ID, voiceSession);
        lift(v);
        return b;
    }

    private void lift(float v) {
        try {
            if (v <= 1f) { if (louder != null) louder.setEnabled(false); return; }
            if (voiceSession <= 0) return;
            if (louder == null) louder = new LoudnessEnhancer(voiceSession);
            louder.setTargetGain(Math.round(2000 * (float) Math.log10(v)));
            louder.setEnabled(true);
        } catch (Exception e) { louder = null; }
    }

    // Thinking: playing, but no sound yet for this piece (the engine is
    // still making it). Told to the app on its own, without the
    // notification report() redraws.
    private boolean thinking;
    private volatile String lastVoiced = "";
    private final java.util.Set<String> voiced = new java.util.HashSet<>();
    private void voicedNow(String id) {
        voiced.add(id);
        if (id.equals(guardId)) armGuard();
        if (thinking && job != null && id.equals(generation + ":" + index)) {
            thinking = false;
            if (loading) { loading = false; report(); return; }
            if (listener != null) listener.onProgress(job.key, index, state, false);
            if (session != null && "playing".equals(state)) session.setPlaybackState(playbackState(true));
        }
    }

    // Loading, told to the car, the lock screen, the notification and
    // Bluetooth (Daniel 2026-11-29): with the app out of sight, a skip to
    // a paragraph still being made looked like the reading had stopped.
    // Shown only once making takes a moment, so a phone voice's quick
    // start doesn't flicker; it stays up through more skips.
    private boolean loading;
    private final Runnable showLoading = () -> {
        if (thinking && !loading && "playing".equals(state) && job != null) { loading = true; report(); }
    };
    private void loadingLater() {
        main.removeCallbacks(showLoading);
        if (thinking && !loading) main.postDelayed(showLoading, 700);
    }
    private String subtitle() {
        return loading ? Car.word(this, "loading", "Loading…") : job.subtitle;
    }

    private void applyVoice() {
        if (job.voice != null && !job.voice.isEmpty()) {
            try {
                for (Voice v : tts.getVoices()) {
                    if (v.getName().equals(job.voice)) {
                        tts.setVoice(v);
                        return;
                    }
                }
            } catch (Exception e) {
                // Falls back to the page's language.
            }
        }
        tts.setLanguage(job.lang != null && !job.lang.isEmpty() ? Locale.forLanguageTag(job.lang) : Locale.getDefault());
    }

    private void said(String id) {
        if (job == null || !id.equals(generation + ":" + index) || !"playing".equals(state)) return;
        if (index + 1 >= job.items.length) {
            Job next = queued;
            if (next != null && next.items != null && next.items.length > 0 && job.key != null && job.key.equals(queuedAfter)) {
                queued = null;
                queuedAfter = null;
                if (job.car) Car.heardClip(this, job.key, job.items.length - 1, 1, true);
                switchTo(next);
                return;
            }
            finish("ended");
            return;
        }
        index++;
        if (ahead == index) {
            thinking = !voiced.contains(generation + ":" + index);
            loadingLater();
            guard(generation + ":" + index, job.items[index]);
            report();
            queueAhead();
            return;
        }
        speakCurrent();
    }

    private void switchTo(Job next) {
        next.rate = job.rate;
        next.volume = job.volume;
        job = next;
        keptIndex = -1;
        if (job.car) Car.queueAfter(this, job.key);
        index = Math.max(0, Math.min(job.start, job.items.length - 1));
        // Another language can have its own engine; the new one speaks
        // once it has started.
        makeTts(job.engine == null ? "" : job.engine);
        if ("playing".equals(state)) speakCurrent();
        else play();
    }

    // Next or previous clip from the car: on, the clip the app queued (the
    // collection's next); else what comes next in the clip's collection
    // or series (an audiobook in it too), or under Up next. Back past the
    // first, this clip from its start.
    private void clip(int d) {
        if (job == null) return;
        Job to = null;
        if (d > 0 && queued != null && queued.items != null && queued.items.length > 0 && job.key != null && job.key.equals(queuedAfter)) {
            to = queued;
            queued = null;
            queuedAfter = null;
        }
        String id = to == null ? Car.nextId(this, Car.CLIP + job.key, d) : null;
        if (to == null) to = Car.clipFor(this, id);
        if (to == null && id != null && id.startsWith(Car.BOOK)) {
            if (job.car) Car.heardClip(this, job.key, index, through(), false);
            Car.playId(id);
            return;
        }
        if (to == null) { if (d < 0) { move(0); if (!"playing".equals(state)) play(); } return; }
        if (job.car) Car.heardClip(this, job.key, index, through(), false);
        switchTo(to);
    }

    private void pause() {
        if (!"playing".equals(state)) return;
        pausedForFocus = false;
        state = "paused";
        thinking = false;
        loading = false;
        generation++;
        if (tts != null) tts.stop();
        if (wake.isHeld()) wake.release();
        hushOff();
        report();
    }

    private void resume() {
        if (job == null || "playing".equals(state)) return;
        play();
    }

    // Previous and next from anywhere (the notification, a car, earbuds,
    // the small window): a paragraph at a time, to its first piece, as the
    // app's own buttons go (1.26.0).
    // A press while a piece is still being made counts too (Daniel
    // 2026-11-29, undoing 11-26's drop): it stops that piece, and the app
    // lights the paragraph it went to at once, so each press is seen.
    private void step(int d) {
        if (job == null) return;
        if (job.blocks == null) { move(index + d); return; }
        int want = job.blocks[index] + d;
        for (int i = 0; i < job.blocks.length; i++) if (job.blocks[i] == want) { move(i); return; }
    }

    private void move(int to) {
        if (job == null) return;
        index = Math.max(0, Math.min(to, job.items.length - 1));
        if ("playing".equals(state)) speakCurrent();
        else report();
    }

    private void finish(String how) {
        main.removeCallbacks(sleeper);
        if (sleepAt != 0) { sleepAt = 0; if (sleepListener != null) sleepListener.onSleep(0); }
        state = how;
        thinking = false;
        loading = false;
        generation++;
        if (tts != null) tts.stop();
        if (wake != null && wake.isHeld()) wake.release();
        hushOff();
        dropFocus();
        report();
        if (job != null && job.car) Car.heardClip(this, job.key, index, "ended".equals(how) ? 1 : through(), "ended".equals(how));
        Car.idle(controls);
        job = null;
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
        else stopForeground(true);
        stopSelf();
    }

    // The voice plays in the speech engine's own app, so to Android this
    // app isn't the one playing, and a car's or earbuds' buttons went to
    // whatever played last. A silent sound of its own, looping while it
    // reads, makes it the one playing (1.26.0); it also keeps a Bluetooth
    // link awake between paragraphs, so their first words aren't cut.
    private AudioTrack hush;

    private void hushOn() {
        try {
            if (hush == null) {
                int rate = 8000;
                short[] zeros = new short[rate / 2];
                hush = new AudioTrack.Builder()
                    .setAudioAttributes(attributes())
                    .setAudioFormat(new AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(rate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build())
                    .setBufferSizeInBytes(zeros.length * 2)
                    .setTransferMode(AudioTrack.MODE_STATIC)
                    .build();
                hush.write(zeros, 0, zeros.length);
                hush.setLoopPoints(0, zeros.length, -1);
            }
            if (hush.getPlayState() != AudioTrack.PLAYSTATE_PLAYING) hush.play();
        } catch (Exception e) {
            hushOff();
            if (hush != null) { hush.release(); hush = null; }
        }
    }

    private void hushOff() {
        try { if (hush != null && hush.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) hush.pause(); } catch (Exception e) { /* gone */ }
    }

    private boolean takeFocus() {
        if (Build.VERSION.SDK_INT < 26) return true;
        if (focus == null) {
            focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(attributes())
                .setWillPauseWhenDucked(false)
                .setOnAudioFocusChangeListener((change) -> main.post(() -> {
                    if (change == AudioManager.AUDIOFOCUS_LOSS) pause();
                    else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT && "playing".equals(state)) {
                        pause();
                        pausedForFocus = true;
                    } else if (change == AudioManager.AUDIOFOCUS_GAIN && pausedForFocus) {
                        pausedForFocus = false;
                        resume();
                    }
                }))
                .build();
        }
        return audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
    }

    private void dropFocus() {
        if (Build.VERSION.SDK_INT >= 26 && focus != null) audio.abandonAudioFocusRequest(focus);
    }

    // Tells the app, and redraws the notification and the lock screen.
    private void report() {
        PipWindow.refresh();
        if (listener != null && job != null) listener.onProgress(job.key, index, state, thinking);
        if (job != null && job.car && !"loading".equals(state) && index != keptIndex) {
            keptIndex = index;
            Car.heardClip(this, job.key, index, through(), false);
        }
        if (job == null || "ended".equals(state) || "stopped".equals(state) || "error".equals(state)) return;
        boolean playing = "playing".equals(state);
        // What a car's screen or the earbuds' app shows (1.26.0): the clip,
        // its collection, and which one of the collection it is.
        MediaMetadata.Builder meta = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, job.title)
            .putString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE, job.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, subtitle())
            .putString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE, subtitle());
        if (job.album != null && !job.album.isEmpty()) meta.putString(MediaMetadata.METADATA_KEY_ALBUM, job.album);
        if (job.track > 0) meta.putLong(MediaMetadata.METADATA_KEY_TRACK_NUMBER, job.track);
        if (job.tracks > 0) meta.putLong(MediaMetadata.METADATA_KEY_NUM_TRACKS, job.tracks);
        meta.putLong(MediaMetadata.METADATA_KEY_DURATION, msFor(charsBefore(job.items.length)));
        Car.putArt(this, meta, job.cover);
        session.setMetadata(meta.build());
        session.setPlaybackState(playbackState(playing));
        session.setActive(true);
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        nm.notify(NOTE, notification());
    }

    // What the car, the lock screen and the notification draw, with a place
    // and a length (issue #400: the car had no bar while Narrate read).
    // While the next piece is still being made the bar holds still.
    private PlaybackState playbackState(boolean playing) {
        return new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP
                | PlaybackState.ACTION_SEEK_TO | Car.ACTIONS)
            .setState(!playing ? PlaybackState.STATE_PAUSED : loading ? PlaybackState.STATE_BUFFERING : PlaybackState.STATE_PLAYING, msFor(charsBefore(index)), playing && !thinking ? 1f : 0f)
            .addCustomAction(new PlaybackState.CustomAction.Builder(PREV_CLIP, "Previous clip", R.drawable.waypage_prev_item).build())
            .addCustomAction(new PlaybackState.CustomAction.Builder(NEXT_CLIP, "Next clip", R.drawable.waypage_next_item).build())
            .addCustomAction(favAction())
            .addCustomAction(new PlaybackState.CustomAction.Builder(SLEEP_MORE, sleepLabel(), R.drawable.waypage_sleep).build())
            .build();
    }

    // The star: filled for a favourite, in the app's words.
    private PlaybackState.CustomAction favAction() {
        boolean on = job != null && Car.isFav(this, job.key, job.fav);
        return new PlaybackState.CustomAction.Builder(Car.FAV, on ? Car.word(this, "unfav", "Unfavourite") : Car.word(this, "fav", "Favourite"),
            on ? R.drawable.waypage_fav_on : R.drawable.waypage_fav).build();
    }

    // Speech has no clock until it's spoken, so the place and the length are
    // the text's at a steady pace (about 15 characters a second at 1x), set
    // right again at each piece. The reader's time left while Narrate reads
    // (app-reader.js NARRATE_CPS) counts the same way.
    private static final float CHARS_PER_SECOND = 15f;
    private long msFor(long chars) {
        float rate = job == null ? 1f : Math.max(0.25f, job.rate);
        return (long) (chars * 1000f / (CHARS_PER_SECOND * rate));
    }
    private long charsBefore(int n) {
        long c = 0;
        if (job != null) for (int i = 0; i < n && i < job.items.length; i++) c += job.items[i].length();
        return c;
    }

    // The car's bar dragged: the start of the paragraph at that point.
    private void seekTime(long ms) {
        if (job == null || job.items.length == 0) return;
        float rate = Math.max(0.25f, job.rate);
        long want = (long) (Math.max(0, ms) / 1000f * CHARS_PER_SECOND * rate), c = 0;
        int to = job.items.length - 1;
        for (int i = 0; i < job.items.length; i++) {
            c += job.items[i].length();
            if (c > want) { to = i; break; }
        }
        if (job.blocks != null) while (to > 0 && job.blocks[to - 1] == job.blocks[to]) to--;
        move(to);
    }

    private int keptIndex = -1;

    // How far through the clip's text the piece being read starts, 0 to 1.
    private double through() {
        if (job == null || job.items.length == 0) return 0;
        long before = 0, all = 0;
        for (int i = 0; i < job.items.length; i++) {
            if (i < index) before += job.items[i].length();
            all += job.items[i].length();
        }
        return all == 0 ? 0 : (double) before / all;
    }

    private void foreground() {
        Notification n = notification();
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(NOTE, n);
    }

    private String sleepLabel() {
        long left = sleepAt - System.currentTimeMillis();
        return left > 0 ? "+15 min (" + Math.max(1, Math.round(left / 60000.0)) + " left)" : "Sleep 15 min";
    }

    private PendingIntent action(String name, int code) {
        Intent i = new Intent(this, SpeechService.class).setAction(name);
        return PendingIntent.getService(this, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    @SuppressWarnings("deprecation")
    private Notification notification() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            if (nm.getNotificationChannel(CHANNEL) == null) {
                NotificationChannel ch = new NotificationChannel(CHANNEL, "Narrate", NotificationManager.IMPORTANCE_LOW);
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
            b = new Notification.Builder(this, CHANNEL);
        } else b = new Notification.Builder(this);
        boolean playing = "playing".equals(state);
        Intent open = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (open != null) {
            open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
            b.setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        }
        String title = job == null ? "Narrate" : job.title;
        String text = job == null ? "" : subtitle();
        return b.setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(text)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOngoing(playing)
            .setShowWhen(false)
            .setDeleteIntent(action(STOP, 5))
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_previous, "Previous paragraph", action(PREV, 1)).build())
            .addAction(new Notification.Action.Builder(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                playing ? "Pause" : "Play", action(playing ? PAUSE : RESUME, 2)).build())
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_next, "Next paragraph", action(NEXT, 3)).build())
            .addAction(new Notification.Action.Builder(R.drawable.waypage_sleep, sleepLabel(), action(SLEEP_MORE, 6)).build())
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, "Stop", action(STOP, 4)).build())
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2))
            .build();
    }

    @Override
    public void onDestroy() {
        if (tts != null) tts.shutdown();
        tts = null;
        Car.idle(controls);
        if (hush != null) { hush.release(); hush = null; }
        if (louder != null) { louder.release(); louder = null; }
        if (wake != null && wake.isHeld()) wake.release();
        dropFocus();
        if (running == this) running = null;
        PipWindow.refresh();
        super.onDestroy();
    }
}
