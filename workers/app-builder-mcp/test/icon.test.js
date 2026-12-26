// The page shows its own icon, delivered from flisk-sh/flisk-emoji as src/icon.js, and never an old or missing one.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { FAVICON_ICO_BASE64, ICON_SVG, TOUCH_PNG_BASE64 } from "../src/icon.js";

globalThis.caches ??= { default: { async match() {}, async put() {}, async delete() {} } };

const get = (path) => worker.fetch(new Request(`https://build.flisk.si${path}`), {}, { waitUntil() {} });
const base64 = async (path) => Buffer.from(await (await get(path)).arrayBuffer()).toString("base64");

test("the tab, phone and header icons are the delivered Build Me an App icon", async () => {
  assert.match(ICON_SVG, /aria-label="Build Me an App"/);
  assert.equal(await (await get("/icon.svg")).text(), ICON_SVG);
  assert.equal(await base64("/favicon.ico"), FAVICON_ICO_BASE64);
  assert.equal(await base64("/apple-touch-icon.png"), TOUCH_PNG_BASE64);
  const html = await (await get("/")).text();
  for (const link of ['<link rel="icon" href="/favicon.ico"', '<link rel="icon" href="/icon.svg"', '<link rel="apple-touch-icon" href="/apple-touch-icon.png"', '<img src="/icon.svg"']) {
    assert.ok(html.includes(link), link);
  }
});
