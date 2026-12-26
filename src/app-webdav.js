// Waypage: the WebDAV extension's place (2026-11). A folder on a server
// (src/webdav.js: Nextcloud, a NAS) in the sidebar: its folders to open,
// its books as covers, found by name. A book is downloaded into the
// Library, to read offline, and is marked as there from then on. Its page
// in Settings › Extensions lists the servers to change or remove. Shell
// file, loaded only once the extension is on, after app-shelves.js, which
// has what it shares with the other places of books.

// Where in the server: the folders walked into (‹ goes up one).
const wd = { key: "", stack: [], folders: [], books: [], busy: false, error: "" };

function webdavWhy(e) {
  const m = (e && e.message) || "";
  if (m === "login") return t("It asks for a login. Check the username and password in Settings › Extensions › WebDAV.");
  if (m === "browser") return t("This browser can't reach it. It opens in Waypage on your phone.");
  if (m === "not webdav") return t("That address isn't a WebDAV folder. Look for the server's WebDAV address.");
  if (m === "gone") return t("That folder isn't on the server any more.");
  return t("Couldn't reach it. Check your connection and try again.");
}

const wdShelf = serverShelf({ id: "webdav", at: wd, why: webdavWhy, draw: webdavDraw,
  api: C.webdav, pick: "waypage.webdav.pick", menu: "addWebdav",
  label: t("Server"), add: t("Add a server"), yours: t("Your servers"), says: passwordSays,
  search: { label: t("Find in this folder"), hint: () => t("Find in this folder") },
  typed: () => webdavDraw() });

function webdavLoad(s) {
  const at = wd.stack[wd.stack.length - 1];
  Object.assign(wd, { folders: [], books: [] });
  return wdShelf.read(async () => {
    const got = await C.webdav.read(s, at.url);
    return () => { wd.folders = got.folders; wd.books = got.books; };
  });
}

// Whether a book is in the Library already: by its address on the server.
const webdavHas = (b) => state.pages.find((p) => p.webdav === b.url) || null;

async function webdavAdd(s, b) {
  const had = webdavHas(b);
  if (had) { openPage(had.id); return; }
  if (!navigator.onLine) { toast(t("You're offline. Add it when you're back online.")); return; }
  toast(t("Downloading “{replace}”…", { replace: b.name.replace(/\.[a-z0-9]+$/i, "") }));
  let got;
  try {
    got = await C.webdav.bytes(s, b.url, b.name);
    if (got.status === 401 || got.status === 403) throw new C.webdav.DavError("login");
    if (got.status !== 200) throw new Error("HTTP " + got.status);
  } catch (e) {
    toast(e instanceof C.webdav.DavError ? webdavWhy(e) : t("Couldn't download it just now. Try again later."));
    return;
  }
  const file = new File([got.blob], b.name, { type: got.blob.type || got.type || "" });
  await openFile(file, null, true, null, {});
  const p = fileLike(file.name, file.size, null);
  if (p && !p.webdav) {
    p.webdav = b.url;
    await C.store.writeIndex(state.pages);
  }
  webdavDraw();
}

const webdavTitle = (b) => b.name.replace(/\.[a-z0-9]{1,8}$/i, "").replace(/[_]+/g, " ").trim() || b.name;
const webdavCover = (s, b) => (b.cover ? () => C.webdav.cover(s, b) : null);
function webdavBook(s, b) {
  const title = webdavTitle(b);
  return shelfBook({ key: "wd:" + b.url, title, art: shelfCover(title, webdavCover(s, b)), had: webdavHas(b),
    facts: C.webdav.KINDS[b.kind] + (b.size ? " · " + webdavSize(b.size) : ""), onclick: () => openMenu("webdavBook", { server: s, book: b }) });
}
const webdavSize = (n) => (n >= 1e9 ? (n / 1e9).toFixed(1) + " GB" : n >= 1e6 ? Math.max(1, Math.round(n / 1e6)) + " MB" : Math.max(1, Math.round(n / 1e3)) + " KB");

