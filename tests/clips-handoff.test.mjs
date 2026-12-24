import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import "../js/inject/clips-handoff.js";

const { editorUrlForClipPath, editorUrlForClip, parseClipUrl, openEditor, EDITOR_ORIGIN } = globalThis.StreamPulseClipsHandoff;
const CANON = "https://www.twitch.tv/gotaga/clip/Abc-1_x";

test("clip Twitch : ouvre l'éditeur avec le lien canonique du clip", () => {
  const url = new URL(editorUrlForClipPath("/gotaga/clip/Abc-1_x"));
  assert.equal(url.origin, "https://spclips.com");
  assert.equal(url.origin, EDITOR_ORIGIN);
  assert.equal(url.pathname, "/app");
  assert.equal(url.searchParams.get("clip"), CANON);
});

test("attribution : seulement des paramètres UTM fixes, aucun secret", () => {
  const params = new URL(editorUrlForClipPath("/gotaga/clip/Abc-1_x")).searchParams;
  assert.deepEqual([...params.keys()].sort(), ["clip", "utm_campaign", "utm_medium", "utm_source"]);
  assert.equal(params.get("utm_medium"), "extension");
});

test("la fin de l'URL (barre, requête, ancre) ne change pas le clip", () => {
  assert.equal(new URL(editorUrlForClipPath("/gotaga/clip/Abc-1_x/")).searchParams.get("clip"), CANON);
});

test("pages qui ne sont pas un clip : aucun lien", () => {
  for (const path of ["/", "/gotaga", "/gotaga/videos/123", "/gotaga/clip", "/gotaga/clip/", "/clip/Abc", "/directory/clips"]) {
    assert.equal(editorUrlForClipPath(path), null, path);
  }
});

test("identifiants hors alphabet du clip refusés", () => {
  for (const path of ["/gotaga/clip/a<b", "/gotaga/clip/a%20b", "/go taga/clip/abc", "/gotaga/clip/a/b", "/../clip/abc"]) {
    assert.equal(editorUrlForClipPath(path), null, path);
  }
});

test("entrée inattendue : null, sans exception", () => {
  for (const bad of [undefined, null, 42, {}, ""]) assert.equal(editorUrlForClipPath(bad), null);
});

test("parseClipUrl et editorUrlForClip : support clips.twitch.tv et kick.com", () => {
  const twitchClips = parseClipUrl("https://clips.twitch.tv/GloriousBraveClip-xyz");
  assert.equal(twitchClips?.platform, "twitch");
  assert.equal(twitchClips?.slug, "GloriousBraveClip-xyz");

  const kickClip = parseClipUrl("https://kick.com/streamer?clip=clip_01H1234567890ABCDEF");
  assert.equal(kickClip?.platform, "kick");
  assert.equal(kickClip?.slug, "clip_01H1234567890ABCDEF");

  const kickUrl = new URL(editorUrlForClip("https://kick.com/streamer?clip=clip_01H1234567890ABCDEF", "test"));
  assert.equal(kickUrl.origin, "https://spclips.com");
  assert.equal(kickUrl.searchParams.get("utm_campaign"), "test");
});

test("parseClipUrl : la page d'édition clips.twitch.tv/<slug>/edit donne le même clip", () => {
  const edit = parseClipUrl("https://clips.twitch.tv/AbCd-123_x/edit");
  assert.equal(edit.slug, "AbCd-123_x");
  assert.equal(edit.canonicalUrl, "https://clips.twitch.tv/AbCd-123_x");
  assert.equal(parseClipUrl("https://clips.twitch.tv/create"), null);
});

test("parseClipUrl : la page d'un clip Kick (/<chaîne>/clips/<id>) est reconnue", () => {
  const id = "clip_01M9VCFJTZ2NRF3CW8RBNX8051";
  for (const link of [`https://kick.com/xqc/clips/${id}`, `https://kick.com/xqc/clips/${id}/`, `https://www.kick.com/xqc/clips/${id}?sort=view`]) {
    assert.deepEqual(parseClipUrl(link), { platform: "kick", slug: id, channel: "xqc", canonicalUrl: `https://kick.com/xqc?clip=${id}` }, link);
  }
  for (const link of ["https://kick.com/xqc/clips", "https://kick.com/xqc", "https://kick.com/xqc/videos/123", `https://exemple.com/xqc/clips/${id}`]) {
    assert.equal(parseClipUrl(link), null, link);
  }
});

test("openEditor : ouvre le studio avec sa campagne, sans adresse d'origine (sinon la visite est classée « twitch »)", () => {
  const opened = [];
  globalThis.window = { open: (...args) => { opened.push(args); return null; } };
  try {
    assert.equal(openEditor("https://www.twitch.tv/gotaga/clip/Abc-1_x", "clip_button"), true);
    assert.equal(openEditor("https://exemple.com/", "clip_button"), false);
  } finally {
    delete globalThis.window;
  }
  assert.equal(opened.length, 1);
  const [url, target, features] = opened[0];
  assert.equal(new URL(url).searchParams.get("utm_campaign"), "clip_button");
  assert.equal(target, "_blank");
  assert.deepEqual(features.split(","), ["noopener", "noreferrer"]);
});

test("manifeste : les pages de clips Twitch et Kick chargent la passerelle avant leur bouton", async () => {
  const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
  for (const [match, button] of [["https://www.twitch.tv/*", "js/twitchPlayerButtons.js"], ["https://kick.com/*", "js/kickClipButton.js"]]) {
    const entry = manifest.content_scripts.find((script) => script.matches.includes(match) && script.js.includes(button));
    assert.ok(entry, `${button} absent de ${match}`);
    const handoff = entry.js.indexOf("js/inject/clips-handoff.js");
    assert.ok(handoff >= 0 && handoff < entry.js.indexOf(button), `${match} : passerelle absente ou chargée trop tard`);
  }
});
