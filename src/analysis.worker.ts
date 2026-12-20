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
let fresh = false,
  updated = 0;
let next = 0;
let queue = Promise.resolve();
function pace() {
  queue = queue.then(async () => {
    await sleep(Math.max(0, next - Date.now()));
    next = Date.now() + 2100;
  });
  return queue;
}
async function get<T>(
  method: string,
  param: string,
  personal = false,
): Promise<T> {
  const url = "/api/" + method + "?" + param;
  const db = await cache;
  const hit = await db?.match(url).catch(() => null);
  const ttl = personal ? 300 : method === "contest.list" ? 86400 : 2592000;
  if (
    !(personal && fresh) &&
    hit &&
    Date.now() - Number(hit.headers.get("saved")) < ttl * 1000
  )
    return hit.json();
  // Edge cache reads don't consume the upstream request quota.
  let cached: Response | undefined;
  if (!personal) {
    cached = await fetch(url + "&cached=1", {
      signal: AbortSignal.timeout(4500),
    }).catch(() => undefined);
  }
  for (let i = 0; ; i++) {
    try {
      let r: Response;
      if (i === 0 && cached?.status === 200) r = cached;
      else {
        await pace();
        const direct = i === 1;
        r = await fetch(direct ? "https://codeforces.com" + url : url, {
          signal: AbortSignal.timeout(
            i === 0 ? (method === "user.rating" ? 6000 : 20000) : 45000,
          ),
        });
      }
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
function compute(keys: string[], recomputed = false) {
  const excluded = new Set(keys);
  const withVP = simulate(events, changes, excluded);
  const missing = events.filter((e) => e.key === withVP.missing);
  send({
    keys,
    updated,
    recomputed,
    result: {
      events,
      official,
      withVP,
      warnings,
      missing,
      blocked,
    },
  });
}

async function loadContests(
  ids: number[],
  stage: number,
  read: (cid: number) => Promise<void>,
) {
  let index = 0,
    done = 0;
  async function consume() {
    while (index < ids.length) {
      const cid = ids[index++];
      send({ stage, i: done + 1, total: ids.length, cid });
      await read(cid);
      done++;
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, ids.length) }, consume));
}

async function load(handle: string, keys: string[]) {
  const param = "handle=" + encodeURIComponent(handle);
  send({ stage: 0 });
  const [ratings, submissions] = await Promise.all([
    get<Official[]>("user.rating", param, true).then((rows) => {
      send({ summary: rows });
      return rows;
    }),
    get<Submission[]>("user.status", param, true),
  ]);
  official = ratings;

  const runs = group(submissions).filter((r) => r.cid < 100000);
  if (!runs.length && !official.length) {
    compute(keys);
    return;
  }
  const starts = new Map<number, number>();
  if (runs.length) {
    try {
      const list = await get<{ id: number; startTimeSeconds: number }[]>(
        "contest.list",
        "gym=false",
      );
      for (const c of list) starts.set(c.id, c.startTimeSeconds);
    } catch (e) {
      warnings.push(String(e));
    }
  }
  events = official.map((r, i) => ({
    key: "REAL:" + r.contestId + ":" + r.ratingUpdateTimeSeconds,
    cid: r.contestId,
    ts: starts.get(r.contestId) || r.ratingUpdateTimeSeconds,
    name: r.contestName,
    rank: r.rank,
    officialDelta: r.newRating - (official[i - 1]?.newRating ?? 0),
  }));
  if (runs.length && events.some((e) => !starts.has(e.cid)))
    warnings.push("contest.list → ratingUpdateTimeSeconds");
  const ids = [...new Set(runs.map((r) => r.cid))];
  await loadContests(ids, 1, async (cid) => {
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
    if (!events.some((e) => e.cid === cid && e.details)) return;
    send({ preview: events.filter((e) => e.details).slice(-10) });
    try {
      changes.set(
        cid,
        await get<Change[]>("contest.ratingChanges", "contestId=" + cid),
      );
    } catch (e) {
      warnings.push("#" + cid + " · " + e);
    }
  });
  events.sort((a, b) => a.ts - b.ts || (a.key < b.key ? -1 : 1));
  updated = Date.now();
  compute(keys);
}
self.onmessage = async ({ data: { handle, keys, action, fresh: refresh } }) => {
  try {
    if (action === "compute") compute(keys, true);
    else {
      fresh = !!refresh;
      await load(handle, keys);
    }
  } catch (e) {
    send({ error: String(e) });
  }
};
