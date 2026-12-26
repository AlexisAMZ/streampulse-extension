import test from "node:test";
import assert from "node:assert/strict";
import {
  YEAREND_ENDS_AT,
  YEAREND_FIRST_YEAR_EUR,
  YEAREND_REGULAR_EUR,
  YEAREND_DISCOUNT_PERCENT,
  isYearEndOfferActive,
  hasPaidPlusSubscription,
  isYearEndOfferEligible,
} from "../js/yearend-offer.js";
import { PLUS_KEY } from "../js/plus.js";
import { createFakeChrome } from "./helpers/fake-chrome.mjs";
import { extensionPage } from "./helpers/extension-page.mjs";

const DURING = Date.UTC(2026, 11, 26, 12, 0, 0);
const AFTER = YEAREND_ENDS_AT + 1;

const activeRecord = (plan, extra = {}) => ({
  status: "active",
  licenseKey: plan === "trial" ? "TRIAL-abcdef0123456789abcdef0123456789" : "SP-AAAA-BBBB-CCCC-DDDD",
  plan,
  since: DURING - 86_400_000,
  verifiedAt: DURING,
  iat: DURING,
  sig: "sig",
  ...extra,
});

test("calendrier fin d'année : actif jusqu'au 31 décembre 2026 à 23 h 59 (Paris), éteint après", () => {
  assert.equal(new Date(YEAREND_ENDS_AT).toISOString(), "2026-12-31T22:59:59.000Z");
  assert.equal(YEAREND_DISCOUNT_PERCENT, 30);
  assert.equal(YEAREND_REGULAR_EUR, 19);
  assert.equal(YEAREND_FIRST_YEAR_EUR, 13.3);
  assert.equal(isYearEndOfferActive(DURING), true);
  assert.equal(isYearEndOfferActive(YEAREND_ENDS_AT), true);
  assert.equal(isYearEndOfferActive(AFTER), false);
});

test("éligibilité : gratuit et essai 7 jours éligibles, abonnés payants et limite d'appareils exclus", () => {
  assert.equal(isYearEndOfferEligible(null, DURING), true);
  assert.equal(isYearEndOfferEligible(activeRecord("trial"), DURING), true);
  assert.equal(hasPaidPlusSubscription(activeRecord("trial"), DURING), false);

  for (const plan of ["monthly", "yearly", "lifetime"]) {
    assert.equal(hasPaidPlusSubscription(activeRecord(plan), DURING), true);
    assert.equal(isYearEndOfferEligible(activeRecord(plan), DURING), false);
  }
  assert.equal(isYearEndOfferEligible({ status: "device_limited", plan: "yearly" }, DURING), false);
  assert.equal(isYearEndOfferEligible(null, AFTER), false);
});

test("notification de mise à jour : promo fin d'année pour non-abonnés avant le 31 déc., classique sinon", async () => {
  const fake = createFakeChrome({
    local: {
      betaGeneralPreferences: { language: "fr", updateNotifications: true },
    },
  });
  globalThis.chrome = fake;

  const { notifyUpdateOnce } = await import("../js/sw/lifecycle.js");
  const { NotificationCenter, OPEN_PLUS_ONCE_KEY } = await import("../js/sw/notifications.js");

  // 1. Non-abonné pendant l'offre : reçoit la notif promo et le clic ouvre le popup sur StreamPulse+.
  await notifyUpdateOnce("26.12.26", DURING);
  const created1 = fake.calls.filter(([name]) => name === "notifications.create");
  assert.equal(created1.length, 1);
  const [notifId1, opts1] = created1[0].slice(1);
  assert.match(opts1.title, /StreamPulse\+.*30\s*%.*31/);
  assert.match(opts1.message, /13,30\s*€/);

  await NotificationCenter.handleClicked(notifId1);
  const storedAfterClick = fake.storage.local.dump();
  assert.ok(storedAfterClick[OPEN_PLUS_ONCE_KEY] > 0, "le clic arme l'ouverture directe de StreamPulse+");
  const tabCalls = fake.calls.filter(([name]) => name === "tabs.create");
  assert.equal(tabCalls.length, 1);
  assert.match(tabCalls[0][1].url, /popup\.html\?layout=window&plus=1$/);

  // 2. Abonné annuel pendant l'offre : reçoit la notif de mise à jour classique vers le changelog.
  await fake.storage.local.set({ [PLUS_KEY]: activeRecord("yearly") });
  await notifyUpdateOnce("26.12.27", DURING);
  const created2 = fake.calls.filter(([name]) => name === "notifications.create");
  assert.equal(created2.length, 2);
  const [notifId2, opts2] = created2[1].slice(1);
  assert.equal(opts2.title, "StreamPulse a été mis à jour");
  await NotificationCenter.handleClicked(notifId2);
  const tabCalls2 = fake.calls.filter(([name]) => name === "tabs.create");
  assert.match(tabCalls2.at(-1)[1].url, /changelog\.html$/);

  // 3. Non-abonné après le 31 décembre : reçoit la notif classique, jamais une promo expirée.
  await fake.storage.local.remove([PLUS_KEY]);
  await notifyUpdateOnce("27.1.2", AFTER);
  const created3 = fake.calls.filter(([name]) => name === "notifications.create");
  assert.equal(created3.length, 3);
  assert.equal(created3[2][2].title, "StreamPulse a été mis à jour");
});

