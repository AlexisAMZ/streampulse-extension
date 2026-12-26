// Installation, mise à jour, démarrage : migrations, onboarding, notes de version.

import { DEFAULT_PREFERENCES } from "../preferences-data.js";
import { PLUS_KEY } from "../plus.js";
import { isYearEndOfferEligible } from "../yearend-offer.js";
import { syncUpdateBadge } from "./action-badge.js";
import { scheduleKeepAliveAlarm, scheduleWatcherAlarm, setupAutoOpenInventoryAlarm } from "./alarms.js";
import { syncChzzkAccess } from "./chzzk-access.js";
import { syncClipsDashboardAccess } from "../clips-dashboard-access.js";
import { fetchRemoteConfig } from "./config.js";
import { currentTwitchId, dropsStore, scheduleDropsAlarm } from "./drops.js";
import { translateWithPrefs } from "./i18n.js";
import { NotificationCenter, OPEN_PLUS_POPUP_URL } from "./notifications.js";
import { PlatformChecker } from "./platform-checker.js";
import { pollStreamers } from "./polling.js";
import { refreshRaidWatcher } from "./raids.js";
import { DataStore, PreferenceStore } from "./stores.js";
import { uninstallSurveyUrl } from "./uninstall-survey.js";
import { repairYoutubeNames } from "./youtube-repair.js";
import { requestPendingTrial } from "./trial.js";
import { kickViewerId } from "./kick-account.js";
import { syncKickPusher } from "./kick-pusher.js";

export { uninstallSurveyUrl };

let initDone = false;

/** Page de sondage ouverte à la désinstallation : version, langue et ancienneté seulement, aucun identifiant. */
async function registerUninstallSurvey() {
  const { installedAt } = await chrome.storage.local.get("installedAt");
  const url = uninstallSurveyUrl(chrome.runtime.getManifest().version, chrome.i18n?.getUILanguage?.(), installedAt);
  chrome.runtime.setUninstallURL(url).catch((error) => console.warn("Uninstall URL failed:", error?.message || error));
}

async function openOnboarding(mode = "") {
  const query = mode ? `?mode=${encodeURIComponent(mode)}` : "";
  const url = chrome.runtime.getURL(`html/onboarding.html${query}`);
  try {
    await chrome.tabs.create({ url });
  } catch (error) {
    console.warn("Failed to open onboarding:", error.message);
  }
}

export async function openPatchNotes() {
  const url = chrome.runtime.getURL("html/changelog.html");
  try {
    await chrome.tabs.create({ url });
  } catch (error) {
    console.warn("Failed to open patch notes:", error.message);
  }
}

// Le defaut de la frequence d'ouverture de l'inventaire est passe de 4h a 24h.
// sanitize() ecrit toujours l'objet complet : les installations existantes ont
// donc deja 4h en storage et ne verraient jamais le nouveau defaut. On les
// bascule une seule fois, marquee par un drapeau, pour qu'un retour manuel a 4h
// ne soit pas ecrase a la mise a jour suivante.
const INVENTORY_INTERVAL_MIGRATION_KEY = "autoOpenInventoryIntervalMigratedTo24h";
const LEGACY_AUTO_OPEN_INVENTORY_INTERVAL_HOURS = 4;

async function migrateAutoOpenInventoryInterval() {
  try {
    const stored = await chrome.storage.local.get(INVENTORY_INTERVAL_MIGRATION_KEY);
    if (stored[INVENTORY_INTERVAL_MIGRATION_KEY]) return;

    const preferences = await PreferenceStore.get();
    if (
      Number(preferences.autoOpenInventoryIntervalHours) ===
      LEGACY_AUTO_OPEN_INVENTORY_INTERVAL_HOURS
    ) {
      await PreferenceStore.update({
        autoOpenInventoryIntervalHours:
          DEFAULT_PREFERENCES.autoOpenInventoryIntervalHours,
      });
    }
    await chrome.storage.local.set({ [INVENTORY_INTERVAL_MIGRATION_KEY]: true });
  } catch (error) {
    console.warn("Inventory interval migration failed:", error.message);
  }
}

// 26.9.18 : suivre un raid rapporte des points de chaine, donc l'annulation
// automatique passe a desactivee par defaut. L'ancien defaut (active) etait deja
// ecrit en storage chez tout le monde : on bascule une seule fois, marque par un
// drapeau, pour qu'un utilisateur qui la reactive ne soit pas ecrase ensuite.
const RAID_CANCEL_MIGRATION_KEY = "autoCancelRaidsMigratedToOff";

