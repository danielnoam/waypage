// The native build's tools and the release bookkeeping: `node test/build.test.js`.
//
// No Android SDK or Mac here, but the ways a build quietly breaks can be
// checked without one: a bundle missing a file the page or its CSS loads,
// a versionCode that doesn't go up, and a version that disagrees with
// CHANGELOG.md or the ?v= on index.html's tags.
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { build, assetList, referencedByIndex, appVersion } = require("../tools/build-www.js");
const { versionCode } = require("../tools/android-version.js");
const manifest = require("../tools/android-manifest.js");

const ROOT = path.resolve(__dirname, "..");
let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("  ok - " + name); }
  catch (e) { console.error("  FAIL - " + name); console.error("    " + e.message); process.exitCode = 1; }
}

const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "waypage-www-")), "www");
build(out);

test("every file index.html loads is in the bundle", () => {
  for (const f of referencedByIndex()) assert.ok(fs.existsSync(path.join(out, f)), f + " missing");
});

test("every file a stylesheet in src/ loads is in sw.js's ASSETS", () => {
  const assets = assetList();
  for (const f of fs.readdirSync(path.join(ROOT, "src")).filter((n) => n.endsWith(".css"))) {
    assert.ok(assets.includes("src/" + f), "src/" + f + " not in ASSETS");
    const css = fs.readFileSync(path.join(ROOT, "src", f), "utf8");
    for (const [, url] of css.matchAll(/url\("([^"]+)"\)/g)) {
      assert.ok(assets.includes("src/" + url), "src/" + url + " (from " + f + ") not in ASSETS");
    }
  }
});

test("every script in src/ is in sw.js's ASSETS", () => {
  const assets = assetList();
  for (const f of fs.readdirSync(path.join(ROOT, "src")).filter((n) => n.endsWith(".js"))) {
    assert.ok(assets.includes("src/" + f), "src/" + f + " not in ASSETS");
  }
});

test("the bundle carries app-build.json with the version", () => {
  const info = JSON.parse(fs.readFileSync(path.join(out, "app-build.json"), "utf8"));
  assert.strictEqual(info.version, appVersion());
});

test("the app's index.html is marked native and edge to edge", () => {
  const html = fs.readFileSync(path.join(out, "index.html"), "utf8");
  assert.ok(/viewport-fit=cover/.test(html));
  assert.ok(/<html[^>]*class="native"/.test(html));
});

// An "## Unreleased" section may sit above it: work that landed on main
// and ships with the next release PR (tools/release.js).
test("CHANGELOG.md's newest numbered entry is APP_VERSION", () => {
  const log = fs.readFileSync(path.join(ROOT, "CHANGELOG.md"), "utf8");
  const m = log.match(/^## \[([^\]]+)\]/m);
  assert.ok(m, "no version heading");
  assert.strictEqual(m[1], appVersion());
  const heads = log.match(/^## .*$/gm);
  assert.ok(heads.length < 2 || !/^## Unreleased/.test(heads[1]), "Unreleased must be the first heading");
});

test("tools/release.js bumps the three places and dates the Unreleased entry", () => {
  const { bump } = require("../tools/release.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waypage-release-"));
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "src", "app.js"), 'const APP_VERSION = "1.2.3";\n');
  fs.writeFileSync(path.join(dir, "index.html"), '<script src="src/app.js?v=1.2.3"></script>\n<link rel="stylesheet" href="src/styles.css?v=1.2.3">\n');
  fs.writeFileSync(path.join(dir, "sw.js"), 'const CACHE = "waypage-v7";\n');
  fs.writeFileSync(path.join(dir, "CHANGELOG.md"), "# Changelog\n\n## Unreleased\n\n### Added\n- A thing.\n\n## [1.2.3] - 2026-01-01\n\n### Fixed\n- Old.\n");
  assert.throws(() => bump("1.2.3", { root: dir }), /isn't above/);
  assert.throws(() => bump("1.3", { root: dir }), /x\.y\.z/);
  const r = bump("1.3.0", { root: dir, date: "2026-02-02" });
  assert.strictEqual(r.tags, 2);
  assert.ok(fs.readFileSync(path.join(dir, "src", "app.js"), "utf8").includes('APP_VERSION = "1.3.0"'));
  assert.ok(!fs.readFileSync(path.join(dir, "index.html"), "utf8").includes("1.2.3"));
  assert.ok(fs.readFileSync(path.join(dir, "sw.js"), "utf8").includes("waypage-v8"));
  const log = fs.readFileSync(path.join(dir, "CHANGELOG.md"), "utf8");
  assert.ok(log.startsWith("# Changelog\n\n## [1.3.0] - 2026-02-02\n\n### Added\n- A thing.\n"));
  assert.throws(() => bump("1.4.0", { root: dir }), /nothing to release/);
});

test("tools/release.js writes the entry from changes/ and deletes the notes", () => {
  const { bump } = require("../tools/release.js");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waypage-release-"));
  fs.mkdirSync(path.join(dir, "src"));
  fs.mkdirSync(path.join(dir, "changes"));
  fs.writeFileSync(path.join(dir, "src", "app.js"), 'const APP_VERSION = "1.2.3";\n');
  fs.writeFileSync(path.join(dir, "index.html"), '<script src="src/app.js?v=1.2.3"></script>\n');
  fs.writeFileSync(path.join(dir, "sw.js"), 'const CACHE = "waypage-v7";\n');
  fs.writeFileSync(path.join(dir, "CHANGELOG.md"), "# Changelog\n\nIntro.\n\n## Unreleased\n\n### Fixed\n- From before.\n\n## [1.2.3] - 2026-01-01\n\n### Fixed\n- Old.\n");
  fs.writeFileSync(path.join(dir, "changes", "README.md"), "How to write a note.\n");
  fs.writeFileSync(path.join(dir, "changes", "fix-b.md"), "### Fixed\n- Bee, over\n  two lines.\n");
  fs.writeFileSync(path.join(dir, "changes", "feature-a.md"), "### Added\n- Ay.\n\n### Fixed\n- Ay fix.\n");
  const r = bump("1.3.0", { root: dir, date: "2026-02-02" });
  assert.strictEqual(r.notes, 2);
  const log = fs.readFileSync(path.join(dir, "CHANGELOG.md"), "utf8");
  assert.strictEqual(log, "# Changelog\n\nIntro.\n\n## [1.3.0] - 2026-02-02\n\n### Added\n- Ay.\n\n### Fixed\n- From before.\n- Ay fix.\n- Bee, over\n  two lines.\n\n## [1.2.3] - 2026-01-01\n\n### Fixed\n- Old.\n");
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, "changes")), ["README.md"]);
});

