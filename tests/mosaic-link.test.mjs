import test from "node:test";
import assert from "node:assert/strict";
import { MOSAIC_MAX, buildMosaicUrl, mosaicEntry } from "../js/mosaic-link.js";

const live = (sessionId = "s1") => ({ active: { isLive: true, sessionId } });
const twitch = (handle) => ({ id: `twitch:${handle}`, platform: "twitch", handle });

test("mosaïque : une entrée par plateforme lisible", () => {
  assert.equal(mosaicEntry({ platform: "twitch", handle: "Tarnwick" }, live()), "t:tarnwick");
  assert.equal(mosaicEntry({ platform: "kick", handle: "brume-play" }, live()), "k:brume-play");
  // YouTube : la vidéo du live en cours (elle porte aussi le chat), sinon la chaîne.
  assert.equal(mosaicEntry({ platform: "youtube", handle: "solenne" }, live("dQw4w9WgXcQ")), "y:dQw4w9WgXcQ");
  assert.equal(mosaicEntry({ platform: "youtube", handle: "UCabcdefghijklmnopqrstuv" }, live(null)), "y:UCabcdefghijklmnopqrstuv");
});

test("mosaïque : ce qui ne peut pas s'afficher est écarté", () => {
  assert.equal(mosaicEntry({ platform: "youtube", handle: "solenne" }, live(null)), null);
  assert.equal(mosaicEntry({ platform: "chzzk", handle: "0123456789abcdef0123456789abcdef" }, live()), null);
  assert.equal(mosaicEntry({ platform: "twitch", handle: "a b<script>" }, live()), null);
  assert.equal(mosaicEntry(null, live()), null);
});

test("mosaïque : l'adresse porte les lives dans le fragment, jamais dans la requête", () => {
  const streamers = [twitch("tarnwick"), { id: "kick:brumeplay", platform: "kick", handle: "brumeplay" }];
  const statuses = { "twitch:tarnwick": live(), "kick:brumeplay": live() };
  assert.equal(buildMosaicUrl(streamers, statuses, "pt-BR"), "https://streampulse.tech/mosaique?lang=pt-br#t:tarnwick,k:brumeplay");
});

test("mosaïque : il faut au moins deux lives affichables", () => {
  const streamers = [twitch("tarnwick"), { id: "chzzk:x", platform: "chzzk", handle: "x" }];
  assert.equal(buildMosaicUrl(streamers, { "twitch:tarnwick": live(), "chzzk:x": live() }, "fr"), null);
  assert.equal(buildMosaicUrl([], {}, "fr"), null);
});

test("mosaïque : neuf lives au plus, sans doublon, dans l'ordre reçu", () => {
  const streamers = [...Array.from({ length: 12 }, (_, i) => twitch(`chan${i}`)), twitch("chan0")];
  const statuses = Object.fromEntries(streamers.map((s) => [s.id, live()]));
  const hash = buildMosaicUrl(streamers, statuses, "en").split("#")[1].split(",");
  assert.equal(hash.length, MOSAIC_MAX);
  assert.deepEqual(hash.slice(0, 2), ["t:chan0", "t:chan1"]);
});

test("mosaïque : une langue inattendue n'entre pas dans l'adresse", () => {
  const streamers = [twitch("a"), twitch("b")];
  const statuses = { "twitch:a": live(), "twitch:b": live() };
  assert.equal(buildMosaicUrl(streamers, statuses, "fr&x=<1>"), "https://streampulse.tech/mosaique#t:a,t:b");
});

test("mosaïque : un streamer YouTube voyage avec son nom, encodé", () => {
  const streamer = { platform: "youtube", handle: "solenne", displayName: "Solenne, la vraie" };
  assert.equal(mosaicEntry(streamer, live("dQw4w9WgXcQ")), "y:dQw4w9WgXcQ~Solenne%2C%20la%20vraie");
  assert.equal(mosaicEntry({ ...streamer, displayName: "x".repeat(90) }, live("dQw4w9WgXcQ")), `y:dQw4w9WgXcQ~${"x".repeat(40)}`);
});
