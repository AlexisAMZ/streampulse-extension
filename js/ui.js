import { t, getCurrentLanguage, resolveLocale } from "./i18n.js";
import {
  DEFAULT_PLATFORM,
  getPlatformDefinition,
  getPlatformIcon,
  getPlatformLabelKey,
  platformSupportsLiveStatus,
  formatHandleForDisplay,
  buildProfileUrl,
} from "./platforms.js";

// Popup rendering: the featured live on stage, the live strip tiles and the
// rows of the "all channels" sheet. popup.js owns state and storage.

const THUMB_CACHE_MAX = 50;
// Le CDN de Twitch sert en HTTP/2 : 6 aperçus en parallèle restent légers.
const MAX_THUMB_CONCURRENCY = 6;
const FALLBACK_ICON = "images/photos/48px.png";

const STROKE = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const ICONS = {
  bell: `<svg ${STROKE}><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>`,
  game: `<svg ${STROKE}><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 12h4M8 10v4"/><path d="M15 13h.01M18 11h.01"/></svg>`,
  title: `<svg ${STROKE}><path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/></svg>`,
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.5 2.9 6.2 6.6.7-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.7z"/></svg>',
  open: `<svg ${STROKE}><path d="M7 17 17 7"/><path d="M9 7h8v8"/></svg>`,
  trash: `<svg ${STROKE}><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4h8v2"/></svg>`,
  grip: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
  list: `<svg ${STROKE}><path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/></svg>`,
  plus: `<svg ${STROKE}><path d="M12 5v14M5 12h14"/></svg>`,
  link: `<svg ${STROKE}><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>`,
};

const ALERTS = [
  { key: "notificationsEnabled", icon: "bell", label: "popup.osd.alertLive", hint: "popup.card.notificationsToggle", callback: "onToggleNotify" },
  { key: "gameNotificationsEnabled", icon: "game", label: "popup.osd.alertCategory", hint: "popup.card.gameNotificationsToggle", callback: "onToggleGameNotify" },
  { key: "titleNotificationsEnabled", icon: "title", label: "popup.osd.alertTitle", hint: "popup.card.titleNotificationsToggle", callback: "onToggleTitleNotify" },
];

function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

// Texte tronqué par ellipse : le title rend la version complète au survol.
function withTitle(node) {
  node.title = node.textContent;
  return node;
}

function button(className, { label = "", icon = "", text = "" } = {}) {
  const node = el("button", className);
  node.type = "button";
  if (icon) node.innerHTML = ICONS[icon];
  if (text) node.append(document.createTextNode(text));
  if (label) {
    node.setAttribute("aria-label", label);
    node.title = label;
  }
  return node;
}

function getPlatformLabel(platform) {
  return t(getPlatformLabelKey(platform));
}

function currentLocale() {
  return resolveLocale(getCurrentLanguage());
}

export function formatNumber(value) {
  try {
    return new Intl.NumberFormat(currentLocale()).format(value);
  } catch {
    return String(value);
  }
}

function formatCompactNumber(value) {
  try {
    return new Intl.NumberFormat(currentLocale(), { notation: "compact", maximumFractionDigits: 1 }).format(value);
  } catch {
    return String(value);
  }
}

function formatMinutes(totalMinutes) {
  const minutes = Math.max(0, Math.floor(totalMinutes));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours > 0) return t("popup.osd.durationHM", { h: hours, m: String(rest).padStart(2, "0") });
  return t("popup.osd.durationM", { m: rest });
}

function minutesSince(isoDate) {
  const start = Date.parse(isoDate);
  if (!Number.isFinite(start)) return null;
  const minutes = (Date.now() - start) / 60000;
  return minutes >= 0 ? minutes : null;
}

function getDisplayLabel(streamer) {
  const platformId = streamer.platform || DEFAULT_PLATFORM;
  return streamer.displayName || formatHandleForDisplay(platformId, streamer.handle || streamer.twitch);
}

