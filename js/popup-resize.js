// Popup redimensionnable : poignée de coin, mémoire de la taille et fenêtre détachée.
//
// La taille est appliquée avant le premier rendu par js/popup-size-boot.js ;
// ce module ne fait que la changer (poignée, clavier, double-clic) et ouvrir
// la popup dans sa propre fenêtre, qu'on agrandit sans le plafond 800 × 600.

import "./popup-size-boot.js";
import { t, onLanguageChange } from "./i18n.js";

const SIZE = globalThis.StreamPulsePopupSize;
// Côté de la fenêtre que le navigateur garde fixe quand la popup s'élargit.
// Chrome et Edge alignent la popup sur le bord droit de l'icône : elle grandit
// vers la gauche, la poignée va donc dans le coin bas gauche. Mesuré au premier
// glissement et retenu, pour les navigateurs qui font l'inverse.
const ANCHOR_KEY = "streamPulsePopupAnchor";
const KEY_STEP = 20;
const WINDOW_SAVE_DELAY_MS = 400;

const html = document.documentElement;

function storage() {
  try {
    return window.localStorage;
  } catch (_error) {
    return null;
  }
}

function save(key, value) {
  try {
    storage()?.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn("[popup-resize] taille non enregistrée :", error?.message || error);
  }
}

function currentSize() {
  const style = getComputedStyle(html);
  return SIZE.clampSize({ width: parseFloat(style.getPropertyValue("--popup-w")), height: parseFloat(style.getPropertyValue("--popup-h")) });
}

function applySize(size) {
  const next = SIZE.clampSize(size);
  html.style.setProperty("--popup-w", `${next.width}px`);
  html.style.setProperty("--popup-h", `${next.height}px`);
  return next;
}

/** "right" : le bord droit reste fixe (la popup grandit vers la gauche). */
function readAnchor() {
  return SIZE.readStored(storage(), ANCHOR_KEY) === "left" ? "left" : "right";
}

function placeGrip(grip, anchor) {
  // Poignée du côté libre : à l'opposé du bord que le navigateur garde fixe.
  grip.dataset.side = anchor === "right" ? "left" : "right";
}

function labelGrip(grip) {
  const label = t("popup.resize.grip");
  grip.title = label;
  grip.setAttribute("aria-label", label);
}

function wireGrip(grip) {
  let drag = null;
  let frame = 0;
  let pending = null;

  const flush = () => {
    frame = 0;
    if (pending) applySize(pending);
    pending = null;
  };

  grip.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    grip.setPointerCapture(event.pointerId);
    drag = { x: event.screenX, y: event.screenY, size: currentSize(), left: window.screenX, side: grip.dataset.side };
    html.classList.add("is-resizing");
  });

  grip.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const dx = event.screenX - drag.x;
    const dy = event.screenY - drag.y;
    pending = {
      width: drag.side === "left" ? drag.size.width - dx : drag.size.width + dx,
      height: drag.size.height + dy,
    };
    if (!frame) frame = requestAnimationFrame(flush);
  });

  const end = (event) => {
    if (!drag) return;
    if (frame) {
      cancelAnimationFrame(frame);
      flush();
    }
    if (grip.hasPointerCapture?.(event.pointerId)) grip.releasePointerCapture(event.pointerId);
    const size = currentSize();
    save(SIZE.STORAGE_KEY, size);
    // Le bord gauche a bougé pendant que la largeur changeait : c'est le droit qui est fixe.
    if (size.width !== drag.size.width) {
      const anchor = window.screenX !== drag.left ? "right" : "left";
      save(ANCHOR_KEY, anchor);
      placeGrip(grip, anchor);
    }
    drag = null;
    html.classList.remove("is-resizing");
  };
  grip.addEventListener("pointerup", end);
  grip.addEventListener("pointercancel", end);

  // Double-clic : retour à la taille d'origine.
  grip.addEventListener("dblclick", () => save(SIZE.STORAGE_KEY, applySize(SIZE.DEFAULT)));

  // Clavier : les flèches agrandissent ou réduisent, Origine remet la taille d'origine.
  grip.addEventListener("keydown", (event) => {
    const size = currentSize();
    const grow = grip.dataset.side === "left" ? -1 : 1;
    const moves = {
      ArrowLeft: { width: size.width - KEY_STEP * grow, height: size.height },
      ArrowRight: { width: size.width + KEY_STEP * grow, height: size.height },
      ArrowUp: { width: size.width, height: size.height - KEY_STEP },
      ArrowDown: { width: size.width, height: size.height + KEY_STEP },
      Home: SIZE.DEFAULT,
    };
    const next = moves[event.key];
    if (!next) return;
    event.preventDefault();
    save(SIZE.STORAGE_KEY, applySize(next));
  });
}

