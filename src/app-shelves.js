// Waypage: what the places of Catalogs, WebDAV, Audiobookshelf and Calibre
// share (2026-12). Each shows someone's own books as covers: a search
// field that stays put, pickers, the books, what it's reading or why it
// couldn't, a book's sheet. The first three also keep a list of servers
// (src/servers.js) to pick from, add to, change and remove. One copy of
// all that; each extension's file says only what is its own. Shell file,
// loaded only with one of the four (src/extensions.js), before its file.
//
//   shelf({ id, at, why, draw, search, typed, asked })   a place's state and drawing
//     id        the place; at: its state (busy, error, found and what it adds)
//     why       (error) => the words for it
//     draw      draws the place; called as things change
//     search    { label, hint } the search field: its name, and a function for its placeholder
//     typed     (words) as they're typed; asked (words) on Enter, for a server's own search
//   serverShelf({ ...shelf's, api, pick, menu, label, add, yours, says })
//     api       the servers' module (list, changed)
//     pick      where the picked one is kept
//     menu      the sheet that adds or changes one
//     add, yours, says   Settings' words: Add a server, Your servers, a server's note

// ---- Pieces ----

const shelfEmpty = (title, text, label, onclick) => el("div", { class: "empty" },
  el("h2", { class: "empty-title" }, title),
  el("p", { class: "empty-text" }, text),
  label ? el("button", { class: "btn-primary", type: "button", onclick }, label) : null);
const shelfNone = (text) => el("p", { class: "empty-text dz-none" }, text);
const shelfMore = (label, onclick) => el("button", { class: "btn-quiet dz-more", type: "button", onclick }, label);
const shelfGrid = (books) => el("div", { class: "dz-covers dz-grid", role: "list" }, ...books);
const shelfTools = (...pickers) => el("div", { class: "dz-tools" }, ...pickers);
const shelfPick = (o) => dropdown({ cls: "field-pick dz-pick", ...o });

// A cover: the title on a plain one, and its picture over it once `picture`
// (a promise of its address) has it. In the grid it's asked for as the
// cover scrolls into view; in a sheet, at once.
const shelfSeen = "IntersectionObserver" in window ? new IntersectionObserver((xs) => {
  for (const x of xs) {
    if (!x.isIntersecting) continue;
    shelfSeen.unobserve(x.target);
    const art = x.target;
    art._picture().then((url) => {
      if (!url || !art.isConnected) return;
      const img = el("img", { src: url, alt: "" });
      img.addEventListener("load", () => art.classList.add("has-img"));
      art.prepend(img);
    });
  }
}, { rootMargin: "400px" }) : null;
const shelfPlain = (title, cls) => el("span", { class: "dz-cover" + (cls || ""), "aria-hidden": "true" }, el("span", { class: "dz-cover-t", dir: "auto" }, title));
function shelfCover(title, picture) {
  const art = shelfPlain(title);
  if (picture && shelfSeen) { art._picture = picture; shelfSeen.observe(art); }
  return art;
}
function shelfSheetCover(title, picture) {
  const art = shelfPlain(title, " dz-sheet-cover");
  if (picture) picture().then((url) => { if (url) { art.prepend(el("img", { src: url, alt: "" })); art.classList.add("has-img"); } });
  return art;
}

// A book in the grid. `had`: it's in the Library already. `by` is the
// book's own words, `facts` the app's.
function shelfBook({ key, title, art, had, bar, by, facts, onclick }) {
  return el("button", { class: "dz-book", type: "button", role: "listitem", "data-key": key,
    "aria-label": had ? t("{title}, in your library", { title }) : title, onclick },
    el("span", { class: "dz-art" }, art, had ? el("span", { class: "dz-mark on" }, dzIcon("check", 16)) : null, bar),
    el("span", { class: "dz-bt", dir: "auto" }, title),
    by ? el("span", { class: "dz-bm", dir: "auto" }, by) : null,
    facts ? el("span", { class: "dz-bm" }, facts) : null);
}
// A book's sheet: its cover, title and lines, what it's about, then the
// buttons and notes given.
function shelfSheet({ art, title, lines, facts, about }, ...rest) {
  return el("div", { class: "page-controls dz-story" },
    el("div", { class: "dz-sheethead" }, art,
      el("div", { class: "dz-sheet-text" },
        el("h2", { class: "menu-title dz-sheet-title", dir: "auto" }, title),
        ...lines.filter(Boolean).map((x) => el("p", { class: "meta", dir: "auto" }, x)),
        facts != null ? el("p", { class: "meta" }, facts) : null)),
    about ? el("p", { class: "dz-blurb", dir: "auto" }, about.slice(0, 600)) : null,
    ...rest);
}

