// Notifications de fin d'essai (règles dans js/trial-end.js), vérifiées à
// chaque passage de l'alarme de sondage. Le clic ouvre l'offre StreamPulse+.

import { resolveLocale } from "../../i18n/translations.js";
import { PLUS_KEY, plusPageUrl, trialEndsAt } from "../plus.js";
import { PLUS_VALUE_KEY, plusValueFrom } from "../plus-value.js";
import { normalizeLanguage } from "../preferences-data.js";
import { TRIAL_END_KEY, planTrialEnd, trialEndFrom, trialGains } from "../trial-end.js";
import { isYearEndOfferEligible } from "../yearend-offer.js";
import { translatePlural, translateWithPrefs } from "./i18n.js";
import { NotificationCenter } from "./notifications.js";
import { PreferenceStore } from "./stores.js";

const COPY = {
  soon: { title: "background.trialEnd.soonTitle", message: "background.trialEnd.soonMessage", gains: "background.trialEnd.soonGains" },
  ended: { title: "background.trialEnd.endedTitle", message: "background.trialEnd.endedMessage", gains: "background.trialEnd.endedGains" },
};

/** « 4 Drops et 2 badges », accordé dans la langue choisie ; un type à zéro n'est pas cité. */
function gainsText(prefs, { drops, badges }) {
  const lang = normalizeLanguage(prefs?.language);
  const parts = [];
  if (drops > 0) parts.push(translatePlural(lang, "background.trialEnd.gainDrops", drops));
  if (badges > 0) parts.push(translatePlural(lang, "background.trialEnd.gainBadges", badges));
  return new Intl.ListFormat(resolveLocale(lang), { type: "conjunction" }).format(parts);
}

export async function maybeNotifyTrialEnd(now = Date.now()) {
  const stored = await chrome.storage.local.get([PLUS_KEY, TRIAL_END_KEY, PLUS_VALUE_KEY]);
  const record = stored[PLUS_KEY] || null;
  const before = trialEndFrom(stored[TRIAL_END_KEY]);
  const { notify, state } = planTrialEnd({ now, record, endsAt: trialEndsAt(record), state: before });
  if (JSON.stringify(state) !== JSON.stringify(before)) await chrome.storage.local.set({ [TRIAL_END_KEY]: state });
  if (!notify) return null;
  const prefs = await PreferenceStore.get();
  const gains = trialGains(plusValueFrom(stored), record);
  await NotificationCenter.show({
    title: translateWithPrefs(prefs, COPY[notify].title),
    message: gains
      ? translateWithPrefs(prefs, COPY[notify].gains, { gains: gainsText(prefs, gains) })
      : translateWithPrefs(prefs, COPY[notify].message),
    // Pendant l'offre de fin d'année, la remise porte sur l'annuel.
    url: plusPageUrl(prefs?.language, isYearEndOfferEligible(record, now) ? "yearly" : "monthly"),
  });
  return notify;
}
