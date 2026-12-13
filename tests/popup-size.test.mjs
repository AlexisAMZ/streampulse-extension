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

test("popup size: an edge handle moves one axis, the corner moves both", () => {
  const start = { width: 600, height: 500 };
  assert.deepEqual(size.sizeFromDrag(start, { dx: 37, dy: 13 }, { side: "right", axis: "both" }), { width: 637, height: 513 });
  assert.deepEqual(size.sizeFromDrag(start, { dx: 37, dy: 13 }, { side: "right", axis: "x" }), { width: 637, height: 500 });
  assert.deepEqual(size.sizeFromDrag(start, { dx: 37, dy: 13 }, { side: "right", axis: "y" }), { width: 600, height: 513 });
});

test("popup size: a handle on the left side grows the popup when pulled left", () => {
  const start = { width: 600, height: 500 };
  assert.deepEqual(size.sizeFromDrag(start, { dx: -1, dy: 0 }, { side: "left", axis: "x" }), { width: 601, height: 500 });
  assert.deepEqual(size.sizeFromDrag(start, { dx: 50, dy: -1 }, { side: "left", axis: "both" }), { width: 550, height: 499 });
});

test("popup size: knows when the pull goes past what the browser allows", () => {
  assert.deepEqual(size.overflow({ width: 801, height: 600 }), { width: true, height: false });
  assert.deepEqual(size.overflow({ width: 800, height: 640 }), { width: false, height: true });
  assert.deepEqual(size.overflow({ width: 640, height: 480 }), { width: false, height: false });
  assert.deepEqual(size.overflow({ width: 100, height: 100 }), { width: false, height: false });
});

test("popup size: arrow keys move one pixel, twenty with Shift", () => {
  const start = { width: 600, height: 500 };
  assert.deepEqual(size.sizeFromKey(start, "ArrowRight", { side: "right", shift: false }), { width: 601, height: 500 });
  assert.deepEqual(size.sizeFromKey(start, "ArrowRight", { side: "left", shift: false }), { width: 599, height: 500 });
  assert.deepEqual(size.sizeFromKey(start, "ArrowDown", { side: "left", shift: true }), { width: 600, height: 520 });
  assert.deepEqual(size.sizeFromKey(start, "ArrowUp", { side: "left", shift: false }), { width: 600, height: 499 });
  assert.deepEqual(size.sizeFromKey(start, "Home", { side: "left", shift: false }), { width: 780, height: 600 });
  assert.equal(size.sizeFromKey(start, "Enter", { side: "left", shift: false }), null);
});
