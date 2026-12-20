export type Change = {
  oldRating: number;
  newRating: number;
  rank: number;
  handle: string;
};
export type Official = Change & {
  contestId: number;
  contestName: string;
  ratingUpdateTimeSeconds: number;
};
export type Submission = {
  id: number;
  contestId: number;
  creationTimeSeconds: number;
  author: { participantType: string; startTimeSeconds?: number };
  problem: { index: string };
  verdict?: string;
};
type Result = {
  points: number;
  rejectedAttemptCount?: number;
  bestSubmissionTimeSeconds?: number;
};
export type Standings = {
  contest: { name: string; type: string; durationSeconds: number };
  problems: { index: string; points?: number }[];
  rows: { points: number; penalty: number; problemResults: Result[] }[];
};
export type Round = {
  key: string;
  cid: number;
  ts: number;
  name: string;
  rank: number;
  officialDelta?: number;
  details?: NonNullable<ReturnType<typeof reconstruct>>;
};
export type Run = { cid: number; start: number; items: Submission[] };

export function group(submissions: Submission[]) {
  const runs = new Map<string, Run>(),
    fallback = new Map<number, number[]>();
  for (const sub of submissions
    .filter((s) => s.author?.participantType === "VIRTUAL")
    .sort((a, b) => a.creationTimeSeconds - b.creationTimeSeconds)) {
    const { contestId: cid, creationTimeSeconds: ts } = sub;
    if (!Number.isInteger(cid) || !Number.isInteger(ts)) continue;
    let start = sub.author.startTimeSeconds;
    if (!start || start < 0) {
      const old = fallback.get(cid);
      start = old && ts - old[1] <= 172800 ? old[0] : ts;
      fallback.set(cid, [start, ts]);
    }
    const key = cid + ":" + start;
    if (!runs.has(key)) runs.set(key, { cid, start, items: [] });
    runs.get(key)!.items.push(sub);
  }
  return [...runs.values()].sort((a, b) => a.start - b.start || a.cid - b.cid);
}

function penaltyRate(rows: Standings["rows"]) {
  let votes = 0;
  for (const row of rows) {
    let wrong = 0,
      minutes = 0;
    for (const p of row.problemResults)
      if (p.points > 0) {
        wrong += p.rejectedAttemptCount ?? 0;
        minutes += Math.floor((p.bestSubmissionTimeSeconds ?? 0) / 60);
      }
    if (!wrong) continue;
    const rate = (row.penalty - minutes) / wrong;
    if (Math.abs(rate - 10) <= 1) votes++;
    if (Math.abs(rate - 20) <= 1) votes--;
  }
  return votes > 0 ? 10 : 20;
}
export function reconstruct({ start, items }: Run, standings: Standings) {
  const { contest, rows, problems } = standings;
  const { type = "CF", durationSeconds: duration = 7200 } = contest;
  if (!["ICPC", "CF"].includes(type) || duration <= 0) return null;
  const wrong = new Map<string, number>(),
    solved = new Map<
      string,
      { problem: string; minute: number; wrong_attempts: number }
    >();
  for (const s of items) {
    const time = s.creationTimeSeconds - start,
      id = s.problem?.index;
    if (time < 0 || time >= duration || !id || solved.has(id)) continue;
    const n = wrong.get(id) ?? 0;
    if (s.verdict === "OK")
      solved.set(id, {
        problem: id,
        minute: Math.floor(time / 60),
        wrong_attempts: n,
      });
    else if (
      s.verdict &&
      !["COMPILATION_ERROR", "TESTING", "SKIPPED"].includes(s.verdict)
    )
      wrong.set(id, n + 1);
  }
  const accepted = [...solved.values()].sort((a, b) =>
    a.problem.localeCompare(b.problem),
  );
  const icpc = type === "ICPC",
    rate = icpc ? penaltyRate(rows) : 0;
  const penalty = icpc
    ? accepted.reduce((v, p) => v + p.minute + p.wrong_attempts * rate, 0)
    : null;
  const score = icpc
    ? accepted.length
    : accepted.reduce((v, p) => {
        const full = problems.find((q) => q.index === p.problem)?.points ?? 0;
        return (
          v +
          Math.max(
            0.3 * full,
            full -
              Math.floor((120 * full * p.minute) / (250 * (duration / 60))) -
              50 * p.wrong_attempts,
          )
        );
      }, 0);
  let rank = 1;
  for (const row of rows)
    if (
      row.points > score ||
      (penalty !== null && row.points === score && row.penalty < penalty)
    )
      rank++;
  return {
    rank,
    score: +score.toFixed(2),
    penalty,
    scoring: type,
    solved: solved.size,
    problems: accepted,
  };
}