// A branch's notes go in changes/<branch>.md, never in CHANGELOG.md, so
// two branches don't clash; release.js reads them, and fails on a heading
// it doesn't know, so a bad one is caught here instead.
test("every note in changes/ uses the CHANGELOG's headings", () => {
  const { mergeNotes } = require("../tools/release.js");
  const dir = path.join(ROOT, "changes");
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".md") && x !== "README.md")) {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    assert.ok(mergeNotes([text]), f + " has no '- ' lines under a ### heading");
  }
});

test("every ?v= in index.html is APP_VERSION", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const vs = [...html.matchAll(/\?v=([\d.]+)/g)].map((m) => m[1]);
  assert.ok(vs.length > 0);
  for (const v of vs) assert.strictEqual(v, appVersion());
});

test("versionCode goes up with every version", () => {
  assert.strictEqual(versionCode("0.1.0"), 1000);
  assert.ok(versionCode("0.2.0") > versionCode("0.1.9"));
  assert.ok(versionCode("1.0.0") > versionCode("0.999.999"));
  assert.throws(() => versionCode("0.1"));
});

test("the manifest gains the updater's permission and the share target, once", () => {
  const xml = '<?xml version="1.0" encoding="utf-8"?>\n<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n' +
    '    <application android:allowBackup="true" android:label="Waypage">\n' +
    '        <activity\n            android:name=".MainActivity"\n            android:launchMode="singleTask"\n            android:exported="true">\n' +
    '            <intent-filter>\n                <action android:name="android.intent.action.MAIN" />\n            </intent-filter>\n' +
    '        </activity>\n    </application>\n</manifest>\n';
  const once = manifest.patch(xml);
  assert.ok(/<manifest[^>]*>\s*<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" \/>/.test(once));
  const activity = once.slice(once.indexOf("<activity"), once.indexOf("</activity>"));
  assert.ok(/android.intent.action.SEND"[\s\S]*android.intent.category.DEFAULT"[\s\S]*android:mimeType="text\/plain"/.test(activity));
  assert.ok(/android.intent.action.VIEW"[\s\S]*android:mimeType="application\/epub\+zip"[\s\S]*android:mimeType="application\/x-cbz"/.test(activity));
  assert.ok(activity.includes('<meta-data android:name="android.app.shortcuts" android:resource="@xml/waypage_shortcuts" />'));
  // Google's backup takes the library and the settings' copy, and no token:
  // never the WebView's storage (src/phone-backup.js).
  const app = /<application\b[^>]*>/.exec(once)[0];
  assert.deepStrictEqual([app.includes('android:allowBackup="true"'), app.includes('android:fullBackupContent="@xml/keel_backup"'), app.includes('android:dataExtractionRules="@xml/keel_backup_rules"'),
    app.split("allowBackup").length, app.includes('usesCleartextTraffic="true"')], [true, true, true, 2, true]);
  assert.deepStrictEqual(require("../tools/app-config.js").config().phoneBackup, ["library.json", "pages", "_covers", "fonts", "anki"]);
  assert.strictEqual(manifest.patch(once), once);
  assert.throws(() => manifest.patch("<manifest><application></application></manifest>"));
});

test("the share target plugin is a local Capacitor plugin the app depends on", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.strictEqual(pkg.devDependencies["waypage-share"], "file:native/share");
  const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, "native", "share", "package.json"), "utf8"));
  assert.strictEqual(plugin.capacitor.android.src, "android");
  const java = fs.readFileSync(path.join(ROOT, "native", "share", "android", "src", "main", "java", "io", "github", "danielnoam", "waypage", "share", "ShareTargetPlugin.java"), "utf8");
  assert.ok(/@CapacitorPlugin\(name = "ShareTarget"\)/.test(java));
  const files = fs.readFileSync(path.join(ROOT, "native", "share", "android", "src", "main", "java", "io", "github", "danielnoam", "waypage", "share", "FilesPlugin.java"), "utf8");
  assert.ok(/@CapacitorPlugin\(name = "Files"\)/.test(files));
  // The lasting permission is the whole point of the system's picker.
  assert.ok(/takePersistableUriPermission/.test(files));
});