function getStreamerUrl(streamer) {
  const platformId = streamer.platform || DEFAULT_PLATFORM;
  return buildProfileUrl(platformId, streamer.handle || streamer.twitch || streamer.id);
}

function getLiveState(streamer, status) {
  const active = status?.active || { isLive: false };
  const platformId = streamer.platform || DEFAULT_PLATFORM;
  const supported = platformSupportsLiveStatus(platformId) && active.supportsLiveStatus !== false;
  const viewers = Number.isFinite(active.viewers) ? active.viewers : status?.viewers;
  return {
    active,
    platformId,
    supported,
    isLive: supported && Boolean(active.isLive),
    viewers: Number.isFinite(viewers) ? viewers : null,
  };
}

function platformIcon(platformId) {
  return `../${getPlatformDefinition(platformId).icon || FALLBACK_ICON}`;
}

/**
 * Version pré-floutée d'un avatar pour la bannière : dessinée une fois dans un
 * canvas ~5× plus petit avec blur(5.6px) + saturate(1.3) + zoom 1.2 (l'équivalent
 * exact de blur(28px) en espace 780×300), puis servie en image statique. Le rendu
 * est identique mais la peinture au repos ne coûte plus un filtre live.
 * Repli transparent sur l'URL d'origine si le canvas est teinté (CORS) ou en erreur.
 */
function preblurAvatar(url, image) {
  const source = new Image();
  source.crossOrigin = "anonymous";
  source.onload = () => {
    try {
      const W = 156;
      const H = 60;
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext("2d");
      ctx.filter = "blur(5.6px) saturate(1.3)";
      const scale = Math.max(W / source.naturalWidth, H / source.naturalHeight) * 1.2;
      const w = source.naturalWidth * scale;
      const h = source.naturalHeight * scale;
      ctx.drawImage(source, (W - w) / 2, (H - h) / 2, w, h);
      image.src = canvas.toDataURL();
      image.classList.add("sp-preblurred");
    } catch {
      image.src = url;
    }
  };
  source.onerror = () => {
    // URL morte : on masque l'image pour laisser le fond dégradé de la scène.
    image.style.display = "none";
  };
  source.src = url;
}

function avatarImage(className, streamer, platformId) {
  const img = el("img", className);
  const fallback = platformIcon(platformId);
  img.alt = "";
  img.decoding = "async";
  img.src = streamer.avatarUrl || fallback;
  img.onerror = function onAvatarError() {
    this.onerror = null;
    this.src = fallback;
  };
  return img;
}

// --- Thumbnail cache (survives popup close/reopen, LRU-bounded) ---
const thumbCache = new Map();
let thumbCacheLoaded = false;
let thumbCacheLoading = null;
let thumbSaveTimer = null;

function rememberThumb(key, url) {
  if (thumbCache.has(key)) thumbCache.delete(key);
  thumbCache.set(key, url);
  if (thumbCache.size > THUMB_CACHE_MAX) thumbCache.delete(thumbCache.keys().next().value);
}

async function readThumbCache() {
  try {
    const data = await chrome.storage.local.get("streampulse:thumbCache");
    for (const [key, url] of Object.entries(data["streampulse:thumbCache"] || {})) rememberThumb(key, url);
  } catch {
    // A missing cache only costs one network fetch.
  }
  thumbCacheLoaded = true;
}

function loadThumbCache() {
  if (thumbCacheLoaded) return Promise.resolve();
  thumbCacheLoading ||= readThumbCache().finally(() => {
    thumbCacheLoading = null;
  });
  return thumbCacheLoading;
}

function setCachedThumb(key, url) {
  if (url) rememberThumb(key, url);
  else thumbCache.delete(key);
  clearTimeout(thumbSaveTimer);
  thumbSaveTimer = setTimeout(() => {
    chrome.storage.local.set({ "streampulse:thumbCache": Object.fromEntries(thumbCache) }).catch(() => {});
  }, 1000);
}