test("popup : l'essai gratuit passe devant le bandeau -30 %, puis le compte à rebours pendant l'essai", async () => {
  const result = await extensionPage("popup", async ({ $, module, tick, waitFor }) => {
    const during = Date.UTC(2026, 11, 26, 12, 0, 0);
    Date.now = () => during;
    const { initI18n, applyTranslations } = await module("i18n.js");
    await initI18n("fr");
    applyTranslations(document);
    const { initFeatures } = await module("popup-features.js");
    await initFeatures();
    await waitFor(() => !$("trial-offer-strip").hidden);
    await tick();
    const strips = () => ({
      offer: !$("trial-offer-strip").hidden,
      running: !$("trial-strip").hidden,
      yearEnd: !$("yearend-strip").hidden,
      pill: !$("open-plus-promo").hidden,
      hasTrialClass: document.body.classList.contains("has-trial"),
    });
    const neverTried = strips();
    await chrome.storage.local.set({
      streamPulsePlus: {
        status: "active",
        licenseKey: "TRIAL-abcdef0123456789abcdef0123456789",
        plan: "trial",
        since: during - 86_400_000,
        verifiedAt: during,
        iat: during,
        sig: "sig",
      },
    });
    await waitFor(() => !$("trial-strip").hidden);
    return { neverTried, trying: strips() };
  });
  assert.deepEqual(result.neverTried, { offer: true, running: false, yearEnd: false, pill: true, hasTrialClass: true });
  assert.deepEqual(result.trying, { offer: false, running: true, yearEnd: false, pill: true, hasTrialClass: true });
});

