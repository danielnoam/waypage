// "Preview": pictures (or a video) of a screen, not a build. Starts
// server.js, fills the demo library from tools/shots.js, and shoots the
// scene at phone width in each theme asked for.
//
//   node tools/preview.js <topic> <scene> [options]
//
// <scene> is a README section from tools/shots.js (settings, reader, look,
// collections, ...) or a .js file of your own:
//
//   module.exports = async (p, { phone, theme, lang, home, openClip, until }) => {
//     await home(p);                        // the library, in this theme
//     await p.evaluate(() => openSettings());
//     await p.locator("#settingsView:not([hidden])").waitFor();
//     // return { x, y, width, height } to crop, or nothing for the screen
//   };
//
// Options:
//   --themes paper,night   the themes (default paper,night; sepia too)
//   --he                   Hebrew (right to left) as well as English
//   --desktop              1280 px as well as the 390 px phone
//   --tablet               820 x 1180 as well
//   --side                 a phone on its side (844 x 390) as well
//   --video                an MP4 of the scene, not a still (needs ffmpeg)
//   --out <dir>            where to save (default: the project's mockups
//                          folder, /mnt/project-files/waypage/mockups/<topic>,
//                          when it exists, else previews/<topic>)
//
// Files are <scene>-<phone|tablet|desktop|side>-<theme>[-he].png. A page error is printed and fails
// the run: a preview with a console error isn't one to show.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const S = require("./shots");

const SIZES = { phone: [390, 844], tablet: [820, 1180], desktop: [1280, 800], side: [844, 390] };

function parse(argv) {
  const o = { themes: ["paper", "night"], langs: ["en"], sizes: ["phone"], video: false, out: "" };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--themes") o.themes = argv[++i].split(",");
    else if (a === "--he") o.langs.push("he");
    else if (a === "--desktop") o.sizes.push("desktop");
    else if (a === "--tablet") o.sizes.push("tablet");
    else if (a === "--side") o.sizes.push("side");
    else if (a === "--video") o.video = true;
    else if (a === "--out") o.out = argv[++i];
    else rest.push(a);
  }
  [o.topic, o.scene] = rest;
  if (!o.topic || !o.scene || !/^[\w.-]+$/.test(o.topic)) throw new Error("usage: node tools/preview.js <topic> <scene|file.js> [--themes paper,night] [--he] [--desktop] [--tablet] [--side] [--video] [--out dir]");
  const shared = "/mnt/project-files/waypage/mockups";
  if (!o.out) o.out = fs.existsSync(shared) ? path.join(shared, o.topic) : path.join(__dirname, "..", "previews", o.topic);
  return o;
}

function sceneOf(name) {
  if (S.SHOTS[name]) return S.SHOTS[name];
  const file = path.resolve(name);
  if (!fs.existsSync(file)) throw new Error("No scene " + name + ": use one of " + Object.keys(S.SHOTS).join(", ") + ", or a .js file");
  return require(file);
}

async function main() {
  const o = parse(process.argv.slice(2));
  const scene = sceneOf(o.scene);
  fs.mkdirSync(o.out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(require("os").tmpdir(), "preview-"));
  const server = await S.startServer();
  const browser = await chromium.launch();
  const saved = [];
  let errors = 0;
  try {
    for (const size of o.sizes) {
      const [w, h] = SIZES[size];
      for (const lang of o.langs) for (const theme of o.themes) {
        // A context each, so a video holds only this shot and the theme or
        // language one shot leaves set can't leak into the next.
        const opened = Date.now();
        const p = await S.open(browser, w, theme, { viewport: { width: w, height: h }, ...(o.video ? { recordVideo: { dir: tmp, size: { width: w, height: h } } } : {}) });
        p.on("pageerror", () => errors++);
        p.previewTheme = theme;
        await S.seed(p);
        // Seeded in English, since seed() finds buttons by their English names.
        if (lang !== "en") { await p.evaluate((l) => localStorage.setItem("waypage.lang", l), lang); await p.goto(S.ROOT); await p.waitForSelector(".page-card"); }
        const base = path.basename(o.scene, ".js") + "-" + size + "-" + theme + (lang === "en" ? "" : "-" + lang);
        const start = Date.now();
        const clip = await scene(p, { phone: size !== "desktop", size, theme, lang, home: S.home, openClip: S.openClip, until: S.until, pick: S.pick, demo: S.DEMO, root: S.ROOT });
        await p.waitForTimeout(700);
        if (!o.video) {
          const file = path.join(o.out, base + ".png");
          await p.screenshot({ path: file, clip: clip || undefined });
          saved.push(file);
        }
        const video = p.video();
        await p.context().close();
        if (video) {
          const file = path.join(o.out, base + ".mp4");
          // The recording starts with the page, so skip the seeding.
          const skip = Math.max(0, (start - opened) / 1000 - 0.3).toFixed(2);
          execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", skip, "-i", await video.path(), "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart", file]);
          saved.push(file);
        }
        console.log("  " + saved[saved.length - 1]);
      }
    }
  } finally {
    await browser.close();
    server.kill();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  if (errors) { console.error(errors + " page error(s) above: fix them before showing this preview."); process.exitCode = 1; }
  return saved;
}

if (require.main === module) main().catch((e) => { console.error(e.message.split("\n")[0]); process.exit(1); });