loadThumbCache();

let activeThumbLoads = 0;
const thumbQueue = [];
// Aperçus déjà chargés pendant cette ouverture : la scène les réutilise tout de suite
// au lieu d'attendre derrière la file des cartes, puis passe à la grande version.
const readyThumbs = new Map();

function drainThumbQueue() {
  while (activeThumbLoads < MAX_THUMB_CONCURRENCY && thumbQueue.length > 0) {
    const job = thumbQueue.shift();
    activeThumbLoads++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      activeThumbLoads--;
      drainThumbQueue();
    };
    try {
      job(release);
    } catch {
      release();
    }
  }
}

function probeImage(url, onOk, onFail, { priority = false } = {}) {
  // La scène ne fait jamais la queue : elle passe devant les cartes de la bande.
  if (priority) {
    const probe = new Image();
    probe.onload = () => (probe.naturalWidth < 100 ? onFail() : onOk());
    probe.onerror = onFail;
    probe.src = url;
    return;
  }
  thumbQueue.push((release) => {
    const probe = new Image();
    probe.onload = () => {
      release();
      if (probe.naturalWidth < 100) onFail();
      else onOk();
    };
    probe.onerror = () => {
      release();
      onFail();
    };
    probe.src = url;
  });
  drainThumbQueue();
}

function loadThumbnail(streamer, active, image, width, height, onFail, { priority = false } = {}) {
  const candidates = (active.thumbnailCandidates || [active.thumbnailUrl])
    .filter(Boolean)
    .map((url) => url.replace("{width}", String(width)).replace("{height}", String(height)));
  if (candidates.length === 0) {
    onFail?.();
    return;
  }

  const apply = (url) => {
    readyThumbs.set(streamer.id, url);
    if (!image.isConnected) return;
    if (image.getAttribute("src") !== url) image.src = url;
    image.hidden = false;
  };
  // Aperçu déjà chargé pendant cette ouverture (ou gardé de la dernière) :
  // affiché aussitôt, sans attendre la file ; la vérification le remplace
  // ensuite par la bonne taille, ou le retire s'il est périmé.
  const showInstant = () => {
    const instant = readyThumbs.get(streamer.id) || thumbCache.get(streamer.id);
    if (!instant || !image.hidden) return;
    image.addEventListener("error", () => { image.hidden = true; }, { once: true });
    image.src = instant;
    image.hidden = false;
  };
  showInstant();
  // Premier rendu plus rapide que la lecture du cache : on réessaie dès qu'il est lu.
  if (!thumbCacheLoaded) loadThumbCache().then(showInstant);
  let index = 0;
  const tryNext = () => {
    if (index >= candidates.length) {
      setCachedThumb(streamer.id, null);
      onFail?.();
      return;
    }
    const url = candidates[index++];
    probeImage(url, () => {
      apply(url);
      setCachedThumb(streamer.id, url);
    }, tryNext, { priority });
  };

  const cached = thumbCache.get(streamer.id);
  if (cached) {
    probeImage(cached, () => apply(cached), () => {
      setCachedThumb(streamer.id, null);
      tryNext();
    }, { priority });
  } else {
    tryNext();
  }
}

// --- Alerts ---
function alertToggle(className, streamer, alert, callbacks, withLabel) {
  const enabled = streamer[alert.key] !== false;
  const node = button(className, { icon: alert.icon, label: t(alert.hint) });
  // Libellé dans un span : la popup étroite le masque et garde l'icône (css/popup-resize.css).
  if (withLabel) node.append(el("span", "alert-label", t(alert.label)));
  node.setAttribute("aria-pressed", String(enabled));
  node.addEventListener("click", async () => {
    const next = node.getAttribute("aria-pressed") !== "true";
    if (await callbacks[alert.callback](streamer.id, next)) {
      node.setAttribute("aria-pressed", String(next));
    }
  });
  return node;
}