test("android.yml patches the manifest and the updater's plugin is installed", () => {
  const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "android.yml"), "utf8");
  assert.ok(/npx cap add android\s+node tools\/android-manifest\.js/.test(yml));
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.ok(pkg.devDependencies["@capawesome-team/capacitor-file-opener"]);
});

// A release carries an APK per CPU type beside Waypage.apk, and the
// updater asks for the phone's own with Waypage.apk as the fallback.
test("releases carry the per-CPU APKs the updater fetches", () => {
  const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "android.yml"), "utf8");
  // keel's sign-apk.sh makes them, for the alias the key was made under.
  const { config } = require(path.join(ROOT, "tools", "app-config.js"));
  assert.deepStrictEqual([config().file, config().keyAlias, config().perCpuApks], ["Waypage", "carryon", true]);
  const plat = fs.readFileSync(path.join(ROOT, "src", "platform.js"), "utf8");
  const size = require(path.join(ROOT, "tools", "android-size.js"));
  assert.ok(/node tools\/android-size\.js/.test(yml));
  assert.ok(/gh release create "app-v\$V" Waypage\.apk Waypage-\*\.apk/.test(yml));
  assert.ok(/fallback: url/.test(plat) && /D\.abi\(\)/.test(plat));
  const once = size.apply("android {\n}\n");
  assert.strictEqual(size.apply(once), once);
  assert.ok(/useLegacyPackaging = true/.test(once) && /play-services-mlkit-barcode-scanning/.test(once));
});

// Kokoro voices: sherpa-onnx's library is fetched at one pinned,
// checked version before Gradle runs, and the Java mirror of its JNI
// classes says the same version (the fields must match it).
test("the Kokoro engine library is pinned, checked and fetched before the build", () => {
  const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "android.yml"), "utf8");
  const sh = fs.readFileSync(path.join(ROOT, "tools", "sherpa-lib.sh"), "utf8");
  const mirror = fs.readFileSync(path.join(ROOT, "native", "share", "android", "src", "main", "java", "com", "k2fsa", "sherpa", "onnx", "OfflineTts.java"), "utf8");
  const kokoro = fs.readFileSync(path.join(ROOT, "native", "share", "android", "src", "main", "java", "io", "github", "danielnoam", "waypage", "share", "Kokoro.java"), "utf8");
  assert.ok(/bash tools\/sherpa-lib\.sh\s+- run: npx cap sync android/.test(yml));
  const v = /^V=(\S+)$/m.exec(sh)[1];
  assert.ok(/^SHA=[0-9a-f]{64}$/m.test(sh));
  assert.ok(/sha256sum -c/.test(sh));
  assert.ok(mirror.includes("Tts.kt at v" + v + "."), "OfflineTts.java mirrors a different sherpa-onnx version");
  const packs = kokoro.match(/new Pack\([^;]*?\.tar\.bz2",\s*"([^"]*)"/g) || [];
  assert.ok(packs.length >= 3, "Kokoro's downloads");
  for (const p of packs) assert.ok(/\.tar\.bz2",\s*"[0-9a-f]{64}"$/.test(p), "every Kokoro download is pinned to a SHA-256: " + p.slice(0, 60));
  const piper = kokoro.match(/\bpiper\("[^"]+",\s*(?:"[a-z]+",\s*)?"[fm]",\s*"[^"]*",\s*[\d_]+L\)/g) || [];
  assert.ok(piper.length >= 10, "Piper's voices");
  for (const p of piper) assert.ok(/"[0-9a-f]{64}",\s*[\d_]+L\)$/.test(p), "every Piper voice is pinned to a SHA-256: " + p.slice(0, 60));
  assert.ok(/MessageDigest\.getInstance\("SHA-256"\)/.test(kokoro));
  assert.ok(/getCanonicalPath\(\)\.startsWith\(rootPath\)/.test(kokoro), "unpacking must keep files inside the voices folder");
});

// iOS: the same engine as a pinned, checked xcframework fetched before pod
// install, and the same downloads, each at the same SHA-256 as Android's.
test("iOS fetches the Kokoro engine pinned and checked, and pins the same downloads as Android", () => {
  const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "ios.yml"), "utf8");
  const sh = fs.readFileSync(path.join(ROOT, "tools", "sherpa-ios.sh"), "utf8");
  const java = fs.readFileSync(path.join(ROOT, "native", "share", "android", "src", "main", "java", "io", "github", "danielnoam", "waypage", "share", "Kokoro.java"), "utf8");
  const swift = fs.readFileSync(path.join(ROOT, "native", "share", "ios", "Sources", "KokoroPlugin", "Kokoro.swift"), "utf8");
  const spec = fs.readFileSync(path.join(ROOT, "native", "share", "WaypageShare.podspec"), "utf8");
  assert.ok(yml.indexOf("bash tools/sherpa-ios.sh") >= 0 && yml.indexOf("bash tools/sherpa-ios.sh") < yml.indexOf("npx cap add ios"), "fetched before the project's pod install");
  assert.ok(/^V=\S+$/m.test(sh) && /^SHA=[0-9a-f]{64}$/m.test(sh) && /-c -/.test(sh));
  assert.ok(/ios\/Frameworks\/sherpa-onnx\.xcframework/.test(spec) && /SWIFT_INCLUDE_PATHS/.test(spec));
  const shas = (src) => (src.match(/"[0-9a-f]{64}"/g) || []).sort();
  assert.ok(shas(java).length >= 18);
  assert.deepStrictEqual(shas(swift), shas(java), "Kokoro.swift and Kokoro.java pin different downloads");
  assert.ok(/CC_SHA256_Final/.test(swift) && /hasPrefix\(destPath\)/.test(swift), "iOS checks each download and keeps files inside the voices folder");
});

