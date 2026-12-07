// Fonctions pures pour la capture et la découpe de clips sur YouTube (lives et vidéos).
// Chargé avant js/youtubeClipper.js (content script classique) et testé par
// tests/youtube-clip-core.test.mjs.
(function (root) {
  "use strict";

  const DEFAULT_BUFFER_SECONDS = 60;
  const BUFFER_OPTIONS = Object.freeze([30, 60]);
  const MIN_CLIP_SECONDS = 1;
  const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;
  const FORBIDDEN_FILENAME_CHARS = '\\/:*?"<>|';

  const MIME_CANDIDATES = Object.freeze([
    { mimeType: 'video/mp4;codecs="avc1,mp4a.40.2"', ext: "mp4" },
    { mimeType: 'video/mp4;codecs="avc1,opus"', ext: "mp4" },
    { mimeType: "video/mp4;codecs=avc1", ext: "mp4" },
    { mimeType: "video/mp4;codecs=h264", ext: "mp4" },
    { mimeType: "video/mp4", ext: "mp4" },
    { mimeType: "video/webm;codecs=vp9,opus", ext: "webm" },
    { mimeType: "video/webm;codecs=vp8,opus", ext: "webm" },
    { mimeType: "video/webm;codecs=h264,opus", ext: "webm" },
    { mimeType: "video/webm;codecs=vp9", ext: "webm" },
    { mimeType: "video/webm;codecs=vp8", ext: "webm" },
    { mimeType: "video/webm", ext: "webm" },
  ]);

  /** Extrait l'identifiant vidéo YouTube depuis une URL watch, live, shorts, embed ou youtu.be. */
  function extractYoutubeVideoId(input) {
    if (typeof input !== "string") return null;
    const trimmed = input.trim();
    if (!trimmed) return null;

    try {
      const url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
      const host = url.hostname.toLowerCase();

      if (host === "youtu.be") {
        const seg = url.pathname.replace(/^\/+/, "").split("/")[0] || "";
        return VIDEO_ID_RE.test(seg) ? seg : null;
      }

      if (
        host === "www.youtube.com" ||
        host === "youtube.com" ||
        host === "m.youtube.com" ||
        host === "music.youtube.com"
      ) {
        const vParam = url.searchParams.get("v");
        if (vParam && VIDEO_ID_RE.test(vParam)) return vParam;

        const pathMatch = /^\/(?:live|shorts|embed)\/([A-Za-z0-9_-]{6,20})(?:\/|$)/.exec(url.pathname);
        if (pathMatch) return pathMatch[1];
      }
    } catch (_err) {
      return null;
    }

    return null;
  }

  /** Construit l'URL YouTube canonique avec horodatage optionnel (&t=XXs). */
  function buildYoutubeTimestampUrl(videoId, startSeconds) {
    if (typeof videoId !== "string" || !VIDEO_ID_RE.test(videoId)) return null;
    const url = new URL("https://www.youtube.com/watch");
    url.searchParams.set("v", videoId);
    const sec = Math.floor(Number(startSeconds));
    if (Number.isFinite(sec) && sec > 0) {
      url.searchParams.set("t", `${sec}s`);
    }
    return url.toString();
  }

  /** Vignette publique HTTPS d'une vidéo ou d'un live YouTube. */
  function buildYoutubeThumbnailUrl(videoId) {
    if (typeof videoId !== "string" || !VIDEO_ID_RE.test(videoId)) return null;
    return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  }

  /** Normalise la durée du buffer rétroactif sur les valeurs autorisées (30 ou 60 s). */
  function normalizeBufferSeconds(value) {
    const num = Number(value);
    return BUFFER_OPTIONS.includes(num) ? num : DEFAULT_BUFFER_SECONDS;
  }

  /** Borne la plage [start, end] dans [0, duration] en préservant une durée minimale. */
  function clampTrimRange(start, end, duration, minSpan = MIN_CLIP_SECONDS) {
    const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
    if (safeDuration === 0) {
      return { start: 0, end: 0, span: 0 };
    }
    const effectiveMin = Math.min(Math.max(0.1, Number(minSpan) || MIN_CLIP_SECONDS), safeDuration);
    let s = Number.isFinite(start) ? Math.max(0, Math.min(start, safeDuration)) : 0;
    let e = Number.isFinite(end) ? Math.max(0, Math.min(end, safeDuration)) : safeDuration;

    if (e < s) {
      const tmp = s;
      s = e;
      e = tmp;
    }

    if (e - s < effectiveMin) {
      if (s + effectiveMin <= safeDuration) {
        e = s + effectiveMin;
      } else {
        e = safeDuration;
        s = Math.max(0, safeDuration - effectiveMin);
      }
    }

    const round1 = (v) => Math.round(v * 10) / 10;
    const rs = round1(s);
    const re = round1(e);
    return {
      start: rs,
      end: re,
      span: Math.max(0, round1(re - rs)),
    };
  }

  /** Calcule la fenêtre de découpe sur les N dernières secondes du clip (ou tout le clip). */
  function presetTrailingRange(duration, presetSeconds) {
    const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
    if (!safeDuration) return { start: 0, end: 0, span: 0 };
    if (!presetSeconds || presetSeconds >= safeDuration) {
      return clampTrimRange(0, safeDuration, safeDuration);
    }
    return clampTrimRange(safeDuration - presetSeconds, safeDuration, safeDuration);
  }

  /** Indique si la plage couvre la quasi-totalité du clip (téléchargement direct sans ré-encodage). */
  function isFullClipRange(start, end, duration, tolerance = 0.25) {
    if (!Number.isFinite(duration) || duration <= 0) return true;
    return start <= tolerance && end >= duration - tolerance;
  }

  /** Formate une durée en M:SS (ex: 0:08, 1:42). */
  function formatClipTime(seconds) {
    const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${mins}:${String(secs).padStart(2, "0")}`;
  }

  /**
   * Sélectionne le meilleur slot actif du double buffer ping-pong.
   * Chaque slot démarre avec son propre en-tête et keyframe : on choisit celui qui
   * possède des chunks et la durée la plus longue dans la fenêtre autorisée.
   */
  function pickBestRecorderSlot(slots, now) {
    if (!Array.isArray(slots) || !slots.length) return null;
    const current = Number.isFinite(now) ? now : Date.now();
    const candidates = slots.filter(
      (slot) => slot && slot.hasChunks && Number.isFinite(slot.startedAt) && current >= slot.startedAt
    );
    if (!candidates.length) return null;

    candidates.sort((a, b) => (current - b.startedAt) - (current - a.startedAt));
    return candidates[0];
  }

  /** Détermine les actions de rotation pour le double buffer ping-pong. */
  function evaluateBufferRotation(oldestStartedAt, slotCount, now, bufferSeconds) {
    const windowMs = normalizeBufferSeconds(bufferSeconds) * 1000;
    const halfMs = Math.floor(windowMs / 2);
    const elapsed = Math.max(0, (Number.isFinite(now) ? now : Date.now()) - oldestStartedAt);
    return {
      shouldSpawnOverlap: slotCount < 2 && elapsed >= halfMs,
      shouldRetireOldest: slotCount >= 2 && elapsed >= windowMs,
      readySeconds: Math.min(normalizeBufferSeconds(bufferSeconds), Math.floor(elapsed / 1000)),
    };
  }

  /** Choisit le meilleur format supporté par MediaRecorder (MP4 prioritaire, sinon WebM). */
  function pickSupportedMimeType(isSupportedFn) {
    const checker =
      typeof isSupportedFn === "function"
        ? isSupportedFn
        : (type) => {
            try {
              return typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type);
            } catch (_err) {
              return false;
            }
          };

    for (const candidate of MIME_CANDIDATES) {
      try {
        if (checker(candidate.mimeType)) return { ...candidate };
      } catch (_err) {
        // Candidat non supporté par ce moteur : on essaie le suivant.
      }
    }
    return { mimeType: "video/webm", ext: "webm" };
  }

  /** Construit un nom de fichier sûr pour le clip téléchargé. */
  function buildClipFileName(channel, title, ext = "mp4", date = new Date()) {
    const raw = [channel, title].filter((part) => typeof part === "string" && part.trim()).join(" - ");
    const cleaned = Array.from(raw, (char) =>
      char.charCodeAt(0) < 32 || FORBIDDEN_FILENAME_CHARS.includes(char) ? " " : char
    )
      .join("")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 96);

    const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
    const stamp = safeDate.toISOString().slice(0, 19).replace("T", "_").replace(/:/g, "-");
    const safeExt = ext === "webm" ? "webm" : "mp4";
    return `StreamPulse_${cleaned || "YouTubeClip"}_${stamp}.${safeExt}`;
  }

  /** Estime l'horodatage YouTube (&t=) correspondant au début de la découpe du clip. */
  function estimateClipTimestamp(videoCurrentTime, clipDuration, trimStart) {
    if (!Number.isFinite(videoCurrentTime) || videoCurrentTime <= 0) return 0;
    const dur = Number.isFinite(clipDuration) && clipDuration > 0 ? clipDuration : 0;
    const start = Number.isFinite(trimStart) && trimStart > 0 ? trimStart : 0;
    return Math.max(0, Math.floor(videoCurrentTime - dur + start));
  }

  /**
   * Détermine si la page YouTube en cours est un live actif ou une Première en direct.
   * Une rediffusion d'un ancien live (endDate présent, pas de badge live visible) renvoie false.
   */
  function isLiveOrPremiereContext(signals) {
    if (!signals || typeof signals !== "object") return false;
    if (typeof signals.pathname === "string" && /^\/live\/[A-Za-z0-9_-]{6,20}(?:\/|$)/.test(signals.pathname)) {
      return true;
    }
    if (signals.hasYtpLiveClass === true) return true;
    if (signals.liveBadgeVisible === true) return true;
    if (signals.premiereBadgeVisible === true) return true;
    if (signals.hasLiveBroadcastMeta === true && signals.hasEndDateMeta !== true) return true;
    return false;
  }

  root.StreamPulseYoutubeClipCore = Object.freeze({
    DEFAULT_BUFFER_SECONDS,
    BUFFER_OPTIONS,
    MIN_CLIP_SECONDS,
    extractYoutubeVideoId,
    buildYoutubeTimestampUrl,
    buildYoutubeThumbnailUrl,
    normalizeBufferSeconds,
    clampTrimRange,
    presetTrailingRange,
    isFullClipRange,
    formatClipTime,
    pickBestRecorderSlot,
    evaluateBufferRotation,
    pickSupportedMimeType,
    buildClipFileName,
    estimateClipTimestamp,
    isLiveOrPremiereContext,
  });
})(globalThis);