// ---- A place ----

function shelf({ id, at, why, draw, search, typed, asked }) {
  let head = null, run = 0;
  const field = () => head.querySelector("input");
  function makeHead() {
    const input = el("input", { type: "search", "aria-label": search.label, autocomplete: "off", ...(asked ? { autocapitalize: "off" } : {}), spellcheck: "false", enterkeyhint: "search", dir: "auto" });
    input.addEventListener("input", () => typed(input.value.trim()));
    if (asked) {
      input.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" || !input.value.trim()) return;
        e.preventDefault();
        input.blur();
        asked(input.value.trim());
      });
    }
    return el("div", { class: "dz-head" }, dzSearchBox(input));
  }
  const S = {
    // What's in the search field, and emptying it.
    words: () => (head ? field().value.trim() : ""),
    clear() { if (head) field().value = ""; },
    // Reads something: `work` resolves to a function that puts the answer
    // in place, run only if nothing newer was asked for meanwhile.
    async read(work) {
      const mine = ++run;
      Object.assign(at, { busy: true, error: "", failed: null });
      draw();
      try {
        const take = await work();
        if (run !== mine) return;
        take();
      } catch (e) {
        if (run !== mine) return;
        Object.assign(at, { error: why(e), failed: e });
      }
      at.busy = false;
      draw();
    },
    // A server's own search: `work` resolves to its books.
    async find(words, work) {
      const f = at.found = { words, books: [], busy: true, error: "" };
      draw();
      try { f.books = await work(); } catch (e) { f.error = why(e); }
      f.busy = false;
      if (at.found === f) draw();
    },
    // What it found, `grid` drawing the books.
    results(title, grid) {
      const f = at.found;
      return [sectionHead(t("Results for “{words}”", { words: f.words }), el("button", { class: "btn-text", type: "button", onclick: () => { at.found = null; S.clear(); draw(); } }, t("Clear"))),
        f.busy ? el("p", { class: "footnote dz-src" }, t("Searching {label}…", { label: title }))
          : f.books.length ? grid(f.books) : el("p", { class: "footnote" + (f.error ? " warn" : "") }, f.error || t("Nothing here matches that."))];
    },
    // The line under the books: what it's reading (`reading`), or why it couldn't.
    line(reading) {
      const text = at.busy ? reading : at.error;
      return text ? el("p", { class: "footnote dz-src" + (at.busy ? "" : " warn") }, text) : null;
    },
    get failed() { return !at.busy && !!at.error; },
    get idle() { return !at.busy && !at.error; },
    // Folders walked into, for a place that has them (`at.stack`).
    open(url, title, reload) {
      at.stack.push({ url, title });
      at.found = null;
      reload();
      scrollTo(0, 0);
    },
    where(reload) {
      if (at.stack.length < 2) return null;
      const [up, here] = at.stack.slice(-2);
      return el("div", { class: "section-head wide cat-where" },
        el("button", { class: "btn-text cat-up", type: "button", "aria-label": t("Back to {title}", { title: up.title }), onclick: () => {
          if (at.stack.length < 2) return;
          at.stack = at.stack.slice(0, -1);
          reload();
        } }, "‹ " + up.title),
        el("h2", { class: "overline", dir: "auto" }, here.title));
    },
    // Rows of folders: [{ title, about }].
    folders: (list, onopen) => (list.length ? el("div", { class: "group cat-folders" }, ...list.map((f) => el("button", { class: "row nav-row", type: "button", onclick: () => onopen(f) },
      el("span", { class: "choice-text" }, el("span", { class: "choice-label", dir: "auto" }, f.title), f.about ? el("span", { class: "choice-note", dir: "auto" }, f.about) : null),
      el("span", { class: "row-chev", "aria-hidden": "true" }, "›")))) : null),
    // Draws the place under its search field, which stays put and keeps its focus.
    paint(...body) {
      if (!head) head = makeHead();
      field().placeholder = search.hint();
      const root = $(id);
      if (head.parentNode !== root) root.replaceChildren(head, el("div", { class: "dz-body" }));
      fill(root.querySelector(".dz-body"), ...body.filter(Boolean));
    },
    // Draws it with no search field: nothing to search yet.
    bare(...body) { head = null; fill($(id), ...body); },
  };
  return S;
}

// ---- A place with servers ----

