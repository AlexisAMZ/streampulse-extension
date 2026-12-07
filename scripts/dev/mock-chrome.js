/**
 * Faux `chrome.*` pour prévisualiser le vrai popup dans un navigateur normal.
 *
 * Outillage de développement uniquement (scripts/ n'est jamais packagé).
 * Toutes les chaînes, vignettes et statistiques sont fictives.
 *
 * Paramètres d'URL : state=live|offline|empty|many|loading, theme=light,
 * lang=fr|en|de…, ask=review|badge (bandeau de l'accueil après le coup d'œil).
 *
 * Les messages qui écrivent le stockage (reorderStreamers, setPinnedStreamers,
 * resetPreferences, updatePreferences) reprennent la logique pure du vrai
 * service worker (js/streamers-data.js, js/preferences-data.js) et passent par
 * storage.local.set : la popup reçoit ses onChanged comme en vrai.
 */
// Démo : jamais de vrai lecteur dans le banc. Le lecteur de la scène chargerait la vraie chaîne portant ce
// nom (avec sa vraie bannière) : toute iframe http(s) est remplacée par une image neutre.
(function blockRealPlayers() {
  const native = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "src");
  if (!native) return;
  const neutral = '<html style="height:100%;background:#0b0c12"><body style="margin:0;height:100%;background:radial-gradient(circle at 28% 38%,#2c2150,#0b0c12 68%)"></body></html>';
  Object.defineProperty(HTMLIFrameElement.prototype, "src", {
    get() { return native.get.call(this); },
    set(value) {
      if (/^https?:/i.test(String(value))) this.srcdoc = neutral;
      else native.set.call(this, value);
    },
  });
})();