// iOS transcripts: the same models as Android's, at the same SHA-256.
test("iOS transcripts pin the same models as Android", () => {
  const dir = path.join(ROOT, "native", "share");
  const java = fs.readFileSync(path.join(dir, "android", "src", "main", "java", "io", "github", "danielnoam", "waypage", "share", "Listen.java"), "utf8");
  const swift = fs.readFileSync(path.join(dir, "ios", "Sources", "AudiobookPlugin", "Listen.swift"), "utf8");
  const shas = (src) => (src.match(/"[0-9a-f]{64}"/g) || []).sort();
  assert.strictEqual(shas(java).length, 3);
  assert.deepStrictEqual(shas(swift), shas(java), "Listen.swift and Listen.java pin different models");
  assert.ok(/Kokoro\.sha256\(of: archive\) == p\.sha256/.test(swift), "iOS checks each model before unpacking");
});

test("the updater downloads the asset the workflow publishes", () => {
  const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "android.yml"), "utf8");
  const platform = fs.readFileSync(path.join(ROOT, "src", "platform.js"), "utf8");
  assert.ok(/gh release create "app-v\$V" Waypage\.apk/.test(yml));
  // The download itself is keel's update.js (0.15.0), made with Waypage's name.
  assert.ok(platform.includes('window.Keel.update.create({ name: "Waypage"'));
  const vm = require("vm");
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "src", "keel", "update.js"), "utf8"), box);
  const U = box.window.Keel.update.create({ name: "Waypage", platform: { build: { repo: "o/r" } } });
  assert.strictEqual(U.apkUrl({ version: "1.2.3" }), "https://github.com/o/r/releases/download/app-v1.2.3/Waypage.apk");
});

// Test builds (1.48.0): a branch's APK goes on test-<branch>, a
// pre-release, so releases/latest never names it; the iOS workflow adds
// the IPA to the same one, and the cleanup workflow removes it.
test("a branch's build is published as a pre-release the updater never sees", () => {
  const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "android.yml"), "utf8");
  const ios = fs.readFileSync(path.join(ROOT, ".github", "workflows", "ios.yml"), "utf8");
  const sh = fs.readFileSync(path.join(ROOT, "tools", "test-build.sh"), "utf8");
  const tidy = fs.readFileSync(path.join(ROOT, ".github", "workflows", "test-builds.yml"), "utf8");
  assert.ok(/branches: \["\*\*"\]/.test(yml) && /branches: \["\*\*"\]/.test(ios));
  assert.ok(/github\.ref != 'refs\/heads\/main'[\s\S]*test-build\.sh create Waypage\.apk/.test(yml));
  assert.ok(/github\.ref != 'refs\/heads\/main'[\s\S]*test-build\.sh attach Waypage\.ipa/.test(ios));
  assert.ok(sh.includes("--prerelease") && sh.includes('gh pr list --head "$BRANCH" --state open'));
  assert.ok(/^TAG="test-/m.test(sh) && tidy.includes('"test-$NAME"') && tidy.includes("--cleanup-tag"));
  const keel = fs.readFileSync(path.join(ROOT, "src", "keel", "releases.js"), "utf8");
  assert.ok(keel.includes('/releases?per_page=') && keel.includes('r.prerelease && /^(test|preview)-/.test(r.tag_name)'));
});

