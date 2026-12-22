// Waypage: PDFs (0.32.0). A PDF is read by pdf.js, but never in the app's
// own page: a script there could reach the Capacitor plugins and every
// saved clip. So pdf.js runs in an iframe with `sandbox="allow-scripts"`
// and no `allow-same-origin`, which gives it an opaque origin of its own,
// behind a CSP that lets it load nothing from the network. The app hands
// it the library's text and the file's bytes by postMessage; the frame
// makes blob: URLs of its own for the library and its worker, since a
// module or worker can't be loaded across origins (ARCHITECTURE.md, Traps).
//
// What comes back is the PDF's words, laid out as paragraphs, so a PDF
// reads like any other clip: themes, type, search, read aloud, where you
// were. A PDF with no words in it (a scan, a comic) comes back as its
// pages drawn as pictures instead.
(function () {
  const C = window.Waypage;
  const LIB = "src/vendor/pdf.min.mjs";
  const WORKER = "src/vendor/pdf.worker.min.mjs";
  const CSP = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; worker-src blob:; " +
    "connect-src blob: data:; img-src blob: data:; style-src 'unsafe-inline'";

  // Everything below runs inside the sandbox, as text, so it can't be
  // reached from the app's page and can't reach back except by message.
  const BOOT = String.raw`
const post = (m, t) => parent.postMessage(m, "*", t || []);
let busy = false;
// A PDF kept open to draw its pages as they're reached (1.1.0). The
// sandbox stays up between PDFs (1.2.4): the library is imported once,
// and "open" lets go of the one before. A page's size is asked of the
// library page by page, so the first few come with the answer and the
// rest follow in batches ("more"), for the reader to fix its slots.
let held = null, queue = Promise.resolve(), opened = 0;
const FIRST = 16, BATCH = 16;
// A big linked PDF is read by ranges (1.35.0): pdf.js asks for the
// stretches it needs, the app reads them from the file and sends them
// back, so the whole file is never in memory. Not queued, since the open
// that's waiting on them is.
let ranges = null;
addEventListener("message", async (e) => {
  const job = e.data;
  if (!job) return;
  if (job.kind === "range") {
    if (ranges && ranges.tid === job.tid) ranges.transport.onDataRange(job.begin, new Uint8Array(job.bytes));
    return;
  }
  if (job.kind === "open" || job.kind === "draw" || job.kind === "close" || job.kind === "outline" || job.kind === "text" || job.kind === "ink") {
    queue = queue.then(async () => {
      try {
        if (job.kind === "close") {
          if (held) { const h = held; held = null; await h.destroy().catch(() => {}); }
          post({ id: job.id, closed: true });
        } else if (job.kind === "open") {
          if (held) { const h = held; held = null; h.destroy().catch(() => {}); }
          const doc = await load(job);
          held = doc;
          const mine = ++opened;
          const count = Math.min(doc.numPages, 2000);
          const sizeOf = async (n) => { const v = (await doc.getPage(n)).getViewport({ scale: 1 }); return [Math.round(v.width), Math.round(v.height)]; };
          const sizes = [];
          for (let n = 1; n <= Math.min(count, FIRST); n++) sizes.push(await sizeOf(n));
          post({ id: job.id, pages: doc.numPages, sizes, count });
          // The rest, between the page draws asked for meanwhile.
          (async () => {
            for (let from = FIRST; from < count && held === doc && opened === mine; from += BATCH) {
              const more = [];
              for (let n = from + 1; n <= Math.min(count, from + BATCH) && held === doc; n++) more.push(await sizeOf(n));
              if (held === doc) post({ id: job.id, more, from });
              await new Promise((go) => setTimeout(go, 0));
            }
          })().catch(() => {});
        } else if (job.kind === "outline") {
          if (!held) throw new Error("No PDF open");
          // Not waited for: a long one mustn't hold up the pages' drawing.
          outlineOf(held).catch(() => []).then((outline) => post({ id: job.id, outline }));
        } else if (job.kind === "text") {
          if (!held) throw new Error("No PDF open");
          post({ id: job.id, n: job.n, items: await textOf(held, job.n) });
        } else if (job.kind === "ink") {
          if (!held) throw new Error("No PDF open");
          const bytes = await inkOf(held, job.pages);
          post({ id: job.id, bytes: bytes.buffer }, [bytes.buffer]);
        } else {
          if (!held) throw new Error("No PDF open");
          const bytes = await drawOne(held, job.n, job.width);
          post({ id: job.id, n: job.n, bytes: bytes.buffer }, [bytes.buffer]);
        }
      } catch (err) { post({ id: job.id, error: String((err && err.message) || err) }); }
    });
    return;
  }
  if (job.kind !== "read" || busy) return;
  busy = true;
  try { post(await read(job)); }
  catch (err) { post({ error: String((err && err.message) || err) }); }
  busy = false;
});

// The library and its worker are made once and kept: a document's
// destroy() would otherwise take the worker with it, and the next
// document would start one again.
let libOnce = null, libWorker = null;
async function load(job) {
  const url = (text, type) => URL.createObjectURL(new Blob([text], { type }));
  if (!libOnce) {
    libOnce = import(url(job.lib, "text/javascript")).then((lib) => { lib.GlobalWorkerOptions.workerSrc = url(job.worker, "text/javascript"); return lib; });
    libOnce.catch(() => { libOnce = null; });
  }
  const lib = await libOnce;
  if (!libWorker || libWorker.destroyed) libWorker = new lib.PDFWorker();
  let range = null;
  if (job.length) {
    const transport = new lib.PDFDataRangeTransport(job.length, new Uint8Array(job.first));
    transport.requestDataRange = (begin, end) => post({ range: true, tid: job.tid, begin, end });
    ranges = { tid: job.tid, transport };
    range = { range: transport, rangeChunkSize: 1 << 19, disableStream: true };
  } else ranges = null;
  return lib.getDocument({
    ...(range || { data: job.bytes }),
    worker: libWorker,
    isEvalSupported: false,
    disableAutoFetch: true,
    enableScripting: false,
    enableXfa: false,
    useSystemFonts: false,
    standardFontDataUrl: null,
    cMapUrl: null,
    verbosity: 0,
  }).promise;
}

// One page drawn about "width" pixels wide, as JPEG bytes.
async function drawOne(doc, n, width) {
  const page = await doc.getPage(n);
  const first = page.getViewport({ scale: 1 });
  const scale = Math.min(2, Math.max(0.3, (width || 1000) / first.width));
  const view = page.getViewport({ scale });
  const canvas = new OffscreenCanvas(Math.round(view.width), Math.round(view.height));
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // "print" draws in one go: the screen's way waits on animation
  // frames, which a frame kept out of sight never gets.
  await page.render({ canvasContext: ctx, viewport: view, intent: "print" }).promise;
  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.78 });
  page.cleanup();
  return new Uint8Array(await blob.arrayBuffer());
}

// One page's words where they sit on it (1.56.0), for the layer that
// lets them be selected over its picture: [{ s, x, y, w, h, rtl, eol }],
// each place a fraction of the page. Only text and numbers come out.
async function textOf(doc, n) {
  const page = await doc.getPage(n);
  const view = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const [a, b, c, d, e, f] = view.transform;
  const out = [];
  for (const it of content.items) {
    if (!it.transform || typeof it.str !== "string") continue;
    const t = it.transform;
    // The item's matrix put on the page's, as pdf.js's own text layer does.
    const m = [a * t[0] + c * t[1], b * t[0] + d * t[1], a * t[2] + c * t[3], b * t[2] + d * t[3], a * t[4] + c * t[5] + e, b * t[4] + d * t[5] + f];
    const h = Math.hypot(m[2], m[3]);
    if (!it.str || !h) { if (it.hasEOL && out.length) out[out.length - 1].eol = true; continue; }
    const w = (it.width || 0) * Math.hypot(view.transform[0], view.transform[1]) || it.str.length * h * 0.5;
    out.push({ s: it.str.slice(0, 2000), x: m[4] / view.width, y: (m[5] - h) / view.height, w: w / view.width, h: h / view.height,
      rtl: it.dir === "rtl", eol: !!it.hasEOL });
    if (out.length >= 6000) break;
  }
  page.cleanup();
  return out;
}

// The PDF with pen drawings in it as ink annotations (1.56.0): pages is
// { "<page>": [{ pts, w, rgb, a, k }] }, pts as x, y, pressure triples with
// x and y in fractions of the page's width, w a fraction of it, a the
// opacity. pdf.js writes them the way its own editor does (an
// incremental update: the file's bytes stay as they were); the viewport
// turns the page's own place into PDF space, rotation and all.
async function inkOf(doc, pages) {
  const storage = doc.annotationStorage, keys = [];
  try {
    let k = 0;
    for (const key of Object.keys(pages).slice(0, 2000)) {
      const n = Number(key);
      if (!(n >= 1 && n <= doc.numPages) || !Array.isArray(pages[key])) continue;
      const page = await doc.getPage(n);
      const v = page.getViewport({ scale: 1 });
      for (const s of pages[key].slice(0, 5000)) {
        // A picture put on the page (Draw's +): a stamp over its box.
        if (s && typeof s.img === "string" && /^data:image\/(jpeg|png|webp|gif);base64,/.test(s.img)) {
          try {
            const bin = atob(s.img.slice(s.img.indexOf(",") + 1)), raw = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) raw[i] = bin.charCodeAt(i);
            const bitmap = await createImageBitmap(new Blob([raw], { type: s.img.slice(5, s.img.indexOf(";")) }));
            const a = v.convertToPdfPoint(s.x * v.width, s.y * v.width), b = v.convertToPdfPoint((s.x + s.w) * v.width, (s.y + s.h) * v.width);
            const key3 = "pdfjs_internal_editor_" + (k++);
            keys.push(key3);
            storage.setValue(key3, {
              annotationType: 13, bitmapId: "waypage_" + key3, bitmap, pageIndex: n - 1, rotation: 0, isSvg: false,
              accessibilityData: null, structTreeParentId: null,
              rect: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])],
            });
          } catch (e) { /* a picture that won't decode is left out of the copy */ }
          continue;
        }
        if (!s || !Array.isArray(s.pts) || s.pts.length < 3) continue;
        const flat = [], lines = [0, 0, 0, 0];
        let count = 0;
        const box = [Infinity, Infinity, -Infinity, -Infinity];
        for (let i = 0; i + 2 < s.pts.length; i += 3) {
          const q = v.convertToPdfPoint(s.pts[i] * v.width, s.pts[i + 1] * v.width);
          flat.push(q[0], q[1]);
          if (count) lines.push(NaN, NaN, NaN, NaN);
          lines.push(q[0], q[1]);
          box[0] = Math.min(box[0], q[0]); box[1] = Math.min(box[1], q[1]);
          box[2] = Math.max(box[2], q[0]); box[3] = Math.max(box[3], q[1]);
          count++;
        }
        // The pen's width is even here: its average, as a multiple of its size (s.k).
        const t = Math.max(0.2, s.w * v.width * (s.k || 1));
        const key2 = "pdfjs_internal_editor_" + (k++);
        keys.push(key2);
        storage.setValue(key2, {
          annotationType: 15, color: s.rgb, opacity: s.a, thickness: t, pageIndex: n - 1, rotation: 0,
          rect: [box[0] - t / 2, box[1] - t / 2, box[2] + t / 2, box[3] + t / 2],
          paths: { lines: [lines], points: [flat] },
        });
      }
    }
    return await doc.saveDocument();
  } finally {
    // The page goes on being read as it was.
    for (const key of keys) { try { storage.remove(key); } catch (e) { /* kept */ } }
  }
}

// The PDF's bookmarks (1.27.2), all of them (Unreleased): [{ title, page,
// depth, y }], page from 1, y how far down the page it points (0 to 1),
// 0 when the file doesn't say. The file is anyone's, so at most 5,000
// entries are looked at, six levels deep.
async function outlineOf(doc) {
  const flat = [];
  const walk = (list, depth) => {
    for (const it of list || []) {
      if (flat.length >= 5000) return;
      flat.push({ it, depth: Math.min(6, depth) });
      if (depth < 50) walk(it.items, depth + 1);
    }
  };
  walk(await doc.getOutline(), 1);
  const one = async ({ it, depth }) => {
    const title = String(it.title || "").replace(/\s+/g, " ").trim().slice(0, 200);
    if (!title) return null;
    try {
      const dest = typeof it.dest === "string" ? await doc.getDestination(it.dest) : it.dest;
      const ref = Array.isArray(dest) ? dest[0] : null;
      const page = ref == null ? -1 : typeof ref === "number" ? ref : await doc.getPageIndex(ref);
      if (!(page >= 0 && page < doc.numPages)) return null;
      const how = String((dest[1] && dest[1].name) || "");
      const top = how === "XYZ" ? dest[3] : how === "FitH" || how === "FitBH" ? dest[2] : how === "FitR" ? dest[5] : null;
      let y = 0;
      if (typeof top === "number") {
        const v = (await doc.getPage(page + 1)).getViewport({ scale: 1 });
        const at = v.convertToViewportPoint(how === "XYZ" && typeof dest[2] === "number" ? dest[2] : 0, top);
        y = Math.min(1, Math.max(0, at[1] / v.height)) || 0;
      }
      return { title, page: page + 1, depth, y };
    } catch (e) { return null; /* one that leads nowhere */ }
  };
  const out = [];
  for (let i = 0; i < flat.length; i += 50) out.push(...(await Promise.all(flat.slice(i, i + 50).map(one))).filter(Boolean));
  return out;
}

async function read(job) {
  const doc = await load(job);
  const count = Math.min(doc.numPages, job.maxPages || 2000);
  const meta = await doc.getMetadata().catch(() => null);
  const info = (meta && meta.info) || {};
  const out = { title: String(info.Title || "").trim(), byline: String(info.Author || "").trim(), pages: doc.numPages };
  out.outline = await outlineOf(doc).catch(() => []);

  // The words, page by page: items grouped into lines by their place on
  // the page, lines into paragraphs by the gap between them.
  const pages = [];
  let words = 0;
  for (let n = 1; n <= (job.draw ? 0 : count); n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const lines = linesOf(content.items);
    words += lines.reduce((t, l) => t + l.text.length, 0);
    pages.push(lines);
    page.cleanup();
    post({ progress: n, of: count, stage: "words" });
  }
  // About 40 letters a page is a scan with a stray label on it, not a
  // document with words in it.
  if (!job.draw && words / count >= 40) {
    out.blocks = blocksOf(pages);
    // Its first page, small, for the card (1.2.1).
    if (job.cover) { try { out.cover = await drawOne(doc, 1, 480); } catch (e) { out.cover = null; } }
    return out;
  }
  out.images = [];
  // A scan kept in its file (1.1.0) draws only its first page, for the
  // card, and gives every page's size, so the reader can keep a place
  // for each until it's drawn.
  if (job.sizes) {
    out.sizes = [];
    for (let n = 1; n <= count; n++) {
      const v = (await doc.getPage(n)).getViewport({ scale: 1 });
      out.sizes.push([Math.round(v.width), Math.round(v.height)]);
    }
  }
  const many = Math.min(count, job.maxDraw || 400);
  for (let n = 1; n <= many; n++) {
    out.images.push(await drawOne(doc, n, job.width));
    post({ progress: n, of: many, stage: "pages" });
  }
  return out;
}

// One page's text items as lines: items sharing a baseline, in reading
// order, with a space where the gap between two items asks for one.
// pdf.js gives each item's own letters in reading order, but a line is
// its items left to right, so a Hebrew or Arabic line came out with its
// pieces backwards (1.45.8). A line goes by the letters most of it is
// written in; right-to-left runs in a left-to-right line, and
// left-to-right runs (and numbers) in a right-to-left one, read the
// other way.
const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const RTL_ALL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/g;
const LTR_ALL = /[A-Za-z0-9\u00C0-\u058F\u0900-\u1FFF\u3040-\uFAFF]/g;
const sideOf = (s) => (RTL.test(s) ? "r" : /[A-Za-z0-9\u00C0-\u058F\u0900-\u1FFF\u3040-\uFAFF]/.test(s) ? "l" : "");
function readingOrder(row) {
  const r = row.reduce((n, it) => n + (it.s.match(RTL_ALL) || []).length, 0);
  const l = row.reduce((n, it) => n + (it.s.match(LTR_ALL) || []).length, 0);
  const base = r > l ? "r" : "l";
  if (!r) return { list: row, rtl: false };
  // A space or a mark between two pieces of the same side goes with them.
  const sides = row.map((it) => sideOf(it.s));
  for (let i = 0; i < sides.length; i++) {
    if (sides[i]) continue;
    let a = i - 1, b = i + 1;
    while (a >= 0 && !sides[a]) a--;
    while (b < sides.length && !sides[b]) b++;
    sides[i] = a >= 0 && b < sides.length && sides[a] === sides[b] ? sides[a] : base;
  }
  const runs = [];
  for (const [i, it] of row.entries()) {
    const last = runs[runs.length - 1];
    if (last && last.side === sides[i]) last.items.push(it);
    else runs.push({ side: sides[i], items: [it] });
  }
  for (const run of runs) if (run.side === "r") run.items.reverse();
  if (base === "r") runs.reverse();
  return { list: runs.flatMap((run) => run.items), rtl: base === "r" };
}
function linesOf(items) {
  const rows = new Map();
  for (const it of items) {
    const s = it.str;
    if (!s || !it.transform) continue;
    const y = Math.round(it.transform[5] * 2) / 2;
    const row = rows.get(y) || [];
    row.push({ x: it.transform[4], w: it.width || 0, h: Math.abs(it.transform[3]) || it.height || 0, s });
    rows.set(y, row);
  }
  const ys = [...rows.keys()].sort((a, b) => b - a);
  const out = [];
  for (const y of ys) {
    const row = rows.get(y).sort((a, b) => a.x - b.x);
    // Spaces go in by the gaps on the page, before the pieces are put in
    // reading order.
    const spaced = [];
    for (const [i, it] of row.entries()) {
      const last = row[i - 1];
      if (last) {
        const gap = it.x - (last.x + last.w);
        if (gap > Math.max(1, last.h * 0.18) && !/\s$/.test(last.s) && !/^\s/.test(it.s)) spaced.push({ x: it.x, w: 0, h: it.h, s: " " });
      }
      spaced.push(it);
    }
    const { list, rtl } = readingOrder(spaced);
    const text = list.map((it) => it.s).join("").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const h = Math.max(...row.map((it) => it.h), 0);
    // A right-to-left line starts at its right edge, which is what lines
    // of one paragraph share.
    const x = rtl ? -Math.max(...row.map((it) => it.x + it.w)) : Math.min(...row.map((it) => it.x));
    out.push({ y, h, x, text, rtl });
  }
  return out;
}

// Every page's lines as blocks: headings, paragraphs and page marks, with
// the running heads and page numbers that repeat through the document
// left out.
function blocksOf(pages) {
  const heights = pages.flat().map((l) => l.h).filter(Boolean).sort((a, b) => a - b);
  const body = heights[Math.floor(heights.length / 2)] || 10;
  const seen = new Map();
  for (const lines of pages) {
    for (const l of [lines[0], lines[lines.length - 1]]) {
      if (!l) continue;
      const key = l.text.replace(/\d+/g, "#");
      seen.set(key, (seen.get(key) || 0) + 1);
    }
  }
  const repeats = (l) => seen.get(l.text.replace(/\d+/g, "#")) >= Math.max(3, pages.length * 0.4);
  const blocks = [];
  let para = null;
  const flush = () => { if (para && para.s.trim()) blocks.push(para); para = null; };
  for (const [i, lines] of pages.entries()) {
    if (i) { flush(); blocks.push({ t: "page", n: i + 1 }); }
    let before = null;
    for (const [j, l] of lines.entries()) {
      const edge = j === 0 || j === lines.length - 1;
      if (edge && (repeats(l) || /^[ivxlcdm\d]+$/i.test(l.text))) { before = l; continue; }
      const gap = before ? before.y - l.y : 0;
      const head = l.h > body * 1.22 && l.text.length < 120;
      if (head) { flush(); blocks.push({ t: "h", s: l.text, rtl: l.rtl }); before = l; continue; }
      const apart = before && (gap > l.h * 1.7 || Math.abs(l.x - before.x) > l.h * 0.9 || l.rtl !== before.rtl);
      if (!para || apart) { flush(); para = { t: "p", s: "", rtl: l.rtl }; }
      if (para.s) {
        // A word broken across two lines is put back together.
        if (/[a-zÀ-ɏ]-$/.test(para.s)) para.s = para.s.slice(0, -1);
        else para.s += " ";
      }
      para.s += l.text;
      before = l;
    }
  }
  flush();
  return blocks;
}
post({ ready: true });
`;

  let source = null;
  async function sources() {
    if (!source) {
      const get = async (path) => {
        const r = await fetch(path);
        if (!r.ok) throw new Error("missing " + path);
        return r.text();
      };
      source = { lib: await get(LIB), worker: await get(WORKER) };
    }
    return source;
  }

  // Runs one PDF through the sandbox. `bytes` is the file; onProgress is
  // told ({ done, total, stage }) as pages are read. Resolves to
  // { title, byline, pages, blocks } or { title, byline, pages, images }.
  // `draw` skips the words and draws the pages, for a scan read from its
  // file each time it's opened.
  async function read(bytes, onProgress, { draw = false, sizes = false, maxDraw = 0, cover = false } = {}) {
    const { lib, worker } = await sources();
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;border:0;left:-9999px";
    frame.srcdoc = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + CSP + '">'
      + "<script type=\"module\">" + BOOT + "<\/script>";
    const copy = bytes.slice(0);
    try {
      return await new Promise((resolve, reject) => {
        const stop = setTimeout(() => done(null, new Error(t("This PDF took too long to read."))), 180000);
        function done(res, err) {
          clearTimeout(stop);
          removeEventListener("message", onMessage);
          frame.remove();
          if (err) reject(err); else resolve(res);
        }
        function onMessage(e) {
          if (e.source !== frame.contentWindow) return;
          const m = e.data || {};
          if (m.ready) { frame.contentWindow.postMessage({ kind: "read", draw, sizes, maxDraw, cover, lib, worker, bytes: copy.buffer }, "*", [copy.buffer]); return; }
          if (m.progress) { if (onProgress) onProgress(m.progress, m.of, m.stage); return; }
          if (m.error) { done(null, new Error(m.error)); return; }
          done(m);
        }
        addEventListener("message", onMessage);
        document.body.append(frame);
      });
    } finally {
      frame.remove();
    }
  }

  // A PDF kept open in a sandbox, to draw pages one at a time as the
  // reader reaches them (1.1.0). The sandbox is one for the app and stays
  // up between PDFs with the library loaded (1.2.4), so the second PDF
  // opens without its boot; warm() brings it up ahead of the first.
  // Resolves to { pages, sizes, onSizes, draw(n, width) → JPEG bytes,
  // close() }. `sizes` has the first pages' sizes at once and fills in
  // as the rest arrive; onSizes(from, count) is told each time.
  let box = null;
  function sandbox() {
    if (box) return box;
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;border:0;left:-9999px";
    frame.srcdoc = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + CSP + '">'
      + "<script type=\"module\">" + BOOT + "<\/script>";
    const waiting = new Map();
    let ids = 0, ready;
    const isReady = new Promise((go) => { ready = go; });
    const b = { frame, waiting, isReady, ask: null, drop: null, onRange: null };
    function onMessage(e) {
      if (e.source !== frame.contentWindow) return;
      const m = e.data || {};
      if (m.ready) { ready(); return; }
      if (m.range) { if (b.onRange) b.onRange(m); return; }
      const w = waiting.get(m.id);
      if (!w) return;
      if (m.more) { if (w.more) w.more(m); return; }
      waiting.delete(m.id);
      if (m.error) w.reject(new Error(m.error)); else w.resolve(m);
    }
    b.ask = (job, transfer, more) => new Promise((resolve, reject) => {
      const id = ++ids;
      waiting.set(id, { resolve, reject, more });
      frame.contentWindow.postMessage({ ...job, id }, "*", transfer || []);
    });
    // The sandbox itself is let go only if it broke.
    b.drop = () => {
      if (box !== b) return;
      box = null;
      removeEventListener("message", onMessage);
      frame.remove();
      for (const w of waiting.values()) w.reject(new Error("closed"));
      waiting.clear();
    };
    addEventListener("message", onMessage);
    document.body.append(frame);
    box = b;
    return b;
  }
  const frameOf = (b) => b.frame.contentWindow;
  async function warm() {
    try { await sources(); await sandbox().isReady; } catch (e) { /* later */ }
  }
  // `file` is the PDF's bytes, or a Blob (or platform.files' stand-in for
  // one); one past RANGE_FROM is read by ranges, its first stretch sent
  // with the open.
  let RANGE_FROM = 32 << 20;
  let FIRST_BYTES = 1 << 20;
  let tids = 0;
  async function open(file) {
    const { lib, worker } = await sources();
    const b = sandbox();
    const ranged = !(file instanceof Uint8Array) && file.size > RANGE_FROM;
    const tid = ++tids;
    let closed = false;
    const handle = { pages: 0, sizes: [], onSizes: null, draw: null, text: null, ink: null, close: null };
    const close = () => {
      if (closed) return;
      closed = true;
      if (box === b) b.ask({ kind: "close" }).catch(() => {});
    };
    try {
      await b.isReady;
      let job;
      if (ranged) {
        const first = await file.slice(0, FIRST_BYTES).arrayBuffer();
        b.onRange = async (m) => {
          if (m.tid !== tid || closed) return;
          let bytes;
          try { bytes = await file.slice(m.begin, m.end).arrayBuffer(); } catch (e) { return; }
          if (!closed && box === b) frameOf(b).postMessage({ kind: "range", tid, begin: m.begin, bytes }, "*", [bytes]);
        };
        job = [{ kind: "open", lib, worker, length: file.size, first, tid }, [first]];
      } else {
        const copy = file instanceof Uint8Array ? file.slice(0) : new Uint8Array(await file.arrayBuffer());
        job = [{ kind: "open", lib, worker, bytes: copy.buffer }, [copy.buffer]];
      }
      const got = await b.ask(job[0], job[1], (m) => {
        if (closed) return;
        for (const [i, s] of m.more.entries()) handle.sizes[m.from + i] = s;
        if (handle.onSizes) handle.onSizes(m.from, m.more.length);
      });
      handle.pages = got.pages;
      handle.count = got.count || got.pages;
      for (const [i, s] of (got.sizes || []).entries()) handle.sizes[i] = s;
      handle.draw = async (n, width) => {
        if (closed) throw new Error("closed");
        return new Uint8Array((await b.ask({ kind: "draw", n, width })).bytes);
      };
      // Its bookmarks, for a PDF added before 1.27.2 (1.28.0).
      handle.outline = async () => (closed ? [] : (await b.ask({ kind: "outline" })).outline || []);
      // A page's words where they sit (1.56.0), for selecting them.
      handle.text = async (n) => (closed ? [] : (await b.ask({ kind: "text", n })).items || []);
      // The file with pen drawings in it as annotations (1.56.0).
      handle.ink = async (pages) => {
        if (closed) throw new Error("closed");
        return new Uint8Array((await b.ask({ kind: "ink", pages })).bytes);
      };
      handle.close = close;
      return handle;
    } catch (e) {
      close();
      // A sandbox that can't answer is replaced next time.
      if (!(e && /closed/.test(e.message))) b.drop();
      throw e;
    }
  }

  C.pdf = { read, open, warm, BOOT, CSP,
    // For tests: how big a file is before it's read by ranges, and its first stretch.
    set rangeFrom(v) { RANGE_FROM = v; }, set rangeFirst(v) { FIRST_BYTES = v; } };
})();