async function migrateAutoCancelRaidsOff() {
  try {
    const stored = await chrome.storage.local.get(RAID_CANCEL_MIGRATION_KEY);
    if (stored[RAID_CANCEL_MIGRATION_KEY]) return;
    await PreferenceStore.update({ autoCancelRaids: false });
    await chrome.storage.local.set({ [RAID_CANCEL_MIGRATION_KEY]: true });
  } catch (error) {
    console.warn("Raid cancel migration failed:", error.message);
  }
}

// Badge communautaire actif pour tout le monde (décision du propriétaire,
// 2026-11-05). L'ancien défaut (désactivé) est déjà écrit en storage : on bascule
// une seule fois, marqué par un drapeau, pour qu'un choix de désactiver ensuite
// ne soit jamais écrasé.
const COMMUNITY_BADGE_MIGRATION_KEY = "communityBadgeMigratedToOn";

async function migrateCommunityBadgeOn() {
  try {
    const stored = await chrome.storage.local.get(COMMUNITY_BADGE_MIGRATION_KEY);
    if (stored[COMMUNITY_BADGE_MIGRATION_KEY]) return;
    await PreferenceStore.update({ communityBadge: true });
    await chrome.storage.local.set({ [COMMUNITY_BADGE_MIGRATION_KEY]: true });
  } catch (error) {
    console.warn("Community badge migration failed:", error.message);
  }
}

// Notification « StreamPulse a été mis à jour » : une seule fois par version.
// Le drapeau dédié survit à un éventuel double déclenchement de onInstalled,
// qui ne remet pas seenPatchNotesVersion à jour. Clic : ouvre la page des
// nouveautés. Désactivable dans les Réglages, onglet Alertes.
const UPDATE_NOTICE_VERSION_KEY = "updateNoticeShownVersion";

export async function notifyUpdateOnce(version, now = Date.now()) {
  try {
    const preferences = await PreferenceStore.get();
    if (preferences.updateNotifications === false) return;
    const stored = await chrome.storage.local.get([UPDATE_NOTICE_VERSION_KEY, PLUS_KEY]);
    if (stored[UPDATE_NOTICE_VERSION_KEY] === version) return;
    await chrome.storage.local.set({ [UPDATE_NOTICE_VERSION_KEY]: version });
    const yearEndEligible = isYearEndOfferEligible(stored[PLUS_KEY], now);
    const title = yearEndEligible
      ? translateWithPrefs(preferences, "background.notifications.yearEndPromoTitle")
      : translateWithPrefs(preferences, "background.notifications.updateTitle");
    const message = yearEndEligible
      ? translateWithPrefs(preferences, "background.notifications.yearEndPromoMessage")
      : translateWithPrefs(preferences, "background.notifications.updateMessage");
    const url = yearEndEligible
      ? OPEN_PLUS_POPUP_URL
      : chrome.runtime.getURL("html/changelog.html");

    await NotificationCenter.show({
      title,
      message,
      url,
    });
  } catch (error) {
    console.warn("Update notice failed:", error?.message || error);
  }
}

const trialDeps = () => ({ storage: chrome.storage.local, fetch: (...args) => fetch(...args), viewerId: currentTwitchId, kickId: kickViewerId, syncStorage: chrome.storage.sync });

