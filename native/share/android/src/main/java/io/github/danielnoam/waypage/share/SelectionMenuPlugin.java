package io.github.danielnoam.waypage.share;

import android.app.Activity;
import android.content.Context;
import android.view.ActionMode;
import android.view.Menu;
import android.view.MenuInflater;
import android.view.View;
import android.view.Window;
import android.widget.PopupMenu;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Proxy;

/**
 * The phone's own Copy, Share and Select all bar over a text selection
 * (2026-12). While the reader is open the web view's floating menu is
 * given a stand-in that shows nothing, so the reader's own selection bar
 * is the only one; the selection and its handles stay. Off, for typing,
 * the phone's menu is back (it has Paste).
 *
 *   set({ hide })
 */
@CapacitorPlugin(name = "SelectionMenu")
public class SelectionMenuPlugin extends Plugin {
    private volatile boolean hide;
    private boolean wrapped;

    @PluginMethod
    public void set(PluginCall call) {
        hide = call.getBoolean("hide", false);
        Activity a = getActivity();
        if (a == null || !hide || wrapped) { call.resolve(); return; }
        a.runOnUiThread(() -> {
            if (!wrapped) wrap(a.getWindow());
            call.resolve();
        });
    }

    private void wrap(Window w) {
        final Window.Callback inner = w.getCallback();
        if (inner == null) return;
        wrapped = true;
        w.setCallback((Window.Callback) Proxy.newProxyInstance(Window.Callback.class.getClassLoader(),
            new Class<?>[] { Window.Callback.class }, (proxy, m, args) -> {
                if (hide && "onWindowStartingActionMode".equals(m.getName()) && args != null && args.length == 2
                        && args[0] instanceof ActionMode.Callback && Integer.valueOf(ActionMode.TYPE_FLOATING).equals(args[1])) {
                    try {
                        ActionMode q = quiet((ActionMode.Callback) args[0]);
                        if (q != null) return q;
                    } catch (RuntimeException ignored) { /* the phone's own menu, then */ }
                }
                try {
                    return m.invoke(inner, args);
                } catch (InvocationTargetException x) {
                    throw x.getCause();
                }
            }));
    }

    // The web view's own callback fills a real menu that's never shown.
    private ActionMode quiet(ActionMode.Callback cb) {
        Activity a = getActivity();
        View anchor = getBridge() == null ? null : getBridge().getWebView();
        if (a == null || anchor == null) return null;
        Quiet q = new Quiet(a, new PopupMenu(a, anchor).getMenu(), cb);
        return cb.onCreateActionMode(q, q.getMenu()) ? q : null;
    }

    private static final class Quiet extends ActionMode {
        private final Context context;
        private final Menu menu;
        private final ActionMode.Callback cb;
        private CharSequence title, subtitle;
        private View custom;
        private boolean done;

        Quiet(Context context, Menu menu, ActionMode.Callback cb) {
            this.context = context;
            this.menu = menu;
            this.cb = cb;
            setType(ActionMode.TYPE_FLOATING);
        }

        @Override public void setTitle(CharSequence t) { title = t; }
        @Override public void setTitle(int resId) { title = context.getString(resId); }
        @Override public void setSubtitle(CharSequence t) { subtitle = t; }
        @Override public void setSubtitle(int resId) { subtitle = context.getString(resId); }
        @Override public void setCustomView(View v) { custom = v; }
        @Override public void invalidate() { if (!done) cb.onPrepareActionMode(this, menu); }
        @Override public void finish() {
            if (done) return;
            done = true;
            cb.onDestroyActionMode(this);
        }
        @Override public Menu getMenu() { return menu; }
        @Override public CharSequence getTitle() { return title; }
        @Override public CharSequence getSubtitle() { return subtitle; }
        @Override public View getCustomView() { return custom; }
        @Override public MenuInflater getMenuInflater() { return new MenuInflater(context); }
    }

    @Override
    protected void handleOnDestroy() {
        hide = false;
    }
}
