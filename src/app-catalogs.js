// Waypage: the Catalogs extension's place (2026-11). Catalogs the person
// adds (src/opds.js) get a place of their own in the sidebar (Daniel:
// Discover is for what Waypage ships): their folders to open, their books
// as covers, their own search. A book's sheet is Discover's, and Add the
// book downloads its file into the Library, the way Gutenberg's books come.
// Its page in Settings › Extensions lists them to change or remove. Shell
// file, loaded only once the extension is on, after app-shelves.js, which
// has what it shares with the other places of books.

// Where in the catalog: the folders walked into (‹ goes up one) and the
// feed shown, page after page; or a search's results.
const cg = { key: "", stack: [], folders: [], books: [], next: "", busy: false, error: "", found: null };
const catRoots = {};
const catalogBook = (cat, b) => ({ ...b, site: cat.title, book: true, epub: b.file, chapters: 0, followers: 0, rating: 0,
  stat: b.kinds.map((k) => k.toUpperCase()).join(", "), catalog: cat });
function catalogWhy(e) {
  const m = (e && e.message) || "";
  if (m === "login") return t("It asks for a login. Check the username and password in Settings › Extensions › Catalogs.");
  if (m === "browser") return t("This browser can't reach it. It opens in Waypage on your phone.");
  if (m === "not a catalog") return t("That address isn't a catalog. Look for the server's OPDS address.");
  if (m === "no search") return t("This catalog has no search.");
  return t("Couldn't reach it. Check your connection and try again.");
}
const catShelf = serverShelf({ id: "catalogs", at: cg, why: catalogWhy, draw: catalogDraw,
  api: C.opds, pick: "waypage.catalogs.pick", menu: "addCatalog",
  label: t("Catalog"), add: t("Add a catalog"), yours: t("Your catalogs"), says: passwordSays,
  search: { label: t("Search the catalog"), hint: () => t("Search {label}", { label: catShelf.now().title }) },
  typed: (words) => { if (!words) cg.found = null; catalogDraw(); },
  asked: (words) => { const cat = catShelf.now(); if (cat) catalogSearch(cat, words); } });

function catalogLoad(cat, more) {
  const at = cg.stack[cg.stack.length - 1];
  if (!more) Object.assign(cg, { folders: [], books: [], next: "" });
  return catShelf.read(async () => {
    const feed = await C.opds.read(cat, more ? cg.next : at.url);
    return () => {
      if (cg.stack.length === 1 && !more) catRoots[cat.id] = feed;
      const seen = new Set(cg.books.map((b) => b.id));
      cg.folders.push(...feed.folders);
      cg.books.push(...feed.books.filter((b) => !seen.has(b.id)).map((b) => catalogBook(cat, b)));
      cg.next = feed.next && feed.next !== at.url ? feed.next : "";
    };
  });
}
const catalogSearch = (cat, words) => catShelf.find(words, async () => {
  const root = catRoots[cat.id] || (catRoots[cat.id] = await C.opds.read(cat, cat.url));
  if (!root.search) throw new C.opds.CatalogError("no search");
  const feed = await C.opds.read(cat, C.opds.searchUrl(root.search, words));
  return feed.books.map((b) => catalogBook(cat, b));
});

// The Catalogs place: which catalog (or Add a catalog…), where you are in
// it, its folders, its books; Enter in the field asks its own search.
function catalogDraw() {
  if (state.place !== "catalogs") return;
  const S = catShelf, cat = S.now();
  if (!cat) {
    S.bare(shelfEmpty(t("No catalogs yet"), t("Calibre, Calibre-Web, Kavita, Komga and many libraries share one. A password stays on this device."), t("Add a catalog"), () => openMenu("addCatalog")));
    return;
  }
  if (cat.user && !cat.pass) { S.askPassword(cat, t("Add a catalog…"), t("Catalogs sync without their passwords, so each device asks once.")); return; }
  const reload = () => catalogLoad(cat);
  if (cg.key !== cat.id) {
    Object.assign(cg, { key: cat.id, stack: [{ url: cat.url, title: cat.title }], folders: [], books: [], next: "", busy: false, error: "", found: null });
    setTimeout(reload, 0);
  }
  const tools = shelfTools(S.picker(cat, t("Add a catalog…")));
  const grid = (books) => dzCovers(books, true);
  if (cg.found) { S.paint(tools, ...S.results(cat.title, grid)); return; }
  const q = S.words().toLowerCase();
  const folders = cg.folders.filter((f) => !q || f.title.toLowerCase().includes(q));
  const books = cg.books.filter((b) => !q || b.title.toLowerCase().includes(q) || (b.by || "").toLowerCase().includes(q));
  S.paint(tools,
    S.where(reload),
    S.folders(folders, (f) => S.open(f.url, f.title, reload)),
    books.length ? grid(books) : null,
    S.line(cg.books.length || cg.folders.length ? t("Reading more…") : t("Reading {site}…", { site: cat.title })),
    S.failed ? shelfMore(t("Try again"), reload) : null,
    cg.next && !cg.busy ? shelfMore(t("More books"), () => catalogLoad(cat, true)) : null,
    S.idle && !folders.length && !books.length ? shelfNone(q ? t("Nothing here matches that.") : t("This part of the catalog is empty.")) : null);
}

// Add a catalog, or change or remove one (`state.menu.page`).
function catalogSheet() {
  const had = state.menu && state.menu.page && state.menu.page.id ? state.menu.page : null;
  return serverSheet({ had, title: t("Add a catalog"), addr: t("Catalog address (OPDS)"), user: { placeholder: t("Username, if it asks") },
    help: t("Calibre, Calibre-Web, Kavita, Komga and many libraries share one. A password stays on this device."),
    go: had ? t("Save") : t("Add the catalog"), busy: t("Reading the catalog…"), why: catalogWhy,
    async save(cat) {
      const feed = await C.opds.read(cat, cat.url);
      const title = (had && had.title !== C.servers.host(had.url) ? had.title : "") || feed.title || C.servers.host(cat.url);
      const kept = had ? { ...cat, title } : C.opds.add({ ...cat, title });
      if (had) C.opds.update(kept);
      catRoots[kept.id] = feed;
      await catShelf.kept({ ...kept, title }, !had);
    },
    remove: had && { label: t("Remove this catalog"), ask: t("Remove {title}? Books you added from it stay in your Library.", { title: had.title }), run: C.opds.remove } });
}
MENUS.addCatalog = { label: t("Add a catalog"), build: () => catalogSheet() };

EXT_PLACES.catalogs = catalogDraw;
EXT_PAGES.catalogs = catShelf.page;
catalogDraw();
