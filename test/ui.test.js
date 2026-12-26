// The app itself, driven in a browser (1.7.0, 1.8.0): `node test/ui.test.js`.
// Starts server.js, saves test/fixtures/article.html (same origin, so the
// browser's fetch can reach it), reads it, highlights it, searches for it,
// and opens the app in every theme at phone and desktop width, failing on
// any error the page logs. Needs Playwright with a Chromium; where there
// is none it says so and passes, since the app has no dependencies and
// this is a check for a machine that has it, not a requirement.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { pptxBytes } = require("./pptx-fixture");

function playwright() {
  const tries = ["playwright", "/opt/node-tools/node_modules/playwright"];
  if (process.env.PLAYWRIGHT_MODULE) tries.unshift(process.env.PLAYWRIGHT_MODULE);
  for (const t of tries) { try { return require(t); } catch (e) { /* next */ } }
  return null;
}

const pw = playwright();
if (!pw) {
  console.log("  skip - Playwright isn't installed here (set PLAYWRIGHT_MODULE to its path)");
  process.exit(0);
}

let passed = 0;
const fails = [];
// UI_SHARD=i/n runs one slice, so CI can spread this file over machines.
// A test that touches the first page `p` builds on the ones before it, so
// all of those stay together in slice 1; every other test opens its own
// page and is dealt round the remaining slices.
const [SHARD, SHARDS] = (process.env.UI_SHARD || "1/1").split("/").map(Number);
let dealt = 0;
const onShared = (fn) => /(?<![\w.])p(?=[.,)])/.test(String(fn));
function mine(fn) {
  if (SHARDS < 2) return true;
  if (onShared(fn)) return SHARD === 1;
  return SHARD === 2 + (dealt++ % (SHARDS - 1));
}
async function test(name, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
  if (!mine(fn)) return;
  try { await fn(); passed++; console.log("  ok - " + name); }
  catch (e) {
    fails.push(name); console.error("  FAIL - " + name); console.error("    " + (process.env.ONLY ? String(e.message) : String(e.message).split("\n")[0]));
    // The line of this file it stopped at: a failure seen only now and
    // then in CI says where without a rerun (2026-12).
    const at = String(e.stack || "").split("\n").find((l) => /ui\.test\.js:\d+/.test(l));
    if (at) console.error("    " + at.trim());
    process.exitCode = 1;
  }
}

const PORT = 5300 + Math.floor(Math.random() * 500);
const ROOT = "http://localhost:" + PORT + "/";
const ARTICLE = ROOT + "test/fixtures/article.html";
const PICTURES = ROOT + "test/fixtures/pictures.html";
const NOTES = ROOT + "test/fixtures/notes.html";
const THEMES = ["paper", "sepia", "night"];

function startServer() {
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], { env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });
  return new Promise((resolve, reject) => {
    const t0 = Date.now();
    const poll = () => fetch(ROOT).then(() => resolve(child), () => (Date.now() - t0 > 5000 ? reject(new Error("server didn't start")) : setTimeout(poll, 100)));
    poll();
  });
}

// A page that collects what goes wrong in it.
async function page(browser, width, theme) {
  const ctx = await browser.newContext({ viewport: { width, height: width < 700 ? 844 : 800 }, serviceWorkers: "block" });
  if (theme) await ctx.addInitScript((t) => { try { localStorage.setItem("waypage.theme", JSON.stringify(t)); } catch (e) { /* none */ } }, theme);
  const p = await ctx.newPage();
  p.errors = [];
  p.on("pageerror", (e) => p.errors.push(e.message));
  // Playwright reaching into the sandboxed frame is itself a blocked script,
  // and saving looks for the test site's icon, which it hasn't got.
  p.on("console", (m) => { if (m.type() === "error" && !/^Blocked script execution in .about:srcdoc/.test(m.text()) && !/favicon/.test(m.location().url || "")) p.errors.push(m.text() + (m.location().url ? " (" + m.location().url + ")" : "")); });
  p.on("response", (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) p.errors.push(r.status() + " " + r.url()); });
  await p.goto(ROOT);
  await p.waitForSelector("#saveUrl");
  return p;
}
// Waits until fn (run in the page) is true. waitForFunction doesn't wait
// for a promise it is handed.
async function until(p, fn, arg, ms = 10000) {
  const t0 = Date.now();
  while (!(await p.evaluate(fn, arg))) {
    if (Date.now() - t0 > ms) throw new Error("timed out: " + String(fn).slice(0, 80));
    await p.waitForTimeout(200);
  }
}
const frameText = (p) => p.frameLocator("#readerFrame").locator("body");
// Waits until the reader and library screens stop sliding (2026-12, the
// screen animations): Playwright aims a tap inside the reader's frame
// from where the frame was, so one sent while it moves lands beside its
// target and nothing gets it.
const screensStill = (p) => until(p, () => !["readerView", "libraryView"].some((id) => {
  const el = document.getElementById(id);
  return el && el.getAnimations({ subtree: true }).some((a) => a.playState === "running");
}));


// A three-page PDF with two bookmarks, Part One on page 1 and Part Two on
// page 3, its offsets counted so pdf.js reads it without repair.
function pdfBytes() {
  const objs = [];
  const page = (n) => "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents " + (6 + n) + " 0 R /Resources << /Font << /F1 10 0 R >> >> >>";
  objs[1] = "<< /Type /Catalog /Pages 2 0 R /Outlines 11 0 R /PageMode /UseOutlines >>";
  objs[2] = "<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>";
  for (let n = 0; n < 3; n++) {
    objs[3 + n] = page(n);
    const said = ["The night train left the city at nine and nobody spoke.", "By morning the hills were white and the stove had gone out.", "In the second part the river freezes and the town waits."][n];
    const text = "BT /F1 14 Tf 40 340 Td (" + said + ") Tj 0 -20 Td (" + said.split("").reverse().join("") + ") Tj ET";
    objs[6 + n] = "<< /Length " + text.length + " >>\nstream\n" + text + "\nendstream";
  }
  objs[9] = "<< >>";
  objs[10] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  objs[11] = "<< /Type /Outlines /First 12 0 R /Last 13 0 R /Count 2 >>";
  objs[12] = "<< /Title (Part One) /Parent 11 0 R /Next 13 0 R /Dest [3 0 R /XYZ 0 400 0] >>";
  objs[13] = "<< /Title (Part Two) /Parent 11 0 R /Prev 12 0 R /Dest [5 0 R /XYZ 0 400 0] >>";
  let out = "%PDF-1.4\n";
  const at = [];
  for (let i = 1; i < objs.length; i++) { at[i] = out.length; out += i + " 0 obj\n" + objs[i] + "\nendobj\n"; }
  const xref = out.length;
  out += "xref\n0 " + objs.length + "\n0000000000 65535 f \n";
  for (let i = 1; i < objs.length; i++) out += String(at[i]).padStart(10, "0") + " 00000 n \n";
  out += "trailer\n<< /Size " + objs.length + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
  return Buffer.from(out, "latin1");
}

// A one-page PDF whose only picture is JPEG 2000 (JPXDecode), red all over:
// pdf.js decodes it with WebAssembly, which both policies have to allow.
const JP2_RED = "AAAADGpQICANCocKAAAAFGZ0eXBqcDIgAAAAAGpwMiAAAAAtanAyaAAAABZpaGRyAAAAEAAAABAAAwcHAAAAAAAPY29scgEAAAAAABAAAACtanAyY/9P/1EALwAAAAAAEAAAABAAAAAAAAAAAAAAABAAAAAQAAAAAAAAAAAAAwcBAQcBAQcBAf9SAAwAAAABAAQEBAAB/1wAEEBASEhQSEhQSEhQSEhQ/2QAJQABQ3JlYXRlZCBieSBPcGVuSlBFRyB2ZXJzaW9uIDIuNS40/5AACgAAAAAAKQAB/5PPtAgDM8+0CAifz7QICJ+AgICAgICAgICAgID/2Q==";
function jpxPdfBytes() {
  const img = Buffer.from(JP2_RED, "base64");
  const draw = "q 200 0 0 200 0 0 cm /Im0 Do Q";
  const objs = [null,
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>"),
    Buffer.concat([Buffer.from("<< /Type /XObject /Subtype /Image /Width 16 /Height 16 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /JPXDecode /Length " + img.length + " >>\nstream\n"), img, Buffer.from("\nendstream")]),
    Buffer.from("<< /Length " + draw.length + " >>\nstream\n" + draw + "\nendstream")];
  const parts = [Buffer.from("%PDF-1.5\n")];
  let size = parts[0].length;
  const at = [];
  for (let i = 1; i < objs.length; i++) {
    at[i] = size;
    const b = Buffer.concat([Buffer.from(i + " 0 obj\n"), objs[i], Buffer.from("\nendobj\n")]);
    parts.push(b); size += b.length;
  }
  let tail = "xref\n0 " + objs.length + "\n0000000000 65535 f \n";
  for (let i = 1; i < objs.length; i++) tail += String(at[i]).padStart(10, "0") + " 00000 n \n";
  tail += "trailer\n<< /Size " + objs.length + " /Root 1 0 R >>\nstartxref\n" + size + "\n%%EOF\n";
  parts.push(Buffer.from(tail));
  return Buffer.concat(parts);
}

// A small EPUB, stored (not deflated): chapter titles are plain styled
// paragraphs, as many books have them, and the book's nav lists them.
function epubBytes() { return zipOf(EPUB_FILES); }
// A long linked book for the lazy reader (1.29.0): 200 chapters of 1600
// characters and a picture each, over the LONG line in reader.js.
// `png`: the picture every chapter shows (1×1 unless another is given).
function longEpubBytes(png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64")) {
  const files = [EPUB_FILES[0], EPUB_FILES[1]];
  const items = [], spine = [];
  for (let i = 0; i < 200; i++) {
    const pic = '<p><img src="../pic.png" alt=""/></p>';
    files.push(["OEBPS/text/c" + i + ".xhtml", '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><h2>Chapter ' + (i + 1) + "</h2>" + pic + "<p>" + ("Words of chapter " + (i + 1) + ". ").repeat(80) + "</p></body></html>"]);
    items.push('<item id="c' + i + '" href="text/c' + i + '.xhtml" media-type="application/xhtml+xml"/>');
    spine.push('<itemref idref="c' + i + '"/>');
  }
  files.push(["OEBPS/pic.png", png]);
  files.push(["OEBPS/book.opf", '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Long Book</dc:title><dc:language>en</dc:language></metadata><manifest><item id="pic" href="pic.png" media-type="image/png"/>' + items.join("") + "</manifest><spine>" + spine.join("") + "</spine></package>"]);
  return zipOf(files);
}
const EPUB_FILES = [
    ["mimetype", "application/epub+zip"],
    ["META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
    ["OEBPS/book.opf", '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Plain Chapters</dc:title><dc:language>en</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="a" href="text/a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="text/b.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>'],
    ["OEBPS/nav.xhtml", '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="text/a.xhtml">The First Part</a><ol><li><a href="text/a.xhtml#later">A Later Scene</a></li></ol></li><li><a href="text/b.xhtml">The Second Part</a></li></ol></nav></body></html>'],
    ["OEBPS/text/a.xhtml", '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><p class="ct">ONE</p><p>' + "Words of the first part. ".repeat(40) + '</p><p id="later">' + "A later scene begins. ".repeat(40) + "</p></body></html>"],
    ["OEBPS/text/b.xhtml", '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body><p class="ct">TWO</p><p>' + "Words of the second part. ".repeat(40) + "</p></body></html>"],
];
// A small MOBI (1.42.0), the old Mobipocket kind: uncompressed text in
// 4 KB records, a contents page found through the guide, a link by
// filepos, a picture by recindex and the same picture as the cover.
function mobiBytes(locked) {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  const pos = (n) => String(n).padStart(10, "0");
  let html = '<html><head><guide><reference type="toc" title="Contents" filepos=TOC /></guide></head><body>'
    + '<p>Contents</p><p><a filepos=ONE >The Opening</a></p><p><a filepos=TWO >The Crossing</a></p><mbp:pagebreak/>'
    + '<h2>The Opening</h2><p>' + "Words of the opening. ".repeat(30) + '</p><p><img recindex="00001"></p><p><a filepos=TWO >Go to the crossing</a></p><mbp:pagebreak/>'
    + '<h2>The Crossing</h2><p>' + "Words of the crossing. ".repeat(30) + "</p></body></html>";
  const marks = { TOC: "<p>Contents", ONE: "<h2>The Opening", TWO: "<h2>The Crossing" };
  // Each stand-in is as long as the number it becomes, so no offset moves.
  for (const [k, at] of Object.entries(marks)) html = html.split("filepos=" + k + " ").join("filepos=" + k.padEnd(10, "_") + " ");
  for (const [k, at] of Object.entries(marks)) html = html.split(k.padEnd(10, "_")).join(pos(Buffer.from(html.slice(0, html.indexOf(at))).length));
  const text = Buffer.from(html);
  const texts = [];
  for (let i = 0; i < text.length; i += 4096) texts.push(text.subarray(i, i + 4096));
  const exth = [[100, Buffer.from("Ada Writer")], [503, Buffer.from("A Kindle Book")], [201, (() => { const b = Buffer.alloc(4); b.writeUInt32BE(0); return b; })()]];
  const exthBody = Buffer.concat(exth.map(([t, d]) => { const h = Buffer.alloc(8); h.writeUInt32BE(t, 0); h.writeUInt32BE(d.length + 8, 4); return Buffer.concat([h, d]); }));
  const exthHead = Buffer.alloc(12); exthHead.write("EXTH", 0); exthHead.writeUInt32BE(12 + exthBody.length, 4); exthHead.writeUInt32BE(exth.length, 8);
  const title = Buffer.from("A Kindle Book");
  const rec0 = Buffer.alloc(248);
  rec0.writeUInt16BE(1, 0); rec0.writeUInt32BE(text.length, 4); rec0.writeUInt16BE(texts.length, 8); rec0.writeUInt16BE(4096, 10); rec0.writeUInt16BE(locked ? 2 : 0, 12);
  rec0.write("MOBI", 16); rec0.writeUInt32BE(232, 20); rec0.writeUInt32BE(2, 24); rec0.writeUInt32BE(65001, 28); rec0.writeUInt32BE(1234, 32); rec0.writeUInt32BE(6, 36);
  const exthAll = Buffer.concat([exthHead, exthBody]);
  rec0.writeUInt32BE(248 + exthAll.length, 84); rec0.writeUInt32BE(title.length, 88); rec0.writeUInt8(9, 95);
  rec0.writeUInt32BE(1 + texts.length, 108); rec0.writeUInt32BE(0x40, 128); rec0.writeUInt32BE(0, 240); rec0.writeUInt32BE(0xffffffff, 244);
  const records = [Buffer.concat([rec0, exthAll, title, Buffer.alloc(4)]), ...texts, png];
  const head = Buffer.alloc(78 + records.length * 8 + 2);
  head.write("A_Kindle_Book", 0); head.write("BOOK", 60); head.write("MOBI", 64); head.writeUInt16BE(records.length, 76);
  let at = head.length;
  records.forEach((r, i) => { head.writeUInt32BE(at, 78 + i * 8); head.writeUInt32BE(i * 2, 82 + i * 8); at += r.length; });
  return Buffer.concat([head, ...records]);
}
// A small FB2 (1.42.0) in windows-1251, with a cover, two sections, a
// note and a poem.
function fb2Bytes() {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const xml = '<?xml version="1.0" encoding="windows-1251"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">'
    + '<description><title-info><author><first-name>Иван</first-name><last-name>Петров</last-name></author><book-title>Зимняя книга</book-title><lang>ru</lang><coverpage><image l:href="#cover.png"/></coverpage></title-info></description>'
    + '<body><section><title><p>Первая глава</p></title><p>' + "Слова первой главы. ".repeat(30) + '<a l:href="#n1" type="note">1</a></p><poem><stanza><v>Строка одна</v><v>Строка две</v></stanza></poem></section>'
    + '<section><title><p>Вторая глава</p></title><p><emphasis>' + "Слова второй главы. ".repeat(30) + "</emphasis></p></section></body>"
    + '<body name="notes"><section id="n1"><title><p>1</p></title><p>Примечание.</p></section></body>'
    + '<binary id="cover.png" content-type="image/png">' + png + "</binary></FictionBook>";
  const cp = "АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдежзийклмнопрстуфхцчшщъыьэюя";
  return Buffer.from([...xml].map((c) => (cp.includes(c) ? 0xc0 + cp.indexOf(c) : c.charCodeAt(0))));
}
// A grey PNG of w by h, for comic pages of a real shape.
function pngOf(w, h) {
  const zlib = require("zlib");
  const crcTable = [...Array(256)].map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h, 0x99); for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
// A manga volume (Unreleased, from Kavita): a cover, four pages and a
// two-page spread third, its ComicInfo naming the series, the volume and
// right to left.
function mangaBytes(n) {
  const page = pngOf(60, 90), spread = pngOf(120, 90);
  return zipOf([["001.png", page], ["002.png", page], ["003.png", spread], ["004.png", page], ["005.png", page], ["006.png", page],
    ["ComicInfo.xml", '<?xml version="1.0"?><ComicInfo><Series>Night Ferry</Series><Number>' + n + "</Number><Title>Volume " + n + "</Title><Manga>YesAndRightToLeft</Manga></ComicInfo>"]]);
}

// A stored zip of [name, text or Buffer] pairs.
function zipOf(files) {
  const crcTable = [...Array(256)].map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const parts = [], central = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), d = Buffer.isBuffer(text) ? text : Buffer.from(text), c = crc(d);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(c, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    const e = Buffer.alloc(46); e.writeUInt32LE(0x02014b50, 0); e.writeUInt16LE(20, 4); e.writeUInt16LE(20, 6); e.writeUInt32LE(c, 16); e.writeUInt32LE(d.length, 20); e.writeUInt32LE(d.length, 24); e.writeUInt16LE(n.length, 28); e.writeUInt32LE(at, 42);
    parts.push(h, n, d); central.push(e, n);
    at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
}

(async () => {
  const server = await startServer();
  const browser = await pw.chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {});
  try {
    const p = await page(browser, 390);

    await test("the library says it's opening before it's read", async () => {
      const html = await (await fetch(ROOT)).text();
      assert.ok(/class="lib-loading/.test(html));
    });

    await test("the empty library loads with no errors", async () => {
      await p.waitForTimeout(300);
      assert.deepStrictEqual(p.errors, [], p.errors.join(" | "));
    });

    await test("a link saves and shows as a card", async () => {
      await p.fill("#saveUrl", ARTICLE);
      await p.press("#saveUrl", "Enter");
      await p.locator(".page-card .card-title", { hasText: "The Long Haul Flight" }).waitFor({ timeout: 10000 });
    });

    await test("the clip opens in the reader, its text in the sandboxed frame", async () => {
      await p.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      await p.locator("#readerView:not([hidden])").waitFor();
      await frameText(p).getByText("oceanic track").waitFor();
      const sandbox = await p.getAttribute("#readerFrame", "sandbox");
      assert.ok(sandbox !== null && !/allow-scripts/.test(sandbox), "sandbox: " + sandbox);
      assert.strictEqual(await frameText(p).getByText("Copyright example").count(), 0, "the site's footer was kept");
    });

    await test("selected words can be highlighted", async () => {
      await p.frameLocator("#readerFrame").locator("p", { hasText: "marmalade" }).evaluate((el) => {
        const t = [...el.childNodes].find((n) => n.nodeType === 3 && n.data.includes("marmalade sky"));
        const at = t.data.indexOf("marmalade sky");
        const r = el.ownerDocument.createRange();
        r.setStart(t, at);
        r.setEnd(t, at + "marmalade sky".length);
        const sel = el.ownerDocument.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      });
      await p.locator(".read-here .sel-mark:not([hidden])").click();
      const marks = p.frameLocator("#readerFrame").locator("mark.co-mark");
      await marks.first().waitFor();
      assert.strictEqual((await marks.allTextContents()).join(""), "marmalade sky");
    });

    await test("a tap on a highlight opens it, and a note keeps", async () => {
      await p.frameLocator("#readerFrame").locator("mark.co-mark").first().click();
      await p.locator("#readingSheet:not([hidden]) .mark-note-field").fill("Dawn over the ocean");
      await p.locator("#readingSheet .export-back", { hasText: "All highlights" }).click();
      await p.locator("#readingSheet .mark-note", { hasText: "Dawn over the ocean" }).waitFor();
      await p.goBack();
      await p.locator("#readingSheet").waitFor({ state: "hidden" });
    });

    await test("the highlight is still there after the app restarts", async () => {
      await p.reload();
      await p.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      const marks = p.frameLocator("#readerFrame").locator("mark.co-mark.co-noted");
      await marks.first().waitFor();
      assert.strictEqual((await marks.allTextContents()).join(""), "marmalade sky");
      await p.goBack();
      await p.locator("#readerView").waitFor({ state: "hidden" });
    });

    await test("Highlights in the sidebar lists every highlight, and a tap opens the clip", async () => {
      await p.click("#sideBtn");
      await p.locator("#sidebar .side-item", { hasText: "Highlights" }).click();
      await p.locator("#sidebar").waitFor({ state: "hidden" });
      assert.strictEqual(await p.textContent("#placeTitle"), "Highlights");
      const row = p.locator("#highlights .mark-row", { hasText: "marmalade sky" });
      await row.locator(".mark-note", { hasText: "Dawn over the ocean" }).waitFor();
      await p.fill("#highlights .hl-search input", "zeppelinxyz");
      await p.locator("#highlights .hl-none").waitFor();
      await p.fill("#highlights .hl-search input", "dawn");
      await row.click();
      await p.locator("#readerView:not([hidden])").waitFor();
      await p.frameLocator("#readerFrame").locator("mark.co-mark").first().waitFor();
      await p.goBack();
      await p.locator("#readerView").waitFor({ state: "hidden" });
      assert.strictEqual(await p.textContent("#placeTitle"), "Highlights");
      await p.click("#sideBtn");
      await p.locator("#sidebar .side-item", { hasText: "Library" }).click();
      await p.locator("#sidebar").waitFor({ state: "hidden" });
    });

    await test("Translate opens the selected words on the web, and there is no Look up (1.11.1)", async () => {
      await p.evaluate(() => { window.__opened = []; window.Waypage.platform.openOutside = (u) => window.__opened.push(u); });
      await p.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      await frameText(p).getByText("oceanic track").waitFor();
      await p.frameLocator("#readerFrame").locator("p", { hasText: "oceanic track" }).evaluate((el) => {
        const t = [...el.childNodes].find((n) => n.nodeType === 3 && n.data.includes("oceanic"));
        const r = el.ownerDocument.createRange();
        r.setStart(t, t.data.indexOf("oceanic"));
        r.setEnd(t, t.data.indexOf("oceanic") + "oceanic".length);
        const sel = el.ownerDocument.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      });
      await p.locator(".read-here .sel-translate:not([hidden])").click();
      const opened = await p.evaluate(() => window.__opened);
      assert.ok(/translate\.google\.com\/.*text=oceanic$/.test(opened[0] || ""), "opened " + opened);
      assert.strictEqual(await p.locator(".read-here .sel-look").count(), 0);
      await p.goBack();
      await p.locator("#readerView").waitFor({ state: "hidden" });
    });

    await test("a highlight takes the colour picked on the bar, changes in its sheet, and Highlights shows a colour at a time (1.42.0)", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await q.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      await frameText(q).getByText("oceanic track").waitFor();
      const pick = (words) => q.frameLocator("#readerFrame").locator("p", { hasText: words }).first().evaluate((el, w) => {
        const t = [...el.childNodes].find((n) => n.nodeType === 3 && n.data.includes(w));
        const r = el.ownerDocument.createRange();
        r.setStart(t, t.data.indexOf(w));
        r.setEnd(t, t.data.indexOf(w) + w.length);
        const sel = el.ownerDocument.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      }, words);
      await pick("oceanic track");
      await q.locator(".read-here .sel-color:not([hidden])").click();
      await q.locator('.sel-colors:not([hidden]) .sel-swatch[aria-label="Green"]').click();
      await q.frameLocator("#readerFrame").locator("mark.co-mark.co-c-green").first().waitFor();
      await q.waitForTimeout(700);
      await pick("marmalade sky");
      // The next one takes the colour picked last.
      await q.locator(".read-here .sel-mark:not([hidden])").click();
      await until(q, () => document.getElementById("readerFrame").contentDocument.querySelectorAll("mark.co-c-green").length >= 2);
      await q.frameLocator("#readerFrame").locator("mark.co-mark", { hasText: "marmalade" }).first().click();
      await q.locator('#readingSheet:not([hidden]) .mark-swatch[aria-label="Blue"]').click();
      await q.frameLocator("#readerFrame").locator("mark.co-mark.co-c-blue", { hasText: "marmalade" }).first().waitFor();
      await q.locator('#readingSheet .mark-swatch[aria-label="Blue"][aria-checked="true"]').waitFor();
      const kept = await q.evaluate(async () => (await window.Waypage.store.readIndex()).flatMap((p) => p.marks || []).map((m) => m.color).sort());
      assert.deepStrictEqual(kept, ["blue", "green"]);
      await q.goBack();
      await q.goBack();
      await q.click("#sideBtn");
      await q.locator("#sidebar .side-item", { hasText: "Highlights" }).click();
      await q.locator("#highlights .mark-filters .chip", { hasText: "Blue" }).click();
      assert.strictEqual(await q.locator("#highlights .mark-row").count(), 1);
      assert.ok(/marmalade/.test(await q.locator("#highlights .mark-row").first().textContent()));
      await q.locator("#highlights .mark-filters .chip", { hasText: "All" }).click();
      assert.strictEqual(await q.locator("#highlights .mark-row").count(), 2);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a highlight takes tags of its own, Highlights shows one tag at a time, and clips' tags stay apart (2026-11)", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await q.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      await frameText(q).getByText("oceanic track").waitFor();
      await screensStill(q);
      const pick = (words) => q.frameLocator("#readerFrame").locator("p", { hasText: words }).first().evaluate((el, w) => {
        const t = [...el.childNodes].find((n) => n.nodeType === 3 && n.data.includes(w));
        const r = el.ownerDocument.createRange();
        r.setStart(t, t.data.indexOf(w));
        r.setEnd(t, t.data.indexOf(w) + w.length);
        const sel = el.ownerDocument.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      }, words);
      await pick("oceanic track");
      await q.locator(".read-here .sel-mark:not([hidden])").click();
      await q.frameLocator("#readerFrame").locator("mark.co-mark", { hasText: "oceanic" }).first().waitFor();
      await q.waitForTimeout(700);
      await pick("marmalade sky");
      await q.locator(".read-here .sel-mark:not([hidden])").click();
      await q.frameLocator("#readerFrame").locator("mark.co-mark", { hasText: "marmalade" }).first().waitFor();
      await q.frameLocator("#readerFrame").locator("mark.co-mark", { hasText: "oceanic" }).first().click();
      await q.locator("#readingSheet:not([hidden]) .tag-input").fill("quote");
      await q.press("#readingSheet .tag-input", "Enter");
      await q.locator("#readingSheet .mark-tags-edit .chip.on", { hasText: "quote" }).waitFor();
      const kept = await q.evaluate(async () => (await window.Waypage.store.readIndex()).flatMap((p) => p.marks || []).map((m) => m.tags || null));
      assert.deepStrictEqual(kept.filter(Boolean), [["quote"]]);
      assert.strictEqual(await q.evaluate(() => allTags().includes("quote")), false, "clip tags stay apart");
      await q.goBack();
      await q.goBack();
      await q.click("#sideBtn");
      await q.locator("#sidebar .side-item", { hasText: "Highlights" }).click();
      assert.strictEqual(await q.locator("#highlights .mark-row").count(), 2);
      await q.locator("#highlights .hl-tags .chip", { hasText: "#quote" }).click();
      assert.strictEqual(await q.locator("#highlights .mark-row").count(), 1);
      assert.ok(/oceanic/.test(await q.locator("#highlights .mark-row").first().textContent()));
      await q.locator("#highlights .hl-tags .chip", { hasText: "All tags" }).click();
      assert.strictEqual(await q.locator("#highlights .mark-row").count(), 2);
      // Several tags at once: any of them by default, then all, then none.
      await q.evaluate(async () => {
        for (const p of state.pages) for (const m of p.marks || []) m.tags = /oceanic/.test(m.text) ? ["quote", "idea"] : ["idea"];
        await window.Waypage.store.writeIndex(state.pages);
        renderHighlights();
      });
      assert.ok(await q.locator("#highlights .hl-match").isDisabled(), "the match button waits for a tag");
      await q.locator("#highlights .hl-tags .chip", { hasText: "#quote" }).click();
      await q.locator("#highlights .hl-tags .chip", { hasText: "#idea" }).click();
      assert.strictEqual(await q.locator("#highlights .mark-row").count(), 2, "any of the tags");
      const mode = async (name) => {
        await q.locator("#highlights .hl-match").click();
        await q.locator("#matchPop .pop-item", { hasText: name }).click();
      };
      await mode("All of these tags");
      assert.strictEqual(await q.locator("#highlights .mark-row").count(), 1, "all of the tags");
      await mode("None of these tags");
      assert.strictEqual(await q.locator("#highlights .mark-row").count(), 0, "none of the tags");
      await q.locator("#highlights .hl-tags .chip", { hasText: "#quote" }).click();
      assert.strictEqual(await q.locator("#highlights .mark-row").count(), 0, "idea is on both");
      assert.strictEqual(await q.evaluate(() => localStorage.getItem("waypage.marksMatch")), '"none"');
      await mode("Any of these tags");
      assert.strictEqual(await q.locator("#highlights .mark-row").count(), 2);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("in Highlights a hold edits a tag or a colour, colours pick several, and a hold on a highlight picks them to tag or delete (2026-11)", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await q.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      await frameText(q).getByText("oceanic track").waitFor();
      await q.goBack();
      await q.evaluate(async () => {
        const p = state.pages[0];
        const mk = (id, text, color, tags) => ({ id, block: 1, start: 0, endBlock: 1, end: 3, text, at: Date.now(), ...(color ? { color } : {}), ...(tags ? { tags } : {}) });
        p.marks = [mk("m1", "alpha words", "", ["quote", "idea"]), mk("m2", "beta words", "green", ["idea"]), mk("m3", "gamma words", "pink", ["quote"])];
        await window.Waypage.store.writeIndex(state.pages);
      });
      await q.click("#sideBtn");
      await q.locator("#sidebar .side-item", { hasText: "Highlights" }).click();
      const rows = () => q.locator("#highlights .mark-row").count();
      const index = () => q.evaluate(async () => (await window.Waypage.store.readIndex()).flatMap((p) => p.marks || []).map((m) => [m.id, m.color || "yellow", (m.tags || []).join(",")]));
      const hold = async (loc) => { const b = await loc.boundingBox(); await q.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await q.mouse.down(); await q.waitForTimeout(620); await q.mouse.up(); };
      // Colours pick several, with any or none.
      await q.locator("#highlights .mark-filters .chip", { hasText: "Green" }).click();
      await q.locator("#highlights .mark-filters .chip", { hasText: "Pink" }).click();
      assert.strictEqual(await rows(), 2, "green or pink");
      await q.locator('#highlights .hl-match[data-kind="colors"]').click();
      await q.locator("#matchPop .pop-item", { hasText: "None of these colours" }).click();
      assert.strictEqual(await rows(), 1, "neither green nor pink");
      await q.locator("#highlights .mark-filters .chip", { hasText: "All" }).click();
      assert.strictEqual(await rows(), 3);
      // Holding a tag renames it, and a name another tag has merges the two.
      await hold(q.locator("#highlights .hl-tags .chip", { hasText: "#quote" }));
      await q.locator("#menuSheet .tag-input").waitFor();
      await q.fill("#menuSheet .tag-input", "cite");
      await q.locator("#menuSheet .tag-save").click();
      await q.locator("#menuSheet").waitFor({ state: "hidden" });
      assert.deepStrictEqual(await index(), [["m1", "yellow", "cite,idea"], ["m2", "green", "idea"], ["m3", "pink", "cite"]]);
      await hold(q.locator("#highlights .hl-tags .chip", { hasText: "#cite" }));
      await q.fill("#menuSheet .tag-input", "idea");
      assert.ok(/Merge into #idea/.test(await q.textContent("#menuSheet .tag-save")));
      await q.locator("#menuSheet .tag-save").click();
      await q.locator("#menuSheet").waitFor({ state: "hidden" });
      assert.deepStrictEqual((await index()).map((x) => x[2]), ["idea", "idea", "idea"]);
      // Delete takes the tag off every highlight and keeps them; Undo puts it back.
      await hold(q.locator("#highlights .hl-tags .chip", { hasText: "#idea" }));
      await q.locator("#menuSheet .row", { hasText: "Delete tag" }).click();
      await q.locator("#menuSheet").waitFor({ state: "hidden" });
      assert.deepStrictEqual((await index()).map((x) => x[2]), ["", "", ""]);
      assert.strictEqual(await rows(), 3, "the highlights stay");
      await q.locator(".toast button", { hasText: "Undo" }).click();
      assert.deepStrictEqual((await index()).map((x) => x[2]), ["idea", "idea", "idea"]);
      // A hold on a colour gives it a label of your own; Remove turns its highlights yellow.
      await hold(q.locator("#highlights .mark-filters .chip", { hasText: "Pink" }));
      await q.fill("#menuSheet .tag-input", "Important");
      await q.locator("#menuSheet .tag-save").click();
      await q.locator("#highlights .mark-filters .chip", { hasText: "Important" }).waitFor();
      await q.locator("#menuSheet").waitFor({ state: "hidden" });
      await hold(q.locator("#highlights .mark-filters .chip", { hasText: "Important" }));
      await q.locator("#menuSheet .row", { hasText: "Remove colour" }).click();
      await q.locator("#menuSheet").waitFor({ state: "hidden" });
      assert.deepStrictEqual((await index()).map((x) => x[1]), ["yellow", "green", "yellow"]);
      // A hold on a highlight picks it; Select all picks every one shown.
      await hold(q.locator("#highlights .mark-item").first());
      await q.locator("#selectHead").waitFor();
      assert.ok(/1 highlight picked/.test(await q.textContent("#selectCount")), await q.textContent("#selectCount"));
      await q.click("#selectAll");
      assert.ok(/3 highlights picked/.test(await q.textContent("#selectCount")));
      await q.click("#selTags");
      await q.locator("#menuSheet .tag-input").fill("fresh");
      await q.press("#menuSheet .tag-input", "Enter");
      await q.locator("#menuSheet .chip.on", { hasText: "fresh" }).waitFor();
      assert.deepStrictEqual((await index()).map((x) => x[2]), ["idea,fresh", "idea,fresh", "idea,fresh"]);
      await q.locator("#menuSheet .menu-done").click();
      await q.locator("#menuSheet").waitFor({ state: "hidden" });
      assert.ok(await q.locator("#selectHead").isVisible(), "still picking after the sheet");
      await q.click("#selDelete");
      await q.locator("#selectHead").waitFor({ state: "hidden" });
      assert.strictEqual((await index()).length, 0);
      await q.locator(".toast button", { hasText: "Undo" }).click();
      assert.strictEqual((await index()).length, 3, "Undo brings them back");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("on a touch screen Highlight is one button: a hold opens the colours under the bar, sliding to one and letting go highlights in it; keys 1 to 5 do too", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => q.errors.push(e.message));
      await q.goto(ROOT);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await q.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      await frameText(q).getByText("oceanic track").waitFor();
      const pick = (words) => q.frameLocator("#readerFrame").locator("p", { hasText: words }).first().evaluate((el, w) => {
        const t = [...el.childNodes].find((n) => n.nodeType === 3 && n.data.includes(w));
        const r = el.ownerDocument.createRange();
        r.setStart(t, t.data.indexOf(w));
        r.setEnd(t, t.data.indexOf(w) + w.length);
        const sel = el.ownerDocument.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      }, words);
      await pick("oceanic track");
      await q.locator(".read-here .sel-mark:not([hidden])").waitFor();
      assert.strictEqual(await q.locator(".read-here .sel-color").isVisible(), false, "no separate colour dot on a touch screen");
      const at = await q.locator(".read-here .sel-mark").boundingBox();
      const down = (type, x, y) => q.evaluate(([type, x, y]) => document.querySelector(".read-here .sel-mark").dispatchEvent(new PointerEvent(type, { pointerType: "touch", pointerId: 7, clientX: x, clientY: y, bubbles: true })), [type, x, y]);
      await down("pointerdown", at.x + 20, at.y + 20);
      await q.locator(".sel-colors:not([hidden])").waitFor();
      const bar = await q.locator(".read-here").boundingBox(), row = await q.locator(".sel-colors").boundingBox();
      assert.ok(row.y > bar.y + bar.height - 1 || row.y + row.height < bar.y + 1, "the row sits clear of the bar");
      assert.ok(row.width > row.height * 3, "the colours are in a row");
      const pink = await q.locator('.sel-colors .sel-swatch[aria-label="Pink"]').boundingBox();
      await down("pointermove", pink.x + pink.width / 2, pink.y + pink.height / 2);
      await down("pointerup", pink.x + pink.width / 2, pink.y + pink.height / 2);
      await q.frameLocator("#readerFrame").locator("mark.co-mark.co-c-pink").first().waitFor();
      assert.strictEqual(await q.locator(".sel-colors").isVisible(), false);
      await q.waitForTimeout(700);
      await pick("marmalade sky");
      await q.locator(".read-here .sel-mark:not([hidden])").waitFor();
      await q.keyboard.press("5");
      await q.frameLocator("#readerFrame").locator("mark.co-mark.co-c-purple").first().waitFor();
      const kept = await q.evaluate(async () => (await window.Waypage.store.readIndex()).flatMap((p) => p.marks || []).map((m) => m.color).sort());
      assert.deepStrictEqual(kept, ["pink", "purple"]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("a clip translates on the device, shows under its words, isn't narrated, and keeps after a restart (1.42.0)", async () => {
      const q = await page(browser, 390);
      const fake = () => {
        const T = window.Waypage.platform.translator;
        window.__sent = 0;
        Object.defineProperty(T, "available", { get: () => true, configurable: true });
        T.detect = async () => "en";
        T.ready = async () => "downloadable";
        T.prepare = async (from, to, on) => { if (on) on(1); };
        T.translate = async (texts) => { window.__sent += texts.length; return texts.map((t) => "[he] " + t.slice(0, 30)); };
      };
      await q.evaluate(fake);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await q.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      await frameText(q).getByText("oceanic track").waitFor();
      await q.click("#readerTranslate");
      await q.locator("#readingSheet:not([hidden]) .tr-into .dropdown-btn").click();
      await q.getByRole("option", { name: "Hebrew" }).click();
      await q.locator("#readingSheet .btn-primary", { hasText: "Translate" }).click();
      const tr = q.frameLocator("#readerFrame").locator(".co-tr");
      await tr.first().waitFor();
      const n = await tr.count();
      assert.ok(n > 3, "only " + n + " translated");
      assert.ok(await q.evaluate(() => window.Waypage.reader.readable().every((t) => !t.includes("[he]"))), "the translation was narrated");
      await q.reload();
      await q.evaluate(fake);
      await q.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      await tr.first().waitFor();
      assert.strictEqual(await tr.count(), n);
      assert.strictEqual(await q.getAttribute("#readerTranslate", "aria-label"), "Translation");
      await q.click("#readerTranslate");
      // Instead of the text: the block's own words take no room, the translation reads at body size.
      await q.locator("#readingSheet:not([hidden]) .tr-show .dropdown-btn").click();
      await q.getByRole("option", { name: "Instead of the text" }).click();
      await until(q, () => document.getElementById("readerFrame").contentDocument.documentElement.classList.contains("co-replace"));
      const sizes = await q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument, b = d.querySelector("p.co-trd");
        return { own: getComputedStyle(b).fontSize, tr: getComputedStyle(b.querySelector(".co-tr")).fontSize, body: getComputedStyle(d.body).fontSize };
      });
      assert.deepStrictEqual(sizes, { own: "0px", tr: sizes.body, body: sizes.body });
      await until(q, () => !document.querySelector(".dropdown-menu"));
      await q.locator("#readingSheet:not([hidden]) .tr-show .dropdown-btn").click();
      await q.getByRole("option", { name: "Off", exact: true }).click();
      await until(q, () => !document.getElementById("readerFrame").contentDocument.querySelector(".co-tr, .co-replace"));
      await q.locator("#readingSheet .row", { hasText: "Remove the translation" }).click();
      await until(q, async () => !(await window.Waypage.store.readTranslation((await window.Waypage.store.readIndex())[0].id)));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    // Translate chapters (2026-11): a linked collection's chapter
    // translates itself as it opens, the way Website sync was set to show it.
    await test("Website sync's Translate chapters translates a chapter as it opens", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (id, i) => ({ id, url: "https://example.com/story/" + id, title: "Chapter " + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0, finished: false,
          folder: "Far Tale", folderAt: i, source: "https://example.com/story/", lang: "ja" });
        const list = [c("ft1", 1), c("ft2", 2)];
        localStorage.setItem("waypage.checkDaily", "false");
        await S.writeIndex(list);
        for (const x of list) await S.writePage(x.id, "<!doctype html><html lang=\"ja\"><body><p>First words of " + x.id + " in the story.</p><p>Second words of " + x.id + " here.</p></body></html>", x);
      });
      await q.reload();
      const fake = () => {
        const T = window.Waypage.platform.translator;
        window.__prepared = [];
        Object.defineProperty(T, "available", { get: () => true, configurable: true });
        T.detect = async () => "ja";
        T.ready = async () => "downloadable";
        T.prepare = async (from, to, on) => { window.__prepared.push(from + ">" + to); if (on) on(1); };
        T.translate = async (texts) => texts.map((t) => "[en] " + t);
      };
      await q.evaluate(fake);
      await until(q, () => state.pages.length === 2);
      await q.evaluate(() => { openFolder("Far Tale"); setFolderMode("chapters"); });
      await q.locator("#folderBody .translate-pick button").first().click();
      await q.getByRole("option", { name: "English" }).click();
      await until(q, () => chaptersTranslateFor("Far Tale") && chaptersTranslateFor("Far Tale").to === "en");
      await until(q, () => window.__prepared.includes("ja>en"));
      await until(q, () => !document.querySelector(".dropdown-menu"));
      await q.locator("#folderBody .translate-show button").first().click();
      await q.getByRole("option", { name: "Instead of the text" }).click();
      await until(q, () => chaptersTranslateFor("Far Tale").mode === "replace");
      await q.evaluate(() => { setFolderMode(""); openPage("ft2"); });
      const tr = q.frameLocator("#readerFrame").locator(".co-tr");
      await tr.first().waitFor();
      assert.strictEqual(await tr.count(), 2);
      assert.match(await tr.first().textContent(), /^\[en\] First words of ft2/);
      await until(q, () => document.getElementById("readerFrame").contentDocument.documentElement.classList.contains("co-replace"));
      // A clip in no such collection doesn't.
      assert.strictEqual(await q.evaluate(() => chaptersTranslateFor("Elsewhere")), null);
      const errors = q.errors.filter((e) => !/waypage-fetch/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("the Highlights button lists them, and words already highlighted can be unhighlighted", async () => {
      await p.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      const marks = p.frameLocator("#readerFrame").locator("mark.co-mark");
      await marks.first().waitFor();
      // The bar may have slid away for reading, as it does on a scroll.
      await p.locator("#readerMarks").evaluate((b) => b.click());
      await p.locator("#readingSheet:not([hidden]) .mark-quote", { hasText: "marmalade sky" }).waitFor();
      await p.goBack();
      await p.locator("#readingSheet").waitFor({ state: "hidden" });
      await p.frameLocator("#readerFrame").locator("mark.co-mark").first().evaluate((mk) => {
        const r = mk.ownerDocument.createRange();
        r.selectNodeContents(mk);
        const sel = mk.ownerDocument.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
      });
      const btn = p.locator(".read-here .sel-mark:not([hidden])");
      await btn.getByText("Unmark").waitFor();
      await btn.click();
      await p.waitForFunction(() => !document.getElementById("readerFrame").contentDocument.querySelector("mark.co-mark"));
      await p.locator(".read-here").waitFor({ state: "hidden" });
      await p.goBack();
      await p.locator("#readerView").waitFor({ state: "hidden" });
    });

    await test("search finds a clip by words in its text, and not by others", async () => {
      await p.fill("#librarySearch", "waypoints");
      await p.waitForTimeout(700);
      assert.strictEqual(await p.locator(".library .page-card:visible").count(), 1);
      await p.fill("#librarySearch", "zeppelinxyz");
      await p.waitForTimeout(700);
      assert.strictEqual(await p.locator(".library .page-card:visible").count(), 0);
      await p.click("#searchClear");
    });

    await test("a paywalled article saves, and says it's only the start", async () => {
      await p.fill("#saveUrl", ROOT + "test/fixtures/paywalled.html");
      await p.press("#saveUrl", "Enter");
      const card = p.locator(".page-card", { hasText: "Inside the Night Shift" }).first();
      await card.waitFor({ timeout: 10000 });
      await card.getByText("Only the start").waitFor();
      await card.click();
      await frameText(p).locator(".co-cut").getByText("Read the rest on").waitFor();
      await p.goBack();
      await p.locator("#readerView").waitFor({ state: "hidden" });
    });

    await test("a footnote opens in a sheet, not a jump (1.14.0)", async () => {
      await p.fill("#saveUrl", NOTES);
      await p.press("#saveUrl", "Enter");
      const card = p.locator(".page-card", { hasText: "Charting the Ocean Tracks" }).first();
      await card.waitFor({ timeout: 10000 });
      await card.click();
      await frameText(p).getByText("jet stream").first().waitFor();
      await p.frameLocator("#readerFrame").locator("a", { hasText: "[1]" }).click();
      const sheet = p.locator("#readingSheet:not([hidden])");
      await sheet.getByText("issued by the oceanic control centres").waitFor();
      assert.strictEqual(await sheet.getByText("↩").count(), 0, "the back link was kept");
      await p.goBack();
      await p.locator("#readingSheet").waitFor({ state: "hidden" });
    });

    await test("a link inside a clip jumps and offers the way back (1.14.0)", async () => {
      await p.frameLocator("#readerFrame").locator("a", { hasText: "the crossing" }).click();
      await p.locator("#jumpBack:not([hidden])").click();
      await p.locator("#jumpBack").waitFor({ state: "hidden" });
      // Scrolling back to the old spot yourself takes it away too.
      await p.waitForTimeout(1500);
      await p.frameLocator("#readerFrame").locator("a", { hasText: "the crossing" }).click();
      await p.locator("#jumpBack:not([hidden])").waitFor();
      await p.waitForTimeout(1000);
      await p.frameLocator("#readerFrame").locator("body").evaluate(() => window.scrollTo(0, 0));
      await p.locator("#jumpBack").waitFor({ state: "hidden" });
    });

    await test("a link out of a clip asks what to do with it (1.14.0)", async () => {
      await p.frameLocator("#readerFrame").locator("a", { hasText: "official track message" }).click();
      const sheet = p.locator("#readingSheet:not([hidden])");
      await sheet.getByText("Save for later").waitFor();
      await sheet.getByText("Open in the browser").waitFor();
      await p.goBack();
      await p.locator("#readingSheet").waitFor({ state: "hidden" });
    });

    await test("find in this clip counts, steps and clears (1.14.0)", async () => {
      await p.keyboard.press("Control+f");
      await p.locator("#findBar:not([hidden])").waitFor();
      await p.fill("#findInput", "jet stream");
      await until(p, () => /1 of 2/.test(document.getElementById("findCount").textContent));
      await p.click("#findNext");
      await until(p, () => /2 of 2/.test(document.getElementById("findCount").textContent));
      assert.strictEqual(await p.frameLocator("#readerFrame").locator("mark.co-find.co-here").count(), 1);
      await p.fill("#findInput", "zeppelinxyz");
      await until(p, () => document.getElementById("findCount").textContent === "None");
      await p.click("#findDone");
      await p.locator("#findBar").waitFor({ state: "hidden" });
      assert.strictEqual(await p.frameLocator("#readerFrame").locator("mark.co-find").count(), 0);
      await p.goBack();
      await p.locator("#readerView").waitFor({ state: "hidden" });
    });

    await test("a pinch on a clip's words sets the text size (1.16.0)", async () => {
      await p.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      await frameText(p).getByText("oceanic track").waitFor();
      // It opens where it was left, which tucks the bars away; a tap brings them.
      await p.waitForTimeout(600);
      await p.evaluate(() => document.getElementById("readerView").classList.remove("bar-away"));
      const before = await p.evaluate(() => readingPrefs().size);
      const after = await p.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument;
        const touch = (id, x, y) => new Touch({ identifier: id, target: d.body, clientX: x, clientY: y });
        const fire = (type, list) => d.dispatchEvent(new TouchEvent(type, { touches: list, changedTouches: list, bubbles: true, cancelable: true }));
        fire("touchstart", [touch(1, 150, 300), touch(2, 250, 300)]);
        fire("touchmove", [touch(1, 125, 300), touch(2, 275, 300)]);
        fire("touchend", []);
        return readingPrefs().size;
      });
      assert.strictEqual(after, Math.round(before * 1.5));
      await p.waitForTimeout(500);
      assert.strictEqual(await p.evaluate(() => document.getElementById("readerView").classList.contains("bar-away")), false, "the pinch tucked the bars away");
      await p.evaluate((s) => setReading({ size: s }), before);
      await p.waitForTimeout(300);
      await p.evaluate(() => document.getElementById("readerView").classList.remove("bar-away"));
    });

    await test("a clip can keep its own text settings; Settings keeps the defaults (settings per clip)", async () => {
      const got = await p.evaluate(async () => {
        const wait = () => new Promise((r) => setTimeout(r, 100));
        const frameSize = () => getComputedStyle(document.getElementById("readerFrame").contentDocument.documentElement).getPropertyValue("--reader-fs").trim();
        const usual = readingPrefs(null).size;
        const out = { start: readingScope(state.open) };
        setScope("clip");
        setReading({ size: usual + 4, layout: "pages" });
        await wait();
        out.own = [readingScope(state.open), readingPrefs().size, readingPrefs(null).size, readingPrefs(null).layout, frameSize()];
        out.noted = document.getElementById("toast").textContent;
        // Settings' copy shows and sets the defaults.
        const box = readingControls(false);
        out.settings = box.querySelector('.range[data-pref="size"]').value;
        out.settingsScope = box.querySelectorAll(".scope-pick").length;
        // The Aa sheet's Layout and Text start with the switch.
        out.sheet = readingControls(true).querySelectorAll(".scope-pick").length;
        setScope("all");
        await wait();
        out.back = [readingScope(state.open), readingPrefs().size, readingPrefs().layout, frameSize()];
        document.querySelector("#toast .toast-act").click();
        await wait();
        out.undone = [readingScope(state.open), readingPrefs().size];
        setScope("all");
        await wait();
        out.after = [readingScope(state.open), readingPrefs(null).size, readingPrefs().layout];
        return { usual, ...out };
      });
      const u = got.usual;
      assert.strictEqual(got.start, "all");
      assert.deepStrictEqual(got.own, ["clip", u + 4, u, "scroll", u + 4 + "px"]);
      assert.strictEqual(got.noted, "Changed for this clip only", "a change kept with the clip didn't say so");
      assert.strictEqual(Number(got.settings), u, "Settings showed the clip's size");
      assert.strictEqual(got.settingsScope, 0);
      assert.strictEqual(got.sheet, 2);
      assert.deepStrictEqual(got.back, ["all", u, "scroll", u + "px"]);
      assert.deepStrictEqual(got.undone, ["clip", u + 4]);
      assert.deepStrictEqual(got.after, ["all", u, "scroll"]);
    });

    await test("alignment and letter, word and paragraph spacing reach the clip (1.19.0)", async () => {
      const got = await p.evaluate(async () => {
        setReading({ align: "justify", letters: 0.05, words: 0.2, paras: 2 });
        await new Promise((r) => setTimeout(r, 100));
        const d = document.getElementById("readerFrame").contentDocument;
        const para = d.querySelector("p:not([class])");
        // A book's paragraph is often a div with its own centring.
        const div = d.createElement("div");
        div.style.textAlign = "center";
        div.textContent = "A paragraph made of a div.";
        d.body.append(div);
        const cs = getComputedStyle(para);
        const out = { divAlign: getComputedStyle(div).textAlign, h1Align: getComputedStyle(d.querySelector("h1")).textAlign, align: cs.textAlign, ls: parseFloat(cs.letterSpacing), ws: parseFloat(cs.wordSpacing), mb: parseFloat(cs.marginBottom), fs: parseFloat(getComputedStyle(d.body).fontSize) };
        setReading({ align: "auto", letters: 0, words: 0, paras: 1 });
        await new Promise((r) => setTimeout(r, 100));
        out.back = getComputedStyle(para).textAlign;
        out.attr = d.documentElement.hasAttribute("data-co-align");
        out.mb1 = parseFloat(getComputedStyle(para).marginBottom);
        return out;
      });
      assert.strictEqual(got.align, "justify");
      assert.strictEqual(got.divAlign, "justify");
      assert.strictEqual(got.h1Align, "justify");
      assert.ok(Math.abs(got.ls - got.fs * 0.05) < 0.5, "letter spacing " + got.ls);
      assert.ok(Math.abs(got.ws - got.fs * 0.2) < 0.5, "word spacing " + got.ws);
      assert.strictEqual(got.mb, 32);
      assert.notStrictEqual(got.back, "justify");
      assert.strictEqual(got.attr, false);
      assert.strictEqual(got.mb1, 16);
    });

    await test("held half a second, the brightness slider swipes to the other side (1.16.0)", async () => {
      await p.evaluate(() => {
        C.platform.brightness = { available: true, get: async () => ({ level: 0.5 }), set: async () => {} };
        // The spacing changes above keep the place by scrolling, which can
        // tuck the bars away; a tap brings them, and the slider with them.
        document.getElementById("readerView").classList.remove("bar-away");
        brightOpen();
      });
      await p.locator("#bright:not([hidden])").waitFor();
      await until(p, () => document.getElementById("bright").getBoundingClientRect().left > 0);
      await p.waitForTimeout(400);
      const box = await p.locator("#brightTrack").boundingBox();
      await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await p.mouse.down();
      await p.waitForTimeout(650);
      assert.ok(await p.evaluate(() => document.getElementById("bright").classList.contains("lifted")));
      await p.mouse.move(340, box.y + box.height / 2, { steps: 5 });
      await p.mouse.up();
      assert.strictEqual(await p.evaluate(() => localStorage.getItem("waypage.brightSide")), JSON.stringify("right"));
      await until(p, () => document.getElementById("bright").getBoundingClientRect().left > innerWidth / 2);
      await p.mouse.move(box.x + box.width / 2, box.y + 20);
      await p.mouse.down();
      await p.mouse.up();
      assert.strictEqual(await p.evaluate(() => localStorage.getItem("waypage.brightSide")), JSON.stringify("right"), "a quick tap moved it");
      await p.evaluate(() => setBrightSide("left"));
      await p.goBack();
      await p.locator("#readerView").waitFor({ state: "hidden" });
    });

    await test("a favourite's star sits on its picture, not by its name (1.16.0)", async () => {
      await p.evaluate(() => { const c = state.pages.find((x) => /Long Haul/.test(x.title)); return setFavourite([c], true); });
      const card = p.locator(".page-card", { hasText: "The Long Haul Flight" }).first();
      await card.locator(".thumb-fav").waitFor();
      assert.strictEqual(await card.locator(".card-site").innerText().then((t) => t.includes("★")), false);
      await p.evaluate(() => { const c = state.pages.find((x) => /Long Haul/.test(x.title)); return setFavourite([c], false); });
      await card.locator(".thumb-fav").waitFor({ state: "detached" });
    });

    await test("a clip renames from its long-press sheet, and Undo puts the name back", async () => {
      if (await p.evaluate(() => !!state.open)) { await p.goBack(); await p.waitForFunction(() => !state.open); }
      await p.evaluate(() => openMenu("page", state.pages.find((x) => /Long Haul/.test(x.title))));
      await p.locator("#menuSheet .row", { hasText: "Rename" }).click();
      const field = p.locator("#menuSheet .rename-input");
      await field.waitFor();
      assert.strictEqual(await field.inputValue(), "The Long Haul Flight");
      await field.fill("  Flights,   long  ");
      await field.press("Enter");
      await p.waitForFunction(() => !state.menu);
      await p.locator(".page-card .card-title", { hasText: "Flights, long" }).waitFor();
      assert.ok(await p.evaluate(() => state.pages.some((x) => x.title === "Flights, long")));
      await p.locator("#toast .toast-act", { hasText: "Undo" }).click();
      await p.locator(".page-card .card-title", { hasText: "The Long Haul Flight" }).waitFor();
    });

    await test("a book opens to a spinner, then its text (1.16.0)", async () => {
      await p.evaluate(() => {
        const c = state.pages.find((x) => /Long Haul/.test(x.title));
        c.file = { name: "long.epub", kind: "epub", ext: "epub", size: 1 };
        const read = C.store.readPage;
        C.store.readPage = (id) => new Promise((r) => setTimeout(() => { C.store.readPage = read; r(read(id)); }, 800));
        openPage(c.id);
      });
      await p.locator("#readerView.waiting #readerWait").waitFor({ state: "visible" });
      assert.strictEqual(await p.evaluate(() => getComputedStyle(document.getElementById("readerFrame")).visibility), "hidden");
      await until(p, () => !document.getElementById("readerView").classList.contains("waiting"));
      await frameText(p).getByText("oceanic track").waitFor();
      await p.goBack();
      await p.locator("#readerView").waitFor({ state: "hidden" });
      await p.evaluate(() => { delete state.pages.find((x) => /Long Haul/.test(x.title)).file; });
    });

    await test("a clip open only a moment doesn't become Continue reading, and old history isn't reopened (1.21.0)", async () => {
      const got = await p.evaluate(async () => {
        const p0 = state.pages[0];
        p0.readAt = 1; p0.at = 0.3; p0.finished = false;
        const before = p0.readAt;
        await openPage(p0.id);
        await new Promise((r) => setTimeout(r, 500));
        history.back();
        await new Promise((r) => setTimeout(r, 3500));
        const brief = p0.readAt;
        // An entry from a launch before this one is skipped, not opened.
        history.pushState({ view: "reader", page: p0.id }, "");
        History.prototype.replaceState.call(history, { view: "reader", page: p0.id, launch: "older" }, "");
        history.pushState({ view: "menu" }, "");
        history.back();
        await new Promise((r) => setTimeout(r, 400));
        return { before, brief, open: !!state.open, view: (history.state && history.state.view) || "" };
      });
      assert.strictEqual(got.brief, got.before, "a quick look stamped it as read");
      assert.strictEqual(got.open, false, "an old entry opened its clip");
      assert.strictEqual(got.view, "");
    });

    await test("nothing went wrong along the way", async () => {
      assert.deepStrictEqual(p.errors, [], p.errors.join(" | "));
    });
    await p.context().close();

    await test("skim: a tap on the bottom row grows the bar into a skim; its slider goes there, the place waits until you read on, Back returns, Narrate follows (1.45.2)", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ROOT + "test/fixtures/chapters.html");
      await q.press("#saveUrl", "Enter");
      await q.locator(".page-card", { hasText: "Night Crossing" }).first().click();
      await q.locator("#readerView:not([hidden])").waitFor();
      await until(q, () => document.querySelectorAll("#readTicks i").length >= 7);
      assert.match(await q.locator("#readSection").innerText(), /min left/);
      // On a phone the name hangs in a bubble under the bar, the chapter under it.
      await q.evaluate(() => Waypage.reader.jumpTo(3));
      await until(q, () => /Chapter/.test(document.querySelector("#readerName .reader-part").textContent));
      const name = await q.locator("#readerName").boundingBox(), topBar = await q.locator("#readerView .reader-bar").boundingBox();
      assert.ok(name.y >= topBar.y + topBar.height, "the name isn't under the bar");
      await q.frameLocator("#readerFrame").locator("body").evaluate(() => window.scrollTo(0, 0));
      await q.waitForTimeout(800);
      await q.locator("#readSection").click();
      await q.locator("#skimBar:not([hidden])").waitFor();
      await q.waitForTimeout(500);
      const row = await q.locator(".read-left").boundingBox();
      const track = await q.locator("#skimTrack").boundingBox();
      assert.ok(track.y + track.height <= row.y, "the slider isn't above the row");
      assert.strictEqual(await q.locator("#skimTicks i").count(), await q.locator("#readTicks i").count());
      const y = track.y + track.height / 2;
      await q.mouse.move(track.x + 4, y);
      await q.mouse.down();
      for (let x = track.x + 4; x < track.x + track.width * 0.6; x += 15) await q.mouse.move(x, y);
      assert.match(await q.locator("#skimPart").innerText(), /^Chapter 5/);
      await q.mouse.up();
      await q.waitForTimeout(1000);
      const held = await q.evaluate(() => [state.open.at || 0, Waypage.reader.section(), !document.getElementById("skimBar").hidden]);
      assert.deepStrictEqual(held, [0, "Chapter 5: Dinner", true], "the place moved while skimming, or the bar went");
      await q.locator("#skimNext").click();
      await until(q, () => Waypage.reader.section() === "Chapter 6: Turbulence");
      await q.locator("#skimPrev").click();
      await until(q, () => Waypage.reader.section() === "Chapter 5: Dinner");
      // The minutes count switches from Reading › Layout (Time left in).
      await q.evaluate(() => toggleSheet("reading"));
      await q.locator('#readingSheet .sheet-tabs .seg-item:has(input[value="layout"])').click();
      await q.locator('#readingSheet .seg-item:has(input[name$="-leftIn"][value="part"])').click();
      await q.evaluate(() => toggleSheet("reading"));
      assert.match(await q.locator("#readSection").innerText(), /min left in section/);
      // Opening the sheet closed the skim.
      await q.locator("#skimBar").waitFor({ state: "hidden" });
      assert.strictEqual(await q.locator("#jumpBack").isVisible(), true, "no way back");
      await q.waitForTimeout(700);
      await q.frameLocator("#readerFrame").locator("body").evaluate(() => window.scrollBy(0, 200));
      await until(q, () => (state.open.at || 0) > 0.5);
      await q.locator("#jumpBack").click();
      await until(q, () => Waypage.reader.position() < 0.05);
      // Reading on a few screens from where a jump put you takes Back away;
      // scrolling toward the old spot doesn't.
      await q.waitForTimeout(1500);
      await q.evaluate(() => Waypage.reader.jumpTo(Math.floor(Waypage.reader.headings().length / 2)));
      await q.locator("#jumpBack:not([hidden])").waitFor();
      await q.waitForTimeout(1000);
      await q.frameLocator("#readerFrame").locator("body").evaluate(() => window.scrollBy(0, -innerHeight * 2));
      await q.waitForTimeout(300);
      assert.strictEqual(await q.locator("#jumpBack").isVisible(), true, "Back went on the way back");
      await q.frameLocator("#readerFrame").locator("body").evaluate(() => window.scrollBy(0, innerHeight * 6));
      await q.locator("#jumpBack").waitFor({ state: "hidden" });
      assert.strictEqual(await q.locator("#skimFrom").isHidden(), true, "the mark stayed");
      await q.frameLocator("#readerFrame").locator("body").evaluate(() => window.scrollTo(0, 0));
      // The skim grows the bar itself, and Back rides above it.
      await q.locator("#readSection").click();
      await q.locator("#skimBar:not([hidden])").waitFor();
      await q.waitForTimeout(500);
      const at = await q.evaluate(() => [document.getElementById("skimBar").getBoundingClientRect().bottom, document.querySelector(".read-left").getBoundingClientRect().top]);
      assert.ok(Math.abs(at[0] - at[1]) < 1, "the skim isn't part of the bar: " + at);
      // With Narrate on it skims too, and the voice goes on from there.
      await q.evaluate(() => {
        const sp = Waypage.platform.speech;
        window.plays = [];
        sp.play = (o) => { window.plays.push(o.start); return Promise.resolve(); };
        sp.stop = () => Promise.resolve();
        startAloud();
      });
      await until(q, () => window.plays.length === 1 && document.getElementById("readerView").classList.contains("aloud"));
      // While it narrates, the time left is the voice's, as the phone's
      // player and the car count it: 15 characters a second over the speed.
      const voiced = await q.evaluate(() => {
        const was = aloud.items;
        aloud.items = was.map((x) => x.repeat(40));
        store(RATE_KEY, 0.5);
        setAloud("playing", aloud.index);
        const next = Waypage.reader.partBlocks().find((x) => x > aloud.map[aloud.index]);
        let chars = 0;
        for (let i = aloud.index; i < aloud.items.length && !(next != null && aloud.map[i] >= next); i++) chars += aloud.items[i].length;
        const want = Math.max(1, Math.ceil(chars / 7.5 / 60));
        store(RATE_KEY, 1);
        aloud.items = was;
        return { want, shown: document.getElementById("readSection").innerText };
      });
      assert.ok(voiced.want > 1, "too short to tell: " + voiced.want);
      assert.match(voiced.shown, new RegExp("\\b" + voiced.want + " min left in section"), JSON.stringify(voiced));
      if (await q.locator("#skimBar").isHidden()) await q.locator("#readSection").click();
      await q.locator("#skimBar:not([hidden])").waitFor();
      const t2 = await q.locator("#skimTrack").boundingBox();
      await q.mouse.move(t2.x + 4, t2.y + t2.height / 2);
      await q.mouse.down();
      for (let x = t2.x + 4; x < t2.x + t2.width * 0.8; x += 20) await q.mouse.move(x, t2.y + t2.height / 2);
      await q.mouse.up();
      await until(q, () => window.plays.length === 2);
      assert.ok(await q.evaluate(() => window.plays[1] > window.plays[0] + 5), "the voice didn't move to the skim");
      const back = await q.locator("#jumpBack").boundingBox(), bar = await q.locator("#skimBar").boundingBox();
      assert.ok(back.y + back.height <= bar.y, "Back is under the bar");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("on a phone the sidebar keeps the bottom bar on screen, and a swipe goes between feeds (1.45.5)", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => {
        const now = Date.now(), post = (n) => ({ id: "s" + n, url: "https://example.org/p/" + n, title: "Post " + n, date: now - n * 36e5 });
        localStorage.setItem("waypage.feeds", JSON.stringify([
          { url: "https://a.example/feed.xml", title: "Alpha", days: 7, mode: "show", checkedAt: now, items: [1, 2, 3, 4, 5, 6, 7, 8].map(post) },
          { url: "https://b.example/rss", title: "Beta", days: 7, mode: "show", checkedAt: now, items: [9, 10].map(post) }]));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => goPlace("feeds"));
      await q.evaluate(() => openSide());
      await q.waitForTimeout(900);
      const bar = await q.evaluate(() => [innerHeight, document.querySelector(".save-bar").getBoundingClientRect().bottom]);
      assert.deepStrictEqual(bar, [844, 844], "the bottom bar went off screen");
      await q.evaluate(() => closeSide());
      await q.waitForTimeout(600);
      const cdp = await ctx.newCDPSession(q);
      const swipe = async (x0, x1) => {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: 500 }] });
        for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + (x1 - x0) * i / 8, y: 500 }] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await q.waitForTimeout(900);
        return q.evaluate(() => state.feed);
      };
      assert.strictEqual(await swipe(300, 80), "https://a.example/feed.xml");
      assert.strictEqual(await swipe(300, 80), "https://b.example/rss");
      assert.strictEqual(await swipe(80, 300), "https://a.example/feed.xml");
      // Mid-swipe the chips and the search field stay put and the posts follow (1.45.6).
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 300, y: 500 }] });
      for (let i = 1; i <= 4; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 300 - i * 25, y: 500 }] });
      const mid = await q.evaluate(() => ["#feeds .feed-chips", "#feeds .post-search", "#feeds .feed-head"].map((s) => document.querySelector(s).style.transform));
      assert.ok(mid[0] === "" && mid[1] === "" && /^translateX\(-\d+px\)$/.test(mid[2]), JSON.stringify(mid));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await ctx.close();
    });

    await test("Look up finds a selected word in a dictionary added in Settings, offline and safely (1.45.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => openSection("reading"));
      const dir = path.join(__dirname, "fixtures", "dict");
      await q.locator("#dictSection input[type=file]").setInputFiles(fs.readdirSync(dir).map((f) => path.join(dir, f)));
      await q.locator("#dictSection .choice-label", { hasText: "Tiny English" }).waitFor();
      const found = await q.evaluate(async () => (await Waypage.dict.lookup("children")).map((x) => x.word).concat((await Waypage.dict.lookup("Apple")).map((x) => x.word)));
      assert.deepStrictEqual(found, ["child", "Apple", "apple"]);
      const safe = await q.evaluate(async () => Waypage.dict.show((await Waypage.dict.lookup("book"))[0].parts[0]).innerHTML);
      assert.strictEqual(safe, "<b>book</b><br>Printed pages bound together.");
      await q.goto(ROOT);
      await q.fill("#saveUrl", ROOT + "test/fixtures/chapters.html");
      await q.press("#saveUrl", "Enter");
      await q.locator(".page-card", { hasText: "Night Crossing" }).first().click();
      await q.locator("#readerView:not([hidden])").waitFor();
      await q.frameLocator("#readerFrame").locator("p", { hasText: "apple" }).first().evaluate((el) => {
        const t = [...el.childNodes].find((n) => n.nodeType === 3 && n.data.includes("apple"));
        const r = el.ownerDocument.createRange();
        r.setStart(t, t.data.indexOf("apple"));
        r.setEnd(t, t.data.indexOf("apple") + 5);
        el.ownerDocument.getSelection().removeAllRanges();
        el.ownerDocument.getSelection().addRange(r);
      });
      await q.locator(".read-here .sel-lookup:not([hidden])").click();
      await q.locator(".dict-entry").first().waitFor();
      assert.match(await q.locator("#readingBody").innerText(), /A round fruit/);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a library of 400 clips draws every card as it is scrolled", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const list = [];
        for (let i = 0; i < 400; i++) list.push({ id: "big" + String(i).padStart(4, "0"), url: "https://example.com/" + i, title: "Clip " + i, site: "example.com", savedAt: 1e12 - i, minutes: 3, mode: "links", at: 0, finished: false });
        await window.Waypage.store.writeIndex(list);
      });
      await q.reload();
      await q.locator(".page-card").first().waitFor();
      await q.waitForTimeout(600);
      const atFirst = await q.evaluate(() => document.querySelectorAll(".library .page-card").length);
      assert.ok(atFirst < 400, "the first screen stops short: " + atFirst);
      for (let i = 0; i < 14; i++) {
        await q.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await q.waitForTimeout(250);
      }
      await q.waitForFunction(() => document.querySelectorAll(".library .page-card").length >= 400, null, { timeout: 15000 });
      // A search starts again from the first screen (1.28.4).
      await q.evaluate(() => { scrollTo(0, 0); $("librarySearch").value = "Clip 3"; onSearch(); });
      await q.waitForTimeout(500);
      const found = await q.evaluate(() => document.querySelectorAll(".library .page-card").length);
      assert.ok(found > 0 && found <= 30, "a search draws a first screen: " + found);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Highlights lists a screen of clips first, the rest as it is scrolled (1.28.4)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const list = [];
        for (let i = 0; i < 90; i++) list.push({ id: "hl" + i, url: "https://example.com/h" + i, title: "Marked " + i, site: "example.com", savedAt: 1e12 - i, minutes: 3, mode: "links", at: 0, finished: false, marks: [{ id: "m" + i, text: "Words of note " + i, at: 1e12 - i }] });
        await window.Waypage.store.writeIndex(list);
      });
      await q.reload();
      await q.evaluate(() => goPlace("highlights"));
      await q.locator("#highlights .hl-clip").first().waitFor();
      await q.waitForTimeout(400);
      const first = await q.evaluate(() => document.querySelectorAll("#highlights .hl-clip").length);
      assert.ok(first < 90, "the first screen stops short: " + first);
      for (let i = 0; i < 6; i++) {
        await q.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        await q.waitForTimeout(250);
      }
      await q.waitForFunction(() => document.querySelectorAll("#highlights .hl-clip").length === 90, null, { timeout: 10000 });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a collection's new-chapters badge saves them without opening it", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async (next) => {
        const list = [0, 1].map((i) => ({ id: "ser" + i, url: "https://example.com/ch" + i, title: "Chapter " + (i + 1), site: "example.com", savedAt: 1000 + i, minutes: 3, mode: "links", at: 0, finished: false, folder: "Series A", folderAt: i, next }));
        await window.Waypage.store.writeIndex(list);
        localStorage.setItem("waypage.newChapters", JSON.stringify({ "series a": { count: 1, at: 2000 } }));
      }, ARTICLE);
      await q.reload();
      const pip = q.locator(".tile-new").first();
      await pip.waitFor();
      assert.strictEqual(await pip.getAttribute("aria-label"), "Save 1 new clip of Series A");
      await pip.click();
      await until(q, async () => (await window.Waypage.store.readIndex()).length === 3);
      assert.ok(await q.evaluate(() => document.getElementById("readerView").hidden), "the collection or reader opened");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a deleted chapter of a Website sync collection doesn't come back as new, and Keep makes way for the next ones (Daniel's ask)", async () => {
      const q = await page(browser, 390);
      q.on("dialog", (d) => d.accept());
      const all = [0, 1, 2, 3, 4].map((i) => "https://example.com/story/ch" + i);
      await q.evaluate(async (all) => {
        const list = [0, 1, 2].map((i) => ({ id: "st" + i, url: all[i], title: "Chapter " + (i + 1), site: "example.com", savedAt: 1000 + i, minutes: 3, mode: "links", at: 0, finished: false, folder: "Story B", folderAt: i, source: "https://example.com/story" }));
        await window.Waypage.store.writeIndex(list);
        localStorage.setItem("waypage.newChapters", JSON.stringify({ "story b": { count: 2, at: Date.now(), all } }));
      }, all);
      await q.reload();
      await until(q, () => state.pages.length === 3);
      assert.strictEqual(await q.evaluate(() => freshCount("Story B")), 2);
      await q.evaluate(() => deletePage(state.pages.find((p) => p.id === "st2"), "keys"));
      await until(q, () => !state.pages.some((p) => p.id === "st2"));
      assert.strictEqual(await q.evaluate(() => freshCount("Story B")), 2, "the deleted chapter counts as new");
      // Keep 2: the read chapter goes, and the next one after the deleted one is saved.
      const saved = await q.evaluate(async () => {
        let got = null;
        saveAll = async (urls) => { got = urls; };
        state.pages.find((p) => p.id === "st0").finished = true;
        setKeepFor("Story B", 2);
        await keepUp("Story B");
        return { got, ids: folderPages("Story B").map((p) => p.id) };
      });
      assert.deepStrictEqual(saved.ids, ["st1"]);
      assert.deepStrictEqual(saved.got, [all[3]]);
      assert.strictEqual(await q.evaluate(() => freshCount("Story B")), 2, "the read chapter that was deleted counts as new");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Website sync doesn't count or save chapters before the last one you have", async () => {
      const q = await page(browser, 390);
      const all = [0, 1, 2, 3, 4, 5].map((i) => "https://example.com/tale/ch" + i);
      await q.evaluate(async (all) => {
        const list = [2, 4].map((i, n) => ({ id: "tl" + i, url: all[i], title: "Chapter " + (i + 1), site: "example.com", savedAt: 1000 + n, minutes: 3, mode: "links", at: 0, finished: false, folder: "Story C", folderAt: n, source: "https://example.com/tale" }));
        await window.Waypage.store.writeIndex(list);
        localStorage.setItem("waypage.newChapters", JSON.stringify({ "story c": { count: 4, at: Date.now(), all } }));
      }, all);
      await q.reload();
      await until(q, () => state.pages.length === 2);
      assert.strictEqual(await q.evaluate(() => freshCount("Story C")), 1, "only chapters after the last saved are new");
      const got = await q.evaluate(async () => {
        let urls = null;
        saveAll = async (u) => { urls = u; };
        saveNewChapters("Story C");
        return urls;
      });
      assert.deepStrictEqual(got, [all[5]]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("the sidebar shows the favourites, Favourites, then Collections and Clips (1.14.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const c = (i, more) => ({ id: "fv" + i, url: "https://example.com/fv" + i, title: "Clip " + i, site: "example.com", savedAt: 1000 + i, minutes: 3, mode: "links", at: 0, finished: false, ...more });
        await window.Waypage.store.writeIndex([
          c(1, { folder: "Trips", folderAt: 0, folderFav: true, folderFavAt: 50 }),
          c(2, { folder: "Unloved", folderAt: 0 }),
          c(3, { fav: true, favAt: 60 }),
          c(4),
        ]);
      });
      await q.reload();
      await q.locator(".page-card").first().waitFor();
      await q.click("#sideBtn");
      const labels = await q.locator("#sidebar .side-item .side-label").allTextContents();
      assert.deepStrictEqual(labels.slice(0, 6), ["Library", "Trips", "Clip 3", "Favourites", "Collections", "Clips"], labels.join(", "));
      assert.ok(!labels.includes("Unloved") && !labels.includes("Files"), labels.join(", "));
      assert.strictEqual(await q.locator("#sidebar > .side-version").last().textContent(), "Version " + await q.evaluate(() => APP_VERSION), "the sidebar ends with the app version");
      await q.locator("#sidebar .side-item", { hasText: "Collections" }).click();
      await q.locator("#sidebar").waitFor({ state: "hidden" });
      await until(q, () => document.querySelectorAll(".library .tile, .library [data-name]").length > 0 && !document.querySelector(".library .page-card:not([data-name])"));
      // Library from inside Collections goes back to the library (1.20.0).
      await q.waitForTimeout(500);
      await q.click("#sideBtn");
      await q.locator("#sidebar .side-item", { hasText: "Library" }).click();
      await until(q, () => !state.part && !state.side && !(history.state && history.state.view));
      // Favourites from inside Collections: the library's favourites filter.
      await q.waitForTimeout(400);
      await q.evaluate(() => openPart("collections"));
      await q.waitForTimeout(400);
      await q.click("#sideBtn");
      await q.locator("#sidebar .side-item", { hasText: "Favourites" }).click();
      await until(q, () => state.filter === "favourites" && !state.part && !state.side && !(history.state && history.state.view));
      await q.click("#sideBtn");
      assert.strictEqual(await q.locator("#sidebar .side-item[aria-current]", { hasText: "Favourites" }).count(), 1, "Favourites isn't marked as open");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("feeds: no count beside a feed in the sidebar, and picked posts save together (1.20.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => {
        const now = Date.now();
        localStorage.setItem("waypage.feeds", JSON.stringify([{ url: "https://example.com/feed", title: "Example News", days: 7,
          items: [1, 2, 3].map((i) => ({ id: "p" + i, url: "https://example.com/post" + i, title: "Post " + i, date: now - i * 60000 })) }]));
      });
      await q.reload();
      await q.click("#sideBtn");
      const feedRow = q.locator("#sidebar .side-item", { hasText: "Example News" });
      await feedRow.waitFor();
      assert.strictEqual(await feedRow.locator(".side-n").count(), 0, "a count shows beside the feed");
      await feedRow.click();
      await q.locator("#feeds .post", { hasText: "Post 1" }).waitFor();
      await q.waitForTimeout(400);
      assert.strictEqual(await q.locator("#feeds .feed-select").count(), 0, "Feeds still has a Select button");
      await q.locator("#feeds .post", { hasText: "Post 1" }).locator(".post-open").hover();
      await q.mouse.down();
      await q.waitForTimeout(650);
      await q.mouse.up();
      await until(q, () => document.body.classList.contains("picking-posts") && !document.getElementById("selOpen").hidden);
      assert.ok(await q.locator("#selOpen").isVisible() && !(await q.locator("#selTags").isVisible()));
      assert.strictEqual(await q.textContent("#selectCount"), "1 post picked", "holding a post doesn't pick it");
      await q.locator("#feeds .post", { hasText: "Post 3" }).locator(".post-open").click();
      assert.strictEqual(await q.textContent("#selectCount"), "2 posts picked");
      const saved = await q.evaluate(async () => {
        const got = [];
        window.saveFeedPosts = (list) => { got.push(...list.map((x) => x.it.url)); };
        await savePickedPosts();
        return got;
      });
      assert.deepStrictEqual(saved.sort(), ["https://example.com/post1", "https://example.com/post3"]);
      await until(q, () => !state.feedPick && !document.body.classList.contains("selecting"));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Feeds and Newsletters: the search field finds posts and emails, and leaving empties it", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => {
        const now = Date.now();
        localStorage.setItem("waypage.feeds", JSON.stringify([
          { url: "https://example.com/feed", title: "Example News", days: 7, checkedAt: now,
            items: [{ id: "a", url: "https://example.com/a", title: "Zeppelins return", summary: "Airships over the bay", date: now - 60000 },
              { id: "b", url: "https://example.com/b", title: "Café opens", date: now - 120000 }] },
          { url: "https://kill-the-newsletter.com/feeds/abc123.xml", title: "Letters", days: 30, checkedAt: now,
            items: [{ id: "m", url: "https://kill-the-newsletter.com/feeds/abc123/entries/m1.html", title: "Weekly roundup", summary: "Ten links about gardens", date: now - 60000 },
              { id: "n", url: "https://kill-the-newsletter.com/feeds/abc123/entries/m2.html", title: "Hello there", date: now - 90000 }] }]));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => goPlace("feeds"));
      await q.locator("#feeds .post", { hasText: "Zeppelins" }).waitFor();
      assert.ok(await q.locator("#feeds .post-search").isVisible(), "no search field in Feeds");
      assert.strictEqual(await q.locator("#viewBtn").isVisible(), false);
      await q.click("#feeds .post-search input");
      await q.keyboard.type("airship");
      await until(q, () => document.querySelectorAll("#feeds .post").length === 1);
      assert.match(await q.textContent("#feeds .feed-head .meta"), /1 post found/);
      await q.keyboard.type("x");
      await q.locator("#feeds .hl-none", { hasText: "No posts match that." }).waitFor();
      await q.fill("#feeds .post-search input", "cafe");
      await until(q, () => document.querySelectorAll("#feeds .post").length === 1 && document.querySelector("#feeds .post").textContent.includes("Café"));
      await q.keyboard.press("Escape");
      await until(q, () => document.querySelectorAll("#feeds .post").length === 2);
      await q.keyboard.press("Escape");
      await until(q, () => !document.querySelector("#feeds .post-search").hidden && !document.activeElement.closest(".post-search"));
      await q.evaluate(() => goPlace("newsletters"));
      await q.locator("#newsletters .post", { hasText: "Weekly roundup" }).waitFor();
      await q.click("#newsletters .post-search input");
      await q.keyboard.type("gardens");
      await until(q, () => document.querySelectorAll("#newsletters .post").length === 1);
      assert.match(await q.textContent("#newsletters .feed-head .meta"), /1 email found/);
      await q.evaluate(() => goPlace("feeds"));
      await until(q, () => document.querySelectorAll("#feeds .post").length === 2 && document.querySelector("#feeds .post-search input").value === "");
      await q.evaluate(() => goPlace("newsletters"));
      await until(q, () => document.querySelectorAll("#newsletters .post").length === 2 && document.querySelector("#newsletters .post-search input").value === "");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Notifications: off, each post or all together, feeds kept quiet, and a notification's Save (1.30.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => {
        localStorage.setItem("waypage.feeds", JSON.stringify([{ url: "https://example.com/feed", title: "Example News", days: 7, mode: "show", folder: "News", checkedAt: Date.now(), items: [] }]));
      });
      await q.reload();
      const sent = await q.evaluate(async () => {
        const P = window.Waypage.platform;
        P.native = true;
        const got = [];
        P.feedChecks.watch = (list, ask, notes) => got.push(notes);
        openSettings();
        openSection("notifications");
        await new Promise((r) => setTimeout(r, 300));
        document.querySelector("#sectionBody .pick-row .dropdown-btn").click();
        await new Promise((r) => setTimeout(r, 300));
        [...document.querySelectorAll("#sectionBody .dropdown-item")].find((b) => b.textContent.includes("All together")).click();
        await new Promise((r) => setTimeout(r, 1200));
        [...document.querySelectorAll("#sectionBody .row")].find((r) => r.textContent.includes("Example News")).querySelector("input").click();
        await new Promise((r) => setTimeout(r, 1200));
        [...document.querySelectorAll("#sectionBody .row")].find((r) => r.textContent.includes("New posts from")).querySelector("input").click();
        for (let i = 0; i < 40 && got.length < 3; i++) await new Promise((r) => setTimeout(r, 100));
        return { got, rows: document.querySelectorAll("#sectionBody .row").length };
      });
      assert.deepStrictEqual(sent.got.map((n) => n.style), ["together", "together", "off"]);
      assert.deepStrictEqual(sent.got[1].quiet, ["https://example.com/feed"]);
      assert.strictEqual(sent.rows, 1, "the rest stays while notifications are off");
      const saved = await q.evaluate(async () => {
        const got = [];
        window.saveFeedPosts = (list) => { got.push(...list.map((x) => x.f.url + " " + x.it.url)); };
        window.Waypage.platform.feedChecks.news = async () => ({ feeds: [], open: true, feed: "https://example.com/feed", save: "https://example.com/post9" });
        await takeFeedNews();
        return { got, place: state.place, feed: state.feed };
      });
      assert.deepStrictEqual(saved, { got: ["https://example.com/feed https://example.com/post9"], place: "feeds", feed: "https://example.com/feed" });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("the app icon's shortcuts search, and save the copied link (1.14.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate((url) => {
        window.Waypage.platform.widgets.take = async () => ({ kind: "paste" });
        window.Waypage.platform.widgets.copied = async () => "Look at this " + url;
      }, ARTICLE);
      await q.evaluate(() => takeWidget());
      await q.locator(".page-card", { hasText: "The Long Haul Flight" }).first().waitFor({ timeout: 10000 });
      await q.evaluate(() => { window.Waypage.platform.widgets.take = async () => ({ kind: "search" }); });
      await q.evaluate(() => takeWidget());
      await until(q, () => document.activeElement && document.activeElement.id === "librarySearch");
      await q.evaluate(() => { window.Waypage.platform.widgets.take = async () => ({ kind: "reading" }); });
      await q.evaluate(() => takeWidget());
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Storage saves every highlight as one Markdown file (1.14.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const c = (i, marks) => ({ id: "hl" + i, url: "https://example.com/hl" + i, title: "Clip " + i, site: "example.com", savedAt: 1000 + i, minutes: 3, mode: "links", at: 0, finished: false, marks });
        await window.Waypage.store.writeIndex([
          c(1, [{ id: "a", text: "The older one", at: 10 }]),
          c(2, [{ id: "b", text: "The newer one", note: "Worth a look", at: 20 }]),
          c(3),
        ]);
      });
      await q.reload();
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Storage" }).click();
      const [dl] = await Promise.all([q.waitForEvent("download"), q.locator(".row", { hasText: "Save all highlights" }).click()]);
      assert.ok(/^Waypage highlights \d{4}-\d\d-\d\d\.md$/.test(dl.suggestedFilename()), dl.suggestedFilename());
      const text = fs.readFileSync(await dl.path(), "utf8");
      assert.ok(text.indexOf("# Clip 2") < text.indexOf("# Clip 1") && text.indexOf("# Clip 2") >= 0, text);
      assert.ok(/> The newer one\n\nWorth a look/.test(text) && !/Clip 3/.test(text), text);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a page that's gone saves from the Internet Archive's copy (1.15.0)", async () => {
      const q = await page(browser, 390);
      const gone = ROOT + "test/fixtures/gone-article.html";
      const article = fs.readFileSync(path.join(__dirname, "fixtures", "article.html"), "utf8")
        .replace("<body>", '<body><!-- BEGIN WAYBACK TOOLBAR INSERT --><div id="wm-ipp">Wayback toolbar zzqq</div><!-- END WAYBACK TOOLBAR INSERT -->');
      await q.evaluate((article) => {
        const P = window.Waypage.platform, real = P.fetchText;
        P.fetchText = async (url, o) => {
          if (url.startsWith("https://archive.org/wayback/available?url=")) {
            const asked = decodeURIComponent(url.split("url=")[1]);
            return { status: 200, url, text: JSON.stringify({ archived_snapshots: { closest: { available: true, status: "200", timestamp: "20240305120000", url: "http://web.archive.org/web/20240305120000/" + asked } } }) };
          }
          if (url.startsWith("https://web.archive.org/web/")) return { status: 200, url, text: article };
          return real(url, o);
        };
      }, article);
      await q.fill("#saveUrl", gone);
      await q.press("#saveUrl", "Enter");
      await q.locator("#downloadsBtn").click();
      const btn = q.locator(".failed button", { hasText: "Archived copy" });
      await btn.waitFor({ timeout: 10000 });
      assert.strictEqual(await q.locator(".failed button", { hasText: "Try again" }).count(), 0);
      await btn.click();
      await until(q, async () => (await window.Waypage.store.readIndex()).length === 1, null, 15000);
      const meta = await q.evaluate(async () => (await window.Waypage.store.readIndex())[0]);
      assert.strictEqual(meta.url, gone);
      assert.strictEqual(meta.archived, Date.UTC(2024, 2, 5, 12, 0, 0));
      assert.strictEqual(meta.site, "localhost");
      const html = await q.evaluate((id) => window.Waypage.store.readPage(id), meta.id);
      assert.ok(/Internet Archive's copy of localhost/.test(html), "the footer doesn't say it's archived");
      assert.ok(!/zzqq/.test(html), "the Wayback toolbar was kept");
      assert.ok(html.includes('href="' + gone + '"'), "Read the original isn't the page's own address");
      const errs = q.errors.filter((e) => !/gone-article/.test(e));
      assert.deepStrictEqual(errs, [], errs.join(" | "));
      await q.context().close();
    });

    // The notification's wake lock lapses after 10 minutes unless the app is
    // heard from, and a chapter drawing for minutes changes nothing on it, so
    // while anything is saving the notification is told again every minute.
    await test("while a save runs, Downloads tells the notification again every minute, then stops", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      const q = await ctx.newPage();
      await q.clock.install();
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => {
        window.__told = []; window.__stopped = 0;
        window.Waypage.platform.downloads.update = (o) => window.__told.push(o.title);
        window.Waypage.platform.downloads.stop = () => window.__stopped++;
        state.saving.push({ ...newJob("https://comix.to/title/x/1-chapter-1"), waiting: false, drawing: true });
        paintDownloads();
      });
      await q.clock.runFor(150000);
      const busy = await q.evaluate(() => window.__told.length);
      assert.ok(busy >= 3, "told once and again each minute: " + busy);
      await q.evaluate(() => { state.saving = []; paintDownloads(); window.__told = []; });
      await q.clock.runFor(150000);
      const after = await q.evaluate(() => ({ told: window.__told.length, stopped: window.__stopped }));
      assert.strictEqual(after.stopped, 1, "the notification goes when nothing is left");
      assert.strictEqual(after.told, 0, "and isn't told again after that");
      await ctx.close();
    });

    // While something saves with the app away, the WebView is told it is
    // shown, so its timers keep pace (DownloadsPlugin). The page mustn't take
    // that for the person coming back: the app lock, sync and an update all
    // act on it.
    await test("a page shown only for saving still counts as away: one hidden, one shown, nothing pretended", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      const q = await ctx.newPage();
      await q.clock.install();
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => {
        window.__seen = [];
        document.addEventListener("visibilitychange", () => window.__seen.push(document.visibilityState + ":" + document.hidden));
        Waypage.platform.setAway(true);
        window.__during = document.hidden;
        // What Chromium sends when the window is said to be shown again.
        document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      });
      await q.clock.runFor(70000);
      const got = await q.evaluate(() => {
        Waypage.platform.setAway(false);
        document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
        return { seen: window.__seen, during: window.__during, after: document.hidden, note: Waypage.platform.log.list().filter((x) => x.kind === "background").map((x) => x.msg) };
      });
      assert.deepStrictEqual(got.seen, ["hidden:true", "visible:false"], "told once it went, once it came back, nothing pretended");
      assert.strictEqual(got.during, true);
      assert.strictEqual(got.after, false);
      assert.deepStrictEqual(got.note, ["away 70 s: timers ran 7 of 7 times"]);
      await ctx.close();
    });

    await test("Report a problem lists a failed save and opens an issue without the address's query", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => { window.__opened = []; window.Waypage.platform.openOutside = (u) => window.__opened.push(u); });
      await q.fill("#saveUrl", ROOT + "test/fixtures/nothing-here.html?token=secret"); await q.press("#saveUrl", "Enter");
      await until(q, () => window.Waypage.platform.log.list().length > 0);
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Report a problem" }).click();
      await q.locator(".report-log").waitFor();
      const log = await q.locator(".report-log").innerText();
      assert.ok(/localhost/.test(log), "the failed save isn't listed: " + log);
      await q.fill(".report-field", "Saving fails");
      await q.locator(".row", { hasText: "Open an issue" }).click();
      const url = await q.evaluate(() => window.__opened[0] || "");
      assert.ok(url.startsWith("https://github.com/danielnoam/waypage/issues/new?"), url);
      const body = decodeURIComponent(url);
      assert.ok(/Saving fails/.test(body) && /Waypage \d/.test(body), "the report says what and which version");
      assert.ok(!/secret/.test(body), "the token was left in");
      const errs = q.errors.filter((e) => !/nothing-here/.test(e));
      assert.deepStrictEqual(errs, [], errs.join(" | "));
      await q.context().close();
    });

    await test("Recover Notes and Highlights finds a highlight that moved and puts it back", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const C = window.Waypage;
        await C.store.writePage("rc1", '<!doctype html><html><body><div class="co-body"><p>First paragraph about foxes.</p><p>Second paragraph about hounds.</p></div></body></html>', {});
        state.pages.unshift({ id: "rc1", title: "Fox article", url: "https://x.test/a", site: "x.test", bytes: 100, savedAt: Date.now(), marks: [{ id: "m1", block: 0, start: 0, endBlock: 0, end: 6, text: "hounds", at: 1 }] });
        await C.store.writeIndex(state.pages);
        renderLibrary();
      });
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Report a problem" }).click();
      assert.strictEqual(await q.locator(".recover-item").count(), 0, "it looked before it was asked");
      await q.locator(".recover-go").click();
      const item = q.locator(".recover-item", { hasText: "hounds" });
      await item.waitFor();
      await item.locator("button", { hasText: "Put it back" }).click();
      await until(q, () => state.pages.find((p) => p.id === "rc1").marks[0].block === 1);
      await q.locator(".recover-item").waitFor({ state: "detached" });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Look for deleted notes finds a note whose entry is gone and brings it back as a new one", async () => {
      const q = await page(browser, 390);
      // Its files are here, but no library entry names it.
      await q.evaluate(async () => {
        const C = window.Waypage;
        await C.store.writePage("lost1", '<!doctype html><html><body><header class="co-head"><h1>Debate 1</h1></header><div class="co-body"></div></body></html>', {});
        await C.store.writeNote("lost1", { v: 1, sheets: [{ bg: "paper" }, { bg: "paper" }, { bg: "paper" }] });
        await C.store.writeInk("lost1", { v: 1, pages: { 1: [{ id: "s1", t: "p", c: "#000", w: 0.004, p: [0.1, 0.1, 0.5, 0.2, 0.2, 0.5] }] } });
      });
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Report a problem" }).click();
      assert.strictEqual(await q.locator(".recover-item").count(), 0, "it looked before it was asked");
      await q.locator(".recover-look").click();
      const item = q.locator(".recover-item", { hasText: "Debate 1" });
      await item.waitFor();
      assert.ok(/3 sheets/.test(await item.innerText()) && /1 stroke/.test(await item.innerText()), await item.innerText());
      await item.locator("button", { hasText: "Bring back" }).click();
      await until(q, () => state.pages.some((p) => p.note && p.title === "Debate 1"));
      const made = await q.evaluate(async () => {
        const p = state.pages.find((x) => x.note && x.title === "Debate 1");
        const note = await window.Waypage.store.readNote(p.id);
        const ink = await window.Waypage.store.readInk(p.id);
        return { fresh: p.id !== "lost1", sheets: note.sheets.length, strokes: ink.pages[1].length };
      });
      assert.deepStrictEqual(made, { fresh: true, sheets: 3, strokes: 1 });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Record timings notes a page opening and its sheets, and the report carries them (Unreleased)", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ARTICLE); await q.press("#saveUrl", "Enter");
      await until(q, async () => (await window.Waypage.store.readIndex()).length === 1);
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Report a problem" }).click();
      await q.locator("label.row", { hasText: "Record timings" }).click();
      await q.locator(".row", { hasText: "Copy the timings" }).waitFor();
      await q.evaluate(() => { history.back(); history.back(); });
      await until(q, () => !document.querySelector("#settingsView") || document.getElementById("settingsView").hidden || !document.getElementById("settingsView").offsetParent);
      await q.evaluate(() => openPage(state.pages[0].id));
      await until(q, () => !document.getElementById("readerContents").hidden || !document.getElementById("readerFrame").classList.contains("unready"));
      await q.evaluate(() => openSheet("contents"));
      const text = await q.evaluate(() => reportText());
      assert.ok(/Timings \(ms/.test(text) && /\d+ open \d+ characters/.test(text) && /\d+ shown/.test(text) && /sheet contents/.test(text), text.slice(-600));
      await q.evaluate(() => { localStorage.setItem("waypage.recordTimings", "false"); timingWatch(false); timing.rows = []; });
      assert.ok(!/Timings \(ms/.test(await q.evaluate(() => reportText())), "off still reports timings");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a Pocket export imports with its tags, archived clips finished", async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waypage-"));
      const file = path.join(dir, "ril_export.html");
      fs.writeFileSync(file, '<!DOCTYPE html><html><head><title>Pocket Export</title></head><body><h1>Unread</h1><ul><li><a href="' + ARTICLE + '" time_added="1700000100" tags="travel,air">The Long Haul Flight</a></li></ul><h1>Read Archive</h1><ul><li><a href="' + PICTURES + '" time_added="1700000000" tags="">Clouds</a></li></ul></body></html>');
      const q = await page(browser, 390);
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Storage" }).click();
      await q.locator("#backupSection input[type=file]").setInputFiles(file);
      await q.locator(".import-sheet").waitFor();
      await q.locator(".import-sheet .seg-item", { hasText: "All" }).click();
      await q.locator(".import-go").click();
      await until(q, async () => (await window.Waypage.store.readIndex()).length === 2, null, 20000);
      const got = await q.evaluate(async () => (await window.Waypage.store.readIndex()).map((x) => [x.url, x.tags || [], !!x.finished]));
      const art = got.find((x) => x[0] === ARTICLE), pic = got.find((x) => x[0] === PICTURES);
      assert.deepStrictEqual(art && art[1], ["travel", "air"]);
      assert.strictEqual(art[2], false);
      assert.strictEqual(pic && pic[2], true, "the archived one is finished");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    await test("Kindle's My Clippings.txt adds highlights to the book in the library, placed when it opens (2026-11)", async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waypage-"));
      const file = path.join(dir, "My Clippings.txt");
      const entry = (book, kind, loc, words) => [book, "- Your " + kind + " on Location " + loc + " | Added on Monday, March 4, 2024 10:15:32 AM", "", words, "=========="].join("\r\n");
      fs.writeFileSync(file, "﻿" + [
        entry("Plain Chapters (Ada Writer)", "Highlight", "10-12", "A later scene begins. A later scene begins."),
        entry("Plain Chapters (Ada Writer)", "Note", "12", "Where it turns"),
        entry("Another Book (Someone)", "Highlight", "5-6", "Not here."),
      ].join("\r\n") + "\r\n");
      const q = await page(browser, 390);
      const bytes = [...epubBytes()];
      await q.evaluate(async (b) => { askKeep = async () => false; await openFile(new File([new Uint8Array(b)], "plain.epub", { type: "application/epub+zip" }), null, false); }, bytes);
      await until(q, () => state.pages.length === 1);
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Storage" }).click();
      await q.locator("#backupSection input[type=file]").setInputFiles(file);
      await q.locator(".import-sheet").waitFor();
      assert.ok(/Not in your library/.test(await q.locator(".import-sheet").textContent()));
      await q.locator(".import-go", { hasText: "Add 1 highlight" }).click();
      await until(q, async () => ((await window.Waypage.store.readIndex())[0].marks || []).length === 1);
      const kept = await q.evaluate(async () => (await window.Waypage.store.readIndex())[0].marks[0]);
      assert.deepStrictEqual([kept.text, kept.note, kept.end], ["A later scene begins. A later scene begins.", "Where it turns", 0]);
      await q.evaluate(() => { history.back(); history.back(); });
      await q.evaluate(() => openPage(state.pages[0].id));
      await until(q, () => state.pages[0].marks[0].end > 0, null, 15000);
      assert.strictEqual(await q.frameLocator("#readerFrame").locator("mark.co-mark").count() > 0, true);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    await test("an OPML file follows its feeds, shown not saved, and saves back out (1.32.0)", async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waypage-"));
      const file = path.join(dir, "subscriptions.opml");
      fs.writeFileSync(file, '<?xml version="1.0"?><opml version="1.0"><body><outline text="Travel"><outline type="rss" text="Sky &amp; Sea" xmlUrl="https://a.example/feed.xml"/></outline><outline type="rss" text="B" xmlUrl="https://b.example/rss"/><outline type="rss" text="Bad" xmlUrl="javascript:alert(1)"/></body></opml>');
      const q = await page(browser, 390);
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Storage" }).click();
      await q.locator("#backupSection input[type=file]").setInputFiles(file);
      await until(q, () => JSON.parse(localStorage.getItem("waypage.feeds") || "[]").length === 2);
      const got = await q.evaluate(() => JSON.parse(localStorage.getItem("waypage.feeds")).map((f) => [f.url, f.title, f.folder, f.mode]));
      assert.deepStrictEqual(got, [["https://a.example/feed.xml", "Sky & Sea", "Travel", "show"], ["https://b.example/rss", "B", "B", "show"]]);
      const out = await q.evaluate(() => window.Waypage.imports.opml(window.Waypage.imports.writeOpml(JSON.parse(localStorage.getItem("waypage.feeds")))));
      assert.deepStrictEqual(out.map((f) => f.url), ["https://a.example/feed.xml", "https://b.example/rss"]);
      const errs = q.errors.filter((e) => !/a\.example|b\.example/.test(e));
      assert.deepStrictEqual(errs, [], errs.join(" | "));
      await q.context().close();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    await test("Before you go offline lists clips that aren't ready; dark themes dim pictures (1.32.0)", async () => {
      const q = await page(browser, 390, "night");
      await q.evaluate(async (url) => {
        await window.Waypage.store.writeIndex([
          { id: "rd1", url, title: "Clouds From Above", site: "localhost", savedAt: 1000, minutes: 1, mode: "previews", images: 2, missing: 2, bytes: 3000 },
          { id: "rd2", url: url + "?b", title: "Paywalled", site: "localhost", savedAt: 1001, minutes: 1, mode: "previews", cut: true, bytes: 3000 },
          { id: "rd3", url: url + "?c", title: "Fine", site: "localhost", savedAt: 1002, minutes: 1, mode: "previews", bytes: 3000 }]);
      }, PICTURES);
      await q.reload();
      assert.ok(await q.evaluate(() => document.documentElement.hasAttribute("data-dim-pictures")), "Night dims pictures");
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Saving" }).click();
      await q.locator("button", { hasText: "Get ready" }).click();
      await until(q, () => /aren't fully ready/.test(document.body.innerText), null, 20000);
      const rows = await q.locator(".settings-section .nav-row .choice-label").allInnerTexts();
      assert.ok(rows.includes("Clouds From Above") && rows.includes("Paywalled") && !rows.includes("Fine"), rows.join(", "));
      await q.locator(".nav-row", { hasText: "Appearance" }).click().catch(() => {});
      await q.evaluate(() => { localStorage.setItem("waypage.dimPictures", "false"); paintTheme(state.theme); });
      assert.ok(!(await q.evaluate(() => document.documentElement.hasAttribute("data-dim-pictures"))), "the switch turns it off");
      const errs = q.errors.filter((e) => !/localhost.*\?[bc]|offline/i.test(e));
      assert.deepStrictEqual(errs, [], errs.join(" | "));
      await q.context().close();
    });

    await test("a font added in Settings becomes the reading font, in the frame too, and goes again (1.33.0)", async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waypage-"));
      const file = path.join(dir, "My Font.woff2");
      fs.copyFileSync(path.join(__dirname, "..", "src", "fonts", "Lora.woff2"), file);
      const bad = path.join(dir, "fake.ttf");
      fs.writeFileSync(bad, "not a font at all");
      const q = await page(browser, 390);
      await q.evaluate(async (html) => {
        await window.Waypage.store.writeIndex([{ id: "ft1", url: "https://example.com/ft", title: "Fonts", site: "example.com", savedAt: 1000, minutes: 1, mode: "links", at: 0 }]);
        await window.Waypage.store.writePage("ft1", html, { id: "ft1" });
      }, "<!doctype html><html><body><h1>Fonts</h1><p>Some words to read.</p></body></html>");
      await q.reload();
      await q.evaluate(() => openSettings(false, "reading"));
      const input = q.locator("#sectionView input[type=file]:not([multiple])");
      await input.setInputFiles(bad);
      await until(q, () => /isn't a font/.test(document.body.innerText));
      await input.setInputFiles(file);
      await until(q, () => readingPrefs().font === "user:My Font.woff2");
      assert.ok(await q.evaluate(() => FONTS.some((f) => f.label === "My Font")));
      assert.ok(await q.evaluate(() => [...document.fonts].some((f) => f.family.replace(/"/g, "") === "Waypage My Font" && f.status === "loaded")));
      await q.evaluate(() => { closeSettings && closeSettings(); });
      await q.evaluate(() => openPage("ft1"));
      await until(q, () => { const d = document.getElementById("readerFrame").contentDocument; return d && [...d.fonts].some((f) => f.family.replace(/"/g, "") === "Waypage My Font"); });
      await q.reload();
      assert.strictEqual(await q.evaluate(() => readingPrefs().font), "user:My Font.woff2", "kept after a reload");
      await q.evaluate(() => { window.confirm = () => true; return removeFontFile("My Font.woff2"); });
      assert.strictEqual(await q.evaluate(() => readingPrefs().font), "serif");
      assert.deepStrictEqual(await q.evaluate(() => window.Waypage.store.listFonts()), []);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    await test("Storage offers to make room from finished clips with pictures", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async (url) => {
        await window.Waypage.store.writeIndex([{ id: "room1", url, title: "Clouds From Above", site: "localhost", savedAt: 1000, minutes: 1, mode: "previews", images: 1, imageBytes: 30000, bytes: 33000, finished: true }]);
      }, PICTURES);
      await q.reload();
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Storage" }).click();
      const go = q.locator(".room-go");
      await go.waitFor();
      assert.strictEqual(await go.isDisabled(), false);
      assert.ok(/1 clip you've finished/.test(await go.innerText()));
      assert.strictEqual(await q.locator(".room-big").count(), 0);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Back up the library pauses, stops, then runs to a file (1.47.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const pages = Array.from({ length: 20 }, (_, i) => ({ id: "b" + i, url: "https://example.org/" + i, title: "Clip " + i, site: "example.org", savedAt: 1000 + i, minutes: 1, mode: "previews", bytes: 1000 }));
        await window.Waypage.store.writeIndex(pages);
      });
      await q.reload();
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Storage" }).click();
      await q.locator("#backupRow").waitFor();
      await q.evaluate(() => { const o = C.backup.exportLibrary; C.backup.exportLibrary = (pg, on, f, gate) => o(pg, on, f, async () => { await new Promise((r) => setTimeout(r, 50)); return gate(); }); });
      await q.click("#backupRow");
      await q.click("#backupRow .btn-small");
      await q.waitForFunction(() => /^Paused/.test($("backupStatus").textContent));
      await q.click("#backupRow .danger");
      await q.waitForFunction(() => $("backupRow").tagName === "BUTTON");
      const got = q.waitForEvent("download");
      await q.click("#backupRow");
      assert.ok(/^waypage-backup-.*\.zip$/.test((await got).suggestedFilename()));
      assert.strictEqual(await q.locator("#backupSection .overline").textContent(), "Actions");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Edit clips finds ~~*~~ across tags, removes it, leaves the licence, and undoes (1.22.0)", async () => {
      const q = await page(browser, 390);
      const one = "<!doctype html><html><body><p>Keep this ~~drop <b>this</b> too~~ part.</p><p>~~whole~~</p><p class=\"co-licence\">~~licence~~</p></body></html>";
      await q.evaluate(async (html) => {
        const S = window.Waypage.store;
        const c = (i, folder) => ({ id: "ed" + i, url: "https://example.com/ed" + i, title: "Clip " + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0, finished: false, ...(folder ? { folder } : {}) });
        await S.writeIndex([c(1, "Notes"), c(2, "Notes"), c(3, "Other")]);
        await S.writePage("ed1", html, c(1));
        await S.writePage("ed2", "<!doctype html><html><body><p>Nothing here</p></body></html>", c(2));
        await S.writePage("ed3", "<!doctype html><html><body><p>Also ~~x~~ here</p></body></html>", c(3));
      }, one);
      await q.reload();
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Library" }).click();
      await q.locator("#sectionBody .nav-row", { hasText: "Find and replace" }).click();
      await q.locator("#sectionTitle", { hasText: "Find and replace" }).waitFor();
      await q.click("#sectionBack");
      await q.locator("#sectionTitle", { hasText: "Library" }).waitFor();
      await q.locator("#sectionBody .nav-row", { hasText: "Find and replace" }).click();
      await q.fill("#editFind", "~~*~~");
      await q.locator("#editResult .row", { hasText: "Find" }).click();
      await q.locator("#editResult .section-lead", { hasText: "Found" }).waitFor();
      assert.strictEqual(await q.textContent("#editResult .section-lead"), "Found 3 times in 2 clips.");
      assert.ok(await q.locator(".edit-sample del", { hasText: "~~drop this too~~" }).count() === 1);
      await q.locator("#editResult .row", { hasText: "Remove from 2 clips" }).click();
      await until(q, () => !!document.querySelector("#editResult") && /Undo/.test(document.querySelector("#editResult").textContent));
      const after = await q.evaluate(async () => ({ one: await window.Waypage.store.readPage("ed1"), three: await window.Waypage.store.readPage("ed3"), page: state.pages.find((p) => p.id === "ed1") }));
      assert.ok(/<p>Keep this\s+part\.<\/p>/.test(after.one) && !/whole/.test(after.one) && /~~licence~~/.test(after.one), after.one);
      assert.ok(/<p>Also\s+here<\/p>/.test(after.three), after.three);
      assert.ok(after.page.editedAt > 0, "the edit isn't marked for sync");
      await q.locator("#editResult .row", { hasText: "Undo" }).click();
      await until(q, async () => /~~whole~~/.test(await window.Waypage.store.readPage("ed1")));
      // Titles, in one collection only.
      await q.locator(".seg-item", { hasText: "Titles" }).click();
      await q.locator(".pick-row .dropdown-btn").click();
      await q.locator(".dropdown-item", { hasText: "Collections" }).click();
      await q.locator(".edit-folders label.row", { hasText: "Notes" }).locator("input").click();
      await q.fill("#editFind", "Clip");
      await q.fill("#editPut", "Note");
      await q.locator("#editResult .row", { hasText: "Find" }).click();
      await q.locator("#editResult .row", { hasText: "Replace in 2 clips" }).click();
      await until(q, () => state.pages.find((p) => p.id === "ed1").title === "Note 1" && state.pages.find((p) => p.id === "ed3").title === "Clip 3");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Edit clips finds a site in link addresses and removes the links, keeping their words", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = { id: "lk1", url: "https://example.com/lk1", title: "Links", site: "example.com", savedAt: 1001, minutes: 1, mode: "links", at: 0, finished: false };
        await S.writeIndex([c]);
        await S.writePage("lk1", '<!doctype html><html><body><p>Get <a href="https://oceanofpdf.com/a">book one</a> and <a href="https://example.org/b">book two</a>.</p><p>Also <a href="https://www.oceanofpdf.com/c"><b>three</b></a></p></body></html>', c);
      });
      await q.reload();
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Library" }).click();
      await q.locator("#sectionBody .nav-row", { hasText: "Find and replace" }).click();
      await q.fill("#editFind", "oceanofpdf.com");
      await q.locator("#editResult .row", { hasText: "Find" }).click();
      await q.locator("#editResult .section-lead", { hasText: "Found" }).waitFor();
      assert.strictEqual(await q.textContent("#editResult .section-lead"), "Found 2 times in 1 clip.");
      await q.locator("#editResult .row", { hasText: "Remove from 1 clip" }).click();
      await until(q, () => !!document.querySelector("#editResult") && /Undo/.test(document.querySelector("#editResult").textContent));
      const html = await q.evaluate(() => window.Waypage.store.readPage("lk1"));
      assert.ok(!/oceanofpdf/.test(html) && /Get book one and <a href="https:\/\/example.org\/b">book two<\/a>/.test(html) && /Also <b>three<\/b>/.test(html), html);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    // A story's status on its site (2026-11, Daniel): a tag on its cover,
    // "Caught up" rather than done while it's still being written, and
    // Website sync keeps it current.
    // A sheet on its way down doesn't take the keyboard back: the search
    // tapped as it closes keeps what's typed (Audiobookshelf's sign-in).
    await test("a field in the library takes focus while a sheet is still closing", async () => {
      const q = await page(browser, 390);
      const got = await q.evaluate(async () => {
        openMenu("addFeed");
        await new Promise((r) => setTimeout(r, 400));
        closeMenu();
        const input = document.querySelector("#sideBtn");
        input.focus();
        return { menu: !!state.menu, sheetUp: !$("menuSheet").hidden, focused: document.activeElement === input };
      });
      assert.deepStrictEqual(got, { menu: false, sheetUp: true, focused: true });
      await q.context().close();
    });

    await test("a series shows its story's status, and caught up isn't finished while it's still going", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (id) => ({ id, url: "https://www.royalroad.com/fiction/5/a/chapter/" + id, title: id, site: "Royal Road", savedAt: 1000, minutes: 1, mode: "links", at: 1, finished: true, folder: "Saga", folderAt: Number(id.slice(1)),
          folderSeries: true, source: "https://www.royalroad.com/fiction/5/a", siteStatus: "ongoing" });
        const list = [c("m1"), c("m2")];
        await S.writeIndex(list);
        for (const x of list) await S.writePage(x.id, "<!doctype html><html><body><p>" + x.id + "</p></body></html>", x);
      });
      await q.reload();
      const tile = '[data-key="series"] .tile[data-name="Saga"]';
      await until(q, () => !!document.querySelector('[data-key="series"] .tile[data-name="Saga"] .tile-status'));
      assert.strictEqual(await q.textContent(tile + " .tile-status"), "Ongoing");
      assert.ok(/Caught up/.test(await q.textContent(tile + " .tile-meta")) && !/All read/.test(await q.textContent(tile + " .tile-meta")));
      await q.evaluate(() => openFolder("Saga"));
      await until(q, () => state.folder === "Saga" && !!document.querySelector("#folderBody .book-site"));
      assert.strictEqual(await q.textContent("#folderBody .book-site"), "Royal Road · Series · Ongoing");
      assert.strictEqual(await q.textContent("#folderBody .folder-meta"), "Caught up: all 2 read");
      // The site says it's done now: Website sync's check takes the word.
      await q.evaluate(async () => {
        Waypage.save.findChapters = async (u) => ({ title: "Saga", links: ["https://www.royalroad.com/fiction/5/a/chapter/m1", "https://www.royalroad.com/fiction/5/a/chapter/m2"], cover: "", page: u, siteTags: null, status: "completed" });
        Object.defineProperty(navigator, "onLine", { get: () => true, configurable: true });
        await checkNew("Saga", true);
      });
      await until(q, () => folderPages("Saga").every((p) => p.siteStatus === "completed"));
      await until(q, () => /All 2 read/.test(document.querySelector("#folderBody .folder-meta").textContent));
      await q.evaluate(() => { history.back(); });
      await until(q, () => !state.folder && document.querySelector('[data-key="series"] .tile[data-name="Saga"] .tile-status')?.textContent === "Completed");
      assert.ok(/All read/.test(await q.textContent(tile + " .tile-meta")));
      const errors = q.errors.filter((e) => !/waypage-fetch/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("Find chapters says when some of the list couldn't be read, in English and Hebrew", async () => {
      for (const [lang, words] of [["en", "Some of the chapter list couldn't be read, so chapters may be missing."], ["he", "חלק מרשימת הפרקים לא נקרא, אז ייתכן שחסרים פרקים."]]) {
        const q = await page(browser, 390);
        await q.evaluate((lang) => localStorage.setItem("waypage.lang", lang), lang);
        await q.reload();
        await until(q, () => window.Waypage && !!Waypage.save);
        await q.evaluate(() => {
          const links = [1, 2, 3].map((n) => "https://lists.example/a-tale/chapter-" + n);
          Waypage.save.findChapters = async (u) => ({ title: "A Tale", links, page: u, partial: true });
          Object.defineProperty(navigator, "onLine", { get: () => true, configurable: true });
          openBatch("https://lists.example/a-tale");
        });
        await q.locator(".batch-find").click();
        await until(q, () => !$("toast").hidden && document.querySelector("#batchBody textarea").value.split("\n").length === 3);
        assert.ok((await q.textContent("#toast")).includes(words), await q.textContent("#toast"));
        assert.deepStrictEqual(q.errors.filter((e) => !/waypage-fetch/.test(e)), []);
        await q.context().close();
      }
    });

    await test("a collection's quick starts under Continue: last read and newest, unless Continue opens them", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (id, at, folderAt, readAt) => ({ id, url: "https://blog.example.com/" + id, title: id, site: "blog.example.com", savedAt: 1000, minutes: 1, mode: "links",
          at, finished: at === 1, readAt, folder: "Shelf", folderAt });
        const list = [c("q1", 1, 1, 50), c("q2", 1, 2, 90), c("q3", 0, 4, 0), c("q4", 0.3, 3, 10)];
        await S.writeIndex(list);
        for (const x of list) await S.writePage(x.id, "<!doctype html><html><body><p>Words in " + x.id + ".</p></body></html>", x);
      });
      await q.reload();
      await until(q, () => state.pages.length === 4);
      await q.evaluate(() => openFolder("Shelf"));
      await until(q, () => !!document.querySelector("#folderBody .folder-starts"));
      const labels = () => q.$$eval("#folderBody .folder-starts .chip", (b) => b.map((x) => x.getAttribute("aria-label")));
      assert.deepStrictEqual(await labels(), ["Last read: q2", "Newest: q3"]);
      const pick = async (label, id) => {
        await q.locator("#folderBody .folder-starts .chip", { hasText: label }).click();
        await until(q, (id) => state.open && state.open.id === id, id);
        await q.evaluate(() => { history.back(); });
        await until(q, () => state.folder === "Shelf" && $("readerView").hidden);
      };
      await pick("Newest", "q3");
      await q.evaluate(async () => { const p = state.pages.find((x) => x.id === "q2"); p.readAt = Date.now() + 1e6; await Waypage.store.writeIndex(state.pages); renderFolder(); });
      await pick("Last read", "q2");
      // Continue opens the clip read last while it's unfinished: no Last read then.
      await q.evaluate(async () => { const p = state.pages.find((x) => x.id === "q4"); p.readAt = Date.now() + 2e6; await Waypage.store.writeIndex(state.pages); renderFolder(); });
      assert.deepStrictEqual(await labels(), ["Newest: q3"]);
      const errors = q.errors.filter((e) => !/waypage-fetch/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    // A site that never says (a blog): picked by hand in Edit, on every
    // clip so it syncs; a clip joining takes it. Website sync can turn the
    // site's own word off.
    await test("a series' status can be picked in Edit, and the site's word turned off in Website sync", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (id, folder) => ({ id, url: "https://blog.example.com/" + id, title: id, site: "blog.example.com", savedAt: 1000, minutes: 1, mode: "links", at: 0, finished: false, folder, folderAt: Number(id.slice(1)), folderSeries: !!folder });
        const list = [c("k1", "Knight"), c("k2", "Knight"), c("x1")];
        delete list[2].folder;
        await S.writeIndex(list);
        for (const x of list) await S.writePage(x.id, "<!doctype html><html><body><p>" + x.id + "</p></body></html>", x);
      });
      await q.reload();
      await until(q, () => !!document.querySelector('[data-key="series"] .tile[data-name="Knight"]'));
      await q.evaluate(() => { openFolder("Knight"); });
      await until(q, () => state.folder === "Knight");
      await q.evaluate(() => setFolderMode("edit"));
      await q.locator("#folderBody .status-pick button").first().click();
      await q.locator(".dropdown-menu [role=option], .dropdown-menu button", { hasText: "Completed" }).first().click();
      await until(q, () => folderPages("Knight").every((p) => p.statusPick === "completed"));
      await q.evaluate(() => setFolderMode(""));
      await until(q, () => /Series · Completed/.test(document.querySelector("#folderBody .book-site").textContent));
      // A clip joining takes it.
      await q.evaluate(async () => { const p = state.pages.find((x) => x.id === "x1"); p.folder = "Knight"; joinFav(p, "Knight"); });
      assert.strictEqual(await q.evaluate(() => state.pages.find((x) => x.id === "x1").statusPick), "completed");
      // Linked, the site's word shows over the pick, until Website sync turns it off.
      await q.evaluate(() => { for (const p of folderPages("Knight")) { p.siteStatus = "ongoing"; p.source = "https://blog.example.com/"; } renderFolder(); });
      await until(q, () => /Series · Ongoing/.test(document.querySelector("#folderBody .book-site").textContent));
      // While the site sets it, Edit has no Status row (Daniel 2026-11-23).
      await q.evaluate(() => setFolderMode("edit"));
      assert.strictEqual(await q.locator("#folderBody .status-pick").count(), 0);
      // Website sync is Edit's second tab, its link on top.
      await q.locator("#folderBody .edit-tabs .rs-tab", { hasText: "Website sync" }).click();
      await until(q, () => folderMode === "chapters" && document.querySelector("#folderBody .chapters-panel > .settings-section .source-input"));
      const sw = q.locator("#folderBody .row", { hasText: "Status from the site" }).locator("input");
      assert.ok(await sw.isChecked());
      await sw.click();
      await until(q, () => folderPages("Knight").every((p) => p.folderNoStatus));
      await q.evaluate(() => setFolderMode(""));
      await until(q, () => /Series · Completed/.test(document.querySelector("#folderBody .book-site").textContent));
      const errors = q.errors.filter((e) => !/waypage-fetch/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("one draw of a big library goes over its clips for the collections once, not once per collection (2026-12)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const list = [];
        for (let i = 0; i < 400; i++) list.push({ id: "b" + i, url: "https://example.com/b" + i, title: "B" + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0, finished: false, ...(i % 2 ? { folder: "Box " + (i % 40), folderNo: i } : {}) });
        await window.Waypage.store.writeIndex(list);
      });
      await q.reload();
      await q.waitForSelector('[data-key="folders"] .tile');
      // Each pass over the clips reads this one's collection once.
      const reads = await q.evaluate(() => {
        renderLibrary();
        const p = state.pages.find((x) => x.folder === "Box 1");
        let n = 0, v = p.folder;
        Object.defineProperty(p, "folder", { configurable: true, enumerable: true, get() { n++; return v; }, set(x) { v = x; } });
        renderLibrary();
        renderSide();
        delete p.folder;
        p.folder = v;
        return n;
      });
      assert.ok(reads < 30, reads + " reads");
      await q.context().close();
    });

    await test("a series has its own section, sits in a collection, and turns back into a collection with nothing lost", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (id, folder, extra) => ({ id, url: "https://example.com/" + id, title: id, site: "example.com", savedAt: 1000, minutes: 1, mode: "links", at: 0, finished: false, folder, folderAt: Number(id.slice(1)), ...extra });
        // m3 lost its marks, as on a device without series.
        const list = [c("m1", "Saga", { folderSeries: true, folderIn: "Shelf" }), c("m2", "Saga", { folderSeries: true, folderIn: "Shelf" }), c("m3", "Saga"),
          c("s1", "Shelf"), c("w1", "Weekend"), c("x1")];
        delete list[5].folder;
        await S.writeIndex(list);
        for (const x of list) await S.writePage(x.id, "<!doctype html><html><body><p>" + x.id + "</p></body></html>", x);
      });
      await q.reload();
      await until(q, () => !!document.querySelector('[data-key="series"] .tile[data-name="Saga"]'));
      // The clip that lost the mark takes it back.
      await until(q, () => state.pages.find((p) => p.id === "m3").folderSeries && state.pages.find((p) => p.id === "m3").folderIn === "Shelf");
      assert.deepStrictEqual(await q.locator('[data-key="folders"] .tile').evaluateAll((t) => t.map((x) => x.dataset.name).sort()), ["Shelf", "Weekend"]);
      // View options can show them mixed in with the collections.
      await q.click("#viewBtn");
      await q.locator('.lib-view .show-chip:has-text("Series")').click();
      await until(q, () => !document.querySelector('[data-key="series"]') && !!document.querySelector('[data-key="folders"] .tile[data-name="Saga"]'));
      assert.strictEqual(await q.textContent('[data-key="h:folders"] .section-link'), "Collections and series›");
      await q.locator('.lib-view .show-chip:has-text("Series")').click();
      await until(q, () => !!document.querySelector('[data-key="series"] .tile[data-name="Saga"]'));
      await q.evaluate(() => history.back());
      await until(q, () => !state.menu);
      // Its clips show only inside it; the collection shows it above its own.
      assert.strictEqual(await q.locator('#library .page-card[data-ids="m1"]').count(), 0);
      await q.evaluate(() => openFolder("Shelf"));
      await q.locator('#folderBody .tile[data-name="Saga"]').waitFor();
      await q.locator('#folderBody .tile[data-name="Saga"] .card-open').click();
      await until(q, () => state.folder === "Saga");
      assert.strictEqual(await q.textContent("#folderBody .book-site"), "example.com · Series");
      assert.strictEqual(await q.textContent("#folderBody .series-in"), "In Shelf");
      // A collection holding a series asks before it becomes one.
      await q.evaluate(() => { history.back(); });
      await until(q, () => state.folder === "Shelf");
      await q.click("#folderMore");
      await q.locator("#folderPop .pop-item", { hasText: "Make it a series" }).click();
      await q.locator(".sheet-row", { hasText: "Make it a series, move 1 series out" }).click();
      await until(q, () => isSeriesFolder("Shelf") && !seriesHost("Saga") && state.pages.every((p) => p.folder !== "Saga" || !p.folderIn) && !state.menu);
      // And back, from its ⋯ menu; then Saga goes into Weekend.
      await q.click("#folderMore");
      await q.locator("#folderPop .pop-item", { hasText: "Make it a collection" }).click();
      await until(q, () => !isSeriesFolder("Shelf") && state.pages.find((p) => p.id === "s1").folder === "Shelf");
      await q.evaluate(() => openFolder("Saga"));
      await until(q, () => state.folder === "Saga");
      await q.click("#folderMore");
      await q.locator("#folderPop .pop-item", { hasText: "Put in a collection" }).click();
      await q.locator(".sheet-row", { hasText: "Weekend" }).click();
      await until(q, () => seriesHost("Saga") === "Weekend" && !state.menu && state.folder === "Saga");
      // New collection… (2026-12): a name typed in the sheet makes the
      // collection and puts the series in it. A series' name is refused.
      await q.click("#folderMore");
      await q.locator("#folderPop .pop-item", { hasText: "Put in a collection" }).click();
      await q.locator(".sheet-row", { hasText: "New collection…" }).click();
      await q.fill(".host-new .tag-input", "Shelf");
      assert.strictEqual(await q.locator(".host-new .btn-primary").isDisabled(), false);
      await q.fill(".host-new .tag-input", "Saga");
      assert.strictEqual(await q.locator(".host-new .btn-primary").isDisabled(), true);
      await q.fill(".host-new .tag-input", "Fresh");
      await q.click(".host-new .btn-primary");
      await until(q, () => seriesHost("Saga") === "Fresh" && !state.menu && state.folder === "Saga" && isHostOnly("Fresh") && !allFolders().includes("Fresh"));
      await until(q, () => !!document.querySelector('[data-key="folders"] .tile[data-name="Fresh"]'));
      // It opens on its series, and is renamed and removed without clips.
      await q.evaluate(() => openFolder("Fresh"));
      await until(q, () => state.folder === "Fresh");
      await q.locator('#folderBody .tile[data-name="Saga"]').waitFor();
      await q.evaluate(() => renameFolder("Fresher"));
      assert.strictEqual(await q.evaluate(() => seriesHost("Saga")), "Fresher");
      // Its name is taken: another collection can't be renamed into it.
      assert.strictEqual(await q.evaluate(() => { const was = state.folder; state.folder = "Weekend"; const r = renameFolder("fresher"); state.folder = was; return r; }), false);
      assert.strictEqual(await q.evaluate(() => seriesHost("Saga") === "Fresher" && folderPages("Weekend").length > 0), true);
      await q.evaluate(() => removeFolder(false));
      await until(q, () => !seriesHost("Saga") && !isHostOnly("Fresher") && isSeriesFolder("Saga"));
      await q.evaluate(() => { markSeries("Saga", true, "Weekend"); });
      await until(q, () => seriesHost("Saga") === "Weekend");
      // Renaming the collection keeps the series in it; removing it lets go.
      await q.evaluate(() => openFolder("Weekend"));
      await until(q, () => state.folder === "Weekend");
      await q.evaluate(() => renameFolder("Weekends"));
      assert.strictEqual(await q.evaluate(() => seriesHost("Saga")), "Weekends");
      await q.evaluate(() => removeFolder(false));
      await until(q, () => !seriesHost("Saga") && isSeriesFolder("Saga") && !allFolders().includes("Weekends"));
      // Without the marks, nothing moves: it's a collection again.
      await q.evaluate(async () => { for (const p of state.pages) { delete p.folderSeries; delete p.folderIn; } renderLibrary(); });
      await until(q, () => !document.querySelector('[data-key="series"]') && !!document.querySelector('[data-key="folders"] .tile[data-name="Saga"]'));
      assert.strictEqual(await q.evaluate(() => folderPages("Saga").length), 3);
      // Opening a collection looks for a cover on the web, which is offline here.
      const errors = q.errors.filter((e) => !/waypage-fetch/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("an audiobook folder of book folders becomes a series, discs stay one book, and removing one book keeps the folder", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => {
        const F = window.Waypage.platform.files, A = window.Waypage.platform.audio;
        Object.defineProperty(A, "native", { get: () => true, configurable: true });
        A.probe = async () => ({ duration: 60000 });
        window.released = [];
        F.release = async (ref) => { released.push(ref); };
        F.blob = async () => new Blob([new Uint8Array(16)]);
        const tree = { "tree:saga": ["Book 2 Salt/01.mp3", "Book 1 Road/02.mp3", "Book 1 Road/01.mp3", "Book 3/a.m4b", "cover.txt"],
          "tree:discs": ["CD1/01.mp3", "CD2/01.mp3"] };
        window.pickNext = "";
        F.pickFolder = async () => ({ ref: pickNext, name: pickNext.slice(5) });
        F.scan = async (ref) => ({ ok: true, name: ref === "tree:saga" ? "The Saga" : "Discs", files: tree[ref].map((path) => ({ ref: ref + "/" + path, path, name: path.split("/").pop(), size: 10 })) });
      });
      await q.evaluate(() => { pickNext = "tree:saga"; return addAudiobookFolder(); });
      await until(q, () => state.folder === "The Saga");
      const saga = await q.evaluate(() => ({ titles: folderPages("The Saga").map((p) => p.title), series: isSeriesFolder("The Saga"),
        parts: folderPages("The Saga").map((p) => p.audio.parts.length), links: [...new Set(folderPages("The Saga").map((p) => p.link))],
        head: [...document.querySelectorAll("#folderBody .section-head, #folderBody h2, #folderBody h3")].map((h) => h.textContent).join("|") }));
      assert.deepStrictEqual(saga.titles, ["Book 1 Road", "Book 2 Salt", "Book 3"]);
      assert.ok(saga.series);
      assert.deepStrictEqual(saga.parts, [2, 1, 1]);
      assert.deepStrictEqual(saga.links, ["tree:saga"]);
      assert.ok(/Files · 3/.test(saga.head), saga.head);
      assert.ok(/0 of 3 heard/.test(await q.evaluate(() => document.getElementById("folderBody").textContent)));
      // The same folder again is already here; a folder of discs is one book.
      await q.evaluate(() => addAudiobookFolder());
      assert.strictEqual(await q.evaluate(() => state.pages.length), 3);
      await q.evaluate(() => { history.back(); pickNext = "tree:discs"; return addAudiobookFolder(); });
      await until(q, () => state.pages.some((p) => p.title === "Discs"));
      const discs = await q.evaluate(() => { const p = state.pages.find((x) => x.title === "Discs"); return { parts: p.audio.parts.length, folder: p.folder || "" }; });
      assert.deepStrictEqual(discs, { parts: 2, folder: "" });
      // Removing one book keeps the folder the others read from.
      q.on("dialog", (d) => d.accept());
      await q.evaluate(() => deletePage(folderPages("The Saga")[0]));
      assert.deepStrictEqual(await q.evaluate(() => released), []);
      const errors = q.errors.filter((e) => !/waypage-fetch/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("Edit clips edits the words of files read from where they are, not PDFs or comics", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const f = (id, kind, folder) => ({ id, url: "", title: "File " + id, site: kind.toUpperCase(), savedAt: 1000, minutes: 1, mode: "previews", at: 0, finished: false, link: "handle:" + id, file: { name: id + "." + kind, kind, ext: kind, size: 9 }, ...(folder ? { folder } : {}) });
        const list = [f("fe1", "epub", "Shelf"), f("fe2", "txt"), f("fe3", "pdf", "Shelf"), f("fe4", "cbz"), { id: "fc1", url: "https://example.com/c", title: "Clip", site: "example.com", savedAt: 1000, minutes: 1, mode: "links", at: 0, finished: false, folder: "Shelf" }];
        await S.writeIndex(list);
        for (const m of list) await S.writePage(m.id, "<!doctype html><html><body><p>A [ad] here</p></body></html>", m);
      });
      await q.reload();
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Library" }).click();
      await q.locator("#sectionBody .nav-row", { hasText: "Find and replace" }).click();
      await q.locator(".pick-row .dropdown-btn").click();
      await q.locator(".dropdown-item", { hasText: "All files" }).click();
      await q.fill("#editFind", "[ad]");
      await q.locator("#editResult .row", { hasText: "Find" }).click();
      await q.locator("#editResult .section-lead", { hasText: "Found" }).waitFor();
      assert.strictEqual(await q.textContent("#editResult .section-lead"), "Found 2 times in 2 files.");
      assert.ok(await q.locator("#editResult .footnote", { hasText: "stays as it is" }).count() === 1);
      await q.locator("#editResult .row", { hasText: "Remove from 2 files" }).click();
      await until(q, () => !!document.querySelector("#editResult") && /Undo/.test(document.querySelector("#editResult").textContent));
      const got = await q.evaluate(async () => Object.fromEntries(await Promise.all(["fe1", "fe2", "fe3", "fe4", "fc1"].map(async (id) => [id, /\[ad\]/.test(await window.Waypage.store.readPage(id))]))));
      assert.deepStrictEqual(got, { fe1: false, fe2: false, fe3: true, fe4: true, fc1: true });
      // A collection holding both: its clips and its files that have words.
      await q.locator(".pick-row .dropdown-btn").click();
      await q.locator(".dropdown-item", { hasText: "Collections" }).click();
      await q.locator(".edit-folders label.row", { hasText: "Shelf" }).locator("input").click();
      assert.ok(/1 clip, 1 file|1 file, 1 clip/.test(await q.textContent(".edit-folders label.row")));
      // A PDF's library card reads it in pdf.js's sandboxed frame.
      const errors = q.errors.filter((e) => !/serviceWorker/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("a collection's numbers stay put: a new clip goes after the highest, one put back gets its own, Save earlier goes first, a site's list numbers its chapters", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (id, folder, at, extra) => ({ id, url: "https://example.com/" + id, title: "Part " + id, site: "example.com", savedAt: 1000, minutes: 1, mode: "links", at: 0, finished: false, folder, folderAt: at, ...extra });
        const list = [c("na1", "Shelf", 10), c("na2", "Shelf", 20), c("na3", "Shelf", 30),
          c("ch3", "Story", 10, { source: "https://story.example/" }), c("ch4", "Story", 20, { source: "https://story.example/" })];
        await S.writeIndex(list);
        for (const m of list) await S.writePage(m.id, "<!doctype html><html><body><p>x</p></body></html>", m);
        localStorage.setItem("waypage.newChapters", JSON.stringify({ story: { at: 1, count: 0, all: ["ch1", "ch2", "ch3", "ch4", "ch5"].map((k) => "https://example.com/" + k) } }));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const nos = (name) => q.evaluate((n) => folderPages(n).map((p) => p.id + "=" + p.folderNo).join(), name);
      // A collection from before numbers: 1, 2, 3 in its order; a linked
      // one, its place in the site's list.
      assert.strictEqual(await nos("Shelf"), "na1=1,na2=2,na3=3");
      assert.strictEqual(await nos("Story"), "ch3=3,ch4=4");
      // Taken out and put back: its own number again. A new one: after the highest.
      await q.evaluate(async () => { await setFolder(state.pages.find((p) => p.id === "na2"), ""); });
      assert.strictEqual(await nos("Shelf"), "na1=1,na3=3");
      await q.evaluate(async () => {
        state.pages.push({ id: "na4", url: "https://example.com/na4", title: "Part na4", site: "example.com", savedAt: 2000, minutes: 1, mode: "links", at: 0, finished: false, folder: "Shelf", folderAt: Date.now() });
        await setFolder(state.pages.find((p) => p.id === "na2"), "Shelf");
      });
      assert.strictEqual(await nos("Shelf"), "na1=1,na2=2,na3=3,na4=4");
      // Saved in front of them all (Save earlier): first, the rest pushed up.
      await q.evaluate(() => { state.pages.push({ id: "na0", url: "https://example.com/na0", title: "Part na0", site: "example.com", savedAt: 3000, minutes: 1, mode: "links", at: 0, finished: false, folder: "Shelf", folderAt: 1 }); });
      assert.strictEqual(await nos("Shelf"), "na0=1,na1=2,na2=3,na3=4,na4=5");
      // A chapter of a linked collection, saved after a gap or again after
      // it was deleted, takes its place in the site's list.
      assert.strictEqual(await q.evaluate(() => [sourceNo("Story", "https://example.com/ch5"), sourceNo("Story", "https://example.com/ch1"), sourceNo("Story", "https://example.com/zz")].join()), "5,1,");
      // Two clips with one number (added on two devices between syncs):
      // the one there first keeps it, the other goes on the end.
      await q.evaluate(() => { state.pages.find((p) => p.id === "na4").folderNo = 2; });
      assert.strictEqual(await nos("Shelf"), "na0=1,na1=2,na2=3,na3=4,na4=5");
      await q.evaluate(() => { state.pages.find((p) => p.id === "na0").folderNo = 2; });
      assert.strictEqual(await nos("Shelf"), "na0=2,na2=3,na3=4,na4=5,na1=6");
      await q.context().close();
    });

    // The list is drawn again now and then while it's open (a cover that
    // came late, a sync). A field being typed into keeps its focus and what
    // was selected in it: the new number field put the caret at its start,
    // so "5,5" typed over a selected "2" saved 5.52, and a draw while the
    // name was typed took the focus (and the phone's keyboard) away.
    await test("a collection's number and name fields keep focus and selection when the list is drawn again", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (id, t, no) => ({ id, url: "https://example.com/" + id, title: t, site: "example.com", savedAt: no, minutes: 1, mode: "links", at: 0, finished: false, folder: "Typed", folderAt: no, folderNo: no });
        const list = [c("ta", "One", 1), c("tb", "Two", 2)];
        await S.writeIndex(list);
        for (const x of list) await S.writePage(x.id, "<!doctype html><html><body><p>" + x.title + "</p></body></html>", x);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => { openFolder("Typed"); setFolderMode("order"); });
      await q.locator('#folderBody li[data-id="tb"] .chapter-no').waitFor();
      const number = await q.evaluate(() => {
        const f = document.querySelector('#folderBody li[data-id="tb"] .chapter-no');
        f.focus(); f.select();
        renderFolder();
        const now = document.activeElement;
        return { focused: now.matches('li[data-id="tb"] .chapter-no'), replaced: now !== f, start: now.selectionStart, end: now.selectionEnd, length: now.value.length };
      });
      assert.ok(number.focused && number.replaced, "the number field drawn again has the focus");
      assert.deepStrictEqual([number.start, number.end], [0, number.length], "with all of its number still selected");
      await q.keyboard.insertText("5,5");
      await q.keyboard.press("Enter");
      await until(q, () => folderPages("Typed")[1].folderNo === 5.5);
      // A click on a star the list has just drawn again: the focus goes to
      // the clip's star as drawn now.
      await q.evaluate(() => { setFolderMode(""); });
      await q.locator('#folderBody li[data-id="ta"] .item-fav').waitFor();
      await q.evaluate(() => {
        const old = document.querySelector('#folderBody li[data-id="ta"] .item-fav');
        renderFolder();
        if (document.activeElement) document.activeElement.blur();
        old.click();
      });
      await until(q, () => state.pages.find((p) => p.id === "ta").fav && document.activeElement.matches('#folderBody li[data-id="ta"] .item-fav[aria-pressed="true"]'));
      await q.evaluate(() => setFolderMode("edit"));
      await q.locator("#folderBody .book-title-input").waitFor();
      const name = await q.evaluate(() => {
        const f = document.querySelector("#folderBody .book-title-input");
        f.focus(); f.setSelectionRange(1, 3);
        renderFolder();
        const now = document.activeElement;
        return { focused: now.matches("#folderBody .book-title-input"), start: now.selectionStart, end: now.selectionEnd };
      });
      assert.deepStrictEqual(name, { focused: true, start: 1, end: 3 }, "the name field keeps the focus and its selection");
      await q.context().close();
    });

    await test("a collection sorts by release date, date added and title, shows as covers, and says what it holds", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const rr = (id, t, saved, extra) => ({ id: "rr" + id, url: "https://www.royalroad.com/fiction/9/s/chapter/" + id + "/c", title: t, site: "Royal Road", savedAt: saved, minutes: 1, mode: "links", at: 0, finished: false, folder: "Serial", folderAt: -saved, ...extra });
        const list = [rr(500, "Beta", 3), rr(100, "alpha 10", 1), rr(300, "Alpha 2", 2, { note: { paper: "blank" } })];
        await S.writeIndex(list);
        for (const c of list) await S.writePage(c.id, "<!doctype html><html><body><p>" + c.title + "</p></body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await until(q, () => !!document.querySelector('.tile[data-name="Serial"]'));
      assert.deepStrictEqual(await q.locator('.tile[data-name="Serial"] .tile-kinds svg').evaluateAll((s) => s.map((x) => x.dataset.kind)), ["clip", "note"]);
      assert.ok(/collection, 2 clips, 1 note,/.test(await q.locator('.tile[data-name="Serial"] .card-open').getAttribute("aria-label")));
      await q.evaluate(() => openFolder("Serial"));
      // Favourite and Edit sit in the bar; the ⋯ menu keeps the rest.
      await q.click("#folderMore");
      assert.deepStrictEqual(await q.locator("#folderPop .pop-label").allTextContents(), ["Show as a list", "Make it a series", "Tags", "Export", "Remove"]);
      await q.keyboard.press("Escape");
      await q.click("#folderFav");
      await until(q, () => folderFav("Serial") && document.getElementById("folderFav").getAttribute("aria-pressed") === "true");
      // Each clip has its own star, which keeps focus once drawn again.
      await q.locator('#folderBody li[data-id="rr500"] .item-fav').click();
      await until(q, () => state.pages.find((p) => p.id === "rr500").fav && document.activeElement.matches('li[data-id="rr500"] .item-fav[aria-pressed="true"]'));
      assert.ok(!(await q.evaluate(() => state.pages.find((p) => p.id === "rr100").fav)));
      // Each clip has its number in the collection, in the order it was in
      // (2026-11-27); sorting only changes what's shown, never the numbers.
      const order = () => q.evaluate(() => folderPages("Serial").map((p) => p.id + "=" + p.folderNo).join());
      const shown = () => q.evaluate(() => [...document.querySelectorAll("#folderBody .folder-covers li")].map((li) => li.dataset.id + "=" + li.querySelector(".tile-no").textContent).join());
      assert.strictEqual(await order(), "rr500=1,rr300=2,rr100=3");
      const sortBy = async (label) => {
        await q.locator("#folderBody .sort-pick .dropdown-btn").click();
        await q.locator(".dropdown-menu .dropdown-item", { hasText: label }).click();
      };
      const face = () => q.evaluate(() => { const b = document.querySelector("#folderBody .sort-pick .dropdown-btn"); return b && b.getAttribute("aria-label"); });
      assert.ok(/Number$/.test(await face()), await face());
      await sortBy("Release date");
      await until(q, () => document.querySelector("#folderBody .folder-covers li").dataset.id === "rr100");
      assert.strictEqual(await shown(), "rr100=3,rr300=2,rr500=1");
      await until(q, () => !!document.querySelector("#folderBody .sort-pick .dropdown-face .sort-dir"));
      assert.ok(/Release date$/.test(await face()), await face());
      await sortBy("Release date");
      await until(q, () => document.querySelector("#folderBody .folder-covers li").dataset.id === "rr500");
      await until(q, () => /Release date, Reversed$/.test(document.querySelector("#folderBody .sort-pick .dropdown-btn").getAttribute("aria-label")));
      await sortBy("Title");
      await until(q, () => document.querySelector("#folderBody .folder-covers li").dataset.id === "rr300");
      assert.strictEqual(await shown(), "rr300=2,rr100=3,rr500=1");
      // Newest is the highest number, whatever the sort.
      assert.strictEqual(await q.locator("#folderBody .quick-start", { hasText: "Newest" }).getAttribute("aria-label"), "Newest: alpha 10");
      assert.strictEqual(await order(), "rr500=1,rr300=2,rr100=3");
      // The sort is kept for the collection, on this device.
      await q.evaluate(() => renderFolder());
      assert.strictEqual(await shown(), "rr300=2,rr100=3,rr500=1");
      await sortBy("Date added");
      await until(q, () => document.querySelector("#folderBody .folder-covers li").dataset.id === "rr100");
      await sortBy("Number");
      await until(q, () => document.querySelector("#folderBody .folder-covers li").dataset.id === "rr500");
      // Custom brings the handles, on a screen of its own with Done; no
      // arrow buttons: the handle takes the arrow keys. A move hands the
      // numbers out again in the new order.
      assert.strictEqual(await q.locator("#folderBody .drag-handle").count(), 0);
      await sortBy("Custom");
      await until(q, () => folderMode === "order" && !!document.querySelector("#folderBody .drag-handle"));
      assert.strictEqual(await q.locator("#folderBody .move, #folderBody .item-fav").count(), 0);
      await q.locator('#folderBody li[data-id="rr500"] .drag-handle').press("ArrowDown");
      // The order changes before the index is written and the list drawn
      // again; the handle gets focus back only after that.
      await until(q, () => folderPages("Serial")[1].id === "rr500" && !!document.activeElement.closest("li"));
      assert.strictEqual(await order(), "rr300=1,rr500=2,rr100=3");
      assert.strictEqual(await q.evaluate(() => document.activeElement.closest("li").dataset.id), "rr500");
      // A number typed over: one already taken swaps, one free leaves a gap.
      await q.locator('#folderBody li[data-id="rr100"] .chapter-no').fill("1");
      await q.locator('#folderBody li[data-id="rr100"] .chapter-no').press("Enter");
      await until(q, () => folderPages("Serial")[0].id === "rr100");
      assert.strictEqual(await order(), "rr100=1,rr500=2,rr300=3");
      await q.locator('#folderBody li[data-id="rr500"] .chapter-no').fill("5,5");
      await q.locator('#folderBody li[data-id="rr500"] .chapter-no').press("Enter");
      await until(q, () => folderPages("Serial")[2].id === "rr500");
      assert.strictEqual(await order(), "rr100=1,rr300=3,rr500=5.5");
      await q.locator('#folderBody li[data-id="rr300"] .chapter-no').fill("x");
      await q.locator('#folderBody li[data-id="rr300"] .chapter-no').press("Enter");
      await until(q, () => document.querySelector('#folderBody li[data-id="rr300"] .chapter-no').value === "3");
      // folderAt follows the numbers, for apps from before them.
      assert.strictEqual(await q.evaluate(() => folderPages("Serial").every((p, i, l) => !i || p.folderAt > l[i - 1].folderAt)), true);
      // A number typed as the list is drawn again (a cover landing, a sync)
      // is taken in the middle of that draw: folderAt follows the new
      // order, not the one the draw began with (2026-12).
      await q.locator('#folderBody li[data-id="rr100"] .chapter-no').fill("9");
      await q.evaluate(() => renderFolder());
      // Drawn in the new order: the move is written and drawn again, so
      // the next number typed isn't drawn over.
      await until(q, () => [...document.querySelectorAll("#folderBody li[data-id]")].map((li) => li.dataset.id).join() === "rr300,rr500,rr100");
      assert.strictEqual(await q.evaluate(() => folderPages("Serial").every((p, i, l) => !i || p.folderAt > l[i - 1].folderAt)), true);
      await q.locator('#folderBody li[data-id="rr100"] .chapter-no').fill("1");
      await q.locator('#folderBody li[data-id="rr100"] .chapter-no').press("Enter");
      await until(q, () => folderPages("Serial")[0].id === "rr100");
      assert.strictEqual(await order(), "rr100=1,rr300=3,rr500=5.5");
      await q.click("#folderDone");
      await until(q, () => !folderMode);
      // Edit's Renumber from 1 closes the gaps; Undo puts them back.
      await q.click("#folderEdit");
      await q.locator("#folderBody .renumber").click();
      await until(q, () => folderPages("Serial").map((p) => p.folderNo).join() === "1,2,3");
      await q.locator("#toast button", { hasText: "Undo" }).click();
      await until(q, () => folderPages("Serial").map((p) => p.folderNo).join() === "1,3,5.5");
      await q.locator("#folderBody .renumber").click();
      await until(q, () => folderPages("Serial").map((p) => p.folderNo).join() === "1,2,3");
      // Edit has no sorting or handles: only the name, cover and status.
      assert.strictEqual(await q.locator("#folderBody .item-fav, #folderBody .drag-handle, #folderBody .sort-pick").count(), 0);
      await q.fill("#folderBody .book-title-input", "Serial two");
      // Edit shows no cover or progress at the top: the cover's choices are below.
      assert.strictEqual(await q.locator("#folderBody .book-head .book-cover, #folderBody .book-head .book-progress, #folderBody .book-head .folder-meta").count(), 0);
      // A chapter's line sits on its title's side, in Hebrew too.
      assert.strictEqual(await q.locator('#folderBody .folder-list .choice-text:not([dir="auto"])').count(), 0);
      // The typed name is kept on Website sync's tab, and Done there renames.
      await q.locator("#folderBody .edit-tabs .rs-tab", { hasText: "Website sync" }).click();
      await until(q, () => folderMode === "chapters");
      await q.click("#folderDone");
      await until(q, () => state.folder === "Serial two" && !folderMode);
      await q.evaluate(async () => {
        await renameFolder("Serial");
        folderPages("Serial").forEach((p, i) => { p.thumb = location.origin + "/tools/shots/demo/img/" + ["bread", "fox", "books"][i] + ".jpg"; });
        setFolderMode("edit");
      });
      await q.locator('.cover-choice[aria-label="Mosaic of the first 3 pictures"]').click();
      await until(q, () => /^uym[a-z0-9]+\.jpg$/.test(coverPick(folderPages("Serial"))) && document.querySelector('.cover-choice[aria-pressed="true"] .cover-choice-name').textContent === "Mosaic");
      // A mosaic follows its clips: one moved out, it's drawn again from
      // what's left (it kept showing a deleted clip, Daniel 2026-11-23).
      const drawn = await q.evaluate(() => coverPick(folderPages("Serial")));
      await q.evaluate(async () => { await setFolder(folderPages("Serial")[0], ""); });
      await until(q, (was) => { const now = coverPick(folderPages("Serial")); return /^uym/.test(now) && now !== was; }, drawn);
      assert.strictEqual(await q.evaluate(() => coverPick(folderPages("Serial")) === mosaicName("m", folderPages("Serial").filter(thumbUrl))), true);
      // Two pictures side by side, and back to Automatic with fewer than two.
      await q.locator('.cover-choice[aria-label="The first two pictures, side by side"]').click();
      await until(q, () => /^uyv/.test(coverPick(folderPages("Serial"))));
      await q.evaluate(async () => { await setFolder(folderPages("Serial")[0], ""); });
      await until(q, () => !coverPick(folderPages("Serial")));
      await q.evaluate(async () => { for (const p of state.pages.filter((x) => /^rr/.test(x.id) && !x.folder)) await setFolder(p, "Serial"); });
      // What's saved counts files and audiobooks by kind, not as pictures.
      const kept = await q.evaluate(() => {
        const book = { id: "fb1", title: "Book", bytes: 900000, images: 22, imageBytes: 0, mode: "full", file: { kind: "epub", ext: "epub" }, link: "x" };
        const copy = { id: "fc1", title: "Copy", bytes: 2000000, images: 9, imageBytes: 1500000, mode: "full", file: { kind: "epub", ext: "epub" } };
        const only = savedView([book, copy]).textContent;
        return { only, line: savedKindsLine([...folderPages("Serial"), book, copy]) };
      });
      assert.ok(/Copied from files · 1/.test(kept.only) && /Files read from their folder · 1/.test(kept.only) && !/Pictures|pictures,/.test(kept.only), kept.only);
      assert.strictEqual(kept.line, "2 clips, 2 files, 1 note");
      await q.evaluate(() => { setFolderMode(""); setFolderLook("Serial", "covers"); });
      assert.strictEqual(await q.locator("#folderBody .folder-covers .cover-item").count(), 3);
      assert.strictEqual(await q.locator("#folderBody .folder-list").count(), 0);
      // Website sync's tab lists the chapters one by one even with the grid look (Daniel 2026-11-25).
      await q.evaluate(() => setFolderMode("chapters"));
      assert.strictEqual(await q.locator("#folderBody .folder-covers").count(), 0);
      assert.strictEqual(await q.locator("#folderBody .folder-list > li").count(), 3);
      await q.evaluate(() => setFolderMode(""));
      await q.locator('#folderBody .folder-covers li[data-id="rr500"] .item-fav').click();
      await until(q, () => !state.pages.find((p) => p.id === "rr500").fav);
      // Opening a serial looks for its next chapter, which has nowhere to go here.
      const errors = q.errors.filter((e) => !/workers\.dev/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("a clip in a collection has Previous at the top and the collection's clips by Contents (1.23.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (i) => ({ id: "ch" + i, url: "https://example.com/ch" + i, title: "Chapter " + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0, finished: false, folder: "Saga", folderAt: 1000 + i });
        await S.writeIndex([c(1), c(2), c(3)]);
        for (const i of [1, 2, 3]) await S.writePage("ch" + i, "<!doctype html><html><body><h1>Chapter " + i + "</h1><p>First words of chapter " + i + ".</p><div>Loose text<br>on two lines</div><p>Last words.</p></body></html>", c(i));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => openPage("ch2"));
      const top = q.frameLocator("#readerFrame").locator(".co-before");
      await top.waitFor();
      assert.ok(/Previous in Saga\s*Chapter 1/.test(await top.innerText()), await top.innerText());
      assert.ok(/Next in Saga\s*Chapter 3/.test(await q.frameLocator("#readerFrame").locator(".co-after").innerText()));
      // Read aloud's blocks from the saved file are the open clip's.
      const same = await q.evaluate(async () => {
        const html = await window.Waypage.store.readPage("ch2");
        return JSON.stringify(window.Waypage.reader.readableIn(html)) === JSON.stringify(window.Waypage.reader.readable()) && window.Waypage.reader.readable().length;
      });
      assert.strictEqual(same, 5, "the saved file's blocks differ from the open clip's");
      await q.evaluate(() => { const M = window.Waypage.motion, inn = M.pageIn; window.turns = []; M.pageIn = (el, side, dir) => { window.turns.push(dir); return inn(el, side, dir); }; });
      await top.click();
      await until(q, () => state.open && state.open.id === "ch1");
      // Going back, the page before comes in from the top (1.23.1).
      await until(q, () => window.turns.length === 1);
      assert.deepStrictEqual(await q.evaluate(() => window.turns), [-1]);
      await q.locator("#readerFolder").click();
      const rows = q.locator("#readingSheet .folder-row");
      await rows.first().waitFor();
      assert.strictEqual(await rows.count(), 3);
      assert.strictEqual(await rows.nth(0).getAttribute("aria-current"), "page");
      await rows.nth(2).click();
      await until(q, () => state.open && state.open.id === "ch3" && !state.sheet);
      await until(q, () => window.turns.length === 2);
      assert.strictEqual(await q.evaluate(() => window.turns[1]), 1);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a sideways swipe goes to the clip before or after in its collection, and stays out of other gestures' way", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (i) => ({ id: "sw" + i, url: "https://example.com/sw" + i, title: "Part " + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0, finished: false, folder: "Swipes", folderAt: 1000 + i });
        await S.writeIndex([c(1), c(2), c(3)]);
        for (const i of [1, 2, 3]) await S.writePage("sw" + i, "<!doctype html><html><body><h1>Part " + i + "</h1><p>First words of part " + i + ".</p><pre>" + "x".repeat(400) + "</pre><p>Last words.</p></body></html>", c(i));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => openPage("sw2"));
      await until(q, () => state.open && state.open.id === "sw2" && C.reader.frameDoc && C.reader.frameDoc.querySelector("h1"));
      // A finger from (x0, y0) to (x1, y1) in a few steps, on `sel` or the text.
      const swipe = (x0, y0, x1, y1, sel) => q.evaluate(async ([x0, y0, x1, y1, sel]) => {
        const d = C.reader.frameDoc, target = sel ? d.querySelector(sel) : d.querySelector("p");
        const t = (x, y) => new Touch({ identifier: 1, target, clientX: x, clientY: y, screenX: x, screenY: y });
        const fire = (type, list, changed) => target.dispatchEvent(new TouchEvent(type, { touches: list, changedTouches: changed || list, bubbles: true, cancelable: true }));
        fire("touchstart", [t(x0, y0)]);
        for (let i = 1; i <= 6; i++) { await new Promise((r) => setTimeout(r, 16)); fire("touchmove", [t(x0 + (x1 - x0) * i / 6, y0 + (y1 - y0) * i / 6)]); }
        fire("touchend", [], [t(x1, y1)]);
        await new Promise((r) => setTimeout(r, 900));
        return state.open.id;
      }, [x0, y0, x1, y1, sel]);
      assert.strictEqual(await swipe(300, 300, 60, 310), "sw3", "left goes to the next");
      await until(q, () => C.reader.frameDoc && /Part 3/.test(C.reader.frameDoc.querySelector("h1").textContent));
      assert.strictEqual(await swipe(80, 300, 330, 300), "sw2", "right goes back");
      await until(q, () => C.reader.frameDoc && /Part 2/.test(C.reader.frameDoc.querySelector("h1").textContent));
      assert.strictEqual(await swipe(300, 200, 200, 400), "sw2", "a mostly downward drag is a scroll");
      assert.strictEqual(await swipe(10, 300, 300, 300), "sw2", "not from the screen's edge, the phone's Back");
      await q.evaluate(() => { const pre = C.reader.frameDoc.querySelector("pre"); pre.style.overflowX = "auto"; pre.style.whiteSpace = "pre"; });
      assert.strictEqual(await swipe(300, 300, 60, 300, "pre"), "sw2", "not on what scrolls sideways");
      await q.evaluate(() => { const d = C.reader.frameDoc, r = d.createRange(); r.selectNodeContents(d.querySelector("p")); d.getSelection().addRange(r); });
      assert.strictEqual(await swipe(300, 300, 60, 300), "sw2", "not with words selected");
      await q.evaluate(() => C.reader.frameDoc.getSelection().removeAllRanges());
      await q.evaluate(() => C.reader.frameDoc.documentElement.setAttribute("data-co-inking", ""));
      assert.strictEqual(await swipe(300, 300, 60, 300), "sw2", "not while Draw is on");
      await q.evaluate(() => C.reader.frameDoc.documentElement.removeAttribute("data-co-inking"));
      assert.strictEqual(await q.frameLocator("#readerFrame").locator("h1").count(), 1);
      assert.strictEqual(await q.evaluate(() => $("readerFrame").style.transform), "", "the page is back in place");
      // At the last clip it gives a little and stays.
      await q.evaluate(() => openPage("sw3"));
      await until(q, () => state.open.id === "sw3" && C.reader.frameDoc && /Part 3/.test(C.reader.frameDoc.querySelector("h1").textContent));
      assert.strictEqual(await swipe(300, 300, 60, 300), "sw3");
      // The switch in Layout turns it off.
      await q.click("#readerAa");
      await q.locator('input[name="sheet-tab"][value="layout"]').evaluate((i) => i.click());
      const sw = q.locator('#readingSheet input[data-pref="swipeClips"]');
      await sw.waitFor();
      assert.ok(await sw.isChecked(), "on by default");
      await sw.evaluate((i) => i.click());
      await q.evaluate(() => new Promise((r) => { addEventListener("popstate", r, { once: true }); history.back(); }));
      await until(q, () => !state.sheet);
      assert.strictEqual(await swipe(80, 300, 330, 300), "sw3", "off: nothing");
      await q.evaluate(() => store("waypage.swipeClips", true));
      // In Pages, a turn past the last page goes on to the next clip.
      await q.evaluate(() => { openPage("sw1"); });
      await until(q, () => state.open.id === "sw1" && C.reader.frameDoc && /Part 1/.test(C.reader.frameDoc.querySelector("h1").textContent));
      await q.evaluate(() => setReading({ layout: "pages" }));
      await until(q, () => C.reader.paged && C.reader.pageInfo());
      const last = await q.evaluate(() => C.reader.pageInfo().pages);
      for (let i = 1; i < last; i++) assert.strictEqual(await swipe(300, 300, 60, 300), "sw1", "turns a page");
      assert.strictEqual(await q.evaluate(() => C.reader.pageInfo().page), last);
      assert.strictEqual(await swipe(300, 300, 60, 300), "sw2", "past the last page, the next clip");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("drawing in Pages keeps the page still, and a pinch zooms it in place", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => q.errors.push(e.message));
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await q.waitForTimeout(1000);
      await q.evaluate(async () => { const m = await C.notes.create("lines"); state.pages.unshift(m); await C.store.writeIndex(state.pages); openPage(m.id); });
      await until(q, () => state.open && C.reader.frameDoc && C.reader.frameDoc.querySelector("img[data-page]"));
      await q.evaluate(() => setNoteLook({ layout: "pages" }));
      await until(q, () => C.reader.paged && C.reader.pageInfo());
      await q.evaluate(() => { inkStart(); C.ink.setting({ finger: true }); });
      await until(q, () => C.ink.on);
      // Touches from the page's own document, as the swipe test does.
      const touch = (steps) => q.evaluate(async (steps) => {
        const d = C.reader.frameDoc, target = d.querySelector(".co-ink") || d.body;
        const t = (id, x, y) => new Touch({ identifier: id, target, clientX: x, clientY: y, screenX: x, screenY: y });
        const fire = (type, list, ch) => target.dispatchEvent(new TouchEvent(type, { touches: list.map((p) => t(...p)), changedTouches: (ch || list).map((p) => t(...p)), bubbles: true, cancelable: true }));
        for (const [type, list, ch] of steps) { fire(type, list, ch); await new Promise((r) => setTimeout(r, 16)); }
      }, steps);
      // A finger drawing: pointer events along `pts` on the page's layer.
      const stroke = (pts) => q.evaluate(async (pts) => {
        const d = C.reader.frameDoc, svg = [...d.querySelectorAll(".co-ink")].find((l) => l.getBoundingClientRect().right > 0 && l.getBoundingClientRect().left < 390), P = d.defaultView.PointerEvent;
        const fire = (type, [x, y]) => svg.dispatchEvent(new P(type, { pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1, bubbles: true, cancelable: true }));
        fire("pointerdown", pts[0]);
        for (const q of pts.slice(1)) { fire("pointermove", q); await new Promise((r) => setTimeout(r, 16)); }
        fire("pointerup", pts[pts.length - 1]);
        await new Promise((r) => setTimeout(r, 100));
      }, pts);
      const state_ = () => q.evaluate(() => ({ x: C.reader.frameWin.scrollX, z: C.reader.pageZoom(), viewer: !!document.querySelector(".viewer:not([hidden])") }));
      // A finger sweeping sideways draws, and neither moves nor turns the page.
      await stroke(Array.from({ length: 9 }, (_, i) => [100 + i * 25, 400]));
      assert.deepStrictEqual(await state_(), { x: 0, z: 1, viewer: false });
      // A pinch zooms the page where it is: no viewer.
      const pinch = [["touchstart", [[1, 150, 400]]], ["touchstart", [[1, 150, 400], [2, 240, 400]], [[2, 240, 400]]]];
      for (let i = 1; i <= 8; i++) pinch.push(["touchmove", [[1, 150 - i * 8, 400], [2, 240 + i * 8, 400]]]);
      pinch.push(["touchend", [], [[1, 86, 400], [2, 304, 400]]]);
      const spot = () => q.evaluate(() => { const r = C.reader.frameDoc.querySelector("img[data-page]").getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; });
      const r0 = await spot();
      await touch(pinch);
      // The spot under the fingers stays under them, as in Scroll.
      const r1 = await spot(), fx = (195 - r0.l) / r0.w, fy = (400 - r0.t) / r0.h;
      assert.ok(Math.abs(r1.l + fx * r1.w - 195) < 3 && Math.abs(r1.t + fy * r1.h - 400) < 3, "zoomed about the fingers: " + JSON.stringify([r0, r1]));
      const z = await state_();
      assert.ok(z.z > 1.5 && !z.viewer, "zoomed in place: " + JSON.stringify(z));
      await q.evaluate(() => C.reader.unzoomPage());
      assert.strictEqual(await q.evaluate(() => C.reader.pageZoom()), 1);
      // The stroke made a second sheet. A pinch whose first finger lifts first,
      // the other drifting sideways, neither turns nor shows the next sheet.
      await until(q, () => C.reader.pageInfo().pages >= 2);
      const drift = [["touchstart", [[1, 150, 400]]], ["touchstart", [[1, 150, 400], [2, 240, 400]], [[2, 240, 400]]]];
      for (let i = 1; i <= 8; i++) drift.push(["touchmove", [[1, 150 - i * 8, 400], [2, 240 + i * 8, 400]]]);
      drift.push(["touchend", [[2, 304, 400]], [[1, 86, 400]]]);
      for (let i = 1; i <= 6; i++) drift.push(["touchmove", [[2, 304 - i * 15, 400]]]);
      drift.push(["touchend", [], [[2, 214, 400]]]);
      await touch(drift);
      await q.waitForTimeout(500);
      const kept = await q.evaluate(() => ({ x: C.reader.frameWin.scrollX, page: C.reader.pageInfo().page, z: C.reader.pageZoom(), locked: C.reader.lockedPages() }));
      assert.ok(kept.x === 0 && kept.page === 1 && kept.z > 1.5, "stays on the page: " + JSON.stringify(kept));
      // Zoomed, only the locked page shows.
      assert.strictEqual(await q.evaluate(() => [...C.reader.frameDoc.querySelectorAll("img[data-page]")].filter((i) => getComputedStyle(i).visibility !== "hidden").length), 1);
      await q.evaluate(() => C.reader.unzoomPage());
      // Two fingers swept sideways turn the page, and the new one is locked.
      const swipe2 = [["touchstart", [[1, 250, 400]]], ["touchstart", [[1, 250, 400], [2, 320, 400]], [[2, 320, 400]]]];
      for (let i = 1; i <= 8; i++) swipe2.push(["touchmove", [[1, 250 - i * 15, 400], [2, 320 - i * 15, 400]]]);
      swipe2.push(["touchend", [[2, 200, 400]], [[1, 130, 400]]], ["touchend", [], [[2, 200, 400]]]);
      await touch(swipe2);
      await until(q, () => C.reader.pageInfo().page === 2 && Math.round(C.reader.frameWin.scrollX) === C.reader.frameWin.innerWidth);
      assert.strictEqual(await q.evaluate(() => C.reader.pageZoom()), 1);
      assert.deepStrictEqual(await q.evaluate(() => C.reader.lockedPages().length), 1);
      // A selection dragged to the edge and held carries over to the next page.
      await q.evaluate(() => { C.reader.turnSide("left", true); C.ink.setting({ tool: "select" }); });
      await until(q, () => C.reader.pageInfo().page === 1);
      const ptr = (seq) => q.evaluate(async (seq) => {
        const d = C.reader.frameDoc, svg = [...d.querySelectorAll(".co-ink")].find((l) => l.getBoundingClientRect().right > 0 && l.getBoundingClientRect().left < 390), P = d.defaultView.PointerEvent;
        for (const [type, x, y, wait] of seq) {
          svg.dispatchEvent(new P(type, { pointerId: 9, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1, bubbles: true, cancelable: true }));
          await new Promise((r) => setTimeout(r, wait || 20));
        }
      }, seq);
      await ptr([["pointerdown", 200, 400], ["pointerup", 200, 400, 600]]);
      assert.strictEqual(await q.evaluate(() => C.ink.state().selected), 1, "the stroke is taken");
      await ptr([["pointerdown", 200, 400], ["pointermove", 300, 400], ["pointermove", 380, 400], ["pointermove", 382, 400, 400], ["pointerup", 382, 400, 300]]);
      assert.strictEqual(await q.evaluate(() => C.reader.pageInfo().page), 2, "held at the edge, the page turns");
      const carried = await q.evaluate(() => { const o = JSON.parse(C.ink.snapshot()); return { one: (o[1] || []).filter((x) => x.t === "p").length, two: (o[2] || []).filter((x) => x.t === "p").length }; });
      assert.deepStrictEqual(carried, { one: 0, two: 1 }, "the stroke is on the page it was carried to");
      await q.evaluate(() => C.ink.setting({ tool: "pen" }));
      // A stroke that runs off the page's edge stays on it, cut at the edge.
      await stroke(Array.from({ length: 9 }, (_, i) => [300 + i * 30, 300]));
      const pagesNow = await q.evaluate(() => JSON.parse(C.ink.snapshot()));
      const last = Object.values(pagesNow).flat().filter((x) => x.t === "p").pop();
      let max = 0;
      for (let i = 0; i < last.p.length; i += 3) max = Math.max(max, last.p[i]);
      assert.ok(max <= 1, "stops at the page's edge: " + max);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("a note in Pages: a sheet tapped in Page view is shown whole, a cut-off turn still ends, a stray scroll goes back on a page", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => q.errors.push(e.message));
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await q.waitForTimeout(1000);
      await q.evaluate(async () => { const m = await C.notes.create("lines"); state.pages.unshift(m); await C.store.writeIndex(state.pages); openPage(m.id); });
      await until(q, () => state.open && C.reader.frameDoc && C.reader.frameDoc.querySelector("img[data-page]"));
      await q.waitForTimeout(800);
      // Six sheets, added as Page view's Paste adds them.
      await q.evaluate(async () => {
        const h = C.files.noteHeld(), order = [{ from: 1 }, ...Array.from({ length: 5 }, () => ({ sheet: { bg: "paper" }, strokes: [], images: {} }))];
        await C.ink.flush(); C.ink.arrange(order); await C.notes.arrange(state.open.id, h.data, order); await C.ink.flush(); C.files.resheet();
      });
      await until(q, () => C.reader.frameDoc.querySelectorAll(".co-comic > img").length === 6);
      await q.evaluate(() => setNoteLook({ layout: "pages" }));
      await until(q, () => C.reader.paged && C.reader.pageInfo() && C.reader.pageInfo().pages === 6);
      const off = () => q.evaluate(() => { const w = C.reader.frameWin, wd = C.reader.frameDoc.documentElement.getBoundingClientRect().width; return { page: C.reader.pageInfo().page, x: Math.abs(w.scrollX) / wd }; });
      // A sheet chosen in Page view is a jump: there at once, not half-way through a turn.
      await q.evaluate(() => openPageView());
      await q.locator('#readingSheet[data-kind="pageview"]:not([hidden]) .pv-sheet[data-n="4"]').click();
      await until(q, () => !state.sheet);
      let o = await off();
      assert.strictEqual(o.page, 4);
      assert.ok(Math.abs(o.x - 3) < 0.01, "on sheet 4's screen: " + o.x);
      // A turn whose frames never come (a frame not painted) still ends on its page.
      await q.evaluate(() => { const w = C.reader.frameWin; w.__raf = w.requestAnimationFrame; w.requestAnimationFrame = () => 0; C.reader.turn(1); });
      await q.waitForTimeout(1500);
      await q.evaluate(() => { const w = C.reader.frameWin; w.requestAnimationFrame = w.__raf; });
      o = await off();
      assert.strictEqual(o.page, 5);
      assert.ok(Math.abs(o.x - 4) < 0.01, "the turn ended on page 5: " + o.x);
      // Moved half a page by anything else, it goes back on a page.
      await q.evaluate(() => { const w = C.reader.frameWin; w.scrollTo(w.scrollX - w.innerWidth * 0.4, 0); });
      await q.waitForTimeout(500);
      o = await off();
      assert.ok(Math.abs(o.x - Math.round(o.x)) < 0.01, "back on a page: " + o.x);
      assert.strictEqual(o.page, Math.round(o.x) + 1);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("a note zoomed in Pages, two up: both pages can be drawn on, and a sheet chosen in Page view is the one shown", async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 752 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => q.errors.push(e.message));
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await q.waitForTimeout(1000);
      await q.evaluate(async () => { const m = await C.notes.create("lines"); state.pages.unshift(m); await C.store.writeIndex(state.pages); openPage(m.id); });
      await until(q, () => state.open && C.reader.frameDoc && C.reader.frameDoc.querySelector("img[data-page]"));
      await q.waitForTimeout(800);
      await q.evaluate(async () => {
        const h = C.files.noteHeld(), order = [{ from: 1 }, ...Array.from({ length: 7 }, () => ({ sheet: { bg: "paper" }, strokes: [], images: {} }))];
        await C.ink.flush(); C.ink.arrange(order); await C.notes.arrange(state.open.id, h.data, order); await C.ink.flush(); C.files.resheet();
      });
      await until(q, () => C.reader.frameDoc.querySelectorAll(".co-comic > img").length === 8);
      await q.evaluate(() => setNoteLook({ layout: "pages" }));
      await until(q, () => C.reader.paged && C.reader.pageInfo() && C.reader.frameDoc.documentElement.classList.contains("co-two"));
      await q.evaluate(() => { inkStart(); C.ink.setting({ finger: true }); });
      await until(q, () => C.ink.on);
      // The screen with sheets 4 and 5, zoomed in by a pinch.
      await q.evaluate(() => C.reader.turn(2, true));
      await until(q, () => String(C.reader.lockedPages()) === "4,5");
      await q.evaluate(async () => {
        const d = C.reader.frameDoc, target = d.querySelector(".co-ink") || d.body;
        const t = (id, x, y) => new Touch({ identifier: id, target, clientX: x, clientY: y, screenX: x, screenY: y });
        const fire = (type, list, ch) => target.dispatchEvent(new TouchEvent(type, { touches: list.map((p) => t(...p)), changedTouches: (ch || list).map((p) => t(...p)), bubbles: true, cancelable: true }));
        const steps = [["touchstart", [[1, 600, 400]]], ["touchstart", [[1, 600, 400], [2, 700, 400]], [[2, 700, 400]]]];
        for (let i = 1; i <= 8; i++) steps.push(["touchmove", [[1, 600 - i * 10, 400], [2, 700 + i * 10, 400]]]);
        steps.push(["touchend", [], [[1, 520, 400], [2, 780, 400]]]);
        for (const [type, list, ch] of steps) { fire(type, list, ch); await new Promise((r) => setTimeout(r, 16)); }
      });
      await until(q, () => C.reader.pageZoom() > 1.5);
      // Zoomed, the screen is still the two sheets it was: the transform doesn't count.
      assert.strictEqual(String(await q.evaluate(() => C.reader.lockedPages())), "4,5", "both pages of the screen can be drawn on while zoomed");
      // Page view's sheet 3 is a jump to the screen it's on, zoom or not.
      await q.evaluate(() => openPageView());
      await q.locator('#readingSheet[data-kind="pageview"]:not([hidden]) .pv-sheet[data-n="3"]').click();
      await until(q, () => !state.sheet);
      const o = await q.evaluate(() => ({ locked: String(C.reader.lockedPages()), zoom: C.reader.pageZoom(), x: Math.abs(C.reader.frameWin.scrollX) / C.reader.frameDoc.documentElement.getBoundingClientRect().width }));
      assert.deepStrictEqual(o, { locked: "2,3", zoom: 1, x: 1 });
      // Each layer back over its own sheet.
      const off = await q.evaluate(() => [...C.reader.frameDoc.querySelectorAll(".co-ink")].map((svg) => {
        const img = C.reader.pageImg(svg.dataset.page), b = C.reader.pageBox(img), ir = img.getBoundingClientRect(), r = svg.getBoundingClientRect();
        return Math.max(Math.abs(r.left - (ir.left + b.left - img.offsetLeft)), Math.abs(r.top - (ir.top + b.top - img.offsetTop)), Math.abs(r.width - b.width));
      }));
      assert.ok(off.length && Math.max(...off) < 1, "layers over their sheets: " + off);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("in Scroll, a selection dragged to the bottom edge scrolls the page along with it", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => q.errors.push(e.message));
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await q.waitForTimeout(1000);
      await q.evaluate(async () => { const m = await C.notes.create("lines"); state.pages.unshift(m); await C.store.writeIndex(state.pages); openPage(m.id); });
      await until(q, () => state.open && C.reader.frameDoc && C.reader.frameDoc.querySelector("img[data-page]"));
      await q.evaluate(() => { inkStart(); C.ink.setting({ finger: true }); });
      await until(q, () => C.ink.on);
      const ptr = (seq) => q.evaluate(async (seq) => {
        const d = C.reader.frameDoc, svg = d.querySelector(".co-ink"), P = d.defaultView.PointerEvent;
        for (const [type, x, y, wait] of seq) {
          svg.dispatchEvent(new P(type, { pointerId: 9, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1, bubbles: true, cancelable: true }));
          await new Promise((r) => setTimeout(r, wait || 20));
        }
      }, seq);
      await ptr([["pointerdown", 100, 300], ["pointermove", 200, 300], ["pointermove", 300, 300], ["pointerup", 300, 300, 400]]);
      await until(q, () => C.files.noteSheets() >= 2);
      await q.evaluate(() => C.ink.setting({ tool: "select" }));
      await ptr([["pointerdown", 200, 300], ["pointerup", 200, 300, 600]]);
      const y = () => q.evaluate(() => C.reader.frameWin.scrollY);
      const y0 = await y();
      await ptr([["pointerdown", 200, 300], ["pointermove", 200, 600], ["pointermove", 200, 830, 20]]);
      // Sampled while held at the edge: the speed builds up and the steps stay even.
      const ys = await q.evaluate(async () => { const out = []; for (let i = 0; i < 12; i++) { out.push(C.reader.frameWin.scrollY); await new Promise((r) => setTimeout(r, 50)); } return out; });
      await ptr([["pointerup", 200, 831, 200]]);
      const steps = ys.slice(1).map((v, i) => v - ys[i]);
      assert.ok(ys[ys.length - 1] > y0 + 20, "it scrolls on: " + ys);
      assert.ok(ys[ys.length - 1] - y0 < 700, "at an ordinary pace, not a jump: " + ys);
      assert.ok(steps.every((d, i) => d >= 0 && (i === 0 || d <= steps[i - 1] * 2 + 4)), "smooth steps: " + steps);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("holding the pen still makes a rough line straight and a rough circle round, if the Draw tab's switch is on", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => q.errors.push(e.message));
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await q.waitForTimeout(1000);
      await q.evaluate(async () => { const m = await C.notes.create("lines"); state.pages.unshift(m); await C.store.writeIndex(state.pages); openPage(m.id); });
      await until(q, () => state.open && C.reader.frameDoc && C.reader.frameDoc.querySelector("img[data-page]"));
      await q.evaluate(() => { inkStart(); C.ink.setting({ finger: true }); });
      await until(q, () => C.ink.on);
      const ptr = (seq) => q.evaluate(async (seq) => {
        const d = C.reader.frameDoc, svg = d.querySelector(".co-ink"), P = d.defaultView.PointerEvent;
        for (const [type, x, y, wait] of seq) {
          svg.dispatchEvent(new P(type, { pointerId: 9, pointerType: "touch", isPrimary: true, clientX: x, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1, bubbles: true, cancelable: true }));
          await new Promise((r) => setTimeout(r, wait || 16));
        }
      }, seq);
      const last = () => q.evaluate(() => { const o = JSON.parse(C.ink.snapshot()); const l = Object.values(o).flat().filter((x) => x.t === "p"); return l.length ? { n: l.length, p: l[l.length - 1].p } : { n: 0, p: [] }; });
      const line = [["pointerdown", 60, 300]];
      for (let i = 1; i <= 20; i++) line.push(["pointermove", 60 + i * 12, 300 + i * 0.5 + (i % 3) * 3]);
      // Held still, then lifted: a straight line from the start to the end.
      await ptr([...line, ["pointermove", 300, 310, 700], ["pointerup", 300, 310]]);
      let l = await last();
      assert.strictEqual(l.p.length, 13 * 3, "twelve even steps: " + l.p.length);
      const dev = Math.max(...Array.from({ length: 13 }, (_, i) => Math.abs(l.p[3 * i + 1] - (l.p[1] + (l.p[37] - l.p[1]) * i / 12))));
      assert.ok(dev < 0.002, "on one straight line: " + dev);
      // Not held: kept as drawn.
      await ptr([...line, ["pointerup", 300, 310]]);
      l = await last();
      assert.ok(l.p.length > 13 * 3, "no hold, no change");
      // Held, then moved on: the end follows the pen.
      await ptr([...line, ["pointermove", 300, 310, 700], ["pointermove", 320, 380], ["pointerup", 320, 380]]);
      l = await last();
      const box = await q.evaluate(() => { const r = C.reader.frameDoc.querySelector(".co-ink").getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; });
      assert.ok(Math.abs(box.x + l.p[36] * box.w - 320) < 3 && Math.abs(box.y + l.p[37] * box.w - 380) < 4, "the end followed the pen: " + JSON.stringify([l.p.slice(36), box]));
      // A rough circle.
      const ring = [["pointerdown", 280, 380]];
      for (let i = 1; i <= 40; i++) { const a = (i / 40) * Math.PI * 2, r = 70 + (i % 4) * 2; ring.push(["pointermove", 200 + r * Math.cos(a), 380 + r * Math.sin(a)]); }
      await ptr([...ring, ["pointermove", 270, 380, 700], ["pointerup", 270, 380]]);
      l = await last();
      assert.strictEqual(l.p.length, 65 * 3, "a closed round shape");
      const mx = l.p.filter((_, i) => i % 3 === 0), my = l.p.filter((_, i) => i % 3 === 1);
      const cx = (Math.max(...mx) + Math.min(...mx)) / 2, cy = (Math.max(...my) + Math.min(...my)) / 2;
      const rs = mx.map((x, i) => Math.hypot(x - cx, my[i] - cy));
      assert.ok(Math.max(...rs) - Math.min(...rs) < 0.004, "all the same distance from the middle");
      // Held, then dragged on: the circle moves with the pen, the same size.
      await ptr([...ring, ["pointermove", 270, 380, 700], ["pointermove", 290, 395], ["pointermove", 310, 410], ["pointerup", 310, 410]]);
      const moved = await last();
      assert.strictEqual(moved.p.length, 65 * 3, "still the circle");
      const nx = moved.p.filter((_, i) => i % 3 === 0), ny = moved.p.filter((_, i) => i % 3 === 1);
      const ncx = (Math.max(...nx) + Math.min(...nx)) / 2, ncy = (Math.max(...ny) + Math.min(...ny)) / 2;
      const lw = await q.evaluate(() => C.reader.frameDoc.querySelector(".co-ink").getBoundingClientRect().width);
      assert.ok(Math.abs((ncx - cx) * lw - 40) < 3 && Math.abs((ncy - cy) * lw - 30) < 3, "moved by the pen's drag");
      assert.ok(Math.abs((Math.max(...nx) - Math.min(...nx)) - (Math.max(...mx) - Math.min(...mx))) < 0.002, "the same size");
      // Off in the Draw tab: kept as drawn.
      await q.evaluate(() => inkShapes(false));
      await ptr([...line, ["pointermove", 300, 310, 700], ["pointerup", 300, 310]]);
      l = await last();
      assert.ok(l.p.length > 13 * 3, "switched off, kept as drawn");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("Page view's ⋯ › Background for new pages changes a note's paper; the pages there keep theirs", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => { const m = await C.notes.create("blank"); state.pages.unshift(m); await C.store.writeIndex(state.pages); openPage(m.id); });
      await until(q, () => state.open && state.open.note && C.reader.frameDoc && C.reader.frameDoc.querySelector("img[data-page]"));
      await q.evaluate(() => { C.files.addSheet(); openPageView(); });
      await q.click(".pv-more");
      await q.click('.pv-menu .row:has-text("Background for new pages")');
      assert.strictEqual(await q.evaluate(() => document.querySelector('.pv-bar .pv-choice[aria-pressed="true"]').textContent), "Blank note");
      await q.click('.pv-bar .pv-choice:has-text("Lines note")');
      await until(q, () => state.open.note.paper === "lines");
      const after = await q.evaluate(async () => ({ one: C.ink.backKind(1), two: C.ink.backKind(2), saved: (await C.store.readIndex()).find((x) => x.id === state.open.id).note.paper, bar: document.querySelector(".pv-bar").hidden }));
      assert.deepStrictEqual(after, { one: "blank", two: "", saved: "lines", bar: true });
      // Back to Blank: the first page's own paper is the note's again.
      await q.click(".pv-more");
      await q.click('.pv-menu .row:has-text("Background for new pages")');
      await q.click('.pv-bar .pv-choice:has-text("Blank note")');
      await until(q, () => state.open.note.paper === "blank");
      assert.strictEqual(await q.evaluate(() => C.ink.backKind(1)), "");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Page view's Move puts the selected pages after another, their drawings with them, and its Undo button puts them back", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => { const m = await C.notes.create("blank"); state.pages.unshift(m); await C.store.writeIndex(state.pages); openPage(m.id); });
      await until(q, () => state.open && state.open.note && C.reader.frameDoc && C.reader.frameDoc.querySelector("img[data-page]"));
      // Three pages, each told apart by a paper of its own.
      const kinds = () => q.evaluate(() => [1, 2, 3].map((n) => C.ink.backKind(n) || "-"));
      await q.evaluate(async () => {
        C.files.addSheet(); C.files.addSheet();
        const pic = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==";
        C.ink.setBack(1, "lines", pic, 1.4); C.ink.setBack(2, "squares", pic, 1.4); C.ink.backsDone();
        openPageView();
      });
      assert.deepStrictEqual(await kinds(), ["lines", "squares", "-"]);
      const select = (n) => q.evaluate((n) => { const b = document.querySelector('.pv-sheet[data-n="' + n + '"]'); b.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); }, n);
      await select(1);
      await q.click('.pv-tool:has-text("Move")');
      assert.strictEqual(await q.locator(".pv-spot").count(), 2, "a spot under each page that isn't moving");
      await q.click('.pv-item:nth-child(3) .pv-spot');
      await until(q, () => C.ink.backKind(3) === "lines");
      assert.deepStrictEqual(await kinds(), ["squares", "-", "lines"]);
      assert.deepStrictEqual(await q.evaluate(() => ({ sel: [...document.querySelectorAll(".pv-item.on .pv-sheet")].map((b) => b.dataset.n), spots: document.querySelectorAll(".pv-spot").length })), { sel: ["3"], spots: 0 });
      // Undo, from Page view's own button (the toast only says it was moved).
      assert.strictEqual(await q.locator("#toast .toast-act").count(), 0, "the toast has no Undo");
      await q.click(".pv-undo");
      await until(q, () => C.ink.backKind(1) === "lines");
      assert.deepStrictEqual(await kinds(), ["lines", "squares", "-"]);
      assert.strictEqual(await q.evaluate(() => document.querySelector(".pv-undo").disabled), true, "nothing left to undo");
      // A note shows the Page view button in its bar.
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerPages").hidden), false);
      // To the start (Undo left nothing selected).
      await select(3);
      await q.click('.pv-tool:has-text("Move")');
      await q.click('.pv-bar .pv-choice:has-text("To the start")');
      await until(q, () => C.ink.backKind(2) === "lines");
      assert.deepStrictEqual(await kinds(), ["-", "lines", "squares"]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("the settings sheet has a Draw tab with the shapes switch, for a note and for a PDF", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => { const m = await C.notes.create("lines"); state.pages.unshift(m); await C.store.writeIndex(state.pages); openPage(m.id); });
      await until(q, () => state.open && state.open.note && C.reader.frameDoc);
      const tab = await q.evaluate(() => {
        const box = readerSettings();
        const part = box.querySelector('.rc-part[data-part="draw"]'), sw = part && part.querySelector("input.switch");
        return { has: !!part, on: sw && sw.checked, tabs: [...box.querySelectorAll(".sheet-tabs [role=radio], .sheet-tabs input, .sheet-tabs button")].length };
      });
      assert.ok(tab.has && tab.on === true && tab.tabs >= 2, JSON.stringify(tab)); // Layout and Draw: a note's Auto-scroll tab is off by default (2026-12)
      await q.evaluate(() => { const sw = readerSettings().querySelector('.rc-part[data-part="draw"] input.switch'); sw.checked = false; sw.dispatchEvent(new Event("change")); });
      assert.strictEqual(await q.evaluate(() => C.ink.state().shapes), false);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a collection's EPUB carries its cover: a picture of your own, else what the library shows", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
        await S.writeCover("ucov1.png", png, "image/png");
        const c = (i) => ({ id: "bk" + i, url: "https://example.com/bk" + i, title: "Part " + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0, finished: false, folder: "Tome", folderAt: i, coverPick: "ucov1.png" });
        await S.writeIndex([c(1), c(2)]);
        for (const i of [1, 2]) await S.writePage("bk" + i, "<!doctype html><html><body><h1>Part " + i + "</h1><p>Words of part " + i + ".</p></body></html>", c(i));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const book = () => q.evaluate(async () => {
        const B = window.Waypage.backup;
        let got = null;
        window.Waypage.platform.download = (name, blob) => { got = blob; };
        await exportAs({ pages: folderPages("Tome"), title: "Tome" }, "epub", "save", document.createElement("button"));
        const files = await B.zipEntries(got);
        const opf = new TextDecoder().decode(await B.zipRead(got, files.get("OEBPS/content.opf")));
        const cover = (opf.match(/<item [^>]*properties="cover-image"[^>]*>/) || [""])[0];
        const href = (cover.match(/href="([^"]+)"/) || [])[1];
        const bytes = href ? [...await B.zipRead(got, files.get("OEBPS/" + href))] : [];
        return { cover, bytes: bytes.length, png: bytes[1] === 0x50, page: files.has("OEBPS/cover.xhtml") };
      });
      const own = await book();
      assert.ok(/href="images\/cover\.png"/.test(own.cover), own.cover);
      assert.ok(own.png && own.page, JSON.stringify(own));
      // Automatic, with no pictures: the title card.
      await q.evaluate(async () => { for (const p of state.pages) delete p.coverPick; });
      const auto = await book();
      assert.ok(/href="images\/cover\.jpg"/.test(auto.cover) && auto.page, JSON.stringify(auto));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("exporting a collection shows what it's making, then gives the button back", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const c = (i) => ({ id: "xb" + i, url: "https://example.com/xb" + i, title: "Part " + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0, finished: false, folder: "Tome", folderAt: i });
        await window.Waypage.store.writeIndex([c(1), c(2), c(3)]);
        for (const i of [1, 2, 3]) await window.Waypage.store.writePage("xb" + i, "<!doctype html><html><body><h1>Part " + i + "</h1><p>Words.</p></body></html>", c(i));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        let file = null;
        window.Waypage.platform.download = (name) => { file = name; };
        const box = exportControls({ pages: folderPages("Tome"), title: "Tome" }, () => {});
        document.body.append(box);
        const [save, other] = box.querySelectorAll(".export-actions button");
        const face = save.textContent;
        const seen = [];
        let bar = false, held = false;
        new MutationObserver(() => {
          const l = save.querySelector(".export-label");
          if (l && seen[seen.length - 1] !== l.textContent) seen.push(l.textContent);
          bar = bar || !!save.querySelector(".export-bar .progress-fill");
          held = held || (!!l && box.querySelector(".dropdown-btn").disabled);
        }).observe(save, { subtree: true, childList: true, characterData: true });
        const kind = box.querySelector(".dropdown-btn");
        save.click();
        await new Promise((r) => { const t = setInterval(() => { if (file) { clearInterval(t); r(); } }, 20); });
        await new Promise((r) => setTimeout(r, 0));
        return { seen, bar, held, file, face, after: save.textContent, busy: save.classList.contains("busy"), disabled: save.disabled || kind.disabled || other.disabled };
      });
      assert.strictEqual(got.file, "Tome.epub");
      assert.deepStrictEqual(got.seen.slice(0, 1), ["Making the book…"], JSON.stringify(got.seen));
      assert.ok(got.seen.includes("Chapter 2 of 3") && got.seen.includes("Packing the book…"), JSON.stringify(got.seen));
      assert.ok(got.bar && got.held, JSON.stringify(got));
      assert.ok(got.after === got.face && !got.busy && !got.disabled, JSON.stringify(got));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a collection exports without chapter headers when the switch is off, and remembers it", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const c = (i) => ({ id: "ch" + i, url: "https://example.com/ch" + i, title: "Part " + i, site: "example.com", byline: "Ann Author", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0, finished: false, folder: "Tome", folderAt: i });
        await window.Waypage.store.writeIndex([c(1), c(2)]);
        for (const i of [1, 2]) await window.Waypage.store.writePage("ch" + i, "<!doctype html><html><body><header class=\"co-head\"><p class=\"co-meta\">example.com</p><h1>Part " + i + "</h1><p class=\"co-byline\">Ann Author</p></header><p>Words of part " + i + ".</p></body></html>", c(i));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const made = (heads) => q.evaluate(async (heads) => {
        const B = window.Waypage.backup;
        let got = null;
        window.Waypage.platform.download = (name, blob) => { got = blob; };
        const what = { pages: folderPages("Tome"), title: "Tome" };
        const box = document.body.appendChild(exportControls(what, () => {}));
        const sw = box.querySelector('[data-pref="exportHeads"]');
        if (sw.checked !== heads) sw.click();
        const opts = { heads: sw.checked };
        box.remove();
        await exportAs(what, "epub", "save", document.createElement("button"), opts);
        if (!got) return { err: document.body.innerText.slice(-300) };
        const files = await B.zipEntries(got);
        const read = async (n) => new TextDecoder().decode(await B.zipRead(got, files.get(n)));
        const ch = await read("OEBPS/text/1.xhtml");
        const nav = await read("OEBPS/nav.xhtml");
        const md = (await B.exportMarkdownAll(what.pages, "Tome", null, opts)).text;
        const html = (await B.exportPages(what.pages, "Tome", null, opts)).html;
        return { ch, nav, md, html, stored: localStorage.getItem("waypage.exportHeads") };
      }, heads);
      const on = await made(true);
      assert.ok(!on.err, on.err + " | " + q.errors.join(" | "));
      assert.ok(/<h1[^>]*>Part 1<\/h1>/.test(on.ch) && /Ann Author/.test(on.ch), on.ch);
      assert.ok(/## Part 1/.test(on.md) && /<h2>Part 1<\/h2>/.test(on.html), on.md);
      const off = await made(false);
      assert.strictEqual(off.stored, "false");
      assert.ok(!/Part 1|Ann Author|co-meta/.test(off.ch.split("<body>")[1]) && /Words of part 1/.test(off.ch), off.ch);
      assert.ok(/Part 1/.test(off.nav), "the contents still name each chapter");
      assert.ok(!/Part 1|Ann Author/.test(off.md) && /Words of part 2/.test(off.md), off.md);
      assert.ok(!/Part 1|co-head/.test(off.html) && /Words of part 1/.test(off.html), off.html);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a collection's export edits change only the exported copy: chapters, title, author, repeated lines, find and replace", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const c = (i) => ({ id: "ee" + i, url: "https://example.com/ee" + i, title: "Part " + i, site: "example.com", byline: "Ann Author", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0, finished: false, folder: "Saga", folderAt: i });
        await window.Waypage.store.writeIndex([1, 2, 3, 4, 5].map(c));
        for (const i of [1, 2, 3, 4, 5]) await window.Waypage.store.writePage("ee" + i, "<!doctype html><html><body><header class=\"co-head\"><h1>Part " + i + "</h1></header><div class=\"co-body\"><p>Previous Chapter Next Chapter</p><p>Words of part " + i + ".</p><p>A/N: thanks for reading " + i + "</p></div></body></html>", c(i));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => { openFolder("Saga"); setFolderMode("export"); });
      const box = q.locator(".export");
      await box.locator(".nav-row", { hasText: "Clean up the text" }).click();
      await box.locator(".export-lines .switch").first().waitFor();
      assert.match(await box.locator(".export-lines").innerText(), /Previous Chapter Next Chapter[\s\S]*In 5 of 5 chapters/);
      await box.locator(".export-lines .switch").first().check();
      await box.locator("input.feed-input").first().fill("A/N: *");
      await box.locator(".export-back").click();
      await box.locator(".nav-row", { hasText: "Book details" }).click();
      await box.locator("input.feed-input").nth(0).fill("The Saga");
      await box.locator("input.feed-input").nth(1).fill("A. Writer");
      await box.locator(".export-back").click();
      assert.match(await box.innerText(), /1 repeated line left out, 1 find and replace/);
      // The pick rows' drop-downs: pick chapters 2 to 3 the way a person does.
      for (const [label, option] of [["First chapter", "2. Part 2"], ["Last chapter", "3. Part 3"]]) {
        await box.locator(".pick-row", { hasText: label }).locator(".dropdown-btn").click();
        await q.getByRole("listbox", { name: label }).getByRole("option", { name: option }).click();
      }
      const out = await q.evaluate(async () => {
        const B = window.Waypage.backup;
        let got = null, name = null;
        window.Waypage.platform.download = (n, blob) => { name = n; got = blob; };
        document.querySelector(".export .export-save").click();
        await new Promise((r) => { const t = setInterval(() => { if (got) { clearInterval(t); r(); } }, 20); });
        const files = await B.zipEntries(got);
        const read = async (n) => new TextDecoder().decode(await B.zipRead(got, files.get(n)));
        const opf = await read("OEBPS/content.opf");
        const chapters = [...files.keys()].filter((k) => /^OEBPS\/text\/\d+\.xhtml$/.test(k));
        const one = await read("OEBPS/text/1.xhtml");
        const kept = await window.Waypage.store.readPage("ee2");
        return { name, opf, chapters: chapters.length, one, kept, stored: JSON.parse(localStorage.getItem("waypage.exportEdits")).Saga };
      });
      assert.strictEqual(out.name, "The Saga.epub");
      assert.match(out.opf, /<dc:title>The Saga<\/dc:title>/);
      assert.match(out.opf, /<dc:creator>A\. Writer<\/dc:creator>/);
      assert.strictEqual(out.chapters, 2, "chapters 2 and 3 only");
      assert.ok(/Words of part 2/.test(out.one) && !/Previous Chapter|A\/N|thanks for reading/.test(out.one), out.one);
      assert.ok(/Previous Chapter Next Chapter/.test(out.kept) && /A\/N: thanks/.test(out.kept), "the clip itself is untouched");
      assert.deepStrictEqual(out.stored, { title: "The Saga", author: "A. Writer", lines: ["Previous Chapter Next Chapter"], rules: [{ find: "A/N: *", put: "" }] });
      // Opening the collection reaches for the site, which tests have no way to.
      const errs = q.errors.filter((e) => !/example\.com%2Fee/.test(e));
      assert.deepStrictEqual(errs, [], errs.join(" | "));
      await q.context().close();
    });

    await test("a picked collection's ring goes round its name and progress (1.23.1)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        localStorage.setItem("waypage.layout", JSON.stringify("shelf"));
        const c = (i, f) => ({ id: "rg" + i, url: "https://example.com/rg" + i, title: "Clip " + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0.4, finished: false, folder: f });
        await window.Waypage.store.writeIndex([c(1, "Notes"), c(2, "Notes"), c(3)]);
      });
      await q.reload();
      await q.waitForSelector(".tile[data-ids]");
      const got = await q.evaluate(async () => {
        const t = document.querySelector(".tile[data-ids]");
        startSelect(t.dataset.ids.split(","));
        await new Promise((go) => setTimeout(go, 300));
        const s = getComputedStyle(t), r = t.getBoundingClientRect(), bar = t.querySelector(".progress").getBoundingClientRect();
        return { style: s.outlineStyle, off: parseFloat(s.outlineOffset), clear: bar.bottom <= r.bottom };
      });
      assert.strictEqual(got.style, "solid");
      assert.ok(got.off >= 4 && got.clear, JSON.stringify(got));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("the library's View button changes its layout, and shows only over clips", async () => {
      const q = await page(browser, 360);
      assert.ok(await q.locator("#viewBtn").isHidden(), "no clips, no View");
      await q.evaluate(async () => {
        localStorage.setItem("waypage.layout", JSON.stringify("shelf"));
        const c = (i) => ({ id: "lv" + i, url: "https://example.com/lv" + i, title: "Clip " + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0, finished: false });
        await window.Waypage.store.writeIndex([c(1), c(2), c(3)]);
      });
      await q.reload();
      await q.waitForSelector("#library [data-key]");
      await q.locator("#viewBtn").click();
      const grid = q.locator('#menuSheet:not([hidden]) .seg-item:has-text("Grid")');
      await grid.waitFor();
      await grid.click();
      await q.waitForFunction(() => JSON.parse(localStorage.getItem("waypage.layout")) === "grid");
      assert.strictEqual(await q.locator("#menuSheet .lib-view .choice-note").count(), 0, "no line under the layouts (Daniel, 2026-12-16)");
      const top = await q.evaluate(() => { const r = document.querySelector("#topBar").getBoundingClientRect(); return { w: document.documentElement.scrollWidth, h: r.height }; });
      assert.ok(top.w <= 360, "the bar fits a small phone: " + JSON.stringify(top));
      await q.evaluate(() => history.back());
      await q.waitForFunction(() => !state.menu);
      await q.evaluate(() => goPlace("feeds"));
      assert.ok(await q.locator("#viewBtn").isHidden(), "Feeds has no view options");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Keep the screen on holds only while reading aloud speaks (1.24.0)", async () => {
      const q = await page(browser, 390);
      const got = await q.evaluate(async () => {
        const calls = [];
        window.Waypage.platform.speech.keepScreen = (on) => { calls.push(on); return Promise.resolve(); };
        aloud.key = "x";
        setAloud("playing", 0);
        const off = calls[calls.length - 1];
        localStorage.setItem("waypage.aloudScreenOn", "true");
        setAloud("playing", 1);
        const on = calls[calls.length - 1];
        setAloud("paused", 1);
        const paused = calls[calls.length - 1];
        setAloud("stopped", -1);
        return { off, on, paused, last: calls[calls.length - 1] };
      });
      assert.deepStrictEqual(got, { off: false, on: true, paused: false, last: false });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("sync takes where you got to first, before texts go up or come down (1.24.1)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t" }));
        const c = (id, more) => ({ id, url: "https://example.com/" + id, title: "Clip " + id, site: "example.com", savedAt: 100, minutes: 1, mode: "links", at: 0, ...more });
        await window.Waypage.store.writeIndex([c("had1"), c("mine1", { savedAt: 300 })]);
        await window.Waypage.store.writePage("had1", "<!doctype html><html><body><p>Had.</p></body></html>", c("had1"));
        await window.Waypage.store.writePage("mine1", "<!doctype html><html><body><p>Mine.</p></body></html>", c("mine1", { savedAt: 300 }));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const c = (id, more) => ({ id, url: "https://example.com/" + id, title: "Clip " + id, site: "example.com", savedAt: 100, minutes: 1, mode: "links", at: 0, ...more });
        const remote = { format: 1, deleted: {}, files: { had1: { at: 100, sha: "s1" }, new1: { at: 200, sha: "s2" } },
          pages: [c("had1", { at: 0.7, readAt: 5000, readOn: "Tablet" }), c("new1", { savedAt: 200 })] };
        const b64 = (t) => btoa(unescape(encodeURIComponent(t)));
        const seen = [];
        const placeNow = () => (state.pages.find((p) => p.id === "had1") || {}).at;
        window.fetch = async (url, opts = {}) => {
          const method = opts.method || "GET";
          const ok = (j, text) => new Response(text != null ? text : JSON.stringify(j), { status: 200 });
          if (/\/repos\/me\/waypage-data$/.test(url)) return ok({ name: "waypage-data" });
          if (/contents\/library\.json/.test(url) && method === "GET") return ok({ sha: "lib1", content: b64(JSON.stringify(remote)) });
          if (/contents\/pages\/new1\.html/.test(url)) { seen.push(["down", placeNow()]); return ok(null, "<!doctype html><html><body><p>New.</p></body></html>"); }
          if (/contents\/pages\/mine1\.html/.test(url) && method === "PUT") { seen.push(["up", placeNow()]); return ok({ content: { sha: "s3" } }); }
          if (/contents\/library\.json/.test(url) && method === "PUT") return ok({ content: { sha: "lib2" } });
          if (/contents\/progress\//.test(url) && method === "PUT") return ok({ content: { sha: "p1" } });
          return new Response("{}", { status: 404 });
        };
        await syncNow(true);
        return { seen, at: placeNow(), ids: state.pages.map((p) => p.id).sort() };
      });
      assert.deepStrictEqual(got.seen, [["up", 0.7], ["down", 0.7]], JSON.stringify(got));
      assert.strictEqual(got.at, 0.7);
      assert.deepStrictEqual(got.ids, ["had1", "mine1", "new1"]);
      await q.context().close();
    });

    await test("a chapter finished on the other device comes over finished, even when its copy here is another version (1.39.1)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t" }));
        const c = (id, more) => ({ id, url: "https://example.com/" + id, title: "Chapter " + id, site: "example.com", savedAt: 100, minutes: 1, mode: "links", at: 0.1, readAt: 1000, placeAt: 1000, folder: "Saga", folderAt: 1, ...more });
        await window.Waypage.store.writeIndex([c("chap1"), c("chap2", { at: 0, readAt: 0, placeAt: 0 })]);
        for (const id of ["chap1", "chap2"]) await window.Waypage.store.writePage(id, "<!doctype html><html><body><p>Text of " + id + ".</p></body></html>", c(id));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const c = (id, more) => ({ id, url: "https://example.com/" + id, title: "Chapter " + id, site: "example.com", savedAt: 100, minutes: 1, mode: "links", folder: "Saga", folderAt: 1, ...more });
        // Edited on the phone (Edit clips), which syncs links only: no text.
        const remote = { format: 1, deleted: {}, files: {},
          pages: [c("chap1", { editedAt: 500, at: 1, finished: true, spot: "9/100c", readAt: 5000, placeAt: 5000, readOn: "Phone" }), c("chap2", { editedAt: 500, at: 0.4, readAt: 6000, placeAt: 6000, readOn: "Phone" })] };
        const b64 = (t) => btoa(unescape(encodeURIComponent(t)));
        window.fetch = async (url, opts = {}) => {
          const method = opts.method || "GET";
          const ok = (j) => new Response(JSON.stringify(j), { status: 200 });
          if (/\/repos\/me\/waypage-data$/.test(url)) return ok({ name: "waypage-data" });
          if (/contents\/library\.json/.test(url) && method === "GET") return ok({ sha: "lib1", content: b64(JSON.stringify(remote)) });
          if (/contents\/.*/.test(url) && method === "PUT") return ok({ content: { sha: "x" } });
          return new Response("{}", { status: 404 });
        };
        await syncNow(true);
        const p = (id) => state.pages.find((x) => x.id === id);
        return { ch1: [p("chap1").finished, p("chap1").at, p("chap1").spot || ""], ch2: p("chap2").at, next: continuePage() && continuePage().id, text: (await window.Waypage.store.readPage("chap1")).includes("Text of chap1") };
      });
      assert.deepStrictEqual(got, { ch1: [true, 1, ""], ch2: 0.4, next: "chap2", text: true }, JSON.stringify(got));
      await q.context().close();
    });

    await test("a part turned off in What this device syncs is neither sent nor taken (1.47.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t", what: { clips: false, newsletters: false } }));
        const c = (id, more) => ({ id, url: "https://example.com/" + id, title: "Clip " + id, site: "example.com", savedAt: 100, minutes: 1, mode: "links", at: 0, ...more });
        await window.Waypage.store.writeIndex([c("mine1")]);
        await window.Waypage.store.writePage("mine1", "<!doctype html><html><body><p>Mine.</p></body></html>", c("mine1"));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const f = (url, more) => ({ url, title: url, mode: "show", images: "previews", folder: "", days: 7, addedAt: 50, checkedAt: 0, error: "", items: [], ...more });
        feeds.length = 0;
        feeds.push(f("https://example.com/site.xml"), f("https://kill-the-newsletter.com/feeds/here1.xml"));
        const c = (id, more) => ({ id, url: "https://example.com/" + id, title: "Clip " + id, site: "example.com", savedAt: 100, minutes: 1, mode: "links", at: 0, ...more });
        const remote = { format: 1, deleted: {}, files: { rem1: { at: 100, sha: "s1" } }, pages: [c("rem1")], feeds: [f("https://kill-the-newsletter.com/feeds/there1.xml")], feedsGone: {} };
        const b64 = (t) => btoa(unescape(encodeURIComponent(t)));
        const puts = [];
        let wrote = null;
        window.fetch = async (url, opts = {}) => {
          const method = opts.method || "GET";
          const ok = (j) => new Response(JSON.stringify(j), { status: 200 });
          if (/\/repos\/me\/waypage-data$/.test(url)) return ok({ name: "waypage-data" });
          if (/contents\/library\.json/.test(url) && method === "GET") return ok({ sha: "lib1", content: b64(JSON.stringify(remote)) });
          if (/contents\/library\.json/.test(url) && method === "PUT") { wrote = JSON.parse(decodeURIComponent(escape(atob(JSON.parse(opts.body).content)))); return ok({ content: { sha: "lib2" } }); }
          if (method === "PUT") { if (/contents\/pages\//.test(url)) puts.push(url); return ok({ content: { sha: "x" } }); }
          return new Response("{}", { status: 404 });
        };
        await syncNow(true);
        return { puts, sentPages: wrote && wrote.pages.map((p) => p.id), sentFeeds: wrote && wrote.feeds.map((x) => x.url).sort(),
          here: state.pages.map((p) => p.id), feedsHere: feeds.map((x) => x.url).sort() };
      });
      assert.deepStrictEqual(got, {
        puts: [], sentPages: ["rem1"],
        sentFeeds: ["https://example.com/site.xml", "https://kill-the-newsletter.com/feeds/there1.xml"],
        here: ["mine1"],
        feedsHere: ["https://example.com/site.xml", "https://kill-the-newsletter.com/feeds/here1.xml"],
      }, JSON.stringify(got));
      await q.context().close();
    });

    await test("a note goes up with its sheets, strokes and PDF, comes down whole on another device, and only while Notes is on (2.0.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t" }));
        const S = window.Waypage.store;
        const n = (id, more) => ({ id, url: "", title: "Note " + id, site: "", savedAt: 100, minutes: 0, mode: "full", at: 0, images: 0, note: { paper: "lines" }, ...more });
        await S.writeIndex([n("note1", { editedAt: 400 })]);
        await S.writePage("note1", "<!doctype html><html><body><div class=\"co-body\"></div></body></html>", n("note1", { editedAt: 400 }));
        await S.writeNote("note1", { v: 1, sheets: [{ bg: "paper" }, { bg: "pdf", n: 1 }] });
        await S.writeInk("note1", { v: 1, size: 0, pages: { 1: [{ id: "s1", t: "p", c: "ink", w: 0.002, p: [0.1, 0.1, 0.5, 0.2, 0.2, 0.5, 0.3, 0.1, 0.5] }] } });
        await S.writeNoteBase("note1", new Blob(["%PDF-1.4 fake"], { type: "application/pdf" }));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const run = (what) => q.evaluate(async (what) => {
        window.Waypage.sync.setWhat("notes", what);
        const b64 = (t) => btoa(unescape(encodeURIComponent(t)));
        const n = (id, more) => ({ id, url: "", title: "Note " + id, site: "", savedAt: 100, minutes: 0, mode: "full", at: 0, images: 0, note: { paper: "lines" }, ...more });
        const remote = { format: 1, deleted: {}, files: { note2: { at: 300, sha: "p2", note: { "note.json": "n2", "ink.json": "i2" } } }, pages: [n("note2", { editedAt: 300 })] };
        const puts = [];
        let wrote = null;
        window.fetch = async (url, opts = {}) => {
          const method = opts.method || "GET";
          const ok = (j, text) => new Response(text != null ? text : JSON.stringify(j), { status: 200 });
          if (/\/repos\/me\/waypage-data$/.test(url)) return ok({ name: "waypage-data" });
          if (/contents\/library\.json/.test(url) && method === "GET") return ok({ sha: "lib1", content: b64(JSON.stringify(remote)) });
          if (/contents\/library\.json/.test(url) && method === "PUT") { wrote = JSON.parse(decodeURIComponent(escape(atob(JSON.parse(opts.body).content)))); return ok({ content: { sha: "lib2" } }); }
          if (method === "PUT") { if (!/contents\/(stats|progress)\//.test(url)) puts.push(decodeURIComponent(String(url).split("/contents/")[1])); return ok({ content: { sha: "x" + puts.length } }); }
          if (/contents\/pages\/note2\.html/.test(url)) return ok(null, "<!doctype html><html><body><div class=\"co-body\"></div></body></html>");
          if (/contents\/notes\/note2\/note\.json/.test(url)) return ok(null, JSON.stringify({ v: 1, sheets: [{ bg: "paper" }, { bg: "paper" }] }));
          if (/contents\/notes\/note2\/ink\.json/.test(url)) return ok(null, JSON.stringify({ v: 1, size: 0, pages: { 2: [{ id: "s9", t: "p", c: "ink", w: 0.002, p: [0.1, 0.1, 0.5, 0.2, 0.2, 0.5, 0.3, 0.1, 0.5] }] } }));
          return new Response("{}", { status: 404 });
        };
        await syncNow(true);
        const S = window.Waypage.store;
        const sheets = (await S.readNote("note2") || {}).sheets;
        return { puts: puts.sort(), sent: wrote && wrote.pages.map((p) => p.id).sort(), files: wrote && Object.keys((wrote.files.note1 || {}).note || {}).sort(),
          here: state.pages.map((p) => p.id).sort(), sheets: sheets && sheets.length, ink: !!(await S.readInk("note2")) };
      }, what);
      // On: this note goes up (its files, then its page), the other comes down.
      const on = await run(true);
      assert.deepStrictEqual(on.puts, ["notes/note1/base.pdf", "notes/note1/ink.json", "notes/note1/note.json", "pages/note1.html"], JSON.stringify(on));
      assert.deepStrictEqual(on.sent, ["note1", "note2"], JSON.stringify(on));
      assert.deepStrictEqual(on.files, ["base.pdf", "ink.json", "note.json"], JSON.stringify(on));
      assert.deepStrictEqual(on.here, ["note1", "note2"], JSON.stringify(on));
      assert.strictEqual(on.sheets, 2, "the other device's note came without its sheets");
      assert.strictEqual(on.ink, true, "the other device's note came without its strokes");
      await q.context().close();
    });

    await test("GitHub sync's What this device syncs has Notes right above Feeds, and turning it off leaves Drive's as it is (2.0.0, 2026-11)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => {
        localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t", paused: true }));
        localStorage.setItem("waypage.drive", JSON.stringify({ email: "a@example.com", auto: true, what: { clips: true, notes: true }, last: {}, since: 1, folder: "f" }));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => { openSettings(); openSection("sync"); });
      const labels = await q.locator("#sectionBody label.row .choice-label").allTextContents();
      assert.deepStrictEqual(labels.slice(labels.indexOf("Clips"), labels.indexOf("Newsletters") + 1), ["Clips", "Notes", "Feeds", "Newsletters"], labels.join(", "));
      await q.locator("#sectionBody label.row", { hasText: "Over 50 MB can't be synced" }).locator("input").uncheck();
      const drive = await q.evaluate(() => window.Waypage.drive.what.notes);
      assert.strictEqual(drive, true, "Drive's Notes went off with it");
      await q.context().close();
    });

    await test("a note isn't sent, taken or forgotten while Notes is off in What this device syncs (2.0.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t", what: { notes: false } }));
        const c = (id, more) => ({ id, url: "https://example.com/" + id, title: "Clip " + id, site: "example.com", savedAt: 100, minutes: 1, mode: "links", at: 0, ...more });
        const n = (id) => ({ id, url: "", title: "Note " + id, site: "", savedAt: 100, minutes: 0, mode: "full", at: 0, images: 0, note: { paper: "blank" } });
        await window.Waypage.store.writeIndex([c("clip1"), n("note1")]);
        await window.Waypage.store.writePage("clip1", "<!doctype html><html><body><p>Clip.</p></body></html>", c("clip1"));
        await window.Waypage.store.writePage("note1", "<!doctype html><html><body><div class=\"co-body\"></div></body></html>", n("note1"));
        await window.Waypage.store.writeNote("note1", { v: 1, sheets: [{ bg: "paper" }] });
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const n = (id) => ({ id, url: "", title: "Note " + id, site: "", savedAt: 100, minutes: 0, mode: "full", at: 0, images: 0, note: { paper: "squares" } });
        const remote = { format: 1, deleted: {}, files: { note2: { at: 100, sha: "p2", note: { "note.json": "n2" } } }, pages: [n("note2")] };
        const b64 = (t) => btoa(unescape(encodeURIComponent(t)));
        const puts = [];
        let wrote = null;
        window.fetch = async (url, opts = {}) => {
          const method = opts.method || "GET";
          const ok = (j) => new Response(JSON.stringify(j), { status: 200 });
          if (/\/repos\/me\/waypage-data$/.test(url)) return ok({ name: "waypage-data" });
          if (/contents\/library\.json/.test(url) && method === "GET") return ok({ sha: "lib1", content: b64(JSON.stringify(remote)) });
          if (/contents\/library\.json/.test(url) && method === "PUT") { wrote = JSON.parse(decodeURIComponent(escape(atob(JSON.parse(opts.body).content)))); return ok({ content: { sha: "lib2" } }); }
          if (method === "PUT") { if (!/contents\/(stats|progress)\//.test(url)) puts.push(String(url).split("/contents/")[1]); return ok({ content: { sha: "x" } }); }
          return new Response("{}", { status: 404 });
        };
        await syncNow(true);
        return { puts: puts.sort(), sent: wrote && wrote.pages.map((p) => p.id).sort(), kept: wrote && Object.keys(wrote.files), here: state.pages.map((p) => p.id).sort() };
      });
      // The clip goes up; GitHub's note stays on GitHub; this device's note stays here.
      assert.deepStrictEqual(got.puts, ["pages/clip1.html"], JSON.stringify(got));
      assert.deepStrictEqual(got.sent, ["clip1", "note2"], JSON.stringify(got));
      assert.deepStrictEqual(got.here, ["clip1", "note1"], JSON.stringify(got));
      assert.ok(got.kept.includes("note2"), "GitHub's note lost its files");
      await q.context().close();
    });

    await test("a file read from outside: where you are, highlights, drawings and stats sync by its fingerprint, the file never (2026-11)", async () => {
      const FP = "0123456789abcdef0123456789abcdef";
      const q = await page(browser, 390);
      await q.evaluate(async (FP) => {
        localStorage.setItem("waypage.statsOthers", JSON.stringify({ phonephone12: { v: 1, since: 1, days: {}, clips: { zzphone1: { readMs: 600000, opened: 2 } }, moved: {} } }));
        localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t" }));
        const f = (id, fp, more) => ({ id, url: "", title: "Book " + id, site: "PDF", savedAt: 100, minutes: 30, mode: "previews", at: 0.1, readAt: 1000, placeAt: 1000, link: "handle:" + id, file: { name: id + ".pdf", kind: "pdf", ext: "pdf", size: 9, fp }, ...more });
        await window.Waypage.store.writeIndex([f("book1", FP), f("book2", "fedcba9876543210fedcba9876543210", { at: 0.3, tags: ["mine"] })]);
        for (const id of ["book1", "book2"]) await window.Waypage.store.writePage(id, "<!doctype html><html><body><p>Text of " + id + ".</p></body></html>", f(id));
      }, FP);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async (FP) => {
        const mk = { id: "m1", block: 0, start: 0, endBlock: 0, end: 4, text: "Text", at: 4000 };
        // The phone has the same file as zzphone1, read further.
        const remote = { format: 1, deleted: {}, files: {}, pages: [],
          outside: { [FP]: { name: "book1.pdf", ids: ["zzphone1"], at: 0.6, readAt: 5000, placeAt: 5000, readOn: "Phone", marks: [mk], fav: true, favAt: 4000, ink: { 1: [{ id: "s1", t: "p", c: "red", w: 0.01, p: [0.1, 0.1, 0.5, 0.3, 0.3, 0.5] }] }, inkAt: 5000 } } };
        const b64 = (t) => btoa(unescape(encodeURIComponent(t)));
        const puts = [];
        let wrote = null;
        window.fetch = async (url, opts = {}) => {
          const method = opts.method || "GET";
          const ok = (j) => new Response(JSON.stringify(j), { status: 200 });
          if (/\/repos\/me\/waypage-data$/.test(url)) return ok({ name: "waypage-data", private: true, size: 2048 });
          if (/contents\/library\.json/.test(url) && method === "GET") return ok({ sha: "lib1", content: b64(JSON.stringify(remote)) });
          if (/contents\/library\.json/.test(url) && method === "PUT") { wrote = JSON.parse(decodeURIComponent(escape(atob(JSON.parse(opts.body).content)))); return ok({ content: { sha: "lib2" } }); }
          if (method === "PUT") { puts.push(url); return ok({ content: { sha: "x" } }); }
          return new Response("{}", { status: 404 });
        };
        await syncNow(true);
        const p = (id) => state.pages.find((x) => x.id === id);
        const b1 = p("book1");
        return { puts: puts.filter((u) => /pages\//.test(u)), sentPages: wrote.pages.length, sentOut: Object.keys(wrote.outside).length,
          sent2: wrote.outside.fedcba9876543210fedcba9876543210 && wrote.outside.fedcba9876543210fedcba9876543210.tags,
          sentIds: wrote.outside[FP].ids.sort(), here: [b1.at, b1.readOn, (b1.marks || []).length, !!b1.fav, !!b1.link, Object.keys(b1.ink || {}).length],
          stats: (window.Waypage.stats.clip("book1") || {}).readMs, known: !!C.sync.outsideKnown(FP) };
      }, FP);
      assert.deepStrictEqual(got, { puts: [], sentPages: 0, sentOut: 2, sent2: ["mine"], sentIds: ["book1", "zzphone1"],
        here: [0.6, "Phone", 1, true, true, 1], stats: 600000, known: true }, JSON.stringify(got));
      // The same file brought in fresh on this device takes it at once.
      const fresh = await q.evaluate((FP) => {
        const m = { id: "new1abc", title: "Again", link: "handle:x", file: { name: "again.pdf", kind: "pdf", ext: "pdf", size: 9, fp: FP }, at: 0 };
        return [outsideKnown(m), m.at, (m.marks || []).length];
      }, FP);
      assert.deepStrictEqual(fresh, [true, 0.6, 1]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Sync shows how much room is left on GitHub (2026-11)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t", paused: true })));
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => {
        window.fetch = async (url) => /\/repos\/me\/waypage-data$/.test(url) ? new Response(JSON.stringify({ name: "waypage-data", private: true, size: 1200000 }), { status: 200 }) : new Response("{}", { status: 404 });
        openSettings(false, "sync");
      });
      await q.waitForSelector(".sync-space");
      const text = await q.locator(".sync-space").innerText();
      assert.ok(/3\.8 GB left/.test(text) && /1\.2 GB of 5\.0 GB used/.test(text), text);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("on mobile data with places only, places and finished come and go but clips wait (1.40.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t" }));
        localStorage.setItem("waypage.syncOnData", JSON.stringify("places"));
        const c = (id, more) => ({ id, url: "https://example.com/" + id, title: "Clip " + id, site: "example.com", savedAt: 100, minutes: 1, mode: "links", ...more });
        await window.Waypage.store.writeIndex([c("had1", { at: 0.2, readAt: 1000, placeAt: 1000 }), c("had2", { at: 0.8, spot: "8/10c", readAt: 9000, placeAt: 9000, finished: true }), c("mine1", { savedAt: 200 })]);
        for (const id of ["had1", "had2", "mine1"]) await window.Waypage.store.writePage(id, "<!doctype html><html><body><p>Text of " + id + ".</p></body></html>", c(id));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        Object.defineProperty(window.Waypage.platform, "metered", { get: () => true, configurable: true });
        const c = (id, more) => ({ id, url: "https://example.com/" + id, title: "Clip " + id, site: "example.com", savedAt: 100, minutes: 1, mode: "links", ...more });
        const remote = { format: 1, deleted: {}, files: { had1: { at: 100, sha: "s1" }, had2: { at: 100, sha: "s2" }, new1: { at: 100, sha: "s3" } },
          pages: [c("had1", { at: 0.7, spot: "7/0c", readAt: 5000, placeAt: 5000, readOn: "Tablet", tags: ["far"] }), c("had2", { at: 0.1, readAt: 100, placeAt: 100 }), c("new1")] };
        const b64 = (t) => btoa(unescape(encodeURIComponent(t)));
        const puts = [], reads = [];
        window.fetch = async (url, opts = {}) => {
          const method = opts.method || "GET";
          const ok = (j) => new Response(JSON.stringify(j), { status: 200 });
          if (/\/repos\/me\/waypage-data$/.test(url)) return ok({ name: "waypage-data" });
          if (/contents\/library\.json/.test(url) && method === "GET") return ok({ sha: "lib1", content: b64(JSON.stringify(remote)) });
          if (method === "PUT") { const path = url.split("/contents/")[1].split("?")[0]; puts.push(path); const body = JSON.parse(decodeURIComponent(escape(atob(JSON.parse(opts.body).content)))); if (path === "library.json") window.sentLib = body; if (path.startsWith("progress/")) window.sentPlaces = body; return ok({ content: { sha: "x" } }); }
          if (method === "GET") reads.push(url.split("/contents/")[1] || url);
          return new Response("{}", { status: 404 });
        };
        await syncNow(true);
        const p = (id) => state.pages.find((x) => x.id === id);
        // Only places differ, so they go in the progress files (2026-11). This
        // library.json still carries places (before format 3), so they're
        // folded into the shared file and library.json goes up without them
        // even on mobile data, once (2026-12).
        const sent = window.sentPlaces.places, s = (id) => sent[id];
        return {
          had1: [p("had1").at, p("had1").spot, (p("had1").tags || []).length],
          new1: !!p("new1"),
          puts: puts.sort(),
          readPages: reads.filter((r) => r.startsWith("pages/")).length,
          up: [s("had1").at, s("had2").at, s("had2").finished, s("had2").spot, !!s("mine1"), window.sentLib.format, window.sentLib.pages.some((x) => x.at !== undefined || x.placeAt !== undefined)],
          base: localStorage.getItem("waypage.syncBase"),
        };
      });
      const dev = got.puts[2].slice(6, 18);
      assert.deepStrictEqual(got, { had1: [0.7, "7/0c", 0], new1: false, puts: ["library.json", "progress/sharedplaces.json", "stats/" + dev + ".json"], readPages: 0,
        up: [0.7, 0.8, true, "8/10c", false, 3, false], base: null }, JSON.stringify(got));
      await q.context().close();
    });

    await test("Share reading activity writes activity/reading.json, and turned off removes only it (2026-11)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t", what: { activity: true }, shareKinds: { article: true } }));
        const c = (id, more) => ({ id, url: "https://example.com/" + id, title: "Clip " + id, site: "example.com", savedAt: 100, minutes: 1, mode: "links", ...more });
        await window.Waypage.store.writeIndex([c("art1", { at: 0.5 }), c("away1", { at: 0.5, noShare: true }),
c("bk1", { at: 0.01 })]);
        for (const id of ["art1", "away1", "bk1"]) await window.Waypage.store.writePage(id, "<!doctype html><html><body><p>Text of " + id + ".</p></body></html>", c(id));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const b64 = (t) => btoa(unescape(encodeURIComponent(t)));
        const calls = [];
        let activity = null;
        let remote = { format: 1, deleted: {}, files: { art1: { at: 100, sha: "s1" }, away1: { at: 100, sha: "s2" }, bk1: { at: 100, sha: "s3" } },
          pages: state.pages.map((p) => ({ ...p })) };
        window.fetch = async (url, opts = {}) => {
          const method = opts.method || "GET";
          const ok = (j) => new Response(JSON.stringify(j), { status: 200 });
          const path = (url.split("/contents/")[1] || "").split("?")[0];
          if (/\/repos\/me\/waypage-data$/.test(url)) return ok({ name: "waypage-data" });
          if (method !== "GET") calls.push(method + " " + path);
          if (path === "activity/reading.json") {
            if (method === "PUT") { activity = JSON.parse(decodeURIComponent(escape(atob(JSON.parse(opts.body).content)))); return ok({ content: { sha: "a1" } }); }
            if (method === "DELETE") { activity = null; return ok({}); }
            return activity ? ok({ sha: "a1", content: b64(JSON.stringify(activity)) }) : new Response("{}", { status: 404 });
          }
          if (path === "library.json" && method === "GET") return ok({ sha: "lib1", content: b64(JSON.stringify(remote)) });
          if (path === "library.json" && method === "PUT") { remote = JSON.parse(decodeURIComponent(escape(atob(JSON.parse(opts.body).content)))); return ok({ content: { sha: "lib1" } }); }
          // The progress files, kept (2026-12: library.json carries no places).
          if (path.startsWith("progress/") && method === "PUT") { progress[path.slice(9)] = JSON.parse(opts.body).content; return ok({ content: { sha: "p" + path.length + Object.keys(progress).length } }); }
          if (path === "progress") return Object.keys(progress).length ? ok(Object.entries(progress).map(([name, c]) => ({ name, sha: "p" + c.length, type: "file" }))) : new Response("{}", { status: 404 });
          if (path.startsWith("progress/") && progress[path.slice(9)]) return ok({ sha: "p" + progress[path.slice(9)].length, content: progress[path.slice(9)] });
          if (method === "PUT") return ok({ content: { sha: "x" } });
          return new Response("{}", { status: 404 });
        };
        const progress = {};
        await syncNow(true);
        const first = activity && { app: activity.app, schema: activity.schema, ids: activity.items.map((i) => i.id + ":" + i.kind) };
        const written = calls.slice();
        calls.length = 0;
        await syncNow(true);
        const again = calls.filter((x) => x.includes("activity")).length;
        window.Waypage.sync.setWhat("activity", false);
        calls.length = 0;
        await syncNow(true);
        const off = calls.slice();
        calls.length = 0;
        await syncNow(true);
        return { first, written: written.filter((x) => x.includes("activity")), again, off, offAgain: calls.filter((x) => x.includes("activity")), err: window.Waypage.sync.last.error };
      });
      assert.deepStrictEqual(got.first, { app: "waypage", schema: 1, ids: ["art1:article"] }, JSON.stringify(got));
      assert.deepStrictEqual(got.written, ["PUT activity/reading.json"]);
      assert.strictEqual(got.again, 0, "nothing changed, nothing written ");
      assert.deepStrictEqual(got.off.filter((x) => !/^PUT (library\.json|stats\/|progress\/)/.test(x)), ["DELETE activity/reading.json"], JSON.stringify(got.off));
      assert.deepStrictEqual(got.offAgain, []);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a collection's In other apps is a switch in its Edit, not in its ⋯ (Daniel's ask)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t", what: { activity: true }, shareKinds: { article: true } }));
        const c = (id) => ({ id, url: "https://example.com/" + id, title: "Clip " + id, site: "example.com", savedAt: 100, minutes: 1, mode: "links", at: 0, folder: "Trip" });
        await window.Waypage.store.writeIndex([c("tr1"), c("tr2")]);
        for (const id of ["tr1", "tr2"]) await window.Waypage.store.writePage(id, "<!doctype html><html><body><p>" + id + "</p></body></html>", c(id));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => openFolder("Trip"));
      await q.click("#folderMore");
      assert.ok(!(await q.locator("#folderPop .pop-label").allTextContents()).includes("In other apps"));
      await q.keyboard.press("Escape");
      await q.click("#folderEdit");
      const sw = q.locator("#folderBody .folder-edit label.row", { hasText: "In other apps" }).locator("input.switch");
      assert.ok(await sw.isChecked());
      await sw.click();
      await until(q, () => folderPages("Trip").every((p) => p.folderNoShare));
      await sw.click();
      await until(q, () => folderPages("Trip").every((p) => !p.folderNoShare));
      const errs = q.errors.filter((e) => !/workers\.dev|api\.github/.test(e));
      assert.deepStrictEqual(errs, [], errs.join(" | "));
      await q.context().close();
    });

    await test("a pull on the library updates live clips too, like Website sync (Daniel's ask)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const c = (id, more) => ({ id, url: "https://example.com/" + id, title: "Clip " + id, site: "example.com", savedAt: 100, minutes: 1, mode: "links", at: 0, ...more });
        const list = [c("lv1", { live: true }), c("lv2", { live: true, liveAt: Date.now() }), c("still1"), c("lvf", { live: true, file: { kind: "epub" } })];
        await window.Waypage.store.writeIndex(list);
        for (const x of list) await window.Waypage.store.writePage(x.id, "<!doctype html><html><body><p>" + x.id + "</p></body></html>", x);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const calls = [];
        window.updateClip = async (p, how) => { calls.push(p.id + ":" + how); return p.id === "lv1" ? "updated" : "same"; };
        await pullChapters(Promise.resolve());
        return { calls: calls.sort(), said: document.getElementById("toast").textContent };
      });
      assert.deepStrictEqual(got.calls, ["lv1:pull", "lv2:pull"], JSON.stringify(got));
      assert.ok(/1 live clip updated/.test(got.said), got.said);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a clip's Live sits right above In other apps, which says what it does; the sidebar's version opens About (Daniel's ask)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t", what: { activity: true }, shareKinds: { article: true } }));
        const c = { id: "lv1", url: "https://example.com/lv1", title: "Clip lv1", site: "example.com", savedAt: 100, minutes: 1, mode: "links", at: 0 };
        await window.Waypage.store.writeIndex([c]);
        await window.Waypage.store.writePage("lv1", "<!doctype html><html><body><p>lv1</p></body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => openMenu("page", state.pages[0]));
      const rows = await q.locator(".group label.row .choice-label").allTextContents();
      const i = rows.indexOf("Live");
      assert.ok(i >= 0 && rows[i + 1] === "In other apps", rows.join(", "));
      assert.ok(/reading activity/.test(await q.locator("label.row", { hasText: "In other apps" }).locator(".choice-note").textContent()));
      await q.evaluate(() => history.back());
      await until(q, () => !state.menu);
      await q.click("#sideBtn");
      await q.click("#sidebar .side-version");
      await until(q, () => state.settings && !state.side);
      await until(q, () => document.getElementById("sectionTitle").textContent === "About");
      const errs = q.errors.filter((e) => !/workers\.dev|api\.github/.test(e));
      assert.deepStrictEqual(errs, [], errs.join(" | "));
      await q.context().close();
    });
    await test("reading on while a sync runs keeps the new place, not the one the sync started with (1.36.1)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t" }));
        const c = { id: "had1", url: "https://example.com/had1", title: "Clip", site: "example.com", savedAt: 100, minutes: 1, mode: "links", at: 0 };
        await window.Waypage.store.writeIndex([c]);
        await window.Waypage.store.writePage("had1", "<!doctype html><html><body><p>Had.</p></body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const remote = { format: 1, deleted: {}, files: { had1: { at: 100, sha: "s1" } },
          pages: [{ id: "had1", url: "https://example.com/had1", title: "Clip", site: "example.com", savedAt: 100, minutes: 1, mode: "links", at: 0.7, spot: "7/0c", readAt: 5000, placeAt: 5000, readOn: "Tablet" }] };
        const b64 = (t) => btoa(unescape(encodeURIComponent(t)));
        const here = () => state.pages.find((p) => p.id === "had1");
        let sent = null;
        window.fetch = async (url, opts = {}) => {
          const method = opts.method || "GET";
          const ok = (j) => new Response(JSON.stringify(j), { status: 200 });
          if (/\/repos\/me\/waypage-data$/.test(url)) return ok({ name: "waypage-data" });
          if (/contents\/library\.json/.test(url) && method === "GET") {
            // Read on here while library.json comes down.
            Object.assign(here(), { at: 0.9, spot: "9/50c", readAt: Date.now(), placeAt: Date.now() });
            return ok({ sha: "lib1", content: b64(JSON.stringify(remote)) });
          }
          if (/contents\/library\.json/.test(url) && method === "PUT") { sent = JSON.parse(decodeURIComponent(escape(atob(JSON.parse(opts.body).content)))); return ok({ content: { sha: "lib2" } }); }
          return new Response("{}", { status: 404 });
        };
        await syncNow(true);
        return { at: here().at, spot: here().spot };
      });
      assert.deepStrictEqual(got, { at: 0.9, spot: "9/50c" });
      await q.context().close();
    });

    await test("reading stats go up as this device's own file, and other devices' come down (1.39.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => localStorage.setItem("waypage.sync", JSON.stringify({ owner: "me", repo: "waypage-data", branch: "main", token: "t" })));
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const S = window.Waypage.stats, today = S.dayKey(Date.now());
        S.saved();
        const theirs = { since: 1, days: { [today]: { readMs: 600000, aloudMs: 120000, words: 900, clips: { abcd1: 720000 } } }, clips: { abcd1: { readMs: 600000, finished: Date.now() } } };
        const b64 = (t) => btoa(unescape(encodeURIComponent(t)));
        const puts = [];
        let reads = 0;
        window.fetch = async (url, opts = {}) => {
          const method = opts.method || "GET";
          const ok = (j) => new Response(JSON.stringify(j), { status: 200 });
          if (/\/repos\/me\/waypage-data$/.test(url)) return ok({ name: "waypage-data" });
          if (/contents\/library\.json/.test(url) && method === "GET") return new Response("{}", { status: 404 });
          if (/contents\/library\.json/.test(url) && method === "PUT") return ok({ content: { sha: "lib1" } });
          if (/contents\/stats\?/.test(url)) return ok([{ name: "otherdevice2.json", sha: "o1" }, { name: "README.md", sha: "r" }].concat(puts.length ? [{ name: S.device + ".json", sha: "m1" }] : []));
          if (/contents\/stats\/otherdevice2\.json/.test(url)) { reads++; return ok({ sha: "o1", content: b64(JSON.stringify(theirs)) }); }
          if (/contents\/stats\//.test(url) && method === "PUT") { puts.push({ url, body: JSON.parse(decodeURIComponent(escape(atob(JSON.parse(opts.body).content)))) }); return ok({ content: { sha: "m1" } }); }
          return new Response("{}", { status: 404 });
        };
        await syncNow(true);
        const first = { puts: puts.length, reads, mine: puts[0] && puts[0].url.includes("/stats/" + S.device + ".json"), saved: puts[0] && puts[0].body.days[today].saved };
        await syncNow(true);
        const d = S.day(today);
        return { first, again: { puts: puts.length, reads }, read: d.readMs, aloud: d.aloudMs, finished: S.finishedIn(today, today), mineAlone: S.mine().days[today].readMs || 0 };
      });
      assert.deepStrictEqual(got.first, { puts: 1, reads: 1, mine: true, saved: 1 }, JSON.stringify(got));
      assert.deepStrictEqual(got.again, { puts: 1, reads: 1 }, "nothing changed, so nothing goes up or comes down again");
      assert.ok(got.read >= 600000 && got.aloud === 120000, "the other device's time adds in");
      assert.strictEqual(got.finished, 1);
      assert.ok(got.mineAlone < 600000, "this device's own count stays its own");
      await q.context().close();
    });

    await test("the Stats place adds up the week, steps back, and opens a clip; the end of a clip says your time (1.39.0)", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await until(q, () => state.pages.length === 1, null, 15000);
      await q.evaluate(() => {
        const S = window.Waypage.stats, id = state.pages[0].id, now = Date.now(), days = {};
        for (let i = 0; i < 10; i++) days[S.dayKey(now - i * 864e5)] = { readMs: 20 * 60000, aloudMs: i === 0 ? 5 * 60000 : 0, words: 3000, opened: 1, clips: { [id]: 20 * 60000 } };
        S.take("otherdevice3", { since: now - 30 * 864e5, days, clips: { [id]: { readMs: 62 * 60000, aloudMs: 15 * 60000, words: 9400, opened: 3, finished: now } } });
      });
      await q.evaluate(() => goPlace("reading"));
      await q.waitForSelector(".rs-total");
      assert.strictEqual(await q.textContent("#placeTitle"), "Stats");
      const week = await q.evaluate(() => ({ total: document.querySelector(".rs-total").textContent, cols: document.querySelectorAll(".rs-col").length, top: document.querySelectorAll(".rs-clip").length, streak: document.querySelector(".rs-streak-n").textContent }));
      assert.strictEqual(week.cols, 7);
      assert.strictEqual(week.top, 1);
      assert.ok(/^\d+ days in a row$/.test(week.streak), week.streak);
      await q.click(".rs-tab >> text=Month");
      assert.ok(await q.evaluate(() => document.querySelectorAll(".rs-col").length >= 28));
      await q.click(".rs-tab >> text=Year");
      assert.strictEqual(await q.evaluate(() => document.querySelectorAll(".rs-col").length), 12);
      await q.click(".rs-tab >> text=All time");
      const all = await q.evaluate(() => ({ total: document.querySelector(".rs-total").textContent, title: document.querySelector(".rs-title").textContent,
        cols: document.querySelectorAll(".rs-col").length, steps: [...document.querySelectorAll(".rs-range button")].map((b) => b.disabled), top: document.querySelector(".rs-over").textContent }));
      assert.ok(/^Since /.test(all.title), all.title);
      assert.ok(all.cols >= 6, "a month each, six at least");
      assert.deepStrictEqual(all.steps, [true, true], "nothing before or after all time");
      assert.strictEqual(all.top, "Most time overall");
      assert.notStrictEqual(all.total, week.total, "all ten days, not just this week's");
      await q.click(".rs-tab >> text=Week");
      await q.click(".rs-range button[aria-label=Before]");
      assert.notStrictEqual(await q.textContent(".rs-total"), week.total, "last week is its own total");
      await q.click(".rs-range button[aria-label=After]");
      assert.strictEqual(await q.textContent(".rs-total"), week.total);
      const w = await q.evaluate(() => statsWidget());
      assert.strictEqual(w.bars.length, 7);
      assert.ok(w.today.endsWith("min") && w.readToday, JSON.stringify(w));
      await q.click(".rs-clip");
      await until(q, () => !!state.open);
      await q.waitForTimeout(800);
      const end = await frameText(q).locator(".co-spent").textContent();
      assert.ok(/here/.test(end) && /narrated/.test(end) && /finished/.test(end), end);
      assert.ok(!(await q.evaluate(() => C.reader.readable().some((t) => /narrated/.test(t)))), "it isn't narrated");
      await q.evaluate(() => { store(SPENT_KEY, false); C.reader.setEnd(spentLines(state.open)); });
      assert.strictEqual(await frameText(q).locator(".co-spent").count(), 0);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a deleted clip stays in Stats greyed, saved again takes its time back, and can be removed from Stats (2026-11)", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await until(q, () => state.pages.length === 1 && !state.saving.length, null, 15000);
      const id = await q.evaluate(() => {
        const S = window.Waypage.stats, id = state.pages[0].id, now = Date.now(), days = {};
        for (let i = 0; i < 3; i++) days[S.dayKey(now - i * 864e5)] = { readMs: 20 * 60000, words: 3000, opened: 1, clips: { [id]: 20 * 60000 } };
        S.take("otherdevice5", { since: now - 30 * 864e5, days, clips: { [id]: { readMs: 60 * 60000, opened: 3, far: 0.6 } } });
        statsNames();
        return id;
      });
      assert.ok(await q.evaluate((id) => window.Waypage.stats.mine().names[id].t === state.pages[0].title, id), "a clip read gets a name");
      await q.evaluate(() => { window.confirm = () => true; return deletePage(state.pages[0], "keys"); });
      await q.evaluate(() => { statsNames(); goPlace("reading"); });
      await q.waitForSelector(".rs-gone");
      const total = await q.textContent(".rs-total");
      assert.ok(/^Deleted/.test(await q.textContent(".rs-gone .meta")));
      await q.click(".rs-gone .rs-clip");
      await q.locator("#menuSheet:not([hidden]) button", { hasText: "Save again" }).click();
      await until(q, () => state.pages.length === 1 && !state.saving.length, null, 15000);
      const back = await q.evaluate(() => { statsNames(); renderReading(); const c = window.Waypage.stats.clip(state.pages[0].id); return { readMs: c && c.readMs, far: c && c.far, grey: document.querySelectorAll(".rs-gone").length, rows: document.querySelectorAll(".rs-clip").length }; });
      assert.ok(back.readMs >= 60 * 60000 && back.far === 0.6, "the copy saved again has the old time: " + JSON.stringify(back));
      assert.deepStrictEqual([back.grey, back.rows], [0, 1]);
      await q.evaluate(() => deletePage(state.pages[0], "keys"));
      await q.evaluate(() => { statsNames(); goPlace("reading"); renderReading(); });
      await q.waitForSelector(".rs-gone");
      await q.click(".rs-gone .rs-clip");
      await q.locator("#menuSheet:not([hidden]) button", { hasText: "Remove from Stats" }).click();
      await until(q, () => !document.querySelector(".rs-gone"));
      assert.strictEqual(await q.textContent(".rs-total"), total, "the totals stay");
      const kept = await q.evaluate(() => { const S = window.Waypage.stats, c = S.clean(JSON.parse(JSON.stringify(S.mine()))); return { names: Object.keys(c.names || {}).length, hidden: Object.keys(c.hidden || {}).length }; });
      assert.ok(kept.names >= 1 && kept.hidden === 1, "names and removals go to the other devices: " + JSON.stringify(kept));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("the collection widget's read aloud, Keep reading when you leave, and the small window (1.25.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (i) => ({ id: "w" + i, url: "https://example.com/w" + i, title: "Chapter " + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0, folder: "Saga", folderAt: 1000 + i });
        await S.writeIndex([c(1), c(2)]);
        for (const i of [1, 2]) await S.writePage("w" + i, "<!doctype html><html><body><h1>Chapter " + i + "</h1>" + "<p>Words of chapter " + i + ".</p>".repeat(5) + "</body></html>", c(i));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const sp = window.Waypage.platform.speech, plays = [], pips = [];
        sp.play = (o) => { plays.push(o.key); window.played = o; return Promise.resolve(); };
        sp.stop = () => Promise.resolve();
        sp.pip = (on, playing) => { pips.push(on + ":" + playing); return Promise.resolve(true); };
        let inPip = false;
        sp.inPip = () => Promise.resolve(inPip);
        const wait = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 50); });
        window.Waypage.platform.widgets.take = () => Promise.resolve({ kind: "page", id: "w1", aloud: true });
        await takeWidget();
        await wait(() => plays.length === 1);
        const reading = aloud.key === "w1" && aloud.state === "playing" && state.open && state.open.id === "w1";
        // The small window shows the clip and the paragraph being read.
        inPip = true;
        dispatchEvent(new Event("resize"));
        await wait(() => document.body.classList.contains("pip"));
        const pip = { title: document.getElementById("pipTitle").textContent, text: document.getElementById("pipText").textContent, asked: pips.includes("true:true") };
        inPip = false;
        dispatchEvent(new Event("resize"));
        await wait(() => !document.body.classList.contains("pip"));
        // With the switch off, opening another clip by hand stops it.
        localStorage.setItem("waypage.aloudKeepGoing", "false");
        openPage("w2");
        await wait(() => state.open && state.open.id === "w2");
        // What a car or earbuds get (1.26.0): a paragraph for each piece,
        // and the collection with the clip's place in it.
        const o = window.played;
        const media = { blocks: Array.isArray(o.blocks) && o.blocks.length === o.items.length, album: o.album, track: o.track, tracks: o.tracks, title: o.title };
        return { reading, pip, media, after: aloud.state, offPip: pips[pips.length - 1] };
      });
      assert.ok(got.reading, JSON.stringify(got));
      assert.strictEqual(got.pip.title, "Chapter 1");
      assert.ok(/Chapter 1|Words of chapter 1/.test(got.pip.text) && got.pip.asked, JSON.stringify(got.pip));
      assert.deepStrictEqual(got.media, { blocks: true, album: "Saga", track: 1, tracks: 2, title: "Chapter 1" });
      assert.strictEqual(got.after, "stopped");
      assert.strictEqual(got.offPip, "false:true");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("the small window moves on through a long paragraph after …, and coming back keeps the page at the voice (2026-11-30)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = { id: "lp", url: "https://example.com/lp", title: "Long", site: "example.com", savedAt: 1000, minutes: 5, mode: "links", at: 0 };
        await S.writeIndex([c]);
        const long = Array.from({ length: 30 }, (_, i) => "Sentence number " + (i + 1) + " of the long paragraph goes on here.").join(" ");
        await S.writePage("lp", "<!doctype html><html><body><h1>Long</h1>" + Array.from({ length: 12 }, (_, i) => "<p>Para " + i + ". " + long + "</p>").join("") + "</body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(async () => {
        const sp = window.Waypage.platform.speech;
        sp.play = () => Promise.resolve();
        sp.seek = () => Promise.resolve();
        sp.pip = () => Promise.resolve(true);
        window.inPip = false;
        sp.inPip = () => Promise.resolve(window.inPip);
        await openPage("lp");
        await C.reader.placed();
        await startAloud(1);
      });
      await q.evaluate(() => { window.inPip = true; });
      await q.setViewportSize({ width: 360, height: 150 });
      await until(q, () => document.body.classList.contains("pip"));
      const shown = await q.evaluate(() => {
        const text = () => document.getElementById("pipText").textContent, out = [];
        const at = (i, ms) => { pipTick(aloud.key, i, false); setAloud("playing", i); pipClock.spent = ms; pipFollow(pipAt.text, pipAt.block); out.push(text()); };
        const i = aloud.index, last = aloud.map.lastIndexOf(aloud.map[i]);
        at(i, 0);
        at(i, 20000);
        at(i, 0);
        at(last, 1e9);
        return out;
      });
      assert.ok(/^Para 0\./.test(shown[0]), shown[0]);
      // The voice past the cut: the rest, after "…".
      assert.ok(/^… /.test(shown[1]) && shown[0].includes(shown[1].slice(2, 40)), shown[1]);
      assert.strictEqual(shown[2], shown[0], "back at the start");
      assert.ok(/^… /.test(shown[3]) && shown[3].endsWith("Sentence number 30 of the long paragraph goes on here."), shown[3]);
      // While small, a paragraph far below doesn't move the page.
      const held = await q.evaluate(() => { const y = C.reader.frameWin.scrollY; setAloud("playing", aloud.map.indexOf(10)); return C.reader.frameWin.scrollY === y; });
      assert.ok(held, "the page followed the voice in the small window");
      await q.evaluate(() => { window.inPip = false; });
      await q.setViewportSize({ width: 390, height: 844 });
      await until(q, () => !document.body.classList.contains("pip"));
      await q.waitForTimeout(300);
      const lit = await q.evaluate(() => { const el = C.reader.frameDoc.querySelector(".co-speaking"), r = el.getBoundingClientRect(); return { top: r.top, h: C.reader.frameWin.innerHeight, text: el.textContent.slice(0, 8) }; });
      assert.ok(lit.text === "Para 9. " && lit.top >= 0 && lit.top < lit.h / 2, JSON.stringify(lit));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Narrate on Continue reading, and the place following the voice with the clip closed (2026-11)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = { id: "n1", url: "https://example.com/n1", title: "Long clip", site: "example.com", savedAt: 1000, minutes: 9, mode: "links", at: 0.05, readAt: Date.now() };
        await S.writeIndex([c]);
        let body = "<h1>Long clip</h1>";
        for (let i = 0; i < 60; i++) body += "<p>Paragraph number " + i + " of the long clip, with enough words in it to take a line or two.</p>";
        await S.writePage("n1", "<!doctype html><html><body>" + body + "</body></html>", c);
      });
      await q.reload();
      await q.waitForSelector(".continue .card-narrate");
      const got = await q.evaluate(async () => {
        const sp = window.Waypage.platform.speech;
        sp.play = (o) => { window.played = o; return Promise.resolve(); };
        sp.stop = () => Promise.resolve();
        const wait = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 50); });
        document.querySelector(".continue .card-narrate").click();
        await wait(() => window.played && state.open && state.open.id === "n1");
        const out = { start: window.played.start > 0, reading: aloud.key === "n1" && aloud.state === "playing" };
        closeReader();
        await wait(() => !state.open && document.querySelector(".continue .card-narrate"));
        await new Promise((r) => setTimeout(r, 300));
        out.hidden = document.querySelector(".continue .card-narrate").hidden;
        // The voice moves on with the clip closed: the place goes with it.
        const p = state.pages.find((x) => x.id === "n1"), was = p.at;
        const last = window.played.items.length - 3, block = aloud.map[last];
        setAloud("playing", last);
        keepAloudPlace(last);
        out.moved = p.at > was && !!p.spot && /Paragraph number/.test(p.spotWords);
        await savePositions();
        sp.stop(); setAloud("stopped", -1);
        openPage("n1");
        await wait(() => state.open && state.open.id === "n1");
        await window.Waypage.reader.placed();
        out.block = block;
        await new Promise((r) => setTimeout(r, 800));
        window.Waypage.reader.readable();
        out.back = window.Waypage.reader.firstShown().index;
        return out;
      });
      assert.ok(got.start && got.reading, JSON.stringify(got));
      assert.strictEqual(got.hidden, true);
      assert.ok(got.moved, JSON.stringify(got));
      assert.ok(Math.abs(got.back - got.block) <= 1, JSON.stringify(got));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a collection's Continue has Narrate beside it, from the start once all is read (2026-11)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (i) => ({ id: "s" + i, url: "https://example.com/s" + i, title: "Part " + i, site: "example.com", savedAt: 1000 + i, minutes: 3, mode: "links", at: 0, folder: "Tale", folderAt: 1000 + i });
        const one = { ...c(1), at: 1, finished: Date.now(), readAt: Date.now() };
        await S.writeIndex([one, c(2)]);
        for (const i of [1, 2]) await S.writePage("s" + i, "<!doctype html><html><body><h1>Part " + i + "</h1>" + "<p>Words of part " + i + ", enough of them to fill a line of the page.</p>".repeat(40) + "</body></html>", c(i));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const sp = window.Waypage.platform.speech;
        sp.play = (o) => { window.played = o; return Promise.resolve(); };
        sp.stop = () => Promise.resolve();
        const wait = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 50); });
        openFolder("Tale");
        await wait(() => document.querySelector("#folderView .folder-narrate"));
        const out = { row: !!document.querySelector("#folderView .folder-go-row .folder-go + .folder-narrate") };
        document.querySelector("#folderView .folder-narrate").click();
        await wait(() => window.played);
        out.next = window.played.key;
        sp.stop(); setAloud("stopped", -1);
        closeReader();
        // All read: Read again narrates the first part from its start.
        for (const p of state.pages) Object.assign(p, { at: 1, finished: Date.now() });
        window.played = null;
        openFolder("Tale");
        renderFolder();
        await wait(() => document.querySelector("#folderView .folder-narrate[data-clip='s1']"));
        document.querySelector("#folderView .folder-narrate").click();
        await wait(() => window.played);
        out.again = window.played.key + ":" + window.played.start;
        return out;
      });
      assert.deepStrictEqual(got, { row: true, next: "s2", again: "s1:0" });
      // On CI the app asks the fetch worker for the made-up example.com page; that 404 is not what this test checks.
      const errs = q.errors.filter((e) => !/waypage-fetch/.test(e));
      assert.deepStrictEqual(errs, [], errs.join(" | "));
      await q.context().close();
    });

    await test("an audiobook's Keep playing when you leave the book (2026-11)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (i) => ({ id: "k" + i, url: "https://example.com/k" + i, title: "Clip " + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0 });
        await S.writeIndex([c(1), c(2)]);
        for (const i of [1, 2]) await S.writePage("k" + i, "<!doctype html><html><body><h1>Clip " + i + "</h1><p>Words.</p></body></html>", c(i));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const A = window.Waypage.platform.audio;
        let stops = 0;
        A.stop = () => { stops++; return Promise.resolve(); };
        const wait = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 50); });
        const playing = () => Object.assign(lis, { key: "book", state: "playing" });
        const out = {};
        // Off (the default): going back stops it, and so does opening another clip.
        out.on = listenPrefs().keep;
        openPage("k1");
        await wait(() => state.open && state.open.id === "k1");
        playing();
        closeReader();
        await wait(() => !state.open);
        out.stoppedOnClose = lis.key === "" && stops === 1;
        playing();
        openPage("k2");
        await wait(() => state.open && state.open.id === "k2");
        out.stoppedOnOpen = lis.key === "" && stops === 2;
        closeReader();
        await wait(() => !state.open);
        // On: leaving the clip and opening another keep it.
        setListenPref("keep", true);
        playing();
        openPage("k1");
        await wait(() => state.open && state.open.id === "k1");
        closeReader();
        await wait(() => !state.open);
        out.keptOn = lis.key === "book" && stops === 2;
        return out;
      });
      assert.deepStrictEqual(got, { on: false, stoppedOnClose: true, stoppedOnOpen: true, keptOn: true });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Read from here starts at the picked word, and the play button at the middle of the screen (1.40.1)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = { id: "rh01", url: "https://example.com/rh01", title: "Here", site: "example.com", savedAt: 1001, minutes: 3, mode: "links", at: 0 };
        await S.writeIndex([c]);
        let body = "<h1>Here</h1><figure><figcaption>A caption that is skipped.</figcaption></figure>";
        for (let i = 0; i < 40; i++) body += "<p>Paragraph " + i + " has words<sup>[" + i + "]</sup> and more words. Second sentence " + i + " goes on. Third sentence " + i + " ends it.</p>";
        await S.writePage("rh01", "<!doctype html><html><body>" + body + "</body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        localStorage.setItem("waypage.aloudSkipEdges", "true");
        const sp = window.Waypage.platform.speech;
        sp.play = (o) => { window.played = o; return Promise.resolve(); };
        sp.stop = () => Promise.resolve();
        const wait = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 50); });
        openPage("rh01");
        await wait(() => state.open && C.reader.readable().length > 40);
        await C.reader.placed();
        const d = document.getElementById("readerFrame").contentDocument, w = d.defaultView;
        // Picks "Third" in paragraph 12: after a citation mark, and with
        // the title and caption left out of what's read.
        const para = d.querySelectorAll("p")[12], text = [...para.childNodes].find((n) => n.nodeType === 3 && n.data.includes("Third"));
        const r = d.createRange();
        r.setStart(text, text.data.indexOf("Third"));
        r.setEnd(text, text.data.indexOf("Third") + 5);
        w.getSelection().removeAllRanges();
        w.getSelection().addRange(r);
        await startAloud(null, C.reader.selectionSpot());
        const first = (o) => o.items[o.items.length ? Math.max(0, o.start) : 0];
        const picked = first(window.played);
        await stopAloud();
        // Scrolled to paragraph 20 on the middle line: the play button reads from there.
        const p20 = d.querySelectorAll("p")[20];
        w.scrollTo(0, p20.getBoundingClientRect().top + w.scrollY - w.innerHeight / 2 + 4);
        await new Promise((ok) => setTimeout(ok, 100));
        await startAloud();
        const middle = first(window.played);
        await stopAloud();
        w.scrollTo(0, 0);
        await new Promise((ok) => setTimeout(ok, 100));
        await startAloud();
        const top = first(window.played);
        await stopAloud();
        return { picked, middle, top };
      });
      assert.ok(got.picked.startsWith("Third sentence 12"), got.picked);
      assert.ok(/^Paragraph 20 has words/.test(got.middle), got.middle);
      assert.strictEqual(got.top, "Here");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    // A double tap on a sentence while Narrate plays reads from its start
    // (Unreleased): on a phone, in Hebrew, and with a mouse's double click.
    const dtClip = async (q, id, he) => {
      await q.evaluate(async ([id, he]) => {
        const S = window.Waypage.store;
        const c = { id, url: "https://example.com/" + id, title: he ? "כאן" : "Here", site: "example.com", savedAt: 1001, minutes: 3, mode: "links", at: 0, lang: he ? "he" : "" };
        await S.writeIndex([c]);
        let body = "<h1>" + c.title + "</h1>";
        for (let i = 0; i < 40; i++) body += he ? "<p>פסקה " + i + " יש בה מילים ועוד מילים. משפט שני " + i + " ממשיך הלאה עוד קצת. משפט שלישי " + i + " מסיים אותה.</p>"
          : "<p>Paragraph " + i + " has words and more words. Second sentence " + i + " goes on a little further. Third sentence " + i + " ends it.</p>";
        await S.writePage(id, "<!doctype html><html" + (he ? ' lang="he" dir="rtl"' : "") + "><body>" + body + "</body></html>", c);
      }, [id, he]);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(async (id) => {
        const sp = window.Waypage.platform.speech;
        sp.play = (o) => { window.played = o; return Promise.resolve(); };
        sp.stop = () => Promise.resolve();
        sp.pause = () => Promise.resolve();
        openPage(id);
        await new Promise((ok) => { const t = setInterval(() => { if (state.open && C.reader.readable().length > 40) { clearInterval(t); ok(); } }, 50); });
        await C.reader.placed();
      }, id);
    };
    // Where a word of the paragraph across the middle of the screen is, in the app's coordinates.
    const dtWord = (q, word) => q.evaluate((word) => {
      const f = document.getElementById("readerFrame"), d = f.contentDocument, fr = f.getBoundingClientRect();
      const para = [...d.querySelectorAll("p")].find((x) => { const r = x.getBoundingClientRect(); return r.top > 250 && r.bottom < 600; });
      const text = [...para.childNodes].find((n) => n.nodeType === 3 && n.data.includes(word));
      const r = d.createRange();
      r.setStart(text, text.data.indexOf(word));
      r.setEnd(text, text.data.indexOf(word) + word.length);
      const b = r.getBoundingClientRect();
      return { x: fr.left + b.left + b.width / 2, y: fr.top + b.top + b.height / 2, n: para.textContent.match(/\d+/)[0] };
    }, word);
    const dtFirst = (q) => q.evaluate(() => (window.played ? window.played.items[Math.max(0, window.played.start)] : null));
    const dtTwice = async (q, at) => { await q.touchscreen.tap(at.x, at.y); await q.waitForTimeout(80); await q.touchscreen.tap(at.x, at.y); await q.waitForTimeout(450); };
    const barAway = (q) => q.evaluate(() => document.getElementById("readerView").classList.contains("bar-away"));

    await test("a double tap on a sentence while Narrate plays reads from its start, paused moves there; a tap waits while it plays or is paused (Unreleased)", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => q.errors.push(e.message));
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await dtClip(q, "dt01", false);
      await q.evaluate(() => startAloud(0));
      await until(q, () => aloud.state === "playing" && document.getElementById("readerFrame").contentDocument.documentElement.hasAttribute("data-co-aloud"));
      await q.waitForTimeout(600);
      // Double tap "goes" in the middle of the second sentence.
      let at = await dtWord(q, "goes");
      const bar = await barAway(q);
      await q.evaluate(() => { window.played = null; });
      await dtTwice(q, at);
      assert.ok((await dtFirst(q) || "").startsWith("Second sentence " + at.n + " goes"), await dtFirst(q));
      assert.strictEqual(await q.evaluate(() => aloud.state), "playing");
      assert.strictEqual(await barAway(q), bar, "the bar stays as it was");
      assert.strictEqual(await q.evaluate(() => { const r = document.querySelector(".read-here"); return !!r && !r.hidden; }), false);
      assert.strictEqual(await q.evaluate(() => String(document.getElementById("readerFrame").contentDocument.getSelection())), "");
      // One tap while it plays shows or hides the bar after the wait, and reads nothing again.
      await q.waitForTimeout(400);
      at = await dtWord(q, "ends");
      await q.evaluate(() => { window.played = null; });
      await q.touchscreen.tap(at.x, at.y);
      await q.waitForTimeout(100);
      assert.strictEqual(await barAway(q), bar, "not yet");
      await q.waitForTimeout(300);
      assert.strictEqual(await barAway(q), !bar, "after the wait");
      assert.strictEqual(await q.evaluate(() => window.played), null);
      // Paused (2026-12): a tap waits too; a double tap moves the place to
      // its sentence and stays paused, reading nothing until Play.
      await q.evaluate(() => setAloud("paused", aloud.index));
      at = await dtWord(q, "goes");
      const was = await barAway(q);
      await q.touchscreen.tap(at.x, at.y);
      await q.waitForTimeout(60);
      assert.strictEqual(await barAway(q), was, "not yet while paused either");
      await q.waitForTimeout(400);
      assert.strictEqual(await barAway(q), !was, "after the wait");
      await q.waitForTimeout(300);
      await q.evaluate(() => { window.resumed = 0; const sp = window.Waypage.platform.speech; sp.resume = () => { window.resumed++; return Promise.resolve(); }; sp.seek = () => { window.sought = (window.sought || 0) + 1; return Promise.resolve(); }; });
      await dtTwice(q, at);
      assert.strictEqual(await q.evaluate(() => window.played), null, "nothing read yet");
      assert.strictEqual(await q.evaluate(() => aloud.state), "paused");
      assert.ok((await q.evaluate(() => aloud.items[aloud.index])).startsWith("Second sentence " + at.n + " goes"));
      // Next while it's moved: the place moves on, still paused, the phone's old reading left alone.
      await q.evaluate(() => moveAloud(1));
      assert.strictEqual(await q.evaluate(() => window.sought || 0), 0);
      assert.ok((await q.evaluate(() => aloud.items[aloud.index])).startsWith("Paragraph " + (Number(at.n) + 1) + " has"));
      await q.evaluate(() => moveAloud(-1));
      // Play reads the new reading from there, not the old one.
      await q.locator("#aloudPlay").click();
      await until(q, () => !!window.played);
      assert.ok((await dtFirst(q) || "").startsWith("Paragraph " + at.n + " has"), await dtFirst(q));
      assert.strictEqual(await q.evaluate(() => window.resumed), 0);
      assert.strictEqual(await q.evaluate(() => aloud.state), "playing");
      // Paused again and moved, then Play on the lock screen (the phone's old reading says playing): the new one starts.
      await q.evaluate(() => { setAloud("paused", aloud.index); window.played = null; });
      await dtTwice(q, at);
      assert.strictEqual(await q.evaluate(() => window.played), null);
      await q.evaluate(() => heardProgress({ key: aloud.key, index: 0, state: "playing" }));
      await until(q, () => !!window.played);
      assert.ok((await dtFirst(q) || "").startsWith("Second sentence " + at.n + " goes"), await dtFirst(q));
      await q.evaluate(() => setAloud("paused", aloud.index));
      // Narrate off: the same.
      await q.evaluate(() => { stopAloud(); window.played = null; });
      await q.waitForTimeout(300);
      await dtTwice(q, await dtWord(q, "goes"));
      assert.strictEqual(await q.evaluate(() => window.played), null);
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerFrame").contentDocument.documentElement.hasAttribute("data-co-aloud")), false);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("a double tap while Narrate plays reads from its sentence in a Hebrew clip, right to left (Unreleased)", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => q.errors.push(e.message));
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await dtClip(q, "dt02", true);
      await q.evaluate(() => startAloud(0));
      await until(q, () => aloud.state === "playing");
      await q.waitForTimeout(600);
      const at = await dtWord(q, "ממשיך");
      await q.evaluate(() => { window.played = null; });
      await dtTwice(q, at);
      assert.ok((await dtFirst(q) || "").startsWith("משפט שני " + at.n + " ממשיך"), await dtFirst(q));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    // Mark: Sentence (Unreleased): only the sentence being said is lit,
    // reckoned from the time the voice has spent on its piece; Paragraph
    // (the default) lights the paragraph as before.
    const sentLit = (q) => q.evaluate(() => {
      const w = C.reader.frameWin, h = w.CSS.highlights.get("co-sent"), r = h && [...h][0];
      const el = C.reader.frameDoc.querySelector(".co-speaking");
      return { text: r ? r.toString() : "", by: !!el && el.classList.contains("co-by-sentence"), bg: el ? w.getComputedStyle(el).backgroundColor : "" };
    });
    // Puts the voice `ms` into the piece it's on and paints.
    const sentAt = (q, ms) => q.evaluate((ms) => { pipTick(aloud.key, aloud.index, true); pipClock.since = Date.now() - ms; pipClock.spent = 0; paintSaid(); }, ms);
    // How long into the piece the reckoning moves to its sentence `n`.
    const sentMs = (q, n) => q.evaluate((n) => { const item = aloud.items[aloud.index]; for (let ms = 0; ms < 60000; ms += 50) if (C.narrate.sentenceSaid(item, ms, paceFor()).index === n) return ms + 100; return -1; }, n);

    await test("Mark: Sentence lights only the sentence being said and moves on with the voice; Paragraph lights the paragraph (Unreleased)", async () => {
      const q = await page(browser, 390);
      await dtClip(q, "ms01", false);
      await q.evaluate(() => store("waypage.aloudMark", "sentence"));
      await q.evaluate(() => startAloud(3));
      await until(q, () => aloud.state === "playing");
      await q.waitForTimeout(300);
      let lit = await sentLit(q);
      assert.strictEqual(lit.text, "Paragraph 2 has words and more words.");
      assert.ok(lit.by, "the paragraph shows no light of its own");
      assert.strictEqual(lit.bg, "rgba(0, 0, 0, 0)");
      await sentAt(q, await sentMs(q, 1));
      assert.strictEqual((await sentLit(q)).text, "Second sentence 2 goes on a little further.");
      await sentAt(q, await sentMs(q, 2));
      assert.strictEqual((await sentLit(q)).text, "Third sentence 2 ends it.");
      // The mark moves by itself while the voice plays.
      await sentAt(q, 0);
      const next = await sentMs(q, 1);
      await q.waitForTimeout(next + 400);
      assert.strictEqual((await sentLit(q)).text, "Second sentence 2 goes on a little further.");
      // The next piece starts at its first sentence.
      await q.evaluate(() => { const i = aloud.index + 1; pipTick(aloud.key, i, true); setAloud("playing", i); });
      assert.strictEqual((await sentLit(q)).text, "Paragraph 3 has words and more words.");
      // Paragraph, picked in Narrate's settings: the paragraph is lit as before, no sentence.
      await q.evaluate(() => { store("waypage.sheetTab", "aloud"); toggleSheet("reading"); });
      await q.locator('[data-part="aloud"]:not([hidden]) .seg-item', { hasText: "Paragraph" }).click();
      assert.strictEqual(await q.evaluate(() => load("waypage.aloudMark", "")), "paragraph");
      lit = await sentLit(q);
      assert.strictEqual(lit.text, "");
      assert.ok(!lit.by);
      assert.notStrictEqual(lit.bg, "rgba(0, 0, 0, 0)");
      // And back: the row shows the pick, the sentence is lit again.
      await q.locator('[data-part="aloud"]:not([hidden]) .seg-item', { hasText: "Sentence" }).click();
      assert.strictEqual((await sentLit(q)).text, "Paragraph 3 has words and more words.");
      // Stopped: nothing lit.
      await q.evaluate(() => stopAloud());
      await q.waitForTimeout(200);
      assert.strictEqual((await sentLit(q)).text, "");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Mark: Sentence in a Hebrew clip, right to left, and the double tap reads from the sentence as it's marked (Unreleased)", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => q.errors.push(e.message));
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await dtClip(q, "ms02", true);
      await q.evaluate(() => store("waypage.aloudMark", "sentence"));
      await q.evaluate(() => startAloud(3));
      await until(q, () => aloud.state === "playing");
      await q.waitForTimeout(300);
      assert.strictEqual((await sentLit(q)).text, "פסקה 2 יש בה מילים ועוד מילים.");
      await sentAt(q, await sentMs(q, 1));
      assert.strictEqual((await sentLit(q)).text, "משפט שני 2 ממשיך הלאה עוד קצת.");
      await q.waitForTimeout(600);
      const at = await dtWord(q, "ממשיך");
      await q.evaluate(() => { window.played = null; });
      await dtTwice(q, at);
      assert.ok((await dtFirst(q) || "").startsWith("משפט שני " + at.n + " ממשיך"), await dtFirst(q));
      // Paused, a double tap moves the mark to its sentence and stays paused.
      await q.evaluate(() => { setAloud("paused", aloud.index); window.played = null; });
      const third = await dtWord(q, "מסיים");
      await dtTwice(q, third);
      assert.strictEqual(await q.evaluate(() => aloud.state), "paused");
      assert.strictEqual(await q.evaluate(() => window.played), null);
      assert.strictEqual((await sentLit(q)).text, "משפט שלישי " + third.n + " מסיים אותה.");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("Mark: Sentence follows the sentence down a paragraph taller than the screen (Unreleased)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = { id: "ms03", url: "https://example.com/ms03", title: "Tall", site: "example.com", savedAt: 1001, minutes: 3, mode: "links", at: 0, lang: "" };
        await S.writeIndex([c]);
        let p = "";
        for (let i = 0; i < 40; i++) p += "Sentence number " + i + " of the tall paragraph says a few words. ";
        await S.writePage("ms03", "<!doctype html><html><body><h1>Tall</h1><p>" + p + "</p><p>After.</p></body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(async () => {
        const sp = window.Waypage.platform.speech;
        sp.play = () => Promise.resolve(); sp.stop = () => Promise.resolve(); sp.pause = () => Promise.resolve();
        store("waypage.aloudMark", "sentence");
        openPage("ms03");
        await new Promise((ok) => { const t = setInterval(() => { if (state.open && C.reader.readable().length >= 3) { clearInterval(t); ok(); } }, 50); });
        await C.reader.placed();
        startAloud(1);
      });
      await until(q, () => aloud.state === "playing");
      // The voice on the paragraph's last piece, at its last sentence.
      await q.evaluate(() => {
        const last = aloud.map.lastIndexOf(1);
        pipTick(aloud.key, last, true);
        setAloud("playing", last);
        pipClock.since = Date.now() - 600000;
        paintSaid();
      });
      await q.waitForTimeout(1200);
      const seen = await q.evaluate(() => {
        const w = C.reader.frameWin, r = [...w.CSS.highlights.get("co-sent")][0], b = r.getBoundingClientRect();
        return { text: r.toString(), top: b.top, bottom: b.bottom, h: w.innerHeight, para: C.reader.frameDoc.querySelector("p").getBoundingClientRect().top };
      });
      assert.ok(seen.text.startsWith("Sentence number 39"), seen.text);
      assert.ok(seen.top > 0 && seen.bottom < seen.h, JSON.stringify(seen));
      assert.ok(seen.para < 0, "scrolled down the paragraph, not back to its top");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Mark sits in Narrate's settings in Settings too, in Hebrew (Unreleased)", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
      await ctx.addInitScript(() => localStorage.setItem("waypage.lang", "he"));
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => q.errors.push(e.message));
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => openSettings(false, "reading"));
      await q.locator("#settingsView:not([hidden])").waitFor();
      await until(q, () => !!document.querySelector('input[name^="aloudMark-"]'));
      const row = await q.evaluate(() => {
        const r = document.querySelector('input[name^="aloudMark-"]').closest(".rc-row");
        return r ? { label: r.querySelector(".rc-label").textContent, faces: [...r.querySelectorAll(".seg-face")].map((f) => f.textContent), on: r.querySelector("input:checked").value } : null;
      });
      assert.strictEqual(await q.evaluate(() => document.documentElement.lang), "he");
      assert.deepStrictEqual(row, { label: "סימון", faces: ["פסקה", "משפט"], on: "paragraph" });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("a double click on a sentence while Narrate plays reads from it, and leaves no word selected (Unreleased)", async () => {
      const q = await page(browser, 1280);
      await dtClip(q, "dt03", false);
      await q.evaluate(() => startAloud(0));
      await until(q, () => aloud.state === "playing");
      await q.waitForTimeout(600);
      const at = await dtWord(q, "goes");
      await q.evaluate(() => { window.played = null; });
      await q.mouse.dblclick(at.x, at.y);
      await q.waitForTimeout(450);
      assert.ok((await dtFirst(q) || "").startsWith("Second sentence " + at.n + " goes"), await dtFirst(q));
      assert.strictEqual(await q.evaluate(() => String(document.getElementById("readerFrame").contentDocument.getSelection())), "");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Continue reading goes to the next chapter once one is finished, and a widget's Continue to the collection's next as it is now (1.40.1)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (i, more) => ({ id: "kr0" + i, url: "https://example.com/kr" + i, title: "Chapter " + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", folder: "Saga", folderAt: 1000 + i, ...more });
        const pages = [c(1, { at: 0.5, readAt: 5000 }), c(2, { at: 1, finished: true, readAt: 9000 }), c(3, { at: 0 })];
        await S.writeIndex(pages);
        for (const p of pages) await S.writePage(p.id, "<!doctype html><html><body><p>Words of " + p.title + ".</p></body></html>", p);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const wait = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 50); });
        const keep = keepReading().id;
        // The widget was drawn when chapter 2 was next.
        window.Waypage.platform.widgets.take = () => Promise.resolve({ kind: "page", id: "kr02", next: true });
        await takeWidget();
        await wait(() => state.open);
        const opened = state.open.id;
        // Continue reading with a clip open stays in it.
        window.Waypage.platform.widgets.take = () => Promise.resolve({ kind: "reading" });
        state.pages.find((p) => p.id === "kr01").readAt = Date.now() + 1000;
        await takeWidget();
        await new Promise((ok) => setTimeout(ok, 200));
        return { keep, opened, stayed: state.open && state.open.id };
      });
      assert.deepStrictEqual(got, { keep: "kr03", opened: "kr03", stayed: "kr03" });
      await q.context().close();
    });

    await test("the moon on the player steps the sleep timer and shows what's left (1.36.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = { id: "s1", url: "https://example.com/s1", title: "Sleepy", site: "example.com", savedAt: 1001, minutes: 1, mode: "links", at: 0 };
        await S.writeIndex([c]);
        await S.writePage("s1", "<!doctype html><html><body><h1>Sleepy</h1>" + "<p>Some words to read.</p>".repeat(5) + "</body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const sp = window.Waypage.platform.speech;
        sp.play = () => Promise.resolve();
        sp.stop = () => Promise.resolve();
        const wait = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 50); });
        window.Waypage.platform.widgets.take = () => Promise.resolve({ kind: "page", id: "s1", aloud: true });
        await takeWidget();
        await wait(() => aloud.state === "playing" && !document.getElementById("aloudPlayer").hidden);
        const btn = document.getElementById("aloudSleep");
        const seen = [];
        for (let i = 0; i < 6; i++) { btn.click(); await new Promise((r) => setTimeout(r, 30)); seen.push(document.getElementById("aloudSleepLeft").textContent + "|" + btn.classList.contains("on")); }
        return { seen, visible: btn.getBoundingClientRect().width > 0 };
      });
      assert.ok(got.visible, "the moon shows on the player");
      assert.deepStrictEqual(got.seen, ["15m|true", "30m|true", "45m|true", "60m|true", "End|true", "|false"]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("the widget's read aloud starts where the clip was left, and the bar comes out of the player (1.26.1)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = { id: "r1", url: "https://example.com/r1", title: "Long chapter", site: "example.com", savedAt: 1000, minutes: 9, mode: "links", at: 0.6, spot: "40/0", folder: "Saga", folderAt: 1000 };
        await S.writeIndex([c]);
        let body = "<h1>Long chapter</h1>";
        for (let i = 1; i <= 80; i++) body += "<p>Paragraph " + i + " of the long chapter, with enough words to fill a line or two.</p>";
        await S.writePage("r1", "<!doctype html><html><body>" + body + "</body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const sp = window.Waypage.platform.speech;
        sp.play = (o) => { window.played = o; return Promise.resolve(); };
        sp.stop = () => Promise.resolve();
        const morphs = [];
        const M = window.Waypage.motion, was = M.morph;
        M.morph = (el, r, into) => { morphs.push(into ? "into" : "out"); return was(el, r, into); };
        const wait = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 50); });
        window.Waypage.platform.widgets.take = () => Promise.resolve({ kind: "page", id: "r1", aloud: true });
        await takeWidget();
        await wait(() => window.played);
        const o = window.played, from = o.blocks[o.start];
        await new Promise((ok) => setTimeout(ok, 500));
        closeReader();
        await wait(() => !document.getElementById("aloudBar").hidden);
        const held = document.getElementById("aloudPlay").style.visibility;
        await wait(() => document.getElementById("readerView").hidden);
        const back = document.getElementById("aloudPlay").style.visibility;
        openPage("r1");
        await wait(() => document.getElementById("aloudBar").hidden);
        return { from, morphs, held, back, after: document.getElementById("aloudPlay").style.visibility };
      });
      assert.ok(got.from >= 30, JSON.stringify(got));
      assert.deepStrictEqual(got.morphs, ["out", "into"], JSON.stringify(got));
      assert.strictEqual(got.held, "hidden");
      assert.strictEqual(got.back, "");
      assert.strictEqual(got.after, "");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("the reader can have a theme of its own", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const c = { id: "rt1", url: "https://example.com/rt1", title: "Theme test", site: "example.com", savedAt: 1000, minutes: 1, mode: "links", at: 0 };
        await window.Waypage.store.writeIndex([c]);
        await window.Waypage.store.writePage("rt1", "<!doctype html><html><body><h1>Theme test</h1><p>Words.</p></body></html>", c);
        setTheme("paper");
        setReaderTheme("night");
      });
      await q.reload();
      await q.locator(".page-card").first().waitFor();
      const at = () => q.evaluate(() => document.documentElement.dataset.theme);
      assert.strictEqual(await at(), "paper", "the library keeps the app's theme");
      await q.evaluate(() => openPage("rt1"));
      await q.locator("#readerView:not([hidden])").waitFor();
      assert.strictEqual(await at(), "night", "the reader takes its own");
      await q.evaluate(() => openSettings());
      assert.strictEqual(await at(), "paper", "Settings over the reader shows the app's");
      await q.evaluate(() => closeSettings());
      assert.strictEqual(await at(), "night");
      await q.evaluate(() => closeReader());
      await q.locator("#readerView").waitFor({ state: "hidden" });
      assert.strictEqual(await at(), "paper");
      await q.evaluate(() => setReaderTheme("same"));
      await q.evaluate(() => openPage("rt1"));
      await q.locator("#readerView:not([hidden])").waitFor();
      assert.strictEqual(await at(), "paper", "off, the reader takes the app's");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("reading on to the next chapter doesn't flash the read-aloud card (1.26.3)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (i) => ({ id: "n" + i, url: "https://example.com/n" + i, title: "Chapter " + i, site: "example.com", savedAt: 1000 + i, minutes: 1, mode: "links", at: 0, folder: "Saga", folderAt: 1000 + i });
        await S.writeIndex([c(1), c(2), c(3)]);
        for (const i of [1, 2, 3]) await S.writePage("n" + i, "<!doctype html><html><body><h1>Chapter " + i + "</h1>" + "<p>Words.</p>".repeat(30) + "</body></html>", c(i));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const sp = window.Waypage.platform.speech;
        sp.play = () => Promise.resolve();
        sp.stop = () => Promise.resolve();
        const bar = document.getElementById("aloudBar"), shown = [];
        new MutationObserver(() => { if (!bar.hidden) shown.push(state.open && state.open.id); }).observe(bar, { attributes: true, attributeFilter: ["hidden"] });
        const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
        openPage("n1");
        await pause(900);
        startAloud();
        await pause(300);
        // Read next, at the end of a chapter.
        readNext();
        await pause(1500);
        const afterNext = [state.open.id, aloud.key];
        // Going on by itself, the phone already reading the next one.
        queued = { key: "n3", map: [0] };
        if (wentOn("n3")) setAloud("playing", 0);
        await pause(1500);
        // Moving on by hand while it reads: the card shows, as before.
        goTo(state.pages.find((x) => x.id === "n1"), -1);
        await pause(1200);
        return { shown, afterNext, end: [state.open.id, aloud.key], byHand: !bar.hidden };
      });
      assert.deepStrictEqual(got.afterNext, ["n2", "n2"], JSON.stringify(got));
      assert.deepStrictEqual(got.end, ["n1", "n3"], JSON.stringify(got));
      assert.deepStrictEqual(got.shown, ["n1"], JSON.stringify(got));
      assert.ok(got.byHand);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Continue reading stays on a chapter opened from it and left near its top (1.26.4)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store, now = Date.now();
        const c = (i, more) => ({ id: "v" + i, url: "https://example.com/v" + i, title: "Part " + i, site: "example.com", savedAt: 1000 + i, minutes: 5, mode: "links", at: 0, folder: "Book", folderAt: 1000 + i, ...more });
        const other = { id: "elsewhere", url: "https://example.com/e", title: "Elsewhere", site: "example.com", savedAt: 900, minutes: 5, mode: "links", at: 0.5, readAt: now - 60000 };
        const pages = [other, c(1, { finished: true, at: 1, readAt: now - 10000 }), c(2), c(3)];
        await S.writeIndex(pages);
        for (const p of pages) await S.writePage(p.id, "<!doctype html><html><body><h1>" + p.title + "</h1>" + "<p>Words of the part.</p>".repeat(80) + "</body></html>", p);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        const before = continuePage().id;
        openPage(before);
        await new Promise((ok) => setTimeout(ok, 3600));
        const stamped = !!state.pages.find((x) => x.id === before).readAt;
        closeReader();
        await new Promise((ok) => setTimeout(ok, 600));
        return { before, stamped, after: continuePage().id };
      });
      assert.deepStrictEqual(got, { before: "v2", stamped: true, after: "v2" }, JSON.stringify(got));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("an app update downloads in Downloads, with Pause and Resume (1.23.0)", async () => {
      const q = await page(browser, 390);
      const got = await q.evaluate(async () => {
        const P = window.Waypage.platform;
        P.android = true;
        let paused = 0;
        P.pauseUpdate = () => { paused++; return Promise.resolve(true); };
        P.downloadUpdate = (v, onProgress) => new Promise((ok, no) => { onProgress(0.4, 4e6, 1e7); window.finishUpdate = (how) => (how === "pause" ? no(Object.assign(new Error("Paused"), { code: "PAUSED" })) : ok("file:///cache/Waypage-9.9.9.apk")); });
        P.openInstaller = () => { window.installed = true; return Promise.resolve(); };
        setUpd({ phase: "available", latest: "9.9.9" });
        startUpdate();
        openDownloads();
        await new Promise((go) => setTimeout(go, 400));
        const card = document.querySelector("#downloads .app-update");
        const status = card && card.querySelector(".status-text").textContent;
        card.querySelector(".card-actions button").click();
        window.finishUpdate("pause");
        await new Promise((go) => setTimeout(go, 100));
        const after = document.querySelector("#downloads .app-update .card-actions button").textContent;
        return { status, paused, phase: upd.phase, after };
      });
      assert.deepStrictEqual(got, { status: "40% · 4.0 MB of 10 MB", paused: 1, phase: "paused", after: "Resume" }, JSON.stringify(got));
      await q.evaluate(() => { document.querySelector("#downloads .app-update .card-actions button").click(); });
      await q.evaluate(() => new Promise((go) => setTimeout(go, 100)).then(() => window.finishUpdate("done")));
      await until(q, () => upd.phase === "ready" && window.installed === true);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    // Test builds as the app has them: two builds, a pull request's
    // description, and a download the test ends itself.
    const testBuilds = (q) => q.evaluate(async () => {
      const P = window.Waypage.platform, sha = (c) => c.repeat(40);
      P.native = P.android = true;
      Object.defineProperty(P, "build", { value: { repo: "o/r", sha: sha("f") } });
      const rel = (tag, title, pr, c, size) => ({ tag_name: tag, name: "Test: " + title, prerelease: true,
        // A minute apart: the list is newest first, and the clock may tick between two "now"s.
        published_at: new Date(Date.now() - pr * 60000).toISOString(),
        body: "version: " + APP_VERSION + "\nbranch: b\ncommit: " + sha(c) + "\npr: " + pr + "\n\nx", assets: [{ name: "Waypage.apk", size }] });
      const body = "## What to test\nInstall it first.\n\n1. **Open** it\n   - Tap **here** <b id=evil>x</b>\n   - [ ] It opens\n   - [ ] It stays\n";
      window.asked = [];
      P.fetchText = async (u) => { window.asked.push(u); return { status: 200, text: JSON.stringify(/\/pulls\//.test(u) ? { body } : [rel("test-a", "First build", 11, "a", 49e6), rel("test-b", "Second build", 12, "b", 48e6), { tag_name: "app-v" + APP_VERSION, assets: [] }]) }; };
      window.runs = []; window.cancelled = []; window.installed = [];
      P.downloadUpdate = (v, onProgress) => new Promise((ok, no) => { onProgress(0.4, 4e6, 1e7); window.runs.push({ v, onProgress, ok, no }); });
      P.cancelUpdate = async (k) => { window.cancelled.push(k); return true; };
      P.openInstaller = async (u) => { window.installed.push(u); };
      openSettings();
      openPreviews();
    });
    const testRowText = (q, n) => q.evaluate((i) => { const r = document.querySelectorAll("#previewsSection .test-row")[i]; return r ? r.innerText.replace(/\n+/g, "|") : ""; }, n);

    await test("Test builds: one download at a time, and Cancel ends it for good", async () => {
      const q = await page(browser, 390);
      await testBuilds(q);
      await q.locator(".test-row").nth(1).waitFor();
      assert.ok(/First build.*#11 · 49 MB\|Install/.test(await testRowText(q, 0)), await testRowText(q, 0));
      await q.locator(".test-row").nth(0).locator(".btn-small").click();
      await until(q, () => upd.phase === "downloading");
      assert.ok(/Downloading · 40% · 4.0 of 10 MB/.test(await testRowText(q, 0)));
      // Progress leaves the X where it is, so a press on it lands.
      const kept = await q.evaluate(() => { const x = document.querySelector('.test-row [aria-label="Cancel the download"]'); window.runs[0].onProgress(0.5, 5e6, 1e7); return x.isConnected && document.querySelector(".test-row .choice-note").textContent; });
      assert.ok(/50%/.test(kept), String(kept));
      await q.locator(".test-row").nth(1).locator(".btn-small").click();
      const second = await q.evaluate(() => ({ runs: window.runs.length, tag: upd.tag, phase: upd.phase, said: $("toast").innerText }));
      assert.deepStrictEqual([second.runs, second.tag, second.phase], [1, "test-a", "downloading"]);
      assert.ok(/already downloading/.test(second.said), second.said);
      await q.locator('.test-row [aria-label="Cancel the download"]').click();
      assert.ok(/49 MB\|Install/.test(await testRowText(q, 0)), await testRowText(q, 0));
      assert.deepStrictEqual(await q.evaluate(() => window.cancelled), ["test-a-aaaaaaa"]);
      // The other one starts, and the cancelled one's end doesn't touch it.
      await q.locator(".test-row").nth(1).locator(".btn-small").click();
      const after = await q.evaluate(async () => {
        window.runs[0].onProgress(0.9, 9e6, 1e7);
        window.runs[0].no(Object.assign(new Error("x"), { code: "CANCELLED" }));
        await new Promise((r) => setTimeout(r, 50));
        const mid = [upd.tag, upd.phase, upd.pct];
        window.runs[1].ok("file:///b.apk");
        await new Promise((r) => setTimeout(r, 50));
        return { mid, phase: upd.phase, installed: window.installed, kept: load("waypage.update", null) };
      });
      assert.deepStrictEqual(after.mid, ["test-b", "downloading", 40]);
      assert.deepStrictEqual([after.phase, after.installed, after.kept.ready, after.kept.key], ["ready", ["file:///b.apk"], true, "test-b-bbbbbbb"]);
      assert.ok(/Downloaded, ready to install\|Install/.test(await testRowText(q, 1)));
      // Still ready once an update check has taken the state over.
      await q.evaluate(() => setUpd({ phase: "current", tag: null, key: null, latest: null }));
      assert.ok(/Downloaded, ready to install/.test(await testRowText(q, 1)));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("an update cancelled in Downloads is on offer again; a cancelled test build gives the update back", async () => {
      const q = await page(browser, 390);
      await testBuilds(q);
      await q.locator(".test-row").nth(1).waitFor();
      const got = await q.evaluate(async () => {
        setUpd({ phase: "available", latest: "9.9.9", notes: "n" });
        startUpdate();
        cancelUpdate();
        const one = [upd.phase, upd.latest, load("waypage.update", null)];
        installPreview(pv.list[0]);
        pauseUpdate();
        window.runs[1].no(Object.assign(new Error("Paused"), { code: "PAUSED" }));
        await new Promise((r) => setTimeout(r, 30));
        const two = [upd.phase, upd.tag];
        cancelUpdate();
        return { one, two, three: [upd.phase, upd.latest, upd.tag] };
      });
      assert.deepStrictEqual(got, { one: ["available", "9.9.9", null], two: ["paused", "test-a"], three: ["available", "9.9.9", null] });
      await q.context().close();
    });

    await test("a download that ended or goes on after Android closed the app is picked up", async () => {
      const q = await page(browser, 390);
      await testBuilds(q);
      await q.locator(".test-row").nth(1).waitFor();
      const got = await q.evaluate(async () => {
        const P = window.Waypage.platform, out = [];
        P.clearOldUpdates = async () => {};
        const fresh = (kept) => { Object.assign(upd, { phase: "idle", latest: null, tag: null, key: null, apk: null }); updKept = kept; };
        const kept = { latest: "test build of b", tag: "test-a", key: "test-a-aaaaaaa", url: null, ready: false };
        for (const [state, tapped] of [["ready", false], ["ready", true], ["running", false], ["none", false]]) {
          fresh(kept);
          P.updateFile = async () => ({ state, uri: "file:///a.apk" });
          P.openedToInstall = async () => tapped;
          window.installed = []; window.runs = [];
          await restoreUpdate();
          out.push([upd.phase, window.installed.length, window.runs.length, !!updKept]);
        }
        return out;
      });
      assert.deepStrictEqual(got, [["ready", 0, 0, true], ["ready", 1, 0, true], ["downloading", 0, 1, true], ["idle", 0, 0, false]]);
      // A release found after that is the release, not the test build's file.
      const next = await q.evaluate(async () => {
        Object.assign(upd, { phase: "ready", latest: "test build of b", tag: "test-a", key: "test-a-aaaaaaa", apk: "file:///a.apk" });
        const P = window.Waypage.platform;
        Object.defineProperty(P, "ready", { value: Promise.resolve(P.build) });
        P.fetchText = async (u) => ({ status: 200, text: JSON.stringify(/latest/.test(u) ? { tag_name: "app-v99.0.0", body: "n" } : [{ tag_name: "app-v99.0.0", body: "n", assets: [] }]) });
        await checkForNewerApp(true);
        return [upd.phase, upd.latest, upd.tag, upd.key];
      });
      assert.deepStrictEqual(next, ["available", "99.0.0", null, null]);
      await q.context().close();
    });

    await test("a test build's sheet: what to test as text, ticks kept for that commit, its own buttons", async () => {
      const q = await page(browser, 320);
      await testBuilds(q);
      await q.locator(".test-row").nth(1).waitFor();
      // In Hebrew an English name keeps to the right, with the line under it.
      const side = await q.evaluate(() => {
        document.documentElement.dir = "rtl";
        const l = document.querySelector(".test-row .row-label"), r = document.createRange();
        r.selectNodeContents(l);
        const gap = l.getBoundingClientRect().right - r.getBoundingClientRect().right;
        document.documentElement.dir = "ltr";
        return gap;
      });
      assert.ok(Math.abs(side) < 2, "off the right side by " + side);
      await q.locator(".test-row").nth(0).locator(".row-x").click();
      await q.locator(".test-check").nth(1).waitFor();
      const seen = await q.evaluate(() => ({ evil: !!document.getElementById("evil"), text: document.querySelector(".test-do").textContent, bold: document.querySelector(".test-do strong").textContent,
        wide: $("menuBody").scrollWidth - $("menuBody").clientWidth, asked: window.asked.filter((u) => /pulls/.test(u)) }));
      assert.deepStrictEqual(seen, { evil: false, text: "Tap here <b id=evil>x</b>", bold: "here", wide: 0, asked: ["https://api.github.com/repos/o/r/pulls/11"] });
      await q.locator(".test-check").nth(1).click();
      await q.locator(".test-foot .btn-primary").click();
      await q.locator(".test-foot .danger").waitFor();
      assert.ok(await q.locator(".test-check input").nth(1).isChecked(), "the tick went as the buttons changed");
      await q.locator(".test-foot .danger").click();
      await q.locator(".test-foot .btn-primary").waitFor();
      await q.goBack();
      await until(q, () => !state.menu && state.section === "previews" && $("menuSheet").hidden);
      const ticks = await q.evaluate(() => {
        const [a, b] = pv.list;
        const had = [testTicks(a), testTicks({ ...a, sha: "c".repeat(40) })];
        pv.list = [b];
        setTick(b, "y", true);
        return { had, left: Object.keys(load("waypage.testTicks", null)) };
      });
      assert.deepStrictEqual(ticks, { had: [["Open it\nIt stays"], []], left: ["test-b@" + "b".repeat(40)] });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("the update toast's Downloads opens Downloads from Settings (1.28.0)", async () => {
      const q = await page(browser, 390);
      await q.click("#settingsBtn");
      await q.locator("#settingsView:not([hidden])").waitFor();
      await q.evaluate(() => {
        window.Waypage.platform.android = true;
        window.Waypage.platform.downloadUpdate = () => new Promise(() => {});
        setUpd({ phase: "available", latest: "9.9.9" });
        startUpdate();
      });
      await q.click("#toast .toast-act");
      await until(q, () => state.downloads && !state.settings);
      await q.waitForTimeout(600);
      const top = await q.evaluate(() => document.elementFromPoint(195, 300).closest(".screen").id);
      assert.strictEqual(top, "downloadsView");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a toast with a button goes away, on its own and when the button is pressed", async () => {
      const q = await page(browser, 390);
      const gone = () => q.evaluate(() => getComputedStyle(document.getElementById("toast")).display === "none");
      await q.evaluate(() => toast("Saved, but the site kept the rest for subscribers.", "Sign in", () => {}));
      await q.locator("#toast .toast-act").click();
      assert.ok(await gone(), "still showing after its button");
      await q.evaluate(() => toast("Saved, but the site kept the rest for subscribers.", "Sign in", () => {}));
      await until(q, () => getComputedStyle(document.getElementById("toast")).display === "none", null, 12000);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a PDF in Hebrew and English keeps each line's words in order, and a copy doesn't say it's a PDF (1.45.8)", async () => {
      const he = "זהו משפט בעברית עם המילה Waypage Offline Reader באמצע, ועוד מילים כדי שהשורה תהיה ארוכה מספיק להישבר לשתי שורות, וגם המספר 2026 כאן.";
      const en = "An English sentence with the Hebrew words שלום עולם in the middle, long enough that it wraps across more than one line of this page.";
      const maker = await browser.newPage();
      await maker.setContent("<body style=\"font: 14px 'DejaVu Sans', sans-serif; width: 480px\"><p dir=\"rtl\">" + he + "</p><p>" + en + "</p><p dir=\"rtl\">" + he + "</p></body>");
      const bytes = [...await maker.pdf({ format: "A4" })];
      await maker.close();
      const q = await page(browser, 390);
      const got = await q.evaluate(async (b) => {
        const file = new File([new Uint8Array(b)], "mixed.pdf", { type: "application/pdf" });
        const meta = await window.Waypage.files.bring(file, "pdf", { has: () => false });
        const d = new DOMParser().parseFromString(await window.Waypage.store.readPage(meta.id), "text/html");
        return { site: meta.site, head: d.querySelector(".co-meta").textContent, foot: !!d.querySelector(".co-licence"),
          paras: [...d.querySelectorAll(".co-body p")].map((n) => [n.getAttribute("dir"), n.textContent]) };
      }, bytes);
      assert.deepStrictEqual(got.paras, [["rtl", he], ["ltr", en], ["rtl", he]], JSON.stringify(got.paras));
      assert.strictEqual(got.site, "");
      assert.ok(/^Saved /.test(got.head) && !/PDF/.test(got.head), got.head);
      assert.ok(!got.foot, "no Opened from line on a copy");
      const errors = q.errors.filter((e) => !/serviceWorker/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("a PDF's bookmarks are its contents, read when saved and when opened (1.28.0)", async () => {
      const q = await page(browser, 390);
      const bytes = [...pdfBytes()];
      const got = await q.evaluate(async (b) => {
        const pdf = await window.Waypage.pdf.open(new Uint8Array(b));
        const outline = await pdf.outline();
        pdf.close();
        const file = new File([new Uint8Array(b)], "plain.pdf", { type: "application/pdf" });
        const meta = await window.Waypage.files.bring(file, "pdf", { has: () => false });
        const html = await window.Waypage.store.readPage(meta.id);
        const marks = [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("[data-toc]")].map((n) => n.getAttribute("data-toc-t") + "@" + n.getAttribute("data-toc-p"));
        return { outline, marks };
      }, bytes);
      assert.deepStrictEqual(got, {
        outline: [{ title: "Part One", page: 1, depth: 1 }, { title: "Part Two", page: 3, depth: 1 }],
        marks: ["Part One@1", "Part Two@3"],
      }, JSON.stringify(got));
      // pdf.js's sandboxed frame asks for a service worker it can't have.
      const errors = q.errors.filter((e) => !/serviceWorker/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("a PDF page whose picture is JPEG 2000 draws it, not a blank page", async () => {
      const q = await page(browser, 390);
      const px = await q.evaluate(async (b) => {
        const pdf = await window.Waypage.pdf.open(new Uint8Array(b));
        const bytes = await pdf.draw(1, 200);
        pdf.close();
        const bmp = await createImageBitmap(new Blob([bytes]));
        const c = new OffscreenCanvas(bmp.width, bmp.height);
        const x = c.getContext("2d");
        x.drawImage(bmp, 0, 0);
        return [...x.getImageData(bmp.width >> 1, bmp.height >> 1, 1, 1).data];
      }, [...jpxPdfBytes()]);
      assert.ok(px[0] > 180 && px[1] < 80 && px[2] < 80, "the middle of the page is " + px.join(","));
      await q.context().close();
    });

    await test("dark PDF pages map white to the theme's background and black to its ink, in a dark theme only (1.49.0)", async () => {
      const q = await page(browser, 390);
      const got = await q.evaluate(() => {
        const root = document.documentElement;
        const funcs = () => ["R", "G", "B"].map((c) => {
          const f = document.querySelector("#pdf-dark feFunc" + c);
          return f ? [Number(f.getAttribute("slope")), Number(f.getAttribute("intercept"))] : null;
        });
        const out = {};
        store("waypage.pdfDark", true);
        state.open = { id: "x", link: "x", file: { kind: "pdf" } };
        setTheme("night"); paintPdfDark();
        out.night = root.hasAttribute("data-pdf-dark");
        const css = getComputedStyle(root);
        const hex = (v) => { v = v.trim(); return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16) / 255); };
        const bg = hex(css.getPropertyValue("--bg")), ink = hex(css.getPropertyValue("--ink"));
        out.white = funcs().map((f, i) => Math.abs(f[0] + f[1] - bg[i]) < 0.001);
        out.black = funcs().map((f, i) => Math.abs(f[1] - ink[i]) < 0.001);
        out.row = !!document.querySelector('[data-pref="pdfDark"]') || "none";
        setTheme("paper"); paintPdfDark();
        out.paper = root.hasAttribute("data-pdf-dark");
        out.paperFilter = !!document.getElementById("pdf-dark");
        setTheme("night");
        state.open.view = "text"; paintPdfDark();
        out.text = root.hasAttribute("data-pdf-dark");
        state.open = null; paintPdfDark();
        store("waypage.pdfDark", false);
        return out;
      });
      assert.strictEqual(got.night, true, JSON.stringify(got));
      assert.deepStrictEqual(got.white, [true, true, true], JSON.stringify(got));
      assert.deepStrictEqual(got.black, [true, true, true], JSON.stringify(got));
      assert.strictEqual(got.paper, false, JSON.stringify(got));
      assert.strictEqual(got.paperFilter, false, JSON.stringify(got));
      assert.strictEqual(got.text, false, JSON.stringify(got));
      await q.context().close();
    });

    await test("a linked PDF's pages go dark from the Layout switch, which only a PDF's own sheet has (1.49.0)", async () => {
      const q = await page(browser, 390);
      const bytes = [...pdfBytes()];
      const id = await q.evaluate(async (b) => {
        const file = new File([new Uint8Array(b)], "night.pdf", { type: "application/pdf" });
        window.Waypage.platform.files.blob = async () => file;
        const meta = await window.Waypage.files.bring(file, "pdf", { has: () => false, link: "content://docs/night.pdf" });
        await window.Waypage.store.writeIndex([meta, ...await window.Waypage.store.readIndex()]);
        return meta.id;
      }, bytes);
      await q.reload();
      await q.evaluate(async (b) => {
        const file = new File([new Uint8Array(b)], "night.pdf", { type: "application/pdf" });
        window.Waypage.platform.files.blob = async () => file;
        setTheme("night");
      }, bytes);
      await q.evaluate((i) => openPage(i), id);
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open);
      await until(q, () => document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-printed img[src]").length > 0);
      const frame = () => q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument;
        const img = d.querySelector(".co-printed img[src]");
        return { attr: d.documentElement.hasAttribute("data-co-pdf-dark"), filter: getComputedStyle(img).filter, svg: !!d.getElementById("co-pdf-dark") };
      });
      assert.strictEqual((await frame()).attr, false);
      await q.click("#readerAa");
      await q.locator('input[name="sheet-tab"][value="layout"]').evaluate((i) => i.click());
      const sw = q.locator('input[data-pref="pdfDark"]');
      assert.strictEqual(await sw.count(), 1);
      assert.ok(await sw.isVisible(), "the switch is shown with a PDF open");
      await sw.evaluate((i) => i.click());
      await until(q, () => document.getElementById("readerFrame").contentDocument.documentElement.hasAttribute("data-co-pdf-dark"));
      let got = await frame();
      assert.ok(got.svg && /url\(/.test(got.filter), JSON.stringify(got));
      // Paper has nothing to darken.
      await q.evaluate(() => setTheme("paper"));
      await until(q, () => !document.getElementById("readerFrame").contentDocument.documentElement.hasAttribute("data-co-pdf-dark"));
      assert.strictEqual((await frame()).svg, false);
      await q.evaluate(() => setTheme("night"));
      await until(q, () => document.getElementById("readerFrame").contentDocument.documentElement.hasAttribute("data-co-pdf-dark"));
      // Show as text has no printed pages to darken, so no switch (1.49.0).
      await q.evaluate(() => switchView(state.open, "reader"));
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open && state.open.view === "text");
      await q.click("#readerAa");
      await q.locator('input[name="sheet-tab"][value="layout"]').evaluate((i) => i.click());
      assert.ok(!(await q.locator('input[data-pref="pdfDark"]').isVisible()), "no switch with the PDF shown as text");
      const errors = q.errors.filter((e) => !/serviceWorker/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("words on a linked PDF's printed pages can be highlighted, and the highlight is kept with the clip's others (1.56.0)", async () => {
      const maker = await browser.newPage();
      let html = "<style>@page{size:A4;margin:0} div{padding:60px;font:24px sans-serif;page-break-after:always}</style>";
      for (let i = 1; i <= 3; i++) html += "<div><p>Page " + i + " opens here.</p><p>" + (i === 2 ? "We watched the marmalade harbour lights come on." : "Nothing much happens on this page.") + "</p></div>";
      await maker.setContent(html);
      const bytes = [...await maker.pdf({ format: "A4" })];
      await maker.close();
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      // Playwright looking into pdf.js's sandbox (no allow-same-origin) is itself refused there.
      q.on("pageerror", (e) => { if (!/sandboxed and lacks the 'allow-same-origin'/.test(String(e))) q.errors.push(String(e)); });
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      const bring = (b) => {
        const file = new File([new Uint8Array(b)], "harbour.pdf", { type: "application/pdf" });
        window.Waypage.platform.files.blob = async () => file;
        return file;
      };
      const id = await q.evaluate(async ([b, f]) => {
        const file = eval(f)(b);
        const meta = await window.Waypage.files.bring(file, "pdf", { has: () => false, link: "content://docs/harbour.pdf" });
        await window.Waypage.store.writeIndex([meta, ...await window.Waypage.store.readIndex()]);
        return meta.id;
      }, [bytes, String(bring)]);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(([b, f]) => { eval(f)(b); }, [bytes, String(bring)]);
      await q.evaluate((i) => openPage(i), id);
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open);
      // The Highlights button stays for a PDF's printed pages.
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerMarks").hidden), false);
      await q.evaluate(() => { const d = document.getElementById("readerFrame").contentDocument; d.defaultView.scrollTo(0, d.querySelector("img[data-page='2']").getBoundingClientRect().top + d.defaultView.scrollY); });
      await until(q, () => !!document.getElementById("readerFrame").contentDocument.querySelector(".co-tl[data-page='2'] span"));
      // Select "harbour lights" among the page's words.
      const picked = await q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument;
        const layer = d.querySelector(".co-tl[data-page='2']");
        const walk = d.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
        const nodes = [];
        let text = "";
        for (let t = walk.nextNode(); t; t = walk.nextNode()) { nodes.push([t, text.length]); text += t.data; }
        const at = text.indexOf("harbour"), end = text.indexOf("lights") + "lights".length;
        if (at < 0 || end < at) return text;
        const point = (off) => { for (const [t, n] of nodes) if (off <= n + t.length) return [t, off - n]; return null; };
        const r = d.createRange();
        r.setStart(...point(at));
        r.setEnd(...point(end));
        const sel = d.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
        return null;
      });
      assert.strictEqual(picked, null, "the page's words: " + picked);
      await q.locator(".read-here .sel-mark:not([hidden])").click();
      await until(q, () => (state.open.marks || []).length === 1);
      const kept = await q.evaluate(() => state.open.marks[0]);
      assert.strictEqual(kept.page, 2);
      assert.strictEqual(kept.endPage, 2);
      assert.strictEqual(kept.text, "harbour lights");
      assert.ok(kept.rects.length >= 1 && kept.rects.every((r) => r[0] === 2 && r.slice(1).every((v) => v >= 0 && v <= 1)), JSON.stringify(kept.rects));
      await until(q, () => !!document.getElementById("readerFrame").contentDocument.querySelector(".co-tl[data-page='2'] mark.co-pm"));
      // In the clip's Highlights and the Highlights place, as any other.
      await q.evaluate(() => document.getElementById("readerMarks").click());
      await q.locator("#readingSheet .mark-quote", { hasText: "harbour lights" }).waitFor();
      await q.goBack();
      await q.locator("#readingSheet").waitFor({ state: "hidden" });
      const stored = await q.evaluate(async (i) => (await window.Waypage.store.readIndex()).find((p) => p.id === i).marks, id);
      assert.strictEqual(stored.length, 1);
      assert.strictEqual(stored[0].page, 2);
      // It survives a backup's clean-up of the clip.
      assert.strictEqual(await q.evaluate(() => window.Waypage.backup.cleanMarks(state.open.marks)[0].page), 2);
      // Show as text finds it by its words.
      await q.evaluate(() => { const p = state.open; p.view = "text"; return window.Waypage.store.writeIndex(state.pages); });
      await q.evaluate(() => back());
      await q.evaluate((i) => openPage(i), id);
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open && !document.getElementById("readerFrame").contentDocument.querySelector(".co-printed"));
      await until(q, () => !!document.getElementById("readerFrame").contentDocument.querySelector("mark.co-mark"));
      assert.strictEqual(await q.evaluate(() => [...document.getElementById("readerFrame").contentDocument.querySelectorAll("mark.co-mark")].map((m) => m.textContent).join("")), "harbour lights");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    // ---- A note's PDF pages have their words (2026-12) ----
    // A note made from a PDF of `pages` (HTML each), open in the reader with
    // Draw off; `box(n, words)` is where the words were on page n when the PDF
    // was made, in fractions of the page: what a highlight has to cover.
    const wordNote = async (pages, { touch = false, dir = "ltr", width = 390 } = {}) => {
      const maker = await browser.newPage({ viewport: { width: 794, height: 1123 } });
      await maker.setContent('<html dir="' + dir + '"><style>@page{size:A4;margin:0} body{margin:0} div{box-sizing:border-box;width:794px;height:1122px;padding:60px;font:24px/1.5 serif;overflow:hidden;break-after:page}</style>' + pages.map((h) => "<div>" + h + "</div>").join("") + "</html>");
      const box = (n, words) => maker.evaluate(([n, words]) => {
        const d = document.querySelectorAll("div")[n - 1], o = d.getBoundingClientRect(), w = document.createTreeWalker(d, 4);
        for (let t = w.nextNode(); t; t = w.nextNode()) {
          const i = t.data.indexOf(words);
          if (i < 0) continue;
          const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + words.length);
          const b = r.getBoundingClientRect();
          return { x: (b.left - o.left) / 794, r: (b.right - o.left) / 794, y: (b.top - o.top) / 1123, b: (b.bottom - o.top) / 1123 };
        }
      }, [n, words]);
      const bytes = [...await maker.pdf({ format: "A4", printBackground: true })];
      const ctx = await browser.newContext({ viewport: { width, height: 844 }, ...(touch ? { isMobile: true, hasTouch: true } : {}), serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => { if (!/sandboxed and lacks the 'allow-same-origin'/.test(String(e))) q.errors.push(String(e)); });
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await q.evaluate(async (b) => {
        const meta = await C.notes.fromPdf({ title: "Harbour" }, new File([new Uint8Array(b)], "harbour.pdf", { type: "application/pdf" }));
        state.pages.unshift(meta);
        await C.store.writeIndex(state.pages);
        openPage(meta.id);
      }, bytes);
      await until(q, () => !!state.open && !!C.reader.frameDoc && !!C.reader.frameDoc.querySelector(".co-tl[data-page='1'] span"), null, 20000);
      await q.waitForTimeout(500);
      await q.evaluate(() => inkSet(false));
      return { q, box, done: async () => { assert.deepStrictEqual(q.errors, [], q.errors.join(" | ")); await maker.close(); await ctx.close(); } };
    };
    const selectWords = (q, n, words) => q.evaluate(([n, words]) => {
      const d = C.reader.frameDoc, walk = d.createTreeWalker(d.querySelector(".co-tl[data-page='" + n + "']"), 4), nodes = [];
      let text = "";
      for (let t = walk.nextNode(); t; t = walk.nextNode()) { nodes.push([t, text.length]); text += t.data; }
      const at = text.indexOf(words);
      if (at < 0) throw new Error("not on the page: " + text);
      const point = (off) => { for (const [t, k] of nodes) if (off <= k + t.length) return [t, off - k]; };
      const r = d.createRange(); r.setStart(...point(at)); r.setEnd(...point(at + words.length));
      const sel = d.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }, [n, words]);
    const markWords = async (q, n, words) => {
      const had = await q.evaluate(() => (state.open.marks || []).length);
      await selectWords(q, n, words);
      await q.locator(".read-here .sel-mark:not([hidden])").click();
      await until(q, (k) => (state.open.marks || []).length === k + 1, had);
      // The bar stays away for a moment after a highlight.
      await q.waitForTimeout(800);
    };
    const marksNow = (q) => q.evaluate(() => (state.open.marks || []).map((m) => m.page + (m.endPage > m.page ? "-" + m.endPage : "") + ":" + m.text));
    const pageSpot = (q, n, x, y) => q.evaluate(([n, x, y]) => { const r = C.reader.frameDoc.querySelector("img[data-page='" + n + "']").getBoundingClientRect(), f = document.getElementById("readerFrame").getBoundingClientRect(); return [f.left + r.left + r.width * x, f.top + r.top + r.height * y]; }, [n, x, y]);
    const strokes = (q) => q.evaluate(() => C.ink.strokes(1).length);
    const chosen = (q) => q.evaluate(() => String(C.reader.frameDoc.getSelection()));
    const HARBOUR = "<p>We watched the marmalade harbour lights come on, a slow and quiet evening by the jetty.</p>";

    await test("a note's PDF page has its words with Draw off: selected, highlighted right over them, listed and gone to, in Hebrew too (2026-12)", async () => {
      for (const [dir, page1, words] of [["ltr", HARBOUR, "marmalade harbour lights"], ["rtl", "<p>ראינו את אורות הנמל נדלקים לאט, ערב שקט על המזח ליד הסירות.</p>", "אורות הנמל נדלקים"]]) {
        const { q, box, done } = await wordNote([page1, "<p>Second page.</p>"], { dir });
        await selectWords(q, 1, words);
        await q.locator(".read-here:not([hidden])").waitFor();
        assert.deepStrictEqual(await q.evaluate(() => ["mark", "copy", "share", "search"].map((k) => document.querySelector(".read-here .sel-" + k).hidden)), [false, false, false, false]);
        await q.locator(".read-here .sel-mark").click();
        await until(q, () => !!C.reader.frameDoc.querySelector(".co-pm"));
        assert.deepStrictEqual(await marksNow(q), ["1:" + words]);
        const want = await box(1, words), [, x, y, w, h] = await q.evaluate(() => state.open.marks[0].rects[0]);
        assert.ok(Math.abs(x - want.x) < 0.006 && Math.abs(x + w - want.r) < 0.006, dir + " across: " + JSON.stringify([x, x + w, want]));
        // The letters' own box: 24 px type, its line 1.5 as tall.
        assert.ok(y > want.y - 0.004 && y + h > want.b - 0.004 && y + h < want.b + 0.006, dir + " down: " + JSON.stringify([y, y + h, want]));
        await q.evaluate(() => document.getElementById("readerMarks").click());
        await q.locator("#readingSheet .mark-quote", { hasText: words }).waitFor();
        await q.evaluate(() => C.reader.frameDoc.defaultView.scrollTo(0, 9999));
        await q.locator("#readingSheet .mark-row").click();
        await until(q, () => { const m = C.reader.frameDoc.querySelector(".co-pm"); if (!m) return false; const r = m.getBoundingClientRect(); return r.top >= 0 && r.bottom < 800; });
        await done();
      }
    });

    await test("Draw on over a note's words: a mouse, a finger and a pen draw and select nothing; Draw off gives the words back (2026-12)", async () => {
      const { q, done } = await wordNote([HARBOUR.repeat(6), "<p>Second page.</p>"], { touch: true });
      const cdp = await q.context().newCDPSession(q);
      await markWords(q, 1, "harbour lights");
      // Words still chosen as Draw comes on: the bar goes, and a stroke isn't a selection.
      await selectWords(q, 1, "marmalade");
      await q.locator(".read-here:not([hidden])").waitFor();
      await q.evaluate(() => { inkSet(true); C.ink.setting({ finger: true, tool: "pen" }); });
      assert.ok(await q.evaluate(() => document.querySelector(".read-here").hidden), "no selection bar over Draw's");
      await q.evaluate(() => C.reader.clearSelection());
      const from = await pageSpot(q, 1, 0.15, 0.1), to = await pageSpot(q, 1, 0.8, 0.12);
      const at = (i) => [from[0] + (to[0] - from[0]) * i / 12, from[1] + (to[1] - from[1]) * i / 12];
      await q.mouse.move(...from); await q.mouse.down();
      for (let i = 1; i <= 12; i++) await q.mouse.move(...at(i));
      await q.mouse.up();
      await until(q, () => C.ink.strokes(1).length === 1);
      const touch = async (hold) => {
        const p = (i) => [{ x: at(i)[0], y: at(i)[1] }];
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: p(0) });
        if (hold) await q.waitForTimeout(900);
        for (let i = 1; i <= 12; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: p(i) });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await q.waitForTimeout(150);
      };
      await touch(false);
      assert.strictEqual(await strokes(q), 2, "a finger draws with Finger on");
      const pen = async () => {
        const send = (type, i, buttons) => cdp.send("Input.dispatchMouseEvent", { type, x: at(i)[0], y: at(i)[1], button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1, pointerType: "pen", force: 0.5 });
        await send("mouseMoved", 0, 0); await send("mousePressed", 0, 1);
        for (let i = 1; i <= 12; i++) await send("mouseMoved", i, 1);
        await send("mouseReleased", 12, 0);
        await q.waitForTimeout(150);
      };
      await pen();
      assert.strictEqual(await strokes(q), 3, "a pen draws");
      // Pen only: a finger, held or not, neither draws nor chooses words.
      await q.evaluate(() => C.ink.setting({ finger: false }));
      await touch(true);
      assert.strictEqual(await strokes(q), 3, "a finger doesn't draw with Finger off");
      await q.evaluate(() => C.reader.frameDoc.defaultView.scrollTo(0, 0));
      await pen();
      assert.strictEqual(await strokes(q), 4, "the pen does");
      assert.strictEqual(await chosen(q), "", "nothing was selected");
      assert.deepStrictEqual(await marksNow(q), ["1:harbour lights"], "the highlight is as it was");
      // Draw off: a finger held on a word chooses it, and no stroke comes of it.
      await q.evaluate(() => inkSet(false));
      const word = await q.evaluate(() => { const s = [...C.reader.frameDoc.querySelectorAll(".co-tl[data-page='1'] span")].find((x) => x.textContent.includes("marmalade")), i = s.textContent.indexOf("marmalade"), g = C.reader.frameDoc.createRange(); g.setStart(s.firstChild, i); g.setEnd(s.firstChild, i + 9); const r = g.getBoundingClientRect(), f = document.getElementById("readerFrame").getBoundingClientRect(); return { x: f.left + r.left + r.width * 0.4, y: f.top + r.top + r.height / 2 }; });
      // Headless Chromium has no hold-to-select for a finger, on any page, so
      // that is for a phone to show: here the touch reaches the words with
      // nothing stopping it, and a double click chooses one.
      await q.evaluate(() => { window.stopped = []; for (const k of ["touchstart", "touchend", "contextmenu"]) C.reader.frameDoc.defaultView.addEventListener(k, (e) => stopped.push(k + " " + !!e.target.closest(".co-tl") + " " + e.defaultPrevented)); });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [word] });
      await q.waitForTimeout(700);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      assert.deepStrictEqual((await q.evaluate(() => stopped)).filter((x) => /^touch/.test(x)), ["touchstart true false", "touchend true false"]);
      assert.ok(!(await q.evaluate(() => stopped)).some((x) => /contextmenu.* true$/.test(x)), "the hold isn't stopped");
      await q.mouse.dblclick(word.x, word.y);
      await until(q, () => /^\w+\s*$/.test(String(C.reader.frameDoc.getSelection())));
      await q.locator(".read-here:not([hidden])").waitFor();
      assert.strictEqual(await strokes(q), 4, "selecting draws nothing");
      await done();
    });

    await test("a comment bubble over a note's words is still held and moved, with no words selected (2026-12)", async () => {
      const { q, done } = await wordNote([HARBOUR.repeat(8)], { touch: true });
      const cdp = await q.context().newCDPSession(q);
      await q.evaluate(() => { inkSet(true); C.ink.addNote(); });
      await until(q, () => C.ink.strokes(1).some((s) => s.t === "n"));
      await q.evaluate(() => { inkSet(false); C.reader.frameDoc.defaultView.scrollTo(0, 0); });
      await q.waitForTimeout(300);
      const was = await q.evaluate(() => { const s = C.ink.strokes(1).find((x) => x.t === "n"); return [s.x, s.y]; });
      const b = await q.evaluate(() => { const r = C.reader.frameDoc.querySelector(".co-ink .note").getBoundingClientRect(), f = document.getElementById("readerFrame").getBoundingClientRect(); return { x: f.left + r.left + r.width / 2, y: f.top + r.top + r.height / 2 }; });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [b] });
      await q.waitForTimeout(700);
      for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: b.x - i * 8, y: b.y - i * 8 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await q.waitForTimeout(300);
      const now = await q.evaluate(() => { const s = C.ink.strokes(1).find((x) => x.t === "n"); return [s.x, s.y]; });
      assert.ok(now[0] < was[0] - 0.05 && now[1] < was[1] - 0.05, "it moved: " + was + " -> " + now);
      assert.strictEqual(await chosen(q), "");
      await done();
    });

    await test("Page view takes a note's highlights along: moved, pasted, made paper, deleted and undone, and one over two pages (2026-12)", async () => {
      const { q, done } = await wordNote(["<p>Alpha words here.</p>", "<p>Bravo words here.</p>", "<p>Charlie words here.</p>"]);
      await markWords(q, 1, "Alpha words");
      await q.evaluate(() => C.reader.toPrinted(2));
      await until(q, () => !!C.reader.frameDoc.querySelector(".co-tl[data-page='2'] span"));
      await markWords(q, 2, "Bravo");
      await q.evaluate(() => openPageView());
      // A press held on the sheet, and the click that ends it.
      const select = (n) => q.evaluate((n) => { const b = document.querySelector('.pv-sheet[data-n="' + n + '"]'); for (const k of ["contextmenu", "click"]) b.dispatchEvent(new MouseEvent(k, { bubbles: true, cancelable: true })); }, n);
      const tool = (name) => q.click('.pv-tool:has-text("' + name + '")');
      const are = async (list, why) => { await until(q, (l) => JSON.stringify((state.open.marks || []).map((m) => m.page + ":" + m.text)) === l, JSON.stringify(list)).catch(() => {}); assert.deepStrictEqual(await marksNow(q), list, why); };
      const idle = () => q.waitForTimeout(500);
      await select(1); await tool("Move");
      await q.click(".pv-item:nth-child(3) .pv-spot");
      await are(["1:Bravo", "3:Alpha words"], "moved"); await idle();
      // The words went too: the first sheet's layer is the page now there.
      await until(q, () => /Bravo/.test((C.reader.frameDoc.querySelector(".co-tl[data-page='1']") || {}).textContent || ""));
      await q.click(".pv-undo");
      await are(["1:Alpha words", "2:Bravo"], "move undone"); await idle();
      await select(2); await tool("Delete");
      await are(["1:Alpha words"], "deleted"); await idle();
      await q.click(".pv-undo");
      await are(["1:Alpha words", "2:Bravo"], "delete undone"); await idle();
      await select(1); await tool("Copy");
      if (!await q.locator('.pv-tool:has-text("Paste")').count()) await select(1);
      await tool("Paste");
      await are(["1:Alpha words", "2:Alpha words", "3:Bravo"], "pasted"); await idle();
      assert.strictEqual(await q.evaluate(() => new Set(state.open.marks.map((m) => m.id)).size), 3, "an id each");
      await q.click(".pv-undo");
      await are(["1:Alpha words", "2:Bravo"], "paste undone"); await idle();
      await select(1); await tool("Background");
      await q.click('.pv-bar .pv-choice:nth-child(2)');
      await are(["2:Bravo"], "made paper"); await idle();
      await q.click(".pv-undo");
      await are(["1:Alpha words", "2:Bravo"], "paper undone"); await idle();
      // One highlight over two pages, which are then parted.
      await q.evaluate(async () => {
        const a = await C.files.pagePlain(1), b = await C.files.pagePlain(2);
        state.open.marks = [{ id: "both1", page: 1, start: a.indexOf("words"), endPage: 2, end: b.indexOf("Bravo") + 5, rects: [], text: "words here. Bravo", note: "mine", at: 1 }];
      });
      await select(1); await tool("Move");
      await q.click(".pv-item:nth-child(3) .pv-spot");
      await are(["1:Bravo", "3:words here."], "parted");
      assert.deepStrictEqual(await q.evaluate(() => state.open.marks.filter((m) => m.note).map((m) => m.text)), ["words here."], "its note is on one");
      const kept = await q.evaluate(async () => (await C.store.readIndex()).find((p) => p.id === state.open.id).marks.length);
      assert.strictEqual(kept, 2, "and kept");
      await done();
    });

    await test("a note's highlight left behind by an older version's Page view is found again by its words, or not painted (2026-12)", async () => {
      const { q, done } = await wordNote(["<p>Alpha words here.</p>", "<p>Bravo words here.</p>", "<p>Charlie words here.</p>"]);
      await markWords(q, 1, "Alpha words");
      // What an older version does: the sheets move, the highlights don't.
      const id = await q.evaluate(async () => {
        const p = state.open;
        p.marks.push({ id: "gone1", page: 2, start: 0, endPage: 2, end: 9, rects: [[2, 0.1, 0.1, 0.2, 0.02]], text: "Not in it", at: 1 });
        await C.store.writeIndex(state.pages);
        await C.store.writeNote(p.id, { v: 1, sheets: [{ bg: "pdf", n: 2 }, { bg: "pdf", n: 3 }, { bg: "pdf", n: 1 }] });
        await back();
        return p.id;
      });
      await until(q, () => !state.open);
      await q.evaluate((id) => openPage(id), id);
      await until(q, () => !!state.open && (state.open.marks || []).some((m) => m.page === 3 && m.text === "Alpha words"), null, 15000);
      assert.deepStrictEqual((await marksNow(q)).sort(), ["2:Not in it", "3:Alpha words"], "the lost one is kept");
      assert.strictEqual(await q.evaluate(() => C.reader.frameDoc.querySelectorAll('.co-pm[data-mark="gone1"]').length), 0, "but not painted on words that aren't its own");
      await done();
    });

    await test("Find in this note goes over every page, and the library's search finds a note by its words (2026-12)", async () => {
      const { q, done } = await wordNote(["<p>The Marmalade pot.</p>", "<p>x</p>", "<p>x</p>", "<p>x</p>", "<p>x</p>", "<p>x</p>", "<p>x</p>", "<p>x</p>", "<p>More marmalade at last.</p>"]);
      await q.click("#readerMore");
      await q.locator(".row", { hasText: "Find in this note" }).click();
      await q.locator("#findBar:not([hidden])").waitFor();
      await q.fill("#findInput", "marmalade");
      await until(q, () => document.getElementById("findCount").textContent === "1 of 2");
      const seen = () => q.evaluate(() => { const b = C.reader.frameDoc.querySelector(".co-fp.co-here"); if (!b) return null; const r = b.getBoundingClientRect(); return [Number(b.closest(".co-tl").dataset.page), r.top > 0 && r.bottom < 844, r.width > 5]; });
      assert.deepStrictEqual(await seen(), [1, true, true]);
      await q.click("#findNext");
      await until(q, () => { const b = C.reader.frameDoc.querySelector(".co-fp.co-here"); return !!b && b.closest(".co-tl").dataset.page === "9"; });
      assert.deepStrictEqual(await seen(), [9, true, true], "the last page, drawn only now");
      await q.fill("#findInput", "zebra");
      await until(q, () => document.getElementById("findCount").textContent === "None");
      assert.strictEqual(await q.evaluate(() => C.reader.frameDoc.querySelectorAll(".co-fp").length), 0);
      await q.click("#findDone");
      await until(q, () => !!state.open.worded, null, 15000);
      await q.evaluate(() => back());
      await until(q, () => !state.open);
      await q.fill("#librarySearch", "marmalade last");
      await until(q, () => [...document.querySelectorAll("#library .page-card")].some((c) => /Harbour/.test(c.textContent) && /marmalade/i.test(c.textContent)));
      await q.fill("#librarySearch", "zebra");
      await until(q, () => !document.querySelector("#library .page-card"));
      await done();
    });

    await test("Save as PDF keeps the words of a note's PDF pages, and a note made from a book has the book's words (2026-12)", async () => {
      const { q, done } = await wordNote([HARBOUR, "<p dir='rtl'>הרכבת יוצאת ב-10 בערב מרציף 24.</p>", "<p>Third.</p>"]);
      const read = await q.evaluate(async () => {
        const words = async (blob) => { const d = await C.pdf.open(blob), out = []; for (let n = 1; n <= d.count; n++) out.push(await d.text(n)); d.close(); return out; };
        const src = []; for (let n = 1; n <= 3; n++) src.push(await C.files.heldPdf().text(n));
        const { blob } = await C.notes.toPdf(state.open, C.files.heldPdf(), C.ink.strokes);
        const part = await C.notes.toPdf(state.open, C.files.heldPdf(), C.ink.strokes, null, null, [1]);
        const root = document.createElement("div");
        root.innerHTML = "<h1>The book</h1><p>Chapter words to keep.</p><p>הרכבת יוצאת ב-10 בערב.</p>";
        const book = await C.notes.layout(root, false, async () => null, null, "The book");
        await C.files.closeHeld();
        return { src, all: await words(blob), part: await words(part.blob), book: await words(book) };
      });
      const said = (items) => items.map((i) => i.s).join("").replace(/\s+/g, " ").trim();
      const flat = (items) => said(items).replace(/\s/g, "");
      assert.ok(said(read.src[0]).includes("marmalade harbour lights"));
      assert.strictEqual(flat(read.all[0]), flat(read.src[0]));
      assert.ok(/10/.test(flat(read.src[1])) && /24/.test(flat(read.src[1])), flat(read.src[1]));
      assert.ok(/ב-10בערבמרציף24/.test(flat(read.all[1])), "Hebrew with numbers in it: " + flat(read.all[1]));
      const a = read.src[0][0], b = read.all[0][0];
      assert.ok(Math.abs(a.x - b.x) < 0.003 && Math.abs(a.y + a.h - b.y - b.h) < 0.003 && Math.abs(a.w - b.w) < 0.01, "where it was: " + JSON.stringify([a, b]));
      assert.strictEqual(read.part.length, 1);
      assert.ok(said(read.part[0]).includes("harbour"));
      assert.ok(/The book/.test(said(read.book[0])) && /Chapter words to keep\./.test(said(read.book[0])), said(read.book[0]));
      assert.ok(/ב-10בערב/.test(flat(read.book[0])), flat(read.book[0]));
      await done();
    });

    await test("a linked PDF is made into a note to draw on with a pen, kept, undone, and saved as a PDF (1.56.0, 2.0.0)", async () => {
      const maker = await browser.newPage();
      let html = "<style>@page{size:A4;margin:0} div{padding:60px;font:24px sans-serif;page-break-after:always}</style>";
      for (let i = 1; i <= 3; i++) html += "<div><p>Page " + i + " opens here.</p><p>Nothing much happens on this page, and the margins are wide enough to write in.</p></div>";
      await maker.setContent(html);
      const bytes = [...await maker.pdf({ format: "A4" })];
      await maker.close();
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => { if (!/sandboxed and lacks the 'allow-same-origin'/.test(String(e))) q.errors.push(String(e)); });
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      const bring = (b) => {
        const file = new File([new Uint8Array(b)], "sketch.pdf", { type: "application/pdf" });
        window.Waypage.platform.files.blob = async () => file;
        return file;
      };
      const id = await q.evaluate(async ([b, f]) => {
        const file = eval(f)(b);
        const meta = await window.Waypage.files.bring(file, "pdf", { has: () => false, link: "content://docs/sketch.pdf" });
        await window.Waypage.store.writeIndex([meta, ...await window.Waypage.store.readIndex()]);
        return meta.id;
      }, [bytes, String(bring)]);
      let target = id;
      const open = async () => {
        await q.reload();
        await q.waitForSelector("#saveUrl");
        await q.evaluate(([b, f]) => { eval(f)(b); }, [bytes, String(bring)]);
        await q.evaluate((i) => openPage(i), target);
        await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open);
      };
      await open();
      // The reader bar's pen is only on notes (2026-11): a PDF is drawn on
      // from Highlights, and ⋯ makes a note of it.
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerInk").hidden), true, "no pen button on a PDF");
      await q.evaluate(() => makeNoteFrom(state.open));
      await until(q, () => !!state.open && !!state.open.note && !!document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-on='1'][data-page='1']"), null, 20000);
      const noteId = await q.evaluate(() => state.open.id);
      target = noteId;
      assert.ok(await q.evaluate(() => state.open.note.from), "the note says which PDF it was made from");
      assert.strictEqual(await q.evaluate(() => state.open.title), "sketch", "named as the PDF is");
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerInk").getAttribute("aria-pressed")), "true");
      await until(q, () => !document.querySelector(".ink-bar").hidden);
      // The bar: no step row. Size opens a scale of five, and the pen has a style menu of four.
      assert.strictEqual(await q.locator(".ink-bar .ink-test, .ink-bar [data-act='testdone']").count(), 0);
      // Hide tools tucks the bar into a round button, Draw stays on, and the choice is kept (2026-11).
      await q.locator(".ink-tab").click();
      await until(q, () => document.querySelector(".ink-bar").hidden && !document.querySelector(".ink-mini").hidden && document.querySelector(".ink-tab").hidden);
      assert.strictEqual(await q.evaluate(() => window.Waypage.ink.on), true, "Draw stays on while the bar is small");
      assert.strictEqual(await q.evaluate(() => JSON.parse(localStorage.getItem("waypage.ink")).small), true);
      // A pen, clear in the middle, and a small dot in the colour at its corner (not a disc over it).
      const looks = await q.evaluate(() => { const b = document.querySelector(".ink-mini"), sv = b.querySelector("svg"), d = b.querySelector(".ink-dot"); return { pen: sv ? sv.getBoundingClientRect().width : 0, dot: d ? d.getBoundingClientRect().width : 0 }; });
      assert.ok(looks.pen >= 16, "the round button shows a pen");
      assert.strictEqual(Math.round(looks.dot), 8, "the colour dot is small, not over the pen");
      // The button is 35 px, and a drag moves it: it snaps to the nearer side and the bar stays tucked away.
      assert.strictEqual(await q.evaluate(() => Math.round(document.querySelector(".ink-mini").getBoundingClientRect().width)), 35);
      const mini = await q.evaluate(() => { const r = document.querySelector(".ink-mini").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      const strokes = await q.evaluate(() => window.Waypage.ink.strokes(1).length);
      // A finger's drag, sent as the pointer events it makes.
      await q.evaluate(([x, y]) => {
        const btn = document.querySelector(".ink-mini"), id = 7;
        const ev = (type, px, py) => new PointerEvent(type, { pointerId: id, pointerType: "touch", isPrimary: true, bubbles: true, clientX: px, clientY: py, button: 0 });
        btn.dispatchEvent(ev("pointerdown", x, y));
        for (let i = 1; i <= 8; i++) window.dispatchEvent(ev("pointermove", x - i * 40, y - i * 25));
        window.dispatchEvent(ev("pointerup", x - 320, y - 200));
      }, [mini.x, mini.y]);
      await until(q, () => !document.querySelector(".ink-mini").classList.contains("snapping") && document.querySelector(".ink-mini").getBoundingClientRect().left < 40);
      assert.strictEqual(await q.evaluate(() => JSON.parse(localStorage.getItem("waypage.inkMini")).side), "left");
      assert.strictEqual(await q.evaluate(() => document.querySelector(".ink-bar").hidden), true, "a drag is not a tap");
      assert.strictEqual(await q.evaluate(() => window.Waypage.ink.strokes(1).length), strokes, "a drag adds no stroke");
      await q.locator(".ink-mini").click();
      await until(q, () => !document.querySelector(".ink-bar").hidden && document.querySelector(".ink-mini").hidden);
      assert.strictEqual(await q.evaluate(() => JSON.parse(localStorage.getItem("waypage.ink")).small || false), false);
      await q.locator('.ink-bar [data-act="size"]').click();
      await q.locator(".ink-pop-sizes").waitFor();
      assert.strictEqual(await q.locator(".ink-pop-sizes button").count(), 5);
      assert.deepStrictEqual(await q.locator(".ink-pop-sizes .ink-pop-n").allInnerTexts(), ["1", "2", "3", "4", "5"]);
      assert.strictEqual(await q.locator('.ink-pop-sizes [aria-checked="true"]').count(), 1);
      // Where it settles: it grows out of its button, and the bar rises from the bottom.
      await until(q, () => ![".ink-pop-sizes", ".ink-bar"].some((s) => document.querySelector(s).getAnimations().length));
      const onScreen = await q.evaluate(() => { const r = document.querySelector(".ink-pop-sizes").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= document.querySelector(".ink-bar").getBoundingClientRect().top; });
      assert.strictEqual(onScreen, true, "above its button, inside the screen");
      await q.locator(".ink-pop-sizes button").nth(4).click();
      await q.locator(".ink-pop-sizes").waitFor({ state: "detached" });
      assert.strictEqual(await q.evaluate(() => Waypage.ink.state().size), 4);
      await q.locator('.ink-bar [data-act="style"]').click();
      await q.locator(".ink-pop-styles").waitFor();
      assert.deepStrictEqual(await q.locator(".ink-pop-styles .ink-pop-name").allInnerTexts(), ["Ballpoint", "Marker", "Fountain pen", "Brush"]);
      assert.strictEqual(await q.locator(".ink-pop-styles svg path").count(), 4, "each shows a stroke in its style");
      // Only one menu at a time, and a tap elsewhere closes it.
      await q.locator('.ink-bar [data-act="size"]').click();
      await q.locator(".ink-pop-sizes").waitFor();
      await until(q, () => document.querySelectorAll(".ink-pop").length === 1);
      await q.mouse.click(4, 4);
      await q.locator(".ink-pop").waitFor({ state: "detached" });
      await q.locator('.ink-bar [data-act="style"]').click();
      await q.locator(".ink-pop-styles button", { hasText: "Fountain pen" }).click();
      await q.locator(".ink-pop-styles").waitFor({ state: "detached" });
      assert.strictEqual(await q.evaluate(() => Waypage.ink.state().style), "fountain");
      assert.ok(/Fountain pen/.test(await q.locator('.ink-bar [data-act="style"]').getAttribute("aria-label")));
      // What the pen writes with is kept on the stroke, at the size picked.
      await q.evaluate(() => {
        const svg = document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-page='1']"), r = svg.getBoundingClientRect();
        const pe = (name, f) => svg.dispatchEvent(new PointerEvent(name, { pointerType: "pen", pointerId: 51, isPrimary: true, bubbles: true, cancelable: true, buttons: name === "pointerup" ? 0 : 1, button: name === "pointerdown" ? 0 : -1, pressure: 0.5, clientX: r.left + r.width * f, clientY: r.top + r.width * 0.7 }));
        pe("pointerdown", 0.2); pe("pointermove", 0.4); pe("pointerup", 0.4);
      });
      assert.deepStrictEqual(await q.evaluate(() => { const s = Waypage.ink.strokes(1)[0]; return [s.y, s.w === Waypage.ink.SIZES.pen[4]]; }), ["fountain", true]);
      // The style only belongs to the pen, the size to both pen and highlighter.
      await q.locator('.ink-bar [data-act="tool:highlighter"]').click();
      assert.strictEqual(await q.locator('.ink-bar [data-act="style"]').count(), 0);
      assert.strictEqual(await q.locator('.ink-bar [data-act="size"]').count(), 1);
      await q.locator('.ink-bar [data-act="tool:eraser"]').click();
      assert.strictEqual(await q.locator('.ink-bar [data-act="style"], .ink-bar [data-act="size"]').count(), 0);
      await q.locator('.ink-bar [data-act="tool:pen"]').click();
      // [ and ] make it smaller or bigger; an old saved size (of three) keeps its place on the scale of five.
      await q.keyboard.press("[");
      assert.strictEqual(await q.evaluate(() => Waypage.ink.state().size), 3);
      await q.keyboard.press("]");
      await q.keyboard.press("]");
      assert.strictEqual(await q.evaluate(() => Waypage.ink.state().size), 4, "no further than the biggest");
      assert.deepStrictEqual(await q.evaluate(() => {
        const sizeOf = (saved) => { localStorage.setItem("waypage.ink", JSON.stringify(saved)); return inkPrefs().size; };
        return [sizeOf({ tool: "pen", size: 0 }), sizeOf({ tool: "pen", size: 1 }), sizeOf({ tool: "pen", size: 2 }), sizeOf({ v: 2, size: 1 }), sizeOf({ v: 2, size: 4 })];
      }), [0, 2, 4, 1, 4]);
      // Back to a ballpoint at the middle size for what follows, and what was drawn above taken off.
      await q.evaluate(() => { Waypage.ink.undo(); Waypage.ink.setting({ size: 1, style: "ball" }); });
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), 0);
      // A touch screen draws with the pen alone: a finger's stroke leaves nothing.
      const stroke = (type, pointerId, pts, pressure) => q.evaluate(([type, pointerId, pts, pressure]) => {
        const d = document.getElementById("readerFrame").contentDocument;
        const svg = d.querySelector(".co-ink[data-page='1']");
        const r = svg.getBoundingClientRect();
        const fire = (name, [fx, fy]) => svg.dispatchEvent(new PointerEvent(name, { pointerType: type, pointerId, isPrimary: true, bubbles: true, cancelable: true, buttons: name === "pointerup" ? 0 : 1, pressure, clientX: r.left + fx * r.width, clientY: r.top + fy * r.width }));
        fire("pointerdown", pts[0]);
        for (const p of pts.slice(1)) fire("pointermove", p);
        fire("pointerup", pts[pts.length - 1]);
      }, [type, pointerId, pts, pressure]);
      const line = [[0.2, 0.2], [0.3, 0.22], [0.4, 0.2], [0.5, 0.24], [0.6, 0.2]];
      await stroke("touch", 3, line, 0.5);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), 0, "a finger doesn't draw in pen only");
      await stroke("pen", 5, line, 0.7);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), 1);
      const d1 = await q.evaluate(() => document.getElementById("readerFrame").contentDocument.querySelector(".co-ink path.pen").getAttribute("d"));
      assert.ok(/^M[\d.]+ [\d.]+Q/.test(d1) && d1.endsWith("z"), d1.slice(0, 60));
      // The highlighter, in yellow, under the pen's.
      await q.locator('.ink-bar [data-act="tool:highlighter"]').click();
      await stroke("pen", 6, [[0.2, 0.3], [0.5, 0.3]], 0.5);
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-ink path.hl.c-yellow").length), 1);
      // The eraser takes the whole stroke it crosses; Undo brings it back, Redo takes it again.
      await q.locator('.ink-bar [data-act="tool:eraser"]').click();
      await stroke("pen", 7, [[0.4, 0.15], [0.4, 0.27]], 0.5);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).map((s) => s.t).join("")), "h");
      await q.locator('.ink-bar [data-act="undo"]').click();
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).length), 2);
      await q.locator('.ink-bar [data-act="redo"]').click();
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).length), 1);
      await q.locator('.ink-bar [data-act="undo"]').click();
      // The pen's side button (a right button, buttons 2) and its eraser end (buttons 32) erase
      // whatever the tool, and a pen's touch doesn't scroll the page whether or not it says "stylus".
      await q.locator('.ink-bar [data-act="tool:pen"]').click();
      const penAct = (pointerId, buttons, button, pts) => q.evaluate(([pointerId, buttons, button, pts]) => {
        const d = document.getElementById("readerFrame").contentDocument, svg = d.querySelector(".co-ink[data-page='1']"), r = svg.getBoundingClientRect();
        const fire = (name, [fx, fy], b) => svg.dispatchEvent(new PointerEvent(name, { pointerType: "pen", pointerId, isPrimary: true, bubbles: true, cancelable: true, button: name === "pointerdown" ? button : -1, buttons: name === "pointerup" ? 0 : b, pressure: 0.5, clientX: r.left + fx * r.width, clientY: r.top + fy * r.width }));
        fire("pointerdown", pts[0], buttons);
        for (const p of pts.slice(1)) fire("pointermove", p, buttons);
        fire("pointerup", pts[pts.length - 1], buttons);
      }, [pointerId, buttons, button, pts]);
      await penAct(11, 3, 2, [[0.4, 0.15], [0.4, 0.27]]);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).map((s) => s.t).join("")), "h", "the side button erases the pen's stroke");
      await q.locator('.ink-bar [data-act="undo"]').click();
      await penAct(12, 33, 5, [[0.4, 0.15], [0.4, 0.27]]);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).map((s) => s.t).join("")), "h", "the eraser end erases too");
      await q.locator('.ink-bar [data-act="undo"]').click();
      // Pressed after the pen touched down: what it drew is dropped and it erases from there.
      await q.evaluate(() => {
        const svg = document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-page='1']"), r = svg.getBoundingClientRect();
        const fire = (name, fx, fy, buttons) => svg.dispatchEvent(new PointerEvent(name, { pointerType: "pen", pointerId: 13, isPrimary: true, bubbles: true, cancelable: true, button: name === "pointerdown" ? 0 : -1, buttons, pressure: 0.5, clientX: r.left + fx * r.width, clientY: r.top + fy * r.width }));
        fire("pointerdown", 0.4, 0.1, 1); fire("pointermove", 0.4, 0.12, 1); fire("pointermove", 0.4, 0.2, 3); fire("pointermove", 0.4, 0.27, 3); fire("pointerup", 0.4, 0.27, 0);
      });
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).map((s) => s.t).join("")), "h", "the button pressed mid-stroke erases, and the stroke so far isn't kept");
      await q.locator('.ink-bar [data-act="undo"]').click();
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).length), 2);
      const touches = await q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument, svg = d.querySelector(".co-ink[data-page='1']"), r = svg.getBoundingClientRect();
        const down = (type, buttons) => svg.dispatchEvent(new PointerEvent("pointerdown", { pointerType: type, pointerId: 21, isPrimary: true, bubbles: true, cancelable: true, buttons, button: 0, clientX: r.left + 0.9 * r.width, clientY: r.top + 0.9 * r.width }));
        const start = () => { const ev = new TouchEvent("touchstart", { cancelable: true, bubbles: true }); svg.dispatchEvent(ev); return ev.defaultPrevented; };
        const up = (type) => svg.dispatchEvent(new PointerEvent("pointerup", { pointerType: type, pointerId: 21, isPrimary: true, bubbles: true, cancelable: true, buttons: 0, clientX: r.left + 0.9 * r.width, clientY: r.top + 0.9 * r.width }));
        down("pen", 33); const pen = start(); up("pen");
        down("touch", 1); const finger = start(); up("touch");
        return { pen, finger };
      });
      assert.strictEqual(touches.pen, true, "a pen's touch is kept from scrolling");
      assert.strictEqual(touches.finger, false, "a finger's still scrolls with Finger off");
      assert.strictEqual(await q.evaluate(() => { const d = document.getElementById("readerFrame").contentDocument; const e = new MouseEvent("contextmenu", { cancelable: true, bubbles: true }); d.querySelector(".co-ink[data-page='1']").dispatchEvent(e); return e.defaultPrevented; }), true, "no menu from the pen's button");
      // The phone's own word on the pen (the Pen plugin): the page can't tell a side button from a touch,
      // so with the button held a plain touch (buttons 1) erases, and while the pen is near nothing pans under it.
      assert.strictEqual(await q.evaluate(() => Waypage.platform.pen.available), false, "no Pen plugin in a browser");
      await q.evaluate(() => Waypage.ink.fromPhone({ near: true, down: false, button: false, eraser: false, tool: 2, buttons: 0 }));
      const calm = await q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument;
        return [d.documentElement.hasAttribute("data-co-pen-near"), getComputedStyleOf(d)];
        function getComputedStyleOf(d) { return d.defaultView.getComputedStyle(d.querySelector(".co-ink[data-page='1']")).touchAction; }
      });
      assert.deepStrictEqual(calm, [true, "none"], "a pen near: no pan under it");
      assert.strictEqual(await q.evaluate(() => { const d = document.getElementById("readerFrame").contentDocument; return [d.defaultView.getComputedStyle(d.body).touchAction, d.defaultView.getComputedStyle(d.querySelector(".co-ink[data-page='1']")).zIndex].join(" "); }), "none 2", "nothing pans anywhere in the page, and the layer is above the words'");
      // One UI sends the pen's hover exit just before its touch: that doesn't let the touch pan.
      await q.evaluate(() => Waypage.ink.fromPhone({ near: false }));
      const touchAction = () => q.evaluate(() => { const d = document.getElementById("readerFrame").contentDocument; return [d.documentElement.hasAttribute("data-co-pen-near"), d.defaultView.getComputedStyle(d.querySelector(".co-ink[data-page='1']")).touchAction]; });
      assert.deepStrictEqual(await touchAction(), [true, "none"], "a pen that has just left is still near, for the touch that follows");
      await q.waitForTimeout(1800);
      assert.deepStrictEqual(await touchAction(), [false, "auto"], "and a finger scrolls once it's gone");
      // The side button held and the pen dragged: One UI sends no touch, the Pen plugin sends "erase".
      assert.strictEqual(await q.evaluate(() => typeof Waypage.platform.pen.onErase), "function");
      await q.evaluate(() => {
        const svg = document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-page='1']"), r = svg.getBoundingClientRect();
        const at = (fx, fy) => [r.left + fx * r.width, r.top + fy * r.width];
        Waypage.ink.eraseFrom("down", ...at(0.4, 0.15)); Waypage.ink.eraseFrom("move", ...at(0.4, 0.27)); Waypage.ink.eraseFrom("up", ...at(0.4, 0.27));
      });
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).map((s) => s.t).join("")), "h", "the button-drag erases what it crosses");
      await q.locator('.ink-bar [data-act="undo"]').click();
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).length), 2, "and Undo brings it back");
      await q.evaluate(() => Waypage.ink.fromPhone({ near: true, down: false, button: true, eraser: true, tool: 2, buttons: 32 }));
      await penAct(14, 1, 0, [[0.4, 0.15], [0.4, 0.27]]);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).map((s) => s.t).join("")), "h", "the phone says a button's held: a plain touch erases");
      await q.evaluate(() => Waypage.ink.fromPhone({ near: true, down: false, button: false, eraser: false, tool: 2, buttons: 0 }));
      await q.locator('.ink-bar [data-act="undo"]').click();
      await q.evaluate(() => {
        const svg = document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-page='1']"), r = svg.getBoundingClientRect();
        const fire = (name, fx, fy) => svg.dispatchEvent(new PointerEvent(name, { pointerType: "pen", pointerId: 15, isPrimary: true, bubbles: true, cancelable: true, button: name === "pointerdown" ? 0 : -1, buttons: name === "pointerup" ? 0 : 1, pressure: 0.5, clientX: r.left + fx * r.width, clientY: r.top + fy * r.width }));
        fire("pointerdown", 0.4, 0.1); fire("pointermove", 0.4, 0.12);
        Waypage.ink.fromPhone({ near: true, down: true, button: true, eraser: true, tool: 2, buttons: 32 });
        fire("pointermove", 0.4, 0.2); fire("pointermove", 0.4, 0.27); fire("pointerup", 0.4, 0.27);
        Waypage.ink.fromPhone({ near: false });
      });
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).map((s) => s.t).join("")), "h", "pressed mid-stroke, by the phone's word, it erases");
      await q.locator('.ink-bar [data-act="undo"]').click();
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).length), 2);
      // A finger draws once Finger is on, but not beside a pen that's just been on the page.
      await q.locator('.ink-bar [data-act="finger"]').click();
      await q.waitForTimeout(1100);
      await q.evaluate(() => {
        const svg = document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-page='1']");
        svg.dispatchEvent(new PointerEvent("pointermove", { pointerType: "pen", pointerId: 30, isPrimary: true, bubbles: true, buttons: 0, clientX: 40, clientY: 400 }));
      });
      await stroke("touch", 8, [[0.2, 0.5], [0.4, 0.55]], 0);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), 2, "a hand beside the pen doesn't write");
      await q.waitForTimeout(1100);
      await stroke("touch", 9, [[0.2, 0.5], [0.4, 0.55]], 0);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), 3);
      // A finger's stroke cancelled (a palm, a gesture) is dropped.
      await q.waitForTimeout(1100);
      await q.evaluate(() => {
        const svg = document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-page='1']"), r = svg.getBoundingClientRect();
        const fire = (name, fx, fy) => svg.dispatchEvent(new PointerEvent(name, { pointerType: "touch", pointerId: 40, isPrimary: true, bubbles: true, cancelable: true, buttons: name === "pointercancel" ? 0 : 1, clientX: r.left + fx * r.width, clientY: r.top + fy * r.width }));
        fire("pointerdown", 0.6, 0.6); fire("pointermove", 0.7, 0.65); fire("pointercancel", 0.7, 0.65);
      });
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), 3, "a cancelled finger stroke leaves nothing");
      // The layer sits over its page whatever its size, in the page's own units.
      const fit = await q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument;
        const img = d.querySelector("img[data-page='1']"), svg = d.querySelector(".co-ink[data-page='1']");
        const a = img.getBoundingClientRect(), b = svg.getBoundingClientRect();
        return [Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.width - b.width), Math.abs(a.height - b.height), svg.getAttribute("viewBox")];
      });
      assert.ok(fit.slice(0, 4).every((v) => v < 1.5), JSON.stringify(fit));
      // The pen's side button pressed twice while it hovers (Android, the Pen plugin's word)
      // swaps the colour with the one used before it, and the bar shows it.
      await q.locator('.ink-bar [data-act="tool:pen"]').click();
      await q.locator('.ink-bar [data-act="color:ink"]').click();
      await q.locator('.ink-bar [data-act="color:red"]').click();
      const pressedDot = () => q.evaluate(() => [...document.querySelectorAll('.ink-bar [data-act^="color:"][aria-pressed="true"]')].map((b) => b.dataset.act).join());
      const pressTwice = () => q.evaluate(() => {
        const hover = { near: true, down: false, button: false, eraser: false, tool: 2, buttons: 0 }, press = { ...hover, button: true, eraser: true, buttons: 32 };
        for (const s of [hover, press, hover, press, hover]) Waypage.ink.fromPhone(s);
        Waypage.ink.fromPhone({ near: false });
      });
      assert.strictEqual(await pressedDot(), "color:red");
      await pressTwice();
      assert.strictEqual(await pressedDot(), "color:ink", "a double press brings the colour before back");
      assert.deepStrictEqual(await q.evaluate(() => { const o = JSON.parse(localStorage.getItem("waypage.ink")); return [o.colors.pen, o.prev.pen]; }), ["ink", "red"], "and it's kept, with the one before");
      await pressTwice();
      assert.strictEqual(await pressedDot(), "color:red", "again swaps back");
      await pressTwice();
      // Kept: on this device, beside the clip, and back when the clip is opened again.
      await q.waitForTimeout(1200);
      const saved = await q.evaluate((i) => Waypage.store.readInk(i), noteId);
      assert.strictEqual(saved.pages["1"].length, 3);
      await open();
      // The colour and the one before it come back with the app.
      await until(q, () => !!document.querySelector('.ink-bar [data-act^="color:"]'));
      assert.strictEqual(await pressedDot(), "color:ink");
      assert.strictEqual(await q.evaluate(() => Waypage.ink.state().prevColors.pen), "red");
      await pressTwice();
      assert.strictEqual(await pressedDot(), "color:red", "and still swap");
      await q.locator('.ink-bar [data-act="color:ink"]').click();
      await until(q, () => !!document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-page='1'] path"));
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-ink[data-page='1'] path").length), 3);
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerFrame").contentDocument.querySelector(".co-ink").dataset.on), "1", "a note opens with its pen ready");
      // Try your pen has a pad that says what the pen sends.
      await q.evaluate(() => openSheet("ink"));
      await q.locator("#readingSheet .ink-probe-pad").waitFor();
      assert.ok(/Page: nothing yet\nPhone: no pen reading here/.test(await q.locator("#readingSheet .ink-probe-out").innerText()));
      await q.goBack();
      await q.locator("#readingSheet").waitFor({ state: "hidden" });
      // Save as PDF has the PDF's pages with the strokes on them.
      const copy = await q.evaluate(async () => {
        const { blob } = await Waypage.notes.toPdf(state.open, Waypage.files.heldPdf(), Waypage.ink.strokes);
        const head = new TextDecoder("latin1").decode(new Uint8Array(await blob.slice(0, 5).arrayBuffer()));
        const again = await Waypage.pdf.open(blob);
        const pages = again.pages;
        again.close();
        return { head, pages, size: blob.size };
      });
      assert.strictEqual(copy.head, "%PDF-", JSON.stringify(copy));
      assert.strictEqual(copy.pages, 3, JSON.stringify(copy));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("Draw can select with a loop to cut, copy, paste and delete, add a picture, and change a colour with its own picker (1.57.0)", async () => {
      const maker = await browser.newPage();
      let html = "<style>@page{size:A4;margin:0} div{padding:60px;font:24px sans-serif;page-break-after:always}</style>";
      for (let i = 1; i <= 2; i++) html += "<div><p>Page " + i + " opens here.</p><p>Nothing much happens on this page.</p></div>";
      await maker.setContent(html);
      const bytes = [...await maker.pdf({ format: "A4" })];
      await maker.close();
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => { if (!/sandboxed and lacks the 'allow-same-origin'/.test(String(e))) q.errors.push(String(e)); });
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      const bring = (b) => {
        const file = new File([new Uint8Array(b)], "sketch.pdf", { type: "application/pdf" });
        window.Waypage.platform.files.blob = async () => file;
        return file;
      };
      const id = await q.evaluate(async ([b, f]) => {
        const file = eval(f)(b);
        const meta = await window.Waypage.files.bring(file, "pdf", { has: () => false, link: "content://docs/sketch.pdf" });
        await window.Waypage.store.writeIndex([meta, ...await window.Waypage.store.readIndex()]);
        return meta.id;
      }, [bytes, String(bring)]);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(([b, f]) => { eval(f)(b); }, [bytes, String(bring)]);
      await q.evaluate((i) => openPage(i), id);
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open);
      await q.evaluate(() => makeNoteFrom(state.open));
      await until(q, () => !!state.open && !!state.open.note && !!document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-on='1'][data-page='1']"), null, 20000);
      const noteId = await q.evaluate(() => state.open.id);
      await until(q, () => !document.querySelector(".ink-bar").hidden);
      await q.evaluate(() => Waypage.ink.setting({ finger: true }));
      // A pointer on page 1, as fractions of its width.
      const drag = (pts, type = "mouse") => q.evaluate(([pts, type]) => {
        const svg = document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-page='1']"), r = svg.getBoundingClientRect();
        const fire = (name, [fx, fy]) => svg.dispatchEvent(new PointerEvent(name, { pointerType: type, pointerId: 31, isPrimary: true, bubbles: true, cancelable: true, button: name === "pointerdown" ? 0 : -1, buttons: name === "pointerup" ? 0 : 1, pressure: 0.5, clientX: r.left + fx * r.width, clientY: r.top + fy * r.width }));
        fire("pointerdown", pts[0]);
        for (const p of pts.slice(1)) fire("pointermove", p);
        fire("pointerup", pts[pts.length - 1]);
      }, [pts, type]);
      // Two strokes, far apart.
      await drag([[0.2, 0.3], [0.3, 0.32], [0.4, 0.3]]);
      await drag([[0.2, 0.7], [0.3, 0.72], [0.4, 0.7]]);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), 2);
      // Select: a loop round the first takes only it, and Cut, Paste, Delete work on it.
      await q.locator('.ink-bar [data-act="tool:select"]').click();
      assert.strictEqual(await q.locator('.ink-bar [data-act="color:ink"]').count(), 0, "no colours for Select");
      assert.strictEqual(await q.locator('.ink-bar [data-act="cut"]').isDisabled(), true);
      await drag([[0.1, 0.2], [0.5, 0.2], [0.5, 0.4], [0.1, 0.4], [0.1, 0.2]]);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.state().selected), 1);
      assert.strictEqual(await q.evaluate(() => !!document.getElementById("readerFrame").contentDocument.querySelector(".co-ink .sel")), true, "the box is drawn");
      await q.locator('.ink-bar [data-act="copy"]').click();
      await q.locator('.ink-bar [data-act="paste"]').click();
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), 3, "paste adds a copy");
      assert.strictEqual(await q.evaluate(() => Waypage.ink.state().selected), 1, "the copy is taken");
      await q.locator('.ink-bar [data-act="cut"]').click();
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), 2);
      await q.locator('.ink-bar [data-act="undo"]').click();
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), 3, "Undo puts a cut back");
      // Dragging a selection moves it; Delete takes it.
      await drag([[0.1, 0.2], [0.5, 0.2], [0.5, 0.4], [0.1, 0.4], [0.1, 0.2]]);
      const x0 = await q.evaluate(() => Waypage.ink.strokes(1).find((s) => s.p[1] < 0.35).p[0]);
      await drag([[0.3, 0.31], [0.4, 0.31], [0.5, 0.31]]);
      const moved = await q.evaluate(() => Waypage.ink.strokes(1).filter((s) => s.p[1] < 0.35).map((s) => s.p[0]));
      assert.ok(moved.some((x) => Math.abs(x - x0 - 0.2) < 0.01), "the stroke moved 0.2 right: " + JSON.stringify([x0, moved]));
      await q.locator('.ink-bar [data-act="delete"]').click();
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()) < 3, true);
      // Add > Note: a comment bubble, written in its sheet, in a highlight's colour with tags that highlights share.
      const before = await q.evaluate(() => Waypage.ink.count());
      await q.locator('.ink-bar [data-act="add"]').click();
      await q.locator(".ink-pop button", { hasText: "Note" }).click();
      await q.locator(".mark-note-field").fill("Check the date");
      await q.locator(".mark-swatch").nth(2).click();
      await q.locator(".tag-input").fill("history");
      await q.locator(".tag-input").press("Enter");
      const note = await q.evaluate(() => Waypage.ink.notes()[0]);
      assert.deepStrictEqual([note.text, note.c, note.tags], ["Check the date", "blue", ["history"]]);
      assert.strictEqual(await q.evaluate(() => allMarkTags().includes("history")), true, "highlights offer a note's tags");
      await q.locator("button.row", { hasText: /^Done$/ }).click();
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-ink .note .bub.c-blue").length > 0), true, "the bubble is on the page");
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), before, "a bubble isn't counted as a drawing");
      // In Highlights it is the comment itself, in its colour with its tags, not a drawing.
      const listed = await q.evaluate(() => { const v = marksView(state.open); const r = v.querySelector(".note-item .mark-quote"); return { text: r && r.textContent, c: r && r.dataset.c, tags: v.querySelector(".note-item") && v.querySelector(".note-item").textContent.includes("#history") }; });
      assert.deepStrictEqual(listed, { text: "Check the date", c: "blue", tags: true });
      // The Highlights place lists it with the highlights, through the same colour, tag and word filters.
      const place = await q.evaluate(() => {
        const has = () => !!document.querySelector("#highlights .note-item .note-quote[data-c='blue']");
        const out = {};
        renderHighlights(); out.all = has();
        marksTags = ["history"]; renderHighlights(); out.tag = has();
        // (a colour nothing has is dropped when drawn, so the list is asked directly)
        marksTags = []; marksColors = ["pink"]; out.pink = marksShown().some((c) => c.notes.length);
        marksColors = []; marksQuery = "the date"; renderHighlights(); out.words = has();
        marksQuery = "nothing like it"; renderHighlights(); out.none = has();
        marksQuery = ""; renderHighlights();
        return out;
      });
      assert.deepStrictEqual(place, { all: true, tag: true, pink: false, words: true, none: false });
      // Moving it, with real touch (Chrome decides at touch-down whether a finger may scroll, and
      // ignores touch-action on SVG shapes: events fired at the node would pass either way).
      const bubbleAt = () => q.evaluate(() => { const fr = document.getElementById("readerFrame"), fb = fr.getBoundingClientRect(), g = fr.contentDocument.querySelector(".co-ink .note"), r = g.querySelector("circle.bub").getBoundingClientRect(), w = g.ownerSVGElement.getBoundingClientRect().width; return { x: fb.left + r.left + r.width / 2, y: fb.top + r.top + r.height / 2, w }; });
      // The sheet the bubble was written in has closed and gone, so nothing is over the page.
      await until(q, () => document.getElementById("menuSheet").hidden);
      const cdp = await ctx.newCDPSession(q);
      const touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
      const press = async (at, holdMs, dx) => {
        await touch("touchStart", at.x, at.y);
        await q.waitForTimeout(holdMs);
        for (let i = 1; i <= 8; i++) { await touch("touchMove", at.x + dx * i / 8, at.y + dx * i / 16); await q.waitForTimeout(16); }
        await touch("touchEnd");
        await q.waitForTimeout(350);
      };
      const xOf = () => q.evaluate((id) => Waypage.ink.strokes(1).find((s) => s.id === id).x, note.id);
      // With Select, a finger takes it and drags it in one go (Finger off).
      const fingerWas = await q.evaluate(() => Waypage.ink.state().finger);
      await q.evaluate(() => Waypage.ink.setting({ tool: "select", finger: false }));
      let x1 = await xOf(), at = await bubbleAt();
      await press(at, 50, at.w * 0.2);
      assert.ok(Math.abs((await xOf()) - x1 - 0.2) < 0.02, "Select drags it: " + [x1, await xOf()]);
      await q.locator('.ink-bar [data-act="undo"]').click();
      assert.ok(Math.abs((await xOf()) - x1) < 0.001, "Undo puts it back");
      // Held still, a finger that doesn't draw picks it up and carries it; no sheet opens.
      await q.evaluate(() => Waypage.ink.setting({ tool: "pen" }));
      x1 = await xOf(); at = await bubbleAt();
      await press(at, 700, at.w * 0.15);
      assert.ok(Math.abs((await xOf()) - x1 - 0.15) < 0.02, "a hold carries it: " + [x1, await xOf()]);
      assert.strictEqual(await q.locator(".mark-note-field:visible").count(), 0, "carrying doesn't open it");
      // A quick tap opens it.
      await q.evaluate(() => Waypage.ink.setOn(false));
      await q.waitForTimeout(300);
      // With Draw off a hold carries it too, and the page and clip stay as they were.
      const open0 = await q.evaluate(() => state.open.id);
      x1 = await xOf(); at = await bubbleAt();
      await press(at, 700, at.w * 0.1);
      assert.ok(Math.abs((await xOf()) - x1 - 0.1) < 0.02, "a hold carries it with Draw off: " + [x1, await xOf()]);
      assert.strictEqual(await q.evaluate(() => state.open.id), open0);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.state().selected), 0, "nothing is left taken");
      await press(await bubbleAt(), 60, 0);
      await q.locator(".mark-note-field:visible").waitFor();
      assert.strictEqual(await q.locator(".mark-note-field:visible").inputValue(), "Check the date");
      await q.locator("button.row:visible", { hasText: /^Done$/ }).click();
      await until(q, () => document.getElementById("menuSheet").hidden);
      await q.evaluate(() => Waypage.ink.setOn(true));
      await q.evaluate((f) => Waypage.ink.setting({ tool: "select", finger: f }), fingerWas);
      await q.evaluate((id) => Waypage.ink.removeNote(id), note.id);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), before, "taking the note off leaves the drawings as they were");
      // Add > Image puts a picture on the page, taken, kept and saved in a copy.
      const png = await q.evaluate(() => { const c = document.createElement("canvas"); c.width = 40; c.height = 20; const g = c.getContext("2d"); g.fillStyle = "#c33"; g.fillRect(0, 0, 40, 20); return c.toDataURL("image/png"); });
      await q.locator('.ink-bar [data-act="add"]').click();
      await q.locator(".ink-pop button", { hasText: "Image" }).waitFor();
      await q.evaluate(() => document.querySelector(".ink-pop").remove());
      await q.evaluate((u) => Waypage.ink.addImage(u, 0.5), png);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1).filter((s) => s.t === "i").length), 1);
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-ink image.pic[href^='data:image/png']").length), 1);
      // Save as PDF paints the picture onto its sheet: a red pixel where it was put.
      const copy = await q.evaluate(async () => {
        const { blob } = await Waypage.notes.toPdf(state.open, Waypage.files.heldPdf(), Waypage.ink.strokes);
        const head = new TextDecoder("latin1").decode(new Uint8Array(await blob.slice(0, 5).arrayBuffer()));
        const again = await Waypage.pdf.open(blob);
        const pages = again.pages;
        const jpeg = await again.draw(1, 600);
        again.close();
        const bm = await createImageBitmap(new Blob([jpeg], { type: "image/jpeg" }));
        const c = document.createElement("canvas");
        c.width = bm.width; c.height = bm.height;
        const g = c.getContext("2d");
        g.drawImage(bm, 0, 0);
        const it = Waypage.ink.strokes(1).find((x) => x.t === "i");
        const px = g.getImageData(Math.round((it.x + it.w / 2) * bm.width), Math.round((it.y + it.h / 2) * bm.width), 1, 1).data;
        return { head, pages, red: px[0] > 150 && px[1] < 110 && px[2] < 110 };
      });
      assert.deepStrictEqual(copy, { head: "%PDF-", pages: 2, red: true });
      await q.waitForTimeout(1200);
      const saved = await q.evaluate((i) => Waypage.store.readInk(i), noteId);
      const file = Object.values(saved.pages).flat().find((s) => s.t === "i").f;
      assert.ok(/^data:image\/png/.test(await q.evaluate(([i, f]) => Waypage.store.readInkImage(i, f), [noteId, file])), "the picture is kept beside the drawings");
      // Long press on a colour opens the colour sheet; a colour typed in is the pen's, Cancel changes nothing.
      await q.locator('.ink-bar [data-act="tool:pen"]').click();
      const swatch = q.locator('.ink-bar [data-slot="1"]');
      await swatch.dispatchEvent("contextmenu");
      await q.locator(".ink-color .ic-spectrum").waitFor();
      await q.locator(".ink-color .ic-field").first().fill("#44CBFF");
      assert.deepStrictEqual(await q.locator(".ink-color .ic-field").evaluateAll((l) => l.map((i) => i.value)), ["#44CBFF", "68", "203", "255"]);
      await q.locator(".ic-btn", { hasText: "Cancel" }).click();
      await q.locator(".ink-color").waitFor({ state: "detached" });
      assert.strictEqual(await q.evaluate(() => inkSlotsOf("pen")[1]), "red");
      await swatch.dispatchEvent("contextmenu");
      await q.locator(".ink-color .ic-field").first().fill("#44CBFF");
      await q.locator(".ic-btn", { hasText: "Done" }).click();
      await q.locator(".ink-color").waitFor({ state: "detached" });
      assert.deepStrictEqual(await q.evaluate(() => [inkSlotsOf("pen")[1], Waypage.ink.state().color]), ["#44cbff", "#44cbff"]);
      await drag([[0.2, 0.5], [0.4, 0.52]], "mouse");
      assert.ok(await q.evaluate(() => Waypage.ink.strokes(1).some((s) => s.c === "#44cbff")), "the next stroke is in it");
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-ink path.pen.custom[fill='#44cbff']").length), 1);
      // The eyedropper takes the colour of a stroke tapped on the page.
      await q.evaluate(() => Waypage.ink.setting({ tool: "pen" }));
      const got = await q.evaluate(() => new Promise((res) => {
        Waypage.ink.pick(res);
        const svg = document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-page='1']"), r = svg.getBoundingClientRect();
        svg.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse", pointerId: 40, isPrimary: true, bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: r.left + r.width * 0.3, clientY: r.top + r.width * 0.51 }));
      }));
      assert.strictEqual(got, "#44cbff");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("Draw's pages are one surface: a line over two pages is on both, a dragged selection lands on the page it is dropped on and comes to the front, and Move to top and bottom order it (1.57.0)", async () => {
      const maker = await browser.newPage();
      let html = "<style>@page{size:A4;margin:0} div{padding:60px;font:24px sans-serif;page-break-after:always}</style>";
      for (let i = 1; i <= 2; i++) html += "<div><p>Page " + i + " opens here.</p></div>";
      await maker.setContent(html);
      const bytes = [...await maker.pdf({ format: "A4" })];
      await maker.close();
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => { if (!/sandboxed and lacks the 'allow-same-origin'/.test(String(e))) q.errors.push(String(e)); });
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      const bring = (b) => {
        const file = new File([new Uint8Array(b)], "sketch.pdf", { type: "application/pdf" });
        window.Waypage.platform.files.blob = async () => file;
        return file;
      };
      const id = await q.evaluate(async ([b, f]) => {
        const file = eval(f)(b);
        const meta = await window.Waypage.files.bring(file, "pdf", { has: () => false, link: "content://docs/sketch.pdf" });
        await window.Waypage.store.writeIndex([meta, ...await window.Waypage.store.readIndex()]);
        return meta.id;
      }, [bytes, String(bring)]);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(([b, f]) => { eval(f)(b); }, [bytes, String(bring)]);
      await q.evaluate((i) => openPage(i), id);
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open);
      await q.evaluate(() => makeNoteFrom(state.open));
      await until(q, () => !!state.open && !!state.open.note && document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-ink[data-on='1']").length === 2, null, 20000);
      await until(q, () => !document.querySelector(".ink-bar").hidden);
      await q.evaluate(() => Waypage.ink.setting({ finger: true, tool: "pen", size: 1 }));
      // Where page 2 is, in page 1's widths: its top, and both heights.
      const geo = await q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument, a = d.querySelector(".co-ink[data-page='1']").getBoundingClientRect(), b = d.querySelector(".co-ink[data-page='2']").getBoundingClientRect();
        return { top2: (b.top - a.top) / a.width, h1: a.height / a.width, h2: b.height / b.width };
      });
      // A pointer on page `on`, with points as fractions of page 1's width (they run on down to page 2).
      const drag = (on, pts, hold) => q.evaluate(([on, pts, hold]) => {
        const d = document.getElementById("readerFrame").contentDocument, svg = d.querySelector(".co-ink[data-page='" + on + "']"), r = svg.getBoundingClientRect();
        const fire = (name, [fx, fy]) => svg.dispatchEvent(new PointerEvent(name, { pointerType: "mouse", pointerId: 71, isPrimary: true, bubbles: true, cancelable: true, button: name === "pointerdown" ? 0 : -1, buttons: name === "pointerup" ? 0 : 1, pressure: 0.5, clientX: r.left + fx * r.width, clientY: r.top + fy * r.width }));
        fire("pointerdown", pts[0]);
        for (const p of pts.slice(1)) fire("pointermove", p);
        if (hold) return d.querySelector(".co-ink[data-page='" + on + "']").hasAttribute("data-lift");
        fire("pointerup", pts[pts.length - 1]);
        return d.querySelector(".co-ink[data-page='" + on + "']").hasAttribute("data-lift");
      }, [on, pts, hold]);
      const up = () => q.evaluate(() => { const svg = document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-page='1']"); svg.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse", pointerId: 71, isPrimary: true, bubbles: true, buttons: 0, clientX: 0, clientY: 0 })); });
      const count = (n) => q.evaluate((n) => Waypage.ink.strokes(n).length, n);
      const drawn = (n) => q.evaluate((n) => document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-ink[data-page='" + n + "'] path.pen").length, n);
      const along = (x, y0, y1, k = 6) => Array.from({ length: k + 1 }, (_, i) => [x, y0 + ((y1 - y0) * i) / k]);
      // A line from the foot of page 1 down onto page 2 is on both pages, one thing.
      await drag(1, along(0.3, geo.h1 - 0.15, geo.top2 + 0.15));
      assert.deepStrictEqual([await count(1), await count(2)], [1, 1]);
      assert.deepStrictEqual([await drawn(1), await drawn(2)], [1, 1], "painted on both");
      assert.strictEqual(await q.evaluate(() => Waypage.ink.strokes(1)[0].id === Waypage.ink.strokes(2)[0].id), true);
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-ink[data-lift]").length), 0, "lifted only while drawing");
      // One Undo takes both, Redo puts both back.
      await q.locator('.ink-bar [data-act="undo"]').click();
      assert.deepStrictEqual([await count(1), await count(2)], [0, 0]);
      await q.locator('.ink-bar [data-act="redo"]').click();
      assert.deepStrictEqual([await count(1), await count(2)], [1, 1]);
      // The eraser on page 2's part takes page 1's too; Undo brings both.
      await q.locator('.ink-bar [data-act="tool:eraser"]').click();
      await drag(2, [[0.3, 0.1], [0.3, 0.2]]);
      assert.deepStrictEqual([await count(1), await count(2)], [0, 0]);
      await q.locator('.ink-bar [data-act="undo"]').click();
      assert.deepStrictEqual([await count(1), await count(2)], [1, 1]);
      // A loop round it takes it, copies and all; dragging lifts its page above the next.
      await q.locator('.ink-bar [data-act="tool:select"]').click();
      const y0 = geo.h1 - 0.3, y1 = geo.top2 + 0.3;
      await drag(1, [[0.1, y0], [0.5, y0], [0.5, y1], [0.1, y1], [0.1, y0]]);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.state().selected), 1);
      const lifted = await drag(1, [[0.3, geo.h1 - 0.1], [0.3, geo.h1 + 0.2], [0.3, geo.h1 + 0.6]], true);
      assert.strictEqual(lifted, true, "the page it is on is lifted while it is dragged");
      await up();
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-ink[data-lift]").length), 0);
      // It was carried 0.7 widths down: now wholly on page 2, and on page 1 no more.
      assert.deepStrictEqual([await count(1), await count(2)], [0, 1], "it landed on page 2");
      const inPage = await q.evaluate((h) => Waypage.ink.strokes(2)[0].p.every((v, i) => i % 3 === 2 || (i % 3 === 0 ? v > -0.02 && v < 1.02 : v > -0.02 && v < h + 0.02)), geo.h2);
      assert.strictEqual(inPage, true, "inside page 2");
      assert.strictEqual(await drawn(2), 1);
      await q.locator('.ink-bar [data-act="undo"]').click();
      assert.deepStrictEqual([await count(1), await count(2)], [1, 1], "Undo puts it back over both pages");
      await q.locator('.ink-bar [data-act="redo"]').click();
      assert.deepStrictEqual([await count(1), await count(2)], [0, 1]);
      // Dropped far off the pages, it comes inside the nearest one instead of vanishing.
      const sy = geo.top2 + 0.25;
      await drag(2, [[0.1, 0.1], [0.5, 0.1], [0.5, 1.2], [0.1, 1.2], [0.1, 0.1]]);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.state().selected), 1);
      await drag(2, [[0.3, 0.3], [0.3, 3], [0.3, 9]]);
      const far = await q.evaluate((h) => { const all = [1, 2].flatMap((n) => Waypage.ink.strokes(n).map((s) => ({ n, ok: s.p.every((v, i) => i % 3 === 2 || (i % 3 === 0 ? v > -0.02 && v < 1.02 : v > -0.02 && v < h + 0.02)) }))); return all; }, geo.h2);
      assert.ok(far.length >= 1 && far.every((f) => f.ok), JSON.stringify(far));
      assert.ok(sy > 0);
      // Move to top and Move to bottom put it last or first among a page's things.
      await q.evaluate(() => { Waypage.ink.clearSelection(); });
      const nOf = await q.evaluate(() => [1, 2].find((n) => Waypage.ink.strokes(n).length));
      await q.locator('.ink-bar [data-act="tool:pen"]').click();
      await drag(nOf, [[0.2, 0.3], [0.3, 0.32], [0.4, 0.3]]);
      await drag(nOf, [[0.2, 0.5], [0.3, 0.52], [0.4, 0.5]]);
      await q.locator('.ink-bar [data-act="tool:select"]').click();
      assert.strictEqual(await q.locator('.ink-bar [data-act="front"]').isDisabled(), true, "nothing taken yet");
      await drag(nOf, [[0.3, 0.31], [0.3, 0.31]]);
      assert.strictEqual(await q.evaluate(() => Waypage.ink.state().selected), 1);
      await q.locator('.ink-bar [data-act="front"]').click();
      const order = () => q.evaluate((n) => Waypage.ink.strokes(n).map((s) => Math.round(s.p[1] * 10)), nOf);
      assert.strictEqual((await order()).slice(-1)[0], 3, "the first stroke is now the last (front)");
      await q.locator('.ink-bar [data-act="back"]').click();
      assert.strictEqual((await order())[0], 3, "and now the first (back)");
      await q.locator('.ink-bar [data-act="undo"]').click();
      assert.strictEqual((await order()).slice(-1)[0], 3, "Undo puts it at the front again");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("the pen test in Try your pen asks for each thing in turn, records what comes in, and makes a log to save (1.56.0)", async () => {
      const maker = await browser.newPage();
      let html = "<style>@page{size:A4;margin:0} div{padding:60px;font:24px sans-serif;page-break-after:always}</style>";
      for (let i = 1; i <= 3; i++) html += "<div><p>Page " + i + " opens here.</p><p>Nothing much happens on this page, and the margins are wide enough to write in.</p></div>";
      await maker.setContent(html);
      const bytes = [...await maker.pdf({ format: "A4" })];
      await maker.close();
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block", acceptDownloads: true });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => { if (!/sandboxed and lacks the 'allow-same-origin'/.test(String(e))) q.errors.push(String(e)); });
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      const bring = (b) => {
        const file = new File([new Uint8Array(b)], "logbook.pdf", { type: "application/pdf" });
        window.Waypage.platform.files.blob = async () => file;
        return file;
      };
      const id = await q.evaluate(async ([b, f]) => {
        const file = eval(f)(b);
        const meta = await window.Waypage.files.bring(file, "pdf", { has: () => false, link: "content://docs/logbook.pdf" });
        await window.Waypage.store.writeIndex([meta, ...await window.Waypage.store.readIndex()]);
        return meta.id;
      }, [bytes, String(bring)]);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(([b, f]) => { eval(f)(b); }, [bytes, String(bring)]);
      await q.evaluate((i) => openPage(i), id);
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open);
      await q.evaluate(() => makeNoteFrom(state.open));
      await until(q, () => !!state.open && !!state.open.note && !!document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-on='1'][data-page='1']"), null, 20000);
      await q.evaluate(() => openSheet("ink"));
      await q.locator("#readingSheet .ink-test-box .btn-primary", { hasText: "Start test" }).click();
      await q.locator("#readingSheet .ink-test-box", { hasText: "Step 1 of 10" }).waitFor();
      const onPad = (kind, pointerType, buttons) => q.evaluate(([kind, pointerType, buttons]) => {
        const pad = document.querySelector("#readingSheet .ink-probe-pad"), r = pad.getBoundingClientRect();
        const pe = (name, f) => pad.dispatchEvent(new PointerEvent(name, { pointerType, pointerId: 7, isPrimary: true, bubbles: true, cancelable: true, buttons: name === "pointerup" ? 0 : buttons, button: name === "pointerdown" ? 0 : -1, pressure: 0.5, clientX: r.left + r.width * f, clientY: r.top + r.height / 2 }));
        if (kind === "draw") { pe("pointerdown", 0.1); for (let i = 2; i < 8; i++) pe("pointermove", i / 10); pe("pointerup", 0.8); }
        if (kind === "touch") pad.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, cancelable: true }));
      }, [kind, pointerType, buttons]);
      const done = () => q.locator("#readingSheet .ink-test-box .btn-primary").click();
      const skip = () => q.locator("#readingSheet .ink-test-box button", { hasText: "Skip" }).click();
      // 1: a finger. 2: the pen hovering, as the phone says it. 3: the pen drawing.
      await onPad("draw", "touch", 1); await onPad("touch", "touch", 1); await done();
      await q.evaluate(() => { penTestState({ near: true, down: false, button: false, eraser: false, tool: 2, buttons: 0 }); penTestRaw({ k: "m", a: "ACTION_HOVER_ENTER", tools: "2", b: 0, p: 0, n: 1, c: false, src: 16386 }); penTestRaw({ k: "k", a: "down", code: 308, name: "KEYCODE_STYLUS_BUTTON_PRIMARY" }); });
      await done();
      await onPad("draw", "pen", 1); await done();
      for (let i = 0; i < 6; i++) await skip();
      await q.locator("#readingSheet .ink-test-box", { hasText: "Step 10 of 10" }).waitFor();
      await skip();
      // Ten steps, all on the pad: the sheet is where it ends, with the log and nothing on the Draw bar to press.
      assert.strictEqual(await q.evaluate(() => !document.querySelector(".ink-test") && !document.querySelector('[data-act="testdone"]')), true, "no step row on the Draw bar");
      // Over: the log is there to save, and nothing was drawn on the page.
      await q.locator("#readingSheet .row", { hasText: "Save the last log" }).waitFor();
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), 0, "the test draws nothing on the page");
      const log = await q.evaluate(() => penLogText());
      for (const want of ["Waypage pen test log", "agent: ", "pen plugin: no", "finger drawing was: ", "== Step 1: Touch the pad with a finger", "pad pointerdown touch button=0 buttons=1",
        "pad touchstart touchType=n/a", "phone state near=yes", "phone MotionEvent ACTION_HOVER_ENTER tools=2", "phone KeyEvent down 308 KEYCODE_STYLUS_BUTTON_PRIMARY",
        "pad pointerdown pen button=0 buttons=1", "pad pointermove pen button=-1 buttons=1", "x6 until", "[skipped]"]) {
        assert.ok(log.includes(want), "the log has: " + want + "\n" + log.slice(0, 1500));
      }
      assert.ok(!/clientX|clientY/.test(log), "no positions in the log");
      const [download] = await Promise.all([q.waitForEvent("download"), q.locator("#readingSheet .row", { hasText: "Save the last log" }).click()]);
      assert.ok(/^waypage-pen-log-\d{4}-\d\d-\d\d\.txt$/.test(download.suggestedFilename()), download.suggestedFilename());
      assert.ok(fs.readFileSync(await download.path(), "utf8").startsWith("Waypage pen test log"));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("a scanned PDF, which has no words, can be made into a note to draw on (1.56.0, 2.0.0)", async () => {
      const maker = await browser.newPage();
      await maker.setContent("<style>@page{size:A4;margin:0} div{height:1100px;page-break-after:always}</style><div></div><div></div>");
      const bytes = [...await maker.pdf({ format: "A4" })];
      await maker.close();
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      q.errors = [];
      q.on("pageerror", (e) => { if (!/sandboxed and lacks the 'allow-same-origin'/.test(String(e))) q.errors.push(String(e)); });
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      const bring = (b) => {
        const file = new File([new Uint8Array(b)], "scan.pdf", { type: "application/pdf" });
        window.Waypage.platform.files.blob = async () => file;
        return file;
      };
      const id = await q.evaluate(async ([b, f]) => {
        const file = eval(f)(b);
        const meta = await window.Waypage.files.bring(file, "pdf", { has: () => false, link: "content://docs/scan.pdf" });
        await window.Waypage.store.writeIndex([meta, ...await window.Waypage.store.readIndex()]);
        return meta.id;
      }, [bytes, String(bring)]);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(([b, f]) => { eval(f)(b); }, [bytes, String(bring)]);
      await q.evaluate((i) => openPage(i), id);
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open);
      assert.strictEqual(await q.evaluate(() => state.open.comic), true, "a PDF with no words is a scan");
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerInk").hidden), true);
      await q.evaluate(() => makeNoteFrom(state.open));
      await until(q, () => !!state.open && !!state.open.note && !!document.getElementById("readerFrame").contentDocument.querySelector(".co-ink[data-on='1'][data-page='1']"), null, 20000);
      await q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument, svg = d.querySelector(".co-ink[data-page='1']"), r = svg.getBoundingClientRect();
        const fire = (name, fx, fy) => svg.dispatchEvent(new PointerEvent(name, { pointerType: "pen", pointerId: 4, isPrimary: true, bubbles: true, cancelable: true, buttons: name === "pointerup" ? 0 : 1, pressure: 0.5, clientX: r.left + fx * r.width, clientY: r.top + fy * r.width }));
        fire("pointerdown", 0.3, 0.3); fire("pointermove", 0.5, 0.4); fire("pointerup", 0.5, 0.4);
      });
      assert.strictEqual(await q.evaluate(() => Waypage.ink.count()), 1);
      const fit = await q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument;
        const a = d.querySelector("img[data-page='1']").getBoundingClientRect(), b = d.querySelector(".co-ink[data-page='1']").getBoundingClientRect();
        return [Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.width - b.width), Math.abs(a.height - b.height)];
      });
      assert.ok(fit.every((v) => v < 1.5), JSON.stringify(fit));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await ctx.close();
    });

    await test("a comic has Highlights, to draw on its pictures, and no pen in the bar (1.56.0, 2026-11)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async (b) => { askKeep = async () => false; await openFile(new File([new Uint8Array(b)], "v1.cbz"), null, false); }, [...mangaBytes(1)]);
      await q.evaluate(() => openPage(state.pages[0].id));
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open);
      await q.waitForTimeout(300);
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerMarks").hidden), false);
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerInk").hidden), true, "a CBZ comic has no pen");
      await q.evaluate(() => document.getElementById("readerMarks").click());
      await q.locator("#readingSheet:not([hidden]) .ink-start", { hasText: "Draw on this file" }).click();
      await until(q, () => Waypage.ink.on && Waypage.ink.blocks);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a clip is drawn on from its selection bar: the stroke stays with its paragraph, and Highlights lists it (2026-11)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const md = "# Drawn on\n\n" + Array.from({ length: 12 }, (_, i) => "Paragraph " + (i + 1) + " has words enough to wrap over a few lines on a phone, and then some more.").join("\n\n");
        const meta = await Waypage.files.bring(new File([md], "drawn.md"), "md", { has: () => false });
        await Waypage.store.writeIndex([meta, ...await Waypage.store.readIndex()]);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => openPage(state.pages.find((x) => x.title === "Drawn on").id));
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open && Waypage.ink.blocks);
      // Draw from the selection bar.
      await q.frameLocator("#readerFrame").locator("p").nth(2).evaluate((el) => {
        const r = el.ownerDocument.createRange(); r.selectNodeContents(el.firstChild); r.setEnd(el.firstChild, 9);
        const sel = el.ownerDocument.getSelection(); sel.removeAllRanges(); sel.addRange(r);
        el.ownerDocument.dispatchEvent(new Event("selectionchange"));
      });
      await q.locator(".read-here .sel-draw:not([hidden])").click();
      await until(q, () => Waypage.ink.on);
      await q.evaluate(() => Waypage.ink.setting({ finger: true, tool: "pen" }));
      // The third paragraph, in the page's own coordinates.
      const [x0, y0] = await q.evaluate(() => {
        const f = document.getElementById("readerFrame").getBoundingClientRect(), b = document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-body p")[2].getBoundingClientRect();
        return [f.left + b.left + 10, f.top + b.top + b.height / 2];
      });
      await q.mouse.move(x0, y0); await q.mouse.down();
      for (let i = 1; i <= 12; i++) await q.mouse.move(x0 + i * 15, y0 + (i % 2 ? 6 : -6));
      await q.mouse.up();
      await until(q, () => !!state.open.ink && Object.keys(state.open.ink).length === 1);
      const block = await q.evaluate(() => Object.keys(state.open.ink)[0]);
      assert.strictEqual(block, "4", "the stroke is on the third paragraph, after the heading");
      await q.evaluate(() => inkSet(false));
      // Bigger text: the stroke is still over its paragraph.
      await q.evaluate(() => setReading({ size: readingPrefs().size + 4 }));
      await q.waitForTimeout(600);
      const on = await q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument, svg = d.querySelector(".co-ink path"), p = d.querySelectorAll(".co-body p")[2];
        const a = svg.getBoundingClientRect(), b = p.getBoundingClientRect();
        return a.top >= b.top - 30 && a.bottom <= b.bottom + 30;
      });
      assert.ok(on, "the stroke moved off its paragraph");
      // Highlights lists it, with a picture.
      await q.evaluate(() => document.getElementById("readerMarks").click());
      await q.locator("#readingSheet:not([hidden]) .ink-row", { hasText: "Paragraph 4" }).waitFor();
      assert.strictEqual(await q.locator("#readingSheet .ink-row svg.ink-thumb path").count(), 1);
      assert.match(await q.locator("#readingSheet .menu-title").first().innerText(), /1 drawing/);
      // Remove all drawings is at its foot; Try your pen is in ⋯ (2026-11-13).
      assert.strictEqual(await q.locator("#readingSheet .row", { hasText: "Try your pen" }).count(), 0);
      q.once("dialog", (d) => d.accept());
      await q.locator("#readingSheet .row", { hasText: "Remove all drawings" }).click();
      await until(q, () => !state.open.ink);
      await q.locator("#readingSheet .row", { hasText: "Remove all drawings" }).waitFor({ state: "detached" });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("drawings can go in the margins beside a clip's text and beside a note's sheet, and stay there on a narrower screen (2026-11)", async () => {
      const q = await page(browser, 1280);
      await q.evaluate(async () => {
        const md = "# Margins\n\n" + Array.from({ length: 12 }, (_, i) => "Paragraph " + (i + 1) + " has words enough to wrap over a few lines on a phone, and then some more.").join("\n\n");
        const meta = await Waypage.files.bring(new File([md], "margins.md"), "md", { has: () => false });
        await Waypage.store.writeIndex([meta, ...await Waypage.store.readIndex()]);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => openPage(state.pages.find((x) => x.title === "Margins").id));
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open && Waypage.ink.blocks);
      await q.evaluate(() => { inkSet(true); Waypage.ink.setting({ finger: true, tool: "pen" }); });
      await q.waitForTimeout(400);
      // Left of the third paragraph, in the margin.
      const [x0, y0] = await q.evaluate(() => {
        const f = document.getElementById("readerFrame").getBoundingClientRect(), b = document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-body p")[2].getBoundingClientRect();
        return [f.left + b.left - 90, f.top + b.top + b.height / 2];
      });
      await q.mouse.move(x0, y0); await q.mouse.down();
      for (let i = 1; i <= 8; i++) await q.mouse.move(x0 + i * 6, y0 + (i % 2 ? 8 : -8));
      await q.mouse.up();
      await until(q, () => !!state.open.ink && Object.keys(state.open.ink).length === 1);
      const kept = await q.evaluate(() => ({ block: Object.keys(state.open.ink)[0], xs: Object.values(state.open.ink)[0][0].p.filter((_, i) => i % 3 === 0) }));
      assert.strictEqual(kept.block, "4", "the stroke is beside the third paragraph");
      assert.ok(Math.max(...kept.xs) < 0, "kept in the margin: " + kept.xs.join(","));
      const shows = () => q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument, a = d.querySelector(".co-ink path").getBoundingClientRect(), p = d.querySelectorAll(".co-body p")[2].getBoundingClientRect();
        return { left: a.right < p.left, beside: a.top >= p.top - 30 && a.bottom <= p.bottom + 30, wide: d.documentElement.scrollWidth > d.defaultView.innerWidth + 1 };
      });
      assert.deepStrictEqual(await shows(), { left: true, beside: true, wide: false });
      // A phone's margin is narrow: the stroke stays where it was written, and the page doesn't scroll sideways.
      await q.setViewportSize({ width: 390, height: 800 });
      await q.waitForTimeout(800);
      assert.strictEqual((await shows()).wide, false, "the page scrolls sideways");
      assert.deepStrictEqual(await q.evaluate(() => Object.values(state.open.ink)[0][0].p.filter((_, i) => i % 3 === 0)), kept.xs, "the stroke was moved");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
      // A note: in the margin left of its sheet.
      const n = await page(browser, 1280);
      await n.click("#severalBtn");
      await n.locator("#batchView .row", { hasText: "New note" }).click();
      await n.locator(".paper-row", { hasText: "Blank note" }).click();
      await until(n, () => !!state.open && state.open.note && C.ink.on && (C.reader.frameDoc || document).querySelectorAll("svg.co-ink").length === 1);
      await n.waitForTimeout(800);
      await n.evaluate(() => C.ink.setting({ ...inkPrefs(), finger: true }));
      const sheet = await n.evaluate(() => { const r = C.reader.frameDoc.querySelector("svg.co-ink").getBoundingClientRect(); return [r.left, r.top]; });
      assert.ok(sheet[0] > 50, "no margin to draw in: " + sheet[0]);
      const fb = await n.locator("#readerFrame").boundingBox();
      await n.mouse.move(fb.x + sheet[0] - 40, fb.y + sheet[1] + 100);
      await n.mouse.down();
      await n.mouse.move(fb.x + sheet[0] - 15, fb.y + sheet[1] + 160, { steps: 8 });
      await n.mouse.up();
      await until(n, () => C.ink.state().count === 1);
      const gap = await n.evaluate(() => C.reader.frameDoc.querySelector('svg.co-ink[data-page="1"]').getBoundingClientRect().left - C.reader.frameDoc.querySelector('svg.co-ink[data-page="1"] path').getBoundingClientRect().right);
      assert.ok(gap > 0, "the stroke was pulled onto the sheet: " + gap);
      assert.deepStrictEqual(n.errors, [], n.errors.join(" | "));
      await n.context().close();
    });

    await test("a book too long for one note is measured first, and the note is made from the chapters picked (2026-11)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const para = "Words enough to fill a line or two of a printed page, and then some more of them so the book runs long. ".repeat(6);
        const md = "# Long book\n\n" + Array.from({ length: 40 }, (_, i) => "## Chapter " + (i + 1) + "\n\n" + Array.from({ length: 40 }, () => para).join("\n\n")).join("\n\n");
        const meta = await Waypage.files.bring(new File([md], "long.md"), "md", { has: () => false });
        await Waypage.store.writeIndex([meta, ...await Waypage.store.readIndex()]);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const t0 = Date.now();
      q.evaluate(() => makeNoteFrom(state.pages.find((x) => x.title === "Long book")));
      await q.locator('#menuSheet[data-kind="noteParts"]:not([hidden]) .row', { hasText: "Make the note" }).waitFor();
      assert.ok(Date.now() - t0 < 8000, "measuring took " + (Date.now() - t0) + " ms");
      const head = await q.locator("#menuSheet .menu-head .meta").innerText();
      const pages = Number(head.match(/About (\d+) pages/)[1]);
      assert.ok(pages > 500, head);
      const total = () => q.locator("#menuSheet p.meta:not(.menu-head *)").last().innerText();
      assert.match(await total(), /^About \d+ pages$/, "the first chapters that fit are picked");
      assert.strictEqual(await q.locator("#menuSheet .row", { hasText: "Make the note" }).isDisabled(), false);
      // To the last chapter: too many.
      const pick = async (label, name) => {
        await q.locator("#menuSheet .pick-row", { hasText: label }).locator("button").first().click();
        await q.locator('[role="option"]', { hasText: new RegExp("^" + name + "$") }).last().click();
      };
      await pick("To", "Chapter 40");
      assert.match(await total(), /over the 500 a note holds/);
      assert.strictEqual(await q.locator("#menuSheet .row", { hasText: "Make the note" }).isDisabled(), true);
      await pick("From", "Chapter 3");
      await pick("To", "Chapter 4");
      await q.locator("#menuSheet .row", { hasText: "Make the note" }).click();
      await until(q, () => !!state.pages.find((x) => x.note && x.title === "Long book, Chapter 3 to Chapter 4"), null, 60000);
      const sheets = await q.evaluate(async () => (await Waypage.store.readNote(state.pages.find((x) => x.note).id)).sheets.length);
      assert.ok(sheets > 10 && sheets < 60, "sheets " + sheets);
      const errors = q.errors.filter((e) => !/serviceWorker/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("a pinch deep in a linked PDF keeps the spot under the fingers, gaps and all", async () => {
      const maker = await browser.newPage();
      let html = "<style>@page{size:A4;margin:0} div{height:297mm;box-sizing:border-box;padding:40px;font:28px sans-serif;page-break-after:always}</style>";
      for (let i = 1; i <= 30; i++) html += "<div>" + ("Page " + i + " words. ").repeat(40) + "</div>";
      await maker.setContent(html);
      const bytes = [...await maker.pdf({ format: "A4" })];
      await maker.close();
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      const bring = (b) => {
        const file = new File([new Uint8Array(b)], "deep.pdf", { type: "application/pdf" });
        window.Waypage.platform.files.blob = async () => file;
        return file;
      };
      const id = await q.evaluate(async ([b, f]) => {
        const file = eval(f)(b);
        const meta = await window.Waypage.files.bring(file, "pdf", { has: () => false, link: "content://docs/deep.pdf" });
        await window.Waypage.store.writeIndex([meta, ...await window.Waypage.store.readIndex()]);
        return meta.id;
      }, [bytes, String(bring)]);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(([b, f]) => { eval(f)(b); }, [bytes, String(bring)]);
      await q.evaluate((i) => openPage(i), id);
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open);
      await q.evaluate(() => { const d = document.getElementById("readerFrame").contentDocument; d.defaultView.scrollTo(0, d.querySelector("img[data-page='25']").getBoundingClientRect().top + d.defaultView.scrollY - 100); });
      await q.waitForTimeout(400);
      const fr = await q.evaluate(() => { const r = document.getElementById("readerFrame").getBoundingClientRect(); return [r.left, r.top]; });
      const x = 250, y = 450;
      const under = () => q.evaluate(([x, y]) => {
        const d = document.getElementById("readerFrame").contentDocument;
        // The page's words lie over it (1.56.0): the page under them.
        const hit = d.elementFromPoint(x, y), words = hit.closest(".co-tl");
        const img = words ? d.querySelector("img[data-page='" + words.dataset.page + "']") : hit.closest("img"), r = img.getBoundingClientRect();
        return { page: img.getAttribute("data-page"), fx: Math.round((x - r.left) / r.width * 100), fy: Math.round((y - r.top) / r.height * 100) };
      }, [x, y]);
      const before = await under();
      const cdp = await ctx.newCDPSession(q);
      const pts = (d) => [{ x: fr[0] + x - d, y: fr[1] + y, id: 0 }, { x: fr[0] + x + d, y: fr[1] + y, id: 1 }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pts(40) });
      for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pts(40 + i * 6) });
      const mid = await q.evaluate(() => getComputedStyle(document.getElementById("readerFrame").contentDocument.querySelector(".co-comic")).willChange);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await q.waitForTimeout(500);
      const after = await under();
      const root = await q.evaluate(() => { const c = document.getElementById("readerFrame").contentDocument.querySelector(".co-comic"); return { width: c.style.width, will: c.style.willChange }; });
      assert.ok(parseInt(root.width, 10) > 800, JSON.stringify(root));
      assert.strictEqual(mid, "transform", "the pinch has its own layer");
      assert.strictEqual(root.will, "", "and lets it go after");
      // Before, the gaps between pages didn't grow with the zoom: by page 25
      // the spot was a quarter of a page off.
      assert.deepStrictEqual(after, before, JSON.stringify({ before, after }));
      const errors = q.errors ? q.errors : [];
      assert.deepStrictEqual(errors, []);
      await ctx.close();
    });

    await test("Auto-scroll button: a switch in Layout, on for a comic and off for a clip; its tab in Aa follows it (2026-12)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const base = { id: "c1", url: "https://example.com/c", title: "Clip", savedAt: Date.now(), words: 20, minutes: 1 };
        await window.Waypage.store.writeIndex([{ ...base }, { ...base, id: "c2", title: "Comic", comic: true }]);
      });
      assert.deepStrictEqual(await q.evaluate(() => [scrollButtonOn({ id: "x" }), scrollButtonOn({ comic: true }), scrollButtonOn({ note: {} })]), [false, true, false]);
      await q.evaluate(() => store("waypage.scrollButton", { clip: true }));
      assert.deepStrictEqual(await q.evaluate(() => [scrollButtonOn({ id: "x" }), scrollButtonOn({ comic: true })]), [true, true], "per kind");
      await q.evaluate(() => store("waypage.scrollButton", { comic: false }));
      assert.strictEqual(await q.evaluate(() => scrollButtonOn({ comic: true })), false);
      await q.context().close();
    });

    await test("Filter: words hidden or starred and an A/N cut painted over the page, the text itself untouched; a clip's own list adds to the global one; the Filter tab and Narrate button always there (2026-12-15)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const html = '<!doctype html><html><body><div class="co-body"><p>The damn keeper said hello, and classy words.</p><p>Then A/N: please review this. Thanks!</p><p>Second note paragraph.</p></div></body></html>';
        await Waypage.store.writePage("fl1", html, {});
        state.pages.unshift({ id: "fl1", title: "Filter clip", url: "https://x.test/f", site: "x.test", bytes: 100, savedAt: Date.now() });
        await Waypage.store.writeIndex(state.pages);
        Waypage.filter.setGlobal({ on: true, mode: "hide", words: ["damn"], cuts: [{ find: "A/N", to: "page" }] });
        await openPage("fl1");
      });
      const frame = () => q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument;
        const gone = (n) => !!n.closest(".co-flt, .co-flt-cut");
        const w = d.createTreeWalker(d.body, 4);
        let visible = "", all = "";
        for (let n = w.nextNode(); n; n = w.nextNode()) { all += n.data; if (!gone(n.parentElement)) visible += n.data; }
        return { visible, all, flt: d.querySelectorAll(".co-flt").length, stars: d.documentElement.classList.contains("co-stars") };
      });
      await until(q, () => document.getElementById("readerFrame").contentDocument.querySelector(".co-flt"));
      let f = await frame();
      assert.ok(!/damn/.test(f.visible) && /keeper said hello/.test(f.visible), f.visible);
      assert.ok(!/A\/N|review|Second note/.test(f.visible) && /classy/.test(f.visible), "cut to the end of the page, whole words only: " + f.visible);
      assert.ok(/damn/.test(f.all) && /Second note paragraph/.test(f.all), "the words are still in the page: " + f.all);
      // Stars, from a clip's own list added to the global one.
      await q.evaluate(() => { filterScope = "clip"; const { f, keep } = filterList(false); f.words.push("keeper"); f.mode = "stars"; keep(); });
      f = await frame();
      assert.ok(f.stars && !/keeper|damn/.test(f.visible), JSON.stringify(f));
      assert.deepStrictEqual(await q.evaluate(() => state.open.filter && state.open.filter.words), ["keeper"]);
      assert.ok(await q.evaluate(() => state.open.filterAt > 0));
      // Narrate does not say what is filtered.
      const said = await q.evaluate(() => C.reader.readable());
      assert.ok(said.every((x) => !/damn|keeper|review|Second note/.test(x)), JSON.stringify(said));
      // A word filtered from a selection comes back with the toast's Undo.
      await q.evaluate(() => filterAdd("hello", true));
      await until(q, () => [...document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-flt")].some((x) => x.textContent === "hello"));
      await q.locator("#toast .toast-act", { hasText: "Undo" }).click();
      await until(q, () => ![...document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-flt")].some((x) => x.textContent === "hello"));
      assert.deepStrictEqual(await q.evaluate(() => state.open.filter.words), ["keeper"]);
      // A disguised watermark: filtered from a selection, it catches its other spellings too.
      await q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument;
        d.querySelector("p").insertAdjacentHTML("beforeend", " Read at p-A- n-d-A-n-0-v-e-1、(c)om now.");
        d.querySelectorAll("p")[0].insertAdjacentHTML("afterend", "<p>Also at PANDANOVEL.COM today.</p>");
        window.__textBefore = d.body.textContent;
        filterAdd("p-A-n-d-A-n-0-v-e-1(c)om", true);
      });
      // The text, and so every highlight's offsets, is the same with the phrase hidden.
      assert.ok(await q.evaluate(() => document.getElementById("readerFrame").contentDocument.body.textContent === window.__textBefore), "text unchanged");
      f = await frame();
      assert.ok(!/p-A-|PANDANOVEL/.test(f.visible) && /Read at/.test(f.visible) && /Also at/.test(f.visible), f.visible);
      assert.deepStrictEqual(await q.evaluate(() => state.open.filter.loose), ["p-A-n-d-A-n-0-v-e-1(c)om"]);
      assert.ok(await q.locator("#toast", { hasText: "disguised spellings too" }).isVisible());
      await q.locator("#toast .toast-act", { hasText: "Undo" }).click();
      f = await frame();
      assert.ok(/PANDANOVEL/.test(f.visible) && !(await q.evaluate(() => state.open.filter.loose)), f.visible);

      await q.evaluate(() => { const { f, keep } = filterList(false); f.global = false; f.words = []; keep(); });
      f = await frame();
      assert.ok(/damn/.test(f.visible) && /Second note paragraph/.test(f.visible), "the clip leaves the global list: " + f.visible);
      await q.evaluate(() => { filterScope = "all"; const { f, keep } = filterList(false); f.on = false; keep(); });
      // The Filter tab and Narrate button are always there (2026-12-15): no switches for them in Layout.
      await q.evaluate(() => { openSheet("reading"); });
      const tabs = await q.locator(".sheet-tabs .seg-item").allTextContents();
      assert.ok(tabs.includes("Filter") && tabs.includes("Narrate"), tabs.join());
      assert.strictEqual(await q.locator('[data-pref="narrateButton"], [data-pref="filterTab"]').count(), 0);
      assert.ok(await q.locator("#readerAloud").isVisible());
      // Icons, with only the open tab's name in view.
      assert.deepStrictEqual(await q.locator(".sheet-tabs .tab-name").evaluateAll((n) => n.filter((x) => x.getBoundingClientRect().width > 2).length), 1);
      // Too narrow for them all (big text, a small phone): the row scrolls
      // inside its box, and the picked tab is brought into view.
      await q.setViewportSize({ width: 260, height: 700 });
      const row = await q.locator(".sheet-tabs").evaluate((s) => ({ over: s.scrollWidth > s.clientWidth, out: s.getBoundingClientRect().right > document.documentElement.clientWidth + 1 }));
      assert.ok(row.over && !row.out, JSON.stringify(row));
      await q.locator(".sheet-tabs .seg-item").last().click();
      await until(q, () => { const s = document.querySelector(".sheet-tabs"); const a = s.getBoundingClientRect(), b = s.querySelector("input:checked").parentElement.getBoundingClientRect(); return s.scrollLeft > 0 && b.right <= a.right + 1; });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Filter: a cut collapses into a ⋯ sign that opens what it hides and closes it again, read by Narrate only while open, kept open through a repaint, closed when the clip opens again (2026-12)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const html = '<!doctype html><html><body><div class="co-body"><p>Story text. A/N: thanks for reading.</p><p>More story.</p><p>END NOTE begins here.</p><p>Extra one.</p><p>Extra two.</p></div></body></html>';
        await Waypage.store.writePage("cs1", html, {});
        state.pages.unshift({ id: "cs1", title: "Cut clip", url: "https://x.test/c", site: "x.test", bytes: 100, savedAt: Date.now() });
        await Waypage.store.writeIndex(state.pages);
        Waypage.filter.setGlobal({ on: true, mode: "hide", words: [], cuts: [{ find: "A/N", to: "para" }, { find: "END NOTE", to: "page" }] });
        await openPage("cs1");
      });
      const doc = () => document.getElementById("readerFrame").contentDocument;
      await until(q, () => document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-flt-sign").length === 2);
      await screensStill(q);
      const seen = () => q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument;
        const w = d.createTreeWalker(d.body, 4);
        let out = "";
        for (let n = w.nextNode(); n; n = w.nextNode()) if (n.parentElement.checkVisibility() && getComputedStyle(n.parentElement).fontSize !== "0px") out += n.data;
        return out;
      });
      let v = await seen();
      assert.ok(/Story text\./.test(v) && /More story/.test(v) && !/thanks|END NOTE|Extra/.test(v), v);
      const signs = await q.evaluate(() => [...document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-flt-sign")]
        .map((b) => ({ text: b.textContent, label: b.getAttribute("aria-label"), open: b.getAttribute("aria-expanded"), inP: b.parentElement.localName, w: b.getBoundingClientRect().width })));
      assert.deepStrictEqual(signs.map((x) => [x.text, x.label, x.open, x.inP]), [["", "Show what's hidden after “A/N”", "false", "p"], ["", "Show what's hidden after “END NOTE”", "false", "p"]]);
      assert.ok(signs.every((x) => x.w > 20), "a visible pill");
      const bar = await q.evaluate(() => document.getElementById("readerView").className);
      const sign = (i) => q.frameLocator("#readerFrame").locator(".co-flt-sign").nth(i);
      await sign(0).click();
      v = await seen();
      assert.ok(/thanks for reading/.test(v) && !/Extra/.test(v), v);
      assert.strictEqual(await sign(0).getAttribute("aria-expanded"), "true");
      assert.strictEqual(await sign(0).getAttribute("aria-label"), "Hide again what's after “A/N”");
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerView").className), bar, "the tap doesn't show or hide the bar");
      let said = await q.evaluate(() => C.reader.readable());
      assert.ok(said.some((x) => /thanks for reading/.test(x)) && !said.some((x) => /Extra/.test(x)), JSON.stringify(said));
      await sign(0).click();
      v = await seen();
      assert.ok(!/thanks/.test(v), v);
      said = await q.evaluate(() => C.reader.readable());
      assert.ok(!said.some((x) => /thanks/.test(x)), JSON.stringify(said));
      // The page cut opens every block after it; a repaint keeps it open.
      await sign(1).click();
      v = await seen();
      assert.ok(/END NOTE begins here/.test(v) && /Extra one/.test(v) && /Extra two/.test(v) && !/thanks/.test(v), v);
      await q.evaluate(() => applyFilter());
      assert.ok(/Extra two/.test(await seen()), "still open after a repaint");
      // The page's text is untouched: the sign has none of its own.
      assert.ok(await q.evaluate(() => document.getElementById("readerFrame").contentDocument.body.textContent.includes("Story text. A/N: thanks for reading.")));
      // Opened again, the clip starts with every cut closed.
      await q.evaluate(async () => { closeReader(); await openPage("cs1"); });
      await until(q, () => document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-flt-sign").length === 2);
      v = await seen();
      assert.ok(!/thanks|Extra/.test(v), v);
      await q.evaluate(() => Waypage.filter.setGlobal({ on: true, words: [], cuts: [] }));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Filter: a collection's list (2026-12) applies to every clip in it and to one moved in, from the Filter tab or a selection, with Undo, and stops for a clip taken out", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        for (const [id, word, folder] of [["sr1", "one", "Trip"], ["sr2", "two", "Trip"], ["sr3", "three", ""]]) {
          await Waypage.store.writePage(id, '<!doctype html><html><body><div class="co-body"><p>The dragon in part ' + word + '.</p></div></body></html>', {});
          state.pages.unshift({ id, title: "Part " + word, url: "https://x.test/" + id, site: "x.test", bytes: 100, savedAt: Date.now(), ...(folder ? { folder } : {}) });
        }
        await Waypage.store.writeIndex(state.pages);
        Waypage.filter.setGlobal({ on: true, mode: "hide", words: [], cuts: [] });
        await openPage("sr1");
      });
      const hidden = () => q.evaluate(() => [...document.getElementById("readerFrame").contentDocument.querySelectorAll(".co-flt")].map((x) => x.textContent));
      await until(q, () => state.open && state.open.id === "sr1" && document.getElementById("readerFrame").contentDocument.querySelector("p"));
      // The selection's popup offers the collection.
      await q.evaluate(() => filterAsk("dragon"));
      const row = q.locator(".filter-ask .row", { hasText: "Filter in this collection" });
      assert.ok(await row.isVisible());
      await row.click();
      await until(q, () => document.getElementById("readerFrame").contentDocument.querySelector(".co-flt"));
      assert.deepStrictEqual(await hidden(), ["dragon"]);
      assert.ok(await q.locator("#toast", { hasText: "Filtered in this collection" }).isVisible());
      const lists = () => q.evaluate(() => ["sr1", "sr2", "sr3"].map((id) => { const p = state.pages.find((x) => x.id === id); return p.folderFilter ? p.folderFilter.words : null; }));
      assert.deepStrictEqual(await lists(), [["dragon"], ["dragon"], null]);
      assert.ok(await q.evaluate(() => !state.open.filter), "not the clip's own list");
      await q.locator("#toast .toast-act", { hasText: "Undo" }).click();
      await until(q, () => !document.getElementById("readerFrame").contentDocument.querySelector(".co-flt"));
      assert.deepStrictEqual(await lists(), [null, null, null]);
      // From the Filter tab: "This collection" in Applies to.
      await q.evaluate(() => { filterScope = "folder"; const { f, keep } = filterList(false); f.words.push("dragon"); keep(); });
      // A clip moved into the collection takes its list.
      await q.evaluate(() => { const p = state.pages.find((x) => x.id === "sr3"); joinFav(p, "Trip"); p.folder = "Trip"; });
      assert.deepStrictEqual(await lists(), [["dragon"], ["dragon"], ["dragon"]]);
      await q.evaluate(async () => { closeReader(); filterScope = ""; await openPage("sr2"); });
      await until(q, () => state.open && state.open.id === "sr2" && document.getElementById("readerFrame").contentDocument.querySelector(".co-flt"));
      assert.deepStrictEqual(await hidden(), ["dragon"]);
      assert.strictEqual(await q.evaluate(() => filterWhere()), "folder", "a clip with only the collection's list opens on it");
      await q.evaluate(() => openSheet("reading"));
      await q.locator(".sheet-tabs .seg-item", { hasText: "Filter" }).click();
      assert.ok(await q.locator(".filter-part .footnote", { hasText: "every clip in Trip" }).isVisible());
      await q.evaluate(() => closeSheet());
      // Taken out of the collection, the clip no longer takes its list.
      await q.evaluate(() => { const p = state.open; delete p.folder; joinFav(p, null); applyFilter(); });
      assert.deepStrictEqual(await hidden(), []);
      assert.ok(await q.evaluate(() => !state.open.folderFilter && !state.open.folderFilterAt));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a PDF shown as its printed pages has Auto-scroll, not a Narrate that reads just its title; as text, Narrate", async () => {
      const q = await page(browser, 390);
      const bytes = [...pdfBytes()];
      const bring = (b) => {
        const file = new File([new Uint8Array(b)], "pages.pdf", { type: "application/pdf" });
        window.Waypage.platform.files.blob = async () => file;
        return file;
      };
      const id = await q.evaluate(async ([b, f]) => {
        const meta = await window.Waypage.files.bring(eval(f)(b), "pdf", { has: () => false, link: "content://docs/pages.pdf" });
        await window.Waypage.store.writeIndex([meta, ...await window.Waypage.store.readIndex()]);
        return meta.id;
      }, [bytes, String(bring)]);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(([b, f]) => { eval(f)(b); speech.available = true; }, [bytes, String(bring)]);
      // Auto-scroll is off for a PDF until its switch in Layout is on (2026-12).
      await q.evaluate(() => store("waypage.scrollButton", { pdf: true }));
      await q.evaluate((i) => openPage(i), id);
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open);
      await until(q, () => !document.getElementById("readerScroll").hidden);
      const shown = () => q.evaluate(() => ({ aloud: !document.getElementById("readerAloud").hidden, scroll: !document.getElementById("readerScroll").hidden }));
      assert.deepStrictEqual(await shown(), { aloud: false, scroll: true });
      // Show as text, from the reader's sheet.
      await q.click("#readerAa");
      await q.evaluate(() => switchView(state.open, "reader"));
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open && state.open.view === "text");
      await until(q, () => !document.getElementById("readerAloud").hidden);
      assert.deepStrictEqual(await shown(), { aloud: true, scroll: false });
      const errors = q.errors.filter((e) => !/serviceWorker/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("the Dark PDF pages switch is hidden in a web clip's Layout, where .rc-row's flex must not beat [hidden] (1.49.0)", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await q.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      await frameText(q).getByText("oceanic track").waitFor();
      await q.click("#readerAa");
      await q.locator('input[name="sheet-tab"][value="layout"]').evaluate((i) => i.click());
      const row = q.locator(".pdf-dark-row");
      assert.strictEqual(await row.count(), 1, "the row is built, then hidden");
      assert.ok(!(await row.isVisible()), "the switch is not visible in a web clip");
      assert.strictEqual(await row.evaluate((r) => getComputedStyle(r).display), "none");
      await q.context().close();
    });

    await test("a PowerPoint deck becomes a PDF with its words, asking first, and Cancel stops (1.49.0)", async () => {
      const q = await page(browser, 390);
      const asked = [];
      q.on("request", (r) => asked.push(r.url()));
      const bytes = [...pptxBytes()];
      const made = await q.evaluate(async (b) => {
        const file = new File([new Uint8Array(b)], "Quarterly deck.pptx");
        const W = window.Waypage;
        const out = { kind: await W.files.kindOf(file) };
        const r = await W.pptx.toPdf(file, () => {});
        const read = await W.pdf.read(new Uint8Array(await r.blob.arrayBuffer()), () => {}, {});
        out.name = r.name; out.slides = r.slides; out.hidden = r.hidden; out.skipped = r.skipped;
        out.words = read.blocks.filter((x) => x.s).map((x) => x.s).join(" | ");
        return out;
      }, bytes);
      assert.strictEqual(made.kind, "pptx");
      assert.strictEqual(made.name, "Quarterly deck.pdf");
      assert.strictEqual(made.slides, 2, "the hidden slide is left out");
      assert.strictEqual(made.hidden, 1);
      assert.strictEqual(made.skipped, 2, "the chart and the outside picture are counted");
      for (const w of ["Quarterly Review", "First point about the night train", "Northern", "Grouped words inside", "שלום עולם"]) assert.ok(made.words.includes(w), w + " in " + made.words);
      assert.ok(!made.words.includes("Hidden slide words"));
      assert.ok(!asked.some((u) => /example\.invalid/.test(u)), "a picture outside the file is never fetched");
      // Cancel opens and saves nothing.
      await q.evaluate((b) => { window.__p = openFile(new File([new Uint8Array(b)], "Quarterly deck.pptx"), null, true); }, bytes);
      await q.locator("#menuSheet .row", { hasText: "Convert to PDF" }).waitFor();
      await q.locator("#menuSheet .row", { hasText: "Cancel" }).click();
      await q.evaluate(() => window.__p);
      assert.strictEqual(await q.evaluate(() => state.pages.length), 0);
      // Convert: saved where the person picks (stubbed, read from there), then opened.
      await q.evaluate((b) => {
        const W = window.Waypage;
        window.__saveArgs = null;
        W.platform.saveLinked = async (blob, name, mime, near) => {
          window.__saveArgs = { name, mime, near };
          const file = new File([blob], name, { type: mime });
          W.platform.files.blob = async () => file;
          return { saved: true, ref: "content://docs/Quarterly%20deck.pdf" };
        };
        window.__p = openFile(new File([new Uint8Array(b)], "Quarterly deck.pptx"), null, true, "content://docs/deck.pptx");
      }, bytes);
      await q.locator("#menuSheet .row", { hasText: "Convert to PDF" }).click();
      await q.evaluate(() => window.__p);
      const got = await q.evaluate(() => ({ pages: state.pages.map((p) => ({ link: p.link, kind: p.file.kind, name: p.file.name })), args: window.__saveArgs }));
      assert.deepStrictEqual(got.args, { name: "Quarterly deck.pdf", mime: "application/pdf", near: "content://docs/deck.pptx" });
      assert.strictEqual(got.pages.length, 1);
      assert.strictEqual(got.pages[0].kind, "pdf");
      assert.strictEqual(got.pages[0].link, "content://docs/Quarterly%20deck.pdf", "it reads from where it was saved, without the keep-a-copy question");
      const errors = q.errors.filter((e) => !/serviceWorker/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("a big PDF read from where it is is read by ranges, never whole (1.35.0)", async () => {
      const q = await page(browser, 390);
      const bytes = [...pdfBytes()];
      const got = await q.evaluate(async (b) => {
        const P = window.Waypage.pdf;
        P.rangeFrom = 100;
        P.rangeFirst = 256;
        const whole = new Blob([new Uint8Array(b)]);
        const asked = [];
        const part = (from, to) => ({
          size: to - from,
          slice: (a, z) => part(from + a, from + z),
          arrayBuffer: () => { asked.push([from, to]); return whole.slice(from, to).arrayBuffer(); },
        });
        const pdf = await P.open(part(0, whole.size));
        const drawn = await pdf.draw(3, 400);
        const outline = await pdf.outline();
        pdf.close();
        P.rangeFrom = 32 << 20;
        P.rangeFirst = 1 << 20;
        return { pages: pdf.pages, jpeg: drawn[0] === 0xff && drawn[1] === 0xd8, outline: outline.length, size: whole.size,
          first: asked[0][1] - asked[0][0], reads: asked.length };
      }, bytes);
      assert.strictEqual(got.pages, 3);
      assert.ok(got.jpeg, "page 3 drew");
      assert.strictEqual(got.outline, 2);
      assert.ok(got.reads > 1, "asked for ranges: ");
      // Only the first stretch goes with the open; the rest is asked for.
      assert.strictEqual(got.first, 256);
      const errors = q.errors.filter((e) => !/serviceWorker/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("a watched folder's files go into the collection picked for it (1.28.0, 1.28.1)", async () => {
      const q = await page(browser, 390);
      const bytes = [...epubBytes()];
      const got = await q.evaluate(async (b) => {
        const F = window.Waypage.platform.files;
        const book = new File([new Uint8Array(b)], "plain.epub", { type: "application/epub+zip" });
        Object.defineProperty(F, "canWatch", { get: () => true });
        F.scan = async () => ({ ok: true, name: "Books", files: [{ ref: "content://books/plain.epub", path: "Sci-fi/plain.epub", name: "plain.epub", size: book.size }] });
        F.blob = async () => book;
        localStorage.setItem("waypage.watches", JSON.stringify([{ tree: "content://books", name: "Books", into: "Novels" }]));
        await lookInFolder(false);
        return state.pages.map((p) => p.folder);
      }, bytes);
      assert.deepStrictEqual(got, ["Novels"], JSON.stringify(got));
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Library" }).click();
      const face = q.locator(".watch-into .dropdown-face");
      await face.waitFor();
      assert.strictEqual(await face.textContent(), "Novels");
      await face.click();
      await q.locator(".dropdown-item", { hasText: "Its subfolders" }).click();
      assert.strictEqual(await q.evaluate(() => watches()[0].into), undefined);
      await until(q, () => state.pages[0].folder === "Sci-fi");
      // Picking a collection moves the files already there (1.28.1).
      await q.evaluate(() => { window.prompt = () => "Google Drive"; });
      await face.click();
      await q.locator(".dropdown-item", { hasText: "New collection" }).click();
      await until(q, () => state.pages[0].folder === "Google Drive" && watches()[0].into === "Google Drive");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Add a folder: the Add page's four rows, each book in the folder added on its own in its folder's collection, its sound files left to Add an audiobook folder", async () => {
      const q = await page(browser, 390);
      const bytes = [...epubBytes()];
      await q.evaluate(() => {
        Object.defineProperty(window.Waypage.platform.files, "canPickFolder", { get: () => true });
        window.released = [];
      });
      await q.click("#severalBtn");
      assert.deepStrictEqual(await q.locator("#batchView .batch-file .row-label").allTextContents(), ["Add a file", "Add a folder", "Add an audiobook folder", "New note"]);
      const got = await q.evaluate(async (b) => {
        const F = window.Waypage.platform.files;
        const book = (n) => new File([new Uint8Array(b)], n, { type: "application/epub+zip" });
        const files = { "content://f/a.epub": book("a.epub"), "content://f/b.epub": book("b.epub") };
        F.pickFolder = async () => ({ ref: "content://f", name: "Savage Divinity" });
        F.scan = async () => ({ ok: true, name: "Savage Divinity", files: [
          { ref: "content://f/b.epub", path: "Book 2/b.epub", name: "b.epub", size: files["content://f/b.epub"].size },
          { ref: "content://f/a.epub", path: "a.epub", name: "a.epub", size: files["content://f/a.epub"].size },
          { ref: "content://f/1.mp3", path: "1.mp3", name: "1.mp3", size: 10 },
          { ref: "content://f/cover.jpg", path: "cover.jpg", name: "cover.jpg", size: 10 }] });
        F.blob = async (ref) => files[ref];
        F.release = (ref) => window.released.push(ref);
        await addFolder();
        return { pages: state.pages.map((p) => [p.file.name, p.folder, p.link]), released: window.released };
      }, bytes);
      assert.deepStrictEqual(got.pages, [["b.epub", "Book 2", "content://f/b.epub"], ["a.epub", "Savage Divinity", "content://f/a.epub"]], JSON.stringify(got));
      assert.deepStrictEqual(got.released, []);
      // The same folder again adds nothing.
      const again = await q.evaluate(async () => { await addFolder(); return { n: state.pages.length, released: window.released }; });
      assert.deepStrictEqual(again, { n: 2, released: ["content://f"] });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Add a folder in a browser: its books are copied in, in its collection", async () => {
      const q = await page(browser, 390);
      const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "wp-folder-"));
      fs.mkdirSync(path.join(dir, "Stories"));
      fs.writeFileSync(path.join(dir, "Stories", "one.md"), "# One\n\nThe first story.");
      fs.writeFileSync(path.join(dir, "Stories", "two.md"), "# Two\n\nThe second story.");
      fs.writeFileSync(path.join(dir, "Stories", "song.mp3"), "not really");
      await q.click("#severalBtn");
      const chooser = q.waitForEvent("filechooser");
      await q.locator("#batchView .row", { hasText: "Add a folder" }).click();
      await (await chooser).setFiles(path.join(dir, "Stories"));
      await until(q, () => state.pages.length === 2 && !runs.size);
      const got = await q.evaluate(() => state.pages.map((p) => [p.title, p.folder, !!p.link]));
      assert.deepStrictEqual(got, [["Two", "Stories", false], ["One", "Stories", false]], JSON.stringify(got));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    await test("Select in a collection or a series ticks what's tapped, with Narrate beside Continue (2026-12-21)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = (id, folder, extra) => ({ id, url: "https://example.com/" + id, title: id, site: "example.com", savedAt: 1000, minutes: 1, mode: "links", at: 0, finished: false, folder, folderAt: Number(id.slice(1)), ...extra });
        const list = [c("m1", "Saga", { folderSeries: true, folderIn: "Shelf" }), c("m2", "Saga", { folderSeries: true, folderIn: "Shelf" }), c("s1", "Shelf"), c("s2", "Shelf")];
        await S.writeIndex(list);
        for (const x of list) await S.writePage(x.id, "<!doctype html><html><body><p>" + x.id + "</p></body></html>", x);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      for (const [name, id] of [["Shelf", "s2"], ["Saga", "m2"]]) {
        await q.evaluate((n) => openFolder(n), name);
        await q.locator("#folderBody .folder-narrate").waitFor();
        await q.click("#folderSelect");
        await q.locator('#folderBody li[data-id="' + id + '"] button').first().click();
        assert.strictEqual(await q.locator('#folderBody li[data-id="' + id + '"].picked').count(), 1, name);
        assert.strictEqual(await q.textContent("#selectCount"), "1 clip picked");
        // A title ends before the tick (it sat on it, seen in Hebrew with an English title).
        if (name === "Saga") assert.ok(await q.evaluate(() => { const r = (s) => document.querySelector('#folderBody li[data-id="m2"] ' + s).getBoundingClientRect(); return r(".choice-text").right + 7 <= r(".pick").left; }), "the tick is clear of the title");
        await q.click("#selectCancel");
        await until(q, () => !state.select);
      }
      const errors = q.errors.filter((e) => !/waypage-fetch|example\.com|ERR_/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("Continue is round at both ends whenever Narrate beside it is hidden, and flat beside it when it shows (2026-12-22)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const c = { id: "r1", url: "https://example.com/r1", title: "One", site: "example.com", savedAt: 1000, minutes: 1, mode: "links", at: 0, finished: false, folder: "Shelf", folderAt: 1 };
        await C.store.writeIndex([c]);
        await C.store.writePage(c.id, "<!doctype html><html><body><p>x</p></body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => openFolder("Shelf"));
      await q.locator("#folderBody .folder-narrate").waitFor();
      const ends = () => q.evaluate(() => { const s = getComputedStyle(document.querySelector("#folderBody .folder-go")); return [s.borderStartStartRadius !== "0px", s.borderStartEndRadius !== "0px", s.borderEndEndRadius !== "0px"]; });
      assert.deepStrictEqual(await ends(), [true, false, false], "beside Narrate");
      await q.click("#folderSelect");
      assert.deepStrictEqual(await ends(), [true, true, true], "while picking");
      await q.click("#selectCancel");
      await until(q, () => !state.select);
      assert.deepStrictEqual(await ends(), [true, false, false], "after picking");
      await q.evaluate(() => { document.querySelector("#folderBody .folder-narrate").hidden = true; });
      assert.deepStrictEqual(await ends(), [true, true, true], "while it is narrated");
      await q.context().close();
    });

    await test("Find chapters from a collection's + saves the story as a series inside it (2026-12-21)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const c = (id, folder, extra) => ({ id, url: "https://example.com/" + id, title: id, site: "example.com", savedAt: 1000, minutes: 1, mode: "links", at: 0, finished: false, folder, folderAt: 1, ...extra });
        // Bare holds only a series; Shelf has a clip of its own.
        const list = [c("s1", "Shelf"), c("m1", "Saga", { folderSeries: true, folderIn: "Bare" })];
        await C.store.writeIndex(list);
        for (const x of list) await C.store.writePage(x.id, "<!doctype html><html><body><p>x</p></body></html>", x);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const add = async (into, title, n) => {
        await q.evaluate(([into, title, n, url]) => {
          C.save.findChapters = async () => ({ links: [1, 2].map((i) => url + "?" + n + "=" + i), title, page: url + "?story=" + n });
          openFolder(into);
        }, [into, title, n, ARTICLE]);
        await until(q, (f) => state.folder === f, into);
        await q.click("#folderAdd");
        await q.fill("#batchView .batch-links", ARTICLE + "?story=" + n);
        await q.click("#batchView .batch-find");
        await until(q, () => linksFrom(document.querySelector("#batchView .batch-links").value).length === 2);
      };
      const save = async (name, count) => {
        await q.click("#batchView .batch-go");
        await until(q, ([name, count]) => folderPages(name).length === count && !state.saving.length && !runs.size, [name, count], 30000);
      };
      const where = (name) => q.evaluate((n) => [isSeriesFolder(n), seriesHost(n), folderPages(n).every((p) => p.folderSeries)], name);
      await add("Shelf", "Novel One", "a");
      assert.strictEqual(await q.textContent("#batchView .batch-go"), "Save 2 clips into Novel One");
      assert.ok(/It goes in Shelf/.test(await q.textContent("#batchView")));
      await save("Novel One", 2);
      assert.deepStrictEqual(await where("Novel One"), [true, "Shelf", true]);
      assert.strictEqual(await q.evaluate(() => folderPages("Shelf").length), 1);
      await add("Bare", "Novel Two", "b");
      await save("Novel Two", 2);
      assert.deepStrictEqual(await where("Novel Two"), [true, "Bare", true]);
      // In a series, the chapters join it.
      await add("Novel One", "Another Name", "c");
      await save("Novel One", 4);
      assert.deepStrictEqual(await where("Novel One"), [true, "Shelf", true]);
      // The collection itself can still be picked, for loose chapters.
      await add("Bare", "Novel Three", "d");
      await q.click("#batchView .batch-folder .dropdown-btn");
      await q.locator("#batchView .batch-folder [role=option]").getByText("Bare", { exact: true }).click();
      await save("Bare", 2);
      assert.strictEqual(await q.evaluate(() => isSeriesFolder("Bare") || folderPages("Novel Three").length > 0), false);
      // A pasted link that turns out to be a story's page does the same.
      await q.evaluate((url) => contentsFound({ url, site: "x", folder: "Shelf", contents: { links: [url + "?e=1", url + "?e=2"], title: "Novel Five" } }), ARTICLE);
      await save("Novel Five", 2);
      assert.deepStrictEqual(await where("Novel Five"), [true, "Shelf", true]);
      const errors = q.errors.filter((e) => !/waypage-fetch|example\.com|ERR_/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("a collection's Add offers files, folders and notes like the library's, and what they bring joins it; a new audiobook series goes in it whole (2026-11-26)", async () => {
      const q = await page(browser, 390);
      const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "wp-into-"));
      fs.mkdirSync(path.join(dir, "Stories"));
      fs.writeFileSync(path.join(dir, "Stories", "one.md"), "# One\n\nThe first story.");
      fs.writeFileSync(path.join(dir, "Stories", "two.md"), "# Two\n\nThe second story.");
      fs.writeFileSync(path.join(dir, "three.md"), "# Three\n\nThe third story.");
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = { id: "sh1", url: "https://example.com/c", title: "Chapter", site: "example.com", savedAt: 1, minutes: 1, mode: "links", at: 0, finished: false, folder: "Shelf", folderAt: 1 };
        await S.writeIndex([c]);
        await S.writePage(c.id, "<!doctype html><html><body><p>x</p></body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => {
        Object.defineProperty(window.Waypage.platform.files, "canLink", { get: () => false, configurable: true });
        openFolder("Shelf");
      });
      await q.click("#folderAdd");
      assert.deepStrictEqual(await q.locator("#batchView .batch-file .row-label").allTextContents(), ["Add a file", "Add a folder", "New note"]);
      assert.ok(/joins Shelf/.test(await q.locator("#batchView .batch-file .meta").textContent()));
      let chooser = q.waitForEvent("filechooser");
      await q.locator("#batchView .row", { hasText: "Add a folder" }).click();
      await (await chooser).setFiles(path.join(dir, "Stories"));
      await until(q, () => state.pages.length === 3 && !runs.size && state.pages.every((p) => p.folder === "Shelf"));
      await until(q, () => !state.batch && state.folder === "Shelf");
      await q.click("#folderAdd");
      chooser = q.waitForEvent("filechooser");
      await q.locator("#batchView .row", { hasText: "Add a file" }).click();
      await (await chooser).setFiles(path.join(dir, "three.md"));
      await until(q, () => state.pages.length === 4 && state.pages.every((p) => p.folder === "Shelf"));
      assert.deepStrictEqual(await q.evaluate(async () => (await C.store.readIndex()).filter((p) => p.folder === "Shelf").length), 4);
      // A folder of book folders is a new series: it goes into Shelf whole.
      await q.evaluate(() => {
        const F = window.Waypage.platform.files, A = window.Waypage.platform.audio;
        Object.defineProperty(A, "native", { get: () => true, configurable: true });
        A.probe = async () => ({ duration: 60000 });
        F.release = async () => {};
        F.blob = async () => new Blob([new Uint8Array(16)]);
        F.pickFolder = async () => ({ ref: "tree:saga", name: "saga" });
        F.scan = async () => ({ ok: true, name: "The Saga", files: ["Book 1/01.mp3", "Book 2/01.mp3"].map((path) => ({ ref: "tree:saga/" + path, path, name: "01.mp3", size: 10 })) });
      });
      await q.evaluate(() => addInto("Shelf", addAudiobookFolder));
      const saga = await q.evaluate(() => ({ series: isSeriesFolder("The Saga"), host: seriesHost("The Saga"), n: folderPages("The Saga").length, shelf: folderPages("Shelf").length }));
      assert.deepStrictEqual(saga, { series: true, host: "Shelf", n: 2, shelf: 4 });
      // Into a series, the books go in themselves.
      await q.evaluate(() => { markSeries("Shelf", true, null); window.Waypage.platform.files.pickFolder = async () => ({ ref: "tree:more", name: "more" }); });
      await q.evaluate(() => addInto("Shelf", addAudiobookFolder));
      assert.strictEqual(await q.evaluate(() => folderPages("Shelf").length), 6);
      const errors = q.errors.filter((e) => !/waypage-fetch/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
      fs.rmSync(dir, { recursive: true, force: true });
    });

    // CONTRIBUTING "Explain less": a ? only where Daniel agreed to one.
    await test("More speech engines (Kokoro): Download starts the one pressed, and is pressable when nothing else is downloading", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => {
        window.asked = [];
        const st = { supported: true, engine: "app", use: "", busy: "", step: "", done: 0, total: 0, packs: [
          { id: "v019", title: "Kokoro 0.19", note: "English", bytes: 98.5e6, ready: false, size: 0, voices: 11 },
          { id: "v10", title: "Kokoro 1.0", note: "8 languages", bytes: 350e6, ready: false, size: 0, voices: 53 }] };
        Object.defineProperty(C.platform.speech, "kokoro", { value: async (action, id) => { if (action) window.asked.push(action + " " + id); return action ? null : JSON.parse(JSON.stringify(st)); } });
        openSettings();
        openSection("kokoro");
      });
      const btn = q.locator(".kokoro-row", { hasText: "Kokoro 1.0" }).getByRole("button", { name: "Download" });
      await btn.waitFor();
      assert.strictEqual(await q.evaluate(() => /\bnull\b/.test(document.querySelector(".kokoro-slot").textContent)), false, "\"null\" shows on the screen");
      assert.strictEqual(await btn.isDisabled(), false);
      await btn.click();
      await until(q, () => window.asked.length > 0);
      assert.deepStrictEqual(await q.evaluate(() => window.asked), ["download v10"]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("More speech engines (Piper): a voice per language, downloaded, then picked for its language", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => {
        window.asked = [];
        window.st = { supported: true, engine: "app", use: "", busy: "", step: "", done: 0, total: 0, packs: [
          { id: "v019", title: "Kokoro 0.19", note: "English", bytes: 98.5e6, ready: false, size: 0, voices: 11, languages: ["en"] }],
          piper: [
            { id: "fr_FR-siwis-medium", lang: "fr-FR", speaker: "siwis", gender: "f", voice: "piper-f_siwis", bytes: 64e6, ready: false, size: 0 },
            { id: "de_DE-thorsten-medium", lang: "de-DE", speaker: "thorsten", gender: "m", voice: "piper-m_thorsten", bytes: 64e6, ready: false, size: 0 }] };
        Object.defineProperty(C.platform.speech, "kokoro", { value: async (action, id) => {
          if (action) { window.asked.push(action + " " + id); if (action === "remove") window.st.piper.find((v) => v.id === id).ready = false; return null; }
          return JSON.parse(JSON.stringify(window.st));
        } });
        openSettings();
        openSection("kokoro");
      });
      const row = q.locator(".piper-row", { hasText: "German" });
      await row.waitFor();
      assert.deepStrictEqual((await q.locator(".piper-row .choice-label").allInnerTexts()).map((x) => x.trim()), ["French", "German"]);
      assert.ok(/Thorsten · male/.test(await row.innerText()));
      await row.getByRole("button", { name: "Download" }).click();
      await until(q, () => window.asked.length > 0);
      assert.deepStrictEqual(await q.evaluate(() => window.asked), ["download de_DE-thorsten-medium"]);
      await q.evaluate(() => { window.st.piper[1].ready = true; window.st.piper[1].size = 70e6; renderSection(); });
      await until(q, () => (JSON.parse(localStorage.getItem("waypage.aloudEngine") || "{}")).de === "app");
      assert.strictEqual(await q.evaluate(() => JSON.parse(localStorage.getItem("waypage.aloudVoice") || "{}")["app|de"]), "piper-m_thorsten");
      q.on("dialog", (d) => d.accept());
      await q.getByRole("button", { name: "Delete German" }).click();
      await until(q, () => !("de" in JSON.parse(localStorage.getItem("waypage.aloudEngine") || "{}")));
      assert.strictEqual(await q.evaluate(() => JSON.parse(localStorage.getItem("waypage.aloudVoice") || "{}")["app|de"]), undefined);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a drop-down too long for its sheet opens right at its button, and one at a time", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ROOT + "test/fixtures/chapters.html");
      await q.press("#saveUrl", "Enter");
      await q.locator(".page-card", { hasText: "Night Crossing" }).first().click();
      await q.locator("#readerView:not([hidden])").waitFor();
      await q.click("#readerAa");
      await q.locator("#readingSheet .sheet-tabs .seg-face", { hasText: "Text" }).click();
      await q.evaluate(() => {
        const make = (id) => { const d = dropdown({ label: id, options: Array.from({ length: 30 }, (_, i) => ({ value: "v" + i, label: "Voice " + i })), value: "v0", onpick() {} }); d.id = id; return d; };
        document.querySelector('#readingSheet .rc-part:not([hidden])').prepend(make("ddA"), make("ddB"));
      });
      await q.locator("#ddA .dropdown-btn").click();
      await q.waitForTimeout(400);
      const at = await q.evaluate(() => { const b = document.querySelector("#ddA .dropdown-btn").getBoundingClientRect(), m = document.querySelector("#ddA .dropdown-menu").getBoundingClientRect(); return [b.top, b.bottom, m.top, m.bottom]; });
      assert.ok((at[2] >= at[1] && at[2] - at[1] < 20) || (at[3] <= at[0] && at[0] - at[3] < 20), "the menu isn't at its button: " + at.map(Math.round).join(","));
      assert.ok(at[3] <= 844 && at[2] >= 0, "the menu runs off the screen");
      await q.evaluate(() => document.querySelector("#ddB .dropdown-btn").click());
      await q.waitForTimeout(400);
      assert.deepStrictEqual(await q.evaluate(() => [...document.querySelectorAll(".dropdown-menu")].filter((m) => m.style.pointerEvents !== "none").map((m) => m.parentElement.id)), ["ddB"]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    // Android's status and navigation bars, which the app draws behind.
    const barsOn = async (q, insets) => {
      const cdp = await q.context().newCDPSession(q);
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets });
      await until(q, (b) => safeInsets().bottom === b, insets.bottom);
    };
    // Where a menu and its last row (scrolled to) sit, once it has settled.
    const lastRow = async (q, menu, row) => {
      await q.waitForTimeout(500);
      return q.evaluate(([menu, row]) => {
        const m = document.querySelector(menu);
        m.scrollTop = m.scrollHeight;
        const r = m.getBoundingClientRect(), l = [...m.querySelectorAll(row)].pop().getBoundingClientRect();
        return { top: Math.round(r.top), bottom: Math.round(r.bottom), row: Math.round(l.bottom) };
      }, [menu, row]);
    };

    await test("a menu stays clear of the phone's navigation and status bars", async () => {
      const q = await page(browser, 390);
      await barsOn(q, { top: 32, bottom: 48 });
      const long = (id, host, pad, n) => q.evaluate(([id, host, pad, n]) => {
        const d = dropdown({ label: id, cls: "field-pick", options: Array.from({ length: n }, (_, i) => ({ value: "v" + i, label: "Collection " + i })), value: "v0", onpick() {} });
        d.id = id;
        document.querySelector(host).prepend(el("div", { style: "flex:none;height:" + pad + "px" }), d);
      }, [id, host, pad, n]);
      // On a screen: Save with options' Collection list.
      await q.click("#severalBtn");
      await q.locator("#batchView:not([hidden])").waitFor();
      await long("ddScreen", "#batchView .screen-body", 250, 14);
      await q.click("#ddScreen .dropdown-btn");
      let at = await lastRow(q, "#ddScreen .dropdown-menu", ".dropdown-item");
      assert.ok(at.bottom <= 844 - 48 && at.row <= 844 - 48, "under the navigation bar: " + JSON.stringify(at));
      // In a sheet too short for it, down and up.
      await q.evaluate(() => { document.body.append(el("div", { class: "sheet", id: "shortSheet", style: "overflow-y:auto;height:200px;bottom:auto;top:200px" })); });
      await long("ddSheet", "#shortSheet", 0, 30);
      await q.evaluate(() => document.querySelector("#ddSheet .dropdown-btn").click());
      at = await lastRow(q, "#ddSheet .dropdown-menu", ".dropdown-item");
      assert.ok(at.top > 200 && at.bottom <= 844 - 48 && at.row <= 844 - 48, "the sheet's menu is under the navigation bar: " + JSON.stringify(at));
      await q.evaluate(() => { document.querySelector("#ddSheet .dropdown-btn").click(); document.querySelector("#shortSheet").style.top = "600px"; });
      await until(q, () => !document.querySelector("#ddSheet .dropdown-menu"));
      await q.evaluate(() => document.querySelector("#ddSheet .dropdown-btn").click());
      at = await lastRow(q, "#ddSheet .dropdown-menu", ".dropdown-item");
      assert.ok(at.bottom <= 620 && at.top >= 32, "the sheet's menu is under the status bar: " + JSON.stringify(at));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a collection's and a clip's own menus stay clear of the navigation bar", async () => {
      const q = await page(browser, 1280);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await q.locator("#library .page-card").first().waitFor();
      await barsOn(q, { top: 32, bottom: 48 });
      await q.evaluate(() => { const n = document.querySelector("#library .page-card"); clipMenu(n, 600, innerHeight - 4); });
      let at = await lastRow(q, ".pop-menu", ".pop-item");
      assert.ok(at.bottom <= 800 - 48 && at.row <= 800 - 48 && at.top >= 32, "the clip's menu is under a bar: " + JSON.stringify(at));
      await q.evaluate(async () => { closeClipMenu(true); state.pages[0].folder = "Shelf"; openFolder("Shelf"); });
      await q.setViewportSize({ width: 844, height: 390 });
      await q.click("#folderMore");
      at = await lastRow(q, "#folderPop", ".pop-item");
      assert.ok(at.bottom <= 390 - 48 && at.row <= 390 - 48, "the collection's menu is under the navigation bar: " + JSON.stringify(at));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a drag in a drop-down moves only its list: not the page, not a pull to check (2026-11)", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => {
        Object.defineProperty(C.platform, "canFetchPages", { get: () => true, configurable: true });
        C.discover.sources.forEach((s) => { s.browse = async () => Array.from({ length: 12 }, (_, i) => ({ id: s.key + i, title: "Story " + i, url: "https://example.org/" + i, tags: [], chapters: 3, cover: "" })); });
        dzReadRR = async () => {}; dzReadWiki = async () => {};
        goPlace("discover"); dzPick = "stories"; dzOpenSite("rr");
      });
      await until(q, () => document.querySelectorAll(".dz-grid .dz-book").length > 0 && !dz.busy && !dz.grid.busy);
      // Discover may draw again as it settles, which puts the menu away.
      await until(q, () => { if (!document.querySelector(".dropdown-menu")) document.querySelector(".dz-genre .dropdown-btn").click(); return !!document.querySelector(".dropdown-menu"); });
      await q.waitForTimeout(400);
      await until(q, () => !!document.querySelector(".dropdown-menu"));
      const cdp = await ctx.newCDPSession(q);
      // The genre's menu sits beside the list's drop-down: drag inside it.
      const x = await q.evaluate(() => { const r = document.querySelector(".dropdown-menu").getBoundingClientRect(); return Math.round(r.left + r.width / 2); });
      const drag = async (y0, y1) => {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: y0 }] });
        for (let i = 1; i <= 10; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y0 + (y1 - y0) * i / 10 }] }); await q.waitForTimeout(16); }
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await q.waitForTimeout(300);
      };
      const at = () => q.evaluate(() => { const m = document.querySelector(".dropdown-menu"); return { y: scrollY, top: m ? m.scrollTop : -1, end: m ? m.scrollHeight - m.clientHeight : -1, pull: $("pullHint").style.height }; });
      // A list longer than its menu shows a scroll bar and a fade where there's more.
      const hints = () => q.evaluate(() => { const m = document.querySelector(".dropdown-menu"); return { bar: !!m.querySelector(".dropdown-thumb"), top: m.querySelector(".dropdown-fade.top").classList.contains("on"), end: m.querySelector(".dropdown-fade.end").classList.contains("on") }; });
      assert.deepStrictEqual(await hints(), { bar: true, top: false, end: true });
      // Pulled down at the top of the page and of the list: no pull to check.
      await drag(320, 640);
      let s = await at();
      assert.ok(s.top === 0 && s.y === 0 && !parseFloat(s.pull || "0"), JSON.stringify(s));
      // Up past the list's end: the list ends there, the page stays.
      for (let i = 0; i < 3; i++) await drag(640, 300);
      s = await at();
      assert.ok(s.end > 0 && s.top >= s.end - 1 && s.y === 0, JSON.stringify(s));
      assert.deepStrictEqual(await hints(), { bar: true, top: true, end: false });
      await ctx.close();
    });

    await test("Speech engine lists each downloaded Kokoro version, and picking one puts it in use", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => {
        window.asked = [];
        const st = { supported: true, engine: "app", use: "v019", busy: "", step: "", done: 0, total: 0, packs: [
          { id: "v019", title: "Kokoro 0.19", note: "English", bytes: 98.5e6, ready: true, size: 1, voices: 11 },
          { id: "v10", title: "Kokoro 1.0", note: "8 languages", bytes: 350e6, ready: true, size: 1, voices: 53 },
          { id: "v11", title: "Kokoro 1.1", note: "English and Chinese", bytes: 140e6, ready: false, size: 0, voices: 103 }] };
        const sp = C.platform.speech;
        Object.defineProperty(sp, "kokoro", { value: async (action, id) => { if (action) { window.asked.push(action + " " + id); if (action === "use") st.use = id; return null; } return JSON.parse(JSON.stringify(st)); } });
        Object.defineProperty(sp, "engines", { value: async () => ({ engines: [{ name: "g", label: "Google" }, { name: "app", label: "Kokoro" }], default: "g" }) });
        Object.defineProperty(sp, "voices", { value: async () => [] });
        openSettings();
        openSection("reading");
      });
      const btn = q.getByRole("button", { name: /^Speech engine/ });
      await btn.waitFor();
      await btn.click();
      const names = await q.locator(".dropdown-menu .dropdown-item").allInnerTexts();
      assert.deepStrictEqual(names.map((x) => x.trim()), ["All", "Phone's default (Google)", "Kokoro 0.19", "Kokoro 1.0"]);
      await q.locator(".dropdown-menu .dropdown-item", { hasText: "Kokoro 1.0" }).click();
      await until(q, () => window.asked.length > 0);
      assert.deepStrictEqual(await q.evaluate(() => window.asked), ["use v10"]);
      await until(q, () => Object.values(JSON.parse(localStorage.getItem("waypage.aloudEngine") || "{}")).includes("app"));
      await until(q, () => /Kokoro 1\.0/.test(document.querySelector("[aria-label^='Speech engine']").getAttribute("aria-label")));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Speech engine lists the language's Piper voice, and picking it picks that voice", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => {
        window.asked = [];
        const st = { supported: true, engine: "app", use: "v019", busy: "", step: "", done: 0, total: 0, packs: [
          { id: "v019", title: "Kokoro 0.19", note: "English", bytes: 98.5e6, ready: true, size: 1, voices: 11, languages: ["en"] }],
          piper: [{ id: "en_US-test-medium", lang: "en-US", speaker: "test", gender: "f", voice: "piper-f_test", bytes: 64e6, ready: true, size: 1 },
            { id: "de_DE-thorsten-medium", lang: "de-DE", speaker: "thorsten", gender: "m", voice: "piper-m_thorsten", bytes: 64e6, ready: true, size: 1 }] };
        const sp = C.platform.speech;
        Object.defineProperty(sp, "kokoro", { value: async (action, id) => { if (action) { window.asked.push(action + " " + id); return null; } return JSON.parse(JSON.stringify(st)); } });
        Object.defineProperty(sp, "engines", { value: async () => ({ engines: [{ name: "g", label: "Google" }, { name: "app", label: "Kokoro" }], default: "g" }) });
        Object.defineProperty(sp, "voices", { value: async () => [] });
        Object.defineProperty(navigator, "language", { value: "en-US" });
        openSettings();
        openSection("reading");
      });
      const btn = q.getByRole("button", { name: /^Speech engine/ });
      await btn.waitFor();
      await btn.click();
      const names = await q.locator(".dropdown-menu .dropdown-item").allInnerTexts();
      assert.deepStrictEqual(names.map((x) => x.trim()), ["All", "Phone's default (Google)", "Kokoro 0.19", "Piper"]);
      await q.locator(".dropdown-menu .dropdown-item", { hasText: "Piper" }).click();
      await until(q, () => JSON.parse(localStorage.getItem("waypage.aloudVoice") || "{}")["app|en"] === "piper-f_test");
      assert.deepStrictEqual(await q.evaluate(() => window.asked), [], "Piper isn't a Kokoro pack to put in use");
      await until(q, () => /Piper/.test(document.querySelector("[aria-label^='Speech engine']").getAttribute("aria-label")));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Voice lists only the picked side of Waypage's engine: Kokoro's voices or Piper's", async () => {
      const q = await page(browser, 390);
      const voices = async () => {
        const btn = q.getByRole("button", { name: /^Voice/ });
        await btn.waitFor();
        await btn.click();
        const names = (await q.locator(".dropdown-menu .dropdown-item").allInnerTexts()).map((x) => x.trim());
        await q.keyboard.press("Escape");
        return names;
      };
      await q.evaluate(() => {
        const st = { supported: true, engine: "app", use: "v019", busy: "", step: "", done: 0, total: 0, packs: [
          { id: "v019", title: "Kokoro 0.19", note: "English", bytes: 98.5e6, ready: true, size: 1, voices: 11, languages: ["en"] }],
          piper: [{ id: "en_US-test-medium", lang: "en-US", speaker: "test", gender: "f", voice: "piper-f_test", bytes: 64e6, ready: true, size: 1 }] };
        const sp = C.platform.speech;
        Object.defineProperty(sp, "kokoro", { value: async (action) => (action ? null : JSON.parse(JSON.stringify(st))) });
        Object.defineProperty(sp, "engines", { value: async () => ({ engines: [{ name: "g", label: "Google" }, { name: "app", label: "Kokoro" }], default: "g" }) });
        Object.defineProperty(sp, "voices", { value: async (engine) => engine === "app"
          ? [{ id: "kokoro-af_heart", name: "kokoro-af_heart", lang: "en-US" }, { id: "piper-f_test", name: "piper-f_test", lang: "en-US" }]
          : [{ id: "g-en", name: "Google English", lang: "en-US" }] });
        Object.defineProperty(navigator, "language", { value: "en-US" });
        localStorage.setItem("waypage.aloudEngine", JSON.stringify({ en: "app" }));
        openSettings();
        openSection("reading");
      });
      const kokoro = await voices();
      assert.ok(kokoro.some((x) => /^Heart/.test(x)) && !kokoro.some((x) => /Piper/.test(x)), kokoro.join(", "));
      await q.getByRole("button", { name: /^Speech engine/ }).click();
      await q.locator(".dropdown-menu .dropdown-item", { hasText: "Piper" }).click();
      await until(q, () => /Piper/.test(document.querySelector("[aria-label^='Speech engine']").getAttribute("aria-label")));
      const piper = await voices();
      assert.ok(piper.length === 1 && /Piper/.test(piper[0]), piper.join(", "));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Narrate's next while the paragraph is still being made moves on, lights the new one and runs a streak over its words", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ROOT + "test/fixtures/article.html");
      await q.press("#saveUrl", "Enter");
      await until(q, () => state.pages.length >= 1);
      await q.evaluate(() => openPage(state.pages[0].id));
      await until(q, () => state.open && !document.getElementById("readerFrame").classList.contains("unready"));
      await q.evaluate(() => {
        window.sought = [];
        const S = window.Waypage.platform.speech;
        S.play = async () => {}; S.seek = async (i) => { sought.push(i); }; S.pause = async () => {}; S.stop = async () => {};
        startAloud(0);
        aloudThinking(true);
      });
      await until(q, () => !!window.Waypage.reader.frameDoc.querySelector(".co-speaking.co-loading .co-streak-text"));
      const first = await q.evaluate(() => aloud.index);
      await q.evaluate(() => { moveAloud(1); aloudThinking(true); moveAloud(1); aloudThinking(true); });
      const two = await q.evaluate(() => ({ sought: sought.slice(), lit: window.Waypage.reader.frameDoc.querySelectorAll(".co-speaking").length, loading: window.Waypage.reader.frameDoc.querySelectorAll(".co-loading").length }));
      assert.strictEqual(two.sought.length, 2, "both presses count");
      assert.ok(two.sought[1] > two.sought[0] && two.sought[0] > first, JSON.stringify(two));
      assert.deepStrictEqual([two.lit, two.loading], [1, 1], "one paragraph lit, and only it has the streak");
      await until(q, () => !!window.Waypage.reader.frameDoc.querySelector(".co-speaking.co-loading .co-streak-text"));
      await q.evaluate(() => aloudThinking(false));
      assert.strictEqual(await q.evaluate(() => window.Waypage.reader.frameDoc.querySelectorAll(".co-loading, .co-streaks").length), 0, "the streak goes once the sound comes");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Narrate lights words between line breaks under all the words, not over the line above", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ROOT + "test/fixtures/article.html");
      await q.press("#saveUrl", "Enter");
      await until(q, () => state.pages.length >= 1);
      await q.evaluate(() => openPage(state.pages[0].id));
      await until(q, () => state.open && !document.getElementById("readerFrame").classList.contains("unready"));
      const out = await q.evaluate(() => {
        const R = window.Waypage.reader, d = R.frameDoc, w = R.frameWin;
        const div = d.createElement("div");
        div.innerHTML = "First run of words that wraps on a phone.<br>Second run, the one read, long enough to wrap over a few lines on a phone.<br>Third run.";
        d.body.append(div);
        delete d.body.dataset.coRuns;
        R.readable();
        const runs = [...d.querySelectorAll(".co-run")], texts = R.readable();
        const i = texts.findIndex((t) => t.startsWith("Second run"));
        R.light(i);
        const el = runs.find((r) => r.textContent.startsWith("Second run"));
        const r = d.createRange();
        r.selectNodeContents(el);
        const lines = new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size;
        const layer = d.querySelector(".co-glow"), boxes = layer ? [...layer.children] : [];
        // Under the words: beside <body>, behind it, one box a line, each
        // over its own line.
        const under = !!layer && layer.parentNode === d.documentElement && w.getComputedStyle(layer).zIndex === "-1";
        const over = boxes.every((b) => { const q = b.getBoundingClientRect(); return [...r.getClientRects()].some((t) => Math.abs(t.top - q.top) < 2 && t.left >= q.left - 1 && t.right <= q.right + 1); });
        const lit = { painted: el.classList.contains("co-painted"), bg: w.getComputedStyle(el).backgroundColor, hl: w.CSS.highlights.has("co-lit"), under, over, perLine: boxes.length > 1 && boxes.length <= lines };
        R.light(0);
        return { lit, after: { hl: w.CSS.highlights.has("co-lit"), glow: !!d.querySelector(".co-glow"), painted: d.querySelectorAll(".co-painted").length, block: !d.querySelector(".co-speaking").classList.contains("co-inline") } };
      });
      assert.deepStrictEqual(out, { lit: { painted: true, bg: "rgba(0, 0, 0, 0)", hl: true, under: true, over: true, perLine: true }, after: { hl: false, glow: false, painted: 0, block: true } });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Pauses shows only for Kokoro and Piper, and moving it sets the native side's", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => {
        window.paused = [];
        const st = { supported: true, engine: "app", use: "v019", busy: "", step: "", done: 0, total: 0, pauses: 1.5, packs: [
          { id: "v019", title: "Kokoro 0.19", note: "English", bytes: 98.5e6, ready: true, size: 1, voices: 11, languages: ["en"] }] };
        const sp = C.platform.speech;
        Object.defineProperty(sp, "kokoro", { value: async (action) => (action ? null : JSON.parse(JSON.stringify(st))) });
        Object.defineProperty(sp, "pauses", { value: async (v) => { window.paused.push(v); } });
        Object.defineProperty(sp, "engines", { value: async () => ({ engines: [{ name: "g", label: "Google" }, { name: "app", label: "Kokoro" }], default: "g" }) });
        Object.defineProperty(sp, "voices", { value: async () => [] });
        Object.defineProperty(navigator, "language", { value: "en-US" });
        openSettings();
        openSection("reading");
      });
      await q.getByRole("button", { name: /^Speech engine/ }).waitFor();
      assert.strictEqual(await q.getByRole("slider", { name: "Pauses" }).count(), 0, "the phone's engine sets its own pauses");
      await q.getByRole("button", { name: /^Speech engine/ }).click();
      await q.locator(".dropdown-menu .dropdown-item", { hasText: "Kokoro 0.19" }).click();
      const slider = q.getByRole("slider", { name: "Pauses" });
      await slider.waitFor();
      assert.strictEqual(await slider.inputValue(), "1.5");
      await slider.fill("0.7");
      await until(q, () => window.paused.length === 1);
      assert.deepStrictEqual(await q.evaluate(() => window.paused), [0.7]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Speech engine All lists every engine's voices, and picking one switches to its engine", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => {
        const st = { supported: true, engine: "app", use: "v019", busy: "", step: "", done: 0, total: 0, packs: [
          { id: "v019", title: "Kokoro 0.19", note: "English", bytes: 98.5e6, ready: true, size: 1, voices: 11, languages: ["en"] }] };
        const lists = {
          "": [{ id: "g1", name: "en-us-x-iol-local", lang: "en-US" }, { id: "g2", name: "en-gb-x-gba-local", lang: "en-GB" }, { id: "gd", name: "de-de-x-nfh-local", lang: "de-DE" }],
          app: [{ id: "kokoro-af_heart", name: "kokoro-af_heart", lang: "en-US" }],
        };
        const sp = C.platform.speech;
        Object.defineProperty(sp, "kokoro", { value: async (action) => (action ? null : JSON.parse(JSON.stringify(st))) });
        Object.defineProperty(sp, "engines", { value: async () => ({ engines: [{ name: "g", label: "Google" }, { name: "app", label: "Kokoro" }], default: "g" }) });
        Object.defineProperty(sp, "voices", { value: async (engine) => lists[engine || ""] || [] });
        Object.defineProperty(navigator, "language", { value: "en-US" });
        openSettings();
        openSection("reading");
      });
      const voiceNames = async () => {
        await q.locator("#sectionView").getByRole("button", { name: /^Voice/ }).click();
        const names = (await q.locator(".dropdown-menu .dropdown-item").allInnerTexts()).map((x) => x.trim());
        await q.keyboard.press("Escape");
        await until(q, () => !document.querySelector(".dropdown-menu"));
        return names;
      };
      await q.getByRole("button", { name: /^Speech engine/ }).waitFor();
      await q.locator("#sectionView").getByRole("button", { name: /^Voice/ }).waitFor();
      assert.ok(!(await voiceNames()).some((x) => /Heart/.test(x)), "one engine shows only its voices");
      await q.getByRole("button", { name: /^Speech engine/ }).click();
      await q.locator(".dropdown-menu .dropdown-item", { hasText: /^\s*All\s*$/ }).click();
      await until(q, () => /All/.test((document.querySelector("[aria-label^='Speech engine']") || {}).getAttribute?.("aria-label") || ""));
      await q.locator("#sectionView").getByRole("button", { name: /^Voice/ }).waitFor();
      const all = await voiceNames();
      assert.ok(all.some((x) => /Heart/.test(x)) && all.filter((x) => /^Voice \d/.test(x)).length === 2, all.join(", "));
      assert.ok(!all.some((x) => /de/i.test(x) && /nfh/.test(x)), "other languages stay out");
      await q.locator("#sectionView").getByRole("button", { name: /^Voice/ }).click();
      await q.locator(".dropdown-menu .dropdown-item", { hasText: "Heart" }).click();
      await until(q, () => JSON.parse(localStorage.getItem("waypage.aloudEngine") || "{}").en === "app");
      assert.strictEqual(await q.evaluate(() => JSON.parse(localStorage.getItem("waypage.aloudVoice") || "{}")["app|en"]), "kokoro-af_heart");
      assert.match(await q.locator("[aria-label^='Speech engine']").getAttribute("aria-label"), /All/, "All stays picked");
      assert.match(await q.locator("#sectionView button[aria-label^='Voice']").getAttribute("aria-label"), /Heart/);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("the reader sheet's Narrate tab keeps its rows after another engine is picked, and a downloaded Kokoro has a bin", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ROOT + "test/fixtures/chapters.html");
      await q.press("#saveUrl", "Enter");
      await q.locator(".page-card", { hasText: "Night Crossing" }).first().click();
      await q.locator("#readerView:not([hidden])").waitFor();
      await q.evaluate(() => {
        const st = { supported: true, engine: "app", use: "v019", busy: "", step: "", done: 0, total: 0, packs: [
          { id: "v019", title: "Kokoro 0.19", note: "English", bytes: 98.5e6, ready: true, size: 1, voices: 11 }] };
        const sp = C.platform.speech;
        Object.defineProperty(sp, "available", { value: true });
        Object.defineProperty(sp, "kokoro", { value: async (action) => (action ? null : JSON.parse(JSON.stringify(st))) });
        Object.defineProperty(sp, "engines", { value: async () => ({ engines: [{ name: "g", label: "Google" }, { name: "app", label: "Kokoro" }], default: "g" }) });
        Object.defineProperty(sp, "voices", { value: async () => [] });
      });
      await q.click("#readerAa");
      await q.locator("#readingSheet .sheet-tabs .seg-face", { hasText: "Narrate" }).click();
      const btn = q.locator("#readingSheet").getByRole("button", { name: /^Speech engine/ });
      await btn.click();
      await q.locator(".dropdown-menu .dropdown-item", { hasText: "Kokoro 0.19" }).click();
      await until(q, () => /Kokoro 0\.19/.test((document.querySelector("#readingSheet [aria-label^='Speech engine']") || {}).getAttribute?.("aria-label") || ""));
      assert.ok(await q.locator("#readingSheet").getByRole("button", { name: /^Speech engine/ }).isVisible(), "the Narrate tab emptied");
      assert.ok(await q.locator("#readingSheet").getByRole("button", { name: "More speech engines" }).isVisible());
      await q.locator("#readingSheet").getByRole("button", { name: "More speech engines" }).click();
      await q.getByRole("button", { name: "Delete Kokoro 0.19" }).waitFor();
      assert.strictEqual(await q.locator(".kokoro-slot").getByText("In use").count(), 0);
      // It's over the clip, not under it, and Back goes back to the clip's Narrate tab.
      await until(q, () => !!document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest("#sectionView"));
      await q.goBack();
      await until(q, () => !state.settings && state.sheet === "reading" && !document.getElementById("sectionView").checkVisibility());
      assert.strictEqual(await q.evaluate(() => !!(state.open && document.elementFromPoint(innerWidth / 2, 60).closest("#readerView"))), true, "Back left the clip");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Get more voices lives in More speech engines, one per phone engine, not in Narrate", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => {
        window.asked = [];
        const sp = C.platform.speech;
        Object.defineProperty(sp, "available", { value: true });
        Object.defineProperty(sp, "kokoro", { value: async () => ({ supported: true, engine: "app", use: "", busy: "", step: "", done: 0, total: 0, packs: [] }) });
        Object.defineProperty(sp, "engines", { value: async () => ({ engines: [{ name: "g", label: "Google" }, { name: "s", label: "Samsung" }, { name: "app", label: "Kokoro" }], default: "g" }) });
        Object.defineProperty(sp, "voices", { value: async () => [] });
        Object.defineProperty(sp, "moreVoices", { value: async (e) => { window.asked.push(e); return true; } });
        openSettings();
        openSection("reading");
      });
      await q.locator("#sectionView").getByRole("button", { name: "More speech engines" }).waitFor();
      assert.strictEqual(await q.locator("#sectionView").getByRole("button", { name: "Get more voices" }).count(), 0, "Get more voices is still in Narrate");
      await q.locator("#sectionView").getByRole("button", { name: "More speech engines" }).click();
      const row = q.locator(".kokoro-slot .row", { hasText: "Samsung" });
      await row.getByRole("button", { name: "Get more voices" }).click();
      assert.deepStrictEqual(await q.evaluate(() => window.asked), ["s"]);
      assert.strictEqual(await q.locator(".kokoro-slot .row", { hasText: /^Kokoro$/ }).count(), 0, "Waypage's own engine is listed as a phone engine");
      assert.strictEqual(await q.locator(".kokoro-slot").getByRole("button", { name: "Get more voices" }).count(), 2);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("The changelog is a page in Settings' window on a big screen, its own screen on a phone", async () => {
      const q = await page(browser, 1280);
      await q.click("#settingsBtn");
      await q.locator("#settingsView .nav-row", { hasText: "About" }).click();
      await q.locator("#sectionBody .nav-row", { hasText: "Changelog" }).click();
      await q.waitForSelector("#settingsWin #sectionBody .news-entry");
      assert.strictEqual(await q.textContent("#sectionTitle"), "Changelog");
      assert.strictEqual(await q.isHidden("#newsView"), true);
      assert.strictEqual(await q.isVisible("#settingsWin"), true);
      await q.goBack();
      await q.waitForFunction(() => document.querySelector("#sectionTitle").textContent === "About");
      assert.strictEqual(await q.isVisible("#settingsWin"), true);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();

      const p = await page(browser, 390);
      await p.click("#settingsBtn");
      await p.locator(".nav-row", { hasText: "About" }).click();
      await p.locator("#sectionBody .nav-row", { hasText: "Changelog" }).click();
      await p.waitForSelector("#newsBody .news-entry");
      assert.strictEqual(await p.isVisible("#newsView"), true);
      assert.deepStrictEqual(p.errors, [], p.errors.join(" | "));
      await p.context().close();
    });

    await test("Settings keeps its ? marks to the agreed list (1.48.2)", async () => {
      const q = await page(browser, 390);
      const agreed = ["Your fonts", "Dictionaries", "Before you go offline", "Save from your browser", "Sync with GitHub",
        "Already syncing on another device?", "Back up to Google Drive", "Backups", "What goes in", "Restore", "Account", "Feeds", "Newsletters",
        "This browser", "Where your library is", "Actions", "Branches", "The report", "Lock", "Other apps"];
      const found = await q.evaluate(async () => {
        openSettings();
        const out = [];
        for (const k of Object.keys(SECTIONS)) {
          state.section = null;
          openSection(k);
          await new Promise((r) => setTimeout(r, 250));
          out.push(...[...document.querySelectorAll("#sectionBody .section-top .overline")].map((h) => k + " › " + h.textContent.trim()));
        }
        return out;
      });
      const extra = found.filter((t) => !agreed.includes(t.split(" › ")[1]));
      assert.deepStrictEqual(extra, [], "a ? that wasn't agreed: " + extra.join(", "));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Saving has the switch for making full images smaller, on by default (1.18.0)", async () => {
      const q = await page(browser, 390);
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Saving" }).click();
      const sw = q.locator("label.row", { hasText: "Make full images smaller" }).locator("input");
      await sw.waitFor();
      assert.strictEqual(await sw.isChecked(), true);
      assert.strictEqual(await q.evaluate(() => window.Waypage.save.compress), true);
      await sw.click();
      assert.strictEqual(await q.evaluate(() => window.Waypage.save.compress), false);
      assert.strictEqual(await q.evaluate(() => localStorage.getItem("waypage.compress")), "false");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Saving shows Images for feeds only while Images is Full images, and new feeds start with it (1.53.0)", async () => {
      const q = await page(browser, 390);
      const got = await q.evaluate(async () => {
        window.Waypage.platform.native = true;
        localStorage.setItem("waypage.images", "previews");
        openSettings();
        openSection("saving");
        const wait = () => new Promise((r) => setTimeout(r, 300));
        await wait();
        const shown = () => [...document.querySelectorAll("#sectionBody .pick-row")].some((r) => r.textContent.includes("Images for feeds"));
        const out = { before: shown(), feedsOnPreviews: feedImages() };
        const pick = async (row, text) => {
          row.querySelector(".dropdown-btn").click();
          await wait();
          [...document.querySelectorAll("#sectionBody .dropdown-item")].find((b) => b.textContent.includes(text)).click();
          await wait();
        };
        await pick(document.querySelector("#sectionBody .pick-row"), "Full images");
        out.afterFull = shown();
        out.feedsDefault = feedImages();
        const rows = [...document.querySelectorAll("#sectionBody .pick-row")];
        await pick(rows.find((r) => r.textContent.includes("Images for feeds")), "Links only");
        out.feedsLinks = feedImages();
        out.clips = JSON.parse(localStorage.getItem("waypage.images"));
        return out;
      });
      assert.deepStrictEqual(got, { before: false, feedsOnPreviews: "previews", afterFull: true, feedsDefault: "full", feedsLinks: "links", clips: "full" });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Speed goes up to 4× for Narrate and auto-scroll (1.53.0)", async () => {
      const q = await page(browser, 390);
      assert.strictEqual(await q.evaluate(() => RATE_MAX), 4);
      await q.context().close();
    });

    await test("the section being read names the Contents button; the bottom shows minutes left, the page in Pages, and the percent (1.37.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        let body = "<header class='co-head'><p class='co-meta'>example.com · saved 1 Jan 2026 · 20 min</p><h1>Clip</h1></header><p>Before any section.</p>";
        for (const s of ["First part", "Second part", "Third part"]) body += "<h2>" + s + "</h2>" + "<p>Words of this part, enough of them to fill a screen and then some more.</p>".repeat(30);
        const meta = { id: "secs01", url: "https://example.com/secs", title: "Clip", site: "example.com", savedAt: 100, minutes: 20, mode: "links", at: 0 };
        await window.Waypage.store.writeIndex([meta]);
        await window.Waypage.store.writePage("secs01", "<!doctype html><html><head></head><body>" + body + "</body></html>", meta);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => openPage("secs01"));
      await until(q, () => !document.getElementById("readerContents").hidden);
      const top = await q.evaluate(() => document.getElementById("readerNow").textContent);
      // The line over the title drops the length an older save wrote.
      assert.strictEqual(await q.evaluate(() => document.getElementById("readerFrame").contentDocument.querySelector(".co-meta").textContent), "example.com · saved 1 Jan 2026");
      await q.evaluate(() => { const w = document.getElementById("readerFrame").contentWindow; w.scrollTo(0, w.document.querySelectorAll("h2")[1].offsetTop + 400); });
      await until(q, () => document.getElementById("readerNow").textContent === "Second part");
      const scroll = await q.evaluate(() => ({ label: document.getElementById("readerContents").getAttribute("aria-label"), left: document.getElementById("readSection").innerText, pct: document.getElementById("readLeft").textContent }));
      assert.strictEqual(top, "Contents");
      assert.strictEqual(scroll.label, "Contents, now Second part");
      // A phone shows only the list icon; the name is for wider screens.
      const shown = await q.evaluate(() => ({ now: getComputedStyle(document.getElementById("readerNow")).display, wide: innerWidth >= 700 }));
      assert.strictEqual(shown.now === "none", !shown.wide, "section name display " + shown.now);
      assert.match(scroll.left, /^\d+ min left$/);
      assert.match(scroll.pct, /^\d+%$/);
      await q.evaluate(() => document.getElementById("readerView").classList.remove("bar-away"));
      await q.click("#readerContents");
      await q.locator("#readingSheet:not([hidden])").waitFor();
      assert.strictEqual(await q.locator(".contents-row[aria-current]").innerText(), "Second part");
      await q.evaluate(() => history.back());
      await q.evaluate(() => setReading({ layout: "pages" }));
      await until(q, () => !!document.querySelector("#readSection .read-page"));
      const paged = await q.evaluate(() => document.getElementById("readSection").innerText.split("\n"));
      assert.match(paged[0], /^\d+\/\d+$/);
      assert.match(paged[1], /^\d+ min left$/);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a book's own contents are listed when its chapter titles aren't headings (1.27.2)", async () => {
      const q = await page(browser, 390);
      const bytes = [...epubBytes()];
      const id = await q.evaluate(async (b) => {
        const file = new File([new Uint8Array(b)], "plain.epub", { type: "application/epub+zip" });
        const meta = await window.Waypage.files.bring(file, "epub", { has: () => false });
        const list = await window.Waypage.store.readIndex();
        await window.Waypage.store.writeIndex([meta, ...list]);
        return meta.id;
      }, bytes);
      await q.reload();
      await q.locator(".page-card", { hasText: "Plain Chapters" }).first().click();
      await q.locator("#readerView:not([hidden])").waitFor();
      await frameText(q).getByText("Words of the first part").first().waitFor();
      await until(q, () => !document.getElementById("readerContents").hidden);
      const heads = await q.evaluate(() => window.Waypage.reader.headings());
      assert.deepStrictEqual(heads.map((h) => h.text), ["The First Part", "A Later Scene", "The Second Part"]);
      assert.deepStrictEqual(heads.map((h) => h.level), [2, 3, 2]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a big book opens at its place first and fills in the rest behind it (Unreleased)", async () => {
      const q = await page(browser, 390);
      // 40 chapters of 60 KB: past the 2 MB a book is cut apart from.
      const files = [["mimetype", "application/epub+zip"], ["META-INF/container.xml", EPUB_FILES[1][1]]];
      let man = "", spine = "";
      for (let i = 0; i < 40; i++) {
        let body = "<h1>Chapter " + (i + 1) + "</h1>";
        for (let k = 0; body.length < 60000; k++) body += "<p>Words of chapter " + (i + 1) + ", paragraph " + k + ", long enough to wrap onto a few lines at phone width for the reader to lay out.</p>";
        files.push(["OEBPS/c" + i + ".xhtml", '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><body>' + body + "</body></html>"]);
        man += '<item id="c' + i + '" href="c' + i + '.xhtml" media-type="application/xhtml+xml"/>';
        spine += '<itemref idref="c' + i + '"/>';
      }
      files.push(["OEBPS/book.opf", '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Long Road</dc:title></metadata><manifest>' + man + "</manifest><spine>" + spine + "</spine></package>"]);
      const bytes = [...zipOf(files)];
      const id = await q.evaluate(async (b) => {
        const file = new File([new Uint8Array(b)], "long.epub", { type: "application/epub+zip" });
        const meta = await window.Waypage.files.bring(file, "epub", { has: () => false });
        await window.Waypage.store.writeIndex([meta, ...(await window.Waypage.store.readIndex())]);
        return meta.id;
      }, bytes);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const shown = () => until(q, () => !document.getElementById("readerFrame").classList.contains("unready") && state.open);
      const whole = () => until(q, () => !window.Waypage.reader.filling);
      // Unread, it opens at its start and learns where its chapters start.
      await q.evaluate((id) => openPage(id), id);
      await shown();
      await whole();
      assert.strictEqual(await q.evaluate(() => window.Waypage.reader.headings().length), 40);
      await until(q, () => Object.keys(JSON.parse(localStorage.getItem("waypage.bookMaps") || "{}")).length === 1);
      // A scroll within 400 ms of the reader putting the page back isn't
      // the reader's own move, so it isn't kept as the place.
      await q.waitForTimeout(500);
      await q.frameLocator("#readerFrame").locator("#c30").evaluate((el) => { el.scrollIntoView(); el.ownerDocument.defaultView.scrollBy(0, 1500); });
      await until(q, () => /^Chapter 31$/.test(window.Waypage.reader.section()) && state.pages.find((x) => x.file).spot === window.Waypage.reader.spot());
      const left = await q.evaluate(() => state.pages.find((x) => x.file).spot);
      await q.evaluate(() => history.back());
      await until(q, () => !state.open);
      // Then at its place, with the rest still to come (on a slow phone).
      const cdp = await q.context().newCDPSession(q);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
      await q.evaluate((id) => openPage(id), id);
      await shown();
      const first = await q.evaluate(() => ({ filling: window.Waypage.reader.filling, spot: window.Waypage.reader.spot(), section: window.Waypage.reader.section(), empty: window.Waypage.reader.frameDoc.querySelectorAll("section[data-co-wait]").length }));
      assert.strictEqual(first.filling, true);
      assert.strictEqual(first.spot, left);
      assert.strictEqual(first.section, "Chapter 31");
      assert.ok(first.empty > 0, "chapters not cut");
      // Narrate waits for the whole book, then starts.
      await q.evaluate(() => { window.asked = 0; const go = window.startAloud; window.startAloud = function () { window.asked++; return go.apply(this, arguments); }; });
      await q.evaluate(() => toggleBar());
      await q.locator("#readerAloud").click();
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await whole();
      const after = await q.evaluate(() => ({ spot: window.Waypage.reader.spot(), empty: window.Waypage.reader.frameDoc.querySelectorAll("section[data-co-wait]").length, words: window.Waypage.reader.frameDoc.querySelector("#c0").textContent.length, contents: window.Waypage.reader.headings().length }));
      assert.strictEqual(after.empty, 0);
      assert.ok(after.words > 50000, "first chapter not filled");
      assert.strictEqual(after.contents, 40);
      assert.strictEqual(after.spot.split("/")[0], left.split("/")[0], after.spot + " vs " + left);
      await until(q, () => window.asked > 0);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Narrate on Continue reading starts in a big book still filling in (2026-12)", async () => {
      const q = await page(browser, 390);
      const files = [["mimetype", "application/epub+zip"], ["META-INF/container.xml", EPUB_FILES[1][1]]];
      let man = "", spine = "";
      for (let i = 0; i < 40; i++) {
        let body = "<h1>Chapter " + (i + 1) + "</h1>";
        for (let k = 0; body.length < 60000; k++) body += "<p>Words of chapter " + (i + 1) + ", paragraph " + k + ", long enough to wrap onto a few lines at phone width for the reader to lay out.</p>";
        files.push(["OEBPS/c" + i + ".xhtml", '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><body>' + body + "</body></html>"]);
        man += '<item id="c' + i + '" href="c' + i + '.xhtml" media-type="application/xhtml+xml"/>';
        spine += '<itemref idref="c' + i + '"/>';
      }
      files.push(["OEBPS/book.opf", '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Long Road</dc:title></metadata><manifest>' + man + "</manifest><spine>" + spine + "</spine></package>"]);
      const bytes = [...zipOf(files)];
      const id = await q.evaluate(async (b) => {
        const file = new File([new Uint8Array(b)], "long.epub", { type: "application/epub+zip" });
        const meta = await window.Waypage.files.bring(file, "epub", { has: () => false });
        await window.Waypage.store.writeIndex([meta, ...(await window.Waypage.store.readIndex())]);
        return meta.id;
      }, bytes);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate((id) => openPage(id), id);
      await until(q, () => !document.getElementById("readerFrame").classList.contains("unready") && state.open && !window.Waypage.reader.filling);
      await until(q, () => Object.keys(JSON.parse(localStorage.getItem("waypage.bookMaps") || "{}")).length === 1);
      await q.waitForTimeout(500);
      await q.frameLocator("#readerFrame").locator("#c30").evaluate((el) => { el.scrollIntoView(); el.ownerDocument.defaultView.scrollBy(0, 1500); });
      await until(q, () => /^Chapter 31$/.test(window.Waypage.reader.section()) && state.pages.find((x) => x.file).spot === window.Waypage.reader.spot());
      await q.evaluate(() => { state.pages.find((x) => x.file).readAt = Date.now(); history.back(); });
      await until(q, () => !state.open && document.querySelector(".continue .card-narrate"));
      await q.evaluate(() => {
        const sp = window.Waypage.platform.speech;
        sp.play = (o) => { window.played = o; return Promise.resolve(); };
        sp.stop = () => Promise.resolve();
      });
      const cdp = await q.context().newCDPSession(q);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
      await q.locator(".continue .card-narrate").click();
      await until(q, () => state.open && !document.getElementById("readerFrame").classList.contains("unready"));
      const early = await q.evaluate(() => window.Waypage.reader.filling);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await until(q, () => !!window.played, null, 20000);
      // From where the reader's own Narrate would start, through the
      // whole book, not just the chapters in when it was pressed.
      const got = await q.evaluate(() => {
        const R = window.Waypage.reader;
        R.readable();
        const items = window.played.items;
        return { start: window.played.blocks[window.played.start], own: R.firstShown().index, last: /chapter 40,/.test(items[items.length - 1]), places: aloud.places.length, reading: aloud.state };
      });
      assert.ok(early, "the book wasn't still filling in");
      assert.ok(got.start === got.own && got.last, JSON.stringify(got));
      assert.ok(got.places > 0 && got.reading === "playing", JSON.stringify(got));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a Kindle book (MOBI) opens with its contents, link, picture and cover; a locked one says so (1.42.0)", async () => {
      const q = await page(browser, 390);
      const got = await q.evaluate(async ([b, locked]) => {
        const F = window.Waypage.files;
        const file = new File([new Uint8Array(b)], "kindle.mobi");
        const kind = await F.kindOf(file);
        const meta = await F.bring(file, kind, { has: () => false });
        const list = await window.Waypage.store.readIndex();
        await window.Waypage.store.writeIndex([meta, ...list]);
        let refused = "";
        try { await F.bring(new File([new Uint8Array(locked)], "locked.azw3"), "azw3", { has: () => false }); } catch (e) { refused = e.message; }
        return { kind, title: meta.title, byline: meta.byline, site: meta.site, images: meta.images, thumb: !!meta.thumb, refused, lockedKind: await F.kindOf(new File([new Uint8Array(locked)], "locked.azw3")) };
      }, [[...mobiBytes(false)], [...mobiBytes(true)]]);
      assert.strictEqual(got.kind, "mobi");
      assert.strictEqual(got.lockedKind, "azw3");
      assert.strictEqual(got.title, "A Kindle Book");
      assert.strictEqual(got.byline, "Ada Writer");
      assert.strictEqual(got.site, "", "a copy says nothing about its kind (1.45.8)");
      assert.ok(got.images >= 1, "no picture");
      assert.ok(/DRM/.test(got.refused), got.refused);
      await q.reload();
      await q.locator(".page-card", { hasText: "A Kindle Book" }).first().click();
      await q.locator("#readerView:not([hidden])").waitFor();
      await frameText(q).getByText("Words of the opening").first().waitFor();
      const heads = await q.evaluate(() => window.Waypage.reader.headings().map((h) => h.text));
      assert.ok(heads.includes("The Opening") && heads.includes("The Crossing"), heads.join(", "));
      const link = await q.frameLocator("#readerFrame").locator("a", { hasText: "Go to the crossing" }).getAttribute("href");
      assert.ok(/^#c\d+-/.test(link || ""), link);
      const id = link.slice(1);
      assert.ok(await q.frameLocator("#readerFrame").locator('[id="' + id + '"]').count(), "the link lands nowhere");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("an FB2 book in windows-1251 opens with its author, chapters, poem and notes (1.42.0)", async () => {
      const q = await page(browser, 390);
      const got = await q.evaluate(async (b) => {
        const F = window.Waypage.files;
        const file = new File([new Uint8Array(b)], "winter.fb2");
        const kind = await F.kindOf(file);
        const meta = await F.bring(file, kind, { has: () => false });
        const list = await window.Waypage.store.readIndex();
        await window.Waypage.store.writeIndex([meta, ...list]);
        return { kind, title: meta.title, byline: meta.byline, lang: meta.lang, thumb: !!meta.thumb };
      }, [...fb2Bytes()]);
      assert.deepStrictEqual(got, { kind: "fb2", title: "Зимняя книга", byline: "Иван Петров", lang: "ru", thumb: true });
      await q.reload();
      await q.locator(".page-card", { hasText: "Зимняя книга" }).first().click();
      await q.locator("#readerView:not([hidden])").waitFor();
      await frameText(q).getByText("Слова первой главы").first().waitFor();
      const heads = await q.evaluate(() => window.Waypage.reader.headings().map((h) => h.text));
      assert.ok(heads.includes("Первая глава") && heads.includes("Вторая глава"), heads.join(", "));
      assert.ok(await frameText(q).getByText("Строка две").count());
      assert.strictEqual(await q.frameLocator("#readerFrame").locator('a[href="#f-n1"]').count(), 1);
      assert.strictEqual(await q.frameLocator("#readerFrame").locator('[id="f-n1"]').count(), 1);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a long book lays out as it's read, fills its pictures near the screen, and opens at its place (1.29.0)", async () => {
      const q = await page(browser, 390);
      const bytes = [...longEpubBytes()];
      const id = await q.evaluate(async (b) => {
        const book = new File([new Uint8Array(b)], "long.epub", { type: "application/epub+zip" });
        window.Waypage.platform.files.blob = async () => book;
        const meta = await window.Waypage.files.bring(book, "epub", { has: () => false, link: "content://books/long.epub" });
        const html = await window.Waypage.store.readPage(meta.id);
        const slots = [...new DOMParser().parseFromString(html, "text/html").querySelectorAll("img[data-in]")];
        if (slots.length !== 200 || !slots.every((s) => s.getAttribute("width") === "1")) throw new Error("slots " + slots.length + " sized " + slots.map((s) => s.getAttribute("width")));
        await window.Waypage.store.writeIndex([meta, ...await window.Waypage.store.readIndex()]);
        return meta.id;
      }, bytes);
      const reopen = async () => {
        await q.reload();
        await q.evaluate(async (b) => {
          const book = new File([new Uint8Array(b)], "long.epub");
          window.Waypage.platform.files.blob = async () => book;
        }, bytes);
        await q.evaluate((id) => openPage(id), id);
        await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open);
        await q.evaluate(() => window.Waypage.reader.placed());
      };
      await reopen();
      const look = () => q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument;
        return { lazy: d.querySelectorAll(".co-lazy").length, filled: d.querySelectorAll("img[data-at]").length, waiting: d.querySelectorAll("img[data-in]").length,
          guessed: [...d.querySelectorAll(".co-lazy")].filter((c) => /auto \d+px/.test(c.style.containIntrinsicBlockSize)).length, y: d.defaultView.scrollY, spot: window.Waypage.reader.spot() };
      });
      let got = await look();
      assert.strictEqual(got.lazy, 200, "chunks " + got.lazy);
      assert.strictEqual(got.guessed, 200, "guessed " + got.guessed);
      assert.ok(got.filled >= 1 && got.waiting >= 150, "filled " + got.filled + ", waiting " + got.waiting);
      // Pages needs the whole book laid out.
      await q.evaluate(() => window.Waypage.reader.setPaged(true));
      assert.strictEqual((await look()).lazy, 0);
      await q.evaluate(() => window.Waypage.reader.setPaged(false));
      assert.strictEqual((await look()).lazy, 200);
      // Left at 60%: reopened there, by its spot, with the chapters before
      // it still at their guessed heights.
      await q.evaluate(() => window.Waypage.reader.jump(0.6, ""));
      await q.waitForTimeout(400);
      const left = await look();
      assert.ok(left.y > 1000 && /^\d+\/\d+c$/.test(left.spot), "left at " + left.y + " " + left.spot);
      await q.evaluate((s) => { state.pages[0].at = 0.6; state.pages[0].spot = s; return window.Waypage.store.writeIndex(state.pages); }, left.spot);
      await reopen();
      got = await look();
      assert.ok(Math.abs(Number(got.spot.split("/")[0]) - Number(left.spot.split("/")[0])) <= 1, "back at " + got.spot + ", left at " + left.spot);
      // The parse's skip-everything rule is gone once the chapters take over,
      // and the chapter named is the one read, found by halving (2026-11).
      const named = await q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument, R = window.Waypage.reader;
        const edge = document.querySelector("#readerView .reader-bar").offsetHeight + 24;
        const marked = [...d.querySelectorAll("[data-toc]")];
        const heads = marked.length > 1 ? marked : [...d.querySelectorAll("h2, h3")];
        const real = heads.filter((h) => h.getBoundingClientRect().top <= edge).pop();
        return { parsing: d.documentElement.classList.contains("co-parsing"), section: R.section(), real: real ? (real.getAttribute("data-toc-t") || real.textContent).replace(/\s+/g, " ").trim() : "" };
      });
      assert.strictEqual(named.parsing, false);
      assert.ok(named.real && named.section === named.real, named.section + " vs " + named.real);
      // The scroll back to the place has the pictures there read.
      await until(q, () => { const d = document.getElementById("readerFrame").contentDocument; return [...d.querySelectorAll("img[data-at]")].some((i) => { const r = i.getBoundingClientRect(); return r.bottom > -innerHeight && r.top < innerHeight * 2; }); });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("going on to the next book in a collection opens that book's own file for its pictures (Unreleased)", async () => {
      const q = await page(browser, 390);
      // The same picture names, a 1×1 picture in the first and a 2×2 in the second.
      const books = { "one.epub": [...longEpubBytes()], "two.epub": [...longEpubBytes(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEUlEQVR4nGP4z8DwnwGMgRQAH+4D/dJQfRoAAAAASUVORK5CYII=", "base64"))] };
      const ids = await q.evaluate(async (books) => {
        const out = [];
        for (const name of Object.keys(books)) {
          const book = new File([new Uint8Array(books[name])], name, { type: "application/epub+zip" });
          window.Waypage.platform.files.blob = async () => book;
          const meta = await window.Waypage.files.bring(book, "epub", { has: () => false, link: "content://books/" + name });
          meta.folder = "Saga"; meta.folderAt = out.length + 1;
          await window.Waypage.store.writeIndex([meta, ...await window.Waypage.store.readIndex()]);
          out.push(meta.id);
        }
        return out;
      }, books);
      await q.reload();
      await q.evaluate((books) => { window.Waypage.platform.files.blob = async (link) => new File([new Uint8Array(books[link.split("/").pop()])], "x.epub"); }, books);
      const shown = () => until(q, () => { const img = document.getElementById("readerFrame").contentDocument.querySelector(".co-body img"); return img && img.hasAttribute("data-at") && img.complete && img.naturalWidth > 0; });
      const width = () => q.evaluate(() => document.getElementById("readerFrame").contentDocument.querySelector(".co-body img").naturalWidth);
      await q.evaluate((id) => openPage(id), ids[0]);
      await until(q, () => !document.getElementById("readerView").classList.contains("waiting") && state.open);
      await shown();
      assert.strictEqual(await width(), 1);
      await q.evaluate((id) => goTo(state.pages.find((x) => x.id === id), 1), ids[1]);
      assert.strictEqual(await q.evaluate(() => state.open.id), ids[1]);
      await shown();
      assert.strictEqual(await width(), 2, "the first book's picture was shown");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("the place is the line across the middle, and leaving right after a scroll keeps it (1.30.2)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        let body = "";
        for (let i = 0; i < 120; i++) body += "<p>P" + i + " " + "word ".repeat(20 + (i * 37) % 90) + "</p>";
        const meta = { id: "mid1", url: "https://example.com/mid1", title: "Middle", site: "example.com", savedAt: 100, minutes: 30, mode: "links", at: 0 };
        await window.Waypage.store.writeIndex([meta]);
        await window.Waypage.store.writePage("mid1", "<!doctype html><html><body>" + body + "</body></html>", meta);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const open = async () => {
        await q.evaluate(() => openPage("mid1"));
        await until(q, () => state.open);
        await q.evaluate(() => window.Waypage.reader.placed());
        await q.waitForTimeout(500);
      };
      // The block on the middle line, and its spot.
      const mid = () => q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument, w = d.defaultView;
        const bar = document.querySelector("#readerView .reader-bar").offsetHeight, foot = document.getElementById("readFoot").offsetHeight;
        const y = bar + (w.innerHeight - bar - foot) / 2;
        return [...d.querySelectorAll("p")].find((p) => p.getBoundingClientRect().bottom > y).textContent.split(" ")[0];
      });
      await open();
      await q.evaluate(() => document.getElementById("readerFrame").contentWindow.scrollTo(0, 5000));
      await q.waitForTimeout(600);
      const spot = await q.evaluate(() => state.open.spot);
      assert.ok(/c$/.test(spot), "spot " + spot);
      assert.strictEqual("P" + spot.split("/")[0], await mid());
      // Scrolled, then straight out through the widget, before the place
      // was noted: back at the new place.
      await q.evaluate(() => document.getElementById("readerFrame").contentWindow.scrollBy(0, 3000));
      await q.waitForTimeout(20);
      const was = await mid();
      await q.evaluate(() => toLibrary());
      await open();
      assert.strictEqual(await mid(), was);
      // A spot from before the reading line still goes back to the top edge.
      await q.evaluate(() => { const p = state.pages[0]; p.spot = "40/0"; return toLibrary(); });
      await open();
      const top = await q.evaluate(() => {
        const d = document.getElementById("readerFrame").contentDocument;
        const edge = document.querySelector("#readerView .reader-bar").offsetHeight + 8;
        return [...d.querySelectorAll("p")].find((p) => p.getBoundingClientRect().bottom > edge).textContent.split(" ")[0];
      });
      assert.strictEqual(top, "P40");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Send to Waypage saves the page as the browser shows it, after Save is pressed (1.34.0)", async () => {
      const q = await page(browser, 390);
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Saving" }).click();
      const href = await q.locator("#sendSection a").getAttribute("href");
      assert.ok(/^javascript:/.test(href));
      const src = await q.context().newPage();
      await src.goto(ARTICLE);
      await src.evaluate(() => {
        const p = document.createElement("p");
        p.textContent = "Only the open tab has this paragraph, written after the page loaded.";
        document.querySelector("article, main, body").append(p);
      });
      const [win] = await Promise.all([q.context().waitForEvent("page"), src.evaluate(decodeURIComponent(href.slice("javascript:".length)))]);
      win.errors = [];
      win.on("pageerror", (e) => win.errors.push(e.message));
      const save = win.locator("#menuSheet button", { hasText: "Save this page" });
      await save.waitFor({ timeout: 15000 });
      assert.strictEqual(await win.evaluate(() => state.pages.length), 0, "nothing is kept before Save");
      await save.click();
      await until(win, () => state.pages.length === 1, null, 15000);
      const html = await win.evaluate(() => window.Waypage.store.readPage(state.pages[0].id));
      assert.ok(/Only the open tab has this paragraph/.test(html));
      assert.strictEqual(await win.evaluate(() => state.pages[0].url), ARTICLE);
      assert.strictEqual(await win.evaluate(() => location.hash), "");
      // A page claiming to be another site's is turned away.
      const [forged] = await Promise.all([q.context().waitForEvent("page"), src.evaluate((home) => {
        const w = window.open(home + "#send");
        addEventListener("message", (e) => {
          if (e.source === w && e.data && e.data.waypage === "ready") w.postMessage({ waypage: "page", url: "https://example.com/news", title: "Not you", html: "<p>forged</p>" }, "*");
        });
      }, ROOT)]);
      await forged.locator("#toast", { hasText: "couldn't be sent" }).waitFor({ timeout: 15000 });
      assert.strictEqual(await forged.locator("#menuSheet button", { hasText: "Save this page" }).count(), 0);
      assert.deepStrictEqual(win.errors, [], win.errors.join(" | "));
      await q.context().close();
    });

    await test("a clip's linked pages can be picked and saved (1.38.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async ([a, n]) => {
        const S = window.Waypage.store;
        const c = { id: "links1", url: "https://example.com/start", title: "Start", site: "example.com", savedAt: 1, minutes: 1, mode: "links", at: 0 };
        await S.writeIndex([c]);
        await S.writePage("links1", "<!doctype html><html><body><h1>Start</h1><p>Read <a href=\"" + a + "\">the article</a>, <a href=\"" + n + "\">the notes</a>, <a href=\"" + a + "#x\">the article again</a> and <a href=\"#top\">the top</a>.</p></body></html>", c);
      }, [ARTICLE, NOTES]);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => openPage("links1"));
      await until(q, () => !!(state.open && window.Waypage.reader.links(state.open.url).length));
      await q.evaluate(() => openSheet("links"));
      assert.strictEqual(await q.locator(".links-list .choice").count(), 2, "each page once, no jumps within the clip: " + JSON.stringify(await q.evaluate(() => window.Waypage.reader.links(state.open.url))));
      await q.click(".links-bar .btn-small");
      assert.strictEqual(await q.textContent(".links-go"), "Save 2 clips");
      await q.click(".links-go");
      await until(q, () => state.pages.length === 3, null, 20000);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("update from the site keeps the clip in its place (1.38.0)", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await until(q, () => state.pages.length === 1, null, 15000);
      const id = await q.evaluate(() => { const p = state.pages[0]; p.tags = ["kept"]; p.at = 0.4; return p.id; });
      await q.evaluate(() => updateClip(state.pages[0]));
      await until(q, () => state.pages.length === 1 && !state.saving.length && /up to date/.test(document.getElementById("toast").textContent), null, 15000);
      const now = await q.evaluate(() => ({ id: state.pages[0].id, tags: state.pages[0].tags, at: state.pages[0].at, earlier: state.pages[0].earlier }));
      assert.strictEqual(now.id, id, "nothing changed, so the copy here stays and nothing new goes to sync");
      assert.strictEqual(now.earlier, undefined);
      assert.deepStrictEqual(now.tags, ["kept"]);
      assert.strictEqual(now.at, 0.4);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("live clips update as they open, keep the earlier copy, and keep theirs when the new one looks broken (2026-11-16)", async () => {
      const q = await page(browser, 390);
      const words = (n) => Array.from({ length: n }, (_, i) => "word" + i).join(" ");
      await q.evaluate(async ([url, short, long]) => {
        const S = window.Waypage.store;
        const a = { id: "live1", url, title: "Live", site: "localhost", savedAt: 1, minutes: 1, mode: "links", at: 0.3, tags: ["kept"], live: true };
        const b = { id: "live2", url: url + "?long", title: "Long", site: "localhost", savedAt: 1, minutes: 1, mode: "links", at: 0 };
        await S.writeIndex([a, b]);
        await S.writePage("live1", "<!doctype html><html><body><p>" + short + "</p></body></html>", a);
        await S.writePage("live2", "<!doctype html><html><body><p>" + long + "</p></body></html>", b);
      }, [ARTICLE, "Old words.", words(5000)]);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => openPage("live1"));
      await until(q, () => !state.saving.length && state.pages[0].id !== "live1", null, 15000);
      const now = await q.evaluate(() => ({ ...state.pages[0] }));
      assert.strictEqual(now.earlier.id, "live1", "the copy it replaced is kept as the earlier one");
      assert.deepStrictEqual(now.tags, ["kept"]);
      assert.strictEqual(now.live, true);
      assert.strictEqual(now.at, 0.3);
      assert.ok(await q.evaluate(() => window.Waypage.store.readPage("live1")), "the earlier copy is still stored");
      assert.strictEqual(await q.evaluate(() => state.open.id), now.id, "the reader shows the new copy");
      await q.locator("#toast", { hasText: "Updated from the site" }).waitFor();
      // Opened again within the hour: no fetch.
      await q.evaluate(() => { history.back(); });
      await q.waitForTimeout(400);
      await q.evaluate((id) => openPage(id), now.id);
      await q.waitForTimeout(800);
      assert.strictEqual(await q.evaluate(() => state.saving.length + ":" + state.pages[0].id), "0:" + now.id);
      // Going back swaps the two.
      await q.evaluate((id) => goBackCopy(id), now.id);
      await until(q, () => state.pages[0].id === "live1");
      assert.strictEqual(await q.evaluate(() => state.pages[0].earlier.id), now.id);
      assert.deepStrictEqual(await q.evaluate(() => state.pages[0].tags), ["kept"]);
      // A much shorter copy isn't put in place.
      await q.evaluate(() => updateClip(state.pages.find((p) => p.id === "live2")));
      await q.locator("#toast", { hasText: "Kept your copy" }).waitFor({ timeout: 15000 });
      const long = await q.evaluate(() => state.pages.find((p) => p.title === "Long"));
      assert.strictEqual(long.id, "live2");
      assert.ok(long.earlier && long.earlier.id !== "live2", "the short copy waits as the other one");
      assert.ok((long.earlier.savedAt || 0) > (long.savedAt || 0));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("an update that failed, tried again from Downloads, takes the clip's place; going back leaves no loop in Stats", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async (url) => {
        const S = window.Waypage.store;
        const a = { id: "again1", url, title: "Again", site: "localhost", savedAt: 1, minutes: 1, mode: "links", tags: ["kept"] };
        await S.writeIndex([a]);
        await S.writePage("again1", "<!doctype html><html><body><p>Old words.</p></body></html>", a);
      }, ARTICLE);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      // As the first try left it: failed, waiting in Downloads.
      await q.evaluate(() => {
        const p = state.pages[0];
        state.saving.unshift({ ...newJob(p.url, p.folder), key: "again:" + p.id, again: p, mode: p.mode, kind: "article", hold: true, error: "Couldn't reach it." });
      });
      await q.evaluate(() => retryJob(state.saving[0]));
      const now = await q.evaluate(() => ({ n: state.pages.length, id: state.pages[0].id, earlier: state.pages[0].earlier && state.pages[0].earlier.id, tags: state.pages[0].tags, saving: state.saving.length }));
      assert.strictEqual(now.n, 1);
      assert.notStrictEqual(now.id, "again1", "the new copy is in the library, not left aside");
      assert.strictEqual(now.earlier, "again1");
      assert.deepStrictEqual(now.tags, ["kept"]);
      assert.strictEqual(now.saving, 0);
      await q.evaluate((id) => goBackCopy(id), now.id);
      await until(q, () => state.pages[0].id === "again1");
      const moved = await q.evaluate(() => window.Waypage.stats.all().moved || {});
      assert.ok(!(moved.again1 && moved[moved.again1] === "again1"), JSON.stringify(moved));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a live clip says Live on its card and in its collection", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const a = { id: "lm1", url: "https://example.com/lm1", title: "Thread", site: "example.com", savedAt: 1, minutes: 1, mode: "links", at: 0, live: true, folder: "Threads", folderAt: 1 };
        const b = { id: "lm2", url: "https://example.com/lm2", title: "Other", site: "example.com", savedAt: 2, minutes: 1, mode: "links", at: 0, live: true };
        const c = { id: "lm3", url: "https://example.com/lm3", title: "Plain", site: "example.com", savedAt: 3, minutes: 1, mode: "links", at: 0 };
        await window.Waypage.store.writeIndex([a, b, c]);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await until(q, () => state.pages.length === 3);
      await q.evaluate(() => { localStorage.setItem("waypage.place", JSON.stringify("library")); renderLibrary(); });
      await q.locator('.page-card[data-ids="lm2"] .card-live').waitFor();
      assert.strictEqual(await q.locator('.page-card[data-ids="lm3"] .card-live').count(), 0);
      // Turned on from its menu, the card already on screen says so too.
      await q.evaluate(() => setLive(state.pages.find((p) => p.id === "lm3"), true));
      await q.locator('.page-card[data-ids="lm3"] .card-live').waitFor({ timeout: 3000 });
      await q.evaluate(() => openFolder("Threads"));
      await q.locator('#folderBody li[data-id="lm1"] .card-live').waitFor();
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("reading stats count time, words and saves (1.38.0)", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await until(q, () => state.pages.length === 1, null, 15000);
      await q.evaluate(() => openPage(state.pages[0].id));
      await q.waitForTimeout(1200);
      await q.evaluate(() => { window.Waypage.stats.position(state.open.id, 0.5, 400); window.Waypage.stats.closed(); });
      const day = await q.evaluate(() => Object.values(window.Waypage.stats.all().days)[0]);
      assert.strictEqual(day.saved, 1);
      assert.strictEqual(day.opened, 1);
      assert.ok(day.readMs > 0, "reading time counted");
      assert.strictEqual(day.words, 200);
      await q.context().close();
    });

    await test("minutes go by your own pace, and reading stops counting a screen's time after the last scroll (1.41.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const c = { id: "pace01", url: "https://example.com/pace01", title: "Pace", site: "example.com", savedAt: 1001, minutes: 10, mode: "links", at: 0 };
        await window.Waypage.store.writeIndex([c]);
        await window.Waypage.store.writePage("pace01", "<!doctype html><html><body><p>Words.</p></body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const got = await q.evaluate(async () => {
        await new Promise((ok) => { const t = setInterval(() => { if (state.pages.length) { clearInterval(t); ok(); } }, 50); });
        const S = window.Waypage.stats, p = state.pages[0];
        const before = [S.pace(), S.paceKnown(), readingLine(p)];
        // Another device read 4,600 words by eye in 10 minutes: 460 a minute.
        S.take("otherdevice4", { since: 1, days: { [S.dayKey(Date.now())]: { readMs: 600000, words: 4600, paceWords: 4600, paceMs: 600000 } } });
        await new Promise((ok) => setTimeout(ok, 0));
        const after = [S.pace() === 230 ? "cached" : S.pace()];
        return { before, after };
      });
      assert.deepStrictEqual(got.before, [230, false, "10 min"]);
      // The pace is worked out once a minute; a fresh page sees the other device's at once.
      await q.reload();
      await q.waitForSelector("#saveUrl");
      const now = await q.evaluate(async () => {
        await new Promise((ok) => { const t = setInterval(() => { if (state.pages.length) { clearInterval(t); ok(); } }, 50); });
        const S = window.Waypage.stats, p = state.pages[0];
        const line = readingLine(p);
        openPage(p.id);
        await new Promise((ok) => { const t = setInterval(() => { if (state.open) { clearInterval(t); ok(); } }, 50); });
        return { pace: S.pace(), known: S.paceKnown(), line, few: S.screen(30), screenful: S.screen(230), lots: S.screen(10000) };
      });
      assert.deepStrictEqual(now, { pace: 460, known: true, line: "5 min", few: 20000, screenful: 45000, lots: 90000 });
      await q.context().close();
    });

    await test("app lock: a passcode, a wait after wrong tries, and erasing (1.38.0)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(() => openSettings(false, "lock"));
      await q.click("text=Turn on app lock");
      await q.keyboard.type("2580");
      await q.click("#lockNext");
      await q.keyboard.type("2580");
      await q.click("#lockNext");
      await until(q, () => !lockUp() && !!localStorage.getItem("waypage.lock"));
      assert.ok(!/2580/.test(await q.evaluate(() => localStorage.getItem("waypage.lock"))), "only a hash is kept");
      await q.reload();
      await until(q, () => typeof lockUp === "function" && lockUp());
      assert.ok(await q.evaluate(() => getComputedStyle(document.getElementById("libraryView")).visibility === "hidden"), "the library is hidden");
      for (let i = 0; i < 5; i++) { await q.keyboard.type("1111"); await q.waitForTimeout(500); }
      assert.ok(/Too many wrong tries/.test(await q.textContent("#lockNote")));
      await q.evaluate(() => localStorage.setItem("waypage.lockTries", JSON.stringify({ n: 5, until: 0 })));
      await q.evaluate(() => lockPaint());
      await q.keyboard.type("2580");
      await until(q, () => !lockUp());
      await q.evaluate(() => { localStorage.setItem("waypage.theme", JSON.stringify("night")); lockShow("unlock"); });
      await q.click("#lockForgot");
      await q.click("#lockEraseGo");
      await q.waitForTimeout(1500);
      await q.waitForSelector("#saveUrl");
      assert.strictEqual(await q.evaluate(() => localStorage.getItem("waypage.lock")), null);
      assert.strictEqual(await q.evaluate(() => localStorage.getItem("waypage.theme")), null, "settings went too");
      assert.ok(!(await q.evaluate(() => lockUp())));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("app lock: a passcode set before keel's lock still opens, and keeps its settings", async () => {
      const q = await page(browser, 390);
      // The record 1.79.0 wrote for 2580, hashed here as it did, in Node.
      const salt = "00112233445566778899aabbccddeeff";
      const old = { v: 1, salt, iter: 210000, hash: require("crypto").pbkdf2Sync("2580", Buffer.from(salt, "hex"), 210000, 32, "sha256").toString("hex"), len: 4, bio: true, after: 300000 };
      await q.evaluate((c) => localStorage.setItem("waypage.lock", JSON.stringify(c)), old);
      await q.reload();
      await until(q, () => typeof lockUp === "function" && lockUp());
      await q.keyboard.type("1111");
      await until(q, () => (JSON.parse(localStorage.getItem("waypage.lockTries")) || {}).n === 1);
      assert.ok(await q.evaluate(() => lockUp()), "a wrong one opened it");
      await until(q, () => !document.querySelector("#lockKeys button").disabled);
      await q.keyboard.type("2580");
      await until(q, () => !lockUp());
      assert.deepStrictEqual(await q.evaluate(() => JSON.parse(localStorage.getItem("waypage.lock"))), old, "the record changed");
      assert.strictEqual(await q.evaluate(() => JSON.parse(localStorage.getItem("waypage.lockTries"))), null);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a setup link asks before it connects, once the app lock is open", async () => {
      const q = await page(browser, 390);
      const asked = [];
      let answer = false;
      q.on("dialog", (d) => { asked.push(d.message()); return answer ? d.accept() : d.dismiss(); });
      const link = (token) => q.evaluate(async (token) => {
        window.tried = [];
        C.sync.connect = async (t) => { window.tried.push(t); throw new Error("no network here"); };
        location.hash = "#t=" + token;
      }, token);
      await link("someone-elses");
      await until(q, () => !location.hash);
      await q.waitForTimeout(300);
      assert.strictEqual(asked.length, 1);
      assert.ok(/Only continue if you made it yourself/.test(asked[0]), asked[0]);
      assert.deepStrictEqual(await q.evaluate(() => window.tried), [], "it connected without a yes");
      await q.evaluate(async () => { await passcode.set("2580"); lockShow("unlock"); });
      answer = true;
      await link("mine");
      await until(q, () => !location.hash);
      await q.waitForTimeout(300);
      assert.strictEqual(asked.length, 1, "asked over the lock");
      await q.keyboard.type("2580");
      await until(q, () => window.tried.length === 1);
      assert.deepStrictEqual(await q.evaluate(() => window.tried), ["mine"]);
      assert.strictEqual(asked.length, 2);
      await q.context().close();
    });

    // GitHub (2026-11): a repo link follows its releases (its tags when it
    // has no releases), named for the repo, each release counting its lines.
    await test("feeds: a GitHub repo link follows its releases, named for the repo", async () => {
      const q = await page(browser, 390);
      const esc = (h) => h.replace(/&/g, "&amp;").replace(/</g, "&lt;");
      const entry = (tag, name, html, ago) => '<entry><id>tag:github.com,2008:Repository/1/' + tag + '</id><updated>' + new Date(Date.now() - ago * 36e5).toISOString() + '</updated>'
        + '<link rel="alternate" type="text/html" href="https://github.com/someone/tool/releases/tag/' + tag + '"/><title>' + name + '</title>'
        + '<content type="html">' + esc(html) + '</content><author><name>someone</name></author>'
        + '<media:thumbnail height="30" width="30" url="https://avatars.githubusercontent.com/u/1?s=60&amp;v=4"/></entry>';
      const feed = (title, entries) => '<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">'
        + '<link type="text/html" rel="alternate" href="https://github.com/someone/tool/releases"/><title>' + title + '</title>' + entries + '</feed>';
      const releases = feed("Release notes from tool", entry("v2.0", "Tool 2.0", "<h3>Added</h3><ul><li>a</li><li>b</li></ul><h3>Fixed</h3><ul><li>c</li></ul>", 3) + entry("v1.9", "Tool 1.9", "<p>Small things.</p>", 400));
      const tags = feed("Tags from bare", entry("v0.1", "v0.1", "<p>x</p>", 5));
      const got = await q.evaluate(async ([releases, tags]) => {
        const asked = [];
        C.platform.fetchText = async (url) => {
          asked.push(url);
          const text = url === "https://github.com/someone/tool/releases.atom" ? releases
            : url === "https://github.com/someone/bare/releases.atom" ? releases.replace(/<entry>[\s\S]*<\/entry>/, "")
            : url === "https://github.com/someone/bare/tags.atom" ? tags : null;
          return text ? { status: 200, url, text } : { status: 404, url, text: "" };
        };
        const one = await C.feeds.findFeed("github.com/someone/tool/pulls");
        const bare = await C.feeds.findFeed("https://github.com/someone/bare");
        const f = { url: one.url, title: one.feed.title, link: one.feed.link, icon: one.feed.icon, releases: true, mode: "show", images: "previews", folder: one.feed.title, days: 30, addedAt: Date.now(), checkedAt: Date.now(), error: "", items: [] };
        mergeFeed(f, one.feed);
        feeds.push(f);
        saveFeeds();
        await goPlace("feeds");
        const all = [...document.querySelectorAll("#feeds .post-meta")].map((n) => n.textContent);
        pickFeed(f.url);
        const own = [...document.querySelectorAll("#feeds .post-meta")].map((n) => n.textContent);
        return { url: one.url, title: one.feed.title, icon: one.feed.icon, notes: f.items[0].notes, image: one.feed.items[0].image, bare: [bare.url, bare.feed.title], asked, all, own,
          line: releasesLine(one.feed.items), owner: C.feeds.githubRepo("https://github.com/settings/profile") };
      }, [releases, tags]);
      assert.strictEqual(got.url, "https://github.com/someone/tool/releases.atom");
      assert.strictEqual(got.title, "tool", "named for the repo, not \"Release notes from tool\"");
      assert.strictEqual(got.icon, "https://github.com/someone.png?size=64", "the owner's picture");
      assert.deepStrictEqual(got.notes, { added: 2, fixed: 1 });
      assert.strictEqual(got.image, undefined, "no author avatar as the post's picture");
      assert.deepStrictEqual(got.bare, ["https://github.com/someone/bare/tags.atom", "bare"], "no releases: its tags");
      assert.ok(!got.asked.some((u) => /pulls|commits/.test(u)), "neither the page nor its commits are read");
      assert.ok(/^Release · /.test(got.all[0]), got.all[0]);
      assert.ok(/^2 added · 1 fixed · /.test(got.own[0]), got.own[0]);
      assert.ok(/^Release · /.test(got.own[1]), "a release without the usual headings: " + got.own[1]);
      assert.ok(/^Releases on GitHub · last one /.test(got.line), got.line);
      assert.strictEqual(got.owner, null, "github.com/settings isn't a repo");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    // Newsletters (1.43.0): a Kill the Newsletter feed, its sender and
    // confirm link read, the footer link gone from the saved clip, and the
    // email kept out of Feeds.
    await test("newsletters: an address's emails, confirm link, saved as a clip", async () => {
      const q = await page(browser, 390);
      const feed = "https://kill-the-newsletter.com/feeds/testbox1.xml";
      const entry = "https://kill-the-newsletter.com/feeds/testbox1/entries/m1.html";
      const xml = '<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Morning</title>'
        + '<entry><id>urn:kill-the-newsletter:c1</id><link rel="alternate" type="text/html" href="https://kill-the-newsletter.com/feeds/testbox1/entries/c1.html"/>'
        + '<published>' + new Date(Date.now() - 2 * 36e5).toISOString() + '</published><author><name>x</name><email>bounce-mc.us5_1@mail1.mcsv.net</email></author><title>Please confirm your subscription</title>'
        + '<content type="html">' + '<p><a href="https://list.example.com/unsubscribe">Unsubscribe</a> <a href="https://list.example.com/confirm?id=9">Yes, subscribe me</a></p>'.replace(/&/g, "&amp;").replace(/</g, "&lt;") + '</content></entry>'
        + '<entry><id>urn:kill-the-newsletter:m1</id><link rel="alternate" type="text/html" href="' + entry + '"/>'
        + '<published>' + new Date(Date.now() - 36e5).toISOString() + '</published><author><name>x</name><email>crew@morningbrew.com</email></author><title>Chip wars heat up</title>'
        + '<content type="html">' + ('<h1>Morning Brew</h1>' + '<p>' + 'Chips are the new oil, and everyone wants a refinery. '.repeat(30) + '</p><hr/><p><small><a href="https://kill-the-newsletter.com/feeds/testbox1">Kill the Newsletter! feed settings</a></small></p>').replace(/&/g, "&amp;").replace(/</g, "&lt;") + '</content></entry></feed>';
      const got = await q.evaluate(async ([xml, feed]) => {
        const parsed = C.feeds.parseFeed(xml, feed);
        keepMails(parsed);
        const f = { url: feed, title: "Morning", link: "", icon: "", mode: "show", images: "previews", folder: "Morning", days: MAIL_DAYS, addedAt: Date.now(), checkedAt: Date.now(), error: "", items: [] };
        mergeFeed(f, parsed);
        feeds.push(f);
        saveFeeds();
        await goPlace("newsletters");
        const confirm = f.items.find((it) => isConfirm(it));
        const mail = f.items.find((it) => !isConfirm(it));
        return { act: confirm.act, from: mail.from, sender: senderOf(f, mail), confirmSender: senderOf(f, confirm),
          rows: [...document.querySelectorAll("#newsletters .post-title")].map((n) => n.textContent), button: !!document.querySelector("#newsletters .nl-confirm"),
          address: document.querySelector("#newsletters .nl-mail").textContent, inFeeds: siteFeeds().length,
          copy: document.querySelector('#newsletters [data-key="copy"]').textContent, settings: !!document.querySelector('#newsletters [data-key="settings"]'),
          chips: [...document.querySelectorAll("#newsletters .chip[data-feed]")].length, make: document.querySelector("#saveForm .btn-primary").textContent,
          field: getComputedStyle(document.getElementById("saveForm")).display };
      }, [xml, feed]);
      assert.strictEqual(got.act, "https://list.example.com/confirm?id=9");
      assert.strictEqual(got.from, "crew@morningbrew.com");
      assert.strictEqual(got.sender, "Morningbrew");
      assert.strictEqual(got.confirmSender, "Morning", "a mailing service's bounce address falls back to the address's name");
      assert.deepStrictEqual(got.rows.map((t) => t.replace(/^Unread: /, "")), ["Chip wars heat up", "Please confirm your subscription"]);
      assert.ok(got.button, "the confirm email has a Confirm button");
      assert.strictEqual(got.address, "testbox1@kill-the-newsletter.com");
      assert.strictEqual(got.inFeeds, 0, "the address isn't in Feeds");
      assert.strictEqual(got.copy, "Copy address");
      assert.ok(!got.settings, "settings come from holding the chip");
      assert.strictEqual(got.chips, 1, "even one address has its chip, to hold");
      assert.strictEqual(got.make, "Make");
      assert.notStrictEqual(got.field, "none", "a new address is made from the bottom field");
      await q.evaluate(() => { const f = mailBoxes()[0]; saveFeedPosts([{ f, it: f.items.find((it) => !isConfirm(it)) }]); });
      await until(q, (u) => !!savedAs(u), entry, 15000);
      const saved = await q.evaluate(async (u) => { const p = savedAs(u); return { title: p.title, site: p.site, folder: p.folder, html: await C.store.readPage(p.id) }; }, entry);
      assert.strictEqual(saved.title, "Chip wars heat up");
      assert.strictEqual(saved.site, "Morningbrew");
      assert.strictEqual(saved.folder, "Morning");
      assert.ok(/Chips are the new oil/.test(saved.html));
      assert.ok(!/feed settings/.test(saved.html), "Kill the Newsletter's settings link is gone");
      await q.evaluate(() => renderNewsletters());
      assert.ok(await q.evaluate(() => /Saved/.test(document.querySelector("#newsletters .feed-group").textContent)));
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a comic's series and number file it in order, an EPUB's series too (1.53.0)", async () => {
      const q = await page(browser, 390);
      // Copied in, not asked about (Chrome can read a file from where it is).
      const add = (b, name) => q.evaluate(async ([b, name]) => { askKeep = async () => false; await openFile(new File([new Uint8Array(b)], name), null, false); }, [b, name]);
      await add([...mangaBytes(2)], "v2.cbz");
      await add([...mangaBytes(1)], "v1.cbz");
      const opf = EPUB_FILES[2][1].replace("<dc:language>en</dc:language>", '<dc:language>en</dc:language><meta name="calibre:series" content="Long Voyage"/><meta name="calibre:series_index" content="3"/>');
      await add([...zipOf([EPUB_FILES[0], EPUB_FILES[1], ["OEBPS/book.opf", opf], ...EPUB_FILES.slice(3)])], "plain.epub");
      const got = await q.evaluate(() => ({ ferry: folderPages("Night Ferry").map((p) => [p.title, p.volume, p.manga]), voyage: folderPages("Long Voyage").map((p) => [p.title, p.volume]) }));
      assert.deepStrictEqual(got.ferry, [["Volume 1", 1, true], ["Volume 2", 2, true]]);
      assert.deepStrictEqual(got.voyage, [["Plain Chapters", 3]]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a comic exports as a CBZ that comes back in whole: its pages in order, its series and direction (2026-11)", async () => {
      const q = await page(browser, 390);
      const add = (b, name) => q.evaluate(async ([b, name]) => { askKeep = async () => false; await openFile(new File([new Uint8Array(b)], name), null, false); }, [b, name]);
      await add([...mangaBytes(2)], "v2.cbz");
      await add([...mangaBytes(1)], "v1.cbz");
      await add([...Buffer.from("# Plain words\n\nNo pictures here.")], "plain.md");
      const got = await q.evaluate(async () => {
        const B = window.Waypage.backup;
        const kinds = (what) => {
          const box = document.body.appendChild(exportControls(what, () => {}));
          box.querySelector(".dropdown-btn").click();
          const list = [...document.querySelectorAll(".dropdown-item")].map((i) => i.textContent + (i.getAttribute("aria-selected") === "true" ? "*" : ""));
          document.querySelectorAll(".dropdown-item").forEach((n) => n.remove());
          box.remove();
          return list;
        };
        const one = state.pages.find((p) => p.title === "Volume 1"), plain = state.pages.find((p) => p.title === "Plain words");
        let blob = null;
        window.Waypage.platform.download = (name, b) => { blob = b; blob.label = name; };
        const out = async (what) => {
          await exportAs(what, "cbz", "save", document.createElement("button"));
          const files = await B.zipEntries(blob);
          const info = new TextDecoder().decode(await B.zipRead(blob, files.get("ComicInfo.xml")));
          return { name: blob.label, files: [...files.keys()], info, blob };
        };
        const single = await out(one);
        const both = await out({ pages: folderPages("Night Ferry"), title: "Night Ferry" });
        // Back in: the same comic, filed with its series, right to left.
        const back = await Waypage.files.bring(new File([both.blob], both.name), "cbz", { has: () => false });
        return {
          comic: kinds(one), plain: kinds(plain), folder: kinds({ pages: folderPages("Night Ferry"), title: "Night Ferry" }),
          single: { ...single, blob: null }, both: { ...both, blob: null }, back: [back.series, back.manga, back.images],
        };
      });
      assert.ok(got.comic.includes("CBZ*"), "a comic offers CBZ, picked at first: " + got.comic);
      assert.ok(!got.plain.some((k) => k.startsWith("CBZ")), "words offer no CBZ: " + got.plain);
      assert.ok(got.folder.includes("CBZ*"), "a collection of comics offers CBZ: " + got.folder);
      assert.strictEqual(got.single.name, "Volume 1.cbz");
      assert.deepStrictEqual(got.single.files, ["0001.png", "0002.png", "0003.png", "0004.png", "0005.png", "0006.png", "ComicInfo.xml"]);
      assert.ok(/<Series>Night Ferry<\/Series>/.test(got.single.info) && /<Number>1<\/Number>/.test(got.single.info) && /<Manga>YesAndRightToLeft<\/Manga>/.test(got.single.info), got.single.info);
      assert.strictEqual(got.both.files.length, 13, "both volumes, one after the other");
      assert.ok(/<PageCount>12<\/PageCount>/.test(got.both.info), got.both.info);
      assert.deepStrictEqual(got.back, ["Night Ferry", true, 12]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a comic's Auto-scroll has Hold at the end to go on: half a second's wheel past the end opens the next volume, less does not (2026-11)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async (a) => {
        askKeep = async () => false;
        await openFile(new File([new Uint8Array(a[0])], "v1.cbz"), null, false);
        await openFile(new File([new Uint8Array(a[1])], "v2.cbz"), null, false);
      }, [[...mangaBytes(1)], [...mangaBytes(2)]]);
      await q.evaluate(() => setReading({ comicLayout: "scroll" }));
      const first = await q.evaluate(() => state.pages.find((x) => x.comic && /Volume 1/.test(x.title)).id);
      const wheelFor = async (ms) => q.evaluate(async (ms) => {
        const d = document.getElementById("readerFrame").contentDocument, w = d.defaultView;
        w.scrollTo(0, d.documentElement.scrollHeight);
        const end = performance.now() + ms;
        while (performance.now() < end) { d.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, bubbles: true })); await new Promise((r) => setTimeout(r, 50)); }
      }, ms);
      for (const on of [false, true]) {
        await q.evaluate((on) => { store(PULL_KEY, on); }, on);
        await q.evaluate((id) => openPage(id), first);
        await until(q, () => !!C.reader.frameDoc && !!C.reader.frameDoc.querySelector(".co-after"));
        await q.waitForTimeout(400);
        await wheelFor(1300);
        await q.waitForTimeout(500);
        const now = await q.evaluate(() => state.open.id);
        assert.strictEqual(now !== first, on, on ? "held half a second: the next volume opens" : "off: it stays");
      }
      await q.evaluate((id) => openPage(id), first);
      await until(q, () => !!C.reader.frameDoc && !!C.reader.frameDoc.querySelector(".co-after"));
      await q.waitForTimeout(400);
      await wheelFor(250);
      await q.waitForTimeout(500);
      assert.strictEqual(await q.evaluate(() => state.open.id), first, "a short pull does not");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a comic's Hold at the end stays with its own page: scrolling on while the next volume loads is no error, and a hold begun on a page that's left opens nothing (2026-12)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async (all) => {
        askKeep = async () => false;
        for (const [i, b] of all.entries()) await openFile(new File([new Uint8Array(b)], "v" + (i + 1) + ".cbz"), null, false);
        setReading({ comicLayout: "scroll" });
        store(PULL_KEY, true);
      }, [1, 2, 3].map((n) => [...mangaBytes(n)]));
      const ids = await q.evaluate(() => [1, 2, 3].map((n) => state.pages.find((x) => x.comic && x.title.includes("Volume " + n)).id));
      const openFirst = async () => {
        await q.evaluate((id) => openPage(id), ids[0]);
        await until(q, (id) => state.open && state.open.id === id && !!C.reader.frameDoc && !!C.reader.frameDoc.querySelector(".co-after"), ids[0]);
        await q.waitForTimeout(400);
      };
      await openFirst();
      // The wheel on the old page, all the way until the next one is there.
      const between = await q.evaluate(async (id) => {
        const old = C.reader.frameDoc, end = performance.now() + 10000;
        let n = 0;
        openPage(id);
        while ((C.reader.frameDoc === old || !C.reader.frameDoc) && performance.now() < end) {
          if (!C.reader.frameDoc) n++;
          old.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, bubbles: true }));
          await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
        }
        return n;
      }, ids[1]);
      assert.ok(between > 0, "the wheel ran while no page was open");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      // A finger held past the end, and another volume opened before the half second is up.
      await openFirst();
      const pulling = await q.evaluate(async (id) => {
        const d = C.reader.frameDoc, w = d.defaultView;
        w.scrollTo(0, d.documentElement.scrollHeight);
        const touch = (type, y) => d.dispatchEvent(new w.TouchEvent(type, { bubbles: true, touches: [new w.Touch({ identifier: 1, target: d.body, clientX: 200, clientY: y })] }));
        touch("touchstart", 600); touch("touchmove", 590); touch("touchmove", 500);
        await new Promise((r) => setTimeout(r, 100));
        const on = !!d.querySelector(".co-pulling");
        openPage(id);
        return on;
      }, ids[1]);
      assert.ok(pulling, "the hold had begun");
      await q.waitForTimeout(1200);
      assert.strictEqual(await q.evaluate(() => state.open.id), ids[1], "the volume opened stays open");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a comic in Pages: a page a screen, a manga turns right to left, a spread in halves, two up on a wide window (1.53.0)", async () => {
      for (const width of [390, 1280]) {
        const q = await page(browser, width);
        await q.evaluate(async (b) => { askKeep = async () => false; await openFile(new File([new Uint8Array(b)], "v1.cbz"), null, false); }, [...mangaBytes(1)]);
        await q.evaluate(() => setReading({ comicLayout: "pages" }));
        await q.evaluate(() => openPage(state.pages[0].id));
        await until(q, () => C.reader.paged && !!C.reader.pageInfo());
        await q.waitForTimeout(300);
        const info = () => q.evaluate(() => ({ ...C.reader.pageInfo(), x: document.getElementById("readerFrame").contentWindow.scrollX, dir: getComputedStyle(document.getElementById("readerFrame").contentDocument.body).direction }));
        let i = await info();
        assert.strictEqual(i.dir, "rtl", "a manga turns right to left");
        // Phone: cover, page, the spread in two halves, three pages. Wide: cover, two, spread, two, one.
        assert.strictEqual(i.pages, width < 700 ? 7 : 5);
        const box = await q.locator("#readerFrame").boundingBox();
        await q.mouse.click(box.x + 10 + (width < 700 ? 0 : 60), box.y + box.height / 2);
        await q.waitForTimeout(700);
        i = await info();
        assert.strictEqual(i.page, 2, "the left side is next in a manga");
        assert.ok(i.x < 0);
        await q.evaluate(() => setTurn("ltr"));
        await q.waitForTimeout(300);
        i = await info();
        assert.strictEqual(i.dir, "ltr");
        assert.strictEqual(i.page, 2, "still on the same page");
        assert.strictEqual(await q.evaluate(() => state.open.turn), "ltr");
        await q.evaluate(() => setReading({ comicLayout: "scroll" }));
        assert.strictEqual(await q.evaluate(() => C.reader.paged), false);
        assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
        await q.context().close();
      }
    });

    // Tags (2026-11): a row of them under Show and Order, Settings › Tags to
    // rename, merge and delete, chips in a clip's sheet with the site's own
    // tags offered, and a collection's Tags sheet.
    await test("tags: the row filters, Settings › Tags renames, merges and deletes, chips and site tags add", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const c = (id, more) => ({ id, url: "https://example.org/" + id, title: id, site: "example.org", savedAt: 1, minutes: 1, mode: "links", ...more });
        state.pages = [c("a", { tags: ["Travel"], siteTags: { site: "Slow Air", tags: ["Aviation", "travel"] } }), c("b", { tags: ["Travelling", "Food"] }),
          c("s1", { folder: "Story", tags: ["Fantasy"], siteTags: { site: "Royal Road", tags: ["Fantasy", "Magic"] } }), c("s2", { folder: "Story", tags: ["Fantasy"] })];
        await window.Waypage.store.writeIndex(state.pages);
        renderLibrary();
      });
      const row = q.locator("#libTags");
      await row.waitFor();
      assert.deepStrictEqual(await row.locator(".chip").allTextContents(), ["Fantasy", "Food", "Travel", "Travelling", "Edit tags"]);
      await row.locator(".chip", { hasText: "Food" }).click();
      assert.strictEqual(await q.evaluate(() => state.filter), "#Food");
      assert.strictEqual(await row.locator(".chip").first().textContent(), "Food×", "the picked one comes first");
      await row.locator(".chip", { hasText: "Food" }).click();
      assert.strictEqual(await q.evaluate(() => state.filter), "all");
      // View options can hide the row, and bring it back.
      await q.click("#viewBtn");
      const tagSwitch = q.locator('.lib-view .show-chip:has-text("Tags")');
      await tagSwitch.click();
      await until(q, () => $("libTags").hidden && load(TAG_ROW_KEY, true) === false);
      await tagSwitch.click();
      await row.waitFor();
      await q.evaluate(() => closeMenu());
      // A collection counts once in Settings › Tags.
      await row.locator(".chip", { hasText: "Edit tags" }).click();
      await q.locator("#sectionView:not([hidden])").waitFor();
      assert.strictEqual(await q.locator("#sectionBody .nav-row", { hasText: "#Fantasy" }).locator(".row-value").textContent(), "1 collection");
      await q.locator("#sectionBody .nav-row", { hasText: "#Travelling" }).click();
      await q.fill("#sectionBody .tag-input", "travel");
      assert.strictEqual(await q.locator("#sectionBody .tag-save").textContent(), "Merge into #Travel");
      await q.locator("#sectionBody .tag-save").click();
      await until(q, () => state.section === "tags");
      assert.deepStrictEqual(await q.evaluate(() => state.pages.find((p) => p.id === "b").tags), ["Travel", "Food"]);
      await q.locator("#sectionBody .nav-row", { hasText: "#Food" }).click();
      await q.locator("#sectionBody .row", { hasText: "Delete tag" }).click();
      await until(q, () => state.section === "tags");
      assert.deepStrictEqual(await q.evaluate(() => state.pages.find((p) => p.id === "b").tags), ["Travel"], "the clip stays, the tag goes");
      // What a site's tags do on a new clip: suggested by default, or those you have.
      assert.strictEqual(await q.evaluate(() => siteTagsHow()), "suggest");
      const took = await q.evaluate(() => {
        const out = {};
        const m = () => ({ siteTags: { site: "x", tags: ["travel", "Brand new"] } });
        for (const how of ["suggest", "known", "all", "off"]) { store(SITE_TAGS_HOW_KEY, how); const x = m(); takeSiteTags(x); out[how] = [x.tags || [], !!x.siteTags]; }
        store(SITE_TAGS_HOW_KEY, "suggest");
        return out;
      });
      assert.deepStrictEqual(took, { suggest: [[], true], known: [["Travel"], true], all: [["Travel", "Brand new"], true], off: [[], false] });
      await q.evaluate(() => outOfSettings());
      await until(q, () => !state.settings);
      // A clip's sheet: chips, and the site's tags it hasn't got, a tap each.
      await q.evaluate(() => openMenu("page", state.pages.find((p) => p.id === "a")));
      const sheet = q.locator("#menuSheet");
      await sheet.locator(".tag-from", { hasText: "From Slow Air" }).waitFor();
      assert.deepStrictEqual(await sheet.locator(".chip.some").allTextContents(), ["+ Aviation"], "travel is on already");
      await sheet.locator(".chip.some").click();
      await sheet.locator(".chip.on", { hasText: "Aviation" }).waitFor();
      assert.deepStrictEqual(await q.evaluate(() => state.pages.find((p) => p.id === "a").tags), ["Travel", "Aviation"]);
      await q.goBack();
      await until(q, () => !state.menu);
      // A collection's Tags sheet puts a tag on every clip in it.
      await q.evaluate(() => openFolder("Story"));
      await q.locator("#folderView .folder-tags", { hasText: "#Fantasy" }).waitFor();
      await q.locator("#folderView .folder-tags").click();
      await q.locator("#menuSheet .chip.some", { hasText: "Magic" }).click();
      await until(q, () => state.pages.filter((p) => p.folder === "Story").every((p) => p.tags.includes("Magic")));
      // The collection looks for its cover on the made-up site; nothing else may fail.
      const errors = q.errors.filter((e) => !/example\.org/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("Save with options offers a story page's own tags as one switch, off until turned on, and remembers it", async () => {
      const q = await page(browser, 390);
      const open = () => q.evaluate(() => openBatch("https://www.royalroad.com/fiction/1/s/chapter/1/a\nhttps://www.royalroad.com/fiction/1/s/chapter/2/b", false, "A Story",
        "https://www.royalroad.com/fiction/1/s", { site: "Royal Road", tags: ["Fantasy", "Action", "LitRPG", "Magic"] }));
      await open();
      const row = q.locator(".batch-site-tags .row");
      await row.waitFor();
      assert.strictEqual(await row.locator(".choice-label").textContent(), "Royal Road's tags");
      assert.strictEqual(await row.locator(".choice-note").textContent(), "Fantasy, Action, LitRPG and 1 more");
      assert.strictEqual(await q.locator("#batchView .chip.on").count(), 0, "not added unasked");
      await row.click();
      assert.deepStrictEqual(await q.locator("#batchView .chip.on").allTextContents(), ["Fantasy×", "Action×", "LitRPG×", "Magic×"]);
      await q.locator("#batchView .chip.on", { hasText: "Action" }).click();
      await row.click();
      assert.strictEqual(await q.locator("#batchView .chip.on").count(), 0, "off takes them back out");
      await row.click();
      await q.goBack();
      await until(q, () => !state.batch);
      await q.waitForTimeout(500);
      await open();
      await q.locator(".batch-site-tags .row").waitFor();
      assert.strictEqual(await q.locator("#batchView .chip.on").count(), 4, "on stays on for the next story");
      // With a collection and tags, its later clips can take them too (on by default).
      const later = q.locator(".batch-tag-new .row");
      assert.strictEqual(await later.locator(".choice-label").textContent(), "Tag new clips too");
      assert.strictEqual(await later.locator("input").isChecked(), true);
      // A clip joining a collection marked so takes the tags all its clips share.
      const joined = await q.evaluate(() => {
        const a = { id: "a1", folder: "A Story", folderTagNew: true, tags: ["Fantasy", "Magic"] };
        const b = { id: "b1", folder: "A Story", folderTagNew: true, tags: ["fantasy", "Action"] };
        const c = { id: "c1", tags: ["Mine"] };
        const was = state.pages;
        state.pages = [a, b, c];
        joinFav(c, "A Story");
        const out = { tags: c.tags, on: c.folderTagNew };
        setFolderTagNew("A Story", false);
        const d = { id: "d1" };
        state.pages.push(d);
        joinFav(d, "A Story");
        out.off = d.tags || [];
        state.pages = was;
        return out;
      });
      assert.deepStrictEqual(joined, { tags: ["Mine", "Fantasy"], on: true, off: [] });
      // Links with no story page behind them show no row.
      await q.goBack();
      await until(q, () => !state.batch);
      await q.waitForTimeout(500);
      await q.evaluate(() => openBatch("https://a.example/1\nhttps://a.example/2"));
      await q.locator("#batchView .batch-links").waitFor();
      assert.strictEqual(await q.locator(".batch-site-tags .row").count(), 0);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("a note: New note picks paper, opens in Scroll with the pen on, can show as Pages, grows with a stroke on its last sheet, has its own settings, and has its own part of the library (2.0.0)", async () => {
      const q = await page(browser, 390);
      await q.click("#severalBtn");
      await q.locator("#batchView .row", { hasText: "New note" }).click();
      const kinds = await q.locator(".paper-row .choice-label").allTextContents();
      assert.deepStrictEqual(kinds, ["Blank note", "Lines note", "Squares note"]);
      await q.locator(".paper-row", { hasText: "Lines note" }).click();
      await until(q, () => !!state.open && state.open.note && C.ink.on && document.querySelectorAll("#readerFrame").length && (C.reader.frameDoc || document).querySelectorAll("svg.co-ink").length === 1);
      await q.waitForTimeout(1200);
      assert.strictEqual(await q.evaluate(() => state.open.note.paper), "lines");
      assert.strictEqual(await q.evaluate(() => C.reader.paged || pagesOn()), false, "a note is always a scroll");
      // A stroke on the last sheet adds one (a touch screen draws with the pen alone, so Finger goes on).
      await q.evaluate(() => C.ink.setting({ ...inkPrefs(), finger: true }));
      const box = await q.evaluate(() => { const r = C.reader.frameDoc.querySelector("svg.co-ink").getBoundingClientRect(); return [r.x, r.y]; });
      const fb = await q.locator("#readerFrame").boundingBox();
      await q.mouse.move(fb.x + box[0] + 60, fb.y + box[1] + 100);
      await q.mouse.down();
      await q.mouse.move(fb.x + box[0] + 160, fb.y + box[1] + 160, { steps: 8 });
      await q.mouse.up();
      await until(q, () => C.files.noteSheets() === 2 && (C.reader.frameDoc || document).querySelectorAll(".co-comic > img").length === 2);
      // Its Aa sheet: Layout and Draw; Auto-scroll is off for a note until its switch in Layout is on (2026-12).
      await q.click("#readerAa");
      const tabs = () => q.locator(".sheet-tabs label, .sheet-tabs button").allTextContents();
      assert.deepStrictEqual(await tabs(), ["Layout", "Draw"]);
      assert.strictEqual(await q.locator("#readerScroll").isHidden(), true);
      await q.locator("#readingSheet .switch-row", { hasText: "Auto-scroll button" }).click();
      assert.deepStrictEqual(await tabs(), ["Layout", "Auto-scroll", "Draw"], "its tab comes with the switch");
      assert.strictEqual(await q.locator("#readerScroll").isHidden(), false);
      await q.locator(".sheet-tabs .seg-item", { hasText: "Auto-scroll" }).click();
      assert.ok(await q.getByText("Go on to the next note").isVisible(), "the note's own wording");
      // Show as Pages: a sheet at a time, and the pen still draws on it (2026-11).
      await q.locator(".sheet-tabs .seg-item", { hasText: "Layout" }).click();
      await q.locator("#readingSheet .rc-row", { hasText: "Show as" }).getByText("Pages").click();
      await until(q, () => C.reader.paged && pagesOn());
      await q.evaluate(() => closeSheet(true));
      await q.waitForTimeout(600);
      const before = await q.evaluate(() => C.ink.count());
      const shown = await q.evaluate(() => { const r = [...C.reader.frameDoc.querySelectorAll("svg.co-ink")].map((x) => x.getBoundingClientRect()).find((r) => r.left >= 0 && r.left < innerWidth); return [r.x, r.y]; });
      await q.mouse.move(fb.x + shown[0] + 60, fb.y + shown[1] + 100);
      await q.mouse.down();
      await q.mouse.move(fb.x + shown[0] + 160, fb.y + shown[1] + 160, { steps: 8 });
      await q.mouse.up();
      await until(q, (b) => C.ink.count() > b, before);
      await q.evaluate(() => closeSheet(true));
      // The library lists it apart from clips and files.
      await q.evaluate(() => closeReader());
      await q.locator("#library .overline, #library .section-head", { hasText: "Notes · 1" }).first().waitFor({ timeout: 5000 });
      assert.strictEqual(await q.locator("#library .page-card", { hasText: "Note," }).count(), 1);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("typed text on a note: Add › Text, edited from Select, undone, kept, and in Save as PDF as words you can search (2.0.0)", async () => {
      const q = await page(browser, 390);
      await q.click("#severalBtn");
      await q.locator("#batchView .row", { hasText: "New note" }).click();
      await q.locator(".paper-row", { hasText: "Blank note" }).click();
      await until(q, () => !!state.open && state.open.note && C.ink.on && (C.reader.frameDoc || document).querySelectorAll("svg.co-ink").length === 1);
      await q.waitForTimeout(1200);
      await q.locator('.ink-bar [data-act="add"]').click();
      await q.locator(".ink-pop button", { hasText: "Text" }).click();
      await q.locator("#menuSheet textarea.note-text").fill("Hello note\nsecond line");
      await q.locator("#menuSheet .row", { hasText: "Done" }).click();
      await until(q, () => C.ink.strokes(1).some((x) => x.t === "x"));
      const t = await q.evaluate(() => C.ink.strokes(1).find((x) => x.t === "x"));
      assert.strictEqual(t.text, "Hello note\nsecond line");
      assert.ok(t.w > 0 && t.h > 0 && t.z === 0.026, JSON.stringify(t));
      assert.strictEqual(await q.evaluate(() => C.reader.frameDoc.querySelectorAll(".co-ink text.txt tspan").length), 2, "one line each");
      // It is taken, so it can be moved; Edit text changes the words and the size.
      assert.strictEqual(await q.evaluate(() => C.ink.state().tool), "select");
      await q.locator('.ink-bar [data-act="edittext"]').click();
      assert.strictEqual(await q.locator("#menuSheet textarea.note-text").inputValue(), "Hello note\nsecond line");
      await q.locator("#menuSheet textarea.note-text").fill("Changed");
      await q.locator("#menuSheet label", { hasText: "Large" }).click();
      await q.locator("#menuSheet .row", { hasText: "Done" }).click();
      await until(q, () => C.ink.strokes(1).some((x) => x.t === "x" && x.text === "Changed" && x.z === 0.038));
      // Undo brings the words and size back, Redo changes them again.
      await q.locator('.ink-bar [data-act="undo"]').click();
      assert.deepStrictEqual(await q.evaluate(() => { const x = C.ink.strokes(1).find((y) => y.t === "x"); return [x.text, x.z]; }), ["Hello note\nsecond line", 0.026]);
      await q.locator('.ink-bar [data-act="redo"]').click();
      assert.strictEqual(await q.evaluate(() => C.ink.strokes(1).find((y) => y.t === "x").text), "Changed");
      // Kept with the note, and back when it opens again.
      await q.waitForTimeout(1200);
      const saved = await q.evaluate(() => C.store.readInk(state.open.id));
      assert.strictEqual(saved.pages["1"].find((x) => x.t === "x").text, "Changed");
      // Save as PDF sets it in the sheet, and as words the PDF can be searched for.
      const words = await q.evaluate(async () => {
        const { blob } = await C.notes.toPdf(state.open, C.files.heldPdf(), C.ink.strokes);
        const doc = await C.pdf.open(blob);
        const items = await doc.text(1);
        doc.close();
        return items.map((i) => i.s).join(" ");
      });
      assert.ok(/Changed/.test(words), words);
      // (Reading the exported PDF back opens pdf.js's sandbox, which says so in the console.)
      const errs = q.errors.filter((e) => !/sandboxed and lacks the 'allow-same-origin'/.test(e));
      assert.deepStrictEqual(errs, [], errs.join(" | "));
      await q.context().close();
    });

    await test("opening a PDF offers Make a note as a third choice, named as the file is, and Show has All notes only once there is a note (2.0.0)", async () => {
      const maker = await browser.newPage();
      await maker.setContent("<style>@page{size:A4;margin:0} div{padding:60px;font:24px sans-serif;page-break-after:always}</style><div><p>One</p></div><div><p>Two</p></div>");
      const bytes = [...await maker.pdf({ format: "A4" })];
      await maker.close();
      const q = await page(browser, 390);
      await q.evaluate(async (b) => { const real = askKeep; askKeep = async () => false; try { await openFile(new File([new Uint8Array(b)], "plain.pdf", { type: "application/pdf" }), null, false); } finally { askKeep = real; } }, bytes);
      await until(q, () => !!document.querySelector(".page-card"));
      const showItems = async () => {
        await q.locator(".show-wrap .dropdown-btn").click();
        const items = await q.locator(".show-wrap .dropdown-item").allInnerTexts();
        // Closed by choosing what is chosen already.
        await q.locator(".show-wrap .dropdown-item", { hasText: /^\s*All\s*$/ }).click();
        await q.locator(".show-wrap .dropdown-menu").waitFor({ state: "detached" });
        return items.map((t) => t.trim());
      };
      assert.ok(!(await showItems()).includes("All notes"), "no note yet, no All notes");
      // Opening a PDF: Keep a copy, Read from where it is, and Make a note.
      q.evaluate(async (b) => { await openFile(new File([new Uint8Array(b)], "My sketch.pdf", { type: "application/pdf" }), null, true); }, bytes).catch(() => {});
      await q.locator("#menuSheet .row").first().waitFor();
      assert.deepStrictEqual(await q.locator("#menuSheet .row .choice-label").allInnerTexts(), ["Keep a copy", "Read from where it is", "Make a note"]);
      await q.locator("#menuSheet .row", { hasText: "Make a note" }).click();
      await until(q, () => !!state.open && !!state.open.note && (C.reader.frameDoc || document).querySelectorAll("svg.co-ink").length === 2, null, 20000);
      assert.strictEqual(await q.evaluate(() => state.open.title), "My sketch", "named as the file is, with no (note)");
      assert.strictEqual(await q.evaluate(() => state.open.link || state.open.file || null), null, "a note has no file to read from");
      await q.evaluate(() => closeReader());
      // Now All notes is there, and lists the note alone.
      const items = await showItems();
      assert.strictEqual(items.indexOf("All notes"), items.indexOf("All") + 1, "right under All");
      await q.locator(".show-wrap .dropdown-btn").click();
      await q.locator(".show-wrap .dropdown-item", { hasText: "All notes" }).click();
      await until(q, () => state.filter === "notes");
      assert.deepStrictEqual(await q.locator("#library .page-card .card-title").allInnerTexts(), ["My sketch"]);
      // Deleting the last note puts the filter back to All.
      await q.evaluate(async () => { const n = state.pages.find((x) => x.note); await C.store.removePage(n.id); state.pages = state.pages.filter((x) => !x.note); await C.store.writeIndex(state.pages); renderLibrary(); });
      await until(q, () => state.filter === "all");
      const errs = q.errors.filter((e) => !/sandboxed and lacks the 'allow-same-origin'/.test(e));
      assert.deepStrictEqual(errs, [], errs.join(" | "));
      await q.context().close();
    });

    await test("the reader's bar shows a name changed elsewhere (a sync, Edit clips) at once, but never over one being typed (2026-12)", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await q.locator(".page-card .card-title", { hasText: "The Long Haul Flight" }).waitFor({ timeout: 10000 });
      await q.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      await q.locator("#readerView:not([hidden])").waitFor();
      await frameText(q).getByText("oceanic track").waitFor();
      // As sync's setPages does: the open clip's own object changed in place, then the library drawn.
      await q.evaluate(() => { state.open.title = "Named on the tablet"; renderLibrary(); });
      assert.strictEqual(await q.locator("#readerName .reader-title").innerText(), "Named on the tablet");
      // A name being typed in the bar stays as it is.
      await q.locator("#readerName .reader-title").click();
      await q.locator(".reader-title-input").fill("My own name");
      await q.evaluate(() => { state.open.title = "Named again"; renderLibrary(); });
      assert.strictEqual(await q.locator(".reader-title-input").inputValue(), "My own name");
      assert.ok(await q.locator(".reader-title-input").evaluate((n) => n === document.activeElement), "still being typed in");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("renames a clip or a note from the name in the reader's bar, on a phone too, with smaller icons there (2.0.0)", async () => {
      const q = await page(browser, 390);
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await q.locator(".page-card .card-title", { hasText: "The Long Haul Flight" }).waitFor({ timeout: 10000 });
      await q.locator(".page-card", { hasText: "The Long Haul Flight" }).first().click();
      await q.locator("#readerView:not([hidden])").waitFor();
      await frameText(q).getByText("oceanic track").waitFor();
      await q.waitForTimeout(900);
      // A phone's reader bar shows the name, with 18 px icons in 38 px buttons.
      assert.strictEqual(await q.locator("#readerName .reader-title").innerText(), "The Long Haul Flight");
      const size = await q.evaluate(() => { const b = document.querySelector(".reader-bar .icon-btn").getBoundingClientRect(), v = document.querySelector(".reader-bar .icon-btn svg").getBoundingClientRect(); return [b.width, b.height, v.width, v.height]; });
      assert.deepStrictEqual(size, [38, 38, 18, 18]);
      // Escape leaves the name; an empty name does too.
      await q.locator("#readerName .reader-title").click();
      await q.keyboard.type("Never kept");
      await q.keyboard.press("Escape");
      assert.strictEqual(await q.evaluate(() => state.open.title), "The Long Haul Flight");
      assert.ok(await q.locator("#readerView:not([hidden])").isVisible(), "Escape ended the edit, not the reading");
      await q.locator("#readerName .reader-title").click();
      await q.locator(".reader-title-input").fill("   ");
      await q.keyboard.press("Enter");
      assert.strictEqual(await q.evaluate(() => state.open.title), "The Long Haul Flight");
      // Enter saves: the bar, the library, the saved page's heading, and the edit time that sends it to other devices.
      await q.locator("#readerName .reader-title").click();
      await q.locator(".reader-title-input").fill("Flight notes");
      await q.keyboard.press("Enter");
      await until(q, () => state.open.title === "Flight notes" && !!state.open.editedAt);
      assert.strictEqual(await q.locator("#readerName .reader-title").innerText(), "Flight notes");
      const stored = await q.evaluate(async () => ({ html: await C.store.readPage(state.open.id), idx: (await C.store.readIndex()).find((x) => x.id === state.open.id).title }));
      assert.ok(/<h1[^>]*>Flight notes<\/h1>/.test(stored.html), "the page's heading");
      assert.strictEqual(stored.idx, "Flight notes");
      // Tapping away saves too.
      await q.locator("#readerName .reader-title").click();
      await q.locator(".reader-title-input").fill("Flight notes 2");
      await q.locator(".reader-bar #readerBack").focus();
      await until(q, () => state.open.title === "Flight notes 2");
      await q.evaluate(() => closeReader());
      await q.locator(".page-card .card-title", { hasText: "Flight notes 2" }).waitFor();
      // A note renames the same way.
      await q.click("#severalBtn");
      await q.locator("#batchView .row", { hasText: "New note" }).click();
      await q.locator(".paper-row", { hasText: "Blank note" }).click();
      await until(q, () => !!state.open && state.open.note && !!(C.reader.frameDoc || document).querySelector("svg.co-ink"));
      await q.locator("#readerName .reader-title").click();
      await q.locator(".reader-title-input").fill("Shopping");
      await q.keyboard.press("Enter");
      await until(q, () => state.open.title === "Shopping");
      assert.strictEqual(await q.evaluate(async () => (await C.store.readIndex()).find((x) => x.id === state.open.id).title), "Shopping");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
      // A computer keeps its 44 px buttons and 22 px icons.
      const w = await page(browser, 1280);
      await w.click("#severalBtn");
      await w.locator("#batchView .row", { hasText: "New note" }).click();
      await w.locator(".paper-row", { hasText: "Blank note" }).click();
      await until(w, () => !!state.open && state.open.note);
      await w.waitForTimeout(900);
      assert.deepStrictEqual(await w.evaluate(() => { const b = document.querySelector(".reader-bar .icon-btn").getBoundingClientRect(), v = document.querySelector(".reader-bar .icon-btn svg").getBoundingClientRect(); return [b.width, b.height, v.width, v.height]; }), [44, 44, 22, 22]);
      await w.context().close();
    });

    await test("a new note made in a collection joins it, and one made under a tag filter takes the tag (2026-11-13)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = { id: "nc1", url: "", title: "Chapter", site: "", savedAt: 1, minutes: 1, mode: "full", at: 0, finished: false, folder: "Serial", folderAt: 1, tags: ["plane"] };
        await S.writeIndex([c]);
        await S.writePage(c.id, "<!doctype html><html><body><p>x</p></body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await until(q, () => !!document.querySelector('.tile[data-name="Serial"]'));
      await q.evaluate(() => openFolder("Serial"));
      await q.click("#folderAdd");
      await q.locator("#batchView .row", { hasText: "New note" }).click();
      await q.locator(".paper-row", { hasText: "Blank note" }).click();
      await until(q, () => !!state.open && state.open.note);
      assert.strictEqual(await q.evaluate(() => state.open.folder), "Serial");
      assert.strictEqual(await q.evaluate(async () => (await C.store.readIndex()).find((x) => x.id === state.open.id).folder), "Serial");
      await q.evaluate(() => closeReader());
      // Under a tag filter, a note made from the Save screen takes the tag.
      await q.evaluate(() => { closeFolder && closeFolder(); setFilter("#plane"); });
      await q.click("#severalBtn");
      await q.locator("#batchView .row", { hasText: "New note" }).click();
      await q.locator(".paper-row", { hasText: "Blank note" }).click();
      await until(q, () => !!state.open && state.open.note && !state.open.folder);
      assert.deepStrictEqual(await q.evaluate(() => state.open.tags), ["plane"]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    await test("Save the narration gives a clip its own sound, which plays in place of Narrate and never syncs; a collection gives each clip one", async () => {
      const q = await page(browser, 390);
      for (const f of ["article.html", "chapters.html"]) {
        await q.fill("#saveUrl", ROOT + "test/fixtures/" + f);
        await q.press("#saveUrl", "Enter");
        await until(q, (n) => state.pages.length >= n, f === "article.html" ? 1 : 2);
      }
      await q.evaluate(async () => {
        const A = window.Waypage.platform.audio;
        Object.defineProperty(A, "canVoice", { get: () => true, configurable: true });
        window.asked = [];
        window.played = [];
        A.voice = async (o) => {
          asked.push(o);
          if (voiceStep) voiceStep({ n: o.items.length, of: o.items.length });
          return { uri: "file:///cache/" + o.name + ".m4a", dur: o.items.length * 5, size: 100, t0: o.items.map((_, i) => i * 5), t1: o.items.map((_, i) => i * 5 + 4) };
        };
        A.stopVoicing = () => {};
        A.play = async (o) => { played.push(o); };
        window.Waypage.platform.keepMade = async (from, name) => "file:///data/Files/" + name;
        state.pages.forEach((x, i) => { x.folder = "Flights"; x.folderAt = 1000 - i; });
        await window.Waypage.store.writeIndex(state.pages);
      });
      const clip = await q.evaluate(() => state.pages.find((x) => /Long Haul/.test(x.title)).id);
      await q.evaluate((id) => makeAudiobook({ page: state.pages.find((x) => x.id === id) }), clip);
      const one = await q.evaluate(async (id) => {
        const p = state.pages.find((x) => x.id === id);
        const data = await window.Waypage.store.readListen(id);
        return { count: state.pages.length, own: audioFor(p) === p, audiobook: isAudiobook(p), mode: modeOf(p), ours: p.audio.ours, chapters: p.audio.chapters.length, dur: p.audio.dur,
          words: data.pieces.map((x) => x.text).join(" "), covered: data.ranges, synced: JSON.stringify(window.Waypage.backup.cleanMeta(p, p.id)), car: carBookOk(p) && !carClipOk(p) };
      }, clip);
      // No new entry: the clip itself has the sound, reads along with itself, and isn't an audiobook of its own.
      assert.strictEqual(one.count, 2);
      assert.ok(one.own && !one.audiobook && one.mode === "book" && one.ours && one.car, JSON.stringify(one));
      assert.ok(/oceanic track/.test(one.words), "the words to read along with are the clip's text");
      assert.deepStrictEqual(one.covered, [[0, one.dur]]);
      // The start and its two headings are its chapters.
      assert.strictEqual(one.chapters, 3);
      // The sound's files stay on this device: not in what syncs or is backed up.
      assert.ok(!/file:\/\/\/data|"audio"/.test(one.synced), one.synced);
      // Narrate's button plays the sound, with no speaking.
      await q.evaluate((id) => openPage(id), clip);
      await q.locator("#readerView:not([hidden])").waitFor();
      await q.evaluate(() => { window.spoke = 0; const S = window.Waypage.platform.speech; S.play = async () => { spoke++; }; });
      await q.click("#readerAloud");
      await until(q, () => played.length === 1);
      assert.strictEqual(await q.evaluate(() => spoke), 0);
      assert.ok(await q.evaluate((id) => played[0].key === id && played[0].parts.length === state.pages.find((x) => x.id === id).audio.parts.length, clip), "plays the made files");
      await q.evaluate(() => { listenStop(); closeReader(); });
      // A collection: each clip without a sound gets its own; the one made already is left.
      const n = await q.evaluate(() => asked.length);
      await q.evaluate(() => makeAudiobook({ folder: "Flights" }));
      const all = await q.evaluate((k) => ({ voiced: folderPages("Flights").filter(voicedSound).length, count: state.pages.length,
        engines: asked.slice(k).every((o) => "engine" in o && "voice" in o && o.items.length) }), n);
      assert.deepStrictEqual(all, { voiced: 2, count: 2, engines: true });
      // Storage removes every saved narration at once, to make room.
      await q.click("#settingsBtn");
      await q.locator(".nav-row", { hasText: "Storage" }).click();
      const room = q.locator(".room-narrations");
      await room.waitFor();
      assert.ok(/2 clips with a saved narration/.test(await room.innerText()), await room.innerText());
      await q.evaluate(() => { window.confirm = () => true; });
      await room.click();
      await until(q, () => !document.querySelector(".room-narrations"));
      assert.strictEqual(await q.evaluate(() => state.pages.filter(voicedSound).length), 0);
      // Narrate reads it again once it's removed.
      assert.ok(await q.evaluate((id) => { const p = state.pages.find((x) => x.id === id); return !p.audio && !audioFor(p); }, clip));
      assert.deepStrictEqual(q.errors.filter((e) => !/waypage-fetch/.test(e)), []);
      await q.context().close();
    });

    await test("Find the book checks each book against a minute of the narrator, the one that fits first (2026-11)", async () => {
      const q = await page(browser, 390);
      const id = await q.evaluate(async () => {
        const C = window.Waypage, A = C.platform.audio;
        Object.defineProperty(A, "canTranscribe", { get: () => true, configurable: true });
        A.models = async () => ({ supported: true, packs: [{ id: "better", title: "Better", note: "", size: 1, bytes: 1, ready: true }] });
        await listenModels();
        const book = "On an exceptionally hot evening early in July a young man came out of the garret in which he lodged in S. Place and walked slowly, as though in hesitation, towards K. bridge. He had successfully avoided meeting his landlady on the staircase, and each time the student Raskolnikov passed he thought of Petersburg and of the old woman Alyona Ivanovna.";
        const other = "One evening at the very beginning of July a youth left the little room he rented and went towards the bridge, and the student Raskolnikov remembered Petersburg and the pawnbroker Alyona Ivanovna with dread.";
        const filler = Array.from({ length: 20 }, () => "Lighthouses were once kept by families who lived beside the lamp all year, trimming wicks and polishing lenses through the long winters.");
        window.foundBooks = { pg1: [other, ...filler], pg2: [book, ...filler], se1: filler };
        foundTexts = async (s) => foundBooks[s.id];
        const src = (key) => C.discover.sources.find((x) => x.key === key);
        src("pg").search = async () => [{ id: "pg1", title: "Crime and Punishment", by: "Fyodor Dostoyevsky", tr: "Frederick Whishaw", epub: "https://example.org/1.epub", url: "https://example.org/1" },
          { id: "pg2", title: "Crime and Punishment", by: "Fyodor Dostoyevsky", tr: "Constance Garnett", epub: "https://example.org/2.epub", url: "https://example.org/2" }];
        src("se").search = async () => [{ id: "se1", title: "Lighthouses", by: "Someone", epub: "https://example.org/3.epub", url: "https://example.org/3" }];
        src("ws").search = async () => [];
        const m = await newAudiobook({ title: "Crime and Punishment (Unabridged)", byline: "Fyodor Dostoyevsky", file: { name: "c.mp3", kind: "audio", ext: "mp3", size: 10 }, link: "x",
          audio: { parts: [{ ref: "x", name: "c.mp3", size: 10, dur: 600 }], chapters: [], dur: 600 } }, null);
        arrived(m);
        const words = book.split(" ");
        await C.store.writeListen(m.id, { pieces: [{ t0: 0, t1: words.length * 0.4, text: book }], ranges: [[0, 60]] });
        return m.id;
      });
      await q.evaluate((i) => { openPage(i); }, id);
      await until(q, () => state.open && state.open.id !== undefined);
      // A new file's first sheet can come up as it opens.
      await until(q, () => { if (state.sheet !== "listenFind") { if (state.sheet) closeSheet(true); openSheet("listenFind"); } return document.querySelectorAll(".listen-found-row").length > 0; });
      await until(q, () => document.querySelectorAll(".listen-found-row").length === 3 && document.querySelector(".listen-heard") && ![...document.querySelectorAll(".listen-fit")].some((b) => /Testing/.test(b.textContent)), null, 15000);
      const rows = await q.evaluate(() => [...document.querySelectorAll(".listen-found-row")].map((r) => r.querySelector(".choice-note").textContent + " | " + ((r.querySelector(".listen-fit") || {}).textContent || "")));
      assert.deepStrictEqual(rows, ["Translated by Constance Garnett · Project Gutenberg | Same words",
        "Translated by Frederick Whishaw · Project Gutenberg | Another translation",
        "Someone · Standard Ebooks | Doesn't match"]);
      assert.ok(/Heard: “On an exceptionally hot/.test(await q.evaluate(() => document.querySelector(".listen-heard").textContent)));
      const errors = q.errors.filter((e) => !/waypage-fetch/.test(e));
      assert.deepStrictEqual(errors, [], errors.join(" | "));
      await q.context().close();
    });

    await test("a zip of sound files is one audiobook, played from inside the zip (2026-11)", async () => {
      const q = await page(browser, 390);
      const got = await q.evaluate(async () => {
        const C = window.Waypage, A = C.platform.audio, F = C.platform.files;
        Object.defineProperty(A, "native", { get: () => true, configurable: true });
        window.probed = [];
        A.probe = async (ref, offset, length) => { probed.push([ref, offset, length]); return { duration: 30000 }; };
        window.released = [];
        F.release = async (ref) => { released.push(ref); };
        const make = async (files) => {
          const parts = [];
          const z = C.backup.zipWriter((b) => { parts.push(b); });
          for (const [name, text] of files) await z.add(name, new TextEncoder().encode(text));
          await z.finish();
          return new File(parts, "The Road.zip", { type: "application/zip" });
        };
        const file = await make([["The Road/02 Two.mp3", "second part"], ["The Road/01 One.mp3", "first part!"], ["__MACOSX/The Road/._01 One.mp3", "junk"], ["notes.txt", "hi"]]);
        const kind = await C.files.kindOf(file);
        const took = await addAudiobookZip(file, "content://zip");
        const p = state.pages.find((x) => x.title === "The Road");
        const inside = [];
        for (const part of p.audio.parts) inside.push(await file.slice(part.offset, part.offset + part.length).text());
        const none = await addAudiobookZip(await make([["a.txt", "no sound"]]), "content://other");
        return { kind, took, none, zip: p.audio.zip, link: p.link, names: p.audio.parts.map((x) => x.name), inside, chapters: p.audio.chapters.map((c) => c.title + "@" + c.t),
          play: (await partsToPlay(p)).map((x) => x.uri + ":" + (x.offset > 0) + ":" + x.length), probed: probed.length };
      });
      assert.strictEqual(got.kind, "zip");
      assert.ok(got.took && !got.none);
      assert.strictEqual(got.zip, true);
      assert.strictEqual(got.link, "content://zip");
      assert.deepStrictEqual(got.names, ["01 One.mp3", "02 Two.mp3"]);
      assert.deepStrictEqual(got.inside, ["first part!", "second part"]);
      assert.deepStrictEqual(got.chapters, ["01 One@0", "02 Two@30"]);
      assert.deepStrictEqual(got.play, ["content://zip:true:11", "content://zip:true:11"]);
      assert.strictEqual(got.probed, 2);
      await q.context().close();
    });

    await test("the narrator away from the book: a card offers the transcript or another book (2026-11)", async () => {
      const q = await page(browser, 390);
      const id = await q.evaluate(async () => {
        const m = await newAudiobook({ title: "Away", byline: "", file: { name: "w.mp3", kind: "audio", ext: "mp3", size: 10 }, link: "x",
          audio: { parts: [{ ref: "x", name: "w.mp3", size: 10, dur: 600 }], chapters: [], dur: 600 } }, null);
        arrived(m);
        listenMode(m, "book", { id: "bookaway1", url: "https://example.org/away" });
        showLost(m, 250);
        return m.id;
      });
      const card = await q.evaluate(() => document.getElementById("listenLost").textContent);
      assert.ok(/The narrator left the book 4 minutes ago/.test(card), card);
      assert.ok(/Show the transcript/.test(card) && /Find another book/.test(card));
      await q.evaluate(() => [...document.querySelectorAll("#listenLost button")].find((b) => /Show the transcript/.test(b.textContent)).click());
      await until(q, () => document.getElementById("listenLost").hidden);
      const l = await q.evaluate((i) => state.pages.find((p) => p.id === i).listen, id);
      assert.strictEqual(l.mode, "transcript");
      assert.ok(!l.book && l.was && l.was.id === "bookaway1", JSON.stringify(l));
      assert.deepStrictEqual(await q.evaluate((i) => window.Waypage.backup.cleanListen(state.pages.find((p) => p.id === i).listen).was, id), { id: "bookaway1", url: "https://example.org/away" });
      await q.context().close();
    });

    await test("an audiobook's dot drags along the chapter and seeks once, on letting go (1.58.2)", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      const id = await q.evaluate(async () => {
        const A = window.Waypage.platform.audio;
        window.heard = [];
        A.play = async (o) => { heard.push("play " + o.pos / 1000); };
        A.seek = (part, ms) => { heard.push("seek " + ms / 1000); };
        const m = await newAudiobook({ title: "Drag", byline: "", file: { name: "d.mp3", kind: "audio", ext: "mp3", size: 10 }, link: "x",
          audio: { parts: [{ ref: "x", name: "d.mp3", size: 10, dur: 600 }], chapters: [{ t: 0, title: "One" }, { t: 300, title: "Two" }], dur: 600 } }, null);
        arrived(m);
        return m.id;
      });
      // Opening a linked file can wait on its first page being drawn; the player is up before that.
      await q.evaluate((i) => { openPage(i); }, id);
      await until(q, () => !document.getElementById("listenPlayer").hidden);
      // "Added" sits over the track for a moment, and the reader slides in.
      // and a new file's first sheet can come up over it.
      await until(q, () => {
        document.getElementById("toast").hidden = true;
        if (state.sheet) closeSheet(true);
        const r = document.getElementById("listenTrack").getBoundingClientRect();
        return !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest("#listenTrack");
      });
      let r = null;
      for (let was = null, i = 0; i < 20; was = r, i++) {
        await q.waitForTimeout(200);
        r = await q.locator("#listenTrack").boundingBox();
        if (was && was.x === r.x && was.y === r.y) break;
      }
      assert.ok(r.height >= 44, "a finger-sized track");
      const cdp = await ctx.newCDPSession(q);
      const touch = (type, f) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: r.x + r.width * f, y: r.y + r.height / 2 }] });
      const now = () => q.evaluate(() => [document.getElementById("listenAt").textContent, heard.join(", ")]);
      await touch("touchStart", 0.1);
      for (const f of [0.2, 0.4, 0.6]) { await touch("touchMove", f); await q.waitForTimeout(30); }
      assert.deepStrictEqual(await now(), ["3:00", ""], "the dot and time follow the finger, nothing plays yet");
      await touch("touchEnd");
      await until(q, () => heard.length > 0);
      assert.deepStrictEqual(await now(), ["3:00", "play 180"]);
      await q.evaluate(() => { lis.state = "playing"; });
      await touch("touchStart", 0.5);
      await touch("touchMove", 0.25);
      await touch("touchEnd");
      await until(q, () => heard.length > 1);
      assert.deepStrictEqual(await now(), ["1:15", "play 180, seek 75"]);
      await ctx.close();
    });

    await test("an audiobook's bookmarks, and searching and finding in its whole transcript (2026-11)", async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
      const q = await ctx.newPage();
      const errors = [];
      q.on("pageerror", (e) => errors.push(e.message));
      await q.goto(ROOT);
      await q.waitForSelector("#saveUrl");
      const id = await q.evaluate(async () => {
        const A = window.Waypage.platform.audio;
        window.heard = [];
        A.play = async (o) => { heard.push("play " + o.pos / 1000); };
        A.seek = (part, ms) => { heard.push("seek " + ms / 1000); };
        const m = await newAudiobook({ title: "Marks", byline: "", file: { name: "m.mp3", kind: "audio", ext: "mp3", size: 10 }, link: "x",
          audio: { parts: [{ ref: "x", name: "m.mp3", size: 10, dur: 600 }], chapters: [{ t: 0, title: "One" }, { t: 300, title: "Two" }], dur: 600 } }, null);
        m.listen.t = 42;
        arrived(m);
        return m.id;
      });
      await q.evaluate((i) => { openPage(i); }, id);
      await until(q, () => !document.getElementById("listenPlayer").hidden);
      await until(q, () => { document.getElementById("toast").hidden = true; if (state.sheet) closeSheet(true); return !state.sheet; });
      // Play sits in the middle of the player, with the bookmark on the right.
      const mid = await q.evaluate(() => { const p = document.getElementById("listenPlay").getBoundingClientRect(), b = document.getElementById("listenPlayer").getBoundingClientRect(); return Math.abs(p.left + p.width / 2 - (b.left + b.width / 2)); });
      assert.ok(mid < 2, "play is off centre by " + mid);
      await q.click("#listenMark");
      await until(q, () => (state.open.listen.bookmarks || []).length === 1 && /Bookmarked at 0:42/.test(document.getElementById("toast").textContent));
      assert.ok(await q.evaluate(() => document.getElementById("listenMark").classList.contains("on")), "the button shows a bookmark is here");
      await q.click("#toast .toast-act");
      await until(q, () => state.sheet === "listenMark");
      await q.fill("#readingBody .tag-input", "The storm");
      await q.click("#readingBody .btn-primary");
      await until(q, () => state.open.listen.bookmarks[0].note === "The storm");
      // Under the chapters, where tapping it plays from there.
      await q.evaluate(() => { if (state.sheet) closeSheet(true); });
      await q.click("#readerChapters");
      await until(q, () => !!document.querySelector(".listen-marks .row"));
      assert.match(await q.textContent(".listen-marks .row"), /The storm.*0:42.*One/);
      await q.click(".listen-marks .row");
      await until(q, () => heard.length > 0);
      assert.deepStrictEqual(await q.evaluate(() => heard), ["play 42"]);
      // A bookmark at the same moment opens the one there; Remove takes it away.
      await q.evaluate(() => { if (state.sheet) closeSheet(true); lis.state = "stopped"; lis.key = ""; });
      await q.click("#listenMark");
      await until(q, () => state.sheet === "listenMark");
      await q.click("#readingBody .btn-quiet");
      await until(q, () => !state.open.listen.bookmarks);
      // The whole transcript, both chapters, from Find in this clip.
      await q.evaluate(async () => {
        const a = state.open;
        a.listen.mode = "transcript";
        const piece = (t0, text) => ({ t0, t1: t0 + 4, text, words: text.split(" "), times: text.split(" ").map((_, i) => t0 + i) });
        await C.store.writeListen(a.id, { pieces: [piece(10, "Louis Blériot crossed the channel."), piece(310, "Later Blériot landed at Dover.")], ranges: [[0, 600]] });
        lis.data = null; lis.dataFor = "";
        closeSheet(true);
      });
      await q.evaluate(() => openFind());
      await until(q, () => state.sheet === "listenSearch");
      await q.fill("#readingBody input[type=search]", "bleriot");
      await until(q, () => document.querySelectorAll(".listen-hits .row").length === 2);
      assert.match(await q.textContent("#readingBody .menu-head .meta"), /Heard 2 times/);
      assert.match(await q.textContent(".listen-hits .row:nth-child(2)"), /Later Blériot landed.*5:11.*Two/);
      await q.click(".listen-hits .row:nth-child(2)");
      await until(q, () => heard.length > 1);
      assert.strictEqual((await q.evaluate(() => heard))[1], "play 310.7");
      assert.deepStrictEqual(errors, []);
      await ctx.close();
    });

    // Every screen at every size (the 320 px phone, a phone on its side, a
    // computer): each of these was cut off or missing before.
    await test("the car's collections: quick starts, the clips around where it was left, and no jumping a gap (2026-11-20)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store, all = [];
        for (let i = 1; i <= 20; i++) {
          const c = { id: "car" + i, url: "", title: "Part " + i, site: "", savedAt: i, minutes: 1, mode: "full", at: i <= 4 ? 1 : 0, finished: i <= 4, readAt: i <= 4 ? 100 + i : 0, folder: "Serial", folderAt: i };
          all.push(c);
        }
        // Two read since: Serial isn't one of the two that carry more.
        for (const n of ["Later", "Latest"]) all.push({ id: "car" + n, url: "", title: n, site: "", savedAt: 1, minutes: 1, mode: "full", readAt: n === "Later" ? 500 : 600, folder: n, folderAt: 1 });
        await S.writeIndex(all);
        for (const c of all) await S.writePage(c.id, "<!doctype html><html><body><p>The " + c.title + " goes on a while.</p><p>And then it ends.</p></body></html>", c);
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await until(q, () => state.pages.length === 22);
      const got = await q.evaluate(async () => {
        const list = { books: [], clips: [] };
        const c = await carFolderList(carFolders().find((f) => f.name === "Serial"), list, new Set());
        return { c, hidden: list.clips.every((x) => x.hide && x.items.length === 2) };
      });
      assert.deepStrictEqual(got.c.starts.map((x) => [x.label, x.id]), [["Continue", "c:car5"], ["Last read", "c:car4"], ["Newest", "c:car20"]]);
      assert.deepStrictEqual(got.c.at, [0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 18, 19]);
      assert.strictEqual(got.c.items[got.c.at.indexOf(3)], "c:car4");
      assert.ok(got.hidden);
      assert.deepStrictEqual(got.c.nos, got.c.at.map((k) => String(k + 1)));
      assert.strictEqual(got.c.look, "covers" === (await q.evaluate(() => folderLook("Serial"))) ? "grid" : "list");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });
    await test("the car's collection listened to last carries 40 ahead, goes past a clip it can't play, and shows the page's sort and numbers (2026-12)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store, all = [];
        for (let i = 1; i <= 60; i++) all.push({ id: "lc" + i, url: "", title: "Part " + i, site: "", savedAt: i, minutes: 1, mode: "full", at: i <= 2 ? 1 : 0, finished: i <= 2, readAt: i <= 2 ? 100 + i : 0, folder: "Long", folderAt: i, folderNo: i + 10, fav: i === 4 });
        await S.writeIndex(all);
        // Part 5 has no text the car can read.
        for (const c of all) await S.writePage(c.id, c.id === "lc5" ? "<!doctype html><html><body></body></html>" : "<!doctype html><html><body><p>The " + c.title + " goes on.</p></body></html>", c);
        localStorage.setItem("waypage.collectionSort", JSON.stringify({ Long: { how: "number", back: true } }));
        localStorage.setItem("waypage.collectionLook", JSON.stringify({ Long: "list" }));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await until(q, () => state.pages.length === 60);
      const got = await q.evaluate(async () => {
        const list = { books: [], clips: [] };
        const c = await carFolderList(carFolders()[0], list, new Set());
        return { c, four: list.clips.find((x) => x.id === "lc4"), info: mediaInfo(state.pages.find((p) => p.id === "lc7")) };
      });
      // Continue is Part 3 (index 2): from index 1 up to 41, then the newest two.
      assert.deepStrictEqual(got.c.at, [0, 1, 2, 3, ...Array.from({ length: 36 }, (_, k) => k + 5), 41, 58, 59]);
      assert.deepStrictEqual(got.c.gone, [4]);
      assert.strictEqual(got.c.look, "list");
      assert.strictEqual(got.c.nos[0], "11");
      // Newest first, as the page is sorted.
      assert.deepStrictEqual(got.c.shown.slice(0, 3).map((k) => got.c.items[k]), ["c:lc60", "c:lc59", "c:lc42"]);
      assert.strictEqual(got.four.fav, true);
      assert.deepStrictEqual([got.info.track, got.info.tracks, got.info.fav], [17, 70, false]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });
    await test("translating a clip counts up to 100% and no further (2026-11-29)", async () => {
      const q = await page(browser, 390);
      await q.evaluate(async () => {
        const S = window.Waypage.store;
        const c = { id: "trpct", url: "", title: "Many paragraphs", site: "", savedAt: 1, minutes: 5, mode: "full", lang: "en" };
        await S.writeIndex([c]);
        let html = "<!doctype html><html lang=\"en\"><body>";
        for (let i = 0; i < 50; i++) html += "<p>Paragraph " + i + " goes on about the ocean at night.</p>";
        await S.writePage(c.id, html + "</body></html>", c);
        localStorage.setItem("waypage.translateTo", JSON.stringify("fr"));
      });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => {
        window.Translator = class { static async availability() { return "available"; } static async create() { return { translate: async (s) => "FR " + s }; } };
        window.trLines = [];
        new MutationObserver(() => { const m = document.querySelector("#readingSheet [role=status]"); if (m) window.trLines.push(m.textContent); })
          .observe(document.getElementById("readingSheet"), { subtree: true, childList: true, characterData: true });
      });
      await until(q, () => state.pages.length === 1);
      await q.evaluate(() => openPage("trpct"));
      await until(q, () => state.open && !document.getElementById("readerTranslate").hidden);
      await q.click("#readerTranslate");
      await q.locator("#readingSheet .btn-primary").click();
      await until(q, () => /50 of 50/.test(document.getElementById("readingSheet").textContent));
      const pcts = await q.evaluate(() => window.trLines.map((s) => /(\d+)%/.exec(s)).filter(Boolean).map((m) => Number(m[1])));
      assert.deepStrictEqual([...new Set(pcts)], [40, 80, 100]);
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });
    await test("the picking bar, Draw bar, app lock and Stats fit at 320 px, on a phone's side and at 1280 px", async () => {
      const q = await page(browser, 320);
      await q.setViewportSize({ width: 320, height: 568 });
      await q.fill("#saveUrl", ARTICLE);
      await q.press("#saveUrl", "Enter");
      await until(q, () => state.pages.length === 1 && !state.saving.length);
      await q.evaluate(() => startSelect([state.pages[0].id]));
      const acts = await q.evaluate(() => [...document.querySelectorAll("#selectBar .select-act")].filter((b) => b.offsetWidth).map((b) => {
        const r = b.getBoundingClientRect(), w = b.querySelector("span").getBoundingClientRect();
        return { l: w.left, r: w.right, fits: w.left >= r.left - 1 && w.right <= r.right + 1, text: b.textContent.trim() };
      }));
      for (let i = 1; i < acts.length; i++) assert.ok(acts[i].l >= acts[i - 1].r, acts[i - 1].text + " runs into " + acts[i].text);
      assert.ok(acts.every((a) => a.fits), "a label is wider than its button");
      await q.evaluate(() => endSelect());
      await q.evaluate(async () => { const meta = await window.Waypage.notes.create("lines"); state.pages.unshift(meta); await window.Waypage.store.writeIndex(state.pages); openPage(meta.id); });
      await q.locator(".ink-bar:not([hidden])").waitFor();
      const rows = await q.evaluate(() => [...document.querySelectorAll(".ink-bar .ink-row")].map((r) => r.scrollWidth - r.clientWidth));
      assert.ok(rows.every((x) => x <= 0), "the Draw bar is cut off by " + rows.join(", ") + " px");
      await q.setViewportSize({ width: 844, height: 390 });
      await q.evaluate(() => { lockShow("unlock"); });
      await q.locator("#lockView:not([hidden])").waitFor();
      const lock = await q.evaluate(() => { const r = (id) => document.getElementById(id).getBoundingClientRect(); return { title: r("lockTitle").top, keys: r("lockKeys").bottom, forgot: r("lockForgot").bottom, h: innerHeight }; });
      assert.ok(lock.title >= 0 && lock.keys <= lock.h && lock.forgot <= lock.h, "the lock doesn't fit on a phone's side: " + JSON.stringify(lock));
      await q.goto(ROOT);
      await q.setViewportSize({ width: 1280, height: 800 });
      await q.waitForSelector("#saveUrl");
      await q.evaluate(() => goPlace("reading"));
      await until(q, () => { const h = document.getElementById("placeTitle"); return h.textContent === "Stats" && h.getBoundingClientRect().height > 0; });
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    // 1.78.1: Show and the word filter shared "waypage.filter"; the word
    // list (an object) there crashed the library, and a Show pick wiped it.
    await test("Show keeps its own key: a word filter list doesn't break the library, an old Show choice moves over", async () => {
      const list = { on: true, mode: "hide", words: ["spoiler"], cuts: [], at: 5 };
      const q = await page(browser, 390);
      await q.evaluate(async (l) => {
        state.pages = [{ id: "a", url: "https://example.org/a", title: "A", site: "example.org", savedAt: 1, minutes: 1, mode: "links", tags: ["Food"] }];
        await window.Waypage.store.writeIndex(state.pages);
        localStorage.removeItem("waypage.show");
        localStorage.setItem("waypage.filter", JSON.stringify(l));
      }, list);
      await q.reload();
      await q.waitForSelector("#saveUrl");
      await until(q, () => state.pages.length === 1 && !document.querySelector(".lib-stuck-text"));
      assert.strictEqual(await q.evaluate(() => state.filter), "all");
      assert.deepStrictEqual(await q.evaluate(() => window.Waypage.filter.global().words), ["spoiler"]);
      // Picking in Show leaves the word list alone.
      await q.evaluate(() => setFilter("unread"));
      assert.strictEqual(await q.evaluate(() => JSON.parse(localStorage.getItem("waypage.show"))), "unread");
      assert.deepStrictEqual(await q.evaluate(() => JSON.parse(localStorage.getItem("waypage.filter")).words), ["spoiler"]);
      // An old Show choice under the shared key moves to its own, once.
      await q.evaluate(() => { localStorage.removeItem("waypage.show"); localStorage.setItem("waypage.filter", JSON.stringify("#Food")); });
      await q.reload();
      await q.waitForSelector("#saveUrl");
      assert.strictEqual(await q.evaluate(() => state.filter), "#Food");
      assert.strictEqual(await q.evaluate(() => localStorage.getItem("waypage.filter")), null);
      assert.ok(!(await q.locator(".lib-stuck-text").count()), "the library opened");
      assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
      await q.context().close();
    });

    for (const width of [390, 1280]) {
      for (const theme of THEMES) {
        await test("opens at " + width + " px in " + theme + " with no errors", async () => {
          const q = await page(browser, width, theme);
          await q.waitForTimeout(300);
          assert.strictEqual(await q.evaluate(() => document.documentElement.dataset.theme), theme);
          const over = await q.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          assert.ok(over <= 0, "scrolls sideways by " + over + " px");
          assert.deepStrictEqual(q.errors, [], q.errors.join(" | "));
          await q.context().close();
        });
      }
    }
  } finally {
    await browser.close();
    server.kill();
  }
  console.log("\n" + passed + " passed" + (fails.length ? ", " + fails.length + " failed" : ""));
})().catch((e) => { console.error(e); process.exitCode = 1; });
