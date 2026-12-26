// Waypage: a list of servers an extension keeps (2026-11). Catalogs,
// WebDAV and Audiobookshelf each keep one: the servers on this device with
// their passwords or tokens, the ones removed (so sync doesn't bring them
// back), what sync sends (never a password or token) and how another
// device's list is taken in. One copy, so a guard written for one of them
// holds for all three.
//
//   const S = Waypage.servers({ key, clean, secrets })
//     key       where the list is kept; the removed ones go under key + ".gone"
//     clean     (server) => the record as it is stored
//     secrets   the fields that never leave this device: ["pass"]
//   S.all()                 the stored records, secrets and all
//   S.write(list)           stores them (no one is told)
//   S.add(s)                cleans, stamps and stores one; returns the record
//   S.change(id, fn)        replaces one with fn(record)
//   S.remove(id)            removes it and remembers when
//   S.shared()              { v: 1, list (no secrets), gone }, as sync sends it
//   S.mergeIn(doc)          another device's list taken in; true when it changed this one
//   S.changed(fn) / S.tell()   fn() whenever the list changes
//   S.list()                copies of the records
//   S.update(s)             changes the fields given
//   Waypage.servers.same(a, b)   whether address b is the server at address a
//   Waypage.servers.host(url, port)   its host, without www. (`port`: and its port)
//   Waypage.servers.home(url)    whether it's on the home network, so usually plain http
//   Waypage.servers.basic(s)     the Authorization a username and password make, or ""
//   Waypage.servers.newId(c)     an id for a new one, starting with the letter c
//   Waypage.servers.plain(html)  the text of what a server says about a book
(function () {
  const C = (window.Waypage = window.Waypage || {});
  const read = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? d : v; } catch (e) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full: it stays as it was */ } };

  // A login goes only to the server it was given for: the same origin, or
  // the same host moved up to https, never down and never another host.
  const same = (a, b) => {
    try {
      const x = new URL(a), y = new URL(b);
      return x.origin === y.origin || (y.protocol === "https:" && x.hostname === y.hostname);
    } catch (e) { return false; }
  };

  const host = (u, port) => { try { const x = new URL(u); return (port ? x.host : x.hostname).replace(/^www\./, ""); } catch (e) { return String(u || ""); } };
  const home = (url) => { try { return /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1|[^.]+$|.*\.(local|lan|home|internal)$)/i.test(new URL(url).hostname); } catch (e) { return false; } };
  const basic = (s) => (s && s.user ? "Basic " + btoa(unescape(encodeURIComponent(s.user + ":" + s.pass))) : "");
  const newId = (c) => c + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const plain = (html) => new DOMParser().parseFromString("<body>" + String(html || ""), "text/html").body.textContent.replace(/\s+/g, " ").trim();

  function servers({ key, clean, secrets }) {
    const GONE = key + ".gone"; // { id: when it was removed }
    const all = () => { const v = read(key, []); return Array.isArray(v) ? v : []; };
    const gone = () => { const v = read(GONE, {}); return v && typeof v === "object" ? v : {}; };
    const write = (list) => put(key, list);
    const watchers = [];
    const changed = (fn) => { watchers.push(fn); };
    const tell = () => { for (const fn of watchers) { try { fn(); } catch (e) { console.error(e); } } };
    const none = Object.fromEntries(secrets.map((k) => [k, ""]));
    const kept = (s) => Object.fromEntries(secrets.map((k) => [k, s[k]]));

    function add(s) { const x = clean({ ...s, at: Date.now() }); write([...all(), x]); tell(); return x; }
    function change(id, fn) { write(all().map((x) => (x.id === id ? fn(x) : x))); tell(); }
    const list = () => all().map((s) => ({ ...s }));
    const update = (s) => change(s.id, (x) => clean({ ...x, ...s, at: Date.now() }));
    function remove(id) {
      write(all().filter((x) => x.id !== id));
      put(GONE, { ...gone(), [id]: Date.now() });
      tell();
    }
    const shared = () => ({ v: 1, list: all().map((s) => { const o = { ...s }; for (const k of secrets) delete o[k]; return o; }), gone: gone() });
    // The newer of each wins, and one removed anywhere goes. A password or
    // token here stays here, and only while the newer record is the same
    // user on the same server: a changed address never takes it along.
    function mergeIn(doc) {
      if (!doc || !Array.isArray(doc.list)) return false;
      const away = { ...gone() };
      for (const [id, at] of Object.entries(doc.gone || {})) if (typeof at === "number" && !(away[id] >= at)) away[id] = at;
      const mine = new Map(all().map((s) => [s.id, s]));
      for (const r of doc.list) {
        if (!r || !r.id || !/^https?:\/\//i.test(r.url || "")) continue;
        const at = Number(r.at) || 0, here = mine.get(r.id);
        if (!here) mine.set(r.id, clean({ ...r, ...none, at }));
        else if (at > (here.at || 0)) mine.set(r.id, clean({ ...r, ...(r.user === here.user && same(here.url, r.url) ? kept(here) : none), at }));
      }
      for (const [id, at] of Object.entries(away)) { const s = mine.get(id); if (s && (s.at || 0) <= at) mine.delete(id); }
      const before = JSON.stringify(all());
      const next = [...mine.values()];
      put(GONE, away);
      if (JSON.stringify(next) === before) return false;
      write(next);
      tell();
      return true;
    }
    return { all, list, write, add, change, update, remove, shared, mergeIn, changed, tell };
  }
  Object.assign(servers, { same, host, home, basic, newId, plain });
  C.servers = servers;
})();
