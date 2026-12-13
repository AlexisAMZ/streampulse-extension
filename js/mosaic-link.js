// Lien vers la mosaïque (streampulse.tech/mosaique) : plusieurs lives côte à côte.
//
// Les lecteurs de Twitch, Kick et YouTube ne s'affichent que sur un site web
// déclaré, pas dans une page d'extension : la mosaïque vit donc sur le site,
// et la popup ne fait que construire son adresse. Les lives voyagent dans le
// fragment (#…), que le navigateur n'envoie jamais au serveur.
//
// Format du fragment, à garder aligné avec js/mosaique-core.js du site :
// « t:pseudo », « k:pseudo », « y:<id de vidéo ou de chaîne>~<nom encodé> », séparés par des virgules.
// Le nom ne sert qu'à l'affichage : un identifiant de vidéo YouTube ne dit pas qui est en live.

export const MOSAIC_URL = "https://streampulse.tech/mosaique";
export const MOSAIC_MAX = 9;
export const MOSAIC_MIN = 2;

const TWITCH_LOGIN = /^[a-z0-9_]{1,25}$/;
const KICK_SLUG = /^[a-z0-9_-]{1,40}$/;
const YOUTUBE_VIDEO = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;
const LANGUAGE = /^[a-z]{2}(-[a-z]{2})?$/;
const LABEL_MAX = 40;

/**
 * Entrée du fragment pour un streamer en live, ou null si la mosaïque ne sait pas l'afficher.
 * @param {{platform?: string, handle?: string}|null} streamer
 * @param {{active?: {sessionId?: string|null}}} [status]
 * @returns {string|null}
 */
export function mosaicEntry(streamer, status) {
  const handle = String(streamer?.handle || "").trim();
  if (streamer?.platform === "twitch") {
    const login = handle.toLowerCase();
    return TWITCH_LOGIN.test(login) ? `t:${login}` : null;
  }
  if (streamer?.platform === "kick") {
    const slug = handle.toLowerCase();
    return KICK_SLUG.test(slug) ? `k:${slug}` : null;
  }
  if (streamer?.platform === "youtube") {
    const video = String(status?.active?.sessionId || "");
    const id = YOUTUBE_VIDEO.test(video) ? video : YOUTUBE_CHANNEL.test(handle) ? handle : "";
    if (!id) return null;
    const name = String(streamer.displayName || "").trim().slice(0, LABEL_MAX);
    return name ? `y:${id}~${encodeURIComponent(name)}` : `y:${id}`;
  }
  return null;
}

/**
 * Adresse de la mosaïque pour ces streamers en live, ou null s'il y en a moins de deux affichables.
 * @param {Array<{id: string, platform: string, handle: string}>} liveStreamers dans l'ordre d'affichage
 * @param {Record<string, object>} statuses statuts par identifiant de streamer
 * @param {string} [language] langue de l'interface, reprise par la page
 * @returns {string|null}
 */
export function buildMosaicUrl(liveStreamers, statuses, language) {
  const entries = [];
  for (const streamer of liveStreamers || []) {
    const entry = mosaicEntry(streamer, statuses?.[streamer?.id]);
    if (entry && !entries.includes(entry)) entries.push(entry);
    if (entries.length === MOSAIC_MAX) break;
  }
  if (entries.length < MOSAIC_MIN) return null;
  const lang = String(language || "").toLowerCase();
  const query = LANGUAGE.test(lang) ? `?lang=${lang}` : "";
  return `${MOSAIC_URL}${query}#${entries.join(",")}`;
}
