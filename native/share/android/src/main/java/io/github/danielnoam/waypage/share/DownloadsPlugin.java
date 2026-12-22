package io.github.danielnoam.waypage.share;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.View;
import android.webkit.WebView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Downloads (src/app.js, 0.27.9): keeps the app running while pages are
 * saved, through DownloadService.
 *
 *   update({ title, text, done, total })   starts or updates it
 *   stop()                                 once nothing is left
 *   fetch({ url, path, fallback })         a file into the cache, resumable (1.23.0);
 *                                          fallback is fetched instead when url is a 404;
 *                                          { ready, failed, text } too, for the
 *                                          notification it ends with, app away
 *   abi()                                  { abi }: the phone's own CPU type, for its APK
 *   pauseFetch()                           stops it where it is
 *   cancelFetch({ path })                  ends it at once, deletes what came
 *   fetchState({ path })                   { state: running | ready | part | none, uri }
 *   openedToInstall()                      { install }: from that notification, once
 *
 *   pretendShown()                         the app's page counts as shown (below)
 *
 * and a "stop" event when the notification's Stop is tapped,
 * "fetched" { path, bytes, total } as a fetch comes in, and "away"
 * { on } (below).
 *
 * Saving goes on in the background (2026-11). The foreground service keeps
 * the app's process up, but the page's JavaScript runs in WebView's renderer,
 * another process, whose priority by default is waived once no WebView is
 * on screen: Android then treats it as a cached app and can freeze it, so a
 * save paused whenever the app was left. While the service runs, the app's
 * WebView asks for its renderer to stay important even when not shown
 * (setRendererPriorityPolicy, Android 8+). And Chromium slows a hidden page's
 * timers (once a second, once a minute after five minutes), so with the app
 * away and something saving, the WebView is told its window is shown again
 * (as cordova-plugin-background-mode does). The page must not take that for
 * the person coming back (the app lock, sync, an update waiting to install
 * all act on it): "away" { on: true } tells the page first, which keeps
 * `document.hidden` true and answers with pretendShown(); "away" { on:
 * false } comes when the app is really back (handleOnStart).
 */
@CapacitorPlugin(name = "Downloads")
public class DownloadsPlugin extends Plugin {

    private static final String TAG = "WaypageDownloads";
    private boolean asked;
    // Saving now (the service asked for), and the app put away.
    private boolean holding;
    private boolean stopped;
    private final Handler main = new Handler(Looper.getMainLooper());

    @Override
    public void load() {
        live = this;
        readIntent();
        DownloadService.onStop = () -> {
            DownloadsPlugin p = live;
            if (p != null) p.notifyListeners("stop", new JSObject());
            else letGo(null, "Paused", "PAUSED");
        };
        DownloadService.onEnd = () -> main.post(() -> hold(false));
    }

