import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import worker, { startBadges, startBot, startCilytics, startVideos } from "../src/index.js";

const at = (hour) => Date.UTC(2026, 10, 9, hour, 17);

function recorder(status = 204, text = "") {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return new Response(status === 204 ? null : text, { status });
  };
  return { calls, fetchImpl };
}

test("a bot hour handles claims and syncs levels, on main", async () => {
  const { calls, fetchImpl } = recorder();
  assert.equal(await startBot(at(10), "tok", fetchImpl), true);
  assert.match(calls[0].url, /repos\/flisk-sh\/flisk-cli\/actions\/workflows\/discord-founding-role\.yml\/dispatches$/);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.headers.Authorization, "Bearer tok");
  assert.deepEqual(calls[0].body, { ref: "main", inputs: { claims_only: "false" } });
});

test("the bot starts once every 5 hours, at UTC hours 0, 5, 10, 15 and 20", async () => {
  const hours = [];
  for (let hour = 0; hour < 24; hour++) {
    const { calls, fetchImpl } = recorder();
    if (await startBot(at(hour), "tok", fetchImpl)) hours.push(hour);
    else assert.equal(calls.length, 0);
  }
  assert.deepEqual(hours, [0, 5, 10, 15, 20]);
});

test("a missing token fails loudly without calling GitHub", async () => {
  const { calls, fetchImpl } = recorder();
  await assert.rejects(startBot(at(10), undefined, fetchImpl), /GITHUB_DISPATCH_TOKEN is not set/);
  assert.equal(calls.length, 0);
});

test("a GitHub error fails the run with its status", async () => {
  const { fetchImpl } = recorder(403, "nope");
  await assert.rejects(startBot(at(10), "tok", fetchImpl), /GitHub answered 403: nope/);
});

test("Cilytics starts on its main branch", async () => {
  const { calls, fetchImpl } = recorder();
  await startCilytics("tok", fetchImpl);
  assert.match(calls[0].url, /repos\/flisk-sh\/cilytics\/actions\/workflows\/cilytics\.yml\/dispatches$/);
  assert.deepEqual(calls[0].body, { ref: "main" });
});

test("the badges build starts on its main branch", async () => {
  const { calls, fetchImpl } = recorder();
  assert.equal(await startBadges(at(6), "tok", fetchImpl), true);
  assert.match(calls[0].url, /repos\/flisk-sh\/badges\/actions\/workflows\/badges\.yml\/dispatches$/);
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(calls[0].body, { ref: "main" });
});

test("the badges build starts once every 6 hours, at UTC hours 0, 6, 12 and 18", async () => {
  const hours = [];
  for (let hour = 0; hour < 24; hour++) {
    const { calls, fetchImpl } = recorder();
    if (await startBadges(at(hour), "tok", fetchImpl)) hours.push(hour);
    else assert.equal(calls.length, 0);
  }
  assert.deepEqual(hours, [0, 6, 12, 18]);
});

test("the video run starts on its main branch, every 2 hours", async () => {
  const hours = [];
  for (let hour = 0; hour < 24; hour++) {
    const { calls, fetchImpl } = recorder();
    if (await startVideos(at(hour), "tok", fetchImpl)) {
      hours.push(hour);
      assert.match(calls[0].url, /repos\/flisk-sh\/videos\/actions\/workflows\/grow-documentaries\.yml\/dispatches$/);
      assert.deepEqual(calls[0].body, { ref: "main" });
    } else assert.equal(calls.length, 0);
  }
  assert.deepEqual(hours, [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22]);
});

test("a videos error fails its own promise with the status", async () => {
  const { fetchImpl } = recorder(403, "no access");
  await assert.rejects(startVideos(at(2), "tok", fetchImpl), /GitHub answered 403: no access/);
});

test("a badges error fails its own promise with the status", async () => {
  const { fetchImpl } = recorder(403, "no access");
  await assert.rejects(startBadges(at(6), "tok", fetchImpl), /GitHub answered 403: no access/);
});

test("a Cilytics error fails its own promise with the status", async () => {
  const { fetchImpl } = recorder(404, "Not Found");
  await assert.rejects(startCilytics("tok", fetchImpl), /GitHub answered 404: Not Found/);
});

for (const [hour, expected] of [[11, 1], [15, 2], [0, 4]]) {
  test(`the scheduled handler waits for every start at hour ${hour}`, async () => {
    const waited = [];
    const urls = [];
    const real = globalThis.fetch;
    globalThis.fetch = async (url) => { urls.push(url); return new Response(null, { status: 204 }); };
    try {
      worker.scheduled(
        { scheduledTime: at(hour) },
        { GITHUB_DISPATCH_TOKEN: "tok" },
        { waitUntil: (promise) => waited.push(promise) },
      );
      assert.equal(waited.length, 4);
      await Promise.all(waited);
      assert.equal(urls.length, expected);
    } finally {
      globalThis.fetch = real;
    }
  });
}

test("a failing Cilytics start does not stop the other starts", async () => {
  const waited = [];
  const urls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url) => {
    urls.push(url);
    return url.includes("cilytics") ? new Response("Not Found", { status: 404 }) : new Response(null, { status: 204 });
  };
  try {
    worker.scheduled({ scheduledTime: at(15) }, { GITHUB_DISPATCH_TOKEN: "tok" }, { waitUntil: (p) => waited.push(p) });
    const results = await Promise.allSettled(waited);
    assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled", "fulfilled"]);
    assert.equal(urls.filter((u) => u.includes("discord-founding-role")).length, 1);
  } finally {
    globalThis.fetch = real;
  }
});

test("the timer is hourly, the workflow has no schedule of its own, and the README states the cadence (#238)", () => {
  const workflow = readFileSync(
    new URL("../../../.github/workflows/discord-founding-role.yml", import.meta.url),
    "utf8",
  );
  const wrangler = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

  assert.match(wrangler, /^crons = \["17 \* \* \* \*"\]$/m);
  assert.doesNotMatch(workflow, /^\s*schedule:/m);
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /workers\/discord-bot-trigger/);
  assert.match(readme, /every \*\*5 hours\*\*/);
  assert.match(readme, /5 billed GitHub Actions minutes\/day/);
});