// --- Lecteur live muet sur la scène (Kick et YouTube) : embed plein cadre
// --- dès l'affichage du streamer. Kick ne fournit plus de capture
// --- exploitable et YouTube ne rafraîchit pas sa vignette : l'iframe est le
// --- seul aperçu réellement « en direct ».
const STAGE_VIDEO_DELAY_MS = 350;

function mountStageVideo(stage, media, frameSrc, frameLabel, onOpen) {
  const wrap = el("div", "hover-player-wrap");
  const frame = document.createElement("iframe");
  frame.allow = "autoplay; encrypted-media; picture-in-picture";
  frame.setAttribute("scrolling", "no");
  // Muet : la popup ne doit jamais émettre de son. Le lecteur n'est branché
  // qu'après le premier affichage : l'embed (processus séparé, flux vidéo)
  // faisait saccader l'ouverture quand il démarrait en même temps que la popup.
  requestAnimationFrame(() => setTimeout(() => {
    if (frame.isConnected) frame.src = frameSrc;
  }, STAGE_VIDEO_DELAY_MS));
  frame.title = t("popup.labels.previewAltLive", { name: frameLabel });
  // Les iframes avalent les clics : une couche transparente garde le clic
  // « Regarder » qui ouvre le stream.
  const overlay = el("div", "embed-click-overlay");
  overlay.addEventListener("click", onOpen);
  wrap.append(frame, overlay);
  media.appendChild(wrap);
  stage.classList.add("is-playing");
}

function stopStageVideo(stage, media) {
  stage._videoFor = null;
  media?.querySelectorAll(".hover-player-wrap").forEach((wrap) => {
    const frame = wrap.querySelector("iframe");
    if (frame) frame.src = "about:blank";
    wrap.remove();
  });
  stage.classList.remove("is-playing");
}

