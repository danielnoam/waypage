// Waypage: turning a link into a saved page (docs/PROPOSAL.md,
// "Architecture"). Fetch, pick the article (the Wikipedia adapter or
// Readability), clean it down to an allowlist, then download image previews
// and video thumbnails next to it.
//
// The fetched HTML is only ever parsed with DOMParser, whose documents run
// no scripts and load nothing; what comes out is rebuilt element by element
// from the allowlist, so nothing the page carried survives unless named here.
(function () {
  const C = window.Waypage;

  const PREVIEW_WIDTH = 480;
  // Full images no wider than this when they're made smaller (1.18.0):
  // more than a phone shows, so a comic's lettering stays sharp.
  const FULL_WIDTH = 1600;
  let compress = true;
  // Wikimedia serves (and caches) thumbnails at fixed steps; other widths
  // are generated on demand and rate-limited for tools.
  const WIKI_PREVIEW = 500;
  const WIKI_FULL = 1280;
  const WORDS_PER_MINUTE = 230;
  const MIN_TEXT = 250;

  const KEEP = new Set(("p br hr h2 h3 h4 h5 h6 a img figure figcaption ul ol li dl dt dd blockquote q cite pre code kbd samp var " +
    "em strong b i u s del ins sub sup small mark abbr time span div section article header footer " +
    "table thead tbody tfoot tr td th caption details summary").split(" "));
  const DROP = new Set(("script style noscript template iframe frame frameset object embed applet form input button select " +
    "textarea option label nav svg math canvas audio video picture source track map area link meta base head title dialog").split(" "));
  const ATTRS = { a: ["href"], img: ["alt", "width", "height"], td: ["colspan", "rowspan"], th: ["colspan", "rowspan", "scope"], ol: ["start"], time: ["datetime"], abbr: ["title"] };
  const GLOBAL_ATTRS = ["id", "lang", "dir"];
  // The classes a discussion's markup keeps through rebuild() (reader.css).
  const THREAD_CLASS = /^co-(thread|comment|accepted|replies|who)$/;

  // ---- Pure helpers (test/save.test.js) ----

  function absolute(href, base) {
    try { return new URL(href, base).href; } catch (e) { return null; }
  }

  // { host, title } for a Wikipedia article link, mobile or desktop; null
  // for anything else, including special and talk pages.
  function wikipediaPage(url) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    const m = u.hostname.match(/^([a-z0-9-]+)\.(?:m\.)?wikipedia\.org$/i);
    if (!m || m[1] === "www") return null;
    let title = null;
    if (u.pathname.startsWith("/wiki/")) title = decodeURIComponent(u.pathname.slice(6));
    else if (u.pathname === "/w/index.php") title = u.searchParams.get("title");
    if (!title || /^(Special|Talk|User|Wikipedia|File|Help|Portal|Category|Template):/i.test(title)) return null;
    return { host: m[1].toLowerCase() + ".wikipedia.org", title: title.replace(/ /g, "_") };
  }

  // The same Wikimedia thumbnail at another width, never wider than the
  // file itself (a thumbnail can't upscale). Non-thumbnail URLs pass through.
  function wikimediaThumb(src, width, fileWidth) {
    const m = src.match(/^(.*\/thumb\/.+\/)(\d+)px-([^/]+)$/);
    if (!m) return src;
    const w = fileWidth ? Math.min(width, fileWidth) : width;
    if (fileWidth && w >= fileWidth && !/\.(svg|tiff?|pdf|webm|ogv)\./i.test(m[3])) {
      return m[1].replace("/thumb/", "/").replace(/\/$/, "");
    }
    return m[1] + w + "px-" + m[3];
  }

  // srcset candidates as [{ url, w }], widths from "480w" or density × base.
  function parseSrcset(srcset, base) {
    return String(srcset || "").split(/,\s+(?=\S)/).map((part) => {
      const [url, d] = part.trim().split(/\s+/);
      const n = parseFloat(d) || 1;
      const w = /w$/.test(d || "") ? n : n * PREVIEW_WIDTH;
      const abs = url && absolute(url, base);
      return abs ? { url: abs, w } : null;
    }).filter(Boolean);
  }

  // The candidate nearest at or above `target`, or the widest below it.
  function pickWidth(candidates, target) {
    if (!candidates.length) return null;
    const sorted = [...candidates].sort((a, b) => a.w - b.w);
    return (sorted.find((c) => c.w >= target) || sorted[sorted.length - 1]).url;
  }

  function youtubeId(src) {
    const m = String(src).match(/(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?(?:.*&)?v=|shorts\/)|youtu\.be\/)([\w-]{11})/);
    return m ? m[1] : null;
  }
  function vimeoId(src) {
    const m = String(src).match(/vimeo\.com\/(?:video\/)?(\d+)/);
    return m ? m[1] : null;
  }

  function extOf(url) {
    const m = String(url).split(/[?#]/)[0].match(/\.(jpe?g|png|gif|webp|avif|svg)$/i);
    return m ? m[1].toLowerCase().replace("jpeg", "jpg") : "jpg";
  }

  function isTrackingPixel(width, height, src) {
    const w = parseInt(width, 10), h = parseInt(height, 10);
    if ((w && w <= 2) || (h && h <= 2)) return true;
    return /[/.](pixel|beacon|tracking|analytics)[/.?]|facebook\.com\/tr\b|\/b\/ss\//i.test(String(src));
  }

  function readingMinutes(text) {
    const words = String(text).trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
  }

  // Words a site uses on its links to the next and previous chapter or page.
  const NEXT_WORDS = /^(next|next (chapter|page|part|episode|post)|הבא|הפרק הבא|לפרק הבא|לעמוד הבא|siguiente|suivant|weiter|nächste|下一章|下一页|次へ|次の話)$/i;
  const PREV_WORDS = /^(prev|previous|previous (chapter|page|part|episode|post)|prev (chapter|page)|הקודם|הפרק הקודם|לפרק הקודם|לעמוד הקודם|anterior|précédent|zurück|vorherige|上一章|上一页|前へ|前の話)$/i;
  const bare = (text) => String(text || "").replace(/[›»→>‹«←<\s]+$/u, "").replace(/^[‹«←<›»→>\s]+/u, "").replace(/\s+/g, " ").trim();
  const isNextText = (text) => NEXT_WORDS.test(bare(text));
  const isPrevText = (text) => PREV_WORDS.test(bare(text));

  // The page's link to what comes next (rel="next", or a link worded like
  // "Next chapter"), or before it with `back`, on the same site and not
  // the page itself; "" if none. Read before Readability, which strips
  // navigation.
  function nextLink(doc, pageUrl, back) {
    let host;
    try { host = new URL(pageUrl).host; } catch (e) { return ""; }
    const ok = (href) => {
      const u = absolute(href, pageUrl);
      try {
        const x = new URL(u);
        return /^https?:$/.test(x.protocol) && x.host === host && u.split("#")[0] !== pageUrl.split("#")[0] ? u.split("#")[0] : "";
      } catch (e) { return ""; }
    };
    const rel = back ? 'link[rel~="prev"][href], a[rel~="prev"][href], link[rel~="previous"][href], a[rel~="previous"][href]' : 'link[rel~="next"][href], a[rel~="next"][href]';
    const is = back ? isPrevText : isNextText;
    for (const l of doc.querySelectorAll(rel)) {
      const u = ok(l.getAttribute("href"));
      if (u) return u;
    }
    for (const a of doc.querySelectorAll("a[href]")) {
      if (!is(a.textContent) && !is(a.getAttribute("aria-label")) && !is(a.getAttribute("title"))) continue;
      const u = ok(a.getAttribute("href"));
      if (u) return u;
    }
    return "";
  }

  // ---- Image chapters: comics and manga (0.22.0) ----

  // Pictures that are page furniture, not panels.
  const NOT_PANEL = /logo|avatar|icon|emoji|sprite|banner|badge|button|\bads?\b|advert|sponsor|thumb|gravatar|spinner|loading|placeholder/i;
  function isPanel(src, width, height, label) {
    if (!/^https?:/.test(src || "") || isTrackingPixel(width, height, src)) return false;
    const w = parseInt(width, 10), h = parseInt(height, 10);
    if ((w && w < 400) || (h && h < 200)) return false;
    return !NOT_PANEL.test(String(src).split("?")[0]) && !NOT_PANEL.test(label || "");
  }

  // The column of panels among pictures, each { src, path } with `path`
  // the keys of its nearest few ancestors, nearest first: the nearest
  // ancestor holding nearly as many as the fullest one (an ad beside the
  // column shouldn't pull the choice outwards), four at least and most of
  // all of them. Resolves to { key, srcs } in page order,
  // each picture once; null when the pictures aren't a column.
  function comicGroup(items) {
    const counts = new Map(), depth = new Map();
    for (const it of items) {
      it.path.forEach((k, d) => {
        counts.set(k, (counts.get(k) || 0) + 1);
        depth.set(k, Math.min(depth.has(k) ? depth.get(k) : d, d));
      });
    }
    const most = Math.max(0, ...counts.values());
    let key = null, best = 0;
    for (const [k, n] of counts) {
      if (n < most * 0.8) continue;
      if (key == null || depth.get(k) < depth.get(key) || (depth.get(k) === depth.get(key) && n > best)) { key = k; best = n; }
    }
    if (best < 4 || best < items.length * 0.6) return null;
    const seen = new Set();
    const srcs = items.filter((it) => it.path.includes(key)).map((it) => it.src).filter((u) => !seen.has(u) && seen.add(u));
    return srcs.length >= 4 ? { key, srcs } : null;
  }

  // A comic page's panels, in order: the column of large pictures when
  // there is one (so an ad beside it stays out), else every picture that
  // could be a panel; null when there are none. Run after
  // resolveLazyImages.
  // Under this much article text, a column of panels makes the page a comic.
  const COMIC_MAX_TEXT = 1200;
  function comicItems(doc, base) {
    const ids = new Map();
    const keyOf = (n) => { if (!ids.has(n)) ids.set(n, ids.size); return ids.get(n); };
    const items = [];
    for (const img of doc.querySelectorAll("body img")) {
      const src = absolute(img.getAttribute("src") || "", base);
      if (!isPanel(src, img.getAttribute("width"), img.getAttribute("height"), (img.getAttribute("class") || "") + " " + (img.getAttribute("alt") || "") + " " + (img.id || ""))) continue;
      const path = [];
      for (let n = img.parentElement; n && n !== doc.body && path.length < 4; n = n.parentElement) path.push(keyOf(n));
      items.push({ src, path, img });
    }
    return items;
  }
  function comicPanels(doc, base) {
    const items = comicItems(doc, base);
    const group = comicGroup(items);
    if (group) return group.srcs;
    // No clear column: every picture that could be a panel, in page order.
    const srcs = [...new Set(items.map((i) => i.src))];
    return srcs.length ? srcs : null;
  }

  // ---- A contents page's chapters (0.21.0) ----

  // A chapter's number from its link text ("Chapter 12", "Ch. 3.5",
  // "פרק 4", "12. The Fall"), or from its address; null when it has none.
  // The word stands alone: "March 3", "Sep 12" and "step 4" aren't chapters,
  // nor are addresses like /2025/sep/03/ or /research-2024.
  const CHAPTER_WORD = /(?:^|[^\p{L}\p{N}])(?:chapter|chap\.?|ch\.?|part|episode|ep\.?|book|vol\.?|פרק|capítulo|chapitre|kapitel|глава)\s*(\d+(?:\.\d+)?)(?![\p{L}\p{N}])|第\s*(\d+)/iu;
  function chapterNumber(text, href) {
    const t = String(text || "").trim();
    const m = t.match(CHAPTER_WORD) || t.match(/^(\d+(?:\.\d+)?)(?:\s*[.:)\-–—]\s|\s+(?:\p{Lu}{1,3}|\(.{1,20}\))$|$)/u) ||
      String(href || "").match(/(?:^|[/_\-.?=&])(?:chapter|chap|ch|episode|ep|part)[-_/]?(\d+(?:[.-]\d+)?)(?![a-z\d])/i);
    const n = m && (m[1] || m[2]);
    return n ? parseFloat(n.replace("-", ".")) : null;
  }

  // The chapter list among groups of links (each [{ url, text }], one group
  // a list, table or block): the group with the most numbered links, three
  // at least, in reading order (newest-first lists are turned around);
  // [] when no group looks like chapters. An unnumbered link deeper or
  // shallower than every numbered one (a Donate link under the list) is
  // left out; an Interlude beside them stays.
  const depthOf = (u) => { try { return new URL(u).pathname.split("/").filter(Boolean).length; } catch (e) { return -1; } };
  function pickChapters(groups) {
    let best = null, bestScore = 0;
    for (const g of groups) {
      const seen = new Set();
      const links = g.filter((l) => !seen.has(l.url) && seen.add(l.url));
      const nums = links.map((l) => chapterNumber(l.text, l.url));
      const score = nums.filter((n) => n != null).length;
      if (score >= 3 && score >= links.length / 2 && score > bestScore) { best = { links, nums }; bestScore = score; }
    }
    if (!best) return [];
    const depths = new Set(best.links.filter((l, i) => best.nums[i] != null).map((l) => depthOf(l.url)));
    best = { links: best.links.filter((l, i) => best.nums[i] != null || depths.has(depthOf(l.url))), nums: best.nums.filter((n, i) => n != null || depths.has(depthOf(best.links[i].url))) };
    return readingOrder(best.links, best.nums);
  }
  function readingOrder(links, nums) {
    const known = nums.filter((n) => n != null);
    let down = 0, up = 0;
    for (let i = 1; i < known.length; i++) { if (known[i] < known[i - 1]) down++; else if (known[i] > known[i - 1]) up++; }
    return down > up ? [...links].reverse() : links;
  }

  // The chapter list grown to the whole block it sits in, for a contents
  // page whose books or arcs are marked up each their own way (A Practical
  // Guide to Evil's first books are nested lists, the later ones flat;
  // Worm's arcs switch between divs and paragraphs): every link in the
  // nearest block holding all of the list, outside the site's menus, at
  // the same depth of address as the list's numbered links.
  function widen(links, doc, at) {
    const els = links.map((l) => l.a).filter(Boolean);
    if (els.length < 2) return links;
    let box = els[0].parentElement;
    while (box && !els.every((a) => box.contains(a))) box = box.parentElement;
    if (!box || box === doc.body || box === doc.documentElement) return links;
    const depths = new Set(links.filter((l) => chapterNumber(l.text, l.url) != null).map((l) => depthOf(l.url)));
    const host = new URL(at).host, here = at.split("#")[0];
    const inside = (el) => {
      const seen = new Set(), all = [];
      for (const a of el.querySelectorAll("a[href]")) {
        const text = a.textContent.replace(/\s+/g, " ").trim();
        if (!text || a.closest(CHROME)) continue;
        const url = absolute(a.getAttribute("href"), at).split("#")[0];
        let x;
        try { x = new URL(url); } catch (e) { continue; }
        if (!/^https?:$/.test(x.protocol) || x.host !== host || url === here || seen.has(url) || !depths.has(depthOf(url))) continue;
        seen.add(url);
        all.push({ url, text: text.slice(0, 200), a });
      }
      return all;
    };
    // Up a block at a time while what it adds is mostly chapters too (or
    // a stray link or two):
    // a page's markup can close a list's blocks out of step (Worm's).
    const numbered = (list) => list.filter((l) => chapterNumber(l.text, l.url) != null).length;
    let all = inside(box);
    for (let up = box.parentElement; up && up !== doc.body && up !== doc.documentElement; up = up.parentElement) {
      const more = inside(up);
      const added = more.length - all.length;
      if (added > 2 && numbered(more) - numbered(all) < added / 2) break;
      all = more;
    }
    if (all.length <= links.length) return links;
    return readingOrder(all, all.map((l) => chapterNumber(l.text, l.url)));
  }

  // The links on a page grouped by the list, table or block they sit in,
  // and again by the run of elements around them (a link's nearest few
  // ancestors by tag and class), so a list whose chapters each sit in a
  // block of their own, or whose arcs are paragraphs of their own, is one
  // list. Same site only, not the page itself. A group of links in the
  // site's menus or footer is marked `chrome`.
  const INLINE = /^(SPAN|STRONG|B|EM|I|U|FONT|SMALL|BIG)$/;
  const STATE_CLASS = /\d|^(active|current|selected|read|unread|new|odd|even|first|last|visited|hidden|show|open)$/i;
  function linkShape(a, body) {
    const parts = [];
    for (let n = a; n && n !== body && parts.length < 5; n = n.parentElement) {
      if (n !== a && INLINE.test(n.tagName)) continue;
      parts.push(n.tagName + [...n.classList].filter((c) => !STATE_CLASS.test(c)).sort().map((c) => "." + c).join(""));
    }
    return parts.join("<");
  }
  function linkGroups(doc, pageUrl) {
    let host;
    try { host = new URL(pageUrl).host; } catch (e) { return []; }
    const groups = new Map(), shapes = new Map();
    for (const a of doc.querySelectorAll("body a[href]")) {
      const text = a.textContent.replace(/\s+/g, " ").trim();
      if (!text) continue;
      const u = absolute(a.getAttribute("href"), pageUrl);
      let x;
      try { x = new URL(u); } catch (e) { continue; }
      const url = u.split("#")[0];
      if (!/^https?:$/.test(x.protocol) || x.host !== host || url === pageUrl.split("#")[0]) continue;
      const box = a.closest("ul, ol, table, dl, select") || (a.parentElement && a.parentElement.closest("div, section, nav, p")) || doc.body;
      const link = { url, text: text.slice(0, 200), a };
      if (!groups.has(box)) groups.set(box, []);
      groups.get(box).push(link);
      const shape = linkShape(a, doc.body);
      if (!shapes.has(shape)) { const g = []; g.chrome = !!a.closest(CHROME); shapes.set(shape, g); }
      shapes.get(shape).push(link);
    }
    return [...groups.values(), ...[...shapes.values()].filter((g) => g.length > 1)];
  }

  // { title, links } for a page that is mostly a list of chapters (more
  // of its words are links than not, as WebToEpub's scanner counts it);
  // null for anything else.
  // The site's menus, header and footer don't count: a news story under a
  // big menu is still a story. Nor does a page whose own text is long.
  const CHROME = "nav, header, footer, aside, script, style, noscript, template, [role=navigation], [role=banner], [role=contentinfo], [role=complementary]";
  function contentsOf(doc, pageUrl, title) {
    if (!doc.body) return null;
    const links = pickChapters(linkGroups(doc, pageUrl));
    if (links.length < 5) return null;
    const body = doc.body.cloneNode(true);
    body.querySelectorAll(CHROME).forEach((n) => n.remove());
    const words = (n) => n.textContent.replace(/\s+/g, " ").trim().length;
    const all = words(body);
    const linked = [...body.querySelectorAll("a[href]")].reduce((n, a) => n + words(a), 0);
    return linked > all * 0.4 && all - linked < 3000 ? { title, links: links.map((l) => l.url) } : null;
  }

  // A contents page's chapter links, read from the page whatever it is
  // (Save several's Find chapters, Website sync). { title, links, cover,
  // page }; links is [] when nothing looks like chapters, and page is the
  // page they were read from: a chapter's own link leads on to its
  // contents page when it has a link to one.
  // `opts`: `coverOnly` (a site whose list is slow to read, comix.to's, gives
  // only the page's cover, tags and status: it's the cover that's wanted);
  // `known` (the links found last time: a site that can, reads only what is
  // newer); `onProgress({ text, share })`: how the read stands. `partial` in
  // the answer: some of the list's pages couldn't be read.
  async function findChapters(url, led, opts = {}) {
    const site = siteRule(url);
    // A site whose list comes from its API (Wuxiaworld) needs no page.
    const res = site && site.apiOnly ? { url, text: "<html><body></body></html>" } : await get(site && site.fetch ? site.fetch(url) : url, site && site.headers);
    const at = res.url || url;
    const doc = parse(res.text, at);
    const cover = pageImage(doc, at);
    const siteTags = pageTags(doc, at);
    const status = pageStatus(doc, at);
    if (site) {
      const own = (site.contents && await site.contents(doc, at, res.text)) || null;
      // A site's `list` may answer { links, page, title } rather than just
      // the links: `page` is the address to read the list from next time
      // (comix.to's, with the group chosen), so Website sync keeps to it.
      if (opts.coverOnly && site.slowList) return { title: readTitle(doc), links: [], cover, page: url, siteTags, status };
      const listed = own ? own : site.list ? await site.list(doc, at, res.text, opts) : [];
      const links = Array.isArray(listed) ? listed : listed.links;
      // A list read from the site's API gives what the page can't: where the
      // story stands, its genres and its cover.
      const more = Array.isArray(listed) ? {} : listed;
      const tags = more.tags && more.tags.length ? { site: site.name, tags: more.tags.slice(0, MAX_TAGS) } : siteTags;
      if (links.length) return { title: (!Array.isArray(listed) && listed.title) || readTitle(doc), links, cover: more.cover || cover, page: (!Array.isArray(listed) && listed.page) || url, siteTags: tags, status: more.status || status };
      // A site whose chapters are only ever its own kind of link (a
      // Wikisource work's subpages): no guessing from the page's links.
      if (site.ownChapters) return { title: readTitle(doc), links: [], cover, page: url, siteTags, status };
    }
    // Two modes, one after the other. This page: every chapter link on the
    // link given. The page buttons: the list's other pages, by their links
    // or, where they are buttons a script answers, drawn and clicked
    // through in the hidden browser.
    let links = chaptersOnPage(doc, at);
    // Only the cover, tags and status are wanted: they're on this page.
    if (opts.coverOnly && links.length) return { title: storyTitle(doc), links: links.map((l) => l.url), cover, page: url, siteTags, status };
    const here = links.length;
    const read = { partial: false };
    const archived = await archiveChapters(doc, at, opts);
    if (archived.length > links.length) links = archived;
    else links = await chaptersAcrossPages(doc, at, links, opts, read);
    // A story's own page often shows its newest chapters only, and links to
    // the whole list: that one is taken when it has more.
    const whole = !led && here && links.length === here && !(opts.signal && opts.signal.stopped) ? fullListLink(doc, at) : null;
    if (whole) {
      try {
        const found = await findChapters(whole, true, opts);
        if (found.links.length > links.length) return { ...found, title: storyTitle(doc) || found.title, cover: cover || found.cover, siteTags: siteTags || found.siteTags, status: status || found.status };
      } catch (e) { read.partial = true; }
    }
    if (!links.length && !led) {
      const toc = contentsLink(doc, at);
      if (toc) {
        try {
          const found = await findChapters(toc, true);
          if (found.links.length) return found;
        } catch (e) { /* the chapter page itself is still read below */ }
      }
    }
    if (!links.length) links = namedChapters(doc, at);
    return { title: storyTitle(doc), links: links.map((l) => l.url), cover, page: url, siteTags, status, partial: read.partial };
  }

  // Where a story stands, as its site says: "completed", "ongoing",
  // "hiatus", "stubbed", "dropped" or "inactive", or "" when the site
  // doesn't say. Only exact words count (after a trailing "(…)" or
  // " - 2 chapters a week" is cut off), so free text never matches; one
  // table maps every site's wording to our six.
  const STATUS_WORDS = {
    completed: "completed", complete: "completed", finished: "completed", ended: "completed", end: "completed", full: "completed",
    "完結": "completed", "完结": "completed", "完結済": "completed", "完結済み": "completed", "완결": "completed",
    ongoing: "ongoing", "in progress": "ongoing", releasing: "ongoing", publishing: "ongoing", serializing: "ongoing", serialising: "ongoing",
    updating: "ongoing", "連載中": "ongoing", "连载中": "ongoing", "连载": "ongoing", "연재중": "ongoing",
    hiatus: "hiatus", "on hiatus": "hiatus", "on hold": "hiatus", paused: "hiatus",
    stub: "stubbed", stubbed: "stubbed",
    dropped: "dropped", abandoned: "dropped", discontinued: "dropped", cancelled: "dropped", canceled: "dropped",
    inactive: "inactive",
  };
  const statusWord = (s) => {
    const w = String(s || "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase()
      .replace(/\s*\(.*$/, "").replace(/\s+[-–—·|:].*$/, "").trim();
    return STATUS_WORDS[w] || "";
  };
  const STATUS_KEYS = /^(?:status|publication_?status|release_?status|publish_?status|series_?status|story_?status)$/i;
  // schema.org's creativeWorkStatus, in the page's JSON-LD.
  function ldStatus(doc) {
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try { data = JSON.parse(s.textContent); } catch (e) { continue; }
      for (const d of [].concat(data, (data && data["@graph"]) || [])) {
        const w = d && statusWord(d.creativeWorkStatus);
        if (w) return w;
      }
    }
    return "";
  }
  // The page's own app data (comix.to's #initial-data, Next's
  // __NEXT_DATA__): the first key named like a status whose value is a
  // word we know. Capped in depth and size; numbers are never guessed.
  function dataStatus(doc) {
    for (const s of doc.querySelectorAll('script[type="application/json"]')) {
      let data;
      try { data = JSON.parse(s.textContent); } catch (e) { continue; }
      let left = 5000;
      const walk = (v, depth) => {
        if (!v || typeof v !== "object" || depth > 8 || left-- <= 0) return "";
        for (const [k, x] of Object.entries(v)) {
          const w = typeof x === "string" && STATUS_KEYS.test(k) ? statusWord(x) : "";
          if (w) return w;
        }
        for (const x of Object.values(v)) { const w = walk(x, depth + 1); if (w) return w; }
        return "";
      };
      const w = walk(data, 0);
      if (w) return w;
    }
    return "";
  }
  // A row labelled "Status" with its word beside it: dt/dd, th/td, the
  // Madara theme's .post-status, or "Status: X" on one line.
  const STATUS_LABEL = /^(?:(?:publication|story|novel|series|book)\s+)?status\s*:?$/i;
  function labelledStatus(doc) {
    const skip = (n) => n.closest(CHROME) || n.closest("aside, nav, footer, header, .sidebar, .widget");
    const mad = doc.querySelector(".post-status .summary-content");
    if (mad && !skip(mad)) { const w = statusWord(mad.textContent); if (w) return w; }
    let seen = 0;
    for (const n of doc.querySelectorAll("dt, th, b, strong, h3, h4, span, label, div, li")) {
      // Small elements only (a row's label or line), and a cap on how many
      // are looked at, so a huge page costs next to nothing.
      if (n.children.length > 3 || ++seen > 4000 || skip(n)) continue;
      const own = n.textContent.replace(/\s+/g, " ").trim();
      if (STATUS_LABEL.test(own)) {
        const v = n.nextElementSibling;
        const w = v && statusWord(v.textContent);
        if (w) return w;
        continue;
      }
      if (own.length > 40) continue;
      const m = /^(?:(?:publication|story|novel|series|book)\s+)?status\s*:\s*(.+)$/i.exec(own);
      const w = m && statusWord(m[1]);
      if (w) return w;
    }
    return "";
  }
  // A site rule's own reader first (`status: false` turns the generic
  // ones off for a site whose "Status" means something else), then the
  // generic ones, like pageTags.
  function pageStatus(doc, url) {
    const rule = siteRule(url);
    if (rule && rule.status === false) return "";
    for (const read of [(d) => rule && rule.status && rule.status(d), ldStatus, dataStatus, labelledStatus]) {
      try { const w = read(doc); if (w) return w; } catch (e) { /* next reader */ }
    }
    return "";
  }

  // The tags a page gives itself: a site rule's (Royal Road's genres and
  // tags, AO3's fandom and tags), else the article:tag meta, the
  // schema.org keywords, Parse.ly's tags or the post's rel="tag" links
  // (WordPress, Blogger). { site, tags } or null. Never the old keywords
  // meta, mostly words for search engines. Added only as the person picked
  // (the batch switch, Tags › Site's tags), else offered on the clip.
  const MAX_TAGS = 10;
  function ldKeywords(doc) {
    const out = [];
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try { data = JSON.parse(s.textContent); } catch (e) { continue; }
      for (const d of [].concat(data, (data && data["@graph"]) || [])) {
        const k = d && d.keywords;
        if (k) out.push(...(Array.isArray(k) ? k : String(k).split(",")));
      }
      if (out.length) break;
    }
    return out;
  }
  function pageTags(doc, url) {
    const rule = siteRule(url);
    let raw = rule && rule.tags ? rule.tags(doc) : [];
    const metas = (sel) => [...doc.querySelectorAll(sel)].map((m) => m.getAttribute("content") || "");
    if (!raw.length) raw = metas('meta[property="article:tag"]');
    if (!raw.length) raw = ldKeywords(doc);
    if (!raw.length) raw = metas('meta[name="parsely-tags"]').flatMap((x) => x.split(","));
    if (!raw.length) raw = [...doc.querySelectorAll('a[rel~="tag"]')].filter((a) => !a.closest("aside, nav, footer, .widget, .sidebar")).map((a) => a.textContent);
    const tags = [];
    for (const r of raw) {
      const t = String(r || "").replace(/\s+/g, " ").trim();
      // Machine labels (section:news, type=video) and sentences aren't tags.
      if (!t || t.length > 32 || /[:=|<>{}]/.test(t)) continue;
      if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
      if (tags.length >= MAX_TAGS) break;
    }
    return tags.length ? { site: (rule && rule.name) || siteName(url), tags } : null;
  }

  // A chapter page's link to its story's contents page.
  const CONTENTS_TEXT = /^(?:table of contents|contents|toc|index|chapters|chapter (?:list|index)|(?:full|all) chapters|(?:full )?chapter list|story index|story page|series page|novel page)\s*:?$/i;
  function contentsLink(doc, at) {
    const host = new URL(at).host;
    for (const a of doc.querySelectorAll("body a[href]")) {
      if (!CONTENTS_TEXT.test(a.textContent.replace(/\s+/g, " ").trim())) continue;
      const u = absolute(a.getAttribute("href"), at).split("#")[0];
      try { if (new URL(u).host === host && u !== at.split("#")[0]) return u; } catch (e) { /* next */ }
    }
    return null;
  }

  // A story page's link to its whole chapter list: one of its own pages
  // (under its address), by its address (/chapters) or its words.
  const FULL_TEXT = /^(?:(?:view|see|show|read|browse)\s+)?(?:(?:all|full|complete|whole)\s+(?:the\s+)?)?(?:chapters?(?:\s+(?:list|index))?|table of contents|contents|toc|index|list)\s*[›»>→]?$/i;
  const FULL_PATH = /^\/(?:all-?)?(?:chapters?(?:-?(?:list|index))?|table-of-contents|contents|toc)\/?$/i;
  function fullListLink(doc, at) {
    const here = new URL(at);
    const base = here.pathname.replace(/\/+$/, "");
    if (!base) return null;
    let worded = null;
    for (const a of doc.querySelectorAll("body a[href]")) {
      let x;
      try { x = new URL(absolute(a.getAttribute("href"), at)); } catch (e) { continue; }
      if (x.host !== here.host || !x.pathname.startsWith(base + "/")) continue;
      const u = x.href.split("#")[0];
      if (FULL_PATH.test(x.pathname.slice(base.length))) return u;
      const text = a.textContent.replace(/\s+/g, " ").trim();
      if (!worded && FULL_TEXT.test(text) && chapterNumber(text, u) == null) worded = u;
    }
    return worded;
  }

  // A chapter list split over pages (?page=2, /page/2/): the address of its
  // next page, null when there's none. From rel="next" or a Next link in the
  // page's pagination; else, whatever it sits in, a link or a drop-down's
  // choice that is this same list with the page number one higher.
  // LINK_PAGES is the most pages read by their links, TOC_PAGES the most
  // clicked through in the hidden browser.
  const TOC_PAGES = 40;
  const LINK_PAGES = 200;
  const NEXT_TEXT = /^(?:next(?: page)?|more|older|›|»|>|→)\s*[›»>→]?$/i;
  // A link may say more than a button: following one costs a page read, not
  // a click on something else.
  const NEXT_LINK = /^(?:next(?: (?:page|chapters|\d+(?: chapters)?))?|(?:(?:load|show|view|see) )?more(?: chapters)?|older(?: chapters)?|›|»|>|→)\s*[›»>→]?$/i;
  const PAGE_PATH = /\/page\/(\d+)\/?$/i;
  const pageNo = (x) => { const m = /[?&](?:page|paged|p|pg)=(\d+)(?=&|$)/i.exec(x.search) || PAGE_PATH.exec(x.pathname); return m ? Number(m[1]) : null; };
  const listPath = (x) => x.host + x.pathname.replace(PAGE_PATH, "").replace(/\/+$/, "");
  const sameList = (x, y) => listPath(x) === listPath(y);
  function nextListPage(doc, at) {
    const here = new URL(at);
    const ok = (u) => {
      try {
        const x = new URL(u);
        return x.host === here.host && x.href.split("#")[0] !== here.href.split("#")[0]
          && (x.pathname === here.pathname || /(?:\/page\/|[?&](?:page|p|pg)=|[/_-]p(?:age)?-?)\d+/i.test(x.pathname + x.search));
      } catch (e) { return false; }
    };
    const follows = (u) => { try { const x = new URL(u); return sameList(x, here) && pageNo(x) === (pageNo(here) || 1) + 1; } catch (e) { return false; } };
    const rel = doc.querySelector('link[rel~="next"][href], a[rel~="next"][href]');
    if (rel) { const u = absolute(rel.getAttribute("href"), at); if (ok(u)) return u; }
    const links = [...doc.querySelectorAll("body a[href]")].map((a) => ({ a, u: absolute(a.getAttribute("href"), at), text: a.textContent.replace(/\s+/g, " ").trim() }));
    for (const { a, u, text } of links) {
      if (!NEXT_LINK.test(text) && !/next/i.test(a.getAttribute("aria-label") || "") && !/^next\b/i.test(a.getAttribute("title") || "")) continue;
      if (a.closest('[class*="pag" i], [id*="pag" i], nav, [role=navigation]') ? ok(u) : follows(u)) return u;
    }
    const numbered = links.find(({ u, text }) => /^\d{1,4}$/.test(text) && follows(u) && Number(text) === pageNo(new URL(u)));
    if (numbered) return numbered.u;
    for (const o of doc.querySelectorAll("body select option[value]")) {
      const v = o.getAttribute("value").trim();
      if (/[/?]/.test(v) && follows(absolute(v, at))) return absolute(v, at);
    }
    return null;
  }
  // The NovelFull family (readnovelfull, novelbin, novelfull and their
  // mirrors) serves a title page with its first 30 chapters or none, and its
  // script swaps the chapter tab's #chapter-archive for the whole list from
  // /ajax/chapter-archive?novelId=<the page's data-novel-id> (a number on
  // readnovelfull, the slug on novelbin). Read here the same way. novelbin
  // puts that list's rows in a <template> its script copies out, so
  // templates are opened before the links are read. [] when the page isn't
  // one of them or the answer has no chapters.
  async function archiveChapters(doc, at, opts = {}) {
    const holder = doc.querySelector("#chapter-archive, #list-chapter");
    const idEl = doc.querySelector("[data-novel-id]");
    const id = idEl && idEl.getAttribute("data-novel-id").trim();
    if (!holder || !id) return [];
    if (opts.onProgress) opts.onProgress({ text: t("Reading the whole chapter list"), share: null });
    let res;
    try { res = await get(new URL("/ajax/chapter-archive?novelId=" + encodeURIComponent(id), at).href); } catch (e) { return []; }
    const d = parse(res.text, at);
    for (const tpl of [...d.querySelectorAll("template")]) tpl.replaceWith(tpl.content);
    return chaptersOnPage(d, at);
  }

  // Mode 1, this page: the chapter links on the page given.
  function chaptersOnPage(doc, at) {
    const links = widen(pickChapters(linkGroups(doc, at)), doc, at);
    // The list's own controls (its other pages, its order, the link to the
    // whole list) aren't chapters, unless they are what the list is made of
    // (a comic's ?page=12).
    const here = new URL(at), whole = fullListLink(doc, at);
    const chapters = links.filter((l) => {
      if (l.url === whole) return false;
      const x = new URL(l.url);
      return !sameList(x, here) || (pageNo(x) == null && !/[?&](?:sort|order|orderby|dir)=/i.test(x.search));
    });
    return chapters.length >= links.length / 2 ? chapters : links;
  }

  // A later page of the list: read as the first was, but a last page may
  // hold a chapter or two, too few to be told as a list by themselves. Links
  // numbered and marked up as the first page's chapters (`first`) are.
  function chaptersOnNextPage(doc, at, first) {
    const got = chaptersOnPage(doc, at);
    const known = first.find((l) => l.a && chapterNumber(l.text, l.url) != null);
    if (!known) return got;
    const shape = linkShape(known.a, known.a.ownerDocument.body);
    const like = linkGroups(doc, at).flat().filter((l, i, all) => chapterNumber(l.text, l.url) != null && linkShape(l.a, doc.body) === shape && all.findIndex((x) => x.url === l.url) === i);
    return !like.length || got.some((l) => l.url === like[0].url) ? got : readingOrder(like, like.map((l) => chapterNumber(l.text, l.url)));
  }

  // The list's pager: `next`, the address of its next page when that is a
  // link; `button`, true when it is a control with no address of its own
  // (a <button>, href="#" or "javascript:"), which only the page's script
  // answers; `total`, the highest page number it shows (no total: a pager
  // shows a few numbers around the page on show). A pager must share a
  // block with the chapters, short of the whole page, so a comments
  // section's pager isn't taken for the list's.
  const PAGER = '[class*="pag" i], [id*="pag" i], nav, [role=navigation]';
  const controlText = (n) => n.textContent.replace(/\s+/g, " ").trim();
  const isOff = (n) => n.disabled || n.getAttribute("aria-disabled") === "true" || /(^|\s)disabled(\s|$)/i.test(n.className || "") ||
    !!(n.parentElement && n.parentElement.tagName === "LI" && /(^|\s)disabled(\s|$)/i.test(n.parentElement.className || ""));
  function pagerOf(doc, at, links) {
    const out = { next: nextListPage(doc, at), button: false, total: 0 };
    const first = links && links[0] && links[0].a;
    const near = (box) => {
      if (!first) return true;
      let up = box;
      while (up && !up.contains(first)) up = up.parentElement;
      return !!up && up !== doc.body && up !== doc.documentElement;
    };
    for (const box of doc.querySelectorAll("body " + PAGER.split(", ").join(", body "))) {
      if (!near(box) || (first && box.contains(first))) continue;
      for (const n of box.querySelectorAll("a, button, [role=button]")) {
        const text = controlText(n);
        if (/^\d{1,4}$/.test(text)) out.total = Math.max(out.total, Number(text));
        if (isOff(n)) continue;
        const href = (n.getAttribute("href") || "").trim();
        const bare = n.tagName !== "A" || !href || href === "#" || /^javascript:/i.test(href);
        if (!bare) continue;
        if (NEXT_TEXT.test(text) || /next/i.test(n.getAttribute("aria-label") || "") || /^\d{1,4}$/.test(text)) out.button = true;
      }
    }
    return out;
  }

  // A page's list in the order the site reads it: pages whose first
  // chapter numbers go down (newest first) are turned around.
  function pageOrder(pages) {
    if (pages.length > 1) {
      const first = (list) => list.map((l) => chapterNumber(l.text, l.url)).find((n) => n != null);
      const a = first(pages[0]), b = first(pages[1]);
      if (a != null && b != null && b < a) pages = pages.reverse();
    }
    return pages.flat();
  }

  // Mode 2, the page buttons: the chapters of the list's other pages, read
  // by their links where the pager has them, else drawn in the hidden
  // browser and clicked through (Android; nothing more is read without it).
  // A list the page's script builds (no chapter links in the page as
  // fetched) is drawn too when it has a pager of buttons.
  async function chaptersAcrossPages(doc, at, links, opts = {}, read = {}) {
    const pager = pagerOf(doc, at, links);
    if (links.length && pager.next) return linkedPages(doc, at, links, pager, opts, read);
    if (pager.button && C.platform.canRender) {
      const drawn = await drawnPages(at, links, pager, opts);
      if (drawn.length > links.length) return drawn;
    }
    return links;
  }

  const pageNote = (n, total, count) => total >= n
    ? t("Reading the list's page {page} of about {pages}, {n} chapters", { page: n, pages: total, n: count })
    : t("Reading the list's page {page}, {n} chapters", { page: n, n: count });
  const pageShare = (n, total) => Math.min(0.95, total >= n ? n / total : 1 - 1 / (n + 1));

  // A list page read again when it fails: after 2, 5 and 15 s, or 5, 10 and
  // 20 s when the site asked to slow down. null when it can't be read; Stop
  // ends the wait.
  const PAGE_WAITS = [2, 5, 15], SLOW_WAITS = [5, 10, 20];
  async function getListPage(url, n, opts) {
    const stopped = () => !!(opts.signal && opts.signal.stopped);
    for (let tries = 0; ; tries++) {
      try { return await get(url); } catch (e) {
        if (e.gone || tries >= PAGE_WAITS.length || stopped()) return null;
        const s = (e.slow ? SLOW_WAITS : PAGE_WAITS)[tries];
        if (opts.onProgress) opts.onProgress({ text: e.slow ? t("The site asked to slow down. Trying page {page} again in {s} s", { page: n, s }) : t("Page {page} didn't load. Trying again in {s} s", { page: n, s }), share: null });
        for (const end = Date.now() + s * 1000; Date.now() < end && !stopped();) await new Promise((go) => setTimeout(go, 200));
        if (stopped()) return null;
      }
    }
  }

  // The list over pages by their links (?page=2, /page/2/), each read in
  // turn by its Next link, up to LINK_PAGES; Stop keeps what was read.
  // `read.partial` is set when pages are left that couldn't be read.
  async function linkedPages(doc, at, links, pager, opts, read) {
    const seen = new Set([at.split("#")[0]]);
    const urls = new Set(links.map((l) => l.url));
    const pages = [links];
    let total = pager.total;
    let next = pager.next;
    while (next && !seen.has(next)) {
      if (opts.signal && opts.signal.stopped) break;
      if (seen.size >= LINK_PAGES) { read.partial = true; break; }
      seen.add(next);
      if (opts.onProgress) opts.onProgress({ text: pageNote(seen.size, total, urls.size), share: pageShare(seen.size, total) });
      const res = await getListPage(next, seen.size, opts);
      if (opts.signal && opts.signal.stopped) break;
      if (!res) { read.partial = true; break; }
      const d = parse(res.text, res.url || next);
      const more = chaptersOnNextPage(d, res.url || next, links).filter((l) => !urls.has(l.url));
      if (!more.length) break;
      more.forEach((l) => urls.add(l.url));
      pages.push(more);
      total = Math.max(total, pagerOf(d, res.url || next, more).total);
      next = nextListPage(d, res.url || next);
    }
    return pageOrder(pages);
  }

  // The selector of the block holding every one of `els` (an id where it
  // has one, else its place under the body by tag), "" when that is the
  // body itself.
  function blockSelector(els) {
    let box = els[0] && els[0].parentElement;
    while (box && !els.every((a) => box.contains(a))) box = box.parentElement;
    const parts = [];
    for (let n = box; n && n.tagName !== "BODY" && n.tagName !== "HTML"; n = n.parentElement) {
      if (n.id && /^[A-Za-z][\w-]*$/.test(n.id)) { parts.unshift("#" + n.id); return parts.join(" > "); }
      let i = 1;
      for (let s = n.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === n.tagName) i++;
      parts.unshift(n.tagName.toLowerCase() + ":nth-of-type(" + i + ")");
    }
    return parts.length ? "body > " + parts.join(" > ") : "";
  }

  // The list over pages of buttons, drawn in the hidden browser and
  // clicked through by PAGER_WALK; each page's list is read as mode 1
  // reads a page. Stop keeps what was read.
  async function drawnPages(at, links, pager, opts) {
    const signal = opts.signal;
    const o = { list: blockSelector(links.map((l) => l.a).filter(Boolean)), pages: TOC_PAGES, settle: 8000, run: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) };
    const d = await C.platform.render(at, {
      collect: "(" + PAGER_WALK.toString() + ")(" + JSON.stringify(o) + ")",
      maxMs: 180000,
      onProgress: opts.onProgress ? (e) => opts.onProgress({ text: e.done ? pageNote(e.n, e.n, e.count || 0) : pageNote((e.n || 0) + 1, pager.total, e.count || 0), share: pageShare((e.n || 0) + 1, pager.total) }) : null,
      onId: signal ? (id) => { signal.current = id; } : null,
    });
    let got = null;
    try { got = d && d.collected ? JSON.parse(d.collected) : null; } catch (e) { got = null; }
    if (!got || !Array.isArray(got.pages)) return links;
    const urls = new Set(), pages = [];
    for (const html of got.pages) {
      const page = parse("<!doctype html><html><body>" + String(html) + "</body></html>", at);
      const more = chaptersOnPage(page, at).filter((l) => !urls.has(l.url));
      if (!more.length) continue;
      more.forEach((l) => urls.add(l.url));
      pages.push(more);
    }
    return pageOrder(pages);
  }

  // Runs in the hidden browser, every 400 ms (PageRender `collect`): keeps
  // the list's block (`list`, a selector; the body when it's "" or gone)
  // each time it shows a new page of links, then clicks the pager's Next
  // (a control worded Next, ›, »…, else the number after the page on
  // show) by script. Done when there is no Next or it is turned off, when
  // the list stays the same `settle` ms after a click, or after `pages`
  // pages. What it kept is in sessionStorage too, so a click that loads a
  // new address carries on. Pages go to window.__wpOut as { pages, done };
  // the reply says { done, n (pages kept), count (links seen), wait }.
  function PAGER_WALK(o) {
    var K = "__wpP", S, now = Date.now();
    try { S = JSON.parse(sessionStorage.getItem(K) || "null"); } catch (e) { S = null; }
    if (S && S.run !== o.run) S = null;
    S = S || (window.__wpP && window.__wpP.run === o.run ? window.__wpP : null) || { run: o.run, pages: [], sig: "", clicked: 0, count: 0, done: false };
    window.__wpP = S;
    var out = function (done) {
      S.done = S.done || done;
      try { sessionStorage.setItem(K, JSON.stringify(S)); } catch (e) { /* kept in the page only */ }
      window.__wpOut = JSON.stringify({ pages: S.pages, done: S.done });
      return JSON.stringify({ done: S.done, n: S.pages.length, count: S.count, wait: 0 });
    };
    if (S.done) return out(true);
    var box = (o.list && document.querySelector(o.list)) || document.body;
    var links = [].filter.call(box.querySelectorAll("a[href]"), function (a) { var c = a.closest("nav, header, footer, aside, [role=navigation]"); return !(c && c !== box && box.contains(c)) && !/^(#|javascript:)/i.test(a.getAttribute("href") || ""); });
    var sig = links.map(function (a) { return a.href; }).join("\n");
    if (!links.length) return out(false);
    if (sig !== S.sig) {
      S.sig = sig;
      S.clicked = 0;
      S.count += links.length;
      var copy = box.cloneNode(true);
      [].forEach.call(copy.querySelectorAll("script, style, noscript, template, svg, img, iframe"), function (n) { n.remove(); });
      S.pages.push(box === document.body ? copy.innerHTML : copy.outerHTML);
    } else if (S.clicked) {
      return out(now - S.clicked > (o.settle || 8000));
    }
    if (S.pages.length >= (o.pages || 40)) return out(true);
    var off = function (n) {
      var p = n.parentElement;
      return n.disabled || n.getAttribute("aria-disabled") === "true" || /(^|\s)disabled(\s|$)/i.test(n.className || "") || !!(p && p.tagName === "LI" && /(^|\s)disabled(\s|$)/i.test(p.className || ""));
    };
    var words = /^(?:next(?: page)?|more|older|›|»|>|→)\s*[›»>→]?$/i;
    var controls = [];
    [].forEach.call(document.querySelectorAll('[class*="pag" i], [id*="pag" i], nav, [role=navigation]'), function (p) {
      if (p.contains(box) && p !== box) return;
      [].forEach.call(p.querySelectorAll("a, button, [role=button]"), function (n) { if (controls.indexOf(n) < 0) controls.push(n); });
    });
    var text = function (n) { return n.textContent.replace(/\s+/g, " ").trim(); };
    var next = controls.filter(function (n) { return words.test(text(n)) || /next/i.test(n.getAttribute("aria-label") || ""); })[0];
    if (!next) {
      var cur = controls.filter(function (n) {
        var c = n.closest("li") || n;
        return /^\d+$/.test(text(n)) && (n.getAttribute("aria-current") || /(^|\s)(active|current|selected|is-active)(\s|$)/i.test(n.className + " " + c.className) || n.disabled);
      })[0];
      var at = cur ? parseInt(text(cur), 10) : S.pages.length;
      next = controls.filter(function (n) { return text(n) === String(at + 1); })[0];
    }
    if (!next || off(next)) return out(true);
    S.clicked = now;
    next.click();
    return out(false);
  }

  // A contents page whose chapters have names and no numbers: the
  // longest run of links alike in shape outside the site's menus: six
  // different addresses at least (not one page by its queries), all under
  // the same first folder of the site.
  function namedChapters(doc, at) {
    // On a story's own page, two folders down or more (/novel-book/a-tale),
    // its chapters sit under it or carry its name: a run of tag or genre
    // links (/tag/academy) isn't its chapters.
    const own = new URL(at).pathname.replace(/\/+$/, "");
    const slug = own.split("/").length > 2 ? own.split("/").pop().replace(/\.html?$/i, "") : "";
    const mine = (path) => !slug || path.startsWith(own.replace(/\.html?$/i, "") + "/") || path.split("/").includes(slug);
    let best = [];
    for (const g of linkGroups(doc, at)) {
      if (g.chrome === undefined || g.chrome || g.length < 6 || g.length <= best.length) continue;
      const seen = new Set();
      const links = g.filter((l) => !seen.has(l.url) && seen.add(l.url));
      const paths = links.map((l) => new URL(l.url).pathname);
      const firsts = new Set(paths.map((x) => x.split("/")[1] || ""));
      if (new Set(paths).size >= 6 && firsts.size === 1 && !firsts.has("") && paths.every(mine)) best = links;
    }
    return best;
  }

  // The picture a page offers for sharing (og:image): on a story's page,
  // its cover. Null when it has none.
  function pageImage(doc, base) {
    const m = doc.querySelector('meta[property="og:image"], meta[name="og:image"], meta[name="twitter:image"], meta[property="twitter:image"]');
    const url = m && absolute((m.getAttribute("content") || "").trim(), base);
    return url && /^https?:/.test(url) ? url : null;
  }

  // The site's icon: the largest one the page names up to 256 px (apple
  // touch icons are 180), else /favicon.ico.
  function siteIcon(doc, base) {
    const size = (l) => { const m = (l.getAttribute("sizes") || "").match(/(\d+)x\d+/); return m ? Number(m[1]) : /apple/i.test(l.getAttribute("rel")) ? 180 : 16; };
    const links = [...doc.querySelectorAll("link[rel][href]")].filter((l) => /(^|\s)(icon|apple-touch-icon(-precomposed)?)(\s|$)/i.test(l.getAttribute("rel")) && size(l) <= 256);
    links.sort((a, b) => size(b) - size(a));
    const url = links.length ? absolute(links[0].getAttribute("href"), base) : null;
    if (url && /^https?:/.test(url)) return url;
    try { return new URL("/favicon.ico", base).href; } catch (e) { return null; }
  }

  function readTitle(doc) {
    const og = doc.querySelector('meta[property="og:title"]');
    const h1s = doc.querySelectorAll("h1");
    return ((og && og.content) || (h1s.length === 1 ? h1s[0].textContent : "") || (doc.querySelector("title") || {}).textContent || "").replace(/\s+/g, " ").trim();
  }

  // The story's name from its chapter list. Some sites give every such page
  // the site's own name to share by (NovelNice's og:title), so then it's the
  // heading, or the tab's title, without its "Chapters" and the site.
  const LIST_WORDS = "(?:all |full )?(?:chapters?(?: list| index)?|table of contents|contents)";
  const LIST_ENDS = new RegExp("^" + LIST_WORDS + "(?:\\s*[-–—|:·]\\s*|$)|\\s*[-–—|:·]\\s*" + LIST_WORDS + "$", "gi");
  function storyTitle(doc) {
    const title = readTitle(doc);
    const meta = doc.querySelector('meta[property="og:site_name"]');
    const site = ((meta && meta.content) || "").trim().toLowerCase();
    const isSite = (x) => x.toLowerCase().startsWith(site) && /^\s*(?:[-–—|:·]|$)/.test(x.slice(site.length));
    if (!site || !isSite(title)) return title;
    const h1s = doc.querySelectorAll("h1");
    for (const n of [h1s.length === 1 ? h1s[0] : null, doc.querySelector("title")]) {
      let name = n ? n.textContent.replace(/\s+/g, " ").trim() : "";
      const tail = /\s*[-–—|:·]\s*([^-–—|:·]+)$/.exec(name);
      if (tail && tail[1].trim().toLowerCase() === site) name = name.slice(0, tail.index);
      name = name.replace(LIST_ENDS, "").trim();
      if (name && !isSite(name)) return name;
    }
    return title;
  }

  // ---- Sites with rules of their own (0.25.0) ----
  // Serial-fiction sites whose pages the general reader gets wrong: the
  // chapter text sits beside menus and comments, the chapter list is split
  // over pages or built by script, or text is hidden by the site's own CSS.
  // Each rule may give:
  //   fetch(url): the address to fetch instead (AO3's adult click-through)
  //   contents(doc, url, html): { title, links } when the page is a list of chapters
  //   list(doc, url, html): the chapter list read from any of its pages (Find chapters)
  //   chapter(doc, url): { content, title, series, byline, next, prev } for a chapter
  // contents and list may be async and fetch more pages.

  // Elements a page's own <style> hides outright (outside @media), which a
  // DOMParser document doesn't apply. Royal Road hides lines saying the
  // text was stolen from it among the paragraphs this way.
  function removeHidden(doc) {
    for (const st of doc.querySelectorAll("style")) {
      const css = st.textContent.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
      for (const [, sel, body] of css.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
        if (!/display\s*:\s*none|visibility\s*:\s*hidden/i.test(body)) continue;
        for (const one of sel.split(",")) {
          const q = one.trim();
          if (!q || /^(html|body|\*)$/i.test(q)) continue;
          try { doc.querySelectorAll(q).forEach((n) => n.remove()); } catch (e) { /* not a selector the DOM knows */ }
        }
      }
    }
  }

  // A note from the author, kept and set apart: a quote under its label.
  function noteBlock(doc, label, from) {
    const q = doc.createElement("blockquote");
    const head = doc.createElement("p");
    const b = doc.createElement("strong");
    b.textContent = label;
    head.append(b);
    q.append(head, ...[...from.childNodes].map((n) => n.cloneNode(true)));
    return q;
  }

  const text = (n) => (n ? n.textContent.replace(/\s+/g, " ").trim() : "");

  // The array a page's script assigns, e.g. `window.chapters = [...];`.
  function scriptJson(html, name) {
    const at = html.indexOf(name);
    if (at < 0) return null;
    const start = html.indexOf("[", at);
    if (start < 0) return null;
    try { return JSON.parse(balanced(html, start)); } catch (e) { return null; }
  }

  // The JSON array or object starting at `start`, up to its closing
  // bracket, or "" when it doesn't close.
  function balanced(html, start) {
    if (start < 0) return "";
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < html.length; i++) {
      const c = html[i];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "[" || c === "{") depth++;
      else if ((c === "]" || c === "}") && --depth === 0) return html.slice(start, i + 1);
    }
    return "";
  }

  const uniqueLinks = (links) => { const seen = new Set(); return links.filter((u) => u && !seen.has(u) && seen.add(u)); };

  // comix.to (1.69.0): every chapter is posted by several scan groups, so
  // a title's list is read for one group: the group in the address
  // (?group_id=307), else the more complete of an official one (Official,
  // or a publisher such as Tapas) and the group that posted the newest, the
  // official one when it has nine in ten of the other's. Chapters that group
  // skipped are taken from the other, then from any group (an official one
  // first). The site fetches its chapters with a token and an encrypted
  // answer, so the title page is drawn in the hidden browser and walked
  // there, a page of twenty at a time, by COMIX_WALK. Nothing is read without
  // that browser (iOS, the web copy).
  const COMIX_OFFICIAL = /^(official|tapas|webtoon|line webtoon|tappytoon|lezhin|manta|pocket comics|kakao(page| webtoon)?|piccoma|comikey|azuki|inky ?pen|viz|viz media|mangaplus|manga plus|crunchyroll|k ?manga|yen press|kodansha|seven seas)\b/i;

  // Runs in the hidden browser, every 400 ms (PageRender `collect`): reads
  // the rows of the page of the list on show, then clicks the next page's
  // number (by script: an ad's overlay takes a real tap).
  //
  // The site's firewall turns a list request away (403 captcha_required)
  // when pages come too fast: after about six in a row at 0.7 s, none at 6 s
  // each. So turns draw on an allowance, up to 2 at once and one more every
  // 6 s (`tok`, kept across walks by comixWalk). A turn that was refused is
  // seen at once, from the request's own status in the page's resource
  // timing, and sent again by loading that page's address (a second click
  // sends nothing: the page caches its answers) after 5 s, then 10, then
  // 20; a fourth refusal notes the page as missed. After a first refusal
  // the clicks go on being turned away while loads aren't, so every page
  // after it is loaded by its address too. What it has read is kept
  // in sessionStorage, so it carries on after that load.
  // `pages`: how many pages to read; `below`: stops once a page goes under
  // that chapter number; `above`: a page that starts under it backs up one;
  // `tokens`: the allowance it starts with. Rows go to window.__wpOut as
  // [href, group, label]; the reply says how it stands: { done, n, at, last,
  // wait (seconds until its next move), refused }.
  function COMIX_WALK(o) {
    var K = "__wpC", S, now = Date.now(), T = window.__wpTune || {};
    var DELAY = T.delays || [5000, 10000, 20000], GAP = T.gap || 6000;
    try { S = JSON.parse(sessionStorage.getItem(K) || "null"); } catch (e) { S = null; }
    S = S || window.__wpC || { rows: [], seen: {}, read: {}, last: 0, back: 0, missed: [], pending: 0, how: "", mode: "", asked: 0, tries: 0, hold: 0, count: 0, at: 0, born: now, tok: o.tokens == null ? 2 : o.tokens, tokAt: now };
    window.__wpC = S;
    S.tok = Math.min(2, S.tok + (now - S.tokAt) / GAP); S.tokAt = now;
    var save = function () { try { sessionStorage.setItem(K, JSON.stringify(S)); } catch (e) { /* kept in the page only */ } };
    var out = function (done, wait) {
      save();
      window.__wpOut = JSON.stringify({ rows: S.rows, last: S.last, missed: S.missed, done: done, at: S.at, tok: S.tok, count: S.count });
      return JSON.stringify({ done: done, n: S.rows.length, at: S.at, last: S.last, count: S.count, final: !!S.final, wait: Math.ceil((wait || 0) / 1000), refused: S.hold > 0 });
    };
    var rows = document.querySelectorAll(".mchap-row");
    var act = document.querySelector(".npager__num.is-active");
    var cur = act ? parseInt(act.textContent, 10) || 1 : parseInt(new URLSearchParams(location.search).get("page"), 10) || 1;
    var a0 = rows.length && rows[0].querySelector("a.mchap-row__primary");
    var top = a0 ? a0.getAttribute("href") : "";
    var numOf = function (h) { var m = /-chapter-(\d+(?:\.\d+)?)/.exec(h || ""); return m ? parseFloat(m[1]) : NaN; };
    var button = function (n) { return [].filter.call(document.querySelectorAll(".npager__num"), function (x) { return parseInt(x.textContent, 10) === n; })[0]; };
    // The status the site gave the list request for page n (0: none yet).
    var status = function (n) {
      var es = performance.getEntriesByType("resource"), st = 0, re = new RegExp("/chapters\\?(.*&)?page=" + n + "(&|$)");
      for (var i = 0; i < es.length; i++) if (re.test(es[i].name)) st = es[i].responseStatus || 0;
      return st;
    };
    var known = typeof PerformanceResourceTiming !== "undefined" && "responseStatus" in PerformanceResourceTiming.prototype;
    // After a refusal the page's own clicks go on being turned away while a
    // fresh load of a page's address is let through (measured), so from then
    // on the next page is loaded by its address (`mode` "load").
    var go = function (n) {
      var b = button(n);
      if (S.mode === "load" ? (n > S.last || S.read[n] === 1) : !b) return out(n > S.last || S.read[n] === 1);
      if (S.tok < 1) return out(false, (1 - S.tok) * GAP);
      S.tok -= 1;
      if (S.mode === "load") return load(n, true);
      S.pending = n; S.how = "click"; S.top = top; S.asked = now; S.tries = 0; S.hold = 0; b.click();
      return out(false);
    };
    var load = function (n, spent) {
      var u = new URL(location.href); u.searchParams.set("page", n);
      S.pending = n; S.how = "load"; S.top = ""; S.asked = now; S.hold = 0; if (!spent) { S.tok = 0; S.tokAt = now; }
      if (!spent) S.tries = S.tries || 0;
      save();
      (window.__wpLoad || function (h) { location.replace(h); })(u.href);
      return out(false);
    };
    // The first page itself may be the one turned away: nothing on show.
    if (!rows.length && !S.pending) { S.pending = cur; S.how = "load"; S.asked = S.born; }
    if (S.pending) {
      var come = rows.length && cur === S.pending && (S.how === "load" || top !== S.top);
      if (!come) {
        if (S.hold) {
          if (now < S.hold) return out(false, S.hold - now);
          return load(S.pending);
        }
        var st = status(S.pending);
        // Turned away (403, 429), or no answer: at once from the status; a
        // WebView that doesn't give one is waited on for 4 s, and a slow one
        // for 20.
        var refused = st >= 400 || (!st && now - S.asked > (known ? 20000 : 4000));
        if (!refused) return out(false);
        S.tries++;
        S.mode = "load";
        if (S.tries <= DELAY.length) { S.hold = now + DELAY[S.tries - 1]; return out(false, DELAY[S.tries - 1]); }
        S.missed.push(S.pending); var skip = S.pending; S.pending = 0; S.tries = 0; S.hold = 0;
        return rows.length ? go(skip + 1) : load(skip + 1);
      }
      S.pending = 0; S.tries = 0; S.hold = 0;
    }
    var nums = [].map.call(document.querySelectorAll(".npager__num"), function (x) { return parseInt(x.textContent, 10) || 0; });
    S.last = Math.max.apply(null, [S.last, cur].concat(nums));
    // The pager shows eight numbers around the page on show, three of them
    // after it (page 5: 1 to 8): fewer than three after it, and its last is
    // the list's last (`final`), not just the furthest seen so far.
    if (S.last - cur < 3) S.final = true;
    if (!S.read[cur]) {
      S.read[cur] = 1;
      S.at = Math.max(S.at, cur);
      var low = Infinity, high = -Infinity;
      [].forEach.call(rows, function (r) {
        var a = r.querySelector("a.mchap-row__primary");
        if (!a) return;
        var h = a.getAttribute("href"), n = numOf(h);
        if (n < low) low = n;
        if (n > high) high = n;
        if (S.seen[h]) return;
        S.seen[h] = 1;
        var g = r.querySelector("a.mchap-row__group[href]");
        var gm = g && /\/groups\/(\d+)/.exec(g.getAttribute("href"));
        var lab = r.querySelector(".mchap-row__ch");
        S.rows.push([h, gm ? gm[1] : "0", lab ? lab.textContent.replace(/\s+/g, " ").trim() : ""]);
      });
      S.count++;
      // Backing up only until a page reaches `above`: from there it goes on down.
      if (o.above != null && high >= o.above) S.reached = true;
      if (o.above != null && !S.reached && high < o.above && cur > 1 && S.back < 40) { S.back++; return go(cur - 1); }
      if (o.below != null && low < o.below) return out(true);
      if (o.pages && S.count >= o.pages) return out(true);
    }
    return go(cur + 1);
  }

  // The allowance of page turns the firewall lets through, kept across the
  // walks of a read (it counts a connection's requests, not a page's).
  // comix.to's reader (2026-11) holds every panel's address from the start,
  // in the props of each slot's React component, but puts a picture in a
  // slot only once it scrolls into view, which a hidden page with the screen
  // off never does ("Only 3 of 159 pictures loaded"). Run in the hidden page
  // by PageRender (`mark`) at every step, this writes each slot's address on
  // the slot as `data-wp-src`, so the chapter is whole as soon as its slots
  // are made. The props name the address with a stand-in host and the
  // reader's own host beside it ("https://wyr.<any>.site/hi/…" and
  // "kkplayer.wtf", which it shows as "https://wyr.kkplayer.wtf/hi/…"); a
  // slot already showing its picture says which of the two is right, and
  // until one does, the reader's host is used. Nothing is clicked or loaded.
  function COMIX_MARK() {
    const slots = document.querySelectorAll(".rpage-page");
    const found = [];
    let swap = null;
    for (const slot of slots) {
      const key = Object.keys(slot).find((k) => k.startsWith("__reactFiber"));
      let f = key && slot[key], page = null;
      for (let i = 0; f && i < 4 && !page; i++, f = f.return) {
        const props = f.memoizedProps;
        for (const v of props && typeof props === "object" ? Object.values(props) : []) {
          if (v && typeof v === "object" && !Array.isArray(v) && !v.$$typeof && Object.values(v).some((x) => typeof x === "string" && /^https?:\/\//.test(x))) { page = v; break; }
        }
      }
      if (!page) continue;
      const vals = Object.values(page).filter((x) => typeof x === "string");
      const url = vals.find((x) => /^https?:\/\//.test(x));
      const host = vals.find((x) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(x));
      let moved = "";
      try { const u = new URL(url); if (host) { u.hostname = u.hostname.split(".")[0] + "." + host; moved = u.href; } } catch (e) { continue; }
      const img = slot.querySelector(".rpage-page__img[src^=http]");
      const shown = img && img.getAttribute("src");
      if (shown && swap === null) swap = shown === moved ? true : shown === url ? false : null;
      found.push({ slot, url, moved, shown });
    }
    for (const x of found) {
      const src = x.shown || (swap === false || !x.moved ? x.url : x.moved);
      if (src && x.slot.getAttribute("data-wp-src") !== src) x.slot.setAttribute("data-wp-src", src);
    }
    return found.length;
  }

  const comixAllowance = { n: 2, at: 0 };
  const comixTokens = () => Math.min(2, comixAllowance.n + (Date.now() - (comixAllowance.at || Date.now())) / 6000);

  // One walk of a list (`group`, or every group's with null) from page
  // `start`: { rows: [{ url, n, group, label }], last, missed }, or null
  // without the hidden browser or when nothing came.
  // A whole list read stops after COMIX_BUDGET, a safety cap: the walker
  // retries a refused page in seconds, and the read goes on in the
  // background (a notification), so a long title just takes its time.
  const COMIX_BUDGET = 45 * 60000;
  async function comixWalk(origin, titlePath, group, start, o, until, onStep, signal) {
    const rows = [], missed = new Set();
    let last = 1, from = Math.max(1, start || 1), pages = 0;
    until = until || Date.now() + COMIX_BUDGET;
    // Pages read, over every render of this walk (it may be carried on).
    const told = onStep ? (e) => onStep({ ...e, count: pages + (e.count || 0) }) : null;
    // A walk that stopped short is carried on from the page after the last read.
    for (let tries = 0; tries < 12 && until - Date.now() > 15000 && !(signal && signal.stopped); tries++) {
      const a = new URL(origin + titlePath);
      if (group != null) a.searchParams.set("group_id", group);
      if (from > 1) a.searchParams.set("page", from);
      const opts = { ...(o || {}), tokens: comixTokens() };
      const d = await C.platform.render(a.href, {
        collect: "(" + COMIX_WALK.toString() + ")(" + JSON.stringify(opts) + ")",
        maxMs: Math.min(300000, until - Date.now()), retryMs: 5000,
        onProgress: told,
        onId: signal ? (id) => { signal.current = id; } : null,
      });
      let got = null;
      try { got = d && d.collected ? JSON.parse(d.collected) : null; } catch (e) { got = null; }
      if (!got || !Array.isArray(got.rows)) break;
      if (typeof got.tok === "number") { comixAllowance.n = got.tok; comixAllowance.at = Date.now(); }
      pages += got.count || 0;
      rows.push(...got.rows);
      for (const n of got.missed || []) missed.add(n);
      last = Math.max(last, got.last || 1);
      if (got.done || !got.at || got.at < from || got.at >= last) break;
      from = got.at + 1;
    }
    // A page the site kept turning away is read again, on its own.
    for (const n of [...missed].slice(0, 20)) {
      if ((o && o.again === false) || until - Date.now() < 15000 || (signal && signal.stopped)) break;
      const one = await comixWalk(origin, titlePath, group, n, { pages: 1, again: false }, until, null, signal);
      if (one) { rows.push(...one.raw); missed.delete(n); pages += one.pages; }
    }
    if (!rows.length) return null;
    const seen = new Set();
    const raw = rows.filter(([h]) => !seen.has(h) && seen.add(h));
    return {
      raw, last, pages, missed: [...missed],
      rows: raw.map(([h, g, label]) => ({
        url: absolute(h, origin),
        // From the address: the link's words go on with the chapter's title.
        n: parseFloat((String(h).match(/-chapter-(\d+(?:\.\d+)?)/) || [])[1]),
        group: String(g || "0"), label: String(label || ""),
      })).filter((r) => Number.isFinite(r.n)),
    };
  }

  // A group's chapters, one upload a number (the first listed: the newest),
  // without a whole volume posted as one (its label "Vol.22", no "Ch.").
  function comixChapters(rows, group) {
    const mine = rows.filter((r) => group == null || r.group === String(group));
    const numbered = mine.filter((r) => /\bCh\./i.test(r.label) || !/^Vol\.?\s*\d/i.test(r.label));
    const keep = numbered.length ? numbered : mine;
    const by = new Map();
    for (const r of keep) if (!by.has(r.n)) by.set(r.n, r);
    return by;
  }

  // The pages filling gaps reads, every group's list from page `start` down
  // to chapter `low`: chapters / (chapters a page on the first page), with
  // half again for the older chapters more groups posted (The Gamer: one
  // upload a chapter on its first page, two in the middle; 37 pages
  // expected, 34 read). The same guess before the main list is read and
  // after, so the bar doesn't wait between them.
  const gapPages = (latest, low, per, start) => Math.max(2, Math.ceil((latest - low) / Math.max(1, per) * 1.5) - start + 1);

  // The title's status, from the title page's own data (`#initial-data`,
  // the manga's detail), else any generic reader's word.
  function comixStatus(doc) {
    try {
      const q = JSON.parse(doc.querySelector("#initial-data").textContent).queries || {};
      for (const [k, v] of Object.entries(q)) {
        if (!/^\["manga","detail",/.test(k) || !v) continue;
        for (const f of ["status", "publicationStatus", "releaseStatus"]) { const w = statusWord(v[f]); if (w) return w; }
      }
    } catch (e) { /* no data */ }
    return dataStatus(doc) || labelledStatus(doc);
  }
  async function comixList(doc, url, ignored, opts = {}) {
    if (!C.platform.canRender) return [];
    const u = new URL(url);
    const m = u.pathname.match(/^(\/title\/([a-z0-9]+)-[^/]+)(\/|$)/i);
    if (!m) return [];
    const titlePath = m[1], hid = m[2];
    // A chapter's address leads to its title's page, which names the groups.
    if (u.pathname.replace(/\/$/, "") !== titlePath) {
      const res = await get(u.origin + titlePath);
      doc = parse(res.text, res.url || u.origin + titlePath);
    }
    let data = {};
    try { data = JSON.parse(doc.querySelector("#initial-data").textContent).queries || {}; } catch (e) { /* no groups to choose from */ }
    const groups = (data[JSON.stringify(["manga", "groups", hid])] || []).filter((g) => g && g.name);
    const detail = data[JSON.stringify(["manga", "detail", hid])] || {};
    const official = new Set(groups.filter((g) => g.id !== 0 && COMIX_OFFICIAL.test(g.name)).map((g) => String(g.id)));
    const until = Date.now() + COMIX_BUDGET;
    // How the read stands, for a progress bar: the share is the page turns
    // done over the page turns the read is expected to take. `plan` holds a
    // step each, estimated before it is walked (a group's list: the newest
    // chapter / 20 pages) and corrected once the walk sees its real end or
    // ends; the share never goes back, and only "Found" makes it whole.
    const perList = Math.max(1, Math.ceil((detail.latestChapter || 20) / 20));
    const plan = { title: { est: 1, done: 1, final: true } };
    let shown = 0;
    // Each step weighs its estimate; how far it is goes with the pages read,
    // straight up to four fifths of the estimate, then easing towards the
    // whole without reaching it while its end is out of sight: a list longer
    // than guessed slows the bar instead of stopping it near full.
    const along = (x) => {
      if (x.final) return Math.min(1, x.done / Math.max(1, x.est));
      const k = x.done / Math.max(1, x.est);
      return k <= 0.8 ? k : 0.8 + 0.2 * (1 - Math.exp(-(k - 0.8) / 0.3));
    };
    const shareNow = () => {
      let d = 0, e = 0;
      for (const x of Object.values(plan)) { const w = Math.max(1, x.est); d += w * along(x); e += w; }
      return Math.min(0.99, d / Math.max(1, e));
    };
    const say = (text, whole) => {
      if (!opts.onProgress) return;
      shown = whole ? 1 : Math.max(shown, shareNow());
      opts.onProgress({ text, share: shown });
    };
    const nameOf = (g) => ((groups.find((x) => String(x.id) === String(g)) || {}).name) || t("every group");
    const stepFor = (name, key) => !opts.onProgress ? null : (e) => {
      const x = plan[key] || (plan[key] = { est: perList, done: 0 });
      x.done = e.count || 0;
      // Its real end in sight: the estimate becomes the list's length.
      if (e.final && e.last) { x.est = Math.max(x.done, e.last - (x.from || 1) + 1); x.final = true; }
      const pages = Math.max(x.est + (x.from || 1) - 1, e.at || 0);
      say(e.refused
        ? t("The site asked to slow down. Trying page {page} again in {s} s", { page: (e.at || 0) + 1, s: e.wait })
        : e.final
          ? t("Reading {name}: page {at} of {pages}, {n} chapters", { name, at: Math.max(1, e.at || 0), pages: e.last, n: e.n })
          : t("Reading {name}: page {at} of about {pages}, {n} chapters", { name, at: Math.max(1, e.at || 0), pages, n: e.n }));
    };
    // A walk that ended: what it read is what that step was.
    const ended = (key, w) => { if (plan[key]) { plan[key].done = w ? w.pages : plan[key].done; plan[key].est = plan[key].done; plan[key].final = true; } };
    // The whole read, estimated before any of it: the groups' first page,
    // two lists to compare (or the address's group's), and filling gaps.
    const named = new URL(url).searchParams.get("group_id");
    if (named == null) Object.assign(plan, { first: { est: 1, done: 0 }, picks: { est: 2 * perList, done: 0 } });
    else plan["g" + named] = { est: perList, done: 0 };
    plan.gaps = { est: perList, done: 0 };
    say(t("Reading the title page"));
    const walks = new Map();
    const walk = async (group) => {
      const k = group == null ? "" : String(group);
      if (!walks.has(k)) {
        plan["g" + k] = plan["g" + k] || { est: perList, done: 0 };
        walks.set(k, await comixWalk(u.origin, titlePath, group, 1, {}, until, stepFor(nameOf(group), "g" + k), opts.signal));
        ended("g" + k, walks.get(k));
      }
      return walks.get(k);
    };

    // The group: the address's, else the more complete of the official one
    // and the group of the newest upload.
    let group = u.searchParams.get("group_id");
    let main = null;
    // A check for new chapters of a title read before (the address names its
    // group): the list is newest first, so only the pages down to the newest
    // chapter already known are read, and the rest is what was found last time.
    const nOf = (l) => parseFloat((String(l).match(/-chapter-(\d+(?:\.\d+)?)/) || [])[1]);
    const known = (opts.known || []).filter((l) => Number.isFinite(nOf(l)));
    if (group != null && known.length) {
      const top = Math.max(...known.map(nOf));
      // The pages down to the newest chapter known: the whole of this read.
      for (const k of Object.keys(plan)) if (k !== "title") delete plan[k];
      plan.known = { est: Math.max(1, Math.ceil(((detail.latestChapter || top) - top) / 20) + 1), done: 0 };
      const w = await comixWalk(u.origin, titlePath, group, 1, { below: top - 0.001 }, until, stepFor(nameOf(group), "known"), opts.signal);
      const byN = new Map(known.map((l) => [nOf(l), l]));
      // Chapters the group has newer than the newest known (a decimal one
      // between known ones is found too: the page that has it is read).
      for (const r of w ? comixChapters(w.rows, group).values() : []) if (!byN.has(r.n)) byN.set(r.n, r.url);
      const links = [...byN.entries()].sort((x, y) => x[0] - y[0]).map(([, l]) => l);
      return { links, title: detail.title || "", page: u.origin + titlePath + "?group_id=" + group };
    }
    if (group != null) {
      main = await walk(group);
    } else {
      // The first page of every group's list: who posted the newest.
      say(t("Comparing the scan groups"));
      const top = await comixWalk(u.origin, titlePath, null, 1, { pages: 1 }, until, null, opts.signal);
      walks.set("*", top);
      Object.assign(plan.first, { done: 1, final: true });
      // Every group's list is about the newest chapter / (chapters a page)
      // pages, and filling gaps may read most of it (The Gamer: 31 of 34):
      // kept whole, so the bar never waits on it; a title with no gaps jumps.
      const perPage = top ? Math.max(1, new Set(top.rows.map((r) => r.n)).size) : 20;
      plan.gaps = { est: gapPages(detail.latestChapter || 20, 1, perPage, 1), done: 0 };
      const newest = top && top.rows.find((r) => r.group !== "0");
      const off = groups.find((g) => /^official$/i.test(g.name)) || groups.find((g) => official.has(String(g.id)));
      const sized = [];
      const picks = [...new Set([off && String(off.id), newest && newest.group].filter(Boolean))];
      // Both lists to read are in the plan before the first is walked.
      delete plan.picks;
      for (const g of picks) plan["g" + g] = { est: perList, done: 0 };
      for (const g of picks) {
        const w = await walk(g);
        if (w) sized.push({ g, w, n: comixChapters(w.rows, g).size });
      }
      const most = Math.max(0, ...sized.map((x) => x.n));
      const pick = sized.find((x) => official.has(x.g) && x.n >= most * 0.9) || sized.find((x) => x.n === most);
      if (pick) { group = pick.g; main = pick.w; }
      else if (top) { group = null; main = top; }
    }
    if (!main) return [];
    const chapters = comixChapters(main.rows, group);

    // Whole numbers the group skipped: from the other group read, then
    // from every group's list, read only from where those numbers are.
    const latest = Math.max(detail.latestChapter || 0, ...chapters.keys());
    const lowest = Math.min(1, ...chapters.keys());
    const want = () => { const w = []; for (let n = Math.max(0, Math.ceil(lowest)); n <= latest; n++) if (!chapters.has(n)) w.push(n); return w; };
    // How many uploads each group has, over everything read: the busiest
    // fills a gap when no official group has it.
    const counts = new Map();
    const count = (rows) => { for (const r of rows) counts.set(r.group, (counts.get(r.group) || 0) + 1); };
    for (const w of walks.values()) if (w) count(w.rows);
    const fill = (rows) => {
      const byN = new Map();
      for (const r of rows) {
        if (r.group === String(group) || !Number.isInteger(r.n) || chapters.has(r.n)) continue;
        if (!/\bCh\./i.test(r.label) && /^Vol\.?\s*\d/i.test(r.label)) continue;
        (byN.get(r.n) || byN.set(r.n, []).get(r.n)).push(r);
      }
      for (const [n, rs] of byN) {
        rs.sort((x, y) => (official.has(y.group) - official.has(x.group)) || ((counts.get(y.group) || 0) - (counts.get(x.group) || 0)));
        chapters.set(n, rs[0]);
      }
    };
    // A whole list read first, the first page of every group's after.
    for (const [k, w] of walks) if (k !== String(group) && k !== "*" && w) fill(w.rows);
    if (walks.get("*")) fill(walks.get("*").rows);
    const gaps = want();
    if (!gaps.length || until - Date.now() <= 30000) delete plan.gaps;
    if (gaps.length && until - Date.now() > 30000) {
      say(tn(gaps.length, "Filling in {n} missing chapter from other groups", "Filling in {n} missing chapters from other groups", { n: gaps.length }));
      // Every group's list, newest first: a number's page is guessed from
      // how many uploads a chapter has on the first page, then walked down.
      const first = walks.get("*") || await comixWalk(u.origin, titlePath, null, 1, { pages: 1 }, until, null, opts.signal);
      if (first) {
        const per = Math.max(1, new Set(first.rows.map((r) => r.n)).size);
        const top = Math.max(...gaps);
        const start = Math.max(1, Math.floor((latest - top) / per) - 1);
        // It stops once past the lowest missing number (`below`), 150 pages
        // at most; the bar expects `gapPages` of it.
        plan.gaps = { est: gapPages(latest, Math.min(...gaps), per, start), done: 0, from: start };
        const all = await comixWalk(u.origin, titlePath, null, start, { above: top, below: Math.min(...gaps), pages: 150 }, until, stepFor(nameOf(null), "gaps"), opts.signal);
        ended("gaps", all);
        if (all) { count(all.rows); fill(all.rows); }
      }
    }
    const links = [...chapters.entries()].sort((x, y) => x[0] - y[0]).map(([, r]) => r.url);
    say(tn(links.length, "Found {n} chapter", "Found {n} chapters", { n: links.length }), true);
    return { links: uniqueLinks(links), title: detail.title || "", status: comixStatus(doc), page: u.origin + titlePath + (group != null ? "?group_id=" + group : "") };
  }

  // comix.to gives a title a new id now and then (lly3j-how-to-use-a-returner
  // became 53qnl-…, 2026-11): the old address and its chapters answer 404.
  // The title is looked up by its name on the site's search page, drawn in
  // the hidden browser, and the address rebuilt with the new id; a chapter
  // keeps its old id there, which the site sends on to the chapter's new one.
  async function comixMoved(url) {
    if (!C.platform.canRender) return null;
    const u = new URL(url);
    const m = u.pathname.match(/^\/title\/([a-z0-9]+)-([^/]+)(\/.*)?$/i);
    if (!m) return null;
    const [, hid, slug, rest] = m;
    const q = "https://comix.to/browse?q=" + encodeURIComponent(slug.replace(/-/g, " "));
    const d = await C.platform.render(q, { waitFor: 'a[href*="/title/"]', retryMs: 5000 });
    if (!d) return null;
    const found = [...parse(d.text, q).querySelectorAll('a[href*="/title/"]')]
      .map((a) => (a.getAttribute("href").match(/\/title\/([a-z0-9]+)-([^/?#]+)/i) || []))
      .find((x) => x[2] === slug && x[1] !== hid);
    if (!found) return null;
    return u.origin + "/title/" + found[1] + "-" + slug + (rest || "") + u.search;
  }

  // ---- Wuxiaworld (1.75.0) ----
  // The site draws its chapter list and chapter text from its own API
  // (api2.wuxiaworld.com, gRPC-web), so a novel's page holds neither. The
  // text form of gRPC-web (base64 of the framed protobuf) goes through
  // `platform.request` like any other text, with no binary plumbing. Only
  // the few fields read here are written down, from the site's published
  // schema as other readers use it (LNReader, lightnovel-crawler). Nobody
  // is signed in, so a chapter Wuxiaworld holds back (Karma, VIP, advance
  // chapters) is left out of the list, and a saved one that comes back
  // empty says it's locked.
  const WW_API = "https://api2.wuxiaworld.com/wuxiaworld.api.v2.";
  function pbVar(n) { const b = []; while (n >= 128) { b.push((n % 128) | 128); n = Math.floor(n / 128); } b.push(n); return b; }
  function pbStr(field, s) { const v = [...new TextEncoder().encode(s)]; return [...pbVar(field * 8 + 2), ...pbVar(v.length), ...v]; }
  function pbMsg(field, bytes) { return [...pbVar(field * 8 + 2), ...pbVar(bytes.length), ...bytes]; }
  // [field, value] for each field of a message: a number (varint or fixed
  // 32), or the bytes of a string or nested message.
  function* pbFields(b) {
    let i = 0;
    const varint = () => { let v = 0, m = 1; while (i < b.length) { const c = b[i++]; v += (c & 127) * m; if (c < 128) return v; m *= 128; } return v; };
    while (i < b.length) {
      const h = varint(), field = Math.floor(h / 8), wire = h % 8;
      if (wire === 0) yield [field, varint()];
      else if (wire === 2) { const n = varint(); yield [field, b.subarray(i, i + n)]; i += n; }
      else if (wire === 5) { yield [field, new DataView(b.buffer, b.byteOffset + i, 4).getInt32(0, true)]; i += 4; }
      else if (wire === 1) i += 8;
      else return;
    }
  }
  const pbText = (b) => new TextDecoder().decode(b);
  // A wrapper message (StringValue, BoolValue): its one field.
  const pbWrapped = (b, str) => { for (const [f, v] of pbFields(b)) if (f === 1) return str ? pbText(v) : v; return str ? "" : 0; };
  // A decimal: whole units plus nanos.
  const pbDecimal = (b) => { let u = 0, n = 0; for (const [f, v] of pbFields(b)) { if (f === 1) u = v; else if (f === 2) n = v; } return u + n / 1e9; };
  function wwNovel(b) {
    const o = { id: 0, name: "", slug: "", status: -1, cover: "", author: "", free: 0, genres: [] };
    for (const [f, v] of pbFields(b)) {
      if (f === 1) o.id = v;
      else if (f === 2) o.name = pbText(v);
      else if (f === 3) o.slug = pbText(v);
      else if (f === 4) o.status = v;
      else if (f === 10) o.cover = pbWrapped(v, true);
      else if (f === 13) o.author = pbWrapped(v, true);
      else if (f === 14) { for (const [g, w] of pbFields(v)) if (g === 3) o.free = pbDecimal(w); }
      else if (f === 16) o.genres.push(pbText(v));
    }
    return o;
  }
  function wwChapter(b) {
    const o = { name: "", slug: "", number: null, content: "", thoughts: "", unlocked: null, free: null, offset: 0 };
    for (const [f, v] of pbFields(b)) {
      if (f === 2) o.name = pbText(v);
      else if (f === 3) o.slug = pbText(v);
      else if (f === 4) o.number = pbDecimal(v);
      else if (f === 5) o.content = pbWrapped(v, true);
      else if (f === 16) { for (const [g, w] of pbFields(v)) if (g === 1) o.unlocked = pbWrapped(w) !== 0; }
      else if (f === 17) o.offset = v;
      else if (f === 19) o.thoughts = pbWrapped(v, true);
      else if (f === 20) { for (const [g, w] of pbFields(v)) if (g === 1) o.free = w !== 0; }
    }
    return o;
  }
  // One call: the request's fields in, the reply message's bytes out.
  async function wwCall(method, bytes, referer) {
    const n = bytes.length;
    const body = btoa(String.fromCharCode(0, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255, ...bytes));
    // The text form first; a server that answers it with bytes, or turns it
    // away, gets the plain binary form, the way the site's own scripts talk.
    let why = "";
    for (const binary of [false, true]) {
      const mime = binary ? "application/grpc-web+proto" : "application/grpc-web-text";
      let res;
      try {
        res = await C.platform.request(WW_API + method, { method: "POST", body, binary, headers: { "Content-Type": mime, Accept: mime, "X-Grpc-Web": "1", Origin: "https://www.wuxiaworld.com", Referer: referer || "https://www.wuxiaworld.com/" } });
      } catch (e) {
        // A browser can't call the API (no CORS, and the fetch proxy only
        // passes GET), so only the apps read Wuxiaworld.
        throw new SaveError(C.platform.canReadPages
          ? t("Couldn't reach this page. Check the link, or try again when you're online.")
          : t("This browser can't reach that site directly. Save it in Waypage on your phone, then bring it here with a backup."), C.platform.canReadPages);
      }
      if (res.status === 429) throw slowDown();
      let out;
      try { out = Uint8Array.from(atob(String(res.text).replace(/\s/g, "")), (c) => c.charCodeAt(0)); } catch (e) { out = null; }
      if (res.status < 400 && out && out.length >= 5 && out[0] === 0) {
        const len = ((out[1] << 24) | (out[2] << 16) | (out[3] << 8) | out[4]) >>> 0;
        return out.subarray(5, 5 + len);
      }
      // What came back, for Report a problem and the error: the status, and
      // the start of the answer (a trailer frame says grpc-status/grpc-message).
      const seen = out ? Array.from(out.subarray(0, 120), (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ".")).join("") : String(res.text).slice(0, 120).replace(/\s+/g, " ");
      why += (why ? "; " : "") + (binary ? "bytes" : "text") + " " + res.status + " " + seen;
    }
    throw new SaveError(t("The site's answer couldn't be read. Try again later.") + " (" + why.slice(0, 240) + ")", true);
  }
  const wwSlugs = (url) => {
    const m = new URL(url).pathname.match(/^\/novel\/([^/]+)(?:\/([^/]+))?\/?$/);
    return m ? { novel: decodeURIComponent(m[1]), chapter: m[2] ? decodeURIComponent(m[2]) : "" } : null;
  };
  const wwNovels = new Map();
  async function wwGetNovel(slug, referer) {
    if (wwNovels.has(slug)) return wwNovels.get(slug);
    const reply = await wwCall("Novels/GetNovel", pbStr(2, slug), referer);
    let item = null;
    for (const [f, v] of pbFields(reply)) if (f === 1) item = wwNovel(v);
    if (!item || !item.id) throw new SaveError(t("That page doesn't exist any more. Check the link."), false, true);
    wwNovels.set(slug, item);
    return item;
  }
  // Free to read without signing in: not marked locked, and not past the
  // free chapters when the novel says how many. A chapter with no word
  // either way is listed, and saving it finds out.
  const wwFree = (c, novel) => c.unlocked === false ? false : c.free !== null ? c.free : !(novel.free > 0 && c.number !== null && c.number > novel.free);
  async function wwList(doc, url) {
    const s = wwSlugs(url);
    if (!s || s.chapter) return [];
    const novel = await wwGetNovel(s.novel, url);
    const reply = await wwCall("Chapters/GetChapterList", [...pbVar(8), ...pbVar(novel.id)], url);
    const chapters = [];
    for (const [f, group] of pbFields(reply)) {
      if (f !== 1) continue;
      for (const [g, item] of pbFields(group)) if (g === 6) chapters.push(wwChapter(item));
    }
    // Oldest first, as the rest of Waypage lists a story.
    if (chapters.every((c) => c.number !== null)) chapters.sort((a, b) => a.number - b.number);
    else if (chapters.every((c) => c.offset)) chapters.sort((a, b) => a.offset - b.offset);
    const links = chapters.filter((c) => c.slug && wwFree(c, novel)).map((c) => "https://www.wuxiaworld.com/novel/" + encodeURIComponent(s.novel) + "/" + encodeURIComponent(c.slug));
    const status = novel.status === 1 ? "ongoing" : novel.status === 2 ? "hiatus" : novel.status === 0 ? "completed" : "";
    return { links, title: novel.name, page: "https://www.wuxiaworld.com/novel/" + encodeURIComponent(s.novel), status, tags: novel.genres, cover: novel.cover };
  }
  async function wwBuild(url) {
    const s = wwSlugs(url);
    if (!s || !s.chapter) return null;
    const slugs = [...pbStr(1, s.novel), ...pbStr(2, s.chapter)];
    const reply = await wwCall("Chapters/GetChapter", pbMsg(1, pbMsg(2, slugs)), url);
    let c = null;
    for (const [f, v] of pbFields(reply)) if (f === 1) c = wwChapter(v);
    if (!c) return null;
    if (!c.content.trim()) {
      // `hard`: the page's own HTML wouldn't do better, so fromAnyPage says
      // this instead of trying it.
      const locked = new SaveError(t("This chapter is locked on Wuxiaworld. Only the free chapters can be saved."));
      locked.hard = true;
      throw locked;
    }
    const novel = await wwGetNovel(s.novel, url).catch(() => null);
    const notes = c.thoughts.trim() ? "<blockquote><p><strong>" + "Translator's thoughts" + "</strong></p>" + c.thoughts + "</blockquote>" : "";
    const self = "https://www.wuxiaworld.com/novel/" + encodeURIComponent(s.novel) + "/" + encodeURIComponent(s.chapter);
    return {
      url: self, title: c.name, site: "Wuxiaworld", series: novel ? novel.name : "",
      byline: novel ? novel.author : "", body: discussion({ post: { html: c.content + notes }, comments: [] }),
      base: self, licence: null, lang: "en", dir: "", next: "", prev: "",
    };
  }

  const SITES = [
    {
      name: "Royal Road",
      host: /(^|\.)royalroadl?\.com$/i,
      contents(doc, url, html) {
        if (!/^\/fiction\/\d+(\/[^/]+)?\/?$/.test(new URL(url).pathname)) return null;
        const list = scriptJson(html, "window.chapters");
        const fiction = new URL(url).pathname.replace(/\/+$/, "");
        let links = Array.isArray(list)
          ? list.filter((c) => c && (c.url || c.id)).map((c) => absolute(c.url || fiction + "/chapter/" + c.id + "/" + (c.slug || ""), url))
          : [...doc.querySelectorAll("table#chapters a[href*='/chapter/']")].map((a) => absolute(a.getAttribute("href"), url));
        links = uniqueLinks(links);
        const og = doc.querySelector('meta[property="og:title"]');
        return links.length ? { title: text(doc.querySelector(".fic-header h1")) || (og && og.content.trim()) || "", links } : null;
      },
      tags: (doc) => [...doc.querySelectorAll(".tags a.fiction-tag, span.tags a[href*='tagsAdd=']")].map(text),
      // Labels beside the tags: ORIGINAL, then ONGOING, COMPLETED, HIATUS,
      // STUB, DROPPED or INACTIVE.
      status: (doc) => [...doc.querySelectorAll("span.label")].map((n) => statusWord(text(n))).find(Boolean) || "",
      chapter(doc) {
        removeHidden(doc);
        const inner = doc.querySelector(".chapter-inner.chapter-content, .chapter-inner");
        if (!inner) return null;
        const content = doc.createElement("div");
        for (const n of doc.querySelectorAll(".author-note-portlet, .author-note-card, .chapter-inner")) {
          if (n.classList.contains("chapter-inner")) { if (!n.parentElement.closest(".chapter-inner")) content.append(n.cloneNode(true)); continue; }
          if (n.parentElement && n.parentElement.closest(".author-note-portlet, .author-note-card")) continue;
          content.append(noteBlock(doc, "Author's note", n.querySelector(".author-note") || n));
        }
        const head = doc.querySelector(".fic-header");
        const author = doc.querySelector('.fic-header a[href^="/profile/"]') || doc.querySelector('meta[property="books:author"]');
        return {
          content,
          title: text(head && head.querySelector("h1")),
          series: text(head && head.querySelector("h2")) || text(head && head.querySelector('a[href^="/fiction/"]:not([href*="/chapter/"])')),
          byline: author ? (author.content || text(author)).trim() : "",
        };
      },
    },
    {
      name: "Archive of Our Own",
      host: /(^|\.)(archiveofourown\.org|ao3\.org)$/i,
      // A work marked for adults stops at a click-through without this.
      fetch(url) {
        const u = new URL(url);
        if (/^\/works\/\d+/.test(u.pathname) && !u.searchParams.has("view_adult")) u.searchParams.set("view_adult", "true");
        return u.href;
      },
      // ...and the page is kept under its plain address, which is how
      // next links and the chapter list name it.
      clean(url) {
        const u = new URL(url);
        u.searchParams.delete("view_adult");
        return u.href;
      },
      async contents(doc, url) {
        if (!/^\/works\/\d+\/navigate\/?$/.test(new URL(url).pathname)) return null;
        const links = uniqueLinks([...doc.querySelectorAll("ol.chapter a[href], ol.index a[href]")].map((a) => absolute(a.getAttribute("href"), url)));
        return links.length ? { title: text(doc.querySelector("h2.heading a, h2.heading")), links } : null;
      },
      async list(doc, url) {
        const m = new URL(url).pathname.match(/^\/works\/(\d+)/);
        if (!m) return [];
        const res = await get(new URL("/works/" + m[1] + "/navigate", url).href);
        const nav = parse(res.text, res.url || url);
        return uniqueLinks([...nav.querySelectorAll("ol.chapter a[href], ol.index a[href]")].map((a) => absolute(a.getAttribute("href"), url)));
      },
      // Its fandom first, then the freeform tags the author gave it.
      tags: (doc) => [...doc.querySelectorAll("dd.fandom.tags a.tag, dd.freeform.tags a.tag")].map(text),
      // The work page's stats: "Chapters: 12/12" is done, "12/?" or
      // "12/40" still going.
      status(doc) {
        const m = /^(\d+)\s*\/\s*(\d+|\?)$/.exec(text(doc.querySelector("dl.stats dd.chapters")));
        if (!m) return "";
        return m[2] !== "?" && +m[1] >= +m[2] ? "completed" : "ongoing";
      },
      chapter(doc) {
        const box = doc.querySelector("#chapters");
        const body = box && (box.querySelector(".userstuff.module, [role='article'].userstuff") || box.querySelector(".userstuff"));
        if (!body) return null;
        const content = doc.createElement("div");
        const notes = (sel, label) => doc.querySelectorAll(sel).forEach((n) => { const u = n.querySelector(".userstuff"); if (u && text(u)) content.append(noteBlock(doc, label, u)); });
        notes("#workskin > .preface .notes:not(.end), #chapters .chapter > .preface .notes:not(.end)", "Notes");
        const copy = body.cloneNode(true);
        copy.querySelectorAll("h3.landmark").forEach((n) => n.remove());
        content.append(copy);
        notes("#chapters .chapter > .preface .end.notes, #work_endnotes", "End notes");
        const work = text(doc.querySelector("h2.title.heading, h2.heading"));
        const chap = text(doc.querySelector("#chapters h3.title"));
        return {
          content,
          title: chap ? chap.replace(/^Chapter\s+(\d+)\s*:\s*(.+)$/i, "Chapter $1: $2") : work,
          series: chap ? work : "",
          byline: [...doc.querySelectorAll("h3.byline a[rel='author']")].map(text).join(", "),
        };
      },
    },
    {
      name: "Scribble Hub",
      host: /(^|\.)scribblehub\.com$/i,
      // The series page lists chapters newest first, fifteen or so to a
      // page (?toc=2 and on), with the total beside them.
      async contents(doc, url) {
        if (!/^\/series\/\d+/.test(new URL(url).pathname)) return null;
        const total = parseInt(text(doc.querySelector("span.cnt_toc")), 10) || 0;
        const read = (d) => [...d.querySelectorAll("a.toc_a[href]")].map((a) => absolute(a.getAttribute("href"), url));
        let links = read(doc);
        const base = url.split(/[?#]/)[0];
        for (let page = 2; links.length < total && page <= 200; page++) {
          const res = await get(base + "?toc=" + page);
          const more = read(parse(res.text, res.url || base));
          if (!more.length) break;
          links = links.concat(more);
        }
        links = uniqueLinks(links).reverse();
        return links.length ? { title: text(doc.querySelector("div.fic_title")), links } : null;
      },
      tags: (doc) => [...doc.querySelectorAll(".wi_fic_genre a.fic_genre, .wi_fic_showtags a.stag")].map(text),
      // "Ongoing - 2 chapters a week", "Completed", "Hiatus" in the
      // series page's side list.
      status(doc) {
        for (const n of doc.querySelectorAll(".widget_fic_similar li, .fic_stats li, .copyright li")) {
          const m = /^\s*(completed|ongoing|hiatus|dropped)\b/i.exec(n.textContent);
          if (m) return statusWord(m[1]);
        }
        return "";
      },
      chapter(doc) {
        const raw = doc.querySelector("#chp_raw");
        if (!raw) return null;
        const content = doc.createElement("div");
        const copy = raw.cloneNode(true);
        copy.querySelectorAll(".wi_authornotes, .wi_news").forEach((n) => {
          const body = n.querySelector(".wi_authornotes_body, .wi_news_body") || n;
          n.replaceWith(noteBlock(doc, n.classList.contains("wi_news") ? "News" : "Author's note", body));
        });
        copy.querySelectorAll(".sp-wrap").forEach((w) => {
          const d = doc.createElement("details"), sm = doc.createElement("summary");
          sm.textContent = text(w.querySelector(".sp-head")) || "Spoiler";
          d.append(sm, ...[...((w.querySelector(".sp-body") || w).childNodes)].map((n) => n.cloneNode(true)));
          w.replaceWith(d);
        });
        content.append(copy);
        return {
          content,
          title: text(doc.querySelector(".chapter-title")),
          series: text(doc.querySelector(".chp_byline a, .wi_fic_title, div.fic_title")),
          byline: text(doc.querySelector(".auth_name_fic")),
        };
      },
    },
    {
      name: "NovelCodex",
      host: /(^|\.)novelcodex\.org$/i,
      // A novel's page (/novel/<slug>) is drawn by its script and holds no
      // chapter links; the site's own list, /api/chapters/<slug>?v=2, is
      // { start, nums, titles }, chapter n read at /novel/<slug>/read/n.
      async contents(doc, url) {
        const m = new URL(url).pathname.match(/^\/novel\/([^/]+)\/?$/);
        if (!m) return null;
        let data = null;
        try { data = (await getJson(new URL("/api/chapters/" + m[1] + "?v=2", url).href)).data; } catch (e) { return null; }
        const titles = data && Array.isArray(data.titles) ? data.titles : [];
        const links = titles.map((_, i) => (Array.isArray(data.nums) ? data.nums[i] : (Number(data.start) || 1) + i))
          .filter((n) => Number.isFinite(Number(n)))
          .map((n) => new URL("/novel/" + m[1] + "/read/" + n, url).href);
        return links.length ? { title: readTitle(doc), links: uniqueLinks(links) } : null;
      },
    },
    {
      name: "Syosetu",
      host: /(^|\.)ncode\.syosetu\.com$/i,
      // A serial's page (/n1234ab/) lists its episodes 100 to a page, the
      // next page behind the pager's next link (?p=2); the layout before
      // 2023 listed them all as dd.subtitle. A one-shot story's page is
      // its text, so it has no list. Markup from Syosetu's 2023 layout as
      // known, not seen from here.
      async contents(doc, url) {
        if (!/^\/n\d+[a-z]+\/?$/i.test(new URL(url).pathname)) return null;
        const read = (d, at) => [...d.querySelectorAll("a.p-eplist__subtitle[href], dl.novel_sublist2 dd.subtitle a[href], .index_box dd.subtitle a[href]")]
          .map((a) => absolute(a.getAttribute("href"), at));
        let links = read(doc, url);
        let d = doc, at = url;
        for (let page = 2; page <= 100; page++) {
          const next = d.querySelector("a.c-pager__item--next[href]");
          if (!next) break;
          const res = await get(absolute(next.getAttribute("href"), at));
          at = res.url || absolute(next.getAttribute("href"), at);
          d = parse(res.text, at);
          const more = read(d, at);
          if (!more.length) break;
          links = links.concat(more);
        }
        links = uniqueLinks(links);
        return links.length ? { title: text(doc.querySelector("h1.p-novel__title, p.novel_title")), links } : null;
      },
      // 完結済 (finished) or 連載中 (still being written), where the page
      // says it.
      status(doc) {
        const said = text(doc.querySelector(".p-novel__info, .c-announce-box, .c-announce, #noveltype, #noveltype_notend"));
        return /完結/.test(said) ? "completed" : /連載中/.test(said) ? "ongoing" : "";
      },
      chapter(doc) {
        const main = doc.querySelector(".p-novel__body .p-novel__text:not(.p-novel__text--preface):not(.p-novel__text--afterword), #novel_honbun");
        if (!main) return null;
        const content = doc.createElement("div");
        const before = doc.querySelector(".p-novel__text--preface, #novel_p");
        const after = doc.querySelector(".p-novel__text--afterword, #novel_a");
        if (before && text(before)) content.append(noteBlock(doc, "Author's note", before));
        content.append(main.cloneNode(true));
        if (after && text(after)) content.append(noteBlock(doc, "Author's note", after));
        const og = doc.querySelector('meta[property="og:title"]');
        return {
          content,
          title: text(doc.querySelector("h1.p-novel__title, p.novel_subtitle")),
          series: text(doc.querySelector(".c-announce a[href], .contents1 a[href]")) || (og && og.content.trim()) || "",
          byline: text(doc.querySelector(".p-novel__author a, .contents1 a[href*='mypage']")),
        };
      },
    },
    {
      name: "FanFiction.net",
      host: /(^|\.)(fanfiction\.net|fictionpress\.com)$/i,
      // "Status: Complete" in the story's grey line; no word there means
      // it is still going.
      status(doc) {
        const line = doc.querySelector("#profile_top span.xgray, #profile_top .xgray");
        return line ? (/\bStatus:\s*Complete\b/i.test(text(line)) ? "completed" : "ongoing") : "";
      },
      // Chapters are a <select>; its onchange builds each one's address.
      list(doc, url) {
        const sel = doc.querySelector("select#chap_select");
        if (!sel) return [];
        const parts = (sel.getAttribute("onchange") || "").split("'");
        const story = new URL(url).pathname.match(/^\/s\/(\d+)\/\d+\/?(.*)$/);
        return uniqueLinks([...sel.querySelectorAll("option")].map((o) => {
          const v = o.getAttribute("value");
          if (parts.length >= 4) return absolute(parts[1] + v + parts[3], url);
          return story ? absolute("/s/" + story[1] + "/" + v + "/" + story[2], url) : "";
        }));
      },
      chapter(doc, url) {
        const story = doc.querySelector("#storytext, .storytext");
        if (!story) return null;
        const content = doc.createElement("div");
        content.append(story.cloneNode(true));
        const top = doc.querySelector("#profile_top");
        const sel = doc.querySelector("select#chap_select");
        const picked = sel && (sel.querySelector("option[selected]") || sel.options[sel.selectedIndex]);
        const links = this.list(doc, url);
        const at = picked ? [...sel.querySelectorAll("option")].indexOf(picked) : -1;
        const series = text(top && top.querySelector("b"));
        return {
          content,
          title: picked ? text(picked).replace(/^(\d+)\.\s*/, "Chapter $1: ") : series,
          series: picked ? series : "",
          byline: text(top && top.querySelector("a[href^='/u/']")),
          next: at >= 0 ? links[at + 1] || "" : undefined,
          prev: at > 0 ? links[at - 1] : at === 0 ? "" : undefined,
        };
      },
    },
    {
      // WEBTOON (0.29.1): an episode is a column of panels (img._images,
      // their address in data-url); the series' list page shows ten
      // episodes a page, newest first.
      name: "WEBTOON",
      host: /(^|\.)webtoons\.com$/i,
      // The phone's own address and a phone's browser get the mobile
      // viewer (1.16.1), which names only its first few panels; the
      // desktop one, asked for as a desktop browser, names them all.
      fetch: (url) => url.replace(/^(https?:\/\/)m\.webtoons\.com\//i, "$1www.webtoons.com/"),
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36" },
      comic: (url) => /\/viewer\/?$/.test(new URL(url).pathname),
      async contents(doc, url) {
        const u = new URL(url);
        if (!/\/list\/?$/.test(u.pathname) || !u.searchParams.get("title_no")) return null;
        const links = await webtoonEpisodes(doc, u);
        // The series' name breaks over lines (<br>) in its heading.
        const h = doc.querySelector("h1.subj");
        if (h) h.querySelectorAll("br").forEach((b) => b.replaceWith(" "));
        return links.length ? { title: text(h) || text(doc.querySelector("title")), links } : null;
      },
      async list(doc, url) {
        const u = new URL(url);
        if (/\/list\/?$/.test(u.pathname)) return webtoonEpisodes(doc, u);
        const a = doc.querySelector("a.subj[href*='/list'], a[href*='/list?title_no=']");
        if (!a) return [];
        const at = new URL(absolute(a.getAttribute("href"), url));
        return webtoonEpisodes(parse((await get(at.href, this.headers)).text, at.href), at);
      },
      // Every panel (1.16.0): the phone's page (m.webtoons.com) gave only
      // the first few with their picture in src, the rest a stand-in. Each
      // picture in the viewer's list by whichever attribute carries its
      // address, or, when that finds fewer, every panel address in the
      // page's HTML (they end ?type=q70 or q90; covers and thumbnails
      // don't), in order.
      panels(doc, url, html) {
        const PANEL = /webtoon-phinf\.pstatic\.net\//;
        const imgs = [...doc.querySelectorAll("#_imageList img, .viewer_img img, img._images")];
        const fromDom = imgs.map((img) => [...img.attributes].map((a) => a.value.trim()).find((v) => PANEL.test(v) && LAZY_URL.test(v)))
          .filter(Boolean).map((v) => absolute(v, url));
        const fromHtml = (String(html || "").match(/https?:\/\/webtoon-phinf\.pstatic\.net\/[^\s"'<>\\]+?\?type=q\d+/g) || [])
          .map((v) => v.replace(/&amp;/g, "&"));
        const list = fromHtml.length > fromDom.length ? fromHtml : fromDom;
        return [...new Set(list)];
      },
      chapter(doc, url) {
        if (!this.comic(url)) return null;
        const series = doc.querySelector("a.subj[href*='/list']");
        const link = (sel) => { const a = doc.querySelector(sel); return a ? absolute(a.getAttribute("href"), url) : ""; };
        return {
          content: null,
          title: text(doc.querySelector("h1.subj_episode")) || (doc.querySelector("h1.subj_episode") || { title: "" }).title,
          series: series ? (series.getAttribute("title") || text(series)).trim() : "",
          byline: [...doc.querySelectorAll(".author_area .author_name")].map(text).filter(Boolean).join(", "),
          next: link("a._nextEpisode"),
          prev: link("a._prevEpisode"),
        };
      },
    },
    {
      // Tapas (0.29.1): a comic episode is a column of panels
      // (img.content__img, address in data-src); its page names the next
      // and previous episodes by id. Novels live at the same addresses,
      // so a page is a comic by what it says it is, not by its address.
      name: "Tapas",
      host: /(^|\.)tapas\.io$/i,
      comic: (url, html) => /^\/episode\/\d+/.test(new URL(url).pathname) && !!html
        && (/property="og:type" content="comicpanda:webcomic_episode"/.test(html) || (html.match(/class="content__img/g) || []).length >= 4),
      async contents(doc, url) {
        if (!/^\/series\/[^/]+(\/(info|episodes))?\/?$/.test(new URL(url).pathname)) return null;
        const links = await tapasEpisodes(doc, url);
        return links.length ? { title: tapasSeries(doc) || text(doc.querySelector("title")), links } : null;
      },
      async list(doc, url) {
        if (/^\/series\//.test(new URL(url).pathname)) return tapasEpisodes(doc, url);
        const a = doc.querySelector("a[href*='/series/'][href$='/info'], a[href*='/series/'][href$='/episodes']");
        if (!a) return [];
        const at = absolute(a.getAttribute("href"), url);
        return tapasEpisodes(parse((await get(at)).text, at), at);
      },
      chapter(doc, url) {
        const wrap = doc.querySelector(".js-episode-wrap[data-ep-id]");
        if (!wrap) return null;
        return {
          content: null,
          title: (wrap.getAttribute("data-ep-title") || text(doc.querySelector(".viewer__header .title"))).trim(),
          series: tapasSeries(doc),
          byline: [...new Set([...doc.querySelectorAll(".viewer-section--episode a.name")].map(text).filter(Boolean))].join(", "),
          next: tapasEpisode(wrap.getAttribute("data-next-id")),
          prev: tapasEpisode(wrap.getAttribute("data-prev-id")),
        };
      },
    },
    {
      name: "Wattpad",
      host: /(^|\.)wattpad\.com$/i,
      // A part's later pages (/page/2) are the same part.
      clean(url) {
        const u = new URL(url);
        u.pathname = u.pathname.replace(/\/page\/\d+\/?$/, "");
        return u.href;
      },
      // The whole part's text, every page of it, added to its page.
      async prepare(html) {
        const part = wattpadPart(html);
        const from = part && part.text_url && httpUrl(part.text_url.text);
        if (!from) return html;
        const pages = [];
        try {
          for (let n = 1; n <= Math.min(part.pages || 1, 60); n++) pages.push((await get(from + n)).text);
        } catch (e) {
          throw new SaveError(t("Wattpad didn't send the whole chapter. Try again in a minute."));
        }
        const box = '<div id="co-wattpad-text">' + pages.join("\n") + "</div>";
        return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, box + "</body>") : html + box;
      },
      // A story's page lists its parts only once drawn, so they're read
      // from its first part's page, which has them all.
      async contents(doc, url) {
        if (!/^\/story\/\d+/.test(new URL(url).pathname)) return null;
        const start = [...doc.querySelectorAll("a[href]")].map((a) => absolute(a.getAttribute("href"), url)).find((h) => /^https:\/\/(www\.)?wattpad\.com\/\d+(-[^/]*)?$/.test(h || ""));
        if (!start) return null;
        const part = wattpadPart((await get(start)).text);
        const links = wattpadLinks(part);
        return links.length ? { title: (part.group && part.group.title) || text(doc.querySelector("h1")), links } : null;
      },
      list(doc, url, html) {
        return wattpadLinks(wattpadPart(html || ""));
      },
      chapter(doc, url, html) {
        const part = wattpadPart(html || "");
        if (!part) return null;
        const content = doc.createElement("div");
        const box = doc.getElementById("co-wattpad-text");
        if (box) content.append(...[...box.childNodes].map((n) => n.cloneNode(true)));
        else if (part.storyText) content.innerHTML = parse("<body>" + part.storyText, url).body.textContent;
        const links = wattpadLinks(part);
        const at = links.indexOf(httpUrl(part.url));
        const group = part.group || {};
        return {
          content,
          title: String(part.title || "").trim(),
          series: String(group.title || "").trim(),
          byline: String((group.user && group.user.name) || "").trim(),
          next: httpUrl(part.nextPart && part.nextPart.url) || (at >= 0 ? links[at + 1] || "" : undefined),
          prev: at > 0 ? links[at - 1] : at === 0 ? "" : undefined,
        };
      },
    },
    {
      // A serial on Blogger posts each chapter in parts and tags the parts
      // with the chapter's label ("ch1", "ch2"). A label's page is saved
      // as one chapter, its posts in order, read from the blog's feed; the
      // labels in order are the contents. A single post saves on its own,
      // with Newer and Older Post as next and previous.
      name: "Blogger",
      host: /\.blogspot\.com$/i,
      fetch(url) {
        const u = new URL(url);
        const label = bloggerLabel(u);
        if (label != null) return u.origin + "/feeds/posts/default/-/" + encodeURIComponent(label) + "?alt=json&max-results=150";
        u.searchParams.delete("m");
        return u.href;
      },
      clean(url) {
        const u = new URL(url);
        const m = u.pathname.match(/^\/feeds\/posts\/default\/-\/([^/]+)/);
        if (m) return u.origin + "/search/label/" + m[1];
        u.searchParams.delete("m");
        u.searchParams.delete("max-results");
        return u.href;
      },
      // The blog's home page, or a page of its own titled as contents.
      async contents(doc, url) {
        const u = new URL(url);
        const home = u.pathname === "/" || u.pathname === "";
        if (!home && !(/^\/p\//.test(u.pathname) && /contents|chapters/i.test(text(doc.querySelector("title")) + " " + text(doc.querySelector(".post-title, h1, h3")))) ) return null;
        const got = await bloggerChapters(u.origin);
        return got.links.length >= 3 ? got : null;
      },
      async list(doc, url) {
        return (await bloggerChapters(new URL(url).origin)).links;
      },
      chapter(doc, url, raw) {
        const u = new URL(url);
        const label = bloggerLabel(u);
        if (label != null) return bloggerLabelChapter(doc, u, label, raw);
        const body = doc.querySelector(".post-body");
        if (!body) return null;
        const content = doc.createElement("div");
        content.append(body.cloneNode(true));
        const link = (sel) => { const a = doc.querySelector(sel); return a ? absolute(a.getAttribute("href"), url).replace(/[?&]m=1\b/, "") : ""; };
        const og = doc.querySelector('meta[property="og:site_name"]');
        return {
          content,
          siteName: u.hostname,
          title: text(doc.querySelector(".post-title")),
          series: (og && og.content.trim()) || text(doc.querySelector(".header h1, #header h1")),
          next: link("a.blog-pager-newer-link, #blog-pager-newer-link a"),
          prev: link("a.blog-pager-older-link, #blog-pager-older-link a"),
        };
      },
    },
    // Discussions and code: a post with its comments, a question with its
    // answers, a code file as code. `build` reads the site's own data
    // (JSON or the raw file) before any page is fetched; null, or any
    // failure, falls back to reading the page.
    {
      name: "GitHub",
      host: /^(www\.)?github\.com$/i,
      build(url) {
        const m = new URL(url).pathname.match(/^\/([^/]+)\/([^/]+)\/(issues|pull|blob)\/(.+)$/);
        if (!m) return null;
        if (m[3] === "blob") return githubFile(m[1], m[2], m[4], url);
        const n = m[4].match(/^(\d+)(\/|$)/);
        return n ? githubIssue(m[1], m[2], n[1], url) : null;
      },
      // A repo's README (or a Markdown file) as GitHub draws it, without the
      // file list around it.
      chapter(doc, url) {
        const parts = new URL(url).pathname.split("/").filter(Boolean);
        if (parts[2] === "releases" && parts[3] === "tag") return githubRelease(doc, parts);
        if (parts.length < 2 || (parts.length > 2 && !/^(tree|blob)$/.test(parts[2]))) return null;
        const body = doc.querySelector("article.markdown-body");
        if (!body) return null;
        const content = doc.createElement("div");
        content.append(body.cloneNode(true));
        const repo = parts[0] + "/" + parts[1];
        const desc = ((doc.querySelector('meta[name="description"]') || {}).content || "").replace(/\s*Contribute to \S+ development by creating an account on GitHub\.\s*$/, "").trim();
        const file = parts[2] === "blob" ? parts[parts.length - 1] : "";
        return { content, siteName: "GitHub", title: file || repo, byline: file ? repo : desc.replace(/^[^:]*:\s*/, ""), next: "", prev: "" };
      },
    },
    {
      name: "Reddit",
      host: /(^|\.)(reddit\.com|redd\.it)$/i,
      build: redditThread,
    },
    {
      name: "Hacker News",
      host: /^news\.ycombinator\.com$/i,
      chapter: (doc, url) => (/^\/item$/.test(new URL(url).pathname) ? hnThread(doc, url) : null),
    },
    {
      name: "Lobsters",
      host: /^lobste\.rs$/i,
      build: lobstersThread,
    },
    {
      name: "LessWrong",
      host: /^(www\.)?(lesswrong\.com|alignmentforum\.org)$|^forum\.effectivealtruism\.org$/i,
      build: forumMagnumPost,
    },
    {
      // SpaceBattles, Sufficient Velocity and Questionable Questing run
      // XenForo with threadmarks: a story is a thread whose chapters are
      // marked posts. A chapter is saved by its post (/posts/123/), the
      // contents are the thread's threadmarks page.
      name: "XenForo",
      host: /^forums?\.(spacebattles\.com|sufficientvelocity\.com|questionablequesting\.com)$/i,
      build: xfPost,
      contents(doc, url) {
        if (!/^\/threads\/[^/]+\/threadmarks\/?$/.test(new URL(url).pathname)) return null;
        return xfThreadmarks(doc, url);
      },
      async list(doc, url) {
        const id = xfThread(url);
        if (!id) return [];
        return (await xfAllThreadmarks(new URL(url).origin + "/threads/" + id + "/threadmarks")).links;
      },
    },
    {
      // Wikisource: a work's page lists its chapters as subpages
      // (Title/Chapter 1); a chapter's header names the work, its author
      // and the next and previous parts.
      name: "Wikisource",
      host: /^[a-z-]+\.(m\.)?wikisource\.org$/i,
      ownChapters: true,
      contents(doc, url) {
        const own = decodeURIComponent(new URL(url).pathname);
        if (!/^\/wiki\/[^:]+$/.test(own)) return null;
        const box = doc.querySelector(".mw-parser-output") || doc.body;
        const links = uniqueLinks([...box.querySelectorAll("a[href^='/wiki/']")]
          .filter((a) => !a.closest(".ws-header, .wst-header, #headertemplate, .ws-noexport"))
          .map((a) => absolute(a.getAttribute("href"), url))
          .filter((u) => u && decodeURIComponent(new URL(u).pathname).startsWith(own + "/") && !/[#?]/.test(u)));
        return links.length >= 2 ? { title: wsTitle(doc), links } : null;
      },
      chapter(doc, url) {
        const box = doc.querySelector(".mw-parser-output");
        if (!box) return null;
        const content = box.cloneNode(true);
        content.querySelectorAll(".ws-header, .wst-header, #headertemplate, .ws-noexport, .noprint, .mw-editsection, .navbox, #navigation, .licenseContainer, .licenseBanner").forEach((n) => n.remove());
        const link = (sel) => { const a = doc.querySelector(sel); return a ? absolute(a.getAttribute("href"), url) || "" : ""; };
        return {
          content, licence: null,
          title: text(doc.querySelector("#header_section_text, .wst-header-section")) || wsTitle(doc),
          series: text(doc.querySelector("#header_title_text, .wst-header-title")),
          byline: text(doc.querySelector("#header_author_text a, .wst-header-author a")),
          next: link("#header_forward_text a, .wst-header-forward a"),
          prev: link("#header_backward_text a, .wst-header-back a, .wst-header-backward a"),
        };
      },
    },
    {
      name: "comix",
      host: /(^|\.)comix\.to$/i,
      ownChapters: true,
      status: comixStatus,
      list: comixList,
      slowList: true,
      moved: comixMoved,
      // A chapter (1.69.0) is a column of panels the site's reader puts in
      // as it scrolls (`.rpage-page__img`, five at first, the rest as they
      // near the screen, and kept), so it is drawn and scrolled like any
      // comic. Its picture hosts turn away any Referer (the reader sends
      // none), so downloads send none either (`keep`).
      noReferer: true,
      comic: (url) => /^\/title\/[^/]+\/\d+-chapter-[^/]+\/?$/.test(new URL(url).pathname),
      // The reader makes a slot (`.rpage-page`) for every panel at once but
      // puts a picture in only the ones the scroll has reached, so it is
      // scrolled until each slot has its picture (PageRender `expect`/`ready`).
      // A chapter the firewall turned away shows no slots: loaded again
      // after 7 s (retryMs). The time runs from the last slot filled, up
      // to 150 s, so a chapter of 180 pictures on a slow phone finishes.
      // `mark` (COMIX_MARK) writes each slot's address on it from the
      // reader's own data, so a slot counts as ready with or without its
      // picture, and the screen being off no longer leaves a chapter short.
      slots: { expect: ".rpage-page", ready: ".rpage-page__img[src^=http], [data-wp-src]", mark: "(" + COMIX_MARK.toString() + ")()", retryMs: 5000, maxMs: 150000 },
      panels(doc, url) {
        const slots = [...doc.querySelectorAll(".rpage-page")];
        const srcs = slots.length
          ? slots.map((slot) => { const img = slot.querySelector(".rpage-page__img[src^=http]"); return (img && img.getAttribute("src")) || slot.getAttribute("data-wp-src") || ""; })
          : [...doc.querySelectorAll(".rpage-page__img[src]")].map((img) => img.getAttribute("src"));
        return uniqueLinks(srcs.map((s) => absolute(s, url)).filter((u) => /^https?:/.test(u)));
      },
      chapter(doc, url) {
        if (!this.comic(url)) return null;
        // "The Perks of Being an S-Class Heroine · Ch.147"
        const og = doc.querySelector('meta[property="og:title"]');
        const [series, chapter] = ((og && og.content) || text(doc.querySelector("title"))).split(/\s+·\s+/);
        const n = new URL(url).pathname.match(/-chapter-(.+?)\/?$/);
        return {
          content: null,
          title: (chapter || (n ? "Ch." + n[1] : "")).trim(),
          series: (series || "").trim(),
          byline: "",
        };
      },
    },
    {
      name: "Wuxiaworld",
      host: /(^|\.)wuxiaworld\.com$/i,
      ownChapters: true,
      apiOnly: true,
      list: wwList,
      build: wwBuild,
    },
    {
      name: "Bluesky",
      host: /^(www\.)?bsky\.app$/i,
      build: blueskyThread,
    },
    {
      name: "arXiv",
      host: /^(www\.)?arxiv\.org$/i,
      build: arxivPaper,
      chapter: (doc, url) => (/^\/html\//.test(new URL(url).pathname) ? arxivHtml(doc, url) : null),
    },
    {
      name: "Mastodon",
      path: /^\/(@[^/]+|users\/[^/]+\/statuses)\/\d+\/?$/,
      build: mastodonThread,
    },
    {
      name: "Lemmy",
      path: /^\/post\/\d+\/?$/,
      build: lemmyThread,
    },
    {
      name: "Substack",
      path: /^\/p\/[a-z0-9-]+\/?$/i,
      build: substackPost,
    },
    {
      name: "Stack Exchange",
      host: /(^|\.)(stackoverflow\.com|stackexchange\.com|superuser\.com|serverfault\.com|askubuntu\.com|mathoverflow\.net|stackapps\.com)$/i,
      build: stackThread,
      chapter: (doc, url) => (/^\/questions\/\d+/.test(new URL(url).pathname) ? stackQuestion(doc, url) : null),
    },
  ];

  // ---- Discussions ----

  // A post and its comments as plain markup the reader styles by its co-
  // classes (reader.css): who said it, what they said, replies inside.
  // Bodies are the sites' HTML, cleaned by rebuild() like any page.
  // A comment is { who, label, points, at (ms), html, replies }.
  function htmlBits(doc, html) {
    const frag = doc.createDocumentFragment();
    const from = new DOMParser().parseFromString(String(html || ""), "text/html").body;
    for (const n of [...from.childNodes]) frag.append(doc.importNode(n, true));
    return frag;
  }
  function whoLine(doc, c) {
    const p = doc.createElement("p");
    p.className = "co-who";
    const name = doc.createElement("strong");
    name.textContent = c.who || "[deleted]";
    p.append(name);
    for (const bit of [c.label, c.points, c.at ? formatDate(c.at) : ""]) if (bit) p.append(" · " + bit);
    return p;
  }
  function commentEl(doc, c) {
    const box = doc.createElement("article");
    box.className = c.accepted ? "co-comment co-accepted" : "co-comment";
    box.append(whoLine(doc, c), htmlBits(doc, c.html));
    if (c.replies && c.replies.length) {
      const more = doc.createElement("div");
      more.className = "co-replies";
      for (const r of c.replies) more.append(commentEl(doc, r));
      box.append(more);
    }
    return box;
  }
  const countAll = (list) => list.reduce((n, c) => n + 1 + countAll(c.replies || []), 0);
  const points = (n, word) => (typeof n === "number" ? n.toLocaleString("en") + " " + word + (n === 1 ? "" : "s") : "");
  // `post` is { who, label, points, at, html } or null, `lead` extra
  // markup above it (a link, a picture); `heading` names the replies.
  function discussion({ lead, post, comments, heading, more }) {
    const doc = document.implementation.createHTMLDocument("");
    const body = doc.body;
    if (lead) body.append(htmlBits(doc, lead));
    if (post) {
      if (post.who) body.append(whoLine(doc, post));
      body.append(htmlBits(doc, post.html));
    }
    if (comments.length) {
      const h = doc.createElement("h2");
      h.textContent = heading + " (" + countAll(comments).toLocaleString("en") + ")";
      const thread = doc.createElement("section");
      thread.className = "co-thread";
      for (const c of comments) thread.append(commentEl(doc, c));
      body.append(h, thread);
    }
    if (more) body.append(htmlBits(doc, more));
    return body;
  }
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const linkLine = (href, label) => '<p><a href="' + esc(href) + '">' + esc(label || siteName(href) || href) + "</a></p>";

  async function getJson(url, headers) {
    const res = await get(url, { Accept: "application/json", ...headers });
    try { return { url: res.url || url, data: JSON.parse(res.text) }; }
    catch (e) { throw new SaveError(t("The site's answer couldn't be read. Try again later."), true); }
  }

  // ---- GitHub ----

  const GITHUB_API = "https://api.github.com/repos/";
  const GITHUB_HTML = { Accept: "application/vnd.github.html+json" };
  // An issue or pull request with its comments, oldest first, from the
  // API (60 requests an hour without signing in, so a thread of up to
  // 300 comments takes at most four). Review comments on a pull
  // request's code aren't included.
  async function githubIssue(owner, repo, n, url) {
    const base = GITHUB_API + encodeURIComponent(owner) + "/" + encodeURIComponent(repo) + "/issues/" + n;
    const issue = (await getJson(base, GITHUB_HTML)).data;
    const list = [];
    for (let page = 1; page <= 3 && list.length < issue.comments; page++) {
      const got = (await getJson(base + "/comments?per_page=100&page=" + page, GITHUB_HTML)).data;
      if (!Array.isArray(got) || !got.length) break;
      list.push(...got);
    }
    return githubPage(owner, repo, issue, list, url);
  }
  function githubPage(owner, repo, issue, list, url) {
    const as = (c) => ({ who: c.user && c.user.login, at: Date.parse(c.created_at) || 0, html: c.body_html || "" });
    const comments = list.map(as);
    const kind = issue.pull_request ? (issue.pull_request.merged_at ? "merged" : issue.state === "open" ? "open" : "closed") : issue.state;
    const more = issue.comments > list.length
      ? linkLine(issue.html_url || url, (issue.comments - list.length) + " more comments on GitHub") : "";
    return {
      url: issue.html_url || url, title: (issue.title || "").trim() + " #" + issue.number, site: "GitHub",
      byline: owner + "/" + repo + " · " + (issue.pull_request ? "Pull request" : "Issue") + ", " + kind,
      body: discussion({ post: as(issue), comments, heading: "Comments", more }), base: url,
      licence: null, lang: "", dir: "", next: "", prev: "",
    };
  }

  // A code file as one block of code, from its raw copy. Markdown and the
  // like stay with the page (GitHub draws them; chapter() above), and so
  // do pictures and anything that isn't text.
  const CODE_MAX = 400000;
  async function githubFile(owner, repo, rest, url) {
    const path = rest.split(/[?#]/)[0];
    if (/\.(md|markdown|mdx|rst|adoc|org|textile|ipynb|png|jpe?g|gif|webp|svg|pdf|zip|ico)$/i.test(path)) return null;
    const res = await get("https://raw.githubusercontent.com/" + owner + "/" + repo + "/" + path, { Accept: "text/plain" });
    return githubCode(owner, repo, path, res.text, url);
  }
  function githubCode(owner, repo, path, code, url) {
    if (/\u0000/.test(code.slice(0, 8000))) return null;
    const doc = document.implementation.createHTMLDocument("");
    const pre = doc.createElement("pre");
    const el = doc.createElement("code");
    el.textContent = code.length > CODE_MAX ? code.slice(0, CODE_MAX) : code;
    pre.append(el);
    doc.body.append(pre);
    if (code.length > CODE_MAX) doc.body.append(htmlBits(doc, linkLine(url, "The rest of the file is on GitHub")));
    const segs = path.split("/");
    return {
      url, title: decodeURIComponent(segs[segs.length - 1]), site: "GitHub",
      byline: [owner + "/" + repo].concat(segs.length > 2 ? [segs.slice(1, -1).map(decodeURIComponent).join("/")] : []).join(" · "),
      body: doc.body, base: url, licence: null, lang: "", dir: "", next: "", prev: "",
    };
  }

  // A release's notes (2026-11), titled by the release's name, without
  // GitHub's header, assets list and reactions around them.
  function githubRelease(doc, parts) {
    const body = doc.querySelector('[data-test-selector="body-content"]');
    if (!body) return null;
    const content = doc.createElement("div");
    content.append(body.cloneNode(true));
    const h1 = [...doc.querySelectorAll("h1")].find((h) => !h.closest("dialog, [role=dialog], .Overlay") && text(h));
    const title = (h1 && text(h1)) || decodeURIComponent(parts[4] || "");
    return { content, siteName: "GitHub", title, byline: parts[0] + "/" + parts[1], next: "", prev: "" };
  }

  // ---- Reddit ----

  // A post and its comment tree from the post's .json (Reddit's own
  // answer for the page, best comments first). Replies Reddit holds back
  // ("12 more replies") stay on Reddit. A share link (/s/…) is followed
  // to the post first.
  async function redditThread(url) {
    let u = new URL(url);
    if (/^\/r\/[^/]+\/s\//.test(u.pathname)) u = new URL((await get(url)).url || url);
    let id = (u.pathname.match(/\/comments\/([a-z0-9]+)/i) || [])[1];
    if (!id && /(^|\.)redd\.it$/i.test(u.hostname)) id = (u.pathname.match(/^\/([a-z0-9]+)\/?$/i) || [])[1];
    if (!id) return null;
    const api = "https://www.reddit.com/comments/" + id + "/.json?raw_json=1&limit=500";
    let data;
    try { data = (await getJson(api)).data; } catch (e) {
      // Reddit turns away much that isn't a browser; the hidden browser
      // (Android) asks again as one, and the answer is the JSON as text.
      const drawn = C.platform.canRender ? await C.platform.render(api, {}) : null;
      if (!drawn) throw e;
      try { data = JSON.parse(parse(drawn.text, api).body.textContent); } catch (x) { throw e; }
    }
    return redditPage(data, url);
  }
  // Without raw_json=1 (a page saved by hand) Reddit escapes its HTML once more.
  const redditHtml = (h) => (h && /^&lt;/.test(h) ? unescape(h) : h || "");
  const amp = (u) => String(u || "").replace(/&amp;/g, "&");
  function redditPage(data, url) {
    const post = data && data[0] && data[0].data && data[0].data.children[0] && data[0].data.children[0].data;
    if (!post) return null;
    const self = "https://www.reddit.com" + post.permalink;
    const one = (c) => {
      const d = c.data;
      const replies = d.replies && d.replies.data ? d.replies.data.children.filter((r) => r.kind === "t1").map(one).filter(Boolean) : [];
      if ((d.author === "[deleted]" || !d.body_html) && !replies.length) return null;
      return {
        who: d.author === "[deleted]" ? "" : "u/" + d.author, label: d.is_submitter ? "OP" : "",
        points: d.score_hidden ? "" : points(d.score, "point"), at: (d.created_utc || 0) * 1000,
        html: redditHtml(d.body_html) || "<p>[deleted]</p>", replies,
      };
    };
    const comments = ((data[1] && data[1].data && data[1].data.children) || []).filter((c) => c.kind === "t1" && !c.data.stickied).map(one).filter(Boolean);
    return {
      url: self, title: (post.title || "").trim(), site: "Reddit",
      byline: [post.subreddit_name_prefixed, post.author && post.author !== "[deleted]" ? "u/" + post.author : "", points(post.score, "point")].filter(Boolean).join(" · "),
      body: discussion({
        lead: redditMedia(post, self),
        post: { html: redditHtml(post.selftext_html) },
        comments, heading: "Comments",
      }),
      base: self, licence: null, lang: "", dir: "", next: "", prev: "",
    };
  }
  // What a post that isn't only text carries: its pictures, a video card,
  // or the page it links to.
  function redditMedia(post, self) {
    const p = post.crosspost_parent_list && post.crosspost_parent_list[0] ? post.crosspost_parent_list[0] : post;
    if (p.is_gallery && p.media_metadata && p.gallery_data) {
      return p.gallery_data.items.map((it) => {
        const m = p.media_metadata[it.media_id];
        const src = m && m.s && amp(m.s.u || m.s.gif);
        return src ? '<figure><img src="' + esc(src) + '" alt="">' + (it.caption ? "<figcaption>" + esc(it.caption) + "</figcaption>" : "") + "</figure>" : "";
      }).join("");
    }
    const shot = p.preview && p.preview.images && p.preview.images[0] && p.preview.images[0].source && amp(p.preview.images[0].source.url);
    if (p.is_video || (p.domain || "").startsWith("v.redd.it")) return '<video data-co-link="' + esc(self) + '" data-co-site="Reddit"' + (shot ? ' poster="' + esc(shot) + '"' : "") + ' title="' + esc(p.title) + '"></video>';
    if (youtubeId(p.url || "")) return '<iframe src="' + esc(p.url) + '" title="' + esc(p.title) + '"></iframe>';
    if (p.post_hint === "image" || /^https:\/\/i\.redd\.it\//.test(p.url || "")) return '<img src="' + esc(p.url) + '" alt="">';
    if (!p.is_self && p.url && !/^https?:\/\/(www\.)?reddit\.com\//.test(p.url)) return linkLine(p.url);
    return "";
  }

  // ---- Hacker News ----

  // The story (its link, or an Ask HN's text) and the comments in HN's
  // own order, from the item page: each comment row says how deep it
  // sits, which turns the flat list back into a tree.
  const hnTime = (node) => {
    const t = node && node.getAttribute("title");
    const unix = t && t.match(/\s(\d{9,})$/);
    return unix ? unix[1] * 1000 : (t && Date.parse(t.split(" ")[0] + "Z")) || 0;
  };
  function hnThread(doc, url) {
    const story = doc.querySelector(".fatitem");
    if (!story) return null;
    const titleA = story.querySelector(".titleline > a");
    const sub = story.querySelector(".subline, .subtext");
    const score = sub && sub.querySelector(".score");
    const user = sub && sub.querySelector(".hnuser");
    const roots = [];
    const stack = [];
    for (const row of doc.querySelectorAll("tr.athing.comtr")) {
      const depth = parseInt((row.querySelector("td.ind") || { getAttribute: () => "0" }).getAttribute("indent"), 10) || 0;
      const body = row.querySelector(".commtext");
      const who = row.querySelector(".hnuser");
      const c = { who: who ? text(who) : "", at: hnTime(row.querySelector(".age")), html: body ? hnBody(body) : "<p>[deleted]</p>", replies: [] };
      stack.length = Math.min(stack.length, depth);
      (stack.length ? stack[stack.length - 1].replies : roots).push(c);
      stack.push(c);
    }
    const prune = (list) => list.filter((c) => { c.replies = prune(c.replies); return c.who || c.replies.length; });
    const top = story.querySelector(".toptext");
    const link = titleA && absolute(titleA.getAttribute("href"), url);
    const content = discussion({
      lead: link && !/^https:\/\/news\.ycombinator\.com\/item/.test(link) ? linkLine(link, "The article, on " + siteName(link)) : "",
      post: { html: top ? hnBody(top) : "" },
      comments: prune(roots), heading: "Comments",
      more: doc.querySelector("a.morelink") ? linkLine(url, "More comments on Hacker News") : "",
    });
    return { content, siteName: "Hacker News", title: titleA ? text(titleA) : "", byline: [user ? text(user) : "", score ? text(score) : ""].filter(Boolean).join(" · "), next: "", prev: "" };
  }
  // A comment's text without the reply link HN puts inside it. Its first
  // paragraph is bare text before the first <p>.
  function hnBody(node) {
    const copy = node.cloneNode(true);
    copy.querySelectorAll(".reply").forEach((n) => n.remove());
    const html = copy.innerHTML.trim();
    return /^<p>/i.test(html) ? html : "<p>" + html.replace(/<p>/i, "</p><p>");
  }

  // ---- Lobsters ----

  // The story (its link, or its text) and the comments from the story's
  // .json, in the site's order; each comment says how deep it sits.
  async function lobstersThread(url) {
    const id = (new URL(url).pathname.match(/^\/s\/([a-z0-9]+)/i) || [])[1];
    if (!id) return null;
    return lobstersPage((await getJson("https://lobste.rs/s/" + id + ".json")).data, url);
  }
  const userName = (u) => (u && typeof u === "object" ? u.username : u) || "";
  function lobstersPage(story, url) {
    if (!story || !story.title) return null;
    const roots = [], stack = [];
    for (const c of story.comments || []) {
      const depth = Math.max(0, (c.depth != null ? c.depth : (c.indent_level || 1) - 1) | 0);
      const node = {
        who: c.is_deleted || c.is_moderated ? "" : userName(c.commenting_user), points: points(c.score, "point"),
        at: Date.parse(c.created_at) || 0, html: c.is_deleted ? "<p>[deleted]</p>" : c.comment || "", replies: [],
      };
      stack.length = Math.min(stack.length, depth);
      (stack.length ? stack[stack.length - 1].replies : roots).push(node);
      stack.push(node);
    }
    const link = story.url && !/^https:\/\/lobste\.rs\//.test(story.url) ? story.url : "";
    const self = story.short_id_url || url;
    return {
      url: self, title: story.title.trim(), site: "Lobsters",
      byline: [userName(story.submitter_user), points(story.score, "point"), (story.tags || []).join(", ")].filter(Boolean).join(" · "),
      body: discussion({ lead: link ? linkLine(link, "The article, on " + siteName(link)) : "", post: { html: story.description || "" }, comments: roots, heading: "Comments" }),
      base: self, licence: null, lang: "", dir: "", next: "", prev: "",
    };
  }

  // ---- Discourse forums ----

  // Thousands of forums run Discourse, and say so in a meta tag. A topic's
  // posts come from its .json, first twenty at once and the rest twenty at
  // a time by id, up to 200; the thread is flat, oldest first, as the
  // forum shows it.
  const DISCOURSE = /<meta\s+name=["']generator["']\s+content=["']Discourse/i;
  const DISCOURSE_MAX = 200;
  async function discourseThread(url) {
    const u = new URL(url);
    const m = u.pathname.match(/^(.*?)\/t\/(?:[^/]+\/)?(\d+)/);
    if (!m) return null;
    const base = u.origin + m[1];
    const topic = (await getJson(base + "/t/" + m[2] + ".json")).data;
    const have = new Set(((topic.post_stream && topic.post_stream.posts) || []).map((p) => p.id));
    const posts = [...(topic.post_stream.posts || [])];
    const want = ((topic.post_stream && topic.post_stream.stream) || []).filter((id) => !have.has(id)).slice(0, DISCOURSE_MAX - posts.length);
    for (let i = 0; i < want.length; i += 20) {
      const q = want.slice(i, i + 20).map((id) => "post_ids[]=" + id).join("&");
      try { posts.push(...((await getJson(base + "/t/" + m[2] + "/posts.json?" + q)).data.post_stream.posts || [])); } catch (e) { break; }
    }
    return discoursePage(topic, posts, base, url);
  }
  function discoursePage(topic, posts, base, url) {
    if (!topic || !topic.title || !posts.length) return null;
    posts.sort((a, b) => a.post_number - b.post_number);
    const as = (p) => ({
      who: p.name && p.name !== p.username ? p.name + " (" + p.username + ")" : p.username,
      points: likes(p), at: Date.parse(p.created_at) || 0, html: discourseCooked(p.cooked), replies: [],
    });
    const first = posts[0].post_number === 1 ? posts.shift() : null;
    const self = base + "/t/" + (topic.slug || "topic") + "/" + topic.id;
    const total = topic.posts_count || posts.length + 1;
    const more = total > posts.length + (first ? 1 : 0) ? linkLine(self, (total - posts.length - (first ? 1 : 0)) + " more replies on the forum") : "";
    const forum = siteName(base);
    return {
      url: self, title: (topic.fancy_title ? unescape(topic.fancy_title) : topic.title).trim(), site: forum,
      byline: first ? [as(first).who, as(first).at ? formatDate(as(first).at) : ""].filter(Boolean).join(" · ") : "",
      body: discussion({ post: first ? { html: as(first).html } : null, comments: posts.map(as), heading: "Replies", more }),
      base: self, licence: null, lang: "", dir: "", next: "", prev: "",
    };
  }
  const likes = (p) => {
    const n = p.like_count != null ? p.like_count : ((p.actions_summary || []).find((a) => a.id === 2) || {}).count;
    return n ? points(n, "like") : "";
  };
  // A post's HTML without the picture captions Discourse adds ("image
  // 1920×1080 120 KB") and with the full picture where it links one.
  function discourseCooked(html) {
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    doc.querySelectorAll(".lightbox-wrapper .meta, .onebox .source .site-icon").forEach((n) => n.remove());
    doc.querySelectorAll("a.lightbox").forEach((a) => {
      const img = a.querySelector("img");
      if (!img) return;
      if (a.getAttribute("href") && !img.getAttribute("srcset")) img.setAttribute("srcset", a.getAttribute("href") + " 1600w, " + img.getAttribute("src") + " 480w");
      a.replaceWith(img);
    });
    return doc.body.innerHTML;
  }

  // ---- Mastodon ----

  // A post (and the author's own replies under it, read as one thread)
  // with the replies to it as a tree, from the server's API: any Mastodon
  // server, known by the address (/@name/123). Other servers' replies come
  // as that server knows them.
  async function mastodonThread(url) {
    const u = new URL(url);
    const id = u.pathname.match(/(\d+)\/?$/)[1];
    const api = u.origin + "/api/v1/statuses/" + id;
    const status = (await getJson(api)).data;
    const ctx = (await getJson(api + "/context")).data;
    return mastodonPage(status, ctx, url);
  }
  function mastodonPage(status, ctx, url) {
    if (!status || !status.account || (status.content == null && !status.reblog)) return null;
    const root = status.reblog || status;
    const kids = new Map();
    for (const d of (ctx && ctx.descendants) || []) {
      if (!kids.has(d.in_reply_to_id)) kids.set(d.in_reply_to_id, []);
      kids.get(d.in_reply_to_id).push(d);
    }
    const body = (st) => (st.spoiler_text ? "<p><strong>" + esc(st.spoiler_text) + "</strong></p>" : "") + mastodonText(st.content) + mastodonMedia(st) + mastodonQuote(st);
    // The author's own chain under the post continues it.
    let html = body(root), at = root;
    for (;;) {
      const next = (kids.get(at.id) || []).find((k) => k.account && k.account.id === root.account.id);
      if (!next) break;
      html += body(next);
      kids.set(at.id, (kids.get(at.id) || []).filter((k) => k !== next));
      at = next;
    }
    const tree = (st) => (kids.get(st.id) || []).map((k) => ({
      who: k.account.display_name ? k.account.display_name + " (@" + k.account.acct + ")" : "@" + k.account.acct,
      points: k.favourites_count ? points(k.favourites_count, "favourite") : "", at: Date.parse(k.created_at) || 0,
      html: body(k), replies: tree(k),
    }));
    // Replies to every part of the author's chain belong to the thread.
    const comments = [];
    for (let st = root; st; st = [...((ctx && ctx.descendants) || [])].find((d) => d.in_reply_to_id === st.id && d.account.id === root.account.id)) comments.push(...tree(st));
    const a = root.account;
    const words = new DOMParser().parseFromString(mastodonText(root.content), "text/html").body;
    const text = [...words.children].map((n) => n.textContent).join(" ") || words.textContent;
    return {
      url: root.url || url, title: shortTitle(root.spoiler_text || text) || "Post by @" + a.acct, site: siteName(root.url || url),
      byline: (a.display_name ? a.display_name + " · " : "") + "@" + a.acct + (root.created_at ? " · " + formatDate(Date.parse(root.created_at)) : ""),
      body: discussion({ post: { html }, comments, heading: "Replies" }),
      base: root.url || url, licence: null, lang: root.language || "", dir: "", next: "", prev: "",
    };
  }
  // A quote post's "RE: link" line goes; the quoted post is shown instead.
  const mastodonText = (html) => String(html || "").replace(/<p class="quote-inline">[\s\S]*?<\/p>/, "");
  function mastodonQuote(st) {
    const q = st.quote && st.quote.quoted_status;
    if (!q || !q.account) return "";
    return "<blockquote><p><strong>" + esc(q.account.display_name || "@" + q.account.acct) + "</strong></p>" + mastodonText(q.content) + mastodonMedia(q) + "</blockquote>";
  }
  function mastodonMedia(st) {
    return (st.media_attachments || []).map((m) => {
      if (m.type === "image") return '<figure><img src="' + esc(m.url) + '" alt="' + esc(m.description || "") + '"></figure>';
      if (m.type === "video" || m.type === "gifv") return '<video data-co-link="' + esc(st.url || m.url) + '" data-co-site="' + esc(siteName(st.url || m.url)) + '" poster="' + esc(m.preview_url || "") + '" title="' + esc(m.description || "Video") + '"></video>';
      return "";
    }).join("") + (st.card && st.card.url && !(st.media_attachments || []).length ? linkLine(st.card.url, st.card.title || siteName(st.card.url)) : "");
  }
  // A post has no title; its first words stand in, cut at a word.
  function shortTitle(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (t.length <= 80) return t;
    return t.slice(0, 80).replace(/\s+\S*$/, "") + "…";
  }

  // ---- Lemmy ----

  // A post and its comments as a tree, from the server's API: any Lemmy
  // server, known by the address (/post/123). Comments come best first,
  // up to 200; their text is Markdown.
  const LEMMY_PAGES = 4;
  async function lemmyThread(url) {
    const u = new URL(url);
    const id = u.pathname.match(/^\/post\/(\d+)/)[1];
    const api = u.origin + "/api/v3/";
    const post = (await getJson(api + "post?id=" + id)).data;
    const list = [];
    for (let page = 1; page <= LEMMY_PAGES; page++) {
      let got;
      try { got = (await getJson(api + "comment/list?post_id=" + id + "&sort=Top&type_=All&limit=50&page=" + page)).data; } catch (e) { break; }
      const more = (got && got.comments) || [];
      list.push(...more);
      if (more.length < 50) break;
    }
    return lemmyPage(post && post.post_view, list, url);
  }
  const md = (t) => (C.files && C.files.markdown ? C.files.markdown(String(t || "")) : "<p>" + esc(t) + "</p>");
  function lemmyPage(pv, list, url) {
    if (!pv || !pv.post || !pv.post.name) return null;
    const p = pv.post;
    const byId = new Map(), roots = [];
    for (const c of list) {
      if (!c || !c.comment) continue;
      const gone = c.comment.deleted || c.comment.removed;
      byId.set(c.comment.id, {
        who: gone ? "" : (c.creator && (c.creator.display_name || c.creator.name)) || "", points: c.counts ? points(c.counts.score, "point") : "",
        at: Date.parse(c.comment.published) || 0, html: gone ? "<p>[deleted]</p>" : md(c.comment.content), replies: [], path: String(c.comment.path || ""),
      });
    }
    for (const node of byId.values()) {
      const ids = node.path.split(".").map(Number);
      const parent = ids.length > 2 ? byId.get(ids[ids.length - 2]) : null;
      (parent ? parent.replies : roots).push(node);
    }
    const host = new URL(url).hostname;
    const community = pv.community ? (pv.community.title || pv.community.name) : "";
    const picture = /\.(jpe?g|png|gif|webp)(\?|$)/i.test(p.url || "") ? '<figure><img src="' + esc(p.url) + '" alt=""></figure>' : "";
    const link = p.url && !picture ? linkLine(p.url, "The link, on " + siteName(p.url)) : "";
    const self = new URL("/post/" + p.id, url).href;
    return {
      url: self, title: p.name.trim(), site: community ? community + " · " + host : host,
      byline: [pv.creator ? pv.creator.display_name || pv.creator.name : "", pv.counts ? points(pv.counts.score, "point") : "", p.published ? formatDate(Date.parse(p.published)) : ""].filter(Boolean).join(" · "),
      body: discussion({ lead: picture + link, post: { html: p.body ? md(p.body) : "" }, comments: roots, heading: "Comments" }),
      base: self, licence: null, lang: "", dir: "", next: "", prev: "",
    };
  }

  // ---- Substack ----

  // A post from the publication's own API (any Substack, on its own
  // domain or not, known by /p/slug), cleaner than its page, and its
  // comments as a tree. A paid post comes as its free part.
  async function substackPost(url) {
    const u = new URL(url);
    const slug = u.pathname.match(/^\/p\/([^/]+)/)[1];
    const post = (await getJson(u.origin + "/api/v1/posts/" + slug)).data;
    let comments = [];
    if (post && post.id) {
      try { comments = (await getJson(u.origin + "/api/v1/post/" + post.id + "/comments?all_comments=true&sort=best_first")).data.comments || []; } catch (e) { comments = []; }
    }
    return substackPage(post, comments, url);
  }
  const textParas = (t) => String(t || "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).map((p) => "<p>" + esc(p).replace(/\n/g, "<br>") + "</p>").join("");
  function substackPage(post, comments, url) {
    if (!post || !post.title || !post.body_html) return null;
    const likes = (c) => Object.values(c.reactions || {}).reduce((n, x) => n + (Number(x) || 0), 0);
    const tree = (list) => (list || []).map((c) => ({
      who: c.deleted ? "" : c.name || "", points: likes(c) ? points(likes(c), "like") : "", at: Date.parse(c.date) || 0,
      html: c.deleted || !c.body ? "<p>[deleted]</p>" : textParas(c.body), replies: tree(c.children),
    }));
    const by = (post.publishedBylines || []).map((b) => b && b.name).filter(Boolean).join(", ");
    const self = post.canonical_url || url;
    const lead = post.subtitle ? "<p><em>" + esc(post.subtitle) + "</em></p>" : "";
    return {
      url: self, title: post.title.trim(), site: siteName(self),
      byline: [by, post.post_date ? formatDate(Date.parse(post.post_date)) : ""].filter(Boolean).join(" · "),
      body: discussion({ lead, post: { html: post.body_html }, comments: tree(comments), heading: "Comments" }),
      base: self, licence: null, lang: "", dir: "", next: "", prev: "",
      cut: post.audience === "only_paid" || !!post.truncated_body_text && !post.body_html,
    };
  }

  // ---- LessWrong, the EA Forum and the Alignment Forum ----

  // One codebase (ForumMagnum) with a public GraphQL API: the post and its
  // comments, best first, as a tree.
  const FORUM_NAMES = { "lesswrong.com": "LessWrong", "alignmentforum.org": "Alignment Forum", "forum.effectivealtruism.org": "EA Forum" };
  async function forumMagnumPost(url) {
    const u = new URL(url);
    const id = (u.pathname.match(/^\/posts\/([A-Za-z0-9]{10,24})/) || [])[1];
    if (!id) return null;
    const q = '{post(input:{selector:{_id:"' + id + '"}}){result{_id title pageUrl postedAt baseScore htmlBody user{displayName}}}' +
      ' comments(input:{terms:{view:"postCommentsTop",postId:"' + id + '",limit:300}}){results{_id parentCommentId postedAt baseScore htmlBody deleted user{displayName}}}}';
    const got = (await getJson(u.origin + "/graphql?query=" + encodeURIComponent(q))).data;
    return forumMagnumPage(got && got.data, url);
  }
  function forumMagnumPage(data, url) {
    const post = data && data.post && data.post.result;
    if (!post || !post.title || !post.htmlBody) return null;
    const nodes = new Map(), roots = [];
    const list = (data.comments && data.comments.results) || [];
    for (const c of list) nodes.set(c._id, { who: c.deleted ? "" : (c.user && c.user.displayName) || "", points: points(c.baseScore, "point"), at: Date.parse(c.postedAt) || 0, html: c.deleted ? "<p>[deleted]</p>" : c.htmlBody || "", replies: [] });
    for (const c of list) { const parent = c.parentCommentId && nodes.get(c.parentCommentId); (parent ? parent.replies : roots).push(nodes.get(c._id)); }
    const host = new URL(url).hostname.replace(/^www\./, "");
    const self = post.pageUrl ? absolute(post.pageUrl, url) : url;
    return {
      url: self, title: post.title.trim(), site: FORUM_NAMES[host] || host,
      byline: [post.user && post.user.displayName, points(post.baseScore, "point"), post.postedAt ? formatDate(Date.parse(post.postedAt)) : ""].filter(Boolean).join(" · "),
      body: discussion({ post: { html: post.htmlBody }, comments: roots, heading: "Comments" }),
      base: self, licence: null, lang: "", dir: "", next: "", prev: "",
    };
  }

  // ---- XenForo story forums (SpaceBattles, Sufficient Velocity) ----

  const XF_NAMES = { "spacebattles.com": "SpaceBattles", "sufficientvelocity.com": "Sufficient Velocity", "questionablequesting.com": "Questionable Questing" };
  const xfName = (url) => XF_NAMES[new URL(url).hostname.replace(/^forums?\./, "")] || siteName(url);
  const xfThread = (url) => (new URL(url).pathname.match(/^\/threads\/(?:[^/]*\.)?(\d+)/) || [])[1] || "";
  // A post's number, from any of the ways XenForo links one.
  const xfPostId = (href) => (String(href || "").match(/\/posts\/(\d+)|\/post-(\d+)|#post-(\d+)/) || []).slice(1).find(Boolean) || "";
  const xfPostUrl = (origin, id) => origin + "/posts/" + id + "/";
  // One threadmarks page: its chapters as /posts/ addresses, in order, with
  // the ranges a long list folds away fetched in their place.
  async function xfThreadmarks(doc, url) {
    const origin = new URL(url).origin;
    const box = doc.querySelector(".block-body, .structItemContainer, main") || doc.body;
    const links = [];
    for (const n of box.querySelectorAll(".structItem--threadmark .structItem-title a[href], [data-fetchurl]")) {
      if (n.hasAttribute("data-fetchurl")) {
        try {
          const got = (await getJson(absolute(n.getAttribute("data-fetchurl"), url), { "X-Requested-With": "XMLHttpRequest" })).data;
          const part = parse((got && got.html && (got.html.content || got.html)) || "", url);
          for (const a of part.querySelectorAll("a[href]")) { const id = xfPostId(a.getAttribute("href")); if (id) links.push(xfPostUrl(origin, id)); }
        } catch (e) { /* that range stays out */ }
        continue;
      }
      const id = xfPostId(n.getAttribute("href"));
      if (id) links.push(xfPostUrl(origin, id));
    }
    const next = doc.querySelector("a.pageNav-jump--next[href]");
    return { title: text(doc.querySelector("h1.p-title-value")).replace(/\s*-\s*Threadmarks.*$/i, "").replace(/^Threadmarks\s*(for:?)?\s*/i, ""), links: uniqueLinks(links), next: next ? absolute(next.getAttribute("href"), url) : "" };
  }
  async function xfAllThreadmarks(url) {
    const out = { title: "", links: [] };
    for (let page = 0, at = url; at && page < 40; page++) {
      const res = await get(at);
      const got = await xfThreadmarks(parse(res.text, res.url || at), res.url || at);
      if (!out.title) out.title = got.title;
      out.links.push(...got.links);
      at = got.next && got.next !== at ? got.next : "";
    }
    out.links = uniqueLinks(out.links);
    return out;
  }
  // One marked post as a chapter, with the threadmark's name and the next
  // and previous marked posts.
  async function xfPost(url) {
    const u = new URL(url);
    const id = xfPostId(u.pathname + u.hash);
    if (!id) {
      // A thread's own address: its threadmarks are its chapters.
      if (!/^\/threads\/[^/]+\/?$/.test(u.pathname)) return null;
      const marks = await xfAllThreadmarks(u.origin + "/threads/" + xfThread(url) + "/threadmarks");
      if (marks.links.length) throw new ContentsPage({ title: marks.title, links: marks.links });
      return null;
    }
    const res = await get(xfPostUrl(u.origin, id));
    return xfPage(parse(res.text, res.url || url), id, res.url || url);
  }
  function xfPage(doc, id, at) {
    const origin = new URL(at).origin;
    const post = doc.querySelector('article[data-content="post-' + id + '"], #js-post-' + id + ", #post-" + id);
    const bb = post && post.querySelector(".message-body .bbWrapper, .bbWrapper");
    if (!bb) return null;
    const body = document.implementation.createHTMLDocument("").body;
    body.append(body.ownerDocument.importNode(bb, true));
    const thread = text(doc.querySelector("h1.p-title-value"));
    const mark = text(post.querySelector(".threadmarkLabel, .message-cell--threadmark-header .threadmarkLabel"));
    const nav = (word) => {
      const a = post.querySelector(".threadmark-control--" + word + "[href], a[class*='threadmark-control--" + word + "']");
      const n = a && xfPostId(a.getAttribute("href"));
      return n ? xfPostUrl(origin, n) : "";
    };
    const self = xfPostUrl(origin, id);
    return {
      url: self, title: mark || thread || "Post " + id, series: mark ? thread : "", site: xfName(at),
      byline: post.getAttribute("data-author") || text(post.querySelector(".message-name")),
      body, base: self, licence: null, lang: "", dir: "", next: nav("next"), prev: nav("prev"),
    };
  }

  function wsTitle(doc) {
    return text(doc.querySelector("#header_title_text, .wst-header-title")) || text(doc.querySelector("h1#firstHeading, h1")) || readTitle(doc);
  }

  // ---- Bluesky ----

  // A post with the author's own replies under it read as one thread, then
  // the other replies as a tree, from Bluesky's public API (no account).
  const BSKY = "https://public.api.bsky.app/xrpc/";
  async function blueskyThread(url) {
    const m = new URL(url).pathname.match(/^\/profile\/([^/]+)\/post\/([a-z0-9]+)/i);
    if (!m) return null;
    let did = decodeURIComponent(m[1]);
    if (!did.startsWith("did:")) did = (await getJson(BSKY + "com.atproto.identity.resolveHandle?handle=" + encodeURIComponent(did))).data.did;
    const uri = "at://" + did + "/app.bsky.feed.post/" + m[2];
    const got = (await getJson(BSKY + "app.bsky.feed.getPostThread?uri=" + encodeURIComponent(uri) + "&depth=10&parentHeight=0")).data;
    return blueskyPage(got, url);
  }
  function blueskyPage(data, url) {
    const t = data && data.thread;
    if (!t || !t.post) return null;
    const a = t.post.author;
    const isPost = (r) => r && r.post && r.$type !== "app.bsky.feed.defs#notFoundPost" && r.$type !== "app.bsky.feed.defs#blockedPost";
    let html = bskyBody(t.post), at = t;
    const extra = [];
    for (;;) {
      const next = (at.replies || []).filter(isPost).sort((x, y) => Date.parse(x.post.indexedAt) - Date.parse(y.post.indexedAt)).find((r) => r.post.author.did === a.did);
      if (!next) break;
      html += bskyBody(next.post);
      extra.push(...(at.replies || []).filter((r) => r !== next));
      at = next;
    }
    const tree = (list) => (list || []).filter(isPost).map((r) => ({
      who: r.post.author.displayName ? r.post.author.displayName + " (@" + r.post.author.handle + ")" : "@" + r.post.author.handle,
      points: r.post.likeCount ? points(r.post.likeCount, "like") : "", at: Date.parse(r.post.record && r.post.record.createdAt) || 0,
      html: bskyBody(r.post), replies: tree(r.replies),
    }));
    const self = "https://bsky.app/profile/" + a.handle + "/post/" + t.post.uri.split("/").pop();
    return {
      url: self, title: shortTitle(t.post.record && t.post.record.text) || "Post by @" + a.handle, site: "Bluesky",
      byline: (a.displayName ? a.displayName + " · " : "") + "@" + a.handle + " · " + formatDate(Date.parse(t.post.record && t.post.record.createdAt) || Date.now()),
      body: discussion({ post: { html }, comments: tree(extra.concat(at.replies || [])), heading: "Replies" }),
      base: self, licence: null, lang: ((t.post.record && t.post.record.langs) || [])[0] || "", dir: "", next: "", prev: "",
    };
  }
  // A post's text with its links (facets count UTF-8 bytes), then its
  // pictures, video card, link card or quoted post.
  function bskyBody(post) {
    const rec = post.record || {};
    const bytes = new TextEncoder().encode(rec.text || "");
    const dec = new TextDecoder();
    const links = (rec.facets || []).map((f) => {
      const feat = (f.features || [])[0] || {};
      const href = feat.uri || (feat.did ? "https://bsky.app/profile/" + feat.did : feat.tag ? "https://bsky.app/hashtag/" + encodeURIComponent(feat.tag) : "");
      return href && f.index ? { start: f.index.byteStart, end: f.index.byteEnd, href } : null;
    }).filter(Boolean).sort((x, y) => x.start - y.start);
    let out = "", pos = 0;
    for (const l of links) {
      if (l.start < pos || l.end > bytes.length) continue;
      out += esc(dec.decode(bytes.slice(pos, l.start))) + '<a href="' + esc(l.href) + '">' + esc(dec.decode(bytes.slice(l.start, l.end))) + "</a>";
      pos = l.end;
    }
    out += esc(dec.decode(bytes.slice(pos)));
    const paras = out.split(/\n{2,}/).map((p) => "<p>" + p.replace(/\n/g, "<br>") + "</p>").join("");
    return paras + bskyEmbed(post.embed);
  }
  function bskyEmbed(e) {
    if (!e) return "";
    const type = e.$type || "";
    if (type.startsWith("app.bsky.embed.images")) return (e.images || []).map((i) => '<figure><img src="' + esc(i.fullsize || i.thumb) + '" alt="' + esc(i.alt || "") + '"></figure>').join("");
    if (type.startsWith("app.bsky.embed.video")) return '<video data-co-link="' + esc(e.playlist || "") + '" data-co-site="Bluesky" poster="' + esc(e.thumbnail || "") + '" title="' + esc(e.alt || "Video") + '"></video>';
    if (type.startsWith("app.bsky.embed.external") && e.external) return linkLine(e.external.uri, e.external.title || siteName(e.external.uri));
    if (type.startsWith("app.bsky.embed.recordWithMedia")) return bskyEmbed(e.media) + bskyEmbed(e.record);
    if (type.startsWith("app.bsky.embed.record") && e.record) {
      const r = e.record.record || e.record;
      if (!r.author || !r.value) return "";
      return "<blockquote><p><strong>" + esc(r.author.displayName || "@" + r.author.handle) + "</strong></p>" + bskyBody({ record: r.value }) + "</blockquote>";
    }
    return "";
  }

  // ---- arXiv ----

  // A paper's own web version (arxiv.org/html/…, most papers since late
  // 2023) instead of the page about it; the paper's address stays the
  // abstract page. A paper without one is the abstract page, as before.
  async function arxivPaper(url) {
    const m = new URL(url).pathname.match(/^\/(?:abs|pdf)\/(.+?)(?:\.pdf)?\/?$/);
    if (!m) return null;
    const id = m[1];
    let got;
    try { got = await fromAnyPage("https://arxiv.org/html/" + id, null, false, true); } catch (e) { return null; }
    if (!got || !/^https:\/\/arxiv\.org\/html\//.test(got.url)) return null;
    got.url = "https://arxiv.org/abs/" + id;
    return got;
  }
  // The paper itself, its formulas kept as their LaTeX (the reader has no
  // MathML), without the page's own menus and notes.
  function arxivHtml(doc) {
    const paper = doc.querySelector("article.ltx_document, .ltx_page_content");
    if (!paper) return null;
    const copy = paper.cloneNode(true);
    copy.querySelectorAll("math").forEach((m) => {
      const tex = m.getAttribute("alttext") || m.textContent;
      const c = doc.createElement(m.getAttribute("display") === "block" ? "pre" : "code");
      c.textContent = tex;
      m.replaceWith(c);
    });
    copy.querySelectorAll(".ltx_page_header, .ltx_page_footer, .ltx_authors, .ltx_title_document, .ltx_note_outer, .ltx_role_footnote > .ltx_note_outer, button, .ltx_tag_bibitem").forEach((n) => n.remove());
    const title = doc.querySelector(".ltx_title_document");
    const authors = [...doc.querySelectorAll(".ltx_authors .ltx_personname")].map((n) => {
      const c = n.cloneNode(true);
      c.querySelectorAll(".ltx_note, sup").forEach((x) => x.remove());
      return text(c).split(/\s{2,}|\n/)[0];
    }).filter(Boolean);
    return {
      content: copy, siteName: "arXiv", title: title ? text(title) : "",
      byline: authors.length > 4 ? authors.slice(0, 3).join(", ") + " and others" : authors.join(", "), next: "", prev: "",
    };
  }

  // ---- Stack Overflow and the other Stack Exchange sites ----

  // The question, then the accepted answer and the best of the rest (at
  // most five in all, none voted below zero), from the page. Their text is
  // CC BY-SA, so each keeps its author and the clip says so at the foot.
  const TOP_ANSWERS = 5;
  // Through Stack Exchange's API first: the sites put a browser check in
  // front of their pages for anything that isn't a browser, the API
  // doesn't (300 requests a day for each address without a key; a save
  // takes two). The page is the fallback.
  const unescape = (s) => new DOMParser().parseFromString(String(s || ""), "text/html").body.textContent;
  async function stackThread(url) {
    const u = new URL(url);
    const id = (u.pathname.match(/^\/(?:questions|q)\/(\d+)/) || [])[1];
    if (!id) return null;
    const api = "https://api.stackexchange.com/2.3/questions/" + id;
    const site = "site=" + encodeURIComponent(u.hostname.replace(/^www\./, "")) + "&filter=withbody";
    const q = (await getJson(api + "?" + site)).data;
    const a = (await getJson(api + "/answers?" + site + "&sort=votes&order=desc&pagesize=30")).data;
    return stackPage(q, a, url);
  }
  function stackPage(q, a, url) {
    const question = q && q.items && q.items[0];
    if (!question) return null;
    const as = (p, label) => ({
      who: unescape(p.owner && p.owner.display_name), label, points: points(p.score, "vote"), at: (p.creation_date || 0) * 1000,
      html: p.body || "", score: p.score || 0, accepted: !!p.is_accepted, replies: [],
    });
    const answers = ((a && a.items) || []).map((x) => as(x, x.is_accepted ? "Accepted answer" : ""));
    const host = new URL(question.link || url).hostname;
    return stackResult(as(question, ""), answers, question.answer_count || answers.length, unescape(question.title), STACK_NAMES[host] || host, question.link || url);
  }
  const STACK_NAMES = { "stackoverflow.com": "Stack Overflow", "superuser.com": "Super User", "serverfault.com": "Server Fault", "askubuntu.com": "Ask Ubuntu", "mathoverflow.net": "MathOverflow" };
  // The accepted answer, then the best of the rest.
  function stackResult(question, answers, total, title, site, url) {
    const accepted = answers.filter((x) => x.accepted);
    const rest = answers.filter((x) => !x.accepted && x.score >= 0).sort((x, y) => y.score - x.score);
    const picked = accepted.concat(rest).slice(0, TOP_ANSWERS);
    return {
      url, title, site, byline: [question.who, question.points].filter(Boolean).join(" · "),
      body: discussion({
        post: { html: question.html }, comments: picked, heading: "Answers",
        more: total > picked.length ? linkLine(url, (total - picked.length) + " more answers on " + site) : "",
      }),
      base: url, licence: "stackexchange", lang: "", dir: "", next: "", prev: "",
    };
  }
  function stackPost(node, label) {
    const body = node.querySelector(".js-post-body, .post-text");
    if (!body) return null;
    const sigs = [...node.querySelectorAll(".post-signature")];
    const sig = node.querySelector(".post-signature.owner") || sigs[sigs.length - 1];
    const who = sig && sig.querySelector(".user-details a, .user-details [itemprop='name'], .user-details");
    const time = sig && sig.querySelector(".relativetime, [title]");
    const score = parseInt(node.getAttribute("data-score") || (node.querySelector(".js-vote-count") || { getAttribute: () => "" }).getAttribute("data-value"), 10);
    return {
      who: who ? text(who).split(/\s{2,}|\n/)[0] : "", label, points: isNaN(score) ? "" : points(score, "vote"),
      at: (time && Date.parse((time.getAttribute("title") || "").replace(" ", "T").replace(/Z?$/, "Z"))) || 0, html: body.innerHTML,
      score: isNaN(score) ? 0 : score, accepted: label === "Accepted answer", replies: [],
    };
  }
  function stackQuestion(doc, url) {
    const q = doc.querySelector("#question, .question");
    const question = q && stackPost(q, "");
    if (!question) return null;
    const answers = [...doc.querySelectorAll("#answers .answer, .answer")]
      .map((a) => stackPost(a, a.matches(".accepted-answer, [itemprop='acceptedAnswer']") ? "Accepted answer" : ""))
      .filter(Boolean);
    const host = new URL(url).hostname.replace(/^www\./, "");
    const h = doc.querySelector("#question-header h1, h1[itemprop='name'], h1");
    const got = stackResult(question, answers, answers.length, h ? text(h) : "", STACK_NAMES[host] || host, url);
    return { content: got.body, siteName: got.site, title: got.title, byline: got.byline, licence: got.licence, next: "", prev: "" };
  }


  // Every episode on a WEBTOON series' list, oldest first: page after
  // page (&page=2…) until one adds nothing new.
  async function webtoonEpisodes(doc, u) {
    const read = (d) => [...d.querySelectorAll("li._episodeItem a[href], #_listUl a.detail_list_link[href]")].map((a) => absolute(a.getAttribute("href"), u.href));
    const all = new Set(read(doc));
    for (let page = 2; page <= 200; page++) {
      const at = new URL(u.href);
      at.searchParams.set("page", page);
      let more;
      try { more = read(parse((await get(at.href, siteRule(at.href) && siteRule(at.href).headers)).text, at.href)).filter((l) => !all.has(l)); } catch (e) { break; }
      if (!more.length) break;
      more.forEach((l) => all.add(l));
    }
    const no = (l) => Number(new URL(l).searchParams.get("episode_no")) || 0;
    return uniqueLinks([...all].filter(Boolean)).sort((a, b) => no(a) - no(b));
  }

  // ---- Wattpad (0.29.1) ----
  // A part's page carries its details in `window.prefetched` (the
  // story's parts, the next part, how many pages of text) but only the
  // first page of the text: the rest comes from the storytext address it
  // names, a page at a time.
  function wattpadPart(html) {
    const at = html.indexOf("window.prefetched");
    if (at < 0) return null;
    const start = html.indexOf("{", at);
    let all;
    try { all = JSON.parse(balanced(html, start)); } catch (e) { return null; }
    const key = all && Object.keys(all).find((k) => /^part\.\d+\.metadata$/.test(k));
    return key && all[key] && all[key].data ? all[key].data : null;
  }
  const wattpadLinks = (part) => uniqueLinks(((part && part.group && part.group.parts) || []).map((p) => httpUrl(p && p.url)));
  const httpUrl = (u) => { try { const x = new URL(String(u || "")); return /^https?:$/.test(x.protocol) ? x.href : ""; } catch (e) { return ""; } };

  // ---- Tapas (0.29.1) ----
  // A series' page lists its first twenty episodes, oldest first; the
  // rest come from its episodes address a page at a time, as JSON with
  // the list's HTML in data.body. If that fails, the twenty are kept.
  // The page's own series (its tracking data names it), not one of the
  // series it recommends.
  const tapasSeriesId = (doc) => {
    const n = doc.querySelector("[data-tiara-page-meta-type='series_id'][data-tiara-page-meta-id]:not(.js-recommended-series)");
    return n ? n.getAttribute("data-tiara-page-meta-id") : "";
  };
  const tapasSeries = (doc) => {
    const id = tapasSeriesId(doc);
    const n = id && [...doc.querySelectorAll("[data-tiara-event-meta-series]:not(.js-recommended-series)")].find((e) =>
      e.getAttribute("data-tiara-event-meta-series-id") === id || (e.getAttribute("data-tiara-event-meta-type") === "series_id" && e.getAttribute("data-tiara-event-meta-id") === id));
    return n ? n.getAttribute("data-tiara-event-meta-series").trim() : "";
  };
  const tapasEpisode = (id) => (Number(id) > 0 ? "https://tapas.io/episode/" + Number(id) : "");
  async function tapasEpisodes(doc, url) {
    const read = (d, base) => [...d.querySelectorAll("a[href*='/episode/']")]
      .filter((a) => a.closest(".episode-list, .js-episode-list") || a.classList.contains("episode-item"))
      .map((a) => absolute(a.getAttribute("href"), base));
    const all = read(doc, url);
    const more = doc.querySelector(".js-episode-loading-indicator[data-has-next='true']");
    const id = tapasSeriesId(doc);
    if (more && /^\d+$/.test(id || "")) {
      const since = more.getAttribute("data-since") || "";
      for (let page = Number(more.getAttribute("data-page")) || 2; page <= 100; page++) {
        const at = "https://tapas.io/series/" + id + "/episodes?page=" + page + "&sort=OLDEST&init_load=0&since=" + encodeURIComponent(since) + "&max_limit=20";
        let data;
        try { data = JSON.parse((await get(at)).text).data; } catch (e) { break; }
        if (!data || typeof data.body !== "string") break;
        const got = read(parse("<body><ul class='episode-list'>" + data.body + "</ul>", at), at).filter((l) => !all.includes(l));
        all.push(...got);
        if (!got.length || !(data.pagination && data.pagination.has_next)) break;
      }
    }
    return uniqueLinks(all.filter(Boolean));
  }

  // "ch12" for /search/label/ch12; null for any other page.
  function bloggerLabel(u) {
    const m = u.pathname.match(/^\/search\/label\/([^/]+)\/?$/);
    return m ? decodeURIComponent(m[1]) : null;
  }
  const CHAPTER_LABEL = /^(?:ch|chap|chapter)[\s._-]*(\d+)$/i;
  const labelNumber = (t) => { const m = String(t || "").match(CHAPTER_LABEL); return m ? Number(m[1]) : null; };
  const labelUrl = (origin, t) => origin + "/search/label/" + encodeURIComponent(t);

  async function bloggerChapters(origin) {
    const res = await get(origin + "/feeds/posts/summary?alt=json&max-results=0");
    let feed;
    try { feed = JSON.parse(res.text).feed; } catch (e) { return { title: "", links: [] }; }
    const labels = (feed.category || []).map((c) => c.term).filter((t) => labelNumber(t) != null);
    labels.sort((a, b) => labelNumber(a) - labelNumber(b));
    return { title: (feed.title && feed.title.$t) || "", links: labels.map((t) => labelUrl(origin, t)) };
  }

  // A serial that posts by length rather than by chapter (The Zombie
  // Knight Saga) starts each chapter partway through a post: a heading
  // ("Chapter Two: …") over a short line linking to the chapter's label
  // ("Click to display entire chapter at once"). A label's posts then
  // carry the end of the chapter before and the start of the next one.
  // Both are cut at those headings, and the links to labels go.
  function trimToChapter(doc, content, label) {
    const same = (t) => (labelNumber(t) != null ? labelNumber(t) === labelNumber(label) : t.toLowerCase() === label.toLowerCase());
    const marks = [];
    for (const a of content.querySelectorAll("a[href*='/search/label/']")) {
      const line = a.parentElement;
      if (!line || line === content || text(line).length > 120 || marks.some((m) => m.line === line)) continue;
      let t;
      try { t = bloggerLabel(new URL(a.getAttribute("href"), "https://blogger.invalid")); } catch (e) { t = null; }
      if (t == null) continue;
      let head = line.previousSibling;
      while (head && (head.nodeName === "BR" || (head.nodeType === 3 && !head.textContent.trim()))) head = head.previousSibling;
      head = head && head.nodeType === 1 && /^(chapter|ch\.?)\s/i.test(text(head)) && text(head).length < 200 ? head : null;
      marks.push({ line, head, own: same(t) });
    }
    if (!marks.length) return;
    const cut = (from, to) => {
      const r = doc.createRange();
      if (from) r.setStartBefore(from); else r.setStart(content, 0);
      if (to) r.setEndBefore(to); else r.setEnd(content, content.childNodes.length);
      r.deleteContents();
    };
    const own = marks.findIndex((m) => m.own);
    if (own >= 0) cut(null, marks[own].head || marks[own].line);
    const next = marks.find((m, i) => i > own && !m.own);
    if (next) cut(next.head || next.line, null);
    for (const m of marks) if (content.contains(m.line)) m.line.remove();
    // What the cuts leave at either end: breaks, rules and empty wrappers.
    const bare = (n) => n && (n.nodeName === "BR" || n.nodeName === "HR" || (n.nodeType === 3 && !n.textContent.trim())
      || (n.nodeType === 1 && !text(n) && !n.querySelector("img, video, iframe, picture")));
    for (const edge of ["firstChild", "lastChild"]) {
      for (let box = content; box && box.nodeType === 1;) {
        while (bare(box[edge])) box[edge].remove();
        box = box[edge];
      }
    }
  }

  // One chapter from its label's feed: the posts oldest first, a rule
  // between them; next and previous are the neighbouring labels when the
  // blog has them.
  function bloggerLabelChapter(doc, u, label, raw) {
    let feed;
    try { feed = JSON.parse(raw).feed; } catch (e) { return null; }
    const posts = (feed.entry || []).filter((e) => e.content && e.content.$t)
      .sort((a, b) => String(a.published && a.published.$t).localeCompare(String(b.published && b.published.$t)));
    if (!posts.length) return null;
    const content = doc.createElement("div");
    posts.forEach((e, i) => {
      if (i) content.append(doc.createElement("hr"));
      const part = doc.createElement("div");
      part.innerHTML = e.content.$t;
      content.append(part);
    });
    trimToChapter(doc, content, label);
    const n = labelNumber(label);
    const terms = (feed.category || []).map((c) => c.term);
    const near = (d) => { const t = n == null ? null : terms.find((x) => labelNumber(x) === n + d); return t ? labelUrl(u.origin, t) : ""; };
    const author = posts[0].author && posts[0].author[0] && posts[0].author[0].name;
    return {
      content,
      siteName: u.hostname,
      title: n == null ? label : "Chapter " + n,
      series: (feed.title && feed.title.$t) || "",
      byline: (author && author.$t && !/^unknown$/i.test(author.$t)) ? author.$t : "",
      next: near(1),
      prev: near(-1),
    };
  }

  // ---- Newsletters ----

  // Every newsletter's email, once read: hidden text goes, the tables
  // mails lay themselves out with are opened up (a table is layout when no
  // row has more than one cell with something in it), zero-width spaces
  // and the blank lines they leave go, so do divider lines drawn as
  // pictures, and a heading left with nothing under it at the end. A
  // newsletter with a rule of its own (`rule`) is tidied before it's read
  // too, so the reader takes all of it as one column.
  const ZERO_WIDTH = /[\u200b-\u200d\u2060\ufeff]/g;
  const MEDIA = "img, picture, video, iframe, svg, math, hr";
  const hasStuff = (n) => !!(n.textContent.trim() || (n.nodeType === 1 && (n.matches(MEDIA) || n.querySelector(MEDIA))));
  function tidyMail(body, rule) {
    const doc = body.ownerDocument;
    if (rule && rule.strip) rule.strip(body);
    for (const table of [...body.querySelectorAll("table")].reverse()) {
      if (table.querySelector("th, caption")) continue;
      const rows = [...table.querySelectorAll(":scope > tbody > tr, :scope > thead > tr, :scope > tr")];
      const full = rows.map((tr) => [...tr.children].filter(hasStuff));
      if (full.some((cells) => cells.length > 1)) continue;
      const frag = doc.createDocumentFragment();
      for (const cell of full.flat()) frag.append(...cell.childNodes);
      table.replaceWith(frag);
    }
    // What the tables held then sits in one column, so the reader keeps
    // every part together.
    stripMail(body);
    for (const div of [...body.querySelectorAll("div, center")].reverse()) div.replaceWith(...div.childNodes);
    const walk = doc.createTreeWalker(body, 4);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) { const d = n.data.replace(ZERO_WIDTH, ""); if (d !== n.data) n.data = d; }
    for (const img of [...body.querySelectorAll("img")]) {
      const w = parseInt(img.getAttribute("width"), 10), h = parseInt(img.getAttribute("height"), 10);
      if ((h && h <= 8) || (w && h && h / w < 0.02)) img.remove();
    }
    if (rule) rule.tidy(body);
    for (const el of [...body.querySelectorAll("p, div, span, figure, em, strong, b, i, a, center, font, section")].reverse()) {
      if (el.isConnected && !hasStuff(el)) el.remove();
    }
    for (;;) {
      const heads = body.querySelectorAll("h1, h2, h3, h4, h5, h6");
      const last = heads[heads.length - 1];
      if (!last) break;
      let after = false;
      for (let n = last; n && n !== body && !after; n = n.parentNode) {
        for (let s = n.nextSibling; s && !after; s = s.nextSibling) if (hasStuff(s) && !(s.nodeType === 1 && s.localName === "hr")) after = true;
      }
      if (after) break;
      last.remove();
    }
  }

  // What no newsletter's reader wants, taken out of every email before
  // it's read: text it hides (its preview line), the part Kit (ConvertKit)
  // marks as only for the inbox (why you got it, unsubscribe, the postal
  // address) and the pictures that tell the sender it was opened.
  const OPEN_PIXEL = /^https?:\/\/([^/]+\.)?open\.[^/]+\/|\/(open|o)\/[^/]+\.(gif|png)(\?|$)/i;
  function stripMail(body) {
    for (const el of [...body.querySelectorAll("[hidden], [style]")]) if (el.hasAttribute("hidden") || /display:\s*none|visibility:\s*hidden|max-height:\s*0|mso-hide:\s*all/i.test(el.getAttribute("style"))) el.remove();
    for (const el of body.querySelectorAll(".ck-hide-in-public-posts")) el.remove();
    for (const img of body.querySelectorAll("img")) if (OPEN_PIXEL.test(img.getAttribute("src") || "")) img.remove();
  }

  // Newsletters with a rule of their own, known by the address they're
  // sent from, or failing that by their subject and their links home.
  const NEWSLETTERS = [
    {
      name: "James Clear", byline: "James Clear",
      from: /(^|\.)jamesclear\.com$/i,
      subject: /^3-2-1\b/i,
      home: /^https?:\/\/(www\.)?jamesclear\.com\//i,
      // 3-2-1: `strip`, while Kit's classes are still on (before the
      // tables open up), takes the line with the site and date and the
      // book and calendar ads at the foot (footer boxes and buttons);
      // `tidy` the logo and its tagline, the weekly greeting and the
      // banner over each of the 3 ideas, 2 quotes and 1 question.
      strip(body) {
        for (const el of [...body.querySelectorAll(".footer-box, .email-button, .button-table")]) el.remove();
        for (const t of [...body.querySelectorAll("table.ck-layout-stack")]) {
          const words = t.textContent.replace(/\s+/g, " ").trim();
          if (/jamesclear\.com/i.test(words) && words.length < 80) t.remove();
        }
      },
      tidy(body) {
        const text = (n) => n.textContent.replace(/\s+/g, " ").trim();
        for (const p of body.querySelectorAll("p, div, em")) {
          const words = text(p);
          if ((/most wisdom per word/i.test(words) && words.length < 80)
            || /^happy 3-2-1 thursday!?$/i.test(words)
            || /^here are 3 ideas, 2 quotes,? and 1 question to consider this week\W*$/i.test(words)) p.remove();
        }
        const order = [...body.querySelectorAll("p, h1, h2, h3, h4, h5, h6, li, blockquote, img")];
        const firstText = order.findIndex((n) => n.localName !== "img" && text(n));
        order.forEach((img, i) => {
          if (img.localName !== "img") return;
          const next = order.slice(i + 1).find((n) => n.localName !== "img" && text(n));
          if (i < firstText || (next && /^h\d$/.test(next.localName))) img.remove();
        });
      },
    },
  ];
  function mailRule(from, title, body) {
    const host = String(from || "").split("@").pop().trim();
    return NEWSLETTERS.find((n) => host && n.from.test(host))
      || NEWSLETTERS.find((n) => n.subject.test(title || "") && body && [...body.querySelectorAll("a[href]")].some((a) => n.home.test(a.getAttribute("href"))))
      || null;
  }

  // A rule with `path` instead of `host` is for software that runs on many
  // sites (Mastodon), told by the shape of the address.
  function siteRule(url) {
    let u;
    try { u = new URL(url); } catch (e) { return null; }
    return SITES.find((s) => s.host && s.host.test(u.hostname)) || SITES.find((s) => s.path && s.path.test(u.pathname)) || null;
  }

  function siteName(url) {
    try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return ""; }
  }

  // ---- Fetching ----

  // `again`: worth one more try at once (1.10.1). A first save often
  // failed where Retry then worked: the connection still waking as the app
  // comes up from a share, or a page's first drawing timing out while the
  // drawing WebView starts.
  // `gone`: the page is missing or refuses (404, 410, 403), where the
  // Wayback Machine's copy may still be had (1.15.0).
  class SaveError extends Error {
    constructor(message, again, gone) { super(message); this.again = !!again; this.gone = !!gone; }
  }

  // `slow`: the site turned it away for asking too often (429), so a run
  // waits and asks again (app-missing.js).
  const slowDown = () => Object.assign(new SaveError(t("The site asked to slow down. Try again in a few minutes.")), { slow: true });

  // Thrown for a contents page instead of saving it: `contents` holds its
  // title and chapter links, for Save several.
  class ContentsPage extends SaveError {
    constructor(contents) {
      super("This is a list of chapters, not a chapter.");
      this.contents = contents;
    }
  }

  async function get(url, headers, moved) {
    let res;
    try {
      res = await C.platform.fetchText(url, { headers });
      // Cloudflare's browser check (Royal Road, 2026) turns the phone's
      // plain fetch away with a 403 or 503, AO3's own with a 418; the
      // hidden browser passes them.
      if ((res.status === 403 || res.status === 418 || res.status === 503) && C.platform.canRender && challengePage(res.text)) {
        const drawn = await C.platform.render(url, {});
        if (drawn && !challengePage(drawn.text)) res = { status: 200, url: drawn.url, text: drawn.text };
      }
    } catch (e) {
      if (/time(d)?\s?out/i.test((e && e.message) || "")) throw new SaveError(t("The site didn't answer. Try again, or later on a better connection."), true);
      throw new SaveError(C.platform.canReadPages
        ? t("Couldn't reach this page. Check the link, or try again when you're online.")
        : t("This browser can't reach that site directly. Save it in Waypage on your phone, then bring it here with a backup."), C.platform.canReadPages);
    }
    if (res.status === 429) throw slowDown();
    if (res.status === 404 || res.status === 410) {
      // A site that moves its pages (comix.to's new ids) says where to.
      const rule = !moved && siteRule(url);
      const to = rule && rule.moved && await rule.moved(url).catch(() => null);
      if (to && to !== url) return get(to, headers, true);
      throw new SaveError(t("That page doesn't exist any more. Check the link."), false, true);
    }
    if (res.status >= 400) throw new SaveError(t("The site answered with an error ({status}). Try again later.", { status: res.status }), res.status >= 500 || res.status === 403, res.status === 403);
    return res;
  }

  // Hebrew and Arabic pages usually say so on <html> or <body>, or by their
  // language; when they don't (ynet's article markup), the letters decide.
  // The saved page keeps it, or the reader lays it out left to right.
  const RTL_LANGS = /^(he|iw|yi|ar|fa|ur|ps|sd|ckb|dv)\b/i;
  function textDir(doc, text) {
    const root = doc.documentElement;
    const d = (root.getAttribute("dir") || (doc.body && doc.body.getAttribute("dir")) || "").toLowerCase();
    if (d === "rtl") return "rtl";
    if (RTL_LANGS.test(root.getAttribute("lang") || "")) return "rtl";
    const sample = String(text != null ? text : (doc.body && doc.body.textContent) || "").slice(0, 4000);
    const rtl = (sample.match(/[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/g) || []).length;
    const ltr = (sample.match(/[A-Za-z\u00C0-\u024F\u0400-\u04FF]/g) || []).length;
    return rtl > ltr ? "rtl" : "";
  }

  function parse(html, base) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const b = doc.createElement("base");
    b.href = base;
    doc.head.prepend(b);
    return doc;
  }

  async function fromWikipedia(page) {
    const api = "https://" + page.host + "/api/rest_v1/page/html/" + encodeURIComponent(page.title) + "?redirect=true";
    const res = await get(api, { Accept: "text/html; charset=utf-8", "Api-User-Agent": "Waypage (https://github.com/danielnoam/waypage)" });
    const url = "https://" + page.host + "/wiki/" + encodeURIComponent(page.title).replace(/%2F/g, "/");
    const doc = parse(res.text, url);
    doc.querySelectorAll(".navbox, .vertical-navbox, .sistersitebox, .metadata, .ambox, .noprint, .mw-empty-elt, [role=navigation], .portalbox, .side-box, .hatnote")
      .forEach((n) => n.remove());
    doc.querySelectorAll("img").forEach((img) => {
      const src = absolute(img.getAttribute("src") || "", "https://" + page.host + "/");
      if (!src) return;
      const fw = parseInt(img.getAttribute("data-file-width"), 10) || 0;
      img.setAttribute("src", src);
      img.removeAttribute("srcset");
      if (/upload\.wikimedia\.org\/.*\/thumb\//.test(src)) {
        img.setAttribute("data-co-preview", wikimediaThumb(src, WIKI_PREVIEW, fw));
        img.setAttribute("data-co-full", wikimediaThumb(src, WIKI_FULL, fw));
      }
    });
    await credits(doc, page.host);
    doc.querySelectorAll("video").forEach((v) => {
      const file = v.getAttribute("resource");
      if (file) v.setAttribute("data-co-link", absolute(file, url) || "");
      v.setAttribute("data-co-site", "Wikipedia");
    });
    const title = (doc.querySelector("head > title") || {}).textContent || page.title.replace(/_/g, " ");
    return {
      url, title: title.trim(), site: "Wikipedia", byline: "",
      body: doc.body, base: url,
      licence: "wikipedia", dir: textDir(doc),
    };
  }

  // Each image's author and licence from the file's page ("Jane Doe,
  // CC BY-SA 4.0"), as data-co-credit; rebuild() puts it under the image.
  // Icons and flags are left out, and so is everything if the API fails.
  async function credits(doc, host) {
    const files = new Map();
    for (const img of doc.querySelectorAll("img[resource]")) {
      if ((parseInt(img.getAttribute("width"), 10) || 0) < 100) continue;
      let name;
      try { name = decodeURIComponent(img.getAttribute("resource").replace(/^.*?\/(?=[^/]+:)/, "")).replace(/_/g, " "); } catch (e) { continue; }
      if (!files.has(name)) files.set(name, []);
      files.get(name).push(img);
    }
    const names = [...files.keys()];
    for (let i = 0; i < names.length; i += 50) {
      const titles = names.slice(i, i + 50);
      let data;
      try {
        const res = await get("https://" + host + "/w/api.php?action=query&format=json&formatversion=2&prop=imageinfo&iiprop=extmetadata" +
          "&iiextmetadatafilter=Artist%7CLicenseShortName&origin=*&titles=" + encodeURIComponent(titles.join("|")),
        { "Api-User-Agent": "Waypage (https://github.com/danielnoam/waypage)" });
        data = JSON.parse(res.text).query;
      } catch (e) { return; }
      const renamed = new Map(((data && data.normalized) || []).map((n) => [n.to, n.from]));
      for (const pg of (data && data.pages) || []) {
        const meta = pg.imageinfo && pg.imageinfo[0] && pg.imageinfo[0].extmetadata;
        const imgs = files.get(pg.title) || files.get(renamed.get(pg.title));
        if (!meta || !imgs) continue;
        const credit = creditLine(meta.Artist && meta.Artist.value, meta.LicenseShortName && meta.LicenseShortName.value);
        if (credit) imgs.forEach((img) => img.setAttribute("data-co-credit", credit));
      }
    }
  }

  // "Jane Doe, CC BY-SA 4.0" from Commons' Artist (HTML) and licence.
  function creditLine(artistHtml, licence) {
    const text = (h) => new DOMParser().parseFromString(String(h || ""), "text/html").body.textContent.replace(/\s+/g, " ").trim();
    let artist = text(artistHtml);
    if (artist.length > 80) artist = artist.slice(0, 79).trimEnd() + "…";
    return [artist, text(licence)].filter(Boolean).join(", ");
  }

  const CHECK_TITLE = /^(just a moment|attention required|access denied|are you a robot|request temporarily denied)/i;
  const challengePage = (html) => {
    const t = String(html || "").match(/<title[^>]*>([^<]*)/i);
    return (t && CHECK_TITLE.test(t[1].trim())) || /challenge-platform|cf-chl-|cf_chl_/i.test(String(html || "").slice(0, 20000));
  };

  // When the page says it was first put out (ms), or 0: a news story's
  // or a chapter's release, for sorting a collection by it. Royal Road
  // writes its dates as <time unixtime> (seconds).
  function publishedAt(doc, html) {
    const ok = (t) => (Number.isFinite(t) && t > 0 && t < Date.now() + 864e5 ? t : 0);
    for (const sel of ['meta[property="article:published_time"]', 'meta[name="article:published_time"]', 'meta[itemprop="datePublished"]', 'meta[property="og:published_time"]', 'meta[name="pubdate"]', 'meta[name="date"]']) {
      const m = doc.querySelector(sel);
      const t = m && ok(Date.parse(m.getAttribute("content") || ""));
      if (t) return t;
    }
    const ld = /"datePublished"\s*:\s*"([^"]+)"/.exec(html || "");
    if (ld && ok(Date.parse(ld[1]))) return ok(Date.parse(ld[1]));
    const unix = doc.querySelector(".fic-header time[unixtime]");
    if (unix && ok(Number(unix.getAttribute("unixtime")) * 1000)) return ok(Number(unix.getAttribute("unixtime")) * 1000);
    const el = doc.querySelector("time[itemprop='datePublished'], time[pubdate], article time[datetime]");
    return el ? ok(Date.parse(el.getAttribute("datetime") || "")) : 0;
  }

  // Reads the article out of a page's HTML, or with `comic` its pictures.
  // null when there isn't enough text (or no pictures), or the page is a
  // browser check, so the caller can try drawing it.
  function readArticle(html, finalUrl, comic, site, asPage) {
    const doc = parse(html, finalUrl);
    const docTitle = (doc.querySelector("title") || {}).textContent || "";
    if (CHECK_TITLE.test(docTitle.trim())) return { check: true };
    const og = doc.querySelector('meta[property="og:title"]');
    const h1s = doc.querySelectorAll("h1");
    const headline = (og && og.content) || (h1s.length === 1 ? h1s[0].textContent : "");
    // A comic chapter's page often lists every chapter in a menu, so it is
    // never taken for a contents page.
    // A site that says which of its pages are comics (WEBTOON) still names
    // the episode, the series and the next one.
    const own = site && site.chapter && (!comic || site.comic) ? site.chapter(doc, finalUrl, html) : null;
    const contents = !comic && !asPage && !own && !site && contentsOf(doc, finalUrl, storyTitle(doc));
    if (contents) return { contents };
    let next = nextLink(doc, finalUrl);
    let prev = nextLink(doc, finalUrl, true);
    // Read before Readability, which takes the scripts (and JSON-LD) out.
    const siteTags = pageTags(doc, finalUrl);
    resolveLazyImages(doc, finalUrl);
    if (!comic && own && own.content && own.content.textContent.trim().length >= MIN_TEXT / 5) {
      if (own.next !== undefined) next = own.next;
      if (own.prev !== undefined) prev = own.prev;
      const t = own.content.textContent;
      const article = { content: own.content.innerHTML, title: own.title, byline: own.byline, siteName: own.siteName || site.name, textContent: t, lang: "", dir: "" };
      return { doc, docTitle, headline: own.title || headline, next, prev, article, series: own.series || "", licence: own.licence || null, published: publishedAt(doc, html), siteTags };
    }
    if (comic) {
      let panels = comicPanels(doc, finalUrl);
      const listed = site && site.panels ? site.panels(doc, finalUrl, html) : null;
      if (listed && listed.length > (panels ? panels.length : 0)) panels = listed;
      if (own && own.next !== undefined) next = own.next;
      if (own && own.prev !== undefined) prev = own.prev;
      return panels ? { published: publishedAt(doc, html), doc, docTitle, headline: (own && own.title) || headline, next, prev, panels, series: (own && own.series) || "", byline: (own && own.byline) || "", blanks: standIns(doc) } : null;
    }
    if (typeof window.Readability !== "function") throw new SaveError(t("The reader part of the app didn't load. Restart Waypage."));
    const article = new window.Readability(doc, { charThreshold: 500, keepClasses: false }).parse();
    // A comic chapter nobody said was one (1.49.0): little or no text and a
    // column of large pictures. A page with real text stays an article.
    if (!article || (article.textContent || "").trim().length < COMIC_MAX_TEXT) {
      const group = comicGroup(comicItems(doc, finalUrl));
      if (group) {
        if (own && own.next !== undefined) next = own.next;
        if (own && own.prev !== undefined) prev = own.prev;
        return { published: publishedAt(doc, html), doc, docTitle, headline: (own && own.title) || headline, next, prev, panels: group.srcs, series: (own && own.series) || "", byline: (own && own.byline) || "", blanks: standIns(doc) };
      }
    }
    if (!article || (article.textContent || "").trim().length < MIN_TEXT) return null;
    if (own && own.next !== undefined) next = own.next;
    if (own && own.prev !== undefined) prev = own.prev;
    return { doc, docTitle, headline: (own && own.title) || headline, next, prev, article, series: (own && own.series) || "", published: publishedAt(doc, html), siteTags };
  }

  // A page cut short for subscribers or signed-in readers (1.7.0). Waypage
  // fetches with no one signed in, so a paywalled article comes as its
  // first paragraphs. Told by the site saying the article isn't free
  // (schema.org's isAccessibleForFree, set for search engines, or a
  // content tier of locked or metered) with the text short, or by short
  // text that ends asking you to subscribe or sign in.
  const LOCKED = /"isAccessibleForFree"\s*:\s*"?false"?|<meta[^>]+content_tier[^>]+content=["']?(?:locked|metered)/i;
  const ASKS = /\b(subscribe|subscription|subscribers?|sign in|log in|create (?:a )?(?:free )?account|become a member|members?[- ]only|to keep reading|to continue reading|unlock this)\b/i;
  function cutShort(html, text) {
    const t = (text || "").replace(/\s+/g, " ").trim();
    if (LOCKED.test(html || "") && t.length < 5000) return true;
    return t.length < 2500 && ASKS.test(t.slice(-300));
  }

  // `given` (1.34.0) is a page a computer's browser already has open,
  // { url, html }, sent by the Send to Waypage bookmark: read as it is,
  // with nothing fetched, and saved as that one page.
  async function fromAnyPage(url, onDrawing, comic, asPage, given) {
    const site = siteRule(url);
    if (given) asPage = true;
    if (site && site.build && !given && !comic) {
      let built = null;
      // A builder may find a list of chapters (a forum thread's
      // threadmarks), which opens to check unless one page was asked for.
      try { built = await site.build(url); } catch (e) { if ((e instanceof ContentsPage && !asPage) || (e && e.hard)) throw e; built = null; }
      if (built) return built;
    }
    const res = given ? { status: 200, url: given.url, text: given.html }
      : await get(site && site.fetch ? site.fetch(url) : url, site && site.headers);
    let finalUrl = res.url || url;
    // A Discourse forum topic, known by its page, reads its own JSON.
    if (!site && !given && !comic && DISCOURSE.test(res.text)) {
      let built = null;
      try { built = await discourseThread(finalUrl); } catch (e) { built = null; }
      if (built) return built;
    }
    if (site && site.clean) finalUrl = site.clean(finalUrl);
    if (isArchive(finalUrl)) res.text = unWayback(res.text);
    // Some sites keep comics and novels at the same addresses (Tapas).
    if (!comic && site && site.comic && site.comic(finalUrl, res.text)) comic = true;
    if (site && site.prepare && !comic) {
      try { res.text = await site.prepare(res.text, finalUrl); } catch (e) { if (!given) throw e; }
    }
    if (site && site.contents && !comic && !asPage) {
      const doc = parse(res.text, finalUrl);
      const own = await site.contents(doc, finalUrl, res.text);
      if (own && own.links.length) throw new ContentsPage({ ...own, siteTags: pageTags(doc, finalUrl), status: pageStatus(doc, finalUrl) });
    }
    let got = readArticle(res.text, finalUrl, comic, site, asPage);
    let html = res.text;
    // A page found to be a comic (1.49.0) gets the comic treatment below.
    if (got && got.panels) comic = true;
    // Pages that build themselves with scripts, or wait behind a browser
    // check, get drawn in a hidden WebView on Android and read again. The
    // saved copy is the same script-free HTML as any other page's.
    if ((!got || got.check) && C.platform.canRender) {
      if (onDrawing) onDrawing();
      let drawn = await C.platform.render(finalUrl, { scroll: comic, ...(comic && site && site.slots) });
      // A site that names its picture slots (comix.to) says how many there
      // were and how many came: a chapter that came up short is drawn once
      // more, then fails to be tried again, never kept half done.
      if (comic && site && site.slots) {
        const short = (d) => d && d.expected !== undefined && !(d.expected > 0 && d.ready >= d.expected);
        if (short(drawn)) {
          if (onDrawing) onDrawing();
          drawn = await C.platform.render(finalUrl, { scroll: true, ...site.slots });
        }
        if (short(drawn)) throw new SaveError(drawn.expected > 0
          ? t("Only {got} of {total} pictures loaded. Try again.", { got: drawn.ready, total: drawn.expected })
          : t("The pictures didn't load. Try again."), true);
      }
      if (drawn) {
        finalUrl = drawn.url;
        html = drawn.text;
        got = readArticle(drawn.text, finalUrl, comic, siteRule(finalUrl), asPage);
      }
    } else if (comic && got && got.panels && got.blanks >= 2 && C.platform.canRender) {
      // A comic whose pictures fill in as it scrolls (1.17.0): drawn in the
      // hidden browser and scrolled to the end, then read again, kept if
      // that found more of them.
      if (onDrawing) onDrawing();
      const drawn = await C.platform.render(finalUrl, { scroll: true });
      const again = drawn && readArticle(drawn.text, drawn.url, comic, siteRule(drawn.url), asPage);
      if (again && again.panels && again.panels.length > got.panels.length) {
        finalUrl = drawn.url;
        html = drawn.text;
        got = again;
      }
    }
    if (got && got.check) throw new SaveError(t("The site asked for a browser check, so Waypage can't save it yet."), true);
    if (got && got.contents) { const d = parse(html, finalUrl); throw new ContentsPage({ ...got.contents, siteTags: pageTags(d, finalUrl), status: pageStatus(d, finalUrl) }); }
    if (!got && comic) throw new SaveError(t("Waypage couldn't find the pictures on this page."));
    if (!got) {
      throw new SaveError(C.platform.canRender
        ? t("Waypage couldn't find the article on this page, even after letting it draw itself.")
        : t("This page builds itself with JavaScript, which Waypage can't save yet."), C.platform.canRender);
    }
    if (got.panels) {
      const { doc, docTitle, headline, next, prev, panels, series, byline } = got;
      const body = doc.implementation.createHTMLDocument("").body;
      for (const src of panels) {
        const img = body.ownerDocument.createElement("img");
        img.setAttribute("src", src);
        img.setAttribute("alt", "");
        body.append(img);
      }
      return {
        url: finalUrl, comic: true, series: series || "",
        title: (headline.trim() || docTitle || siteName(finalUrl)).trim().replace(/\s+/g, " "),
        site: site && site.comic ? site.name : siteName(finalUrl), byline: byline || "", body, base: finalUrl, licence: null,
        lang: (doc.documentElement.getAttribute("lang") || "").trim(), dir: "", next, prev, icon: siteIcon(doc, finalUrl), published: got.published,
      };
    }
    const { doc, docTitle, headline, next, prev, article, series, licence } = got;
    const body = new DOMParser().parseFromString(article.content, "text/html").body;
    return {
      url: finalUrl, series: series || "",
      title: (headline.trim() || article.title || docTitle || siteName(finalUrl)).trim().replace(/\s+/g, " "),
      site: (article.siteName || siteName(finalUrl)).trim(),
      byline: (article.byline || "").trim(),
      body, base: finalUrl, licence: licence || null,
      lang: (doc.documentElement.getAttribute("lang") || article.lang || "").trim(),
      dir: article.dir === "rtl" || textDir(doc, article.textContent) === "rtl" ? "rtl" : "",
      next, prev, icon: siteIcon(doc, finalUrl), cut: cutShort(html, article.textContent), published: got.published,
      siteTags: given ? null : got.siteTags || null,
    };
  }

  // ---- The Wayback Machine (1.15.0) ----

  // The Internet Archive's newest good copy of a page: { url, at } with
  // `at` its time (ms), or null when it has none.
  async function findArchived(url) {
    let res;
    try { res = await C.platform.fetchText("https://archive.org/wayback/available?url=" + encodeURIComponent(url)); }
    catch (e) { throw new SaveError(i18n.t("Couldn't reach the Internet Archive. Try again when you're online."), true); }
    if (res.status >= 400) throw new SaveError(i18n.t("The Internet Archive didn't answer. Try again later."), true);
    let snap = null;
    try { snap = JSON.parse(res.text).archived_snapshots.closest; } catch (e) { snap = null; }
    if (!snap || !snap.available || String(snap.status) !== "200" || !/^\d{14}$/.test(snap.timestamp || "")) return null;
    const t = snap.timestamp;
    const at = Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(8, 10), +t.slice(10, 12), +t.slice(12, 14));
    return { url: "https://web.archive.org/web/" + t + "/" + url, at };
  }
  const isArchive = (url) => /^https?:\/\/web\.archive\.org\/web\//.test(url);
  // The bar the Wayback Machine puts on every page it serves.
  const unWayback = (html) => html.replace(/<!--\s*BEGIN WAYBACK TOOLBAR INSERT\s*-->[\s\S]*?<!--\s*END WAYBACK TOOLBAR INSERT\s*-->/i, "");

  // Lazy loaders keep the real image in data-src, data-srcset or a
  // <picture>'s <source>, with a placeholder in src. Done before Readability,
  // which drops images it thinks are empty.
  // Pictures still showing a stand-in once every known lazy loader is
  // undone (1.17.0): their address is only in the page's scripts, which
  // swap it in as the reader scrolls.
  const STAND_IN = /^data:|^$|transparen|blank|spacer|placeholder|loading|lazy|1x1/i;
  const standIns = (doc) => [...doc.querySelectorAll("body img")].filter((img) => STAND_IN.test(img.getAttribute("src") || "") && !img.getAttribute("srcset")).length;
  const LAZY_URL = /^(https?:)?\/\/[^\s"'<>]+\.(jpe?g|png|gif|webp|avif)(\?[^\s"'<>]*)?$/i;
  function resolveLazyImages(doc, base) {
    doc.querySelectorAll("picture").forEach((pic) => {
      const img = pic.querySelector("img");
      if (!img) return;
      const sets = [...pic.querySelectorAll("source[srcset], source[data-srcset]")]
        .filter((s) => !/avif|jxl/.test(s.getAttribute("type") || ""))
        .map((s) => s.getAttribute("srcset") || s.getAttribute("data-srcset"));
      if (sets.length && !img.getAttribute("srcset")) img.setAttribute("srcset", sets[0]);
    });
    doc.querySelectorAll("img").forEach((img) => {
      for (const a of ["data-src", "data-lazy-src", "data-original", "data-url", "data-hi-res-src"]) {
        const v = img.getAttribute(a);
        if (v && !/^data:/.test(v)) { img.setAttribute("src", v); break; }
      }
      // A loader whose attribute isn't one of those (1.16.0): any data-*
      // holding a picture's address, while src is a blank stand-in.
      if (/^data:|^$|transparen|blank|spacer|placeholder|lazy|loading|1x1/i.test(img.getAttribute("src") || "")) {
        const other = [...img.attributes].find((a) => /^data-/.test(a.name) && LAZY_URL.test(a.value.trim()));
        if (other) img.setAttribute("src", other.value.trim());
      }
      const lazySet = img.getAttribute("data-srcset") || img.getAttribute("data-lazy-srcset");
      if (lazySet) img.setAttribute("srcset", lazySet);
      const src = img.getAttribute("src") || "";
      if ((!src || /^data:/.test(src)) && img.getAttribute("srcset")) {
        const pick = pickWidth(parseSrcset(img.getAttribute("srcset"), base), PREVIEW_WIDTH);
        if (pick) img.setAttribute("src", pick);
      }
    });
  }

  // ---- Rebuilding ----

  // Rebuilds `body` into `out` (a fresh document) from the allowlist.
  // Returns the images and videos found, for saveImages().
  function rebuild(body, base, pageUrl, out) {
    const media = [];
    const pageNoHash = pageUrl.split("#")[0];

    function videoCard(link, thumb, title, site) {
      const fig = out.createElement("figure");
      fig.className = "co-video";
      const a = out.createElement("a");
      a.href = link;
      if (thumb) {
        const img = out.createElement("img");
        img.alt = "";
        media.push({ el: img, preview: thumb, full: null, video: true });
        a.append(img);
      }
      const play = out.createElement("span");
      play.className = "co-play";
      play.setAttribute("aria-hidden", "true");
      a.append(play);
      const cap = out.createElement("figcaption");
      const t = out.createElement("span");
      t.className = "co-video-title";
      t.textContent = (title || "Video") + " · " + site;
      const note = out.createElement("span");
      note.className = "co-video-note";
      note.setAttribute("data-site", site);
      note.textContent = "Plays when you're back online";
      cap.append(t, note);
      fig.append(a, cap);
      return fig;
    }

    function video(node) {
      const tag = node.localName;
      const fig = node.closest("figure");
      const caption = fig && fig.querySelector("figcaption");
      const named = node.getAttribute("title") || node.getAttribute("aria-label") || (caption && caption.textContent.trim());
      const src = absolute(node.getAttribute("src") || node.getAttribute("data-src") || "", base) || "";
      if (tag === "iframe") {
        const yt = youtubeId(src);
        if (yt) return videoCard("https://www.youtube.com/watch?v=" + yt, "https://i.ytimg.com/vi/" + yt + "/hqdefault.jpg", named, "YouTube");
        const vm = vimeoId(src);
        if (vm) return videoCard("https://vimeo.com/" + vm, null, named, "Vimeo");
        return null;
      }
      if (tag === "video") {
        const source = node.querySelector("source[src]");
        const link = node.getAttribute("data-co-link") || src || (source && absolute(source.getAttribute("src"), base)) || pageUrl;
        const poster = absolute(node.getAttribute("poster") || "", base);
        return videoCard(link, poster && /^https?:/.test(poster) ? poster : null, named, node.getAttribute("data-co-site") || siteName(link));
      }
      return null;
    }

    function image(node) {
      const src = absolute(node.getAttribute("src") || "", base);
      if (!src || !/^https?:/.test(src)) return null;
      if (isTrackingPixel(node.getAttribute("width"), node.getAttribute("height"), src)) return null;
      const set = parseSrcset(node.getAttribute("srcset"), base);
      const preview = node.getAttribute("data-co-preview") || pickWidth(set, PREVIEW_WIDTH) || src;
      const full = node.getAttribute("data-co-full") || pickWidth(set, 1600) || src;
      const img = out.createElement("img");
      for (const a of ATTRS.img) {
        const v = node.getAttribute(a);
        if (v != null && (a === "alt" || /^\d+$/.test(v))) img.setAttribute(a, v);
      }
      const credit = node.getAttribute("data-co-credit");
      if (credit) img.setAttribute("data-credit", credit);
      media.push({ el: img, preview, full });
      return img;
    }

    function walk(from, to) {
      for (const node of [...from.childNodes]) {
        if (node.nodeType === 3) { to.append(out.createTextNode(node.data)); continue; }
        if (node.nodeType !== 1) continue;
        let tag = node.localName;
        if (tag === "iframe" || tag === "video") { const card = video(node); if (card) to.append(card); continue; }
        if (tag === "img") { const img = image(node); if (img) to.append(img); continue; }
        if (tag === "picture") { const img = node.querySelector("img"); if (img) { const i = image(img); if (i) to.append(i); } continue; }
        if (DROP.has(tag)) continue;
        if (/display:\s*none|visibility:\s*hidden/i.test(node.getAttribute("style") || "") || node.hasAttribute("hidden")) continue;
        if (tag === "h1") tag = "h2";
        if (!KEEP.has(tag)) { walk(node, to); continue; }
        const el = out.createElement(tag);
        for (const a of GLOBAL_ATTRS.concat(ATTRS[tag] || [])) {
          const v = node.getAttribute(a);
          if (v == null || a === "href") continue;
          el.setAttribute(a, v);
        }
        const cls = (node.getAttribute("class") || "").split(/\s+/).filter((c) => THREAD_CLASS.test(c));
        if (cls.length) el.className = cls.join(" ");
        if (tag === "a") {
          const raw = node.getAttribute("href") || "";
          const abs = raw.startsWith("#") ? null : absolute(raw, base);
          if (raw.startsWith("#")) el.setAttribute("href", raw);
          else if (abs && abs.split("#")[0] === pageNoHash && abs.includes("#")) el.setAttribute("href", "#" + abs.split("#")[1]);
          else if (abs && /^(https?|mailto):/.test(abs)) el.setAttribute("href", abs);
        }
        walk(node, el);
        // A figure around an embed: the video card is the figure, and its
        // caption already became the card's title.
        const card = tag === "figure" && el.querySelector(".co-video");
        to.append(card || el);
      }
    }

    const root = out.createElement("div");
    root.className = "co-body";
    walk(body, root);
    // A credit goes under the image's caption; one outside a figure stays
    // on the image, for the image viewer.
    root.querySelectorAll("figure:not(.co-video) img[data-credit]").forEach((img) => {
      const fig = img.closest("figure");
      if (fig.querySelector(".co-credit")) { img.removeAttribute("data-credit"); return; }
      let cap = fig.querySelector("figcaption");
      if (!cap) { cap = out.createElement("figcaption"); fig.append(cap); }
      const line = out.createElement("small");
      line.className = "co-credit";
      line.textContent = img.getAttribute("data-credit");
      cap.append(line);
      img.removeAttribute("data-credit");
    });
    // Wrappers left empty once their media or chrome is gone.
    root.querySelectorAll("p, div, span:not(.co-play), section, figure, li").forEach((n) => {
      if (!n.textContent.trim() && !n.querySelector("img, figure, br, hr, table")) n.remove();
    });
    return { root, media };
  }

  // A saved page coming back in (an exported file, 0.18.0): the article
  // part of its body, rebuilt from the same allowlist plus the few classes
  // and attributes Waypage itself writes. Images keep only a data: picture
  // or an https link; anything else a hand-edited file carries is dropped.
  // Resolves to { root, images } with the data: pictures to write out.
  const CO_CLASS = /^co-(body|comic|video|play|video-title|video-note|credit|missing|thread|comment|accepted|replies|who)$/;
  const DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;
  function cleanSaved(body, out) {
    const images = [];
    const https = (v) => (/^https:\/\//i.test(v || "") ? v : null);
    function walk(from, to) {
      for (const node of [...from.childNodes]) {
        if (node.nodeType === 3) { to.append(out.createTextNode(node.data)); continue; }
        if (node.nodeType !== 1) continue;
        let tag = node.localName;
        if (DROP.has(tag)) continue;
        if (tag === "h1") tag = "h2";
        if (!KEEP.has(tag)) { walk(node, to); continue; }
        const el = out.createElement(tag);
        for (const a of GLOBAL_ATTRS.concat(ATTRS[tag] || [])) {
          const v = node.getAttribute(a);
          if (v != null && a !== "href") el.setAttribute(a, v);
        }
        const cls = (node.getAttribute("class") || "").split(/\s+/).filter((c) => CO_CLASS.test(c));
        if (cls.length) el.className = cls.join(" ");
        if (tag === "a") {
          const h = node.getAttribute("href") || "";
          if (h.startsWith("#") || /^(https?|mailto):/i.test(h)) el.setAttribute("href", h);
        }
        // A book's own contents (files.js, 1.27.2).
        if (/^[1-3]$/.test(node.getAttribute("data-toc") || "")) {
          el.setAttribute("data-toc", node.getAttribute("data-toc"));
          el.setAttribute("data-toc-t", (node.getAttribute("data-toc-t") || "").slice(0, 200));
        }
        if (tag === "span" && node.hasAttribute("data-site")) el.setAttribute("data-site", node.getAttribute("data-site"));
        if (tag === "span" && cls.includes("co-play")) el.setAttribute("aria-hidden", "true");
        if (tag === "img") {
          const src = node.getAttribute("src") || "";
          for (const a of ["data-full", "data-preview", "data-thumb"]) if (https(node.getAttribute(a))) el.setAttribute(a, node.getAttribute(a));
          if (node.hasAttribute("data-credit")) el.setAttribute("data-credit", node.getAttribute("data-credit"));
          if (DATA_IMAGE.test(src)) images.push({ el, data: src });
          else if (https(src)) el.setAttribute("src", src);
          else if (!el.hasAttribute("data-full") && !el.hasAttribute("data-thumb")) continue;
          else el.className = "co-missing";
        }
        walk(node, el);
        to.append(el);
      }
    }
    body.querySelectorAll(".co-head, .co-licence, .co-next").forEach((n) => n.remove());
    const root = out.createElement("div");
    root.className = "co-body";
    walk(body.querySelector(".co-body") || body, root);
    return { root, images };
  }

  // ---- Media ----

  // Downloads one image into the page's directory; a preview much wider
  // than the screen needs is redrawn smaller (store.shrink). Resolves to
  // { rel, bytes } of the file kept.
  // A full image is made smaller too (1.18.0), unless that's turned off.
  // A site whose picture hosts refuse a Referer (comix.to) gets none.
  async function keep(id, rel, url, mode, page) {
    const rule = siteRule(page);
    const size = await C.store.download(id, rel, url, rule && rule.noReferer ? null : page);
    if (mode !== "full") return C.store.shrink(id, rel, size, PREVIEW_WIDTH);
    return compress ? C.store.squeeze(id, rel, size, FULL_WIDTH) : { rel, bytes: size };
  }

  // The site's icon beside the page, for a card with no picture of its
  // own; its link when it can't be kept (or in a browser).
  async function keepIcon(id, url, page) {
    if (!url) return { icon: null, bytes: 0 };
    if (!C.platform.native) return { icon: url, bytes: 0 };
    try {
      const m = url.split(/[?#]/)[0].match(/\.(png|ico|svg|jpe?g|gif|webp)$/i);
      const rel = "icon." + (m ? m[1].toLowerCase().replace("jpeg", "jpg") : "png");
      return { icon: rel, bytes: await C.store.download(id, rel, url, page) };
    } catch (e) { return { icon: url, bytes: 0 }; }
  }

  // A collection's cover, kept small beside the pages in _covers/; its
  // link in a browser or when it can't be fetched. Resolves to what
  // goes on the collection's entries: a file name there, or the link.
  async function keepCover(url, page) {
    if (!C.platform.native) return url;
    try {
      const rel = "c" + newId() + "." + extOf(url);
      const size = await C.store.download("_covers", rel, url, page);
      return (await C.store.shrink("_covers", rel, size, PREVIEW_WIDTH)).rel;
    } catch (e) { return url; }
  }

  // Downloads previews (or full images, or nothing, per the image setting)
  // into images/ beside page.html. A failed one keeps its link and is
  // counted as missing; the reader shows a placeholder for it offline.
  async function saveImages(id, media, mode, onProgress, page) {
    let done = 0, missing = 0, bytes = 0, thumb = null;
    const total = media.length;
    const queue = media.map((m, i) => ({ ...m, i }));
    const native = C.platform.native;

    async function one(m) {
      const url = mode === "full" && m.full ? m.full : m.preview;
      const fallback = m.full || url;
      if (!m.video) m.el.setAttribute("data-full", fallback);
      // A video's picture keeps its address too, so another device (sync)
      // can fetch it again (0.30.0).
      else m.el.setAttribute("data-thumb", url);
      if (!native) { m.el.setAttribute("src", url); return; }
      if (mode === "links") { m.el.setAttribute("data-full", fallback); m.el.className = "co-missing"; return; }
      const rel = "images/" + m.i + "." + extOf(url);
      try {
        const got = await keep(id, rel, url, mode, page);
        bytes += got.bytes;
        m.el.setAttribute("src", got.rel);
        if (!thumb && !m.video) thumb = got.rel;
      } catch (e) {
        missing++;
        m.el.setAttribute("data-full", fallback);
        m.el.setAttribute("data-preview", url);
        m.el.className = "co-missing";
      }
    }

    async function worker() {
      while (queue.length) {
        await one(queue.shift());
        done++;
        if (onProgress) onProgress(done, total);
      }
    }
    await Promise.all([1, 2, 3, 4].map(worker));
    if (!native) thumb = (media.find((m) => !m.video) || {}).preview || null;
    return { bytes, missing, thumb, total };
  }

  // ---- The page file ----

  function formatDate(ts) {
    return new Date(ts).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }

  function savedPageHtml(meta, root, out) {
    const head = out.createElement("header");
    head.className = "co-head";
    const line = out.createElement("p");
    line.className = "co-meta";
    // A file copied into a clip (1.45.8) says only when it came, like
    // any clip; one read from outside says what kind of file it is.
    // A page read without saving it has no saved date: only its site.
    const on = meta.savedAt ? formatDate(meta.savedAt) : "";
    line.textContent = meta.file && !meta.link ? "Saved " + on
      : [meta.site, on && (meta.file ? "added " : "saved ") + on].filter(Boolean).join(" · ");
    const h1 = out.createElement("h1");
    h1.textContent = meta.title;
    head.append(line, h1);
    if (meta.byline) {
      const by = out.createElement("p");
      by.className = "co-byline";
      by.textContent = meta.byline;
      head.append(by);
    }
    const foot = out.createElement("footer");
    foot.className = "co-licence";
    // A file of your own (0.31.0) has no address to go back to.
    if (meta.file && meta.link && !(meta.audio && !meta.audio.overlay && !meta.audio.voiced)) foot.append("Opened from " + meta.file.name + (on ? " on " + on : "") + ".");
    const link = out.createElement("a");
    link.href = meta.url;
    link.textContent = "Read the original";
    if (!meta.file) foot.append(meta.licence === "wikipedia"
      ? "Text from Wikipedia, CC BY-SA 4.0, by Wikipedia contributors. "
      : meta.licence === "stackexchange" ? "Text from " + meta.site + ", CC BY-SA, by the people named above." + (on ? " Saved on " + on + ". " : " ")
      : meta.archived ? "Saved from the Internet Archive's copy of " + meta.site + " from " + formatDate(meta.archived) + ". "
        : on ? "Saved from " + meta.site + " on " + on + ". " : "From " + meta.site + ". ", link);
    const doc = out.implementation.createHTMLDocument(meta.title);
    if (meta.lang) doc.documentElement.lang = meta.lang;
    if (meta.dir) doc.documentElement.dir = meta.dir;
    doc.body.append(head, root);
    // Where a paywalled article stops, so the end of the teaser doesn't
    // read as the end of the story (1.7.0).
    if (meta.cut) {
      const cut = out.createElement("aside");
      cut.className = "co-cut";
      const more = out.createElement("a");
      more.href = meta.url;
      more.textContent = "Read the rest on " + meta.site;
      cut.append("This may be only the start. The site keeps the rest for subscribers or signed-in readers, and Waypage saves pages signed out. ", more);
      doc.body.append(cut);
    }
    if (foot.childNodes.length) doc.body.append(foot);
    return "<!doctype html>\n" + doc.documentElement.outerHTML;
  }

  // A page's words with a line break after each block, for search: the
  // article only, without the header and licence lines savedPageHtml adds.
  const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, figcaption, blockquote, pre, td, th, dt, dd, div, section, article";
  function plainText(root) {
    const copy = root.cloneNode(true);
    copy.querySelectorAll(".co-head, .co-licence, .co-next, .co-credit, script, style").forEach((n) => n.remove());
    copy.querySelectorAll(BLOCKS).forEach((n) => n.append("\n"));
    return copy.textContent.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
  }

  // Edit clips (1.22.0): each match of `re` (global) in the clip's text
  // becomes rep(match), "" removing it, even across bold or links inside
  // one paragraph, and in link addresses. The app's own lines (header,
  // licence, next) stay as they are, and a paragraph left with nothing in
  // it goes. Resolves to
  // the number changed; `samples` collects a few, before and after.
  const LEAVES = "p, li, h1, h2, h3, h4, h5, h6, figcaption, blockquote, pre, td, th, dt, dd, caption, summary";
  const OURS = ".co-head, .co-licence, .co-next, .co-credit, script, style";
  function replaceText(body, re, rep, samples) {
    const doc = body.ownerDocument;
    // Link addresses (a clip full of links to one site): a match in one
    // rewrites the address, or with nothing to put instead the link goes
    // and its words stay.
    let count = 0;
    for (const a of [...body.querySelectorAll("a[href]")]) {
      if (a.closest(OURS)) continue;
      const href = a.getAttribute("href");
      re.lastIndex = 0;
      const found = [...href.matchAll(re)].filter((m) => m[0]);
      if (!found.length) continue;
      const put = found.map((m) => rep(m));
      if (samples && samples.length < 5) {
        const m = found[0], words = a.textContent.replace(/\s+/g, " ").trim().slice(0, 40);
        samples.push({ before: (words ? words + " → " : "") + href.slice(Math.max(0, m.index - 30), m.index), found: m[0], put: put[0], after: href.slice(m.index + m[0].length).slice(0, 30) });
      }
      count += found.length;
      if (put.every((x) => !x)) { a.replaceWith(...a.childNodes); continue; }
      let at = 0, out = "";
      found.forEach((m, k) => { out += href.slice(at, m.index) + put[k]; at = m.index + m[0].length; });
      a.setAttribute("href", out + href.slice(at));
    }
    const units = new Map();
    const walk = doc.createTreeWalker(body, 4);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.data || n.parentElement.closest(OURS)) continue;
      const key = n.parentElement.closest(LEAVES) || n;
      if (!units.has(key)) units.set(key, []);
      units.get(key).push(n);
    }
    for (const [key, nodes] of units) {
      const lens = nodes.map((n) => n.data.length);
      const starts = [];
      lens.reduce((at, len, i) => { starts[i] = at; return at + len; }, 0);
      const text = nodes.map((n) => n.data).join("");
      re.lastIndex = 0;
      const found = [...text.matchAll(re)].filter((m) => m[0]);
      if (!found.length) continue;
      const spot = (pos, end) => {
        const i = nodes.findIndex((n, k) => (end ? pos > starts[k] && pos <= starts[k] + lens[k] : pos >= starts[k] && pos < starts[k] + lens[k]));
        return [nodes[i], pos - starts[i]];
      };
      for (const m of found.reverse()) {
        const put = rep(m);
        if (samples && samples.length < 5) {
          const from = Math.max(0, m.index - 40), to = Math.min(text.length, m.index + m[0].length + 40);
          samples.push({ before: (from ? "…" : "") + text.slice(from, m.index), found: m[0], put, after: text.slice(m.index + m[0].length, to) + (to < text.length ? "…" : "") });
        }
        const r = doc.createRange();
        r.setStart(...spot(m.index, false));
        r.setEnd(...spot(m.index + m[0].length, true));
        r.deleteContents();
        if (put) r.insertNode(doc.createTextNode(put));
        count++;
      }
      if (key.nodeType === 1 && key !== body && !key.textContent.trim() && !key.querySelector("img, picture, video, iframe, svg, math, table")) key.remove();
    }
    return count;
  }

  // ---- Saving ----

  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  // Saves `url`; onProgress({ stage, done, total }) reports drawing a
  // script-built page (once a try: a comix.to chapter can be drawn twice),
  // then images as they land. Resolves to the page's meta, which the library index lists.
  // `kind` "comic" saves the page's pictures as an image chapter instead
  // of reading an article out of it; chosen, or found by readArticle (1.49.0).
  // `archived` ({ url, at }, from findArchived): the page is read from
  // the Wayback Machine's copy, and keeps its own address.
  async function save(url, { mode = "previews", kind = "article", asPage = false, onProgress, id: keepId, archived, given } = {}) {
    // A site's comic pages are saved as comics, with their full pictures,
    // whatever was picked.
    const rule = siteRule(url);
    if (kind !== "comic" && rule && rule.comic && rule.comic(url)) { kind = "comic"; mode = "full"; }
    const wiki = kind !== "comic" && !archived && wikipediaPage(url);
    if (onProgress) onProgress({ stage: "text" });
    let letter = null;
    if (given && given.mail) {
      const d = new DOMParser().parseFromString(given.html, "text/html");
      letter = mailRule(given.from, given.title, d.body);
      if (letter) tidyMail(d.body, letter);
      else stripMail(d.body);
      given = { ...given, html: "<!doctype html>\n" + d.documentElement.outerHTML };
    }
    const got = wiki ? await fromWikipedia(wiki) : await fromAnyPage(archived ? archived.url : url, () => onProgress && onProgress({ stage: "drawing" }), kind === "comic", asPage, archived ? null : given);
    // A newsletter's email (1.43.0) is named by its subject and sender.
    if (given && given.title) got.title = given.title;
    if (given && given.site) got.site = given.site;
    if (given && given.mail) tidyMail(got.body, letter);
    if (letter) Object.assign(got, { site: letter.name, byline: letter.byline });
    if (archived) {
      if (!got.site || got.site === "web.archive.org") got.site = siteName(url);
      got.url = url;
      got.next = got.prev = "";
    }
    if (got.comic && kind !== "comic") mode = "full";
    const out = document.implementation.createHTMLDocument("");
    const { root, media } = rebuild(got.body, got.base, got.url, out);
    if (got.comic) root.classList.add("co-comic");
    else if (!root.textContent.trim()) throw new SaveError(t("Nothing readable was found on this page."));
    // The page's own headline, when the article kept it, would sit under the
    // one savedPageHtml writes.
    const norm = (t) => t.replace(/\s+/g, " ").trim().toLowerCase();
    const first = root.querySelector("h2, h3");
    if (first && norm(first.textContent) === norm(got.title) && norm(root.textContent).startsWith(norm(first.textContent))) first.remove();

    const id = keepId || newId();
    const meta = {
      id, url: got.url, title: got.title, site: got.site, byline: got.byline,
      licence: got.licence, savedAt: Date.now(), minutes: readingMinutes(root.textContent),
      lang: wiki ? wiki.host.split(".")[0] : got.lang || "", dir: got.dir || "", mode: C.platform.native ? mode : "links",
      next: got.next || "", prev: got.prev || "",
    };
    if (got.series) meta.series = got.series;
    if (got.siteTags && !letter) meta.siteTags = got.siteTags;
    if (got.cut) meta.cut = true;
    if (got.published) meta.published = got.published;
    if (archived) meta.archived = archived.at;
    if (got.comic) Object.assign(meta, { comic: true, minutes: Math.max(1, Math.round(media.length / 10)) });
    if (onProgress) onProgress({ stage: "images", done: 0, total: media.length });
    const res = await saveImages(id, media, mode, (done, total) => onProgress && onProgress({ stage: "images", done, total }), got.url);
    // imageBytes (0.27.11) splits a page's size into its pictures and the rest.
    Object.assign(meta, { images: res.total, missing: res.missing, thumb: res.thumb, imageBytes: res.bytes });
    if (mode === "full" && compress) meta.squeezed = 1;
    const icon = await keepIcon(id, got.icon || new URL("/favicon.ico", got.url).href, got.url);
    if (icon.icon) meta.icon = icon.icon;
    const html = savedPageHtml(meta, root, out);
    try {
      meta.bytes = res.bytes + icon.bytes + await C.store.writePage(id, html, meta);
      const text = plainText(root);
      await C.store.writeText(id, text);
      meta.bytes += C.store.bytesOf(text);
    } catch (e) {
      await C.store.removePage(id);
      throw new SaveError(t("Couldn't write the clip to the phone. Free some space and try again."));
    }
    return meta;
  }

  // Tries the previews that didn't download when the page was saved again,
  // into the same page directory. Pages saved before 0.6.0 didn't keep the preview's
  // address, so those use the full image's (a Wikimedia one is narrowed to
  // the preview width). Resolves to { got, missing, bytes, thumb }.
  async function retryMissing(meta, onProgress) {
    const html = await C.store.readPage(meta.id);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const imgs = [...doc.querySelectorAll("img.co-missing")];
    let got = 0, bytes = 0, done = 0, thumb = meta.thumb || null;
    const stamp = Date.now().toString(36);
    for (const [i, img] of imgs.entries()) {
      const full = img.getAttribute("data-full") || "";
      let url = img.getAttribute("data-preview") || full || img.getAttribute("data-thumb") || "";
      if (!img.hasAttribute("data-preview") && /upload\.wikimedia\.org\/.*\/thumb\//.test(full)) url = wikimediaThumb(full, WIKI_PREVIEW, 0);
      if (!/^https?:/.test(url)) continue;
      const rel = "images/r" + stamp + "-" + i + "." + extOf(url);
      try {
        const kept = await keep(meta.id, rel, url, meta.mode, meta.url);
        bytes += kept.bytes;
        img.setAttribute("src", kept.rel);
        img.removeAttribute("class");
        img.removeAttribute("data-preview");
        if (!thumb && !img.closest(".co-video")) thumb = kept.rel;
        got++;
      } catch (e) { /* still missing */ }
      if (onProgress) onProgress(++done, imgs.length);
    }
    const missing = doc.querySelectorAll("img.co-missing").length;
    if (got) {
      const out = { ...meta, missing, thumb };
      await C.store.writePage(meta.id, "<!doctype html>\n" + doc.documentElement.outerHTML, out);
    }
    return { got, missing, bytes, thumb };
  }

  // Swaps every image on a saved page for its full-size one ("Save full
  // images" in ⋯), deleting the preview each replaces. One that can't be
  // fetched keeps its preview. Resolves to { got, failed, bytes } where
  // bytes is the change in the page's size.
  async function saveFullImages(meta, onProgress) {
    const html = await C.store.readPage(meta.id);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const imgs = [...doc.querySelectorAll("img[data-full]")].filter((img) => !img.closest(".co-video") && /^https?:/.test(img.getAttribute("data-full")));
    let got = 0, failed = 0, bytes = 0, done = 0;
    const stamp = Date.now().toString(36);
    for (const [i, img] of imgs.entries()) {
      const url = img.getAttribute("data-full");
      const rel = "images/f" + stamp + "-" + i + "." + extOf(url);
      try {
        const kept = await keep(meta.id, rel, url, "full", meta.url);
        bytes += kept.bytes;
        // The library card keeps its small preview.
        const old = img.getAttribute("src") || "";
        if (/^images\//.test(old) && old !== meta.thumb) bytes -= await C.store.removeFile(meta.id, old);
        img.setAttribute("src", kept.rel);
        img.removeAttribute("class");
        img.removeAttribute("data-preview");
        got++;
      } catch (e) { failed++; }
      if (onProgress) onProgress(++done, imgs.length);
    }
    const out = { ...meta, mode: "full", missing: doc.querySelectorAll("img.co-missing").length, ...(compress ? { squeezed: 1 } : {}) };
    await C.store.writePage(meta.id, "<!doctype html>\n" + doc.documentElement.outerHTML, out);
    return { got, failed, bytes, missing: out.missing };
  }

  // A saved clip's full pictures made smaller where they're kept (1.18.0),
  // for Storage's Make pictures smaller. Resolves to { bytes } with
  // bytes the change in the clip's size (zero or less).
  async function compressPictures(meta, onProgress) {
    const html = await C.store.readPage(meta.id);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const imgs = [...doc.querySelectorAll("img[src^='images/']")];
    let bytes = 0, changed = false;
    for (const [i, img] of imgs.entries()) {
      const src = img.getAttribute("src");
      const was = await C.store.sizeOf(meta.id, src);
      // The card's picture is its own file; it stays as it is. One made
      // smaller already (its name ends "s.") isn't drawn again, which
      // would only blur it.
      if (src !== meta.thumb && !/s\.(webp|jpg|png)$/.test(src) && was > 60 * 1024) {
        const got = await C.store.squeeze(meta.id, src, was, FULL_WIDTH);
        if (got.rel !== src) { img.setAttribute("src", got.rel); bytes += got.bytes - was; changed = true; }
      }
      if (onProgress) onProgress(i + 1, imgs.length);
    }
    if (changed) await C.store.writePage(meta.id, "<!doctype html>\n" + doc.documentElement.outerHTML, meta);
    return { bytes };
  }

  // A saved page's pictures kept another way (0.30.2): as previews, full
  // size or links. Full fetches every full image; previews shrink the
  // full ones already here and fetch any that aren't; links deletes the
  // files (the library card keeps its picture). Resolves to { mode,
  // missing, bytes, failed } with bytes the change in the page's size.
  async function setPictures(meta, mode, onProgress) {
    let failed = 0, bytes = 0;
    if (mode === "full") {
      ({ failed, bytes } = await saveFullImages(meta, onProgress));
    } else {
      const html = await C.store.readPage(meta.id);
      const doc = new DOMParser().parseFromString(html, "text/html");
      const imgs = [...doc.querySelectorAll("img")];
      for (const [i, img] of imgs.entries()) {
        const src = img.getAttribute("src") || "";
        if (!/^images\//.test(src)) continue;
        if (mode === "links") {
          if (!/^https?:/.test(img.getAttribute("data-full") || img.getAttribute("data-thumb") || "")) continue;
          if (src !== meta.thumb) bytes -= await C.store.removeFile(meta.id, src);
          img.removeAttribute("src");
          img.className = "co-missing";
        } else {
          const was = await C.store.sizeOf(meta.id, src);
          const got = await C.store.shrink(meta.id, src, Infinity, PREVIEW_WIDTH);
          if (got.rel !== src) { img.setAttribute("src", got.rel); bytes += got.bytes - was; }
        }
        if (onProgress) onProgress(i + 1, imgs.length);
      }
      const missing = mode === "links" ? 0 : doc.querySelectorAll("img.co-missing").length;
      await C.store.writePage(meta.id, "<!doctype html>\n" + doc.documentElement.outerHTML, { ...meta, mode, missing });
      // Pictures that were links come down as previews.
      if (mode === "previews" && missing) {
        const res = await retryMissing({ ...meta, mode, missing }, onProgress);
        failed = res.missing;
        bytes += res.bytes;
      }
    }
    const doc = new DOMParser().parseFromString(await C.store.readPage(meta.id), "text/html");
    const first = doc.querySelector("img[src^='images/']");
    const thumb = meta.thumb && (await C.store.sizeOf(meta.id, meta.thumb)) ? meta.thumb : first ? first.getAttribute("src") : null;
    return { mode, missing: mode === "links" ? 0 : doc.querySelectorAll("img.co-missing").length, bytes, failed, thumb };
  }

  // A page's next (or with `back`, previous) link, read from the original:
  // for pages saved before 0.10.0, which kept no next link, or 0.20.0,
  // which kept no previous one. "" when it has none.
  async function findNext(url, back) {
    const site = siteRule(url);
    const res = await get(site && site.fetch ? site.fetch(url) : url, site && site.headers);
    const at = res.url || url;
    const doc = parse(res.text, at);
    const own = site && site.chapter ? site.chapter(doc, at, res.text) : null;
    const pick = own && (back ? own.prev : own.next);
    return pick !== undefined && pick !== null ? pick : nextLink(doc, at, back);
  }

  // The original page's HTML as the site serves it, as a file to hand
  // over when a site saves badly ("Send page source" in ⋯).
  async function pageSource(url) {
    const site = siteRule(url);
    const res = await get(site && site.fetch ? site.fetch(url) : url, site && site.headers);
    const name = (siteName(res.url || url) + new URL(res.url || url).pathname).replace(/[^a-z0-9.]+/gi, "-").replace(/^-+|-+$/g, "").slice(0, 80) + ".source.html";
    return { name, html: "<!-- " + (res.url || url).replace(/--/g, "%2D%2D") + " -->\n" + res.text };
  }

  // A post read without saving it (0.28.1): the same reading copy, with
  // its pictures left as links and nothing written to the phone.
  async function preview(url) {
    const wiki = wikipediaPage(url);
    const got = wiki ? await fromWikipedia(wiki) : await fromAnyPage(url, () => {}, false, false);
    const out = document.implementation.createHTMLDocument("");
    const { root, media } = rebuild(got.body, got.base, got.url, out);
    if (!root.textContent.trim()) throw new SaveError(t("Nothing readable was found on this page."));
    const norm = (t) => t.replace(/\s+/g, " ").trim().toLowerCase();
    const first = root.querySelector("h2, h3");
    if (first && norm(first.textContent) === norm(got.title) && norm(root.textContent).startsWith(norm(first.textContent))) first.remove();
    const meta = {
      id: "preview:" + newId(), preview: true, url: got.url, title: got.title, site: got.site, byline: got.byline,
      licence: got.licence, minutes: readingMinutes(root.textContent),
      lang: wiki ? wiki.host.split(".")[0] : got.lang || "", dir: got.dir || "", mode: "links", next: "", prev: "",
    };
    await saveImages(meta.id, media, "links", null, got.url);
    return { meta, html: savedPageHtml(meta, root, out) };
  }

  C.save = {
    get compress() { return compress; }, set compress(v) { compress = v !== false; }, compressPictures,
    pageSource, preview, rebuild,
    save, COMIX_WALK, COMIX_MARK, PAGER_WALK, pagerOf, findArchived, unWayback, tidyMail, mailRule, formatDate, publishedAt, SaveError, ContentsPage, cutShort, findChapters, pageImage, siteIcon, keepCover, siteRule, removeHidden, scriptJson, chapterNumber, pickChapters, comicGroup, isPanel, retryMissing, saveFullImages, setPictures, findNext, creditLine, cleanSaved, savedPageHtml, newId, textDir, isNextText, isPrevText, plainText, replaceText,
    wikipediaPage, wikimediaThumb, parseSrcset, pickWidth, youtubeId, vimeoId, extOf, isTrackingPixel, readingMinutes, WORDS_PER_MINUTE, siteName,
  };
})();