/** Fenêtre détachée déjà ouverte (Chrome 116+, Edge) : on la ramène au premier plan.
 *  Seules comptent les fenêtres « popup » : un onglet des réglages ouvert dans
 *  une fenêtre normale (même page, même ?layout=window) n'est pas la fenêtre détachée. */
async function findDetachedWindow(url) {
  if (typeof chrome.runtime?.getContexts !== "function") return null;
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["TAB"] });
  for (const context of contexts) {
    if (context.documentUrl !== url || !(context.windowId >= 0)) continue;
    const win = await chrome.windows.get(context.windowId).catch(() => null);
    if (win?.type === "popup") return win.id;
  }
  return null;
}

async function openDetached() {
  const url = chrome.runtime.getURL("html/popup.html?layout=window");
  const existing = await findDetachedWindow(url).catch(() => null);
  if (existing !== null) {
    await chrome.windows.update(existing, { focused: true });
  } else {
    const size = SIZE.clampWindowSize(SIZE.readStored(storage(), SIZE.WINDOW_STORAGE_KEY));
    await chrome.windows.create({ url, type: "popup", width: size.width, height: size.height, focused: true });
  }
  window.close();
}

function labelDetach(button) {
  const label = t("popup.resize.detach");
  button.title = label;
  button.setAttribute("aria-label", label);
}

/** Fenêtre détachée : retient sa taille pour la prochaine ouverture. */
function rememberWindowSize() {
  let timer = 0;
  window.addEventListener("resize", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      save(SIZE.WINDOW_STORAGE_KEY, SIZE.clampWindowSize({ width: window.outerWidth, height: window.outerHeight }));
    }, WINDOW_SAVE_DELAY_MS);
  });
}

/** Ferme la popup après une action (ouvrir une chaîne, le récap…), mais pas la
 *  fenêtre détachée ni l'onglet : là, on la garde ouverte à côté du live. */
export function closePopup() {
  if (!html.classList.contains("is-window")) window.close();
}

/** Rubriques des réglages : leur nom au survol, utile quand la colonne n'a plus que les icônes. */
function labelMenuTabs() {
  for (const tab of document.querySelectorAll(".menu-tab")) {
    const label = tab.querySelector(":scope > span[data-i18n]")?.textContent.trim();
    if (label) tab.title = label;
  }
}

export function initResize() {
  const grip = document.getElementById("resize-grip");
  const detach = document.getElementById("open-window");
  const fill = html.classList.contains("is-window");

  if (fill) {
    rememberWindowSize();
  } else if (grip) {
    placeGrip(grip, readAnchor());
    labelGrip(grip);
    wireGrip(grip);
  }

  if (detach && typeof chrome.windows?.create === "function") {
    labelDetach(detach);
    detach.addEventListener("click", () => {
      openDetached().catch((error) => console.warn("[popup-resize] fenêtre non ouverte :", error?.message || error));
    });
  } else if (detach) {
    detach.hidden = true;
  }

  labelMenuTabs();
  onLanguageChange(() => {
    labelMenuTabs();
    if (grip && !fill) labelGrip(grip);
    if (detach) labelDetach(detach);
  });
}