// --- Stage ---
export function renderStage(stage, media, feature, streamer, status, options, callbacks) {
  const { active, platformId, viewers } = getLiveState(streamer, status);
  const label = getDisplayLabel(streamer);
  const platformLabel = getPlatformLabel(platformId);
  const open = () => callbacks.onOpen(getStreamerUrl(streamer));
  // Un rafraîchissement de statuts re-rend toute la scène : on ne reset le
  // média (et donc un survol/une vidéo en cours) que si le streamer a changé.
  const isSameStage = stage._videoFor === streamer.id;
  if (!isSameStage) {
    stopStageVideo(stage, media);
    stage._videoFor = streamer.id;
  }
  stage.dataset.state = "live";

  if (!isSameStage) {
    const image = el("img", "stage-image");
    image.alt = t("popup.labels.previewAltLive", { name: label });
    image.hidden = true;
    media.replaceChildren(image);
    // Kick n'expose pas toujours de thumbnail : en cas d'échec, on retombe sur
    // l'avatar pré-flouté (même fond que les écrans vides) au lieu d'un aplat noir.
    // Un aperçu déjà chargé s'affiche aussitôt (loadThumbnail) ; la version
    // 960×540 le remplace quand elle est prête.
    loadThumbnail(streamer, active, image, 960, 540, () => {
      if (!image.isConnected || !streamer.avatarUrl) return;
      image.classList.add("is-avatar");
      image.alt = "";
      preblurAvatar(streamer.avatarUrl, image);
      image.hidden = false;
    }, { priority: true });
    // Kick n'expose plus de thumbnail exploitable : lecteur live muet monté
    // directement, plein cadre, sans attendre de survol. Twitch garde sa
    // capture (disponible publiquement). YouTube reste sur vignette : son
    // lecteur refuse de se charger depuis une page d'extension (erreur 153,
    // origine non web) — mais la vignette d'un stream est rafraîchie côté
    // YouTube, donc le cache-buster du background la rend quasi live.
    if (platformId === "kick" && streamer.handle) {
      mountStageVideo(
        stage,
        media,
        `https://player.kick.com/${encodeURIComponent(streamer.handle)}?muted=true`,
        label,
        open
      );
    }
  }

  const pills = el("div", "feature-pills");
  // The time on air rides inside the live pill so the row never wraps.
  const onAir = minutesSince(active.startedAt);
  const liveText = onAir !== null ? `${t("popup.osd.onAirChip")} · ${formatMinutes(onAir)}` : t("popup.osd.onAirChip");
  const live = el("span", "pill pill-live");
  live.append(el("i"), document.createTextNode(liveText));
  pills.append(live);
  if (viewers !== null) {
    const chip = el("span", "pill pill-dark");
    chip.title = t("popup.labels.viewers", { count: formatNumber(viewers) });
    chip.append(el("i"), document.createTextNode(t("popup.labels.viewers", { count: formatCompactNumber(viewers) })));
    pills.append(chip);
  }

  const text = el("div", "feature-text");
  text.append(
    pills,
    el("p", "feature-name", label),
    withTitle(el("p", "feature-sub", [active.title || t("popup.card.defaultLiveTitle"), active.game, platformLabel].filter(Boolean).join(" · "))),
  );

  const alerts = el("div", "feature-alerts");
  alerts.setAttribute("role", "group");
  alerts.setAttribute("aria-label", t("popup.osd.alerts"));
  ALERTS.forEach((alert) => alerts.append(alertToggle("alert-toggle", streamer, alert, callbacks, true)));

  const watch = button("watch-button", { icon: "play", text: t("popup.osd.watch") });
  watch.addEventListener("click", open);

  // Relier à son compte d'une autre plateforme : l'icône seule, nommée par son
  // infobulle ; allumée quand le lien existe déjà.
  const linked = Boolean(options?.linkedGroup);
  const link = button("link-button", { icon: "link", label: t(linked ? "popup.linkPicker.buttonLinked" : "popup.linkPicker.button") });
  link.setAttribute("aria-pressed", String(linked));
  link.setAttribute("aria-haspopup", "dialog");
  link.addEventListener("click", () => callbacks.onLink?.(streamer));

  feature.replaceChildren(el("div", "feature"));
  feature.firstChild.append(avatarImage(`feature-avatar ring-${platformId}`, streamer, platformId), text, alerts, ...(callbacks.onLink ? [link] : []), watch);
}

export function renderStageEmpty(stage, media, feature, { kind, offlineCount, avatarUrl, onOpenSheet, onAddStreamer }) {
  stopStageVideo(stage, media);
  stage.dataset.state = kind;
  if (avatarUrl) {
    const image = el("img", "stage-image is-avatar");
    image.alt = "";
    // Le blur 28px efface tout détail : on pré-floute dans un canvas réduit
    // (rendu identique, peinture statique au repos au lieu d'un filtre live).
    preblurAvatar(avatarUrl, image);
    media.replaceChildren(image);
  } else {
    media.replaceChildren();
  }

  const box = el("div", "stage-empty");
  if (kind === "empty") {
    box.append(el("p", "stage-empty-title", t("popup.cplus.emptyTitle")), el("p", "stage-empty-body", t("popup.cplus.emptyBody")));
    // Premier contact : le CTA mène au geste qui crée la valeur (suivre un
    // streamer), au lieu de laisser l'utilisateur chercher le champ tout bas.
    const add = button("button", { icon: "plus", text: t("popup.cplus.emptyCta") });
    add.addEventListener("click", onAddStreamer);
    box.append(add);
  } else {
    box.append(
      el("p", "stage-empty-title", t("popup.cplus.nobodyTitle")),
      el("p", "stage-empty-body", t("popup.cplus.nobodyBody", { count: offlineCount })),
    );
    const all = button("button", { icon: "list", text: t("popup.cplus.seeAll") });
    all.addEventListener("click", onOpenSheet);
    box.append(all);
  }
  feature.replaceChildren(box);
}

