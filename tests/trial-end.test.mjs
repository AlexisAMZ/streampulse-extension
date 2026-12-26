import { test } from "node:test";
import assert from "node:assert/strict";
import { planTrialEnd, trialEndFrom, trialGains } from "../js/trial-end.js";
import { createFakeChrome } from "./helpers/fake-chrome.mjs";

const DAY = 86_400_000;
const SINCE = Date.parse("2026-10-28T12:00:00Z");
const END = SINCE + 7 * DAY;
const record = (extra = {}) => ({ plan: "trial", since: SINCE, ...extra });
const fresh = trialEndFrom(null);
const plan = (now, state = fresh, rec = record()) => planTrialEnd({ now, record: rec, endsAt: rec?.plan === "trial" ? END : 0, state });

test("rien pendant l'essai, veille à moins de 24 h, une seule fois", () => {
  assert.equal(plan(SINCE + DAY).notify, null);
  const soon = plan(END - DAY + 1000);
  assert.equal(soon.notify, "soon");
  assert.equal(plan(END - 1000, soon.state).notify, null);
});

test("fin annoncée une fois, même sans veille ; trop ancienne : rien", () => {
  const ended = plan(END + 1000);
  assert.equal(ended.notify, "ended");
  assert.equal(plan(END + DAY, ended.state).notify, null);
  assert.equal(plan(END + 4 * DAY).notify, null);
});

test("pas d'essai, abonné ou autre compte en pause : pas de veille", () => {
  assert.equal(plan(END - 1000, fresh, null).notify, null);
  assert.equal(plan(END - 1000, fresh, { plan: "monthly", since: SINCE }).notify, null);
  assert.equal(plan(END - 1000, fresh, record({ otherAccount: true })).notify, null);
});

test("nouvel essai (autre since) : l'état repart de zéro ; état illisible ramené", () => {
  const old = { since: SINCE - 30 * DAY, soon: true, ended: true };
  assert.equal(plan(END - 1000, old).notify, "soon");
  assert.deepEqual(trialEndFrom({ since: "x", soon: "yes", ended: 1 }), { since: 0, soon: false, ended: false });
});

test("gains de l'essai : rien à zéro ni avec un compteur plus ancien que l'essai", () => {
  assert.equal(trialGains({ badges: 0, drops: 0, since: SINCE + 1 }, record()), null);
  assert.equal(trialGains({ badges: 3, drops: 1, since: SINCE - 1 }, record()), null);
  assert.deepEqual(trialGains({ badges: 0, drops: 1, since: SINCE + 1 }, record()), { badges: 0, drops: 1 });
});

test("notification : gains accordés dans la langue, texte général sans gain, annuel pendant l'offre", async () => {
  const notify = async ({ language, value, now, since }) => {
    const fake = createFakeChrome({
      local: {
        betaGeneralPreferences: { language },
        streamPulsePlus: { status: "active", licenseKey: "TRIAL-abcdef0123456789abcdef0123456789", plan: "trial", since },
        ...(value ? { streamPulsePlusValue: value } : {}),
      },
    });
    globalThis.chrome = fake;
    const { maybeNotifyTrialEnd } = await import("../js/sw/trial-end.js");
    const { NotificationCenter } = await import("../js/sw/notifications.js");
    const kind = await maybeNotifyTrialEnd(now);
    const [, id, options] = fake.calls.find(([name]) => name === "notifications.create");
    await NotificationCenter.handleClicked(id);
    const [, tab] = fake.calls.find(([name]) => name === "tabs.create");
    return { kind, message: options.message, url: tab.url };
  };
  const december = Date.parse("2026-12-20T12:00:00Z");
  const soon = await notify({ language: "fr", since: december, now: december + 6.5 * DAY, value: { drops: 4, badges: 1, since: december + DAY } });
  assert.equal(soon.kind, "soon");
  assert.match(soon.message, /: 4 Drops et 1 badge\. /);
  assert.match(soon.url, /plan=yearly/);

  const january = Date.parse("2027-01-10T12:00:00Z");
  const ended = await notify({ language: "ru", since: january, now: january + 7 * DAY + 1000, value: { drops: 0, badges: 3, since: january + DAY } });
  assert.equal(ended.kind, "ended");
  assert.match(ended.message, /: 3 значка\. /);
  assert.match(ended.url, /plan=monthly/);

  const nothing = await notify({ language: "fr", since: SINCE, now: END + 1000 });
  assert.equal(nothing.message, "Les Drops et badges ne se récupèrent plus tout seuls. Reprends StreamPulse+ pour les retrouver.");
});