function serverShelf(o) {
  const { id, at, draw, api, menu } = o;
  let picked = load(o.pick, "");
  const S = shelf(o);
  Object.assign(S, {
    now: () => api.list().find((s) => s.id === picked) || api.list()[0] || null,
    choose(sid) { picked = sid; store(o.pick, sid); },
    // Which server; `add`, the words for one more at the end of the list.
    picker(s, add) {
      return shelfPick({ label: o.label, value: s.id,
        options: [...api.list().map((x) => ({ value: x.id, label: x.title })), ...(add ? [{ value: "+", label: add }] : [])],
        onpick: (v) => { if (v === "+") openMenu(menu); else { S.choose(v); S.clear(); } draw(); } });
    },
    // One that came by sync has its username but not the password, which
    // never leaves the device it was typed on.
    askPassword(s, add, text) {
      S.bare(el("div", { class: "dz-body" }, shelfTools(S.picker(s, add)),
        shelfEmpty(t("Type the password for {title}", { title: s.title }), text, t("Type the password"), () => openMenu(menu, s))));
    },
    // Once its sheet has saved one: a new one is picked and shown.
    async kept(s, fresh) {
      at.key = "";
      await back();
      if (!fresh) return;
      S.choose(s.id);
      await goPlace(id);
      toast(t("Added {title}", { title: s.title }));
    },
    // The extension's page in Settings: each server (a tap opens its
    // sheet), then adding one under Actions.
    page() {
      const all = api.list();
      return [
        all.length ? section(o.yours, null, el("div", { class: "group" }, ...all.map((s) => navRow(s.title, o.says(s), () => openMenu(menu, s))))) : null,
        section(t("Actions"), null, el("div", { class: "group" }, navRow(o.add, null, () => openMenu(menu)))),
      ].filter(Boolean);
    },
  });
  api.changed(() => {
    at.key = "";
    if (state.section === id) renderSection();
    draw();
    if (sideShown()) renderSide();
  });
  return S;
}
// A server's note in Settings, for those that keep a password.
const passwordSays = (s) => C.servers.host(s.url) + (s.user ? " · " + (s.pass ? t("Signed in") : t("Needs its password")) : "");

// The sheet that adds a server, or changes or removes one (`had`).
//   title, addr, help, go, busy   its words: its name, the address field, the note, the button, the button while it works
//   user, pass    more attributes for those fields
//   needsUser     no username, no go
//   address       (url) => the address tidied; throws when it can't be one
//   save          (server, wipe) saves it and closes the sheet; what it throws is said in the note (`why`).
//                 wipe() empties the password field
//   more          buttons before Remove
//   remove        { label, ask, run }
function serverSheet({ had, title, addr: addrLabel, addrKey = "go", user: userMore, pass: passMore, needsUser, help: note, go: label, busy, why, address, save, more, remove }) {
  const field = (type, name, attrs) => el("input", { class: "feed-input", autocomplete: "off", autocapitalize: "off", spellcheck: "false", type, placeholder: name, "aria-label": name, ...attrs });
  const addr = field("url", addrLabel, { inputmode: "url", enterkeyhint: addrKey });
  const user = field("text", t("Username"), userMore);
  const pass = field("password", t("Password"), { autocomplete: "new-password", ...passMore });
  if (had) { addr.value = had.url; user.value = had.user; pass.value = had.pass || ""; }
  const help = el("p", { class: "footnote" }, note);
  const go = el("button", { class: "btn-primary", type: "button" }, label);
  const send = async () => {
    let url = addr.value.trim();
    if (!url) { addr.focus(); return; }
    if (needsUser && !user.value.trim()) { user.focus(); return; }
    // A server at home is usually plain http.
    if (!/^https?:\/\//i.test(url)) url = (C.servers.home("http://" + url) ? "http://" : "https://") + url;
    try {
      if (address) url = address(url);
      go.disabled = true;
      go.textContent = busy;
      await save({ id: had ? had.id : "", url, user: user.value.trim(), pass: pass.value }, () => { pass.value = ""; });
    } catch (e) {
      help.className = "footnote warn";
      help.textContent = why(e);
      go.disabled = false;
      go.textContent = label;
    }
  };
  go.addEventListener("click", send);
  for (const i of [addr, user, pass]) i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); send(); } });
  const first = !had ? addr : needsUser || (had.user && !had.pass) ? pass : null;
  // Unless someone is in a field already: moving them would put what they type in the wrong one.
  if (first) setTimeout(() => { if (![addr, user, pass].includes(document.activeElement)) first.focus({ preventScroll: true }); }, 50);
  const drop = had ? el("button", { class: "btn-quiet", type: "button", onclick: async () => {
    if (!confirm(remove.ask)) return;
    await back();
    remove.run(had.id);
  } }, remove.label) : null;
  return el("div", { class: "page-controls add-feed add-catalog" },
    el("h2", { class: "menu-title" }, had ? had.title : title),
    el("div", { class: "feed-field" }, addr, user, pass, help), go, more, drop);
}