// --- Live strip ---
export function createMiniCard(streamer, status, { selected, pinned }, callbacks) {
  const { active, platformId, viewers } = getLiveState(streamer, status);
  const label = getDisplayLabel(streamer);
  const item = el("li", "mini");
  item.dataset.id = streamer.id;
  item.classList.toggle("is-selected", selected);
  item.classList.toggle("is-pinned", pinned);

  const hit = button("mini-hit", { label: t("popup.osd.rowLive", { name: label, platform: getPlatformLabel(platformId), game: active.game || "" }) });
  hit.removeAttribute("title");
  hit.setAttribute("aria-pressed", String(selected));
  hit.dataset.key = `mini:${streamer.id}`;
  const image = el("img", "mini-image");
  image.alt = "";
  image.hidden = true;
  hit.append(image);
  loadThumbnail(streamer, active, image, 440, 248);
  if (viewers !== null) {
    const chip = el("span", "pill pill-dark mini-viewers");
    chip.append(el("i"), document.createTextNode(formatCompactNumber(viewers)));
    hit.append(chip);
  }
  const who = el("span", "mini-who");
  const text = el("span", "mini-text");
  text.append(el("span", "mini-name", label), el("span", "mini-game", active.game || getPlatformLabel(platformId)));
  // L'anneau coloré seul ne suffit pas à dire la plateforme : petit logo en plus.
  const avatarWrap = el("span", "mini-avatar-wrap");
  const logo = el("img", "mini-platform");
  logo.src = platformIcon(platformId);
  logo.alt = "";
  avatarWrap.append(avatarImage(`mini-avatar ring-${platformId}`, streamer, platformId), logo);
  who.append(avatarWrap, text);
  hit.append(who);
  hit.addEventListener("click", () => callbacks.onSelect(streamer.id));

  const pinLabel = t(pinned ? "popup.cplus.unpin" : "popup.cplus.pin", { name: label });
  const pin = button("mini-pin", { icon: "star", label: pinLabel });
  pin.setAttribute("aria-pressed", String(pinned));
  pin.dataset.key = `pin:${streamer.id}`;
  pin.addEventListener("click", () => callbacks.onTogglePin(streamer.id));

  // Suppression directe depuis le tableau de bord, avec confirmation inline
  // (même libellé que la corbeille de la liste complète).
  const remove = button("mini-pin mini-remove", { icon: "trash", label: t("popup.cplus.remove", { name: label }) });
  remove.dataset.key = `remove:${streamer.id}`;
  const confirmBox = el("span", "mini-confirm");
  confirmBox.setAttribute("role", "alertdialog");
  confirmBox.setAttribute("aria-label", t("popup.osd.confirmRemove", { name: label }));
  const cancelRemove = button("button button-ghost", { text: t("popup.osd.cancel") });
  const confirmRemove = button("button button-danger", { text: t("popup.osd.remove") });
  confirmBox.append(el("span", "mini-confirm-text", t("popup.osd.confirmRemove", { name: label })), cancelRemove, confirmRemove);
  confirmBox.hidden = true;
  const closeConfirm = () => {
    confirmBox.hidden = true;
    hit.disabled = false;
    remove.focus();
  };
  remove.addEventListener("click", () => {
    confirmBox.hidden = false;
    hit.disabled = true;
    cancelRemove.focus();
  });
  cancelRemove.addEventListener("click", closeConfirm);
  confirmRemove.addEventListener("click", () => callbacks.onRemove(streamer.id, label));
  confirmBox.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeConfirm();
    }
  });

  item.append(hit, pin, remove, confirmBox);
  return item;
}

export function createAllChannelsTile(offlineStreamers, offlineCount, onOpen) {
  const item = el("li", "mini mini-all");
  const hit = button("mini-hit");
  const stack = el("span", "avatar-stack");
  offlineStreamers.forEach((streamer) => stack.append(avatarImage("", streamer, streamer.platform || DEFAULT_PLATFORM)));
  const text = el("span", "");
  text.append(
    el("span", "mini-all-title", offlineCount > 0 ? t("popup.cplus.offlineTile", { count: offlineCount }) : t("popup.cplus.allChannels")),
    el("span", "mini-all-action", `${t("popup.cplus.seeAll")} ›`),
  );
  hit.append(stack, text);
  hit.addEventListener("click", onOpen);
  item.append(hit);
  return item;
}

