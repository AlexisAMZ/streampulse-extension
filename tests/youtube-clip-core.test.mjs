import { test } from "node:test";
import assert from "node:assert/strict";
import "../js/inject/youtube-clip-core.js";

const core = globalThis.StreamPulseYoutubeClipCore;

test("extractYoutubeVideoId : supporte watch, live, shorts, embed et youtu.be", () => {
  assert.equal(core.extractYoutubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), "dQw4w9WgXcQ");
  assert.equal(core.extractYoutubeVideoId("https://www.youtube.com/watch?v=AbCdEf_1234&t=42s"), "AbCdEf_1234");
  assert.equal(core.extractYoutubeVideoId("https://www.youtube.com/live/LiveId-9876?feature=share"), "LiveId-9876");
  assert.equal(core.extractYoutubeVideoId("https://www.youtube.com/shorts/Short_12345"), "Short_12345");
  assert.equal(core.extractYoutubeVideoId("https://www.youtube.com/embed/Embed_12345"), "Embed_12345");
  assert.equal(core.extractYoutubeVideoId("https://youtu.be/dQw4w9WgXcQ?t=12"), "dQw4w9WgXcQ");
});

test("extractYoutubeVideoId : refuse les pages sans vidéo et les entrées invalides", () => {
  for (const bad of [
    "",
    null,
    undefined,
    42,
    "https://www.youtube.com/",
    "https://www.youtube.com/@gotaga",
    "https://www.youtube.com/results?search_query=test",
    "https://www.twitch.tv/gotaga",
    "https://www.youtube.com/watch?v=a<script>",
  ]) {
    assert.equal(core.extractYoutubeVideoId(bad), null, String(bad));
  }
});

test("buildYoutubeTimestampUrl et buildYoutubeThumbnailUrl", () => {
  assert.equal(
    core.buildYoutubeTimestampUrl("dQw4w9WgXcQ", 0),
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
  );
  assert.equal(
    core.buildYoutubeTimestampUrl("dQw4w9WgXcQ", 125.9),
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=125s"
  );
  assert.equal(core.buildYoutubeTimestampUrl("bad<id>", 10), null);
  assert.equal(
    core.buildYoutubeThumbnailUrl("dQw4w9WgXcQ"),
    "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"
  );
  assert.equal(core.buildYoutubeThumbnailUrl(""), null);
});

test("clampTrimRange : borne début, fin, inversion et durée minimale", () => {
  assert.deepEqual(core.clampTrimRange(-5, 999, 45), { start: 0, end: 45, span: 45 });
  assert.deepEqual(core.clampTrimRange(30, 10, 45), { start: 10, end: 30, span: 20 });
  assert.deepEqual(core.clampTrimRange(44.8, 45, 45, 1), { start: 44, end: 45, span: 1 });
  assert.deepEqual(core.clampTrimRange(2, 2.2, 45, 1), { start: 2, end: 3, span: 1 });
  assert.deepEqual(core.clampTrimRange(0, 10, 0), { start: 0, end: 0, span: 0 });
});

test("presetTrailingRange et isFullClipRange", () => {
  assert.deepEqual(core.presetTrailingRange(50, 15), { start: 35, end: 50, span: 15 });
  assert.deepEqual(core.presetTrailingRange(20, 30), { start: 0, end: 20, span: 20 });
  assert.deepEqual(core.presetTrailingRange(50, null), { start: 0, end: 50, span: 50 });

  assert.equal(core.isFullClipRange(0, 30, 30), true);
  assert.equal(core.isFullClipRange(0.1, 29.9, 30), true);
  assert.equal(core.isFullClipRange(2, 30, 30), false);
  assert.equal(core.isFullClipRange(0, 25, 30), false);
});

test("ping-pong buffer : pickBestRecorderSlot et evaluateBufferRotation", () => {
  const slots = [
    { id: "A", startedAt: 1000, hasChunks: true },
    { id: "B", startedAt: 31000, hasChunks: true },
    { id: "C", startedAt: 500, hasChunks: false },
  ];
  assert.equal(core.pickBestRecorderSlot(slots, 45000)?.id, "A");
  assert.equal(core.pickBestRecorderSlot([], 45000), null);

  assert.deepEqual(core.evaluateBufferRotation(0, 1, 29000, 60), {
    shouldSpawnOverlap: false,
    shouldRetireOldest: false,
    readySeconds: 29,
  });
  assert.deepEqual(core.evaluateBufferRotation(0, 1, 30000, 60), {
    shouldSpawnOverlap: true,
    shouldRetireOldest: false,
    readySeconds: 30,
  });
  assert.deepEqual(core.evaluateBufferRotation(0, 2, 60000, 60), {
    shouldSpawnOverlap: false,
    shouldRetireOldest: true,
    readySeconds: 60,
  });
});

test("pickSupportedMimeType : préfère MP4 puis WebM", () => {
  const mp4 = core.pickSupportedMimeType((m) => m === "video/mp4;codecs=avc1" || m === "video/webm");
  assert.equal(mp4.ext, "mp4");
  assert.equal(mp4.mimeType, "video/mp4;codecs=avc1");

  const webm = core.pickSupportedMimeType((m) => m === "video/webm;codecs=vp9,opus");
  assert.equal(webm.ext, "webm");
  assert.equal(webm.mimeType, "video/webm;codecs=vp9,opus");

  const fallback = core.pickSupportedMimeType(() => false);
  assert.equal(fallback.ext, "webm");
});

test("buildClipFileName : nettoie les caractères interdits et formate la date", () => {
  const date = new Date("2026-12-07T14:05:09.000Z");
  assert.equal(
    core.buildClipFileName("Gotaga", 'Incroyable: "Ace" / Live?', "mp4", date),
    "StreamPulse_Gotaga - Incroyable Ace Live_2026-12-07_14-05-09.mp4"
  );
  assert.equal(
    core.buildClipFileName("", "", "webm", date),
    "StreamPulse_YouTubeClip_2026-12-07_14-05-09.webm"
  );
});

test("formatClipTime et estimateClipTimestamp", () => {
  assert.equal(core.formatClipTime(0), "0:00");
  assert.equal(core.formatClipTime(9.7), "0:09");
  assert.equal(core.formatClipTime(65), "1:05");
  assert.equal(core.estimateClipTimestamp(320, 45, 10), 285);
  assert.equal(core.estimateClipTimestamp(10, 45, 0), 0);
});

test("isLiveOrPremiereContext : vrai uniquement sur live actif ou Première", () => {
  assert.equal(core.isLiveOrPremiereContext({ pathname: "/live/AbCdEf12345" }), true);
  assert.equal(core.isLiveOrPremiereContext({ hasYtpLiveClass: true }), true);
  assert.equal(core.isLiveOrPremiereContext({ liveBadgeVisible: true }), true);
  assert.equal(core.isLiveOrPremiereContext({ premiereBadgeVisible: true }), true);
  assert.equal(core.isLiveOrPremiereContext({ hasLiveBroadcastMeta: true, hasEndDateMeta: false }), true);

  // Rediffusion d'un ancien live (endDate présent) ou vidéo classique : pas de buffer.
  assert.equal(core.isLiveOrPremiereContext({ hasLiveBroadcastMeta: true, hasEndDateMeta: true }), false);
  assert.equal(core.isLiveOrPremiereContext({ pathname: "/watch", hasYtpLiveClass: false, liveBadgeVisible: false }), false);
  assert.equal(core.isLiveOrPremiereContext(null), false);
});
