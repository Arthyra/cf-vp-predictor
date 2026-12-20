import {
  group,
  reconstruct,
  simulate,
  type Round,
  type Change,
  type Submission,
  type Standings,
  type Official,
} from "./model.ts";

const send = (data: unknown) => self.postMessage(data);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const cache = self.caches?.open("cfvp-responses-v1").catch(() => null);
let next = 0;
async function get<T>(
  method: string,
  param: string,
  personal = false,
): Promise<T> {
  const url = "/api/" + method + "?" + param;
  const db = await cache;
  const hit = await db?.match(url).catch(() => null);
  const ttl = personal ? 300 : method === "contest.list" ? 86400 : 2592000;
  if (hit && Date.now() - Number(hit.headers.get("saved")) < ttl * 1000)
    return hit.json();
  for (let i = 0; ; i++) {
    await sleep(Math.max(0, next - Date.now()));
    next = Date.now() + 2100;
    try {
      const direct = personal ? i !== 1 : i === 1;
      const r = await fetch(direct ? "https://codeforces.com" + url : url, {
        signal: AbortSignal.timeout(65000),
      });
      const body = await r.text();
      if (!r.headers.get("Content-Type")?.includes("json"))
        throw Error(body.slice(0, 100) || String(r.status));
      const payload = JSON.parse(body);
      if (payload.status !== "OK")
        throw Error(payload.comment || String(r.status));
      let value = payload.result;
      if (method === "contest.ratingChanges")
        value = value.map(({ handle, rank, oldRating, newRating }: Change) => ({
          handle,
          rank,
          oldRating,
          newRating,
        }));
      if (method === "contest.standings") {
        const icpc = value.contest.type === "ICPC";
        value.rows = value.rows.map(
          ({ points, penalty, problemResults }: Standings["rows"][number]) =>
            icpc
              ? {
                  points,
                  penalty,
                  problemResults: problemResults.filter((p) => p.points > 0),
                }
              : { points },
        );
      }
      if (method === "user.status")
        value = value.filter(
          (s: Submission) => s.author?.participantType === "VIRTUAL",
        );
      if (db && (!Array.isArray(value) || value.length || personal)) {
        await db
          .put(
            url,
            new Response(JSON.stringify(value), {
              headers: { saved: String(Date.now()) },
            }),
          )
          .catch(() => {});
      }
      return value;
    } catch (e) {
      if (i >= 2 || /not found|not available|invalid handle/i.test(String(e)))
        throw Error(method + " · " + String(e));
      await sleep(2200 * (i + 1));
    }
  }
}

let events: Round[] = [],
  official: Official[] = [],
  warnings: string[] = [],
  blocked = false;
const changes = new Map<number, Change[]>();
function compute(keys: string[]) {
  const excluded = new Set(keys);
  const withVP = simulate(events, changes, excluded);
  const baseline = simulate(events, changes, excluded, false);
  const missing = events.filter((e) =>
    [withVP.missing, baseline.missing].includes(e.key),
  );
  send({
    result: { events, official, withVP, baseline, warnings, missing, blocked },
  });
}

async function load(handle: string, keys: string[]) {
  const param = "handle=" + encodeURIComponent(handle);
  send({ stage: 0 });
  official = await get("user.rating", param, true);
  const runs = group(
    await get<Submission[]>("user.status", param, true),
  ).filter((r) => r.cid < 100000);
  if (!runs.length && !official.length) {
    compute(keys);
    return;
  }
  const starts = new Map<number, number>();
  try {
    const list = await get<{ id: number; startTimeSeconds: number }[]>(
      "contest.list",
      "gym=false",
    );
    for (const c of list) starts.set(c.id, c.startTimeSeconds);
  } catch (e) {
    warnings.push(String(e));
  }
  events = official.map((r) => ({
    key: "REAL:" + r.contestId + ":" + r.ratingUpdateTimeSeconds,
    cid: r.contestId,
    ts: starts.get(r.contestId) || r.ratingUpdateTimeSeconds,
    name: r.contestName,
    rank: r.rank,
  }));
  if (events.some((e) => !starts.has(e.cid)))
    warnings.push("contest.list → ratingUpdateTimeSeconds");
  const ids = [...new Set(runs.map((r) => r.cid))];
  for (const [i, cid] of ids.entries()) {
    send({ stage: 1, i: i + 1, total: ids.length, cid });
    try {
      const table = await get<Standings>(
        "contest.standings",
        "contestId=" + cid,
      );
      for (const run of runs.filter((r) => r.cid === cid)) {
        const details = reconstruct(run, table);
        if (!details) throw Error(table.contest.type);
        events.push({
          key: "VP:" + cid + ":" + run.start,
          ts: run.start,
          cid,
          rank: details.rank,
          name: table.contest.name,
          details,
        });
      }
    } catch (e) {
      blocked = true;
      warnings.push("#" + cid + " · " + e);
    }
  }
  events.sort((a, b) => a.ts - b.ts || (a.key < b.key ? -1 : 1));
  const all = [...new Set(events.map((e) => e.cid))];
  send({ preview: events.slice(0, 10) });
  for (const [i, cid] of all.entries()) {
    send({ stage: 2, i: i + 1, total: all.length, cid });
    try {
      const rows = await get<Change[]>(
        "contest.ratingChanges",
        "contestId=" + cid,
      );
      changes.set(cid, rows);
    } catch (e) {
      warnings.push("#" + cid + " · " + e);
    }
  }
  compute(keys);
}
self.onmessage = async ({ data: { handle, keys, action } }) => {
  try {
    if (action === "compute") compute(keys);
    else await load(handle, keys);
  } catch (e) {
    send({ error: String(e) });
  }
};
