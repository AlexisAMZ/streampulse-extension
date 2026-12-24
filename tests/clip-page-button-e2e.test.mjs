import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir, platform } from "node:os";
import { join } from "node:path";
import { env } from "node:process";

// Bouton « Monter avec StreamPulse Clips » sur les pages de clips, avec les vrais scripts dans un vrai Chrome.
// Les pages reprennent la structure relevée sur twitch.tv et kick.com le 24/12/2026.

const chromeBinary = env.CHROME_BIN || (platform() === "darwin"
  ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  : "chromium");
const source = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

const feedAction = (target, label) => `
  <div class="item"><span><div><button aria-label="${label}" ${target ? `data-a-target="${target}"` : ""}><div><svg></svg></div></button></div></span><strong aria-hidden="true" class="count">${label}</strong></div>`;
const TWITCH_FEED = `
  <div id="groups"><div><button aria-label="Fermer"></button></div>
    <div id="actions" style="display:flex;flex-direction:column;width:40px">
      ${feedAction("", "Aimer")}${feedAction("clip-feed-comments-button", "0 commentaire")}
      ${feedAction("clip-feed-share-button", "Partager")}${feedAction("clip-feed-more-button", "Plus d'options")}
    </div></div>`;
const TWITCH_ROW = `
  <div id="row"><div><button aria-label="Modifier"></button></div><div id="share"><button aria-label="Partager le clip : Mon clip"></button></div>
    <div><button aria-label="Aimer"></button></div><div><button aria-label="Plus"></button></div></div>`;
const KICK_PAGE = `
  <div style="display:none"><h1 data-testid="livestream-title">Mon clip</h1></div>
  <div id="row" style="display:flex;align-items:center;gap:16px">
    <div id="texts" style="display:flex;flex-direction:column;flex:1"><div style="display:flex"><h1 data-testid="livestream-title">Mon clip</h1></div><div>12,8 k vues</div></div>
    <div id="vod"><a href="/xqc/videos/1">Regarder la vidéo complète</a></div></div>`;

