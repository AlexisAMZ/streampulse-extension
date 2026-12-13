// Popup redimensionnable : poignée de coin, mémoire de la taille et fenêtre détachée.
//
// La taille est appliquée avant le premier rendu par js/popup-size-boot.js ;
// ce module ne fait que la changer (coin, bords, clavier, double-clic) et ouvrir
// la popup dans sa propre fenêtre, qu'on agrandit sans le plafond 800 × 600.

import "./popup-size-boot.js";
import { t, onLanguageChange } from "./i18n.js";

const SIZE = globalThis.StreamPulsePopupSize;
// Côté de la fenêtre que le navigateur garde fixe quand la popup s'élargit.
// Chrome et Edge alignent la popup sur le bord droit de l'icône : elle grandit
// vers la gauche, la poignée va donc dans le coin bas gauche. Mesuré au premier
// glissement et retenu, pour les navigateurs qui font l'inverse.
const ANCHOR_KEY = "streamPulsePopupAnchor";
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

const HANDLE_SELECTOR = "[data-resize-axis]";
const READOUT_HIDE_DELAY_MS = 900;

function handles() {
  return [...document.querySelectorAll(HANDLE_SELECTOR)];
}

function placeHandles(anchor) {
  // Poignées du côté libre : à l'opposé du bord que le navigateur garde fixe.
  const side = anchor === "right" ? "left" : "right";
  for (const handle of handles()) handle.dataset.side = side;
}

function labelHandles() {
  const label = t("popup.resize.grip");
  for (const handle of handles()) {
    handle.title = label;
    handle.setAttribute("aria-label", label);
  }
}

/** Affiche « largeur × hauteur » pendant le geste ; signale le plafond du navigateur. */
function createReadout() {
  const node = document.getElementById("resize-readout");
  let timer = 0;
  const hide = () => {
    if (node) node.hidden = true;
    html.classList.remove("is-capped");
  };
  return {
    show(size, wanted) {
      const over = SIZE.overflow(wanted);
      const capped = over.width || over.height;
      // Au plafond, le bouton « fenêtre » s'allume : c'est là qu'on agrandit sans limite.
      html.classList.toggle("is-capped", capped);
      if (!node) return;
      clearTimeout(timer);
      node.textContent = `${size.width} × ${size.height}`;
      node.classList.toggle("is-capped", capped);
      node.hidden = false;
    },
    hideSoon() {
      clearTimeout(timer);
      timer = setTimeout(hide, READOUT_HIDE_DELAY_MS);
    },
  };
}

function wireHandle(handle, readout) {
  let drag = null;
  let frame = 0;
  let pending = null;

  const flush = () => {
    frame = 0;
    if (pending) readout.show(applySize(pending), pending);
    pending = null;
  };

  handle.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    const size = currentSize();
    drag = { x: event.screenX, y: event.screenY, size, left: window.screenX, side: handle.dataset.side, axis: handle.dataset.resizeAxis };
    html.classList.add("is-resizing");
    html.dataset.resizing = drag.axis === "both" ? `both-${drag.side}` : drag.axis;
    readout.show(size, size);
  });

  handle.addEventListener("pointermove", (event) => {
    if (!drag) return;
    pending = SIZE.sizeFromDrag(drag.size, { dx: event.screenX - drag.x, dy: event.screenY - drag.y }, drag);
    if (!frame) frame = requestAnimationFrame(flush);
  });

  const end = (event) => {
    if (!drag) return;
    if (frame) {
      cancelAnimationFrame(frame);
      flush();
    }
    if (handle.hasPointerCapture?.(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    const size = currentSize();
    save(SIZE.STORAGE_KEY, size);
    // Le bord gauche a bougé pendant que la largeur changeait : c'est le droit qui est fixe.
    if (size.width !== drag.size.width) {
      const anchor = window.screenX !== drag.left ? "right" : "left";
      save(ANCHOR_KEY, anchor);
      placeHandles(anchor);
    }
    drag = null;
    html.classList.remove("is-resizing");
    delete html.dataset.resizing;
    readout.hideSoon();
  };
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);

  // Double-clic : retour à la taille d'origine.
  handle.addEventListener("dblclick", () => save(SIZE.STORAGE_KEY, applySize(SIZE.DEFAULT)));
}

/** Clavier, sur la poignée de coin : une flèche = 1 px, Maj + flèche = 20 px, Origine = taille d'origine. */
function wireKeyboard(grip, readout) {
  grip.addEventListener("keydown", (event) => {
    const wanted = SIZE.sizeFromKey(currentSize(), event.key, { side: grip.dataset.side, shift: event.shiftKey });
    if (!wanted) return;
    event.preventDefault();
    const size = applySize(wanted);
    save(SIZE.STORAGE_KEY, size);
    readout.show(size, wanted);
    readout.hideSoon();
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
    const readout = createReadout();
    placeHandles(readAnchor());
    labelHandles();
    for (const handle of handles()) wireHandle(handle, readout);
    wireKeyboard(grip, readout);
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
    if (grip && !fill) labelHandles();
    if (detach) labelDetach(detach);
  });
}
