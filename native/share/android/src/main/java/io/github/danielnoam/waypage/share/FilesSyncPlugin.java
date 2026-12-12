package io.github.danielnoam.waypage.share;

import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Sync's files (2026-12): a book read from outside goes up whole as an
 * asset of a draft release in the waypage-data repo, and comes down on
 * another device. Both here, not in the WebView: uploads.github.com answers
 * no browser, and an asset's download moves on to a storage host that a
 * page can't read and that refuses GitHub's token, so the redirect is
 * followed by hand without it. Streams from and to files, never through
 * the bridge, so a big PDF doesn't sit in memory.
 */
@CapacitorPlugin(name = "FilesSync")
public class FilesSyncPlugin extends Plugin {
    private volatile boolean cancelled;
    private volatile HttpURLConnection current;

    private static class Failed extends Exception {
        final int code;
        Failed(int code, String text) {
            super(text == null || text.isEmpty() ? "HTTP " + code : text);
            this.code = code;
        }
    }

    // { id, uri, size, token, url } -> GitHub's asset, { id, name, size, ... }.
    @PluginMethod
    public void upload(PluginCall call) {
        String id = call.getString("id", "");
        String uri = call.getString("uri");
        String url = call.getString("url");
        String token = call.getString("token");
        long size = call.getLong("size", 0L);
        if (uri == null || token == null || url == null || !url.startsWith("https://uploads.github.com/repos/")) {
            call.reject("No file");
            return;
        }
        cancelled = false;
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                Uri u = Uri.parse(uri);
                long total = size;
                try (AssetFileDescriptor fd = getContext().getContentResolver().openAssetFileDescriptor(u, "r")) {
                    if (fd != null && fd.getLength() > 0) total = fd.getLength();
                } catch (Exception e) {
                    // The size the app had.
                }
                if (total <= 0) throw new Failed(0, "No size");
                c = (HttpURLConnection) new URL(url).openConnection();
                current = c;
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setConnectTimeout(30000);
                c.setReadTimeout(300000);
                c.setRequestProperty("Authorization", "Bearer " + token);
                c.setRequestProperty("Accept", "application/vnd.github+json");
                c.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
                c.setRequestProperty("Content-Type", "application/octet-stream");
                c.setFixedLengthStreamingMode(total);
                try (InputStream in = getContext().getContentResolver().openInputStream(u); OutputStream o = c.getOutputStream()) {
                    if (in == null) throw new Failed(0, "Can't read the file");
                    copy(id, in, o, total);
                }
                int code = c.getResponseCode();
                String said = text(c);
                if (code != 201 && code != 200) throw new Failed(code, said);
                call.resolve(new JSObject(said));
            } catch (Failed f) {
                call.reject(f.getMessage(), cancelled ? "cancelled" : String.valueOf(f.code));
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()), cancelled ? "cancelled" : "network");
            } finally {
                current = null;
                if (c != null) c.disconnect();
            }
        }).start();
    }

    // { id, url (the asset on api.github.com), token, name } -> { uri, size }
    // of the file in the cache.
    @PluginMethod
    public void download(PluginCall call) {
        String id = call.getString("id", "");
        String url = call.getString("url");
        String token = call.getString("token");
        String name = call.getString("name");
        if (url == null || token == null || name == null || !url.startsWith("https://api.github.com/repos/") || !name.matches("[A-Za-z0-9._-]{1,80}")) {
            call.reject("No file");
            return;
        }
        File out = new File(getContext().getCacheDir(), "filesync-" + name);
        cancelled = false;
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL(url).openConnection();
                current = c;
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(30000);
                c.setReadTimeout(120000);
                c.setRequestProperty("Authorization", "Bearer " + token);
                c.setRequestProperty("Accept", "application/octet-stream");
                c.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
                int code = c.getResponseCode();
                for (int hops = 0; code >= 300 && code < 400 && hops < 5; hops++) {
                    String to = c.getHeaderField("Location");
                    c.disconnect();
                    if (to == null || !to.startsWith("https://")) throw new Failed(code, "Bad redirect");
                    c = (HttpURLConnection) new URL(to).openConnection();
                    current = c;
                    c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(30000);
                    c.setReadTimeout(120000);
                    code = c.getResponseCode();
                }
                if (code != 200) throw new Failed(code, text(c));
                long total = c.getContentLengthLong();
                try (InputStream in = c.getInputStream(); OutputStream o = new FileOutputStream(out)) {
                    copy(id, in, o, total);
                }
                JSObject res = new JSObject();
                res.put("uri", Uri.fromFile(out).toString());
                res.put("size", out.length());
                call.resolve(res);
            } catch (Failed f) {
                out.delete();
                call.reject(f.getMessage(), cancelled ? "cancelled" : String.valueOf(f.code));
            } catch (Exception e) {
                out.delete();
                call.reject(String.valueOf(e.getMessage()), cancelled ? "cancelled" : "network");
            } finally {
                current = null;
                if (c != null) c.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        cancelled = true;
        HttpURLConnection c = current;
        if (c != null) new Thread(c::disconnect).start();
        call.resolve();
    }

    private void copy(String id, InputStream in, OutputStream o, long total) throws java.io.IOException {
        byte[] buf = new byte[1 << 16];
        long done = 0, told = 0;
        int n;
        while ((n = in.read(buf)) > 0) {
            if (cancelled) throw new java.io.IOException("cancelled");
            o.write(buf, 0, n);
            done += n;
            if (done - told >= (1 << 20)) {
                told = done;
                JSObject p = new JSObject();
                p.put("id", id);
                p.put("done", done);
                p.put("total", total);
                notifyListeners("progress", p);
            }
        }
    }

    private static String text(HttpURLConnection c) {
        try {
            InputStream in = c.getResponseCode() < 400 ? c.getInputStream() : c.getErrorStream();
            if (in == null) return "";
            try (InputStream s = in) {
                ByteArrayOutputStream b = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = s.read(buf)) > 0) b.write(buf, 0, n);
                return b.toString(StandardCharsets.UTF_8.name());
            }
        } catch (Exception e) {
            return "";
        }
    }
}