async function runPage({ path, href, title = "Mon clip - Twitch", body, scripts, scenario }) {
  const dir = await mkdtemp(join(tmpdir(), "sp-clip-e2e-"));
  // La page tourne en local : seule l'adresse lue par les scripts est remplacée par celle du vrai site.
  const code = (await Promise.all(scripts.map(source))).map((text) => `<script>${text.replaceAll("window.location.href", "window.__HREF__")}</script>`).join("\n");
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}
    <script>
      window.__HREF__ = ${JSON.stringify(href)};
      const stored = { betaGeneralPreferences: { language: "fr" } };
      const seen = { opened: [], copied: [], errors: [] };
      window.addEventListener("error", (event) => seen.errors.push(event.message));
      window.addEventListener("unhandledrejection", (event) => seen.errors.push(String(event.reason)));
      window.open = (...args) => { seen.opened.push(args); return null; };
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text) => { seen.copied.push(text); } } });
      const read = (keys) => Object.fromEntries([keys].flat().filter((key) => key in stored).map((key) => [key, stored[key]]));
      window.chrome = {
        runtime: { id: "test", getURL: (file) => "data:image/png;base64,#" + file },
        storage: {
          local: {
            get: (keys, done) => (done ? done(read(keys)) : Promise.resolve(read(keys))),
            set: async (items) => { Object.assign(stored, items); },
          },
          onChanged: { addListener: () => {} },
        },
      };
      window.__E2E__ = { stored, seen, sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
        waitFor: async (check) => {
          for (let i = 0; i < 120; i += 1) { if (check()) return; await new Promise((done) => setTimeout(done, 50)); }
          throw new Error("Condition jamais remplie : " + check);
        } };
    </script>${code}
    <script type="module">
      let payload;
      try { payload = { ok: true, result: await (${scenario.toString()})(window.__E2E__) }; }
      catch (error) { payload = { ok: false, error: String(error?.stack || error) }; }
      await fetch("/__done", { method: "POST", body: JSON.stringify({ ...payload, errors: window.__E2E__.seen.errors }) });
    </script></body></html>`;
  let done;
  const result = new Promise((resolve) => { done = resolve; });
  const server = createServer((req, res) => {
    if (req.method !== "POST") return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
    let text = "";
    req.on("data", (chunk) => { text += chunk; });
    req.on("end", () => { res.end("ok"); done(JSON.parse(text)); });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const child = spawn(chromeBinary, ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    `--user-data-dir=${join(dir, "profile")}`, "--window-size=1280,800", `http://127.0.0.1:${server.address().port}${path}`], { stdio: "ignore" });
  const exited = new Promise((resolve) => { child.once("exit", resolve); child.once("error", resolve); });
  let timer;
  try {
    const page = await Promise.race([result, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Chrome sans réponse (40 s)")), 40000); })]);
    assert.equal(page.ok, true, page.error);
    assert.deepEqual(page.errors, []);
    return page.result;
  } finally {
    clearTimeout(timer);
    child.kill("SIGKILL");
    await exited;
    server.closeAllConnections();
    server.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

const TWITCH_SCRIPTS = ["js/inject/i18n-inline.js", "js/inject/plus-rule.js", "js/inject/clips-handoff.js", "js/inject/player-tip.js", "js/twitchPlayerButtons.js"];
const KICK_SCRIPTS = ["js/inject/i18n-inline.js", "js/inject/clips-handoff.js", "js/kickClipButton.js"];
const KICK_ID = "clip_01M9VCFJTZ2NRF3CW8RBNX8051";

function assertStudio(opened, clip, campaign) {
  assert.equal(opened.length, 1);
  const url = new URL(opened[0][0]);
  assert.equal(url.origin + url.pathname, "https://spclips.com/app");
  assert.equal(url.searchParams.get("clip"), clip);
  assert.equal(url.searchParams.get("utm_source"), "streampulse");
  assert.equal(url.searchParams.get("utm_campaign"), campaign);
  assert.match(opened[0][2], /noreferrer/);
}

test("Twitch, page de clip en colonne : bouton entre « Partager » et « Plus », clip courant ouvert et copié", async () => {
  const page = await runPage({
    path: "/gotaga/clip/Abc-1_x", href: "https://www.twitch.tv/gotaga/clip/Abc-1_x", body: TWITCH_FEED, scripts: TWITCH_SCRIPTS,
    scenario: async ({ stored, seen, sleep, waitFor }) => {
      const find = () => document.getElementById("streampulse-spclips-handoff-btn");
      await waitFor(find);
      await sleep(2300); // un passage de plus de la boucle : pas de doublon
      const host = find();
      const order = [...document.getElementById("actions").children].map((child) => child === host ? "SP" : child.querySelector("button").getAttribute("aria-label"));
      const button = host.matches("button") ? host : host.querySelector("button");
      const box = button.getBoundingClientRect();
      window.__HREF__ = "https://www.twitch.tv/gotaga/clip/Suivant-2"; // « Clip suivant » change l'adresse sans recharger
      button.click();
      await waitFor(() => seen.opened.length && stored.spClipsHistory);
      return { order, label: button.getAttribute("aria-label"), text: host.textContent.trim(), size: [box.width, box.height],
        count: document.querySelectorAll("#streampulse-spclips-handoff-btn").length, seen, history: stored.spClipsHistory };
    },
  });
  assert.deepEqual(page.order, ["Aimer", "0 commentaire", "Partager", "SP", "Plus d'options"]);
  assert.equal(page.count, 1);
  assert.equal(page.label, "Monter avec StreamPulse Clips");
  assert.equal(page.text, "SPclips");
  assert.deepEqual(page.size, [40, 40]);
  assertStudio(page.seen.opened, "https://www.twitch.tv/gotaga/clip/Suivant-2", "clip_button");
  assert.deepEqual(page.seen.copied, ["https://www.twitch.tv/gotaga/clip/Suivant-2"]);
  assert.equal(page.history[0].platform, "twitch");
});

test("Twitch, ancienne rangée sous le lecteur : la pastille reste juste après « Partager »", async () => {
  const page = await runPage({
    path: "/gotaga/clip/Abc-1_x", href: "https://www.twitch.tv/gotaga/clip/Abc-1_x", body: TWITCH_ROW, scripts: TWITCH_SCRIPTS,
    scenario: async ({ waitFor }) => {
      const find = () => document.getElementById("streampulse-spclips-handoff-btn");
      await waitFor(find);
      return { previous: find().previousElementSibling?.id, inline: find().classList.contains("is-inline") };
    },
  });
  assert.deepEqual(page, { previous: "share", inline: true });
});

test("Kick, page de clip : bouton dans la carte du titre, clip ouvert dans le studio", async () => {
  const page = await runPage({
    path: `/xqc/clips/${KICK_ID}`, href: `https://kick.com/xqc/clips/${KICK_ID}`, title: "Mon clip - xQc Clip on KICK", body: KICK_PAGE, scripts: KICK_SCRIPTS,
    scenario: async ({ stored, seen, sleep, waitFor }) => {
      const find = () => document.getElementById("streampulse-kick-spclips-btn");
      await waitFor(find);
      await sleep(2300);
      const around = [find().previousElementSibling?.id, find().nextElementSibling?.id];
      const label = find().getAttribute("aria-label");
      find().click();
      await waitFor(() => seen.opened.length && stored.spClipsHistory);
      const count = document.querySelectorAll("#streampulse-kick-spclips-btn").length;
      window.__HREF__ = "https://kick.com/xqc"; // sortie de la page de clip
      await waitFor(() => !find());
      return { around, label, count, seen, history: stored.spClipsHistory };
    },
  });
  assert.deepEqual(page.around, ["texts", "vod"]);
  assert.equal(page.count, 1);
  assert.equal(page.label, "Monter avec StreamPulse Clips");
  assertStudio(page.seen.opened, `https://kick.com/xqc?clip=${KICK_ID}`, "kick_clip_button");
  assert.equal(page.history[0].platform, "kick");
  assert.equal(page.history[0].channel, "xqc");
});