// --- All channels sheet ---
function highlight(target, text, query) {
  const index = query ? text.toLowerCase().indexOf(query) : -1;
  if (index < 0) {
    target.textContent = text;
    return;
  }
  target.append(
    document.createTextNode(text.slice(0, index)),
    el("mark", "", text.slice(index, index + query.length)),
    document.createTextNode(text.slice(index + query.length)),
  );
}

function rowMeta(active, supported, isLive, viewers, platformLabel) {
  if (!supported) return t("popup.card.statusUnsupported", { platform: platformLabel });
  if (isLive) {
    const audience = viewers !== null ? t("popup.labels.viewers", { count: formatNumber(viewers) }) : "";
    return [active.game, audience, platformLabel].filter(Boolean).join(" · ");
  }
  const lastGame = active.lastGame || active.game;
  return [lastGame ? t("popup.osd.lastCategory", { game: lastGame }) : "", platformLabel].filter(Boolean).join(" · ");
}

function groupSelect(streamer, label, groups, groupId, onSetGroup) {
  const select = el("select", "settings-select row-group");
  select.setAttribute("aria-label", t("popup.cplus.groupLabel", { name: label }));
  const none = el("option", "", t("popup.cplus.noGroup"));
  none.value = "";
  select.append(none);
  groups.forEach((group) => {
    const option = el("option", "", group.name);
    option.value = group.id;
    select.append(option);
  });
  select.value = groupId;
  select.addEventListener("change", () => onSetGroup(streamer.id, select.value));
  return select;
}

