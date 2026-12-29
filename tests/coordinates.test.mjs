import test from "node:test";
import assert from "node:assert/strict";
import { formatDms, parseDms } from "../lib/coordinates.ts";

test("decimal and DMS coordinates describe the same point", () => {
  assert.equal(parseDms("34 00 54 N", "latitude"), "34.015");
  assert.equal(parseDms("71°31'30\"E", "longitude"), "71.525");
  for (const axis of ["latitude", "longitude"]) {
    for (const v of ["-12.345678", "0", "34.015", "71.525", "90"]) {
      assert.equal(parseDms(formatDms(v, axis), axis), v);
    }
  }
  assert.equal(formatDms("33.999999999", "latitude"), "34° 0′ 0″ N");
});

test("rejects invalid angles, mismatched hemispheres and incomplete inputs", () => {
  for (const v of ["90 0 1 N", "34 60 0", "34 0 60", "34 5", "34 0 1 W"]) {
    assert.equal(parseDms(v, "latitude"), "");
  }
  assert.equal(parseDms("180 0 1 E", "longitude"), "");
  assert.equal(formatDms("", "latitude"), "");
});
