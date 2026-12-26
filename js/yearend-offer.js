// Offre de fin d'année StreamPulse+ : -30 % la première année sur la formule annuelle
// (13,30 € la 1re année au lieu de 19 €, soit 1,11 €/mois), jusqu'au 31 décembre 2026 inclus.
// Module pur (sans DOM ni chrome.*), testé par tests/yearend-offer.test.mjs.

import { isPlusActive } from "./plus.js";

/** Jeudi 31 décembre 2026, 23 h 59 min 59 s, heure de Paris (UTC+1). */
export const YEAREND_ENDS_AT = Date.UTC(2026, 11, 31, 22, 59, 59);

export const YEAREND_DISCOUNT_PERCENT = 30;
export const YEAREND_REGULAR_EUR = 19;
export const YEAREND_FIRST_YEAR_EUR = 13.3;
export const YEAREND_DISMISSED_KEY = "streamPulseYearEnd2026Dismissed";

/** Vrai tant que l'échéance du 31 décembre (23 h 59 Paris) n'est pas dépassée. */
export function isYearEndOfferActive(now = Date.now()) {
  return Number.isFinite(now) && now <= YEAREND_ENDS_AT;
}

/** Vrai si l'utilisateur a déjà un abonnement StreamPulse+ payant (hors essai 7 jours). */
export function hasPaidPlusSubscription(record, now = Date.now()) {
  if (!record || typeof record !== "object") return false;
  if (record.status === "device_limited") return true;
  return isPlusActive(record, now) && record.plan !== "trial";
}

/** Éligible à la promo de fin d'année : offre en cours et pas d'abonnement payant actif. */
export function isYearEndOfferEligible(record, now = Date.now()) {
  return isYearEndOfferActive(now) && !hasPaidPlusSubscription(record, now);
}