export function createChannelRow(streamer, status, options, callbacks) {
  const { query, pinned, groups, groupId, index, draggable } = options;
  const { active, platformId, supported, isLive, viewers } = getLiveState(streamer, status);
  const members = Array.isArray(options.members) && options.members.length > 1 ? options.members : [];
  const label = members.length && options.linkedName ? options.linkedName : getDisplayLabel(streamer);
  const platformLabel = getPlatformLabel(platformId);

  const row = el("li", `channel-row ${isLive ? "live" : "offline"}`);
  row.dataset.id = streamer.id;
  row.dataset.index = String(index);
  if (draggable) {
    row.draggable = true;
    const grip = el("span", "row-grip");
    grip.innerHTML = ICONS.grip;
    grip.title = t("popup.cplus.drag", { name: label });
    row.append(grip);
  }

  const main = el(isLive ? "button" : "span", "row-main");
  if (isLive) {
    main.type = "button";
    main.title = t("popup.cplus.feature", { name: label });
    main.addEventListener("click", () => callbacks.onFeature(streamer.id));
  }
  const name = el("span", "row-name");
  highlight(name, label, query);
  main.append(name, withTitle(el("span", "row-meta", rowMeta(active, supported, isLive, viewers, platformLabel))));

  const state = el("span", `row-state${isLive ? " is-live" : ""}`);
  state.append(el("i"), document.createTextNode(t(isLive ? "popup.cplus.stateLive" : "popup.cplus.stateOffline")));

  const actions = el("span", "row-actions");
  const pin = button("row-icon pin", { icon: "star", label: t(pinned ? "popup.cplus.unpin" : "popup.cplus.pin", { name: label }) });
  pin.setAttribute("aria-pressed", String(pinned));
  if (draggable) {
    // aria-keyshortcuts doit être sur un élément focusable pour être exposé ;
    // l'étoile est le premier bouton focusable de la ligne.
    pin.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
  }
  pin.addEventListener("click", () => callbacks.onTogglePin(streamer.id));
  actions.append(pin);
  ALERTS.forEach((alert) => actions.append(alertToggle("row-icon", streamer, alert, callbacks, false)));
  if (groups.length) actions.append(groupSelect(streamer, label, groups, groupId, callbacks.onSetGroup));
  const open = button("row-icon", { icon: "open", label: t("popup.cplus.open", { name: label }) });
  open.addEventListener("click", () => callbacks.onOpen(getStreamerUrl(streamer)));
  if (callbacks.onLink) {
    const link = button("row-icon link", { icon: "link", label: t(options.linked ? "popup.linkPicker.buttonLinked" : "popup.linkPicker.button") });
    link.setAttribute("aria-pressed", String(Boolean(options.linked)));
    link.setAttribute("aria-haspopup", "dialog");
    link.addEventListener("click", () => callbacks.onLink(streamer));
    actions.append(link);
  }
  const remove = button("row-icon remove", { icon: "trash", label: t("popup.cplus.remove", { name: label }) });
  actions.append(open, remove);

  const confirm = el("span", "row-confirm");
  confirm.hidden = true;
  confirm.setAttribute("role", "alertdialog");
  const confirmText = members.length ? t("popup.osd.confirmRemoveLinked", { name: label }) : t("popup.osd.confirmRemove", { name: label });
  confirm.setAttribute("aria-label", confirmText);
  const cancel = button("button button-ghost", { text: t("popup.osd.cancel") });
  confirm.append(el("p", "", confirmText), cancel);
  // Compte relié : on choisit la plateforme à retirer (ou les deux) ; l'autre reste en place.
  const removals = members.length
    ? [
      ...members.map((member) => ({
        text: t("popup.osd.removeAccount", { platform: getPlatformLabel(member.platform || DEFAULT_PLATFORM) }),
        ids: [member.id],
      })),
      { text: t("popup.osd.removeBoth"), ids: members.map((member) => member.id) },
    ]
    : [{ text: t("popup.osd.remove"), ids: [streamer.id] }];
  const removeButtons = removals.map(({ text, ids }) => {
    const choice = button("button button-danger", { text });
    choice.addEventListener("click", async () => {
      for (const id of ids) await callbacks.onRemove(id, label);
    });
    return choice;
  });
  confirm.append(...removeButtons);

  remove.addEventListener("click", () => {
    actions.hidden = true;
    state.hidden = true;
    confirm.hidden = false;
    cancel.focus();
  });
  const closeConfirm = () => {
    confirm.hidden = true;
    actions.hidden = false;
    state.hidden = false;
    remove.focus();
  };
  cancel.addEventListener("click", closeConfirm);
  confirm.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeConfirm();
    }
  });

  if (members.length) {
    const platforms = el("span", "row-platforms");
    members.forEach((member) => {
      const memberLive = member.id === streamer.id ? isLive : Boolean(options.liveIds?.has(member.id));
      const platformName = getPlatformLabel(member.platform || DEFAULT_PLATFORM);
      const chip = el("button", `row-platform plat-${member.platform || DEFAULT_PLATFORM}${memberLive ? " is-live" : ""}`);
      chip.type = "button";
      const logo = el("img");
      logo.alt = "";
      logo.src = chrome.runtime.getURL(getPlatformIcon(member.platform || DEFAULT_PLATFORM));
      chip.append(logo);
      chip.title = t("popup.cplus.open", { name: `${label} · ${platformName}` });
      chip.setAttribute("aria-label", chip.title);
      chip.addEventListener("click", () => callbacks.onOpen(getStreamerUrl(member)));
      platforms.append(chip);
    });
    row.append(avatarImage(`row-avatar${isLive ? ` ring-${platformId}` : ""}`, streamer, platformId), main, platforms, state, actions, confirm);
    return row;
  }

  row.append(avatarImage(`row-avatar${isLive ? ` ring-${platformId}` : ""}`, streamer, platformId), main, state, actions, confirm);
  return row;
}
