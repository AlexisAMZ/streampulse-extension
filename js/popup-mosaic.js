// Bouton « Mosaïque » du dock : ouvre les lives en cours côte à côte sur
// streampulse.tech/mosaique. Visible seulement quand au moins deux lives
// peuvent s'y afficher (voir js/mosaic-link.js).

import { getCurrentLanguage } from "./i18n.js";
import { buildMosaicUrl } from "./mosaic-link.js";
import { closePopup } from "./popup-resize.js";

let currentUrl = null;

/** À appeler à chaque rendu de l'accueil, avec les streamers en live dans l'ordre affiché. */
export function renderMosaicButton(liveStreamers, statuses) {
  const button = document.getElementById("open-mosaic");
  if (!button) return;
  currentUrl = buildMosaicUrl(liveStreamers, statuses, getCurrentLanguage());
  button.hidden = !currentUrl;
}

export function initMosaic() {
  document.getElementById("open-mosaic")?.addEventListener("click", () => {
    if (!currentUrl) return;
    chrome.tabs.create({ url: currentUrl }, () => closePopup());
  });
}