/** Listener chrome.runtime.onInstalled. */
export async function handleInstalled(details) {
  initDone = true;
  if ((details?.reason || "install") === "install") await chrome.storage.local.set({ installedAt: Date.now() });
  await registerUninstallSurvey();
  await syncChzzkAccess();
  await syncClipsDashboardAccess();
  await fetchRemoteConfig(); // load credentials before first poll
  const streamers = await DataStore.ensureDefaults();
  await PreferenceStore.ensureDefaults();
  await migrateAutoOpenInventoryInterval();
  await migrateAutoCancelRaidsOff();
  await migrateCommunityBadgeOn();
  await NotificationCenter.init();
  scheduleWatcherAlarm();
  scheduleKeepAliveAlarm();
  scheduleDropsAlarm();
  // Mise à jour : le journal des badges se reconstruit depuis les données gardées, sans attendre Twitch.
  dropsStore.relink().catch((error) => console.warn("[StreamPulse] journal des badges :", error?.message || error));

  await pollStreamers({ forceNotification: false });
  const installReason = details?.reason || "install";
  const currentVersion = chrome.runtime.getManifest().version;

  const { onboardingShown, seenPatchNotesVersion } = await chrome.storage.local.get([
    "onboardingShown",
    "seenPatchNotesVersion",
  ]);

  if (
    installReason === chrome.runtime.OnInstalledReason?.INSTALL ||
    installReason === "install"
  ) {
    // Fresh install: onboarding covers the feature tour, so patch notes would be
    // redundant. Mark this version seen to avoid showing them on the next update.
    if (!onboardingShown && !streamers.length) {
      await chrome.storage.local.set({
        onboardingShown: true,
        seenPatchNotesVersion: currentVersion,
      });
      await openOnboarding();
    } else {
      await chrome.storage.local.set({ seenPatchNotesVersion: currentVersion });
    }
  } else if (
    installReason === chrome.runtime.OnInstalledReason?.UPDATE ||
    installReason === "update"
  ) {
    // Les notes ne s'ouvrent plus d'elles-memes : ouvrir un onglet sans que
    // l'utilisateur l'ait demande est intrusif. On memorise seulement la
    // version vue, pour signaler la nouveaute sur le bouton du popup, et la
    // notification de mise a jour (si active) prend le relais.
    if (seenPatchNotesVersion !== currentVersion) {
      await chrome.storage.local.set({ patchNotesUnread: true });
      await notifyUpdateOnce(currentVersion);
    }
  }
  await syncUpdateBadge();
}

/** Listener chrome.runtime.onStartup. */
export async function handleStartup() {
  initDone = true;
  await registerUninstallSurvey();
  await syncChzzkAccess();
  await syncClipsDashboardAccess();
  await fetchRemoteConfig(); // refresh credentials on browser startup
  scheduleWatcherAlarm();
  scheduleKeepAliveAlarm();
  scheduleDropsAlarm();

  const prefs = await PreferenceStore.ensureDefaults();
  setupAutoOpenInventoryAlarm(prefs);
  await NotificationCenter.init();
  await pollStreamers({ forceNotification: false });
  syncKickPusher().catch((e) => console.warn("[StreamPulse] Kick Pusher:", e?.message || e));
  // Le texte de badge peut survivre a un redemarrage du navigateur avec une
  // valeur perimee : on le resynchronise avec l'etat reel du stockage.
  await syncUpdateBadge();
}

/** Réveil du service worker (import du module) : préférences, notifications, sondage si périmé. */
export async function initOnWake() {
  if (initDone) return;
  initDone = true;
  // Essai demandé par le bouton, resté en attente (serveur injoignable).
  requestPendingTrial(trialDeps()).catch((error) => console.warn("[StreamPulse+] essai :", error?.message || error));
  await PreferenceStore.ensureDefaults();
  await NotificationCenter.init();
  refreshRaidWatcher();
  syncKickPusher().catch((e) => console.warn("[StreamPulse] Kick Pusher:", e?.message || e));

  // Only poll on SW wake if cached statuses are stale (>60s old).
  // Avoids triggering a full poll every time the popup is reopened.
  try {
    const statuses = await DataStore.getStatuses();
    const updatedAts = Object.values(statuses || {})
      .map((s) => s?.updatedAt || 0)
      .filter(Boolean);
    const newest = updatedAts.length ? Math.max(...updatedAts) : 0;
    const staleness = Date.now() - newest;
    if (newest === 0 || staleness > 60_000) {
      pollStreamers({ forceNotification: false }).catch((err) => {
        console.warn("Initial poll failed:", err?.message || err);
      });
    }
  } catch (err) {
    console.warn("Init staleness check failed:", err?.message || err);
  }

  // Chaînes YouTube ajoutées avec leur identifiant « UC… » pour nom : on retrouve le vrai nom.
  repairYoutubeNames({
    getStreamers: () => DataStore.getStreamers(),
    saveStreamers: (streamers) => DataStore.saveStreamers(streamers),
    resolve: (handle) => PlatformChecker.resolveYoutubeChannel(handle),
  }).catch((err) => console.warn("Réparation des noms YouTube :", err?.message || err));
}
