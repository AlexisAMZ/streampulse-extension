import test from "node:test";
import assert from "node:assert/strict";
import "../js/popup-size-boot.js";

const size = globalThis.StreamPulsePopupSize;

test("popup size: missing or broken values fall back to the V7 size", () => {
  assert.deepEqual(size.clampSize(null), { width: 780, height: 600 });
  assert.deepEqual(size.clampSize("780x600"), { width: 780, height: 600 });
  assert.deepEqual(size.clampSize({ width: "abc", height: Number.NaN }), { width: 780, height: 600 });
});

test("popup size: stays inside the toolbar popup limits", () => {
  assert.deepEqual(size.clampSize({ width: 2000, height: 1200 }), { width: 800, height: 600 });
  assert.deepEqual(size.clampSize({ width: 100, height: 100 }), { width: 400, height: 420 });
  assert.deepEqual(size.clampSize({ width: 512.6, height: 480.2 }), { width: 513, height: 480 });
});

test("popup size: the detached window has a floor but no ceiling", () => {
  assert.deepEqual(size.clampWindowSize(undefined), { width: 1120, height: 760 });
  assert.deepEqual(size.clampWindowSize({ width: 1900, height: 1100 }), { width: 1900, height: 1100 });
  assert.deepEqual(size.clampWindowSize({ width: 200, height: 200 }), { width: 400, height: 420 });
});

test("popup size: reads storage defensively", () => {
  const storage = (value) => ({ getItem: () => value });
  assert.deepEqual(size.readStored(storage('{"width":500,"height":480}'), size.STORAGE_KEY), { width: 500, height: 480 });
  assert.equal(size.readStored(storage("{broken"), size.STORAGE_KEY), null);
  assert.equal(size.readStored({ getItem: () => { throw new Error("denied"); } }, size.STORAGE_KEY), null);
  assert.equal(size.readStored(null, size.STORAGE_KEY), null);
});

test("popup size: only ?layout=window fills the window", () => {
  assert.equal(size.isFillLayout("?layout=window"), true);
  assert.equal(size.isFillLayout("?menu=data&layout=window"), true);
  assert.equal(size.isFillLayout("?menu=data"), false);
  assert.equal(size.isFillLayout(""), false);
});