(function installMockChrome() {
  const params = new URLSearchParams(location.search);
  const scenario = params.get("state") || "live";
  const now = Date.now();
  const MANIFEST_VERSION = "26.9.13";

  function svgData(svg) {
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }

  function avatar(letter, from, to) {
    return svgData(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120">
<defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>
<rect width="120" height="120" fill="url(#a)"/>
<text x="60" y="62" text-anchor="middle" dominant-baseline="central" font-family="Helvetica, Arial" font-size="54" font-weight="700" fill="#fff" fill-opacity=".92">${letter}</text></svg>`);
  }

  function thumbnail(hue, seed) {
    const a = `hsl(${hue} 60% 22%)`;
    const b = `hsl(${(hue + 40) % 360} 70% 45%)`;
    const c = `hsl(${(hue + 200) % 360} 50% 60%)`;
    return svgData(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="#0b0c0e"/></linearGradient>
<filter id="f"><feGaussianBlur stdDeviation="28"/></filter></defs>
<rect width="640" height="360" fill="url(#g)"/>
<g filter="url(#f)"><circle cx="${180 + seed * 37 % 200}" cy="160" r="120" fill="${b}" fill-opacity=".7"/><circle cx="500" cy="${240 - seed * 13 % 90}" r="110" fill="${c}" fill-opacity=".45"/></g>
<rect x="40" y="250" width="${160 + seed * 29 % 180}" height="16" rx="3" fill="#fff" fill-opacity=".18"/>
<rect x="40" y="276" width="120" height="10" rx="3" fill="#fff" fill-opacity=".12"/></svg>`);
  }

  const NAMES = ["astraloop", "tarnwick", "brumeplay", "fennmoor", "echoduo", "kitsunebi", "marlowe", "sablefox",
    "orbitale", "tinycrown", "velvetzone", "mistralgg", "papercrane", "quartzlive", "neonpaon", "brisefer",
    "cobaltcat", "dunewalker", "emberlight", "frostbyte", "glasshouse", "harborlights", "ironmoth", "junipero",
    "kalimba", "lanterne", "mosaique", "nightowlfr", "opaline", "pistache", "quiveroak", "rouletabille",
    "saltmarsh", "tamtam", "ultramarin", "vagabonde", "wildthyme", "xylofun", "yuzuzest", "zephyrin"];
  const GAMES = ["Just Chatting", "Grand Theft Auto V", "League of Legends", "Minecraft", "Valorant", "Art", "Music", "Elden Ring"];
  // Titres en français pour le banc FR, en anglais ailleurs : une capture du store
  // en allemand ou en japonais ne doit pas montrer un titre de stream en français.
  const TITLES = (params.get("lang") || "fr") === "fr" ? [
    "Soirée détente, on répond à vos questions",
    "RP sur le serveur, on reprend l'enquête là où on s'était arrêtés",
    "Ranked jusqu'à Diamant ou jusqu'au bout de la nuit",
    "Construction de la base, épisode 12",
  ] : [
    "Chill night, answering your questions",
    "Server RP, picking the case up where we left off",
    "Ranked until Diamond or until sunrise",
    "Base building, episode 12",
  ];
  // store=1 : toutes les alertes actives, pour les captures du Chrome Web Store.
  const STORE_SHOT = params.get("store") === "1";
  const CHZZK_DEMO = ["en", "ko"].includes(params.get("lang") || "fr");

  function makeChannels(count, liveCount) {
    const streamers = [];
    const statuses = {};
    for (let i = 0; i < count; i++) {
      const name = NAMES[i % NAMES.length] + (i >= NAMES.length ? String(i) : "");
      // CHZZK (plateforme coréenne) n'apparaît que là où elle est proposée : coréen et anglais.
      const isChzzk = CHZZK_DEMO && i === 3;
      const platform = isChzzk ? "chzzk" : i % 3 === 2 ? "youtube" : i % 3 === 1 ? "kick" : "twitch";
      const handle = isChzzk ? "a1b2c3d4e5f60718293a4b5c6d7e8f90" : name;
      const id = `${platform}:${handle}`;
      const isTwitch = platform === "twitch";
      const isYoutube = platform === "youtube";
      const avatarColors = isTwitch
        ? ["#7c4dff", "#2a1a55"]
        : isYoutube
          ? ["#ff5a5a", "#4d0f0f"]
          : isChzzk
            ? ["#00ffa3", "#0b3b2a"]
            : ["#2e9e3a", "#113d17"];
      streamers.push({
        id,
        platform,
        handle,
        displayName: name.charAt(0).toUpperCase() + name.slice(1),
        avatarUrl: avatar(name[0].toUpperCase(), avatarColors[0], avatarColors[1]),
        notificationsEnabled: true,
        gameNotificationsEnabled: STORE_SHOT || i % 2 === 0,
        titleNotificationsEnabled: STORE_SHOT,
      });
      const isLive = i < liveCount;
      statuses[id] = {
        updatedAt: now - 90 * 1000,
        viewers: isLive ? Math.round(24000 / (i + 1)) : undefined,
        active: {
          isLive,
          supportsLiveStatus: true,
          title: isLive ? TITLES[i % TITLES.length] : "",
          game: isLive ? GAMES[i % GAMES.length] : "",
          lastGame: isLive ? "" : GAMES[(i + 3) % GAMES.length],
          lastTitle: isLive ? "" : TITLES[(i + 1) % TITLES.length],
          viewers: isLive ? Math.round(24000 / (i + 1)) : undefined,
          startedAt: isLive ? new Date(now - (i === 2 ? 4 : 35 + i * 41) * 60000).toISOString() : null,
          thumbnailUrl: isLive ? thumbnail((i * 47) % 360, i + 3) : "",
        },
      };
    }
    return { streamers, statuses };
  }

  let channels = { streamers: [], statuses: {} };
  if (scenario === "live" || scenario === "loading") channels = makeChannels(9, 4);
  if (scenario === "offline") channels = makeChannels(6, 0);
  if (scenario === "many") channels = makeChannels(42, 7);

  // ?real=/chemin.json : vraies chaînes Twitch (format de /api/streamer-live?all=1,
  // { data: [{ login, name, avatar, live, stream }] }), pour les visuels promo.
  // La première chaîne de la liste est celle mise en avant sur la scène.
  if (params.get("real")) {
    const request = new XMLHttpRequest();
    request.open("GET", params.get("real"), false);
    request.send();
    const list = JSON.parse(request.responseText).data || [];
    const streamers = [];
    const statuses = {};
    list.forEach((item) => {
      // `platform` facultatif (chzzk…) : le champ `login` porte alors l'identifiant de la chaîne.
      const platform = item.platform || "twitch";
      const id = `${platform}:${item.login}`;
      const live = Boolean(item.live && item.stream);
      streamers.push({ id, platform, handle: item.login, displayName: item.name || item.login, avatarUrl: item.avatar || "", notificationsEnabled: true, gameNotificationsEnabled: true, titleNotificationsEnabled: false });
      statuses[id] = {
        updatedAt: now - 60 * 1000,
        viewers: live ? item.stream.viewers : undefined,
        active: {
          isLive: live,
          supportsLiveStatus: true,
          title: live ? item.stream.title : "",
          game: live ? item.stream.game : "",
          lastGame: "",
          lastTitle: "",
          viewers: live ? item.stream.viewers : undefined,
          startedAt: live ? item.stream.startedAt : null,
          thumbnailUrl: live ? String(item.stream.thumbnail || "").replace("{width}", "1280").replace("{height}", "720") : "",
        },
      };
    });
    channels = { streamers, statuses };
  }

  const monthKey = new Date().toISOString().slice(0, 7);
  const watchTime = { [monthKey]: {} };
  channels.streamers.slice(0, 6).forEach((s, i) => {
    const monthSeconds = (6 - i) * 5400 + 900;
    const games = ["Grand Theft Auto V", "Just Chatting", "VALORANT", "League of Legends", "Minecraft", "Fortnite"];
    watchTime[monthKey][s.id] = { channel: s.handle, platform: s.platform, watchSeconds: monthSeconds, avatarUrl: s.avatarUrl, games: { [games[i % 6]]: monthSeconds * 0.7, [games[(i + 1) % 6]]: monthSeconds * 0.3 } };
  });

  // Jour par jour sur la semaine : la période « 7 derniers jours » du récap en dépend.
  const pad = (n) => String(n).padStart(2, "0");
  const watchDaily = {};
  for (let d = 0; d < 7; d++) {
    const date = new Date(now - d * 86400000);
    const key = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    watchDaily[key] = {};
    channels.streamers.slice(0, 6).forEach((s, i) => {
      if ((d + i) % 3 === 2) return;
      const daySeconds = (6 - i) * 900 + d * 300;
      const dayGames = ["Grand Theft Auto V", "Just Chatting", "VALORANT", "League of Legends", "Minecraft", "Fortnite"];
      watchDaily[key][s.id] = { channel: s.handle, platform: s.platform, watchSeconds: daySeconds, avatarUrl: s.avatarUrl, games: { [dayGames[i % 6]]: daySeconds * 0.65, [dayGames[(i + 2) % 6]]: daySeconds * 0.35 } };
    });
  }

  // Historique : lives terminés récemment (onglet Historique).
  const history = {
    entries: channels.streamers.slice(3, 9).map((s, i) => {
      const endedAt = now - (40 + i * 190) * 60000;
      const durationSec = [11524, 20419, 7533, 15490, 6422, 9120][i % 6];
      return {
        id: `${s.id}@${endedAt - durationSec * 1000}`,
        streamerId: s.id,
        platform: s.platform,
        handle: s.handle,
        displayName: s.displayName,
        avatarUrl: s.avatarUrl,
        title: TITLES[i % TITLES.length],
        game: GAMES[(i + 2) % GAMES.length],
        startedAt: new Date(endedAt - durationSec * 1000).toISOString(),
        endedAt,
        durationSec,
        thumbnailUrl: thumbnail((i * 61 + 20) % 360, i + 7),
        vodUrl: `https://www.twitch.tv/${s.handle}/videos`,
        hasVod: s.platform === "twitch",
        watched: false,
        seen: i >= 4,
      };
    }),
  };

  // Points de chaîne gagnés : 7 jours de démo sur les chaînes Twitch (onglet Réglages > Points).
  const pointsDaily = {};
  const pointsJournal = [];
  const pointsChannels = {};
  const pointStreamers = channels.streamers.filter((s) => s.platform === "twitch").slice(0, 5);
  pointStreamers.forEach((s, i) => {
    pointsChannels[String(1001 + i)] = {
      login: s.handle,
      displayName: s.displayName || s.handle,
      avatar: s.avatarUrl || "",
      balance: 23410 - i * 3100,
      balanceAt: now,
      lastGainAt: now - (i + 1) * 180000,
      factor: i < 2 ? 0.2 : 0,
      factorAt: now,
      firsts: i === 0 ? { CHEER: now - 2 * 86400000 } : {},
    };
  });
  for (let d = 0; d < 7; d++) {
    const date = new Date(now - d * 86400000);
    const key = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    pointsDaily[key] = {};
    pointStreamers.forEach((s, i) => {
      if ((d + i) % 4 === 3) return;
      const mult = i < 2 ? 1.2 : 1;
      const watch = 12 + ((d * 7 + i * 5) % 9);
      const claims = 3 + ((d + i) % 4);
      const reasons = {
        WATCH: { count: watch, points: Math.round(watch * 10 * mult), base: watch * 10 },
        CLAIM: { count: claims, points: Math.round(claims * 50 * mult), base: claims * 50 },
      };
      if (d === 2 && i === 0) reasons.WATCH_STREAK = { count: 1, points: 450, base: 450 };
      if (d === 1 && i === 1) reasons.RAID = { count: 1, points: 300, base: 250 };
      if (d === 4 && i === 2) reasons.FOLLOW = { count: 1, points: 300, base: 300 };
      pointsDaily[key][String(1001 + i)] = reasons;
    });
  }
  pointStreamers.slice(0, 2).forEach((s, i) => {
    for (let k = 0; k < 6; k++) {
      const at = now - (k * 4 + i + 1) * 60000;
      const reason = k % 3 === 0 ? "CLAIM" : "WATCH";
      pointsJournal.push({ key: `${1001 + i}|${at}|${reason}`, at, channelId: String(1001 + i), reason, rawReason: reason, points: reason === "CLAIM" ? 60 : 12, base: reason === "CLAIM" ? 50 : 10, factor: 0.2 });
    }
  });
  pointsJournal.sort((a, b) => b.at - a.at);

  // Drops (bande de l'accueil, Réglages > Drops) : ?drops=none pour les masquer,
  // ?drops=claimed pour la bande « Drop récupéré », ?drops=manual sans récupération auto.
  const dropsMode = params.get("drops") || (scenario === "empty" ? "none" : "progress");
  const H = 3600e3;
  const reward = (hue, letter) => svgData(`<svg xmlns="http://www.w3.org/2000/svg" width="88" height="88"><defs><linearGradient id="r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 45% 42%)"/><stop offset="1" stop-color="hsl(${hue} 55% 18%)"/></linearGradient></defs><rect width="88" height="88" fill="url(#r)"/><text x="44" y="46" text-anchor="middle" dominant-baseline="central" font-family="Helvetica, Arial" font-size="36" font-weight="700" fill="#fff" fill-opacity=".9">${letter}</text></svg>`);
  const box = (hue) => svgData(`<svg xmlns="http://www.w3.org/2000/svg" width="52" height="72"><defs><linearGradient id="b" x1="0" y1="0" x2=".4" y2="1"><stop offset="0" stop-color="hsl(${hue} 60% 55%)"/><stop offset="1" stop-color="hsl(${hue} 55% 16%)"/></linearGradient></defs><rect width="52" height="72" fill="url(#b)"/></svg>`);
  const dropsProgress = {
    updatedAt: now - 60e3,
    eventAt: now - 60e3,
    channels: {},
    drops: dropsMode === "progress" || dropsMode === "manual"
      ? [
          { id: "d-wot", campaignId: "c-wot", instanceId: "", name: "Vehicle XP Booster", game: "World of Tanks: HEAT", image: reward(95, "XP"), benefitIds: ["b-wot"], minutes: 32, required: 60, endsAt: now + 26 * H, channel: "Terracid", anyChannel: false },
          { id: "d-gob", campaignId: "c-gob", instanceId: "", name: "Goblin Cleanup · Épée rouillée", game: "Goblin Cleanup", image: reward(20, "⚔"), benefitIds: ["b-gob"], minutes: 22, required: 120, endsAt: now + 50 * H, channel: "", anyChannel: true },
          ...(dropsMode === "manual" ? [{ id: "d-pay", campaignId: "c-pay", instanceId: "999#c-pay#d-pay", name: "Badge Chains", game: "PAYDAY 3", image: reward(45, "P3"), benefitIds: ["b-pay"], minutes: 60, required: 60, endsAt: now + 9 * 24 * H, channel: "Astraloop", anyChannel: false }] : []),
        ]
      : [],
  };
  const dropsHistory = dropsMode === "none" ? [] : [
    { key: "drop:gob-skin", name: "Skin Goblin doré", game: "Goblin Cleanup", channel: "Crisalu", image: reward(48, "G"), at: now - 36 * 60e3, auto: true },
    { key: "drop:pay", name: "Badge Chains", game: "PAYDAY 3", channel: "Astraloop", image: reward(45, "P3"), at: now - 27 * H, auto: true },
    { key: "drop:eld", name: "Badge Tarnished", game: "ELDEN RING", channel: "Fennmoor", image: reward(140, "ER"), at: now - 4 * 24 * H, auto: true },
    { key: "drop:lol", name: "Capsule Hextech", game: "League of Legends", channel: "Solenne", image: reward(0, "LoL"), at: now - 14 * 24 * H, auto: false },
    { key: "drop:zzz", name: "Pack de polychromes", game: "Zenless Zone Zero", channel: "Maxcraft", image: reward(215, "Z"), at: now - 31 * 24 * H, auto: true },
    { key: "drop:wot1", name: "Vehicle XP Booster", game: "World of Tanks", channel: "Terracid", image: reward(95, "XP"), at: now - 33 * 24 * H, auto: true },
    { key: "drop:wot2", name: "Vehicle XP Booster", game: "World of Tanks", channel: "Terracid", image: reward(95, "XP"), at: now - 33 * 24 * H - 2 * H, auto: true },
  ].filter((entry) => dropsMode !== "claimed" || entry.key === "drop:gob-skin" || entry.at < now - 2 * H);
  const campaign = (id, game, owner, startH, endH, hue, extra = {}) => ({ id, name: `${game} Drops`, game, gameId: id, boxArt: box(hue), owner, startsAt: now + startH * H, endsAt: now + endH * H, status: startH > 0 ? "UPCOMING" : "ACTIVE", rewardCount: null, badgeOnly: null, accountLinkUrl: "", connected: null, ...extra });
  const dropsCampaigns = {
    updatedAt: now - 12 * 60e3,
    source: "apollo",
    campaigns: dropsMode === "none" ? [] : [
      campaign("c-wot", "World of Tanks: HEAT", "Wargaming", -240, 26, 95, { rewardCount: 3, accountLinkUrl: "https://example.invalid/link", connected: false }),
      campaign("c-pay", "PAYDAY 3", "Starbreeze", -48, 14 * 24, 45, { rewardCount: 4, badgeOnly: true }),
      campaign("c-eld", "ELDEN RING", "Twitch Gaming", -20 * 24, 44, 140, { rewardCount: 1, badgeOnly: true }),
      campaign("c-lol", "League of Legends", "Riot Games", -25 * 24, 7 * 24, 0, { rewardCount: 2 }),
      campaign("c-zzz", "Zenless Zone Zero", "Cognosphere", -17 * 24, 4 * 24, 215, { rewardCount: 5 }),
      campaign("c-gob", "Goblin Cleanup", "Goblin Studio", -6 * 24, 50, 20),
      campaign("c-val", "VALORANT", "Riot Games", -30, 12 * 24, 350, { rewardCount: 2 }),
    ],
  };

  // Bandeaux de l'accueil. Par défaut, le banc est une première ouverture après
  // mise à jour : aucun bandeau (voir askGate dans js/popup-review.js).
  // &ask=review | badge : ouverture suivante, le bandeau voulu sort après le
  // coup d'œil (4 s), comme chez un utilisateur existant.
  const ASK = params.get("ask");
  const askStore = ASK === "review" || ASK === "badge"
    ? {
        streamPulseAskVersion: MANIFEST_VERSION,
        streamPulseReviewAsk: ASK === "review" ? { firstSeen: now - 20 * 24 * H } : { firstSeen: now, done: true },
        streamPulseBadgeAsk: { firstSeen: now - 10 * 24 * H },
      }
    : {};

  const store = {
    // Visuels promo : pas de bandeau « Tu aimes StreamPulse ? ».
    ...(params.get("real") ? {
      streamPulseReviewAsk: { firstSeen: now, done: true },
      streamPulseBadgeAsk: { firstSeen: now, done: true },
    } : askStore),
    betaGeneralStreamers: channels.streamers,
    betaGeneralStatuses: channels.statuses,
    betaGeneralPreferences: {
      language: params.get("lang") || "fr",
      theme: params.get("theme") || "dark",
      sortOrder: "live",
      autoClaimDrops: dropsMode !== "manual",
    },
    betaGeneralStats: { channelPointsClaimed: scenario === "empty" ? 0 : 12480 },
    betaWatchTimeData: scenario === "empty" ? {} : watchTime,
    streamPulseWatchTimeDaily: scenario === "empty" ? {} : watchDaily,
    // ?promo=due : la carte promo est due (opens >= seuil, plafond révolu) —
    // pour la prévisualiser sans dérouler trois ouvertures à la main.
    ...(params.get("promo") === "due" ? {
      streamPulsePromo: { plusClosed: false, clipsClosed: false, opens: 9, lastShownAt: 0 },
    } : {}),
    streamPulseHistory: scenario === "empty" ? { entries: [] } : history,
    streamPulsePointsDaily: scenario === "empty" ? {} : pointsDaily,
    streamPulsePointsJournal: scenario === "empty" ? [] : pointsJournal,
    streamPulsePointsChannels: scenario === "empty" ? {} : pointsChannels,
    streamPulseDropsProgress: dropsProgress,
    streamPulseDropsHistory: dropsHistory,
    streamPulseDropsCampaigns: dropsCampaigns,
    streamPulseDropsSince: now - 60 * 24 * H,
    streamPulseDropsBadges: dropsMode === "none" ? undefined : {
      updatedAt: now - 5 * 60e3,
      syncedAt: now - 10 * 24 * H,
      owned: ["bulbasaur", "d20"],
      badges: [
        // Liés aux campagnes de badges c-eld et c-pay : ils portent le bouton du mode auto.
        { id: "tarnished-sigil", title: "Tarnished Sigil", description: "This badge was earned by watching a streamer in the ELDEN RING category for 30 minutes", image: reward(140, "ER"), firstSeen: now - 2 * 24 * H },
        { id: "payday-mask", title: "PAYDAY Mask", description: "This badge was earned by watching a streamer in the PAYDAY 3 category for 1 hour", image: reward(45, "P3"), firstSeen: now - 3 * 24 * H },
        { id: "ace-combat-8-nugget", title: "ACE COMBAT 8 Nugget", description: "This badge was earned by subscribing or gifting a sub to a streamer in the ACE COMBAT 8 category during the game's launch!", image: reward(210, "A"), firstSeen: now - 24 * H },
        { id: "rematch-blue-lock", title: "Rematch Blue Lock", description: "This badge was earned by watching a streamer in the Rematch category for 30 minutes", image: reward(200, "R"), firstSeen: now - 5 * 24 * H },
        { id: "dont-eat-the-mold", title: "Don't Eat The Mold", description: "This badge was earned by watching a streamer in the CONTROL Resonant category for 1 hour", image: reward(100, "M"), firstSeen: 0 },
        { id: "d20", title: "d20", description: "This badge was earned by watching Dungeon Masters on Twitch.", image: reward(0, "20"), firstSeen: 0 },
        { id: "bulbasaur", title: "Bulbasaur", description: "This badge was earned during the Pokémon First Partners Collection campaign.", image: reward(120, "B"), firstSeen: 0 },
        { id: "big-walk", title: "Big Walk", description: "This badge was earned by subscribing or gifting a sub to a streamer in the Big Walk category.", image: reward(30, "W"), firstSeen: 0 },
        { id: "vaultbreakers", title: "Vaultbreakers", description: "This badge was earned by watching a streamer in the Vaultbreakers category for 60 minutes", image: reward(260, "V"), firstSeen: now - 6 * H },
      ],
    },
    // Journal des badges : en cours, terminé ; « Don't Eat The Mold » et « Vaultbreakers » sont à venir.
    streamPulseBadgeEvents: dropsMode === "none" ? undefined : {
      updatedAt: now - 5 * 60e3,
      events: [
        { badgeId: "tarnished-sigil", kind: "drops", campaignId: "c-eld", dropId: "d1", game: "ELDEN RING", gameId: "512953", owner: "Twitch Gaming", startsAt: now - 3 * 24 * H, endsAt: now + 40 * H, minutes: 30, subs: 0, link: "reward", seenAt: now },
        { badgeId: "payday-mask", kind: "drops", campaignId: "c-pay", dropId: "d2", game: "PAYDAY 3", gameId: "1234567", owner: "Twitch Gaming", startsAt: now - 3 * 24 * H, endsAt: now + 14 * 24 * H, minutes: 60, subs: 0, link: "reward", seenAt: now },
        { badgeId: "ace-combat-8-nugget", kind: "drops", campaignId: "c-ac", dropId: "d3", game: "ACE COMBAT 8", gameId: "404069058", owner: "Twitch Gaming", startsAt: now - 6 * 24 * H, endsAt: now + 20 * 24 * H, minutes: 0, subs: 1, link: "reward", seenAt: now },
        { badgeId: "rematch-blue-lock", kind: "drops", campaignId: "c-rm", dropId: "d4", game: "REMATCH", gameId: "1362102608", owner: "Twitch Gaming", startsAt: now - 12 * 24 * H, endsAt: now + 16 * 24 * H, minutes: 30, subs: 0, link: "reward", seenAt: now },
        { badgeId: "d20", kind: "drops", campaignId: "c-dd", dropId: "d5", game: "Dungeons & Dragons", gameId: "509577", owner: "Twitch Gaming", startsAt: now - 12 * 24 * H, endsAt: now + 15 * 24 * H, minutes: 30, subs: 0, link: "reward", seenAt: now },
        { badgeId: "big-walk", kind: "drops", campaignId: "c-bw", dropId: "d6", game: "Big Walk", gameId: "1", owner: "Twitch Gaming", startsAt: now - 10 * 24 * H, endsAt: now - 30 * H, minutes: 0, subs: 1, link: "reward", seenAt: now },
      ],
    },
    // Dates d'ajout notées par le site.
    streamPulseBadgeAdded: { fetchedAt: now, added: { "dont-eat-the-mold": now - 2 * 24 * H, "ace-combat-8-nugget": now - 24 * H } },
    streamPulseDropsRewards: {
      updatedAt: now - 5 * 60e3,
      rewards: dropsMode === "none" ? [] : [
        { id: "rw-poke", name: "First Partners Collection", brand: "Pokemon", game: "", summary: "", url: "https://help.twitch.tv/s/article/pokemon-chat-badges", startsAt: now - 30 * 24 * H, endsAt: now + 4 * 24 * H, minutesGoal: 20, subsGoal: 0, rewards: [{ id: "r1", name: "Poké Ball", image: reward(0, "●") }] },
        { id: "rw-poke2", name: "First Partners Collection", brand: "Pokemon", game: "", summary: "", url: "https://help.twitch.tv/s/article/pokemon-chat-badges", startsAt: now - 30 * 24 * H, endsAt: now + 4 * 24 * H, minutesGoal: 0, subsGoal: 2, rewards: [{ id: "r3", name: "Great Ball", image: reward(215, "●") }] },
        { id: "rw-ctrl", name: "CONTROL Resonant launch", brand: "", game: "CONTROL Resonant", summary: "Tenue exclusive pour Dylan Faden.", url: "", startsAt: now - 4 * 24 * H, endsAt: now + 17 * 24 * H, minutesGoal: 240, subsGoal: 0, rewards: [{ id: "r2", name: "Sierra Helmet", image: reward(30, "C") }] },
      ],
    },
    // ?plus=1 : licence active et deux règles d'alerte de démonstration.
    ...(params.get("plus") === "1"
      ? {
          // &role=admin : rang fondateur ; &refs=3 : filleuls (effets d'ambassadeur).
          streamPulsePlus: { licenseKey: "SP-DEMO-2026-PLUS-0001", plan: params.get("plan") || "lifetime", since: now - (Number(params.get("months")) || 0) * 30.44 * 864e5, status: "active", verifiedAt: now, sig: "demo", iat: now, referrals: Number(params.get("refs")) || 0, role: params.get("role") === "admin" ? "admin" : "" },
          streamPulseCosmetics: { badgeFx: "shine", nameFx: "aurora" },
          // Parrainage : code, gains (7 € gagnés, 5 € versés) et adresse PayPal, fraîchement lus.
          streamPulseReferralCode: "AMI-DEMO42",
          streamPulseReferralEarnings: { earnedCents: 700, paidCents: 500, balanceCents: 200, paypal: params.get("paypal") === "0" ? "" : "demo@exemple.fr", payoutMinCents: 1000, fetchedAt: now },
          streamPulsePredictionRule: { enabled: true, strategy: "majority", percent: 5, maxPoints: 2000, reserve: 1000, secondsBeforeEnd: 20 },
          streamPulsePredictionHistory: [
            { eventId: "p1", channel: "astraloop", title: "Top 1 sur cette game ?", outcomeTitle: "Oui", points: 850, payout: 1540, status: "won", placedAt: now - 3600e3 },
            { eventId: "p2", channel: "tarnwick", title: "Boss battu en moins de 3 essais ?", outcomeTitle: "Non", points: 600, payout: 0, status: "lost", placedAt: now - 7200e3 },
            { eventId: "p3", channel: "astraloop", title: "Plus de 15 kills ?", outcomeTitle: "Oui", points: 900, payout: 0, status: "pending", placedAt: now - 60e3 },
            { eventId: "p4", channel: "brumeplay", title: "Victoire en ranked ?", outcomeTitle: "Oui", points: 400, payout: 400, status: "refunded", placedAt: now - 86400e3 },
          ],
          streamPulseSmartAlerts: channels.streamers[0]
            ? {
                [channels.streamers[0].id]: [
                  { id: "r_gta", name: "Soirée GTA", enabled: true, games: ["Grand Theft Auto V"], keywords: [], minViewers: 0 },
                  { id: "r_event", name: "Événements", enabled: true, games: [], keywords: ["tournoi", "event"], minViewers: 5000 },
                ],
              }
            : {},
        }
      : {}),
    userProfile: { displayName: "AlexisAMZ" },
    patchNotesUnread: true,
    // Mode ?real= : la première chaîne du fichier est épinglée, la scène la met en avant.
    betaPinnedIds: params.get("real") ? channels.streamers.slice(0, 1).map((item) => item.id) : channels.streamers[1] ? [channels.streamers[1].id] : [],
    betaChannelGroups: channels.streamers.length
      ? [{ id: "g_rp", name: "Soirée RP", memberIds: channels.streamers.slice(1, 3).map((s) => s.id) }]
      : [],
  };

  // ?backup=/scripts/dev/.local/backup.json : la vraie configuration exportée (vrais streamers, vraies stats,
  // historique, Drops), pour des visuels promo fidèles. ?live=/scripts/dev/.local/live.json : vrai état des
  // chaînes en direct au moment de la capture (format /api/streamer-live, tableau de { login, live, stream }).
  if (params.get("backup")) {
    const readJson = (url) => {
      const request = new XMLHttpRequest();
      request.open("GET", url, false);
      request.send();
      return JSON.parse(request.responseText);
    };
    const backup = readJson(params.get("backup")).data;
    const lang = params.get("lang") || "fr";
    Object.assign(store, backup, {
      betaGeneralPreferences: { ...backup.betaGeneralPreferences, language: lang, theme: params.get("theme") || "dark" },
      streamPulseReviewAsk: { firstSeen: now, done: true },
      streamPulseBadgeAsk: { firstSeen: now, done: true },
    });
    const lives = params.get("live") ? readJson(params.get("live")) : [];
    const statuses = {};
    for (const streamer of backup.betaGeneralStreamers) {
      const real = lives.find((item) => streamer.platform === (item.platform || "twitch") && item.login === streamer.handle && item.live && item.stream);
      const lastEntry = (backup.streamPulseHistory?.entries || []).find((entry) => entry.id.startsWith(`${streamer.handle}@`));
      statuses[streamer.id] = {
        updatedAt: now - 30 * 1000,
        viewers: real ? real.stream.viewers : undefined,
        active: {
          isLive: Boolean(real),
          supportsLiveStatus: true,
          title: real ? real.stream.title : "",
          game: real ? real.stream.game : "",
          lastGame: lastEntry?.game || "",
          lastTitle: lastEntry?.title || "",
          viewers: real ? real.stream.viewers : undefined,
          startedAt: real ? real.stream.startedAt : null,
          thumbnailUrl: real ? String(real.stream.thumbnail || "").replace("{width}", "1280").replace("{height}", "720") : "",
        },
      };
    }
    // Images réelles : les Drops en cours et les badges prennent l'image de l'historique réel exporté.
    {
      const history = backup.streamPulseDropsHistory || [];
      const imageOf = (name) => history.find((d) => d.name === name || name.startsWith(d.name))?.image;
      const progress = store.streamPulseDropsProgress;
      if (progress?.drops) progress.drops = progress.drops.map((d) => ({ ...d, image: imageOf(d.name) || d.image }));
      const realBadges = history.filter((d) => /rematch|mold|wolf|hoxton|chains|dnd|sigil|accolades|cyber/i.test(`${d.name}`) && d.image);
      if (store.streamPulseDropsBadges?.badges && realBadges.length) {
        // On garde les ids (liens avec les campagnes) mais titre, description et image deviennent ceux de vrais badges obtenus.
        store.streamPulseDropsBadges = {
          ...store.streamPulseDropsBadges,
          badges: store.streamPulseDropsBadges.badges.map((badge, i) => {
            const real = realBadges[i % realBadges.length];
            return { ...badge, title: real.name, image: real.image, description: real.game ? `Obtenu en regardant ${real.game}` : badge.description };
          }),
        };
      }
    }
    store.betaGeneralStatuses = statuses;
    if (params.get("tabs") === "all") store.streamPulseLayout = { ...store.streamPulseLayout, tabs: { hidden: [], order: [] } };
    store.streamPulsePlus = { licenseKey: "SP-DEMO-2026-PLUS-0001", plan: "lifetime", since: now, status: "active", verifiedAt: now, referrals: 0, role: "" };
  }

  const logs = scenario === "empty" ? [] : [
    { type: "drop", text: "Drop récupéré : Caisse du convoi", channel: "astraloop", value: 1, timestamp: now - 12 * 60000 },
    { type: "drop", text: "Drop récupéré : Skin exclusif", channel: "tarnwick", value: 1, timestamp: now - 30 * 60000 },
    { type: "points", text: "Bonus de points récupéré", channel: "tarnwick", value: 320, timestamp: now - 48 * 60000 },
    { type: "raid", text: "Raid annulé", channel: "brumeplay", timestamp: now - 130 * 60000 },
    { type: "moment", text: "Moment récupéré : Premier du mois", channel: "fennmoor", timestamp: now - 260 * 60000 },
  ];

  const listeners = new Set();

  function pick(keys) {
    if (keys == null) return { ...store };
    const list = Array.isArray(keys) ? keys : typeof keys === "string" ? [keys] : Object.keys(keys);
    return Object.fromEntries(list.filter((k) => k in store).map((k) => [k, store[k]]));
  }

  function withCallback(promise, callback) {
    if (typeof callback === "function") promise.then(callback);
    return promise;
  }

  const local = {
    get(keys, callback) {
      const delay = scenario === "loading" ? 600000 : 0;
      return withCallback(new Promise((resolve) => setTimeout(() => resolve(pick(keys)), delay)), callback);
    },
    set(items, callback) {
      const changes = {};
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: store[key], newValue: value };
        store[key] = value;
      }
      listeners.forEach((fn) => fn(changes, "local"));
      return withCallback(Promise.resolve(), callback);
    },
    remove(keys, callback) {
      [].concat(keys).forEach((key) => delete store[key]);
      return withCallback(Promise.resolve(), callback);
    },
  };

  async function sendMessage(message) {
    switch (message?.type) {
      case "getEventLogs":
        return { logs };
      case "toggleNotifications":
      case "toggleGameNotifications":
      case "toggleTitleNotifications":
      case "refreshStatuses":
      case "testNotification":
      case "clearEventLogs":
      case "dropsRefresh":
      case "openPatchNotes":
      case "updateUserProfile":
        return { success: true };
      case "removeStreamer":
        store.betaGeneralStreamers = store.betaGeneralStreamers.filter((s) => s.id !== message.id);
        return { success: true };
      case "addStreamer": {
        const handle = String(message.handle || "").toLowerCase();
        const id = `${message.platform}:${handle}`;
        store.betaGeneralStreamers = [...store.betaGeneralStreamers, { id, platform: message.platform, handle, displayName: message.displayName }];
        return { success: true };
      }
      case "markHistorySeen":
        store.streamPulseHistory = {
          entries: (store.streamPulseHistory?.entries || []).map((e) => (e.id === message.id ? { ...e, seen: true } : e)),
        };
        return { success: true };
      case "activatePlus": {
        // Démo : toute clé au bon format commençant par SP-DEMO est acceptée.
        const key = String(message.key || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (!key.startsWith("SPDEMO") || key.length !== 18) return { ok: false, error: "invalid" };
        const record = { licenseKey: `SP-${key.slice(2).match(/.{4}/g).join("-")}`, plan: "lifetime", status: "active", verifiedAt: now };
        await local.set({ streamPulsePlus: record });
        return { ok: true, record };
      }
      case "deactivatePlus":
        await local.remove("streamPulsePlus");
        return { success: true };
      case "updatePreferences": {
        store.betaGeneralPreferences = { ...store.betaGeneralPreferences, ...message.updates };
        // Comme le service worker : les alertes globales s'appliquent à tous les streamers.
        const { withNotificationFields } = await import("/js/preferences-data.js");
        const streamers = withNotificationFields(store.betaGeneralStreamers, message.updates);
        if (streamers !== store.betaGeneralStreamers) await local.set({ betaGeneralStreamers: streamers });
        return { success: true, preferences: store.betaGeneralPreferences };
      }
      case "resetPreferences": {
        // Comme le service worker : tout au défaut, sauf la langue et le thème.
        const { resetPreferencesFrom } = await import("/js/preferences-data.js");
        const preferences = resetPreferencesFrom(store.betaGeneralPreferences);
        await local.set({ betaGeneralPreferences: preferences });
        return { success: true, preferences };
      }
      case "reorderStreamers": {
        // Ordre appliqué au stockage courant, jamais à une copie de la popup.
        const { applyStreamerOrder } = await import("/js/streamers-data.js");
        const streamers = applyStreamerOrder(store.betaGeneralStreamers, message.order);
        await local.set({ betaGeneralStreamers: streamers });
        return { streamers };
      }
      case "setPinnedStreamers": {
        const { sanitizePinnedIds } = await import("/js/streamers-data.js");
        const pinnedIds = sanitizePinnedIds(store.betaGeneralStreamers, message.pinnedIds);
        await local.set({ betaPinnedIds: pinnedIds });
        return { pinnedIds };
      }
      case "claimDrop":
        return { success: true, sent: true };
      case "searchChannels": {
        // Démo : quelques chaînes qui commencent comme la saisie, dont une déjà suivie.
        const q = String(message.query || "").toLowerCase();
        const pool = [
          { login: `${q}`, displayName: `${q[0].toUpperCase()}${q.slice(1)}`, live: true, game: "Just Chatting", followers: 0 },
          { login: `${q}_tv`, displayName: `${q.toUpperCase()}_TV`, live: false, game: "", followers: 482000 },
          { login: "tarnwick", displayName: "Tarnwick", live: true, game: "Grand Theft Auto V", followers: 0 },
          { login: `${q}live`, displayName: `${q}Live`, live: false, game: "", followers: 12400 },
        ];
        return { items: pool.map((item) => ({ platform: message.platform, avatar: "", ...item })) };
      }
      default:
        return {};
    }
  }

  window.chrome = {
    // Le banc n'a pas de navigateur derrière : toute permission facultative est accordée d'office.
    permissions: { contains: async () => true, request: async () => true },
    storage: { local, onChanged: { addListener: (fn) => listeners.add(fn) } },
    runtime: {
      sendMessage,
      getURL: (path) => `/${String(path).replace(/^\//, "")}`,
      getManifest: () => ({ version: MANIFEST_VERSION }),
    },
    tabs: {
      create: (options, callback) => {
        console.info("[mock] tabs.create", options?.url);
        callback?.();
      },
    },
    // Bouton « fenêtre détachée » : ouvre la vraie page dans un onglet du banc.
    windows: {
      create: async (options) => {
        console.info("[mock] windows.create", options);
        window.open(`/scripts/dev/popup-harness.html?layout=window`, "_blank");
        return { id: 1 };
      },
      update: async () => ({ id: 1 }),
    },
  };
})();