// The APK that ships waits for the tests, isn't cancelled by the next merge,
// and the release key goes to main and test builds alone.
test("main's build waits for the tests and is never cancelled, and only main and test builds get the key", () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, ".github", "workflows", f), "utf8");
  const yml = read("android.yml");
  for (const f of ["android.yml", "ios.yml"]) assert.ok(/group: \w+-\$\{\{ github\.ref == 'refs\/heads\/main' && github\.run_id \|\| github\.ref \}\}/.test(read(f)), f);
  assert.ok(read("test.yml").includes("github.event.pull_request.number || github.run_id"), "android.yml's tests can't be cancelled by the next merge's");
  assert.ok(/needs: \[gate, test\]/.test(yml) && yml.includes("needs.test.result == 'success' || github.ref != 'refs/heads/main'"));
  const keys = yml.split("\n").filter((l) => l.includes("secrets."));
  assert.strictEqual(keys.length, 2);
  for (const l of keys) assert.ok(l.includes("(github.ref == 'refs/heads/main' || needs.gate.outputs.test == 'true') && secrets."), l);
  // The gate itself, with a stand-in for gh that answers with the pull request.
  const step = /id: g\n[\s\S]*?run: \|\n([\s\S]*?)\n\n/.exec(yml)[1].replace(/^ {10}/gm, "");
  const gate = (GITHUB_REF, GITHUB_EVENT_NAME, pr) => {
    const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "waypage-gate-"));
    fs.writeFileSync(path.join(dir, "gh"), '#!/bin/bash\nprintf %s "$PR"\n', { mode: 0o755 });
    const r = require("child_process").spawnSync("bash", ["-e", "-c", step], { cwd: dir, encoding: "utf8", env: { ...process.env, PATH: dir + ":" + process.env.PATH, GITHUB_REF, GITHUB_EVENT_NAME, PR: pr, BRANCH: "b", GITHUB_REPOSITORY: "o/r", GITHUB_OUTPUT: path.join(dir, "out") } });
    const got = r.status === 0 ? fs.readFileSync(path.join(dir, "out"), "utf8").trim().split("\n").join(" ") : r.stderr;
    fs.rmSync(dir, { recursive: true });
    return got;
  };
  assert.strictEqual(gate("refs/heads/main", "push", ""), "build=true test=false");
  assert.strictEqual(gate("refs/heads/b", "push", ""), "build=false test=false");
  assert.strictEqual(gate("refs/heads/b", "push", "docs\tA title"), "build=false test=false");
  assert.strictEqual(gate("refs/heads/b", "push", "docs,test-android\tA title"), "build=true test=true");
  assert.strictEqual(gate("refs/heads/b", "push", "\tNeeds Manual testing"), "build=true test=true");
  assert.strictEqual(gate("refs/heads/b", "workflow_dispatch", "test\tA title"), "build=true test=true");
  assert.strictEqual(gate("refs/heads/b", "workflow_dispatch", "test-ios\tA title"), "build=true test=false");
  assert.strictEqual(gate("refs/heads/b", "workflow_dispatch", ""), "build=true test=false");
});

// After a release (2026-12): Android refuses an APK of a lower version than
// the app's, so test builds take the release's and are built again.
test("a test build takes the latest release's version, and never a lower one", () => {
  const { match } = require("../tools/match-release.js");
  const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "waypage-match-"));
  fs.mkdirSync(path.join(dir, "src"));
  const file = path.join(dir, "src", "app.js");
  const as = (v, tag) => { fs.writeFileSync(file, 'x;\nconst APP_VERSION = "' + v + '";\ny;\n'); const got = match(tag, dir); return [got, /"([^"]+)"/.exec(fs.readFileSync(file, "utf8"))[1]]; };
  assert.deepStrictEqual(as("1.78.1", "app-v1.79.0"), ["1.79.0", "1.79.0"]);
  assert.deepStrictEqual(as("1.9.0", "app-v1.10.0"), ["1.10.0", "1.10.0"]);
  assert.deepStrictEqual(as("1.79.0", "app-v1.79.0"), ["1.79.0", "1.79.0"]);
  assert.deepStrictEqual(as("2.0.0", "app-v1.79.0"), ["2.0.0", "2.0.0"]);
  for (const bad of ["", "test-x", "app-v1.79", 'app-v1.79.0"; x']) assert.throws(() => as("1.78.1", bad));
  fs.rmSync(dir, { recursive: true });
  for (const f of ["android.yml", "ios.yml"]) {
    const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", f), "utf8");
    assert.ok(/if: github\.ref != 'refs\/heads\/main'\n[\s\S]{0,200}match-release\.js[\s\S]*build-www\.js/.test(yml), f + " matches before it bundles");
  }
});

