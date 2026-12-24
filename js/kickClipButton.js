// Page d'un clip Kick (kick.com/<chaîne>/clips/<id>) : bouton StreamPulse Clips dans la carte du titre, sous
// le lecteur. Un clic ouvre le clip dans le studio 9:16 et l'ajoute à l'onglet Clips de la popup.
// Gratuit, comme sur Twitch. La fenêtre de clip ouverte depuis la liste d'une chaîne garde l'adresse de la liste et ne
// donne pas l'identifiant du clip : pas de bouton là.
(() => {
  "use strict";

  if (window.top !== window || window.__streampulseKickClipButton) return;
  window.__streampulseKickClipButton = true;

  const HANDOFF = window.StreamPulseClipsHandoff; // js/inject/clips-handoff.js, chargé avant (manifest)
  if (!HANDOFF) return;

  const PREFERENCES_KEY = "betaGeneralPreferences";
  const BUTTON_ID = "streampulse-kick-spclips-btn";
  const STYLE_ID = "streampulse-kick-spclips-style";
  const BRAND = "SPclips"; // nom du produit : ne se traduit pas
  const CAMPAIGN = "kick_clip_button";
  const ENSURE_INTERVAL_MS = 2000;
  const LOGO_URL = chrome.runtime?.getURL ? chrome.runtime.getURL("images/photos/spclips-logo.png") : "";
  let language;
  let timer = null;

  function label() {
    const api = window.__SP_I18N__;
    if (!api || typeof api.get !== "function") return BRAND;
    return api.get(typeof api.resolve === "function" ? api.resolve(language) : "en", "player.clipOpenEditor");
  }

  const currentClip = () => {
    const clip = HANDOFF.parseClipUrl(window.location.href);
    return clip?.platform === "kick" ? clip : null;
  };

  function insertStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      #${BUTTON_ID} {
        display: inline-flex; align-items: center; justify-content: center; gap: 8px; flex: none;
        height: 36px; padding: 0 14px 0 10px; border: 0; border-radius: 8px; cursor: pointer;
        background: #0e0e10; box-shadow: inset 0 0 0 1.5px #9146ff; color: #fff;
        font-family: inherit; font-size: 14px; font-weight: 600; white-space: nowrap;
        transition: background 160ms ease;
      }
      #${BUTTON_ID}:hover { background: #2a1a45; }
      #${BUTTON_ID}:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
      #${BUTTON_ID} img { width: 20px; height: 20px; object-fit: contain; }
      #${BUTTON_ID}.is-floating {
        position: fixed; inset-block-end: 88px; inset-inline-end: 16px; z-index: 2147483000; border-radius: 999px;
      }
    `;
    document.head?.appendChild(style);
  }

  /**
   * Carte du titre sous le lecteur, repérée par data-testid="livestream-title" (stable, indépendant de la langue).
   * On remonte du titre affiché jusqu'à la rangée qui porte aussi « Regarder la vidéo complète » (vide si la rediffusion
   * n'existe plus). Pas la rangée « Suivre / S'abonner » : sur un écran de 1366 px, elle recouvrirait le nom de la chaîne.
   * Renvoie { row, anchor } ou null.
   */
  function titleRow() {
    let anchor = Array.from(document.querySelectorAll('[data-testid="livestream-title"]')).find((title) => title.getClientRects().length > 0);
    for (let level = 0; anchor?.parentElement && level < 5; level += 1) {
      const row = anchor.parentElement;
      const { display, flexDirection } = getComputedStyle(row);
      if (display === "flex" && flexDirection === "row" && anchor.nextElementSibling) return { row, anchor };
      anchor = row;
    }
    return null;
  }

  function open() {
    const clip = currentClip();
    if (!clip || !HANDOFF.openEditor(clip.canonicalUrl, CAMPAIGN)) return;
    const title = document.title.replace(/\s*-\s*[^-]*\bKICK\s*$/i, "").trim() || "Clip";
    HANDOFF.saveClipToHistory({ id: clip.slug, url: clip.canonicalUrl, title, channel: clip.channel || "", platform: "kick" });
  }

  function makeButton() {
    const button = document.createElement("button");
    button.id = BUTTON_ID;
    button.type = "button";
    button.setAttribute("aria-label", label());
    button.title = label();
    if (LOGO_URL) {
      const logo = document.createElement("img");
      logo.src = LOGO_URL;
      logo.alt = "";
      button.appendChild(logo);
    }
    button.appendChild(document.createElement("span")).textContent = BRAND;
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      open();
    });
    return button;
  }

  function ensure() {
    if (!chrome.runtime?.id) {
      window.clearInterval(timer); // extension mise à jour : cette copie du script est orpheline
      return;
    }
    const existing = document.getElementById(BUTTON_ID);
    if (!currentClip()) {
      existing?.remove();
      return;
    }
    insertStyle();
    const placed = titleRow();
    const parent = placed?.row || document.body;
    const button = existing || makeButton();
    if (button.parentElement === parent && (!placed || button.previousElementSibling === placed.anchor)) return;
    button.classList.toggle("is-floating", !placed);
    parent.insertBefore(button, placed ? placed.anchor.nextSibling : null);
  }

  chrome.storage.local.get([PREFERENCES_KEY], (result) => {
    language = result?.[PREFERENCES_KEY]?.language;
    ensure();
    timer = window.setInterval(ensure, ENSURE_INTERVAL_MS);
  });
})();