    // While saving, the renderer stays important when not shown, and with
    // the app away the page is asked whether it may be shown (pretend()).
    private void hold(boolean on) {
        if (holding == on) return;
        holding = on;
        WebView w = getBridge() != null ? getBridge().getWebView() : null;
        if (w == null) return;
        if (Build.VERSION.SDK_INT >= 26) w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, !on);
        Log.d(TAG, "saving " + (on ? "started" : "ended") + ", app " + (stopped ? "away" : "open"));
        if (on && stopped) pretendSoon();
        // Nothing left to save with the app away: the page is hidden again,
        // as it really is.
        if (!on && stopped) w.dispatchWindowVisibilityChanged(View.GONE);
    }

    // A moment after the app is left, so the page has had its own "hidden"
    // first (flushing what it writes on leaving).
    private void pretendSoon() {
        main.postDelayed(() -> {
            if (!holding || !stopped) return;
            JSObject o = new JSObject();
            o.put("on", true);
            notifyListeners("away", o);
        }, 1500);
    }

    // The page has noted that it is away, so it can be shown without taking
    // it for the person coming back.
    @PluginMethod
    public void pretendShown(PluginCall call) {
        main.post(() -> {
            WebView w = getBridge() != null ? getBridge().getWebView() : null;
            if (w != null && holding && stopped) {
                w.dispatchWindowVisibilityChanged(View.VISIBLE);
                Log.d(TAG, "page shown while away, for saving");
            }
            call.resolve();
        });
    }

    @Override
    protected void handleOnStop() {
        stopped = true;
        shown = false;
        if (holding) pretendSoon();
    }

    @Override
    protected void handleOnStart() {
        boolean was = stopped;
        stopped = false;
        shown = true;
        DownloadService.clearEnded(getContext());
        if (!was) return;
        JSObject o = new JSObject();
        o.put("on", false);
        notifyListeners("away", o);
    }

    @PluginMethod
    public void update(PluginCall call) {
        askToNotify();
        main.post(() -> hold(true));
        DownloadService.show(getContext(), call.getString("title", "Saving"), call.getString("text", ""),
            call.getInt("done", 0), call.getInt("total", 0));
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        DownloadService.end();
        // Also when the service never started (not allowed from the background).
        main.post(() -> hold(false));
        call.resolve();
    }

    // The app's update (1.23.0): downloaded here, not by the WebView, so a
    // pause keeps what came (path.part) and the next fetch asks only for
    // the rest. Resolves to { uri }; rejects with code PAUSED when paused,
    // CANCELLED when cancelled.
    //
    // One at a time, and it belongs to the app, not to this plugin: with the
    // app swept away while DownloadService runs, Android ends the page and
    // keeps the process, so the next page's fetch of the same file joins it.
    private static final class Fetch {
        final String url, name, fallback;
        PluginCall call;
        // What the notification says at the end, when the app is away.
        String ready, failed, text;
        // Paused or cancelled: from then on it writes nothing more, as its
        // file may be the next fetch's.
        boolean stop;
        HttpURLConnection conn;
        long bytes;

        Fetch(PluginCall c, String url, String name, String fallback) {
            this.url = url;
            this.name = name;
            this.fallback = fallback;
            join(c);
        }

        void join(PluginCall c) {
            call = c;
            ready = c.getString("ready");
            failed = c.getString("failed");
            text = c.getString("text", "");
        }
    }

    private static final Object LOCK = new Object();
    private static Fetch current;
    // The page's plugin, and whether the app is on screen.
    private static volatile DownloadsPlugin live;
    private static volatile boolean shown;

    @PluginMethod
    public void fetch(PluginCall call) {
        String url = call.getString("url"), name = call.getString("path"), fallback = call.getString("fallback");
        if (url == null || badName(name)) {
            call.reject("No file to fetch");
            return;
        }
        Context app = getContext().getApplicationContext();
        Fetch f;
        synchronized (LOCK) {
            if (current != null) {
                if (current.name.equals(name)) current.join(call);
                else call.reject("Already fetching");
                return;
            }
            f = current = new Fetch(call, url, name, fallback);
        }
        DownloadService.clearEnded(app);
        new Thread(() -> run(app, f)).start();
    }

    private static boolean badName(String name) {
        return name == null || name.isEmpty() || name.contains("/") || name.startsWith(".");
    }

    private static void run(Context app, Fetch f) {
        File done = new File(app.getCacheDir(), f.name);
        Exception failed = null;
        try {
            if (!done.exists() || done.length() == 0) {
                try {
                    fetchInto(f, f.url, done, true);
                } catch (NotFound e) {
                    if (f.fallback == null) throw e;
                    fetchInto(f, f.fallback, done, true);
                }
            }
        } catch (Exception e) {
            failed = e;
        }
        PluginCall call;
        synchronized (LOCK) {
            // Paused or cancelled: letGo has answered.
            if (f.stop) return;
            current = null;
            call = f.call;
        }
        if (!shown && f.ready != null) DownloadService.ended(app, failed == null ? f.ready : f.failed, f.text, failed == null);
        // No page left to end the service.
        if (live == null) DownloadService.end();
        if (failed != null) call.reject("The download didn't finish", failed);
        else {
            JSObject o = new JSObject();
            o.put("uri", Uri.fromFile(done).toString());
            call.resolve(o);
        }
    }

    // Stops the fetch and answers for it now. Its thread may be waiting on
    // a server that sends nothing, which closing the connection doesn't
    // always end, so it is let go: it writes no more, and ends by itself.
    private static void letGo(String name, String said, String code) {
        PluginCall was;
        synchronized (LOCK) {
            Fetch f = current;
            if (f == null || (name != null && !f.name.equals(name))) return;
            f.stop = true;
            current = null;
            was = f.call;
            HttpURLConnection c = f.conn;
            if (c != null) new Thread(c::disconnect).start();
        }
        was.reject(said, code);
    }

    @PluginMethod
    public void pauseFetch(PluginCall call) {
        letGo(null, "Paused", "PAUSED");
        call.resolve();
    }

    // Ends it and deletes what came.
    @PluginMethod
    public void cancelFetch(PluginCall call) {
        String name = call.getString("path");
        if (badName(name)) {
            call.reject("No file to cancel");
            return;
        }
        letGo(name, "Cancelled", "CANCELLED");
        synchronized (LOCK) {
            new File(getContext().getCacheDir(), name + ".part").delete();
            new File(getContext().getCacheDir(), name).delete();
        }
        call.resolve();
    }

    @PluginMethod
    public void fetchState(PluginCall call) {
        String name = call.getString("path");
        if (badName(name)) {
            call.reject("No file");
            return;
        }
        File done = new File(getContext().getCacheDir(), name);
        JSObject o = new JSObject();
        synchronized (LOCK) {
            if (current != null && current.name.equals(name)) o.put("state", "running");
            else if (done.length() > 0) {
                o.put("state", "ready");
                o.put("uri", Uri.fromFile(done).toString());
            } else o.put("state", new File(done.getPath() + ".part").length() > 0 ? "part" : "none");
        }
        call.resolve(o);
    }

    // Opened from the "tap to install" notification: told once. Android
    // hands an old intent back when the app is reopened from recents.
    private boolean toInstall;

    @PluginMethod
    public void openedToInstall(PluginCall call) {
        JSObject o = new JSObject();
        o.put("install", toInstall);
        toInstall = false;
        call.resolve(o);
    }

    private void readIntent() {
        Intent i = getActivity() != null ? getActivity().getIntent() : null;
        if (i == null || !i.getBooleanExtra(DownloadService.INSTALL, false)) return;
        i.removeExtra(DownloadService.INSTALL);
        toInstall = (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0;
    }

    @Override
    protected void handleOnDestroy() {
        if (live == this) live = null;
    }

    private static class Paused extends Exception {}
    private static class NotFound extends IOException {
        NotFound() { super("HTTP 404"); }
    }

    // A release has an APK per CPU type beside the universal one
    // (Waypage-arm64-v8a.apk); the updater asks which is this phone's.
    @PluginMethod
    public void abi(PluginCall call) {
        JSObject o = new JSObject();
        o.put("abi", Build.SUPPORTED_ABIS.length > 0 ? Build.SUPPORTED_ABIS[0] : "");
        call.resolve(o);
    }

    private static void fetchInto(Fetch f, String url, File done, boolean again) throws Exception {
        File part = new File(done.getPath() + ".part");
        long have = part.exists() ? part.length() : 0;
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(30000);
        if (have > 0) c.setRequestProperty("Range", "bytes=" + have + "-");
        synchronized (LOCK) {
            if (f.stop) throw new Paused();
            f.conn = c;
        }
        try {
            int code = c.getResponseCode();
            if (code == 416 && have > 0 && again) {
                drop(f, part);
                fetchInto(f, url, done, false);
                return;
            }
            if (code == 404) throw new NotFound();
            if (code != 200 && code != 206) throw new IOException("HTTP " + code);
            // A server that sends the whole file starts it over; another
            // part than the one asked for, and it's asked for whole.
            if (code == 206) {
                String range = c.getHeaderField("Content-Range");
                if (range == null || !range.startsWith("bytes " + have + "-")) {
                    c.disconnect();
                    drop(f, part);
                    if (!again) throw new IOException("The server sent the wrong part");
                    fetchInto(f, url, done, false);
                    return;
                }
            } else have = 0;
            long length = c.getContentLengthLong();
            long total = length < 0 ? -1 : have + length;
            try (InputStream in = c.getInputStream(); FileOutputStream out = open(f, part, have > 0)) {
                byte[] buf = new byte[64 * 1024];
                long got = have, told = 0;
                int n;
                while ((n = in.read(buf)) > 0) {
                    synchronized (LOCK) {
                        if (f.stop) throw new Paused();
                        out.write(buf, 0, n);
                    }
                    got += n;
                    if (got - told >= 128 * 1024) {
                        told = got;
                        fetched(f, got, total);
                    }
                }
                fetched(f, got, total);
                // Cut short is not done, even where the read just ends.
                if (total > 0 && got < total) throw new IOException("Only " + got + " of " + total);
            }
        } finally {
            c.disconnect();
        }
        synchronized (LOCK) {
            if (f.stop) throw new Paused();
            if (!part.renameTo(done)) throw new IOException("Couldn't keep the file");
        }
    }

    private static FileOutputStream open(Fetch f, File part, boolean append) throws Exception {
        synchronized (LOCK) {
            if (f.stop) throw new Paused();
            return new FileOutputStream(part, append);
        }
    }

    private static void drop(Fetch f, File part) throws Exception {
        synchronized (LOCK) {
            if (f.stop) throw new Paused();
            part.delete();
        }
    }

    private static void fetched(Fetch f, long bytes, long total) {
        synchronized (LOCK) { if (f.stop) return; }
        DownloadsPlugin p = live;
        if (p == null) {
            // No page to tell the notification: every percent, from here.
            if (total > 0 && bytes * 100 / total != f.bytes * 100 / total) DownloadService.moved((int) (bytes * 1000 / total), 1000);
        }
        f.bytes = bytes;
        if (p == null) return;
        JSObject o = new JSObject();
        o.put("path", f.name);
        o.put("bytes", bytes);
        o.put("total", total);
        p.notifyListeners("fetched", o);
    }

    // Android 13 hides the progress notification until it's allowed; asked
    // once a run of the app, at the first download.
    private void askToNotify() {
        if (asked || Build.VERSION.SDK_INT < 33 || getActivity() == null) return;
        asked = true;
        String p = "android.permission.POST_NOTIFICATIONS";
        if (getContext().checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) getActivity().requestPermissions(new String[] { p }, 2709);
    }
}