// The two scripts run with a stand-in for gh, which logs what it's asked
// and answers `pulls` through jq, as gh does.
function withGh(script, args, env, answers) {
  const { spawnSync } = require("child_process");
  const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "waypage-gh-"));
  fs.writeFileSync(path.join(dir, "pulls.json"), JSON.stringify(answers.pulls || []));
  fs.writeFileSync(path.join(dir, "gh"), '#!/bin/bash\necho "$*" | head -1 >> "$D/log"\n' + answers.sh, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, "sleep"), "#!/bin/bash\n", { mode: 0o755 });
  const r = spawnSync(script.endsWith(".js") ? process.execPath : "bash", [path.join(ROOT, "tools", script), ...args], { encoding: "utf8", cwd: dir, env: { ...process.env, D: dir, PATH: dir + ":" + process.env.PATH, GITHUB_REPOSITORY: "o/r", ...env } });
  const log = fs.existsSync(path.join(dir, "log")) ? fs.readFileSync(path.join(dir, "log"), "utf8") : "";
  fs.rmSync(dir, { recursive: true });
  return { code: r.status, out: r.stdout + r.stderr, log };
}
test("after a release, every open pull request's APK test build is built again", () => {
  const pr = (number, ref, labels, title = "x", from = "o/r") => ({ number, title, labels: labels.map((name) => ({ name })), head: { ref, repo: from && { full_name: from } }, base: { repo: { full_name: "o/r" } } });
  const pulls = [pr(1, "a", ["test-android"]), pr(2, "b", ["test"]), pr(3, "c", ["test-ios"]), pr(4, "d", []), pr(5, "e", [], "Manual Testing: y"),
    pr(6, "f", ["test"], "x", "z/r"), pr(7, "g", ["test"], "x", null), pr(8, "h", ["test-android", "test-ios"])];
  const sh = 'if [ "$1" = api ]; then cat "$D/pulls.json"; exit; fi\n[ "$5" != "$BAD" ]\n';
  const runs = (r) => r.log.split("\n").filter((l) => l.startsWith("workflow")).map((l) => l.split(" ")[2] + " " + l.split(" ")[4]);
  const want = ["android.yml a", "android.yml b", "ios.yml b", "android.yml e", "android.yml h", "ios.yml h"];
  const ok = withGh("rebuild-test-builds.js", [], {}, { pulls, sh });
  assert.deepStrictEqual([ok.code, runs(ok)], [0, want], ok.out);
  // One that can't start doesn't stop the rest, and the job says so.
  const bad = withGh("rebuild-test-builds.js", [], { BAD: "a" }, { pulls, sh });
  assert.deepStrictEqual([bad.code, runs(bad)], [1, want], bad.out);
  assert.ok(/::warning::.*#1 /.test(bad.out));
  assert.deepStrictEqual(runs(withGh("rebuild-test-builds.js", ["--dry-run"], {}, { pulls, sh })), []);
  assert.strictEqual(withGh("rebuild-test-builds.js", [], {}, { pulls: [pulls[3]], sh }).code, 0);
  const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "android.yml"), "utf8");
  assert.ok(yml.includes("rebuild: ${{ steps.release.outputs.rebuild }}") && yml.includes("if: needs.apk.outputs.rebuild == 'true'"));
  // Only after a minor or major release, and only one published just now:
  // the step itself, run with the stand-in.
  const step = /id: release\n[\s\S]*?run: \|\n([\s\S]*?)\n\n/.exec(yml)[1].replace(/^ {10}/gm, "");
  const says = (V, out) => {
    const dir = fs.mkdtempSync(path.join(require("os").tmpdir(), "waypage-rel-"));
    fs.writeFileSync(path.join(dir, "gh"), '#!/bin/bash\n[ "$2" != view ] || ' + (out ? "exit 0" : "exit 1") + "\n", { mode: 0o755 });
    for (const f of ["CHANGELOG.md", "out"]) fs.writeFileSync(path.join(dir, f), "");
    const r = require("child_process").spawnSync("bash", ["-e", "-c", step], { cwd: dir, encoding: "utf8", env: { ...process.env, V, PATH: dir + ":" + process.env.PATH, GITHUB_OUTPUT: path.join(dir, "out") } });
    const got = [r.status, fs.readFileSync(path.join(dir, "out"), "utf8").trim()];
    fs.rmSync(dir, { recursive: true });
    return got;
  };
  for (const v of ["1.79.0", "2.0.0", "1.80.0"]) assert.deepStrictEqual(says(v), [0, "rebuild=true"], v);
  for (const v of ["1.79.1", "1.79.10", "1.79.20"]) assert.deepStrictEqual(says(v), [0, ""], v);
  assert.deepStrictEqual(says("1.79.0", true), [0, ""], "already released");
});
test("the IPA joins the pre-release of its own version, not the one about to be remade", () => {
  // The old pre-release is there for the first two looks.
  const sh = 'case "$1 $2" in "pr list") printf "2\\ttest\\tx\\n" ;; "release view") n=$(grep -c "release view" "$D/log"); v=1.78.1; [ "$n" -gt 2 ] && v=1.79.0\n' +
    'printf \'{"targetCommitish":"abc","body":"version: %s\\\\r\\\\nbranch: b"}\' "$v" | jq -r "${@: -1}" ;; esac\n';
  const r = withGh("test-build.sh", ["attach", "Waypage.ipa"], { V: "1.79.0", GITHUB_SHA: "abc", GITHUB_REF_NAME: "b" }, { sh });
  assert.strictEqual(r.code, 0, r.out);
  assert.deepStrictEqual([r.log.split("release view").length - 1, /release upload test-b Waypage\.ipa/.test(r.log)], [3, true], r.log);
});

