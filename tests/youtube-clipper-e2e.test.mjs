import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir, platform } from "node:os";
import { join } from "node:path";
import { env } from "node:process";
import { extensionPage } from "./helpers/extension-page.mjs";

const chromeBinary = env.CHROME_BIN || (platform() === "darwin"
  ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  : "chromium");

/**
 * Exécute les vrais content scripts YouTube Clipper + CSS dans un vrai Chrome headless
 * avec un lecteur vidéo HTML5 alimenté par un vrai MediaStream (canvas.captureStream)
 * et le vrai MediaRecorder du navigateur.
 */
async function runYoutubeClipperE2E({ isLive, scenario }) {
  const dir = await mkdtemp(join(tmpdir(), "sp-yt-e2e-"));
  const repoRoot = new URL("../", import.meta.url);
  const [cssText, i18nJs, tipJs, handoffJs, coreJs, clipperJs] = await Promise.all([
    readFile(new URL("css/inject/youtube-clipper.css", repoRoot), "utf8"),
    readFile(new URL("js/inject/i18n-inline.js", repoRoot), "utf8"),
    readFile(new URL("js/inject/player-tip.js", repoRoot), "utf8"),
    readFile(new URL("js/inject/clips-handoff.js", repoRoot), "utf8"),
    readFile(new URL("js/inject/youtube-clip-core.js", repoRoot), "utf8"),
    readFile(new URL("js/youtubeClipper.js", repoRoot), "utf8"),
  ]);

  const html = `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <title>Live Ranked - YouTube</title>
  <style>${cssText}</style>
</head>
<body>
  <ytd-watch-flexy>
    <div id="movie_player" class="html5-video-player${isLive ? " ytp-live" : ""}">
      <video class="html5-main-video" muted playsinline width="320" height="180"></video>
      <div class="ytp-chrome-bottom">
        <button class="ytp-live-badge" ${isLive ? "" : 'disabled style="display:none"'}>LIVE</button>
        <div class="ytp-right-controls">
          <button class="ytp-button ytp-fullscreen-button" type="button">FS</button>
        </div>
      </div>
    </div>
    <ytd-watch-metadata>
      <h1><yt-formatted-string>Clutch 1v4 en live</yt-formatted-string></h1>
    </ytd-watch-metadata>
    <div id="owner">
      <div id="channel-name"><a href="/@gotaga">Gotaga</a></div>
    </div>
  </ytd-watch-flexy>

  <script>
    // Simule une URL YouTube watch réelle sans quitter l'origine locale.
    history.replaceState({}, "", "/watch?v=${isLive ? "LiveStrm123" : "dQw4w9WgXcQ"}");
    // Faux host pour extractYoutubeVideoId : on garde un wrapper propre sur location.href
    // non nécessaire si on injecte via Core : on surcharge extractYoutubeVideoId uniquement pour file://.
  </script>
  <script>
    const stored = {
      betaGeneralPreferences: { enableYoutubeClip: true, language: "fr" },
    };
    const telemetry = { downloads: [], clipboard: [], recorderCount: 0, chunkCount: 0, errors: [] };
    window.addEventListener("error", (e) => telemetry.errors.push(e.message));
    window.addEventListener("unhandledrejection", (e) => telemetry.errors.push(String(e.reason)));

    const NativeMR = window.MediaRecorder;
    window.MediaRecorder = class TrackedMediaRecorder extends NativeMR {
      constructor(...args) {
        super(...args);
        telemetry.recorderCount += 1;
        this.addEventListener("dataavailable", (ev) => {
          if (ev.data && ev.data.size > 0) telemetry.chunkCount += 1;
        });
      }
    };

    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.download) {
        telemetry.downloads.push({ download: this.download, href: this.href });
        return;
      }
      return origClick.apply(this, arguments);
    };

    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => { telemetry.clipboard.push(text); },
      },
    });

    const storageListeners = new Set();
    window.chrome = {
      runtime: {
        lastError: null,
        getURL: (p) => "chrome-extension://test/" + p,
      },
      i18n: { getUILanguage: () => "fr" },
      storage: {
        local: {
          get: (keys, cb) => {
            const list = Array.isArray(keys) ? keys : [keys];
            const res = {};
            for (const k of list) if (k in stored) res[k] = structuredClone(stored[k]);
            if (typeof cb === "function") {
              cb(res);
              return;
            }
            return Promise.resolve(res);
          },
          set: (items, cb) => {
            Object.assign(stored, structuredClone(items));
            const changes = Object.fromEntries(Object.entries(items).map(([k, v]) => [k, { newValue: v }]));
            for (const fn of storageListeners) fn(changes, "local");
            if (typeof cb === "function") {
              cb();
              return;
            }
            return Promise.resolve();
          },
        },
        onChanged: { addListener: (fn) => storageListeners.add(fn) },
      },
    };

    // Flux vidéo réel (canvas animé -> MediaStream -> <video>) pour que captureStream() et MediaRecorder tournent réellement.
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext("2d");
    let frame = 0;
    const drawFrame = () => {
      ctx.fillStyle = frame % 2 === 0 ? "#1b2838" : "#2a475e";
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect((frame * 8) % 280, 60, 40, 40);
      frame += 1;
    };
    drawFrame();
    const canvasTimer = setInterval(drawFrame, 100);
    const fakeStream = canvas.captureStream(15);
    const video = document.querySelector("video.html5-main-video");
    video.srcObject = fakeStream;
    video.play().catch(() => {});

    window.__E2E__ = {
      stored,
      telemetry,
      stopCanvas: () => clearInterval(canvasTimer),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      waitFor: async (fn, timeoutMs = 4000) => {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
          if (fn()) return;
          await new Promise((r) => setTimeout(r, 50));
        }
        throw new Error("Timeout waiting for condition");
      },
    };
  </script>
  <script>${i18nJs}</script>
  <script>${tipJs}</script>
  <script>${handoffJs}</script>
  <script>${coreJs}</script>
  <script>
    // En test local file://, location.href n'a pas le domaine youtube.com : on adapte extractYoutubeVideoId
    // uniquement pour ce harnais tout en conservant le vrai parseur du module core.
    const realCore = window.StreamPulseYoutubeClipCore;
    window.StreamPulseYoutubeClipCore = Object.freeze({
      ...realCore,
      extractYoutubeVideoId: () => "${isLive ? "LiveStrm123" : "dQw4w9WgXcQ"}",
    });
  </script>
  <script>${clipperJs}</script>
  <script type="module">
    const ctx = window.__E2E__;
    let payload;
    try {
      const result = await (${scenario.toString()})(ctx);
      payload = { ok: true, result, errors: ctx.telemetry.errors };
    } catch (err) {
      payload = { ok: false, error: err?.stack || String(err), errors: ctx.telemetry.errors };
    } finally {
      ctx.stopCanvas();
    }
    await fetch("/__e2e_done", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  </script>
</body>
</html>`;

  try {
    let resolveResult;
    const resultPromise = new Promise((resolve) => { resolveResult = resolve; });

    const server = createServer((req, res) => {
      if (req.method === "POST" && req.url === "/__e2e_done") {
        let body = "";
        req.on("data", (chunk) => { body += chunk; });
        req.on("end", () => {
          res.writeHead(200);
          res.end("ok");
          resolveResult(JSON.parse(body));
        });
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = server.address().port;

    const child = spawn(chromeBinary, [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--autoplay-policy=no-user-gesture-required",
      `--user-data-dir=${join(dir, "profile")}`,
      "--window-size=1280,800",
      `http://127.0.0.1:${port}/watch?v=${isLive ? "LiveStrm123" : "dQw4w9WgXcQ"}`,
    ], { stdio: "ignore" });

    try {
      const parsed = await Promise.race([
        resultPromise,
        new Promise((_, reject) => setTimeout(() => reject(new Error("E2E Chrome timeout (20s)")), 20000)),
      ]);
      assert.equal(parsed.ok, true, parsed.error || "Échec scénario E2E");
      assert.deepEqual(parsed.errors, [], `Erreurs JS dans la page : ${parsed.errors.join(" | ")}`);
      return parsed.result;
    } finally {
      child.kill("SIGKILL");
      server.close();
    }
  } finally {
    // Chrome écrit encore dans son profil juste après SIGKILL : sans reprise, rmdir échoue parfois en ENOTEMPTY.
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

test("E2E Chrome (vidéo classique) : bouton REC uniquement, 0 buffer rétroactif, enregistrement + mini-éditeur + historique Clips", async () => {
  const res = await runYoutubeClipperE2E({
    isLive: false,
    scenario: async ({ stored, telemetry, sleep, waitFor }) => {
      await waitFor(() => document.getElementById("sp-yt-rec-btn"));
      await sleep(1300);

      const hasClipBtn = Boolean(document.getElementById("sp-yt-clip-btn"));
      const recordersBeforeRec = telemetry.recorderCount;

      // Démarre l'enregistrement manuel REC
      document.getElementById("sp-yt-rec-btn").click();
      await waitFor(() => document.getElementById("sp-yt-rec-badge"));
      const badgeText = document.getElementById("sp-yt-rec-badge").textContent;

      await waitFor(() => telemetry.chunkCount > 0, 5000);

      // Arrête l'enregistrement -> ouvre le mini-éditeur épuré
      document.getElementById("sp-yt-rec-btn").click();
      await waitFor(() => document.getElementById("sp-yt-clip-modal"));

      const modal = document.getElementById("sp-yt-clip-modal");
      const titleInput = modal.querySelector("#sp-yt-clip-title-input");
      titleInput.value = "Action de test E2E";

      modal.querySelector("[data-copy-link]").click();
      await sleep(50);

      modal.querySelector("[data-download]").click();
      await sleep(150);

      return {
        hasClipBtn,
        recordersBeforeRec,
        badgeText,
        modalOpened: Boolean(modal),
        downloadsCount: telemetry.downloads.length,
        downloadName: telemetry.downloads[0]?.download || "",
        copiedLink: telemetry.clipboard[0] || "",
        history: stored.spClipsHistory || [],
      };
    },
  });

  assert.equal(res.hasClipBtn, false, "Le bouton Clip ne doit pas apparaître sur une vidéo classique");
  assert.equal(res.recordersBeforeRec, 0, "Aucun MediaRecorder de buffer ne doit tourner sur une vidéo classique");
  assert.match(res.badgeText, /REC/);
  assert.equal(res.modalOpened, true);
  assert.equal(res.downloadsCount, 1);
  assert.match(res.downloadName, /^StreamPulse_Gotaga - Action de test E2E_.*\.(mp4|webm)$/);
  assert.match(res.copiedLink, /^https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ/);
  assert.equal(res.history.length, 1);
  assert.equal(res.history[0].platform, "youtube");
  assert.equal(res.history[0].title, "Action de test E2E");
  assert.equal(res.history[0].channel, "Gotaga");
  assert.equal(res.history[0].thumbnailUrl, "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg");
});

test("E2E Chrome (live YouTube) : boutons Clip + REC, buffer Instant Replay prêt, capture instantanée + fermeture Escape", async () => {
  const res = await runYoutubeClipperE2E({
    isLive: true,
    scenario: async ({ waitFor, sleep }) => {
      await waitFor(() => document.getElementById("sp-yt-clip-btn") && document.getElementById("sp-yt-rec-btn"));
      const clipBtn = document.getElementById("sp-yt-clip-btn");
      const recBtn = document.getElementById("sp-yt-rec-btn");
      const clipBeforeRec = clipBtn.nextElementSibling === recBtn;

      // Attend que le buffer rétroactif collecte au moins 1 seconde
      await waitFor(() => clipBtn.classList.contains("is-buffer-ready"), 5000);

      // Clic sur Clip -> capture le buffer rétroactif et ouvre le mini-éditeur
      clipBtn.click();
      await waitFor(() => document.getElementById("sp-yt-clip-modal"));
      const modal = document.getElementById("sp-yt-clip-modal");
      const hasPreviewVideo = Boolean(modal.querySelector(".sp-yt-preview-video")?.src?.startsWith("blob:"));
      const presetCount = modal.querySelectorAll("[data-preset]").length;

      // Fermeture via Escape
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await sleep(80);
      const closedAfterEsc = !document.getElementById("sp-yt-clip-modal");

      return { clipBeforeRec, hasPreviewVideo, presetCount, closedAfterEsc };
    },
  });

  assert.equal(res.clipBeforeRec, true);
  assert.equal(res.hasPreviewVideo, true);
  assert.equal(res.presetCount, 4);
  assert.equal(res.closedAfterEsc, true);
});

test("E2E Chrome (popup onglet Clips) : affiche un clip YouTube avec sa pastille et le bouton Ouvrir sur YouTube", async () => {
  const result = await extensionPage(
    "popup",
    async (api) => {
      const { initI18n } = await api.module("i18n.js");
      await initI18n("fr");
      const { initClipsTab, renderClipsPanel } = await api.module("popup-clips.js");
      initClipsTab();
      await renderClipsPanel();
      await api.waitFor(() => document.querySelectorAll("#clips-recent-list .clips-card").length === 1);
      const card = document.querySelector("#clips-recent-list .clips-card");
      const imgSrc = card.querySelector(".clips-card-platform img")?.getAttribute("src") || "";
      const title = card.querySelector(".clips-card-title")?.textContent?.trim() || "";
      const link = card.querySelector(".clips-card-open");
      return {
        imgSrc,
        title,
        href: link?.getAttribute("href") || "",
        openText: link?.textContent?.trim() || "",
      };
    },
    {
      stored: {
        betaGeneralPreferences: { language: "fr" },
        spClipsHistory: [
          {
            id: "yt_LiveStrm123_1",
            url: "https://www.youtube.com/watch?v=LiveStrm123&t=42s",
            title: "Clutch 1v4 en live",
            channel: "Gotaga",
            platform: "youtube",
            thumbnailUrl: "https://i.ytimg.com/vi/LiveStrm123/hqdefault.jpg",
            duration: 30,
            createdAt: Date.now() - 60000,
            openedAt: Date.now() - 60000,
          },
        ],
      },
    }
  );

  assert.equal(result.imgSrc, "../images/platforms/youtube.svg");
  assert.equal(result.title, "Clutch 1v4 en live");
  assert.equal(result.href, "https://www.youtube.com/watch?v=LiveStrm123&t=42s");
  assert.equal(result.openText, "Ouvrir sur YouTube");
});
