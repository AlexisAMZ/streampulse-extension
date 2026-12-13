// Taille de la popup, posée avant la première mise en page.
//
// Script classique chargé dans le <head> de popup.html : Chrome dimensionne la
// fenêtre de la popup d'après le document, donc la taille choisie avec la
// poignée doit être en place avant le premier rendu (sinon la popup s'ouvre en
// 780 × 600 puis saute à la bonne taille). localStorage est lu de façon
// synchrone, chrome.storage ne l'est pas.
//
// Exposé aussi sur globalThis.StreamPulsePopupSize pour js/popup-resize.js et
// les tests (même règle partout).
(function (root) {
  "use strict";

  var STORAGE_KEY = "streamPulsePopupSize";
  var WINDOW_STORAGE_KEY = "streamPulsePopupWindowSize";
  // Taille V7 : celle de la popup tant qu'on n'a pas touché à la poignée.
  var DEFAULT = Object.freeze({ width: 780, height: 600 });
  // Chrome, Edge et Firefox plafonnent la popup de la barre d'outils à 800 × 600.
  var MAX = Object.freeze({ width: 800, height: 600 });
  // En dessous, l'accueil n'a plus la place d'une ligne de lives sous la scène.
  var MIN = Object.freeze({ width: 400, height: 420 });
  // Fenêtre détachée : grande par défaut, sans plafond (c'est l'écran qui borne).
  var WINDOW_DEFAULT = Object.freeze({ width: 1120, height: 760 });

  function clampNumber(value, min, max, fallback) {
    var number = Math.round(Number(value));
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
  }

  /** Taille de popup valide, quelle que soit la valeur lue (vide, corrompue, hors bornes). */
  function clampSize(value) {
    var source = value && typeof value === "object" ? value : {};
    return {
      width: clampNumber(source.width, MIN.width, MAX.width, DEFAULT.width),
      height: clampNumber(source.height, MIN.height, MAX.height, DEFAULT.height),
    };
  }

  /** Taille de la fenêtre détachée : au moins la taille minimale, sans plafond. */
  function clampWindowSize(value) {
    var source = value && typeof value === "object" ? value : {};
    return {
      width: clampNumber(source.width, MIN.width, 10000, WINDOW_DEFAULT.width),
      height: clampNumber(source.height, MIN.height, 10000, WINDOW_DEFAULT.height),
    };
  }

  // Clavier : une flèche déplace d'un pixel, de vingt avec Maj.
  var KEY_STEP = 1;
  var KEY_STEP_FAST = 20;

  /**
   * Taille visée après un glissement, avant bornage.
   * @param {{width:number,height:number}} start taille au début du geste
   * @param {{dx:number,dy:number}} delta déplacement du pointeur à l'écran
   * @param {{side:"left"|"right",axis:"x"|"y"|"both"}} handle poignée tirée
   */
  function sizeFromDrag(start, delta, handle) {
    var grow = handle.side === "left" ? -1 : 1;
    return {
      width: handle.axis === "y" ? start.width : start.width + delta.dx * grow,
      height: handle.axis === "x" ? start.height : start.height + delta.dy,
    };
  }

  /** Taille visée après une touche, ou null si la touche ne redimensionne pas. */
  function sizeFromKey(start, key, options) {
    var step = options.shift ? KEY_STEP_FAST : KEY_STEP;
    var grow = options.side === "left" ? -1 : 1;
    if (key === "ArrowLeft") return { width: start.width - step * grow, height: start.height };
    if (key === "ArrowRight") return { width: start.width + step * grow, height: start.height };
    if (key === "ArrowUp") return { width: start.width, height: start.height - step };
    if (key === "ArrowDown") return { width: start.width, height: start.height + step };
    if (key === "Home") return { width: DEFAULT.width, height: DEFAULT.height };
    return null;
  }

  /** Axes où la taille demandée dépasse le plafond du navigateur. */
  function overflow(size) {
    return { width: Number(size && size.width) > MAX.width, height: Number(size && size.height) > MAX.height };
  }

  function parse(raw) {
    if (typeof raw !== "string" || !raw) return null;
    try {
      return JSON.parse(raw);
    } catch (_error) {
      return null;
    }
  }

  function readStored(storage, key) {
    try {
      return parse(storage && storage.getItem(key));
    } catch (_error) {
      // Stockage refusé (navigation privée stricte, quota) : taille par défaut.
      return null;
    }
  }

  /** Popup de la barre d'outils, ou page qui remplit sa fenêtre (fenêtre détachée, onglet) ? */
  function isFillLayout(search) {
    try {
      return new URLSearchParams(search || "").get("layout") === "window";
    } catch (_error) {
      return false;
    }
  }

  function apply(doc, storage, search) {
    var html = doc && doc.documentElement;
    if (!html) return;
    if (isFillLayout(search)) {
      html.classList.add("is-window");
      return;
    }
    var size = clampSize(readStored(storage, STORAGE_KEY));
    html.style.setProperty("--popup-w", size.width + "px");
    html.style.setProperty("--popup-h", size.height + "px");
  }

  root.StreamPulsePopupSize = Object.freeze({
    STORAGE_KEY: STORAGE_KEY,
    WINDOW_STORAGE_KEY: WINDOW_STORAGE_KEY,
    DEFAULT: DEFAULT,
    MAX: MAX,
    MIN: MIN,
    WINDOW_DEFAULT: WINDOW_DEFAULT,
    clampSize: clampSize,
    clampWindowSize: clampWindowSize,
    sizeFromDrag: sizeFromDrag,
    sizeFromKey: sizeFromKey,
    overflow: overflow,
    readStored: readStored,
    isFillLayout: isFillLayout,
  });

  if (typeof document !== "undefined") {
    var storage;
    try {
      storage = root.localStorage;
    } catch (_error) {
      storage = null;
    }
    apply(document, storage, root.location && root.location.search);
  }
})(globalThis);