// The iOS project (1.6.0): what tools/ios-project.js and ios-extensions.rb
// edit, checked against the template Capacitor writes, and the names the
// extensions and the App Group go by kept in step across their files.
const iosProject = { ...require("../tools/ios-project.js"), ...require("../tools/app-build.js") };

test("the AppDelegate registers the feed check at launch, once", () => {
  // Capacitor's own template, as `npx cap add ios` writes it.
  const tpl = path.join(ROOT, "node_modules", "@capacitor", "cli", "assets", "ios-pods-template.tar.gz");
  const src = require("child_process").execFileSync("tar", ["-xzOf", tpl, "App/App/AppDelegate.swift"], { encoding: "utf8" });
  const once = iosProject.patchAppDelegate(src);
  assert.ok(/import Capacitor\nimport WaypageShare/.test(once));
  assert.ok(/-> Bool \{\n        FeedsPlugin\.registerBackground\(\)\n/.test(once));
  assert.strictEqual(iosProject.patchAppDelegate(once), once);
  assert.throws(() => iosProject.patchAppDelegate("import UIKit\n"));
});

test("Info.plist gains the document types, link schemes and background check", () => {
  const xml = '<?xml version="1.0"?>\n<plist version="1.0">\n<dict>\n</dict>\n</plist>\n';
  const out = iosProject.patchPlist(xml);
  for (const k of ["CFBundleDocumentTypes", "UTImportedTypeDeclarations", "CFBundleURLTypes", "BGTaskSchedulerPermittedIdentifiers", "ALTAppGroups"]) {
    assert.ok(out.includes("<key>" + k + "</key>"), k);
  }
  assert.ok(out.includes("<string>waypage</string>") && out.includes("<string>waypage-widget</string>"));
  assert.ok(/<string>audio<\/string>\s*<string>fetch<\/string>/.test(out));
  assert.strictEqual(iosProject.patchPlist(out), out);
});

// The app icon's shortcuts (1.14.0): the same three on both phones, each
// a waypage-widget:// address the widget plugins already take.
test("the app icon's shortcuts are wired up on Android and iOS", () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
  const res = "native/share/android/src/main/res/";
  const xml = read(res + "xml/waypage_shortcuts.xml");
  const appId = JSON.parse(read("capacitor.config.json")).appId;
  const kinds = [...xml.matchAll(/android:data="waypage-widget:\/\/(\w+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(kinds, ["reading", "search", "paste"]);
  for (const m of xml.matchAll(/android:targetPackage="([^"]+)"/g)) assert.strictEqual(m[1], appId);
  for (const m of xml.matchAll(/android:targetClass="([^"]+)"/g)) assert.strictEqual(m[1], appId + ".MainActivity");
  for (const m of xml.matchAll(/@drawable\/(\w+)/g)) assert.ok(fs.existsSync(path.join(ROOT, res, "drawable", m[1] + ".xml")), m[1]);
  const strings = read(res + "values/waypage_shortcuts.xml");
  for (const m of xml.matchAll(/@string\/(\w+)/g)) assert.ok(strings.includes('name="' + m[1] + '"'), m[1]);
  assert.ok(xml.includes('android:action="' + "io.github.danielnoam.waypage.WIDGET" + '"'));
  assert.ok(read("native/share/android/src/main/java/io/github/danielnoam/waypage/share/Widgets.java").includes('OPEN = "io.github.danielnoam.waypage.WIDGET"'));
  const plist = iosProject.patchPlist('<?xml version="1.0"?>\n<plist version="1.0">\n<dict>\n</dict>\n</plist>\n');
  assert.deepStrictEqual([...plist.matchAll(/<string>waypage-widget:\/\/(\w+)<\/string>/g)].map((m) => m[1]), kinds);
  const tpl = path.join(ROOT, "node_modules", "@capacitor", "cli", "assets", "ios-pods-template.tar.gz");
  const src = require("child_process").execFileSync("tar", ["-xzOf", tpl, "App/App/SceneDelegate.swift"], { encoding: "utf8" });
  const once = iosProject.patchSceneDelegate(src);
  assert.ok(/import Capacitor\nimport WaypageShare/.test(once));
  assert.ok(/connectionOptions\)\n        WidgetsPlugin\.shortcut\(connectionOptions\.shortcutItem, launching: true\)\n/.test(once));
  assert.ok(/performActionFor shortcutItem[^\n]*\{\n        completionHandler\(WidgetsPlugin\.shortcut\(shortcutItem\)\)/.test(once));
  assert.strictEqual(iosProject.patchSceneDelegate(once), once);
  assert.ok(read("native/share/ios/Sources/WidgetsPlugin/WidgetsPlugin.swift").includes('CAPPluginMethod(name: "copied"'));
});

test("the feed check's task id, the App Group and the link schemes agree everywhere", () => {
  const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
  const feeds = read("native/share/ios/Sources/FeedsPlugin/FeedsPlugin.swift");
  assert.ok(feeds.includes('"io.github.danielnoam.waypage.feeds"'));
  assert.ok(read("tools/app-build.js").includes('"io.github.danielnoam.waypage.feeds"'));
  const group = "group.io.github.danielnoam.waypage";
  assert.ok(read("native/share/ios/Shared/WaypageShared.swift").includes('"' + group + '"'));
  for (const f of ["App.entitlements", "Widgets/WaypageWidgets.entitlements", "ShareExtension/WaypageShare.entitlements", "Widgets/Info.plist", "ShareExtension/Info.plist"]) {
    assert.ok(read("native/share/ios/" + f).includes(group), f);
  }
  assert.ok(read("native/share/ios/Sources/WidgetsPlugin/WidgetsPlugin.swift").includes('"waypage-widget"'));
  assert.ok(read("native/share/ios/Sources/ShareTargetPlugin/ShareTargetPlugin.swift").includes('"waypage"'));
});

test("the workflow adds and signs the extensions ios-extensions.rb names", () => {
  const yml = fs.readFileSync(path.join(ROOT, ".github", "workflows", "ios.yml"), "utf8");
  const rb = fs.readFileSync(path.join(ROOT, "tools", "ios-extensions.rb"), "utf8");
  assert.ok(/node tools\/ios-project\.js[\s\S]*ruby tools\/ios-extensions\.rb[\s\S]*npx cap sync ios/.test(yml));
  for (const name of ["WaypageShareExtension", "WaypageWidgets"]) {
    assert.ok(rb.includes("name: '" + name + "'"), name);
    assert.ok(yml.includes("Payload/App.app/PlugIns/" + name + ".appex"), name);
  }
  assert.ok(fs.readFileSync(path.join(ROOT, "native", "share", "WaypageShare.podspec"), "utf8").includes("ios/Shared/**/*.swift"));
});

test("no class the share extension or widgets compile is taken for a plugin", () => {
  for (const f of ["native/share/ios/ShareExtension/ShareViewController.swift", "native/share/ios/Widgets/WaypageWidgets.swift", "native/share/ios/Shared/WaypageShared.swift"]) {
    assert.ok(!/@objc\(/.test(fs.readFileSync(path.join(ROOT, f), "utf8")), f);
  }
});

// The page's scripts share one global scope, so two files with the same
// top-level name means the later one silently replaces the earlier (1.49.0:
// the reader's switchRow took over Settings' and broke the Narrate section).
test("no two scripts index.html loads declare the same top-level name", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const seen = {};
  // An extension's scripts load later, into the same scope, so they count too.
  const scripts = [...html.matchAll(/<script src="([^"?]+)/g)].map((m) => m[1]);
  const ext = fs.readFileSync(path.join(ROOT, "src/extensions.js"), "utf8");
  for (const m of ext.matchAll(/"(src\/[\w-]+\.js)"/g)) if (!scripts.includes(m[1])) scripts.push(m[1]);
  assert.ok(scripts.includes("src/app-webdav.js"), "the extensions' scripts weren't found");
  for (const f of scripts) {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    const first = src.replace(/^(\s*(\/\/.*|\/\*[\s\S]*?\*\/))*\s*/, "");
    if (first.startsWith("(")) continue;
    for (const m of src.matchAll(/^(?:async\s+)?(?:function\*?\s+(\w+)|(?:const|let|class)\s+(\w+))/gm)) {
      const name = m[1] || m[2];
      assert.ok(!seen[name], name + " is declared in both " + seen[name] + " and " + f);
      seen[name] = f;
    }
  }
});

console.log("\n" + passed + " passed");