// The WebDAV place: which server (or Add a server…), where you are in it,
// its folders, its books.
function webdavDraw() {
  if (state.place !== "webdav") return;
  const S = wdShelf, s = S.now();
  if (!s) {
    S.bare(shelfEmpty(t("No servers yet"), t("A folder of books on Nextcloud, a NAS or any WebDAV server. A password stays on this device."), t("Add a server"), () => openMenu("addWebdav")));
    return;
  }
  if (s.user && !s.pass) { S.askPassword(s, t("Add a server…"), t("Servers sync without their passwords, so each device asks once.")); return; }
  const reload = () => webdavLoad(s);
  if (wd.key !== s.id + " " + s.url) {
    Object.assign(wd, { key: s.id + " " + s.url, stack: [{ url: s.url, title: s.title }], folders: [], books: [], busy: false, error: "" });
    setTimeout(reload, 0);
  }
  const q = S.words().toLowerCase();
  const folders = wd.folders.filter((f) => !q || f.name.toLowerCase().includes(q));
  const books = wd.books.filter((b) => !q || b.name.toLowerCase().includes(q));
  S.paint(shelfTools(S.picker(s, t("Add a server…"))),
    S.where(reload),
    S.folders(folders.map((f) => ({ url: f.url, title: f.name })), (f) => { S.clear(); S.open(f.url, f.title, reload); }),
    books.length ? shelfGrid(books.map((b) => webdavBook(s, b))) : null,
    S.line(t("Reading {site}…", { site: wd.stack[wd.stack.length - 1].title })),
    S.failed ? shelfMore(t("Try again"), reload) : null,
    S.idle && !folders.length && !books.length ? shelfNone(q ? t("Nothing here matches that.") : t("No books or folders here.")) : null);
}

// A book's sheet: its name, kind and size, then Add to your Library (or
// Open it, once it's there).
function webdavSheet() {
  const { server: s, book: b } = state.menu.page;
  const had = webdavHas(b);
  const title = webdavTitle(b);
  const when = b.modified ? new Date(b.modified).toLocaleDateString(i18n.lang, { year: "numeric", month: "short", day: "numeric" }) : "";
  return shelfSheet({ art: shelfSheetCover(title, webdavCover(s, b)), title, lines: [b.name],
    facts: [C.webdav.KINDS[b.kind], b.size ? webdavSize(b.size) : "", when].filter(Boolean).join(" · ") },
    el("button", { class: "btn-primary", type: "button", onclick: async () => { await back(); webdavAdd(s, b); } }, had ? t("Open it") : t("Add to your Library")),
    el("p", { class: "footnote" }, had ? t("It's in your library already.") : t("It downloads from {title} into your Library, to read offline.", { title: s.title })));
}
MENUS.webdavBook = { label: t("Book"), build: () => webdavSheet() };

// Add a server, or change or remove one (`state.menu.page`).
function webdavServerSheet() {
  const had = state.menu && state.menu.page && state.menu.page.id ? state.menu.page : null;
  return serverSheet({ had, title: t("Add a server"), addr: t("Folder address (WebDAV)"),
    help: t("On Nextcloud it's under Files › Settings › WebDAV, and an app password is safer than your own. A password stays on this device."),
    go: had ? t("Save") : t("Add the server"), busy: t("Reading the folder…"), why: webdavWhy,
    address(url) {
      const at = C.webdav.folderUrl(url);
      if (!at) throw new C.webdav.DavError("not webdav");
      return at;
    },
    async save(s) {
      await C.webdav.read(s, s.url);
      const kept = had ? { ...s, title: had.title } : C.webdav.add(s);
      if (had) C.webdav.update(kept);
      await wdShelf.kept(kept, !had);
    },
    remove: had && { label: t("Remove this server"), ask: t("Remove {title}? Books you added from it stay in your Library.", { title: had.title }), run: C.webdav.remove } });
}
MENUS.addWebdav = { label: t("Add a server"), build: () => webdavServerSheet() };

EXT_PLACES.webdav = webdavDraw;
EXT_PAGES.webdav = wdShelf.page;
webdavDraw();
