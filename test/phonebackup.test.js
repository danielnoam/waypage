// What the phone's Google backup gets of the settings, and how a new phone
// gets them back: `node test/phonebackup.test.js`.
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("  ok - " + name); }
  catch (e) { process.exitCode = 1; console.log("  FAIL - " + name + "\n    " + (e && e.message)); }
}

const storage = (map) => new Proxy({ getItem: (k) => (k in map ? map[k] : null), setItem: (k, v) => { map[k] = String(v); }, removeItem: (k) => { delete map[k]; } },
  { ownKeys: () => Object.keys(map), getOwnPropertyDescriptor: (t, k) => ({ value: map[k], enumerable: true, configurable: true }) });
// One page load of the app on a phone: its storage and files go on to the next.
function load(phone) {
  const missing = () => Object.assign(new Error("does not exist"), { code: "OS-PLUG-FILE-0008" });
  const need = (p) => { if (!(p in phone.files)) throw missing(); };
  const FS = {
    readFile: async ({ path: p }) => { need(p); return { data: phone.files[p] }; },
    writeFile: async ({ path: p, data }) => { phone.files[p] = data; },
    deleteFile: async ({ path: p }) => { need(p); delete phone.files[p]; },
    rename: async ({ from, to }) => { phone.files[to] = phone.files[from]; delete phone.files[from]; },
  };
  global.localStorage = storage(phone.local);
  global.sessionStorage = storage(phone.session);
  global.location = { reload: () => { phone.reloads++; } };
  global.window = { Keel: { platform: { os: "android", plugin: () => FS } } };
  for (const f of ["../src/phone-backup.js", "../src/keel/phonebackup.js"]) { delete require.cache[require.resolve(f)]; require(f); }
  return window.Waypage.phoneBackup;
}
const newPhone = (files = {}) => ({ local: {}, session: {}, files, reloads: 0 });
const P = load(newPhone());

(async () => {
  await test("every key the app keeps is said to go to Google or to stay", () => {
    const files = fs.readdirSync(path.join(ROOT, "src")).filter((f) => f.endsWith(".js")).map((f) => fs.readFileSync(path.join(ROOT, "src", f), "utf8"));
    const names = new Set(files.concat(fs.readFileSync(path.join(ROOT, "index.html"), "utf8")).flatMap((s) => [...s.matchAll(/["'`]waypage\.([A-Za-z][\w.]*)["'`]/g)].map((m) => m[1])));
    names.delete("json"); // waypage.json, a file in a backup
    names.delete("phoneBackupCopy");
    assert.ok(names.size > 100, "found only " + names.size);
    const has = (list, n) => list.some((x) => x === n || (x.endsWith("*") && (n.startsWith(x.slice(0, -1)))));
    assert.deepStrictEqual([...names].filter((n) => has(P.GOES, n) === has(P.STAYS, n)), [], "put each in GOES or STAYS in src/phone-backup.js");
  });

  await test("a server list's secrets are the ones its own file names", () => {
    for (const [name, file] of [["abs", "abs.js"], ["catalogs", "opds.js"], ["webdav", "webdav.js"]]) {
      const m = /C\.servers\(\{[^}]*secrets: (\[[^\]]*\])/.exec(fs.readFileSync(path.join(ROOT, "src", file), "utf8"));
      assert.deepStrictEqual(P.SECRETS[name], JSON.parse(m[1]), file);
    }
    const all = fs.readdirSync(path.join(ROOT, "src")).filter((f) => f.endsWith(".js") && f !== "servers.js" && /C\.servers\(\{/.test(fs.readFileSync(path.join(ROOT, "src", f), "utf8")));
    assert.deepStrictEqual(all.sort(), ["abs.js", "opds.js", "webdav.js"]);
  });

  const old = newPhone();
  Object.assign(old.local, {
    "waypage.phoneBackup": "1", "waypage.theme": '"night"', "waypage.lang": "he", "waypage.stats": '{"v":1}',
    "waypage.sync": '{"token":"SECRET-gh"}', "waypage.syncBase": "SECRET-base", "waypage.lock": "SECRET-lock", "waypage.driveToken": "SECRET-drive", "waypage.brandNew": "SECRET-new", "other.app": "SECRET-other",
    "waypage.abs": '[{"id":"a1","url":"https://abs.home","user":"me","token":"SECRET-t","refresh":"SECRET-r"}]',
    "waypage.catalogs": '[{"id":"c1","url":"https://cat.home","user":"me","pass":"SECRET-p"}]', "waypage.webdav": "SECRET not a list",
  });

  await test("the copy has the settings, and no token, password, lock or unlisted key", async () => {
    await load(old).save();
    assert.deepStrictEqual(Object.keys(old.files), ["keel-backup/copy.json"]);
    const text = old.files["keel-backup/copy.json"];
    assert.ok(!text.includes("SECRET"), text);
    const { keys } = JSON.parse(text);
    assert.deepStrictEqual(Object.keys(keys), ["waypage.abs", "waypage.catalogs", "waypage.lang", "waypage.stats", "waypage.theme"]);
    assert.deepStrictEqual(JSON.parse(keys["waypage.abs"]), [{ id: "a1", url: "https://abs.home", user: "me", token: "", refresh: "" }]);
  });

  await test("a new phone puts it back on the page after the first, over what the first wrote", async () => {
    const now = newPhone({ ...old.files });
    const first = load(now);
    await first.look();
    assert.deepStrictEqual([now.reloads, now.local], [1, {}]);
    now.local["waypage.theme"] = '"paper"';
    await first.save();
    assert.strictEqual(now.files["keel-backup/copy.json"], old.files["keel-backup/copy.json"], "the empty app doesn't write over it");
    const second = load(now);
    assert.deepStrictEqual([now.local["waypage.theme"], now.local["waypage.lang"], now.local["waypage.sync"], now.local["waypage.phoneBackup"], now.session], ['"night"', "he", undefined, "1", {}]);
    await second.look();
    assert.strictEqual(now.reloads, 1);
  });

  await test("a copy can't put back what the app wouldn't have put in it", async () => {
    const now = newPhone({ "keel-backup/copy.json": JSON.stringify({ v: 1, keys: { "waypage.sync": "x", "other.app": "x", "waypage.sort": 5, "waypage.theme": '"night"' } }) });
    await load(now).look();
    load(now);
    assert.deepStrictEqual(now.local, { "waypage.theme": '"night"', "waypage.phoneBackup": "1" });
  });

  await test("after Erase the next start finds nothing to bring back", async () => {
    const now = { ...newPhone({ ...old.files }), local: { ...old.local } };
    await load(now).forget();
    now.local = {};
    await load(now).look();
    assert.deepStrictEqual([now.files, now.reloads], [{}, 0]);
  });

  console.log("\n" + passed + " passed");
})();
