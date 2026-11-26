"use strict";

const assert = require("node:assert/strict");
require("../src/patch.js");

const { patchSource } = globalThis.FlowPatch;

function test(name, fn) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

test("route-redirect-v2 removes the unsupported-country return", () => {
  const source =
    'function d(){if(!r.isSuccess())return new Vn(_.xC(g,"/age-restricted"));' +
    'if(!r.Ma())return new Vn(_.xC(g,"/unsupported-country"));' +
    'if(!r.Na())return new Vn(_.xC(g,"/age-restricted"));if(!B)return!0;}';
  const result = patchSource(source);
  assert.equal(result.ok, true);
  assert.equal(result.strategy, "route-redirect-v2");
  assert.match(result.source, /if\(!r\.Ma\(\)\)return!0;/);
  assert.equal(result.source.includes('"/unsupported-country"'), false);
  assert.equal(result.source.includes("/age-restricted"), true);
});

test("route-redirect-v2 handles single quotes and nested semicolons", () => {
  const source =
    "function d(){if(!r.Ma())return new Vn(_.xC(g,'/unsupported-country'));" +
    'return!0;}';
  const result = patchSource(source);
  assert.equal(result.ok, true);
  assert.equal(result.strategy, "route-redirect-v2");
  assert.match(result.source, /if\(!r\.Ma\(\)\)return!0;/);
});

test("route-redirect-v2 ignores a decorative string outside a return", () => {
  const source =
    'const label="/unsupported-country";' +
    'if(!r.Ma())return new Vn(_.xC(g,"/unsupported-country"));';
  const result = patchSource(source);
  assert.equal(result.ok, true);
  assert.equal(result.strategy, "route-redirect-v2");
  assert.match(result.source, /const label="\/unsupported-country";/);
  assert.match(result.source, /if\(!r\.Ma\(\)\)return!0;/);
});

test("route-guard-v1 remains available for an unterminated redirect", () => {
  const source =
    'if(!r.Na())return new Vn(_.xC(g,"/age-restricted"));' +
    'if(!r.Ma())return new Vn(_.xC(g,"/unsupported-country"))';
  const result = patchSource(source);
  assert.equal(result.ok, true);
  assert.equal(result.strategy, "route-guard-v1");
  assert.match(result.source, /if\(false\)/);
});

test("known-field-accessor-v1 remains available for old bundles", () => {
  const source = "const x=_.uu(a,31);const y=_.uu(a,32);";
  const result = patchSource(source);
  assert.equal(result.ok, true);
  assert.equal(result.strategy, "known-field-accessor-v1");
  assert.equal(result.source, "const x=true;const y=_.uu(a,32);");
});

test("multiple redirects are rejected instead of guessed", () => {
  const source =
    'if(a)return new Vn(_.xC(g,"/unsupported-country"));' +
    'if(b)return new Vn(_.xC(g,"/unsupported-country"));';
  const result = patchSource(source);
  assert.equal(result.ok, false);
  assert.equal(result.strategy, null);
  assert.match(result.error, /not unique \(found=2\)/);
});

test("empty and non-string input is rejected", () => {
  assert.equal(patchSource("").ok, false);
  assert.equal(patchSource(null).ok, false);
  assert.equal(patchSource(undefined).ok, false);
});

test("an already patched or unrelated bundle returns a diagnostic", () => {
  const result = patchSource("function d(){return!0;}");
  assert.equal(result.ok, false);
  assert.equal(result.strategy, null);
  assert.match(result.error, /not unique/);
});

console.log("patch tests passed");
