import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate, estimate, reconstruct, group } from "../src/model.ts";
import worker from "../public/_worker.js";

const sub = (time: number, verdict = "OK", start = 100) => ({
  id: time,
  contestId: 1,
  creationTimeSeconds: time,
  author: { participantType: "VIRTUAL", startTimeSeconds: start },
  problem: { index: "A" },
  verdict,
});
const table = {
  contest: { name: "Test", type: "CF", durationSeconds: 7200 },
  problems: [{ index: "A", points: 500 }],
  rows: [
    {
      points: 1,
      penalty: 15,
      problemResults: [
        { points: 1, rejectedAttemptCount: 1, bestSubmissionTimeSeconds: 300 },
      ],
    },
  ],
};
const run = group([
  sub(700),
  sub(200, "WRONG_ANSWER"),
  sub(190, "COMPILATION_ERROR"),
  sub(7300),
])[0];
const details = reconstruct(run, table)!;
test("CF timing, ICPC inferred penalty and repeated sessions", () => {
  assert.equal(details.score, 430);
  assert.equal(details.solved, 1);
  assert.equal(
    reconstruct(run, { ...table, contest: { ...table.contest, type: "ICPC" } })
      ?.penalty,
    20,
  );
  assert.equal(group([sub(100), sub(200, "OK", 200)]).length, 2);
  assert.equal(group([sub(100, "OK", 0), sub(172901, "OK", 0)]).length, 2);
});
const rows = [0, 1, 2, 3, 99, 4].map((n) => ({
  rank: 1,
  handle: String(n),
  oldRating: 1400,
  newRating: 1400 + n,
}));
test("stable five-neighbor selection, trimming and ties-to-even rounding", () => {
  assert.equal(estimate(1400, 1, rows).delta, 2);
  assert.equal(estimate(1400, 1, rows.slice(0, 2)).delta, 0);
  assert.equal(estimate(1400, 1, rows.slice(1, 3)).delta, 2);
  assert.equal(estimate(100, 2, rows).delta, 1);
});
test("legacy vs modern, VP exclusions, missing change stops simulation", () => {
  const vp = { cid: 1, key: "VP:1:1", ts: 1, rank: 1, name: "A", details };
  const real = { cid: 2, key: "REAL:2:2", ts: 1700000000, rank: 1, name: "B" };
  const changes = new Map([[2, rows]]);
  assert.equal(simulate([vp, real], changes, new Set()).missing, vp.key);
  const out = simulate([vp, real], changes, new Set([vp.key]));
  assert.deepEqual(
    out.history.map((x) => x.rating),
    [0, 502],
  );
  changes.set(1, rows);
  assert.equal(simulate([vp, real], changes, new Set()).rating, 104);
  assert.equal(simulate([vp, real], changes, new Set(), false).rating, 102);
  const six = Array.from({ length: 6 }, (_, i) => ({
    ...real,
    key: String(i),
  }));
  assert.deepEqual(
    simulate(six, changes, new Set()).history.map((x) => x.rating),
    [502, 854, 1106, 1258, 1360, 1412],
  );
});
test("proxy only accepts whitelisted public read methods and valid parameters", async () => {
  for (const path of [
    "user.info?handles=x",
    "contest.standings?contestId=-1",
    "user.rating?handle=x%26y",
  ]) {
    const response = await worker.fetch(
      new Request("https://example.org/api/" + path),
    );
    assert.ok([400, 404].includes(response.status));
  }
});

test("official history decays VP impact on official rounds and respects exclusions", () => {
  const a = {
    key: "a",
    ts: 1700000000,
    name: "A",
    cid: 10,
    rank: 1,
    officialDelta: 500,
  };
  const b = { key: "b", ts: a.ts + 1, name: "B", cid: 11, rank: 1, details };
  const c = { ...a, key: "c", ts: b.ts + 1, officialDelta: 340 };
  const changes = new Map([[11, rows]]);
  const events = [a, b, c];
  const path = simulate(events, changes, new Set());
  assert.deepEqual(
    path.history.map((x) => x.rating),
    [500, 502, 842],
  );
  const later = simulate(
    [...events, { ...c, ts: c.ts + 1, key: "d", officialDelta: 0 }],
    changes,
    new Set(),
  );
  assert.equal(later.rating, 841);
  assert.equal(simulate(events, changes, new Set(), false).rating, 840);
  assert.equal(simulate(events, new Map(), new Set(["b"])).rating, 840);
  assert.equal(simulate(events, new Map(), new Set()).missing, "b");
});

test("parallel cache misses cannot trigger upstream requests", async (t) => {
  t.mock.method(globalThis, "fetch", () => {
    throw Error("unexpected upstream request");
  });
  const before = globalThis.caches;
  try {
    globalThis.caches = { default: { match: async () => undefined } };
    const response = await worker.fetch(
      new Request(
        "https://example.org/api/contest.ratingChanges?contestId=2&cached=1",
      ),
    );
    assert.equal(response.status, 204);
    assert.equal(fetch.mock.callCount(), 0);
  } finally {
    if (before) globalThis.caches = before;
    else delete globalThis.caches;
  }
});
