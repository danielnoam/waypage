package io.github.danielnoam.waypage.share;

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
 *                                          fallback is fetched instead when url is a 404
 *   abi()                                  { abi }: the phone's own CPU type, for its APK
 *   pauseFetch()                           stops it where it is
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
        DownloadService.onStop = () -> notifyListeners("stop", new JSObject());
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
        if (holding) pretendSoon();
    }

    @Override
    protected void handleOnStart() {
        boolean was = stopped;
        stopped = false;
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
    // the rest. Resolves to { uri }; rejects with code PAUSED when paused.
    private volatile boolean fetchStop;
    private volatile Thread fetching;

    @PluginMethod
    public void fetch(PluginCall call) {
        String url = call.getString("url"), name = call.getString("path"), fallback = call.getString("fallback");
        if (url == null || name == null || name.contains("/")) {
            call.reject("No file to fetch");
            return;
        }
        if (fetching != null) {
            call.reject("Already fetching");
            return;
        }
        fetchStop = false;
        fetching = new Thread(() -> {
            try {
                File done = new File(getContext().getCacheDir(), name);
                if (!done.exists() || done.length() == 0) {
                    try {
                        fetchInto(url, name, done, true);
                    } catch (NotFound e) {
                        if (fallback == null) throw e;
                        fetchInto(fallback, name, done, true);
                    }
                }
                JSObject o = new JSObject();
                o.put("uri", Uri.fromFile(done).toString());
                call.resolve(o);
            } catch (Paused e) {
                call.reject("Paused", "PAUSED");
            } catch (Exception e) {
                call.reject("The download didn't finish", e);
            } finally {
                fetching = null;
            }
        });
        fetching.start();
    }

    @PluginMethod
    public void pauseFetch(PluginCall call) {
        fetchStop = true;
        call.resolve();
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

    private void fetchInto(String url, String name, File done, boolean again) throws Exception {
        File part = new File(done.getPath() + ".part");
        long have = part.exists() ? part.length() : 0;
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000);
        c.setReadTimeout(30000);
        if (have > 0) c.setRequestProperty("Range", "bytes=" + have + "-");
        try {
            int code = c.getResponseCode();
            if (code == 416 && have > 0 && again) {
                part.delete();
                fetchInto(url, name, done, false);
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
                    part.delete();
                    if (!again) throw new IOException("The server sent the wrong part");
                    fetchInto(url, name, done, false);
                    return;
                }
            } else have = 0;
            long length = c.getContentLengthLong();
            long total = length < 0 ? -1 : have + length;
            try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part, have > 0)) {
                byte[] buf = new byte[64 * 1024];
                long got = have, told = 0;
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    got += n;
                    if (got - told >= 128 * 1024) {
                        told = got;
                        fetched(name, got, total);
                    }
                    if (fetchStop) {
                        fetched(name, got, total);
                        throw new Paused();
                    }
                }
                fetched(name, got, total);
            }
        } finally {
            c.disconnect();
        }
        if (!part.renameTo(done)) throw new IOException("Couldn't keep the file");
    }

    private void fetched(String name, long bytes, long total) {
        JSObject o = new JSObject();
        o.put("path", name);
        o.put("bytes", bytes);
        o.put("total", total);
        notifyListeners("fetched", o);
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