// Preserve the API tie order, keeping only the five closest candidates.
export function estimate(rating: number, rank: number, rows: Change[]) {
  const near = rows.some((r) => Math.abs(r.oldRating - rating) < 300);
  const proxies: (Change & { distance: number; adjusted: number })[] = [];
  for (const r of rows) {
    const gap = Math.abs(r.oldRating - rating);
    if (near && gap >= 300) continue;
    const distance = gap * 0.8 + Math.abs(r.rank - rank) * 1.5;
    if (proxies.length === 5 && distance >= proxies[4].distance) continue;
    const i = proxies.findIndex((p) => p.distance > distance);
    proxies.splice(i < 0 ? proxies.length : i, 0, {
      ...r,
      distance,
      adjusted: r.newRating - r.oldRating + Math.sign(r.rank - rank),
    });
    if (proxies.length > 5) proxies.pop();
  }
  const values = proxies.map((p) => p.adjusted).sort((a, b) => a - b);
  const kept = values.length >= 3 ? values.slice(1, -1) : values;
  const mean = kept.reduce((a, b) => a + b, 0) / kept.length;
  const floor = Math.floor(mean);
  const delta =
    mean - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(mean);
  return { delta, proxies };
}

export function simulate(
  events: Round[],
  changes: Map<number, Change[]>,
  excluded: Set<string>,
  includeVP = true,
) {
  const modern =
    (events.find((e) => !e.details || !excluded.has(e.key))?.ts ?? 0) >=
    1590969600;
  let internal = modern ? 1400 : 100,
    count = 0,
    rating = 0;
  const hasOfficialHistory = events.some((e) => e.officialDelta !== undefined);
  let official = 0,
    impact = 0;
  const adjustment = () =>
    modern ? ([1400, 900, 550, 300, 150, 50][count] ?? 0) : 0;
  const history: {
    key: string;
    rating: number;
    delta: number;
    model: number;
    proxies: ReturnType<typeof estimate>["proxies"];
    unrated: boolean;
    ts: number;
  }[] = [];
  for (const e of events) {
    if (e.details && !includeVP) continue;
    const unrated = !!e.details && excluded.has(e.key);
    // Estimate the change in official delta at the simulated starting rating.
    // Keep a fractional impact so small gaps decay rather than sticking at one point.
    if (e.officialDelta !== undefined) {
      official += e.officialDelta;
      impact *= 0.75;
      const delta = official + Math.round(impact) - rating;
      rating += delta;
      count++;
      internal = rating + adjustment();
      history.push({
        key: e.key,
        rating,
        delta,
        model: delta,
        proxies: [],
        unrated: false,
        ts: e.ts,
      });
      continue;
    }
    const rows = changes.get(e.cid);
    if (!unrated && !rows?.length) return { history, rating, missing: e.key };
    const { delta, proxies } = unrated
      ? { delta: 0, proxies: [] }
      : estimate(internal, e.rank, rows!);
    const before = rating;
    if (hasOfficialHistory) {
      impact += delta;
      internal += delta;
      rating += delta;
    } else if (!unrated) {
      internal += delta;
      count++;
    }
    if (!hasOfficialHistory) rating = count ? internal - adjustment() : 0;
    history.push({
      key: e.key,
      rating,
      delta: rating - before,
      model: delta,
      proxies,
      unrated,
      ts: e.ts,
    });
  }
  return { history, rating, missing: "" };
}
