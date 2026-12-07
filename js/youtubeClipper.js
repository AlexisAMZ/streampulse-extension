/**
 * StreamPulse YouTube Clipper :
 *  - Buffer rétroactif (Instant Replay 30s ou 60s) par double MediaRecorder en ping-pong,
 *    sur les lives et vidéos YouTube.
 *  - Mode REC manuel (Start / Stop) depuis le menu contextuel du bouton Clip.
 *  - Mini-éditeur intégré (aperçu en boucle, découpe début/fin, titre, téléchargement MP4/WebM,
 *    copie du lien horodaté et sauvegarde dans l'onglet Clips de StreamPulse).
 */
(() => {
  "use strict";

  if (window.top !== window || window.__streampulseYoutubeClipper) return;
  window.__streampulseYoutubeClipper = true;

  const CORE = window.StreamPulseYoutubeClipCore;
  const HANDOFF = window.StreamPulseClipsHandoff;
  if (!CORE) return;

  const PREFERENCES_KEY = "betaGeneralPreferences";
  const BUFFER_STORAGE_KEY = "spYoutubeClipBufferSec";
  const BTN_ID = "sp-yt-clip-btn";
  const REC_BTN_ID = "sp-yt-rec-btn";
  const MENU_ID = "sp-yt-clip-menu";
  const BADGE_ID = "sp-yt-rec-badge";
  const MODAL_ID = "sp-yt-clip-modal";
  const TOAST_ID = "sp-yt-clip-toast";

  const ENSURE_MS = 1500;
  const BUFFER_TICK_MS = 1000;
  const BUFFER_BITRATE_VIDEO = 4000000;
  const REC_BITRATE_VIDEO = 6000000;
  const REC_BITRATE_AUDIO = 192000;

  // Icône clapperboard / ciseaux nette, alignée sur la grille 24px du lecteur YouTube.
  const ICON_CLIP =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="3" y="8" width="18" height="12" rx="2.5"></rect>' +
    '<path d="M3 10l18-4-1.2-3.2a1.5 1.5 0 0 0-1.8-1L4 5.2a1.5 1.5 0 0 0-1 1.8L3 10Z"></path>' +
    '<path d="M8.5 4.2l1.6 4.2M14.5 2.7l1.6 4.2"></path>' +
    "</svg>";

  const ICON_REC =
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2"></circle>' +
    '<circle cx="12" cy="12" r="4.2" fill="#ff4d4d"></circle>' +
    "</svg>";

  const ICON_REC_STOP =
    '<svg viewBox="0 0 24 24" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="8.5" fill="none" stroke="#ff4d4d" stroke-width="2"></circle>' +
    '<rect x="8" y="8" width="8" height="8" rx="1.5" fill="#ff4d4d"></rect>' +
    "</svg>";

  const ICON_CLOCK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path></svg>';

  const ICON_PAUSE =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="6" y="5" width="4" height="14" rx="1"></rect><rect x="14" y="5" width="4" height="14" rx="1"></rect></svg>';

  const ICON_CLOSE =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M18 6 6 18M6 6l12 12"></path></svg>';

  const ICON_DOWNLOAD =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M12 3v12m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14"></path></svg>';

  const ICON_LINK =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>' +
    '<path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path></svg>';

  const state = {
    enabled: true,
    lang: "",
    bufferEnabled: true,
    bufferSeconds: CORE.DEFAULT_BUFFER_SECONDS,
    videoId: null,
    drmBlockedVideoId: null,
    readySeconds: 0,
    nextSlotSeq: 1,
  };

  let ensureTimer = null;
  let bufferTimer = null;
  let capturedStream = null;
  let capturedVideoEl = null;
  let bufferSlots = [];
  let manualRec = null;
  let activeModalCleanup = null;

  /**
   * Traduit une clé complète "inject.youtubeClip.*" via window.__SP_I18N__.
   * Garder la clé littérale complète dans chaque appel permet à scripts/verify.mjs
   * de vérifier automatiquement la présence et l'usage de chaque traduction.
   */
  function tr(fullKey, params) {
    const api = window.__SP_I18N__;
    if (!api || typeof api.get !== "function") return fullKey;
    const lang = typeof api.resolve === "function" ? api.resolve(state.lang) : "en";
    const shortKey = fullKey.startsWith("inject.") ? fullKey.slice(7) : fullKey;
    return api.get(lang, shortKey, params);
  }

  function currentVideoId() {
    return CORE.extractYoutubeVideoId(window.location.href);
  }

  function findPlayerContainer() {
    return (
      document.querySelector("#movie_player.html5-video-player") ||
      document.querySelector(".html5-video-player")
    );
  }

  function findMainVideo() {
    const player = findPlayerContainer();
    return (
      player?.querySelector("video.html5-main-video") ||
      document.querySelector("video.html5-main-video") ||
      document.querySelector("ytd-watch-flexy video") ||
      null
    );
  }

  function isAdPlaying() {
    const player = findPlayerContainer();
    if (!player) return false;
    return player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting");
  }

  function isElementVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    return style.display !== "none" && style.visibility !== "hidden" && el.offsetWidth > 0;
  }

  /** Vrai uniquement sur un stream en direct ou une Première YouTube en cours. */
  function isLiveOrPremiere() {
    const player = findPlayerContainer();
    const liveBadge = player?.querySelector(".ytp-live-badge") || null;
    const premiereBadge = player?.querySelector(".ytp-premiere-badge") || null;
    const liveMeta = document.querySelector('meta[itemprop="isLiveBroadcast"]')?.getAttribute("content") === "True";
    const endDateMeta = Boolean(document.querySelector('meta[itemprop="endDate"]')?.getAttribute("content"));

    return CORE.isLiveOrPremiereContext({
      pathname: window.location.pathname,
      hasYtpLiveClass: Boolean(player?.classList.contains("ytp-live")),
      liveBadgeVisible: Boolean(liveBadge && !liveBadge.hasAttribute("disabled") && isElementVisible(liveBadge)),
      premiereBadgeVisible: Boolean(premiereBadge && isElementVisible(premiereBadge)),
      hasLiveBroadcastMeta: liveMeta,
      hasEndDateMeta: endDateMeta,
    });
  }

  function readPageMetadata() {
    const titleEl =
      document.querySelector("ytd-watch-metadata h1 yt-formatted-string") ||
      document.querySelector("h1.ytd-video-primary-info-renderer") ||
      document.querySelector("#title h1");
    const rawTitle =
      titleEl?.textContent?.trim() ||
      document.title.replace(/\s*-\s*YouTube\s*$/i, "").trim() ||
      "Clip YouTube";

    const channelLink = document.querySelector(
      "#owner #channel-name a, ytd-video-owner-renderer #channel-name a, ytd-channel-name a"
    );
    const channelName = channelLink?.textContent?.trim() || "";
    const href = channelLink?.getAttribute("href") || "";
    const handleMatch = /\/@([\w.-]{1,60})/.exec(href);
    const channel = channelName || (handleMatch ? handleMatch[1] : "");

    return {
      title: rawTitle.slice(0, 140),
      channel: channel.slice(0, 60),
    };
  }

  function showToast(message, isError = false) {
    if (!message) return;
    let toast = document.getElementById(TOAST_ID);
    const host = document.fullscreenElement || document.body;
    if (!host) return;
    if (!toast) {
      toast = document.createElement("div");
      toast.id = TOAST_ID;
      toast.className = "sp-yt-toast";
      toast.setAttribute("role", "status");
    }
    if (toast.parentElement !== host) host.appendChild(toast);
    toast.textContent = message;
    toast.classList.toggle("is-error", Boolean(isError));
    toast.classList.add("is-visible");
    clearTimeout(toast.__timer);
    toast.__timer = setTimeout(() => {
      toast.classList.remove("is-visible");
    }, 3600);
  }

  function captureVideoStream(video) {
    if (!video) return null;
    if (capturedVideoEl === video && capturedStream && capturedStream.active) {
      return capturedStream;
    }
    try {
      const stream =
        typeof video.captureStream === "function"
          ? video.captureStream()
          : typeof video.mozCaptureStream === "function"
            ? video.mozCaptureStream()
            : null;
      if (!stream) return null;
      capturedVideoEl = video;
      capturedStream = stream;
      return stream;
    } catch (err) {
      if (err?.name === "SecurityError") {
        state.drmBlockedVideoId = currentVideoId();
      }
      return null;
    }
  }

  function createMediaRecorder(stream, videoBitrate = REC_BITRATE_VIDEO) {
    const picked = CORE.pickSupportedMimeType();
    const candidates = [
      { mimeType: picked.mimeType, videoBitsPerSecond: videoBitrate, audioBitsPerSecond: REC_BITRATE_AUDIO },
      { mimeType: picked.mimeType },
      {},
    ];
    for (const options of candidates) {
      try {
        const recorder = new MediaRecorder(stream, options);
        const actualMime = recorder.mimeType || picked.mimeType;
        const ext = actualMime.toLowerCase().includes("mp4") ? "mp4" : "webm";
        return { recorder, mimeType: actualMime, ext };
      } catch (_err) {
        // On essaie un profil de codec plus permissif.
      }
    }
    return null;
  }

  function startBufferSlot(stream, video) {
    const created = createMediaRecorder(stream, BUFFER_BITRATE_VIDEO);
    if (!created) return null;
    const slot = {
      id: `slot-${state.nextSlotSeq++}`,
      recorder: created.recorder,
      mimeType: created.mimeType,
      ext: created.ext,
      chunks: [],
      hasChunks: false,
      startedAt: Date.now(),
      muted: Boolean(video.muted || video.volume === 0),
      retired: false,
    };

    created.recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        slot.chunks.push(event.data);
        slot.hasChunks = true;
      }
    };

    created.recorder.onerror = () => {
      slot.retired = true;
    };

    try {
      created.recorder.start(1000);
      bufferSlots.push(slot);
      return slot;
    } catch (_err) {
      return null;
    }
  }

  function disposeSlot(slot) {
    if (!slot) return;
    slot.retired = true;
    slot.recorder.ondataavailable = null;
    slot.recorder.onstop = null;
    slot.recorder.onerror = null;
    if (slot.recorder.state !== "inactive") {
      try {
        slot.recorder.stop();
      } catch (_err) {
        // Déjà arrêté par le navigateur lors d'un changement de piste.
      }
    }
    slot.chunks = [];
    slot.hasChunks = false;
  }

  function clearBufferSlots() {
    for (const slot of bufferSlots) disposeSlot(slot);
    bufferSlots = [];
    state.readySeconds = 0;
    updateClipButtonUI();
  }

  function stopSlotAndCollectBlob(slot) {
    return new Promise((resolve) => {
      const stoppedAt = Date.now();
      const finish = () => {
        const blob = new Blob(slot.chunks, { type: slot.mimeType || "video/webm" });
        const durationSec = Math.max(0.5, (stoppedAt - slot.startedAt) / 1000);
        slot.chunks = [];
        resolve({
          blob,
          mimeType: slot.mimeType,
          ext: slot.ext,
          durationSec,
          muted: slot.muted,
        });
      };

      if (slot.recorder.state === "inactive") {
        finish();
        return;
      }

      const timer = setTimeout(finish, 1800);
      slot.recorder.onstop = () => {
        clearTimeout(timer);
        finish();
      };
      try {
        slot.recorder.requestData();
      } catch (_err) {
        // requestData n'est pas obligatoire avant stop().
      }
      try {
        slot.recorder.stop();
      } catch (_err) {
        clearTimeout(timer);
        finish();
      }
    });
  }

  function tickBuffer() {
    if (!state.enabled || !state.bufferEnabled || manualRec) return;

    // Onglet caché derrière un autre onglet : libère la RAM et le CPU du buffer rétroactif.
    if (document.hidden) {
      if (bufferSlots.length) clearBufferSlots();
      return;
    }

    const vid = currentVideoId();
    if (!vid || !isLiveOrPremiere()) {
      if (bufferSlots.length) clearBufferSlots();
      return;
    }
    if (vid !== state.videoId) {
      state.videoId = vid;
      state.drmBlockedVideoId = null;
      clearBufferSlots();
    }
    if (state.drmBlockedVideoId === vid) return;

    const video = findMainVideo();
    if (!video || video.readyState < 2 || video.paused || video.ended || isAdPlaying()) {
      if (isAdPlaying() && bufferSlots.length) clearBufferSlots();
      return;
    }

    const stream = captureVideoStream(video);
    if (!stream) return;

    bufferSlots = bufferSlots.filter((s) => !s.retired && s.recorder.state === "recording");

    if (bufferSlots.length === 0) {
      startBufferSlot(stream, video);
      state.readySeconds = 0;
      updateClipButtonUI();
      return;
    }

    const now = Date.now();
    const oldest = bufferSlots[0];
    if (video.muted || video.volume === 0) {
      for (const s of bufferSlots) s.muted = true;
    }

    const plan = CORE.evaluateBufferRotation(oldest.startedAt, bufferSlots.length, now, state.bufferSeconds);
    state.readySeconds = plan.readySeconds;

    if (plan.shouldSpawnOverlap) {
      startBufferSlot(stream, video);
    }
    if (plan.shouldRetireOldest) {
      const removed = bufferSlots.shift();
      disposeSlot(removed);
    }
    updateClipButtonUI();
  }

  async function triggerInstantClip() {
    if (manualRec) {
      await stopManualRecording();
      return;
    }

    const vid = currentVideoId();
    if (!vid) return;
    if (state.drmBlockedVideoId === vid) {
      showToast(tr("inject.youtubeClip.errorProtected"), true);
      return;
    }

    const video = findMainVideo();
    if (!video) return;

    const best = CORE.pickBestRecorderSlot(bufferSlots, Date.now());
    if (!best) {
      const testStream = captureVideoStream(video);
      if (!testStream) {
        showToast(
          state.drmBlockedVideoId === vid
            ? tr("inject.youtubeClip.errorProtected")
            : tr("inject.youtubeClip.errorUnsupported"),
          true
        );
        return;
      }
      showToast(tr("inject.youtubeClip.bufferEmpty"));
      return;
    }

    // Détache le slot choisi et relance immédiatement la capture en arrière-plan.
    bufferSlots = bufferSlots.filter((s) => s.id !== best.id);
    const snapshotCurrentTime = Number(video.currentTime) || 0;
    const meta = readPageMetadata();

    const captured = await stopSlotAndCollectBlob(best);
    const stream = captureVideoStream(video);
    if (stream && state.bufferEnabled && !video.paused && !isAdPlaying() && bufferSlots.length === 0) {
      startBufferSlot(stream, video);
    }
    updateClipButtonUI();

    if (!captured.blob || captured.blob.size === 0) {
      showToast(tr("inject.youtubeClip.bufferEmpty"));
      return;
    }

    openClipModal({
      blob: captured.blob,
      ext: captured.ext,
      mimeType: captured.mimeType,
      durationSec: captured.durationSec,
      muted: captured.muted,
      videoId: vid,
      videoCurrentTime: snapshotCurrentTime,
      title: meta.title,
      channel: meta.channel,
    });
  }

  function startManualRecording() {
    if (manualRec) return;
    const vid = currentVideoId();
    if (!vid) return;
    if (state.drmBlockedVideoId === vid) {
      showToast(tr("inject.youtubeClip.errorProtected"), true);
      return;
    }

    const video = findMainVideo();
    if (!video) return;

    const stream = captureVideoStream(video);
    if (!stream) {
      showToast(
        state.drmBlockedVideoId === vid
          ? tr("inject.youtubeClip.errorProtected")
          : tr("inject.youtubeClip.errorUnsupported"),
        true
      );
      return;
    }

    // Libère le double buffer pendant un REC manuel pour ne pas encoder deux flux en parallèle.
    clearBufferSlots();

    const created = createMediaRecorder(stream);
    if (!created) {
      showToast(tr("inject.youtubeClip.errorUnsupported"), true);
      return;
    }

    const rec = {
      recorder: created.recorder,
      mimeType: created.mimeType,
      ext: created.ext,
      chunks: [],
      startedAt: Date.now(),
      muted: Boolean(video.muted || video.volume === 0),
      videoId: vid,
      timerId: null,
    };

    created.recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) rec.chunks.push(event.data);
    };

    try {
      created.recorder.start(1000);
    } catch (_err) {
      showToast(tr("inject.youtubeClip.errorUnsupported"), true);
      return;
    }

    manualRec = rec;
    showRecBadge();
    updateClipButtonUI();

    rec.timerId = window.setInterval(() => {
      updateRecBadgeTimer();
    }, 500);
  }

  async function stopManualRecording(silent = false) {
    if (!manualRec) return;
    const rec = manualRec;
    manualRec = null;

    if (rec.timerId) clearInterval(rec.timerId);
    hideRecBadge();
    updateClipButtonUI();

    const video = findMainVideo();
    const snapshotCurrentTime = Number(video?.currentTime) || 0;
    const meta = readPageMetadata();

    const captured = await stopSlotAndCollectBlob({
      recorder: rec.recorder,
      chunks: rec.chunks,
      mimeType: rec.mimeType,
      ext: rec.ext,
      startedAt: rec.startedAt,
      muted: rec.muted,
    });

    if (silent || !captured.blob || captured.blob.size === 0) return;

    openClipModal({
      blob: captured.blob,
      ext: captured.ext,
      mimeType: captured.mimeType,
      durationSec: captured.durationSec,
      muted: captured.muted,
      videoId: rec.videoId,
      videoCurrentTime: snapshotCurrentTime,
      title: meta.title,
      channel: meta.channel,
    });
  }

  function showRecBadge() {
    hideRecBadge();
    const container = findPlayerContainer() || document.body;
    if (!container) return;

    const badge = document.createElement("button");
    badge.type = "button";
    badge.id = BADGE_ID;
    badge.className = "sp-yt-rec-badge";
    badge.innerHTML =
      '<span class="sp-yt-rec-dot"></span>' +
      '<span id="sp-yt-rec-timer">REC 0:00</span>' +
      `<span class="sp-yt-rec-stop">· ${escapeHtml(tr("inject.youtubeClip.recBadgeStop"))}</span>`;
    badge.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      stopManualRecording();
    });
    container.appendChild(badge);
  }

  function updateRecBadgeTimer() {
    if (!manualRec) return;
    const el = document.getElementById("sp-yt-rec-timer");
    if (!el) return;
    const elapsed = (Date.now() - manualRec.startedAt) / 1000;
    el.textContent = `REC ${CORE.formatClipTime(elapsed)}`;
  }

  function hideRecBadge() {
    document.getElementById(BADGE_ID)?.remove();
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function currentButtonLabel() {
    if (state.bufferEnabled && state.readySeconds >= 1) {
      return tr("inject.youtubeClip.btnReady", { seconds: state.readySeconds });
    }
    return tr("inject.youtubeClip.btnLabel");
  }

  function currentRecButtonLabel() {
    return manualRec
      ? tr("inject.youtubeClip.btnRecording")
      : tr("inject.youtubeClip.recBtnStart");
  }

  function updateClipButtonUI() {
    const btn = document.getElementById(BTN_ID);
    const isRec = Boolean(manualRec);
    if (btn) {
      const isReady = !isRec && state.bufferEnabled && state.readySeconds >= 1;
      btn.classList.toggle("is-buffer-ready", isReady);
      const label = currentButtonLabel();
      btn.setAttribute("aria-label", label);
      btn.dataset.spLabel = label;
    }
    const recBtn = document.getElementById(REC_BTN_ID);
    if (recBtn) {
      recBtn.classList.toggle("is-recording", isRec);
      const iconWrap = recBtn.querySelector(".sp-yt-rec-icon");
      if (iconWrap) iconWrap.innerHTML = isRec ? ICON_REC_STOP : ICON_REC;
      const recLabel = currentRecButtonLabel();
      recBtn.setAttribute("aria-label", recLabel);
      recBtn.dataset.spLabel = recLabel;
    }
  }

  function closeContextMenu() {
    document.getElementById(MENU_ID)?.remove();
  }

  function openContextMenu(anchorBtn) {
    closeContextMenu();
    const host = document.fullscreenElement || document.body;
    if (!host) return;

    const menu = document.createElement("div");
    menu.id = MENU_ID;
    menu.className = "sp-yt-menu";
    menu.setAttribute("role", "menu");

    const instantText =
      state.readySeconds >= 1
        ? tr("inject.youtubeClip.menuInstantReady", { seconds: state.readySeconds })
        : tr("inject.youtubeClip.menuInstant");
    const recText = manualRec
      ? tr("inject.youtubeClip.menuRecStop")
      : tr("inject.youtubeClip.menuRecStart");
    const pauseText = state.bufferEnabled
      ? tr("inject.youtubeClip.menuBufferPause")
      : tr("inject.youtubeClip.menuBufferResume");

    menu.innerHTML = `
      <button type="button" class="sp-yt-menu-item" role="menuitem" data-action="instant">
        <span class="sp-yt-menu-item-left">${ICON_CLIP}<span>${escapeHtml(instantText)}</span></span>
        <span class="sp-yt-menu-kbd">Alt+X</span>
      </button>
      <button type="button" class="sp-yt-menu-item" role="menuitem" data-action="rec">
        <span class="sp-yt-menu-item-left">${manualRec ? ICON_REC_STOP : ICON_REC}<span>${escapeHtml(recText)}</span></span>
      </button>
      <div class="sp-yt-menu-sep" role="separator"></div>
      <button type="button" class="sp-yt-menu-item" role="menuitem" data-action="buf-30">
        <span class="sp-yt-menu-item-left">${ICON_CLOCK}<span>${escapeHtml(tr("inject.youtubeClip.menuBuffer30"))}</span></span>
        ${state.bufferSeconds === 30 ? '<span class="sp-yt-menu-check" aria-hidden="true">✓</span>' : ""}
      </button>
      <button type="button" class="sp-yt-menu-item" role="menuitem" data-action="buf-60">
        <span class="sp-yt-menu-item-left">${ICON_CLOCK}<span>${escapeHtml(tr("inject.youtubeClip.menuBuffer60"))}</span></span>
        ${state.bufferSeconds === 60 ? '<span class="sp-yt-menu-check" aria-hidden="true">✓</span>' : ""}
      </button>
      <button type="button" class="sp-yt-menu-item" role="menuitem" data-action="toggle-buf">
        <span class="sp-yt-menu-item-left">${ICON_PAUSE}<span>${escapeHtml(pauseText)}</span></span>
      </button>
    `;

    menu.addEventListener("click", (event) => {
      const item = event.target instanceof Element ? event.target.closest("[data-action]") : null;
      if (!item) return;
      event.preventDefault();
      event.stopPropagation();
      const action = item.dataset.action;
      closeContextMenu();

      if (action === "instant") {
        triggerInstantClip();
      } else if (action === "rec") {
        if (manualRec) stopManualRecording();
        else startManualRecording();
      } else if (action === "buf-30" || action === "buf-60") {
        const nextSec = action === "buf-30" ? 30 : 60;
        if (state.bufferSeconds !== nextSec) {
          state.bufferSeconds = nextSec;
          try {
            chrome.storage.local.set({ [BUFFER_STORAGE_KEY]: nextSec });
          } catch (_err) {
            // Stockage indisponible (contexte invalidé après mise à jour).
          }
          clearBufferSlots();
        }
      } else if (action === "toggle-buf") {
        state.bufferEnabled = !state.bufferEnabled;
        if (!state.bufferEnabled) clearBufferSlots();
        else tickBuffer();
        updateClipButtonUI();
      }
    });

    host.appendChild(menu);

    const box = anchorBtn.getBoundingClientRect();
    const menuBox = menu.getBoundingClientRect();
    const left = Math.min(Math.max(8, box.right - menuBox.width), window.innerWidth - menuBox.width - 8);
    const top = Math.max(8, box.top - menuBox.height - 10);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;

    const onOutside = (event) => {
      if (!menu.contains(event.target) && event.target !== anchorBtn) {
        closeContextMenu();
        document.removeEventListener("pointerdown", onOutside, true);
      }
    };
    setTimeout(() => document.addEventListener("pointerdown", onOutside, true), 0);
  }

  function makeClipButton() {
    const btn = document.createElement("button");
    btn.id = BTN_ID;
    btn.type = "button";
    btn.className = "ytp-button sp-yt-clip-btn";
    btn.innerHTML = `<span class="sp-yt-clip-icon">${ICON_CLIP}</span><span class="sp-yt-buf-dot" aria-hidden="true"></span>`;

    const label = currentButtonLabel();
    btn.setAttribute("aria-label", label);
    btn.dataset.spLabel = label;
    window.__SP_TIP__?.attach(btn, () => btn.dataset.spLabel || "");

    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeContextMenu();
      triggerInstantClip();
    });

    btn.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      openContextMenu(btn);
    });

    return btn;
  }

  function makeRecButton() {
    const btn = document.createElement("button");
    btn.id = REC_BTN_ID;
    btn.type = "button";
    btn.className = "ytp-button sp-yt-rec-btn";
    btn.innerHTML = `<span class="sp-yt-rec-icon">${manualRec ? ICON_REC_STOP : ICON_REC}</span>`;

    const label = currentRecButtonLabel();
    btn.setAttribute("aria-label", label);
    btn.dataset.spLabel = label;
    window.__SP_TIP__?.attach(btn, () => btn.dataset.spLabel || "");

    btn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      closeContextMenu();
      if (manualRec) stopManualRecording();
      else startManualRecording();
    });

    return btn;
  }

  function ensurePlayerButton() {
    const existingClip = document.getElementById(BTN_ID);
    const existingRec = document.getElementById(REC_BTN_ID);
    const vid = currentVideoId();
    if (!state.enabled || !vid) {
      existingClip?.remove();
      existingRec?.remove();
      closeContextMenu();
      return;
    }

    const controls = document.querySelector("#movie_player .ytp-right-controls, .html5-video-player .ytp-right-controls");
    if (!controls) return;

    const liveMode = isLiveOrPremiere();
    const recBtn = existingRec || makeRecButton();

    if (recBtn.parentElement !== controls) {
      controls.insertBefore(recBtn, controls.firstElementChild);
    }

    if (liveMode) {
      const clipBtn = existingClip || makeClipButton();
      if (clipBtn.parentElement !== controls || clipBtn.nextElementSibling !== recBtn) {
        controls.insertBefore(clipBtn, recBtn);
      }
    } else {
      existingClip?.remove();
      closeContextMenu();
    }
    updateClipButtonUI();
  }

  /**
   * Découpe réelle côté navigateur d'un extrait [startSec, endSec] sans serveur ni WASM :
   * lit le Blob local sur un <video> caché et route l'audio silencieusement via AudioContext
   * vers MediaRecorder, tout en reportant l'avancement.
   */
  function trimBlobRange(blobUrl, startSec, endSec, fallbackExt, onProgress) {
    let aborted = false;
    let exportVideo = null;
    let audioCtx = null;
    let recorder = null;
    let rafId = null;

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch (_err) {
          // Déjà arrêté par le navigateur.
        }
      }
      if (exportVideo) {
        exportVideo.pause();
        exportVideo.removeAttribute("src");
        exportVideo.load();
        exportVideo.remove();
      }
      if (audioCtx) {
        audioCtx.close().catch(() => {});
      }
    };

    const promise = new Promise((resolve, reject) => {
      exportVideo = document.createElement("video");
      exportVideo.src = blobUrl;
      exportVideo.playsInline = true;
      exportVideo.preload = "auto";
      exportVideo.style.cssText =
        "position:fixed;left:-9999px;top:-9999px;width:2px;height:2px;opacity:0;pointer-events:none;";
      document.body.appendChild(exportVideo);

      const span = Math.max(0.5, endSec - startSec);
      const chunks = [];

      const fail = (err) => {
        cleanup();
        reject(err);
      };

      exportVideo.addEventListener("error", () => fail(new Error("export video load error")), { once: true });

      exportVideo.addEventListener(
        "loadedmetadata",
        () => {
          if (aborted) return fail(new Error("aborted"));
          exportVideo.currentTime = startSec;
        },
        { once: true }
      );

      exportVideo.addEventListener(
        "seeked",
        async () => {
          if (aborted) return fail(new Error("aborted"));

          try {
            const rawStream =
              typeof exportVideo.captureStream === "function"
                ? exportVideo.captureStream()
                : typeof exportVideo.mozCaptureStream === "function"
                  ? exportVideo.mozCaptureStream()
                  : null;
            if (!rawStream) return fail(new Error("captureStream unsupported"));

            // Route l'audio sans le jouer dans les haut-parleurs pendant l'export.
            const combinedTracks = [...rawStream.getVideoTracks()];
            try {
              const AudioCtx = window.AudioContext || window.webkitAudioContext;
              if (AudioCtx) {
                audioCtx = new AudioCtx();
                const source = audioCtx.createMediaElementSource(exportVideo);
                const dest = audioCtx.createMediaStreamDestination();
                source.connect(dest);
                for (const track of dest.stream.getAudioTracks()) combinedTracks.push(track);
              }
            } catch (_err) {
              for (const track of rawStream.getAudioTracks()) combinedTracks.push(track);
            }

            const exportStream = new MediaStream(combinedTracks);
            const created = createMediaRecorder(exportStream);
            if (!created) return fail(new Error("MediaRecorder unsupported"));

            recorder = created.recorder;
            recorder.ondataavailable = (event) => {
              if (event.data && event.data.size > 0) chunks.push(event.data);
            };
            recorder.onstop = () => {
              if (aborted) {
                cleanup();
                reject(new Error("aborted"));
                return;
              }
              const outBlob = new Blob(chunks, { type: created.mimeType });
              const outExt = created.ext || fallbackExt;
              cleanup();
              resolve({ blob: outBlob, ext: outExt });
            };

            recorder.start(500);
            await exportVideo.play();

            const monitor = () => {
              if (aborted) return;
              const current = exportVideo.currentTime;
              const pct = Math.min(100, Math.max(0, Math.round(((current - startSec) / span) * 100)));
              onProgress?.(pct);
              if (current >= endSec - 0.05 || exportVideo.ended) {
                exportVideo.pause();
                if (recorder.state !== "inactive") recorder.stop();
                return;
              }
              rafId = requestAnimationFrame(monitor);
            };
            rafId = requestAnimationFrame(monitor);
          } catch (err) {
            fail(err);
          }
        },
        { once: true }
      );
    });

    return {
      promise,
      cancel() {
        aborted = true;
        cleanup();
      },
    };
  }

  function triggerBlobDownload(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function saveYoutubeClipHistory({ videoId, title, channel, durationSec, timestampSec }) {
    if (!HANDOFF || typeof HANDOFF.saveClipToHistory !== "function") return;
    const url = CORE.buildYoutubeTimestampUrl(videoId, timestampSec);
    if (!url) return;
    HANDOFF.saveClipToHistory({
      id: `yt_${videoId}_${Date.now()}`,
      url,
      title,
      channel,
      platform: "youtube",
      thumbnailUrl: CORE.buildYoutubeThumbnailUrl(videoId),
      duration: Math.max(1, Math.round(durationSec)),
      createdAt: Date.now(),
    });
  }

  function openClipModal(clip) {
    if (activeModalCleanup) activeModalCleanup();

    const host = document.fullscreenElement || document.body;
    if (!host) return;

    const mainVideo = findMainVideo();
    const mainWasMuted = mainVideo ? mainVideo.muted : true;
    if (mainVideo && !mainWasMuted) mainVideo.muted = true;

    const blobUrl = URL.createObjectURL(clip.blob);
    let totalDuration = Math.max(1, clip.durationSec || 1);
    let trim = CORE.clampTrimRange(0, totalDuration, totalDuration);
    const exportRef = { active: null };

    const backdrop = document.createElement("div");
    backdrop.id = MODAL_ID;
    backdrop.className = "sp-yt-modal-backdrop";
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    backdrop.setAttribute("aria-label", tr("inject.youtubeClip.modalTitle"));

    const channelText = clip.channel
      ? `<span class="sp-yt-modal-channel">· ${escapeHtml(clip.channel)}</span>`
      : "";

    backdrop.innerHTML = `
      <div class="sp-yt-modal">
        <div class="sp-yt-modal-head">
          <div class="sp-yt-modal-brand">
            <h2 class="sp-yt-modal-title">${escapeHtml(tr("inject.youtubeClip.modalTitle"))}</h2>
            ${channelText}
          </div>
          <button type="button" class="sp-yt-modal-close" data-close aria-label="${escapeHtml(tr("inject.youtubeClip.close"))}">
            ${ICON_CLOSE}
          </button>
        </div>

        <div class="sp-yt-preview-wrap">
          <video class="sp-yt-preview-video" controls playsinline></video>
        </div>

        <div class="sp-yt-controls">
          ${clip.muted ? `<p class="sp-yt-muted-notice">${escapeHtml(tr("inject.youtubeClip.mutedNotice"))}</p>` : ""}

          <div class="sp-yt-trim-meta">
            <div class="sp-yt-trim-readout">
              <span class="sp-yt-trim-range-text" data-readout="start">0:00</span>
              <span class="sp-yt-trim-sep" aria-hidden="true">/</span>
              <span class="sp-yt-trim-range-text" data-readout="end">0:00</span>
              <span class="sp-yt-trim-span" data-readout="span" aria-label="${escapeHtml(tr("inject.youtubeClip.trimDuration"))}">0:00</span>
            </div>
            <div class="sp-yt-trim-presets">
              <button type="button" class="sp-yt-preset-btn" data-preset="15">15s</button>
              <button type="button" class="sp-yt-preset-btn" data-preset="30">30s</button>
              <button type="button" class="sp-yt-preset-btn" data-preset="45">45s</button>
              <button type="button" class="sp-yt-preset-btn is-active" data-preset="all">${escapeHtml(tr("inject.youtubeClip.presetAll"))}</button>
            </div>
          </div>

          <div class="sp-yt-timeline" data-timeline>
            <div class="sp-yt-timeline-dim-left" data-dim-left></div>
            <div class="sp-yt-timeline-dim-right" data-dim-right></div>
            <div class="sp-yt-timeline-range" data-range></div>
            <div class="sp-yt-timeline-playhead" data-playhead></div>
            <button type="button" class="sp-yt-handle" data-handle="start" aria-label="${escapeHtml(tr("inject.youtubeClip.trimStart"))}"></button>
            <button type="button" class="sp-yt-handle" data-handle="end" aria-label="${escapeHtml(tr("inject.youtubeClip.trimEnd"))}"></button>
          </div>

          <div class="sp-yt-progress-wrap" data-progress-wrap hidden>
            <div class="sp-yt-progress-row">
              <span data-progress-label></span>
              <button type="button" class="sp-yt-btn sp-yt-btn-cancel" data-cancel-export>${escapeHtml(tr("inject.youtubeClip.cancelExport"))}</button>
            </div>
            <div class="sp-yt-progress-track">
              <div class="sp-yt-progress-bar" data-progress-bar></div>
            </div>
          </div>

          <div class="sp-yt-modal-foot">
            <input id="sp-yt-clip-title-input" class="sp-yt-title-input" type="text" maxlength="140" aria-label="${escapeHtml(tr("inject.youtubeClip.titleLabel"))}" placeholder="${escapeHtml(tr("inject.youtubeClip.titlePlaceholder"))}" />
            <div class="sp-yt-foot-actions">
              <button type="button" class="sp-yt-btn sp-yt-btn-icon" data-copy-link title="${escapeHtml(tr("inject.youtubeClip.copyLink"))}" aria-label="${escapeHtml(tr("inject.youtubeClip.copyLink"))}">
                ${ICON_LINK}
              </button>
              <button type="button" class="sp-yt-btn sp-yt-btn-primary" data-download>
                ${ICON_DOWNLOAD}
                <span>${escapeHtml(tr("inject.youtubeClip.download"))}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    const preview = backdrop.querySelector(".sp-yt-preview-video");
    const titleInput = backdrop.querySelector("#sp-yt-clip-title-input");
    const timeline = backdrop.querySelector("[data-timeline]");
    const dimLeft = backdrop.querySelector("[data-dim-left]");
    const dimRight = backdrop.querySelector("[data-dim-right]");
    const rangeEl = backdrop.querySelector("[data-range]");
    const playheadEl = backdrop.querySelector("[data-playhead]");
    const handleStart = backdrop.querySelector('[data-handle="start"]');
    const handleEnd = backdrop.querySelector('[data-handle="end"]');
    const readoutStart = backdrop.querySelector('[data-readout="start"]');
    const readoutEnd = backdrop.querySelector('[data-readout="end"]');
    const readoutSpan = backdrop.querySelector('[data-readout="span"]');
    const presetButtons = Array.from(backdrop.querySelectorAll("[data-preset]"));
    const progressWrap = backdrop.querySelector("[data-progress-wrap]");
    const progressLabel = backdrop.querySelector("[data-progress-label]");
    const progressBar = backdrop.querySelector("[data-progress-bar]");
    const cancelExportBtn = backdrop.querySelector("[data-cancel-export]");
    const copyLinkBtn = backdrop.querySelector("[data-copy-link]");
    const downloadBtn = backdrop.querySelector("[data-download]");

    titleInput.value = clip.title || "";
    preview.src = blobUrl;

    function renderTrimUI() {
      const dur = Math.max(0.1, totalDuration);
      const startPct = (trim.start / dur) * 100;
      const endPct = (trim.end / dur) * 100;
      dimLeft.style.width = `${startPct}%`;
      dimRight.style.width = `${100 - endPct}%`;
      rangeEl.style.left = `${startPct}%`;
      rangeEl.style.width = `${Math.max(0, endPct - startPct)}%`;
      handleStart.style.left = `${startPct}%`;
      handleEnd.style.left = `${endPct}%`;
      readoutStart.textContent = CORE.formatClipTime(trim.start);
      readoutEnd.textContent = CORE.formatClipTime(trim.end);
      readoutSpan.textContent = CORE.formatClipTime(trim.span);
    }

    function updatePlayhead() {
      const dur = Math.max(0.1, totalDuration);
      const cur = Math.min(dur, Math.max(0, Number(preview.currentTime) || 0));
      playheadEl.style.left = `${(cur / dur) * 100}%`;
    }

    function applyDuration(nextDur) {
      if (!Number.isFinite(nextDur) || nextDur <= 0) return;
      totalDuration = nextDur;
      trim = CORE.clampTrimRange(0, totalDuration, totalDuration);
      renderTrimUI();
      updatePlayhead();
    }

    // Astuce Chrome pour résoudre duration === Infinity sur les Blobs MediaRecorder WebM.
    preview.addEventListener("loadedmetadata", () => {
      if (Number.isFinite(preview.duration) && preview.duration > 0) {
        applyDuration(preview.duration);
        preview.play().catch(() => {});
      } else {
        const onResolved = () => {
          preview.removeEventListener("timeupdate", onResolved);
          if (Number.isFinite(preview.duration) && preview.duration > 0) {
            applyDuration(preview.duration);
          }
          preview.currentTime = 0;
          preview.play().catch(() => {});
        };
        preview.addEventListener("timeupdate", onResolved);
        preview.currentTime = 1e7;
      }
    });

    preview.addEventListener("timeupdate", () => {
      if (preview.currentTime >= trim.end) {
        preview.currentTime = trim.start;
      } else if (preview.currentTime < trim.start - 0.15) {
        preview.currentTime = trim.start;
      }
      updatePlayhead();
    });

    // Interaction glisser-déposer sur la timeline et les deux poignées.
    function secondsFromClientX(clientX) {
      const rect = timeline.getBoundingClientRect();
      if (!rect.width) return 0;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return ratio * totalDuration;
    }

    function startDrag(mode, pointerEvent) {
      pointerEvent.preventDefault();
      pointerEvent.stopPropagation();
      presetButtons.forEach((b) => b.classList.remove("is-active"));

      const onMove = (moveEvent) => {
        const sec = secondsFromClientX(moveEvent.clientX);
        if (mode === "start") {
          const clampedStart = Math.min(sec, trim.end - CORE.MIN_CLIP_SECONDS);
          trim = CORE.clampTrimRange(clampedStart, trim.end, totalDuration);
          preview.currentTime = trim.start;
        } else if (mode === "end") {
          const clampedEnd = Math.max(sec, trim.start + CORE.MIN_CLIP_SECONDS);
          trim = CORE.clampTrimRange(trim.start, clampedEnd, totalDuration);
          preview.currentTime = Math.max(trim.start, trim.end - 0.5);
        } else {
          preview.currentTime = Math.min(trim.end, Math.max(trim.start, sec));
        }
        renderTrimUI();
        updatePlayhead();
      };

      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      onMove(pointerEvent);
    }

    handleStart.addEventListener("pointerdown", (e) => startDrag("start", e));
    handleEnd.addEventListener("pointerdown", (e) => startDrag("end", e));
    timeline.addEventListener("pointerdown", (e) => {
      if (e.target === handleStart || e.target === handleEnd) return;
      startDrag("seek", e);
    });

    // Raccourcis clavier sur les poignées (flèches gauche/droite par pas de 1s).
    for (const [el, which] of [[handleStart, "start"], [handleEnd, "end"]]) {
      el.addEventListener("keydown", (event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        event.stopPropagation();
        const delta = event.key === "ArrowRight" ? 1 : -1;
        if (which === "start") {
          trim = CORE.clampTrimRange(Math.min(trim.start + delta, trim.end - 1), trim.end, totalDuration);
          preview.currentTime = trim.start;
        } else {
          trim = CORE.clampTrimRange(trim.start, Math.max(trim.end + delta, trim.start + 1), totalDuration);
        }
        presetButtons.forEach((b) => b.classList.remove("is-active"));
        renderTrimUI();
        updatePlayhead();
      });
    }

    for (const presetBtn of presetButtons) {
      presetBtn.addEventListener("click", () => {
        const raw = presetBtn.dataset.preset;
        const sec = raw === "all" ? null : Number(raw);
        trim = CORE.presetTrailingRange(totalDuration, sec);
        presetButtons.forEach((b) => b.classList.toggle("is-active", b === presetBtn));
        preview.currentTime = trim.start;
        renderTrimUI();
        updatePlayhead();
      });
    }

    // Empêche YouTube d'intercepter les raccourcis clavier quand la modale est ouverte.
    const onModalKeydown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeModal();
        return;
      }
      if (backdrop.contains(event.target)) {
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onModalKeydown, true);

    copyLinkBtn.addEventListener("click", async () => {
      const ts = CORE.estimateClipTimestamp(clip.videoCurrentTime, totalDuration, trim.start);
      const url = CORE.buildYoutubeTimestampUrl(clip.videoId, ts);
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        showToast(tr("inject.youtubeClip.linkCopied"));
      } catch (_err) {
        showToast(url);
      }
    });

    cancelExportBtn.addEventListener("click", () => {
      if (exportRef.active) {
        exportRef.active.cancel();
        exportRef.active = null;
      }
      progressWrap.hidden = true;
      downloadBtn.disabled = false;
    });

    downloadBtn.addEventListener("click", async () => {
      if (exportRef.active) return;
      const clipTitle = titleInput.value.trim() || clip.title || "Clip YouTube";
      const ts = CORE.estimateClipTimestamp(clip.videoCurrentTime, totalDuration, trim.start);

      if (CORE.isFullClipRange(trim.start, trim.end, totalDuration)) {
        const fileName = CORE.buildClipFileName(clip.channel, clipTitle, clip.ext);
        triggerBlobDownload(clip.blob, fileName);
        saveYoutubeClipHistory({
          videoId: clip.videoId,
          title: clipTitle,
          channel: clip.channel,
          durationSec: totalDuration,
          timestampSec: ts,
        });
        showToast(tr("inject.youtubeClip.savedToast"));
        return;
      }

      downloadBtn.disabled = true;
      progressWrap.hidden = false;
      progressBar.style.width = "0%";
      progressLabel.textContent = tr("inject.youtubeClip.exporting", { percent: 0 });
      preview.pause();

      const task = trimBlobRange(blobUrl, trim.start, trim.end, clip.ext, (percent) => {
        progressBar.style.width = `${percent}%`;
        progressLabel.textContent = tr("inject.youtubeClip.exporting", { percent });
      });
      exportRef.active = task;

      try {
        const { blob: trimmedBlob, ext } = await task.promise;
        if (exportRef.active === task) exportRef.active = null;
        progressWrap.hidden = true;
        downloadBtn.disabled = false;

        const fileName = CORE.buildClipFileName(clip.channel, clipTitle, ext);
        triggerBlobDownload(trimmedBlob, fileName);
        saveYoutubeClipHistory({
          videoId: clip.videoId,
          title: clipTitle,
          channel: clip.channel,
          durationSec: trim.span,
          timestampSec: ts,
        });
        showToast(tr("inject.youtubeClip.savedToast"));
      } catch (err) {
        if (exportRef.active === task) exportRef.active = null;
        progressWrap.hidden = true;
        downloadBtn.disabled = false;
        if (err?.message !== "aborted") {
          showToast(tr("inject.youtubeClip.errorExport"), true);
        }
      }
    });

    function closeModal() {
      if (exportRef.active) {
        exportRef.active.cancel();
        exportRef.active = null;
      }
      window.removeEventListener("keydown", onModalKeydown, true);
      preview.pause();
      preview.removeAttribute("src");
      preview.load();
      URL.revokeObjectURL(blobUrl);
      backdrop.remove();
      if (mainVideo && !mainWasMuted) mainVideo.muted = false;
      activeModalCleanup = null;
    }

    activeModalCleanup = closeModal;
    backdrop.querySelector("[data-close]").addEventListener("click", closeModal);
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) closeModal();
    });

    host.appendChild(backdrop);
    renderTrimUI();
  }

  // Raccourci Alt+X comme sur Twitch pour cliper instantanément sur les lives et Premières YouTube.
  function onGlobalKeydown(event) {
    if (!state.enabled || !currentVideoId() || !isLiveOrPremiere()) return;
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (String(event.key || "").toLowerCase() !== "x") return;

    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT")
    ) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    triggerInstantClip();
  }

  function startLoops() {
    ensurePlayerButton();
    if (ensureTimer == null) {
      ensureTimer = window.setInterval(ensurePlayerButton, ENSURE_MS);
    }
    if (bufferTimer == null) {
      bufferTimer = window.setInterval(tickBuffer, BUFFER_TICK_MS);
    }
  }

  function stopLoops() {
    if (ensureTimer != null) {
      clearInterval(ensureTimer);
      ensureTimer = null;
    }
    if (bufferTimer != null) {
      clearInterval(bufferTimer);
      bufferTimer = null;
    }
    if (manualRec) stopManualRecording(true);
    clearBufferSlots();
    document.getElementById(BTN_ID)?.remove();
    document.getElementById(REC_BTN_ID)?.remove();
    closeContextMenu();
  }

  function applyStorage(prefs, storedBufferSec) {
    state.enabled = prefs?.enableYoutubeClip !== false;
    state.lang = prefs?.language || "";
    if (storedBufferSec != null) {
      state.bufferSeconds = CORE.normalizeBufferSeconds(storedBufferSec);
    }
    if (state.enabled) {
      startLoops();
    } else {
      stopLoops();
    }
  }

  function loadStorage() {
    chrome.storage.local.get([PREFERENCES_KEY, BUFFER_STORAGE_KEY], (result) => {
      if (chrome.runtime?.lastError) return;
      applyStorage(result?.[PREFERENCES_KEY], result?.[BUFFER_STORAGE_KEY]);
    });
  }

  function onNavigate() {
    const nextVid = currentVideoId();
    if (nextVid !== state.videoId) {
      state.videoId = nextVid;
      state.drmBlockedVideoId = null;
      if (manualRec) stopManualRecording(true);
      clearBufferSlots();
    }
    if (state.enabled) ensurePlayerButton();
  }

  window.addEventListener("yt-navigate-finish", onNavigate);
  window.addEventListener("popstate", onNavigate);
  window.addEventListener("keydown", onGlobalKeydown);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (bufferSlots.length) clearBufferSlots();
    } else if (state.enabled && state.bufferEnabled && !manualRec) {
      tickBuffer();
    }
  });
  window.addEventListener("beforeunload", () => {
    if (manualRec) stopManualRecording(true);
    clearBufferSlots();
  });

  try {
    loadStorage();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && (changes[PREFERENCES_KEY] || changes[BUFFER_STORAGE_KEY])) {
        loadStorage();
      }
    });
  } catch (err) {
    console.warn("StreamPulse YouTube Clipper init failed", err);
  }
})();