test("popup, essai déjà pris : bandeau fin d'année, écran StreamPulse+ à 13,30 €, changement de langue et fermeture", async () => {
  const result = await extensionPage("popup", async ({ $, module, calls, tick, waitFor }) => {
    // Horloge figée pendant l'offre : le test doit encore passer après le 31 décembre.
    const during = Date.UTC(2026, 11, 26, 12, 0, 0);
    Date.now = () => during;
    const { initI18n, applyTranslations, setLanguage, onLanguageChange } = await module("i18n.js");
    await initI18n("fr");
    applyTranslations(document);
    onLanguageChange(() => applyTranslations(document));

    const { YEAREND_DISMISSED_KEY: dismissedKey } = await module("yearend-offer.js");
    const { initFeatures } = await module("popup-features.js");
    await initFeatures();
    await waitFor(() => !$("yearend-strip").hidden);

    const initial = {
      pillHidden: $("open-plus-promo").hidden,
      pillText: $("open-plus-promo").textContent,
      stripHidden: $("yearend-strip").hidden,
      trialStripHidden: $("trial-offer-strip").hidden,
      hasTrialClass: document.body.classList.contains("has-trial"),
      plusOpenOnBoot: !$("plus-view").classList.contains("hidden"),
    };

    // Clic sur « Voir l'offre » du bandeau : ouvre l'écran StreamPulse+ sur l'annuel à 13,30 €.
    $("yearend-strip-cta").click();
    await tick();
    const offerFr = {
      modalOpen: !$("plus-view").classList.contains("hidden"),
      cardHidden: $("plus-yearend-card").hidden,
      cardTitle: $("plus-yearend-card").querySelector("strong").textContent,
      yearlyPrice: $("plus-yearly-price").textContent,
      yearlyOldHidden: $("plus-yearly-old").hidden,
      yearlyOldText: $("plus-yearly-old").textContent,
      yearlySave: $("plus-yearly-save").textContent,
      yearlyNote: $("plus-yearly-note").textContent,
      checkout: $("plus-checkout").textContent,
      trust: $("plus-trust-main-text").textContent,
    };

    // Changement de langue à chaud : les libellés dynamiques suivent en anglais.
    await setLanguage("en");
    await tick();
    const offerEn = {
      yearlyPrice: $("plus-yearly-price").textContent,
      checkout: $("plus-checkout").textContent,
      cardTitle: $("plus-yearend-card").querySelector("strong").textContent,
    };
    await setLanguage("fr");
    await tick();

    // Fermeture du bandeau : persiste le choix, sans reproposer un essai déjà pris.
    $("plus-close").click();
    $("yearend-strip-close").click();
    await tick();
    const afterClose = {
      stripHidden: $("yearend-strip").hidden,
      trialOfferRevealed: !$("trial-offer-strip").hidden,
      pillStillVisible: !$("open-plus-promo").hidden,
      dismissSaved: calls.some((c) => c.type === "storage.set" && c.items?.[dismissedKey] === true),
    };

    return { initial, offerFr, offerEn, afterClose };
  }, { stored: { streamPulseTrial: { pending: false, used: true, at: 1 } } });

  assert.equal(result.initial.pillHidden, false);
  assert.equal(result.initial.pillText, "-30 %");
  assert.equal(result.initial.stripHidden, false);
  assert.equal(result.initial.trialStripHidden, true, "aucun double bandeau en haut du popup");
  assert.equal(result.initial.hasTrialClass, true);
  assert.equal(result.initial.plusOpenOnBoot, false);

  assert.equal(result.offerFr.modalOpen, true);
  assert.equal(result.offerFr.cardHidden, false);
  assert.equal(result.offerFr.cardTitle, "Prix de fin d’année : -30 %");
  assert.equal(result.offerFr.yearlyPrice, "13,30 €");
  assert.equal(result.offerFr.yearlyOldHidden, false);
  assert.equal(result.offerFr.yearlyOldText, "puis 19 €/an");
  assert.equal(result.offerFr.yearlySave, "-30 %");
  assert.equal(result.offerFr.yearlyNote, "Soit 1,11 €/mois la 1re année");
  assert.equal(result.offerFr.checkout, "S’abonner un an (13,30 €)");
  assert.match(result.offerFr.trust, /31/);

  assert.equal(result.offerEn.yearlyPrice, "€13.30");
  assert.equal(result.offerEn.checkout, "Subscribe for a year (€13.30)");
  assert.equal(result.offerEn.cardTitle, "Year-end price: 30% off");

  assert.equal(result.afterClose.stripHidden, true);
  assert.equal(result.afterClose.trialOfferRevealed, false);
  assert.equal(result.afterClose.pillStillVisible, true);
  assert.equal(result.afterClose.dismissSaved, true);
});

test("popup : ouverture directe sur StreamPulse+ après clic sur la notification promo", async () => {
  const result = await extensionPage(
    "popup",
    async ({ $, module, calls, tick }) => {
      const { initI18n, applyTranslations } = await module("i18n.js");
      await initI18n("fr");
      applyTranslations(document);
      const { initFeatures } = await module("popup-features.js");
      await initFeatures();
      await tick();
      return {
        modalOpen: !$("plus-view").classList.contains("hidden"),
        flagCleared: calls.some((c) => c.type === "storage.remove" && c.keys.includes("streamPulseOpenPlusOnce")),
      };
    },
    { stored: { streamPulseOpenPlusOnce: Date.now() } },
  );

  assert.equal(result.modalOpen, true);
  assert.equal(result.flagCleared, true);
});
