// Reads danielnoam/waypage from GitHub's REST API for the dev scripts
// (release.js's version pick, status.js). Read-only, and no `gh` needed:
// the repo is public, so it works with no login, in a Claude cloud
// session as on a laptop. GITHUB_TOKEN or GH_TOKEN is sent when set (more
// requests an hour) and dropped if GitHub refuses it.
const { execFileSync, spawnSync } = require("child_process");

// Node 22's fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY is set at
// start, so a script behind a proxy runs itself again with it.
function viaProxy() {
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (!proxy || process.env.NODE_USE_ENV_PROXY) return;
  const r = spawnSync(process.execPath, process.argv.slice(1), { stdio: "inherit", env: { ...process.env, NODE_USE_ENV_PROXY: "1", NODE_NO_WARNINGS: "1" } });
  process.exit(r.status == null ? 1 : r.status);
}

function repo() {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  try {
    const url = execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const m = url.match(/github\.com[:/]([^/]+\/[^/.]+?)(?:\.git)?$/) || url.match(/\/git\/([^/]+\/[^/.]+?)(?:\.git)?$/);
    if (m) return m[1].replace(/^danielnoam\/carry-on$/, "danielnoam/waypage");
  } catch {}
  return "danielnoam/waypage";
}

let token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";

async function api(path) {
  const url = path.startsWith("https://") ? path : "https://api.github.com/repos/" + repo() + "/" + path.replace(/^\//, "");
  const headers = { accept: "application/vnd.github+json", "user-agent": "waypage-dev-tools" };
  if (token) headers.authorization = "Bearer " + token;
  const res = await fetch(url, { headers });
  if (res.status === 401 && token) { token = ""; return api(path); }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("GitHub " + res.status + " for " + url + ": " + (await res.text()).slice(0, 200));
  return res.json();
}

module.exports = { api, repo, viaProxy };
