import { memo, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Round, type Official, type simulate } from "./model.ts";
import type { Series } from "./Chart";
import "./style.css";
import Chart from "./Chart";
const emptySeries: Series[] = [];
type Path = ReturnType<typeof simulate>;
type Data = {
  events: Round[];
  official: Official[];
  withVP: Path;
  warnings: string[];
  missing: Round[];
  blocked: boolean;
};
type Settings = {
  language?: string;
  lastHandle?: string;
  unratedVPs?: Record<string, string[]>;
};
const storage = "cf-vp-predictor:v1";
const snapshotKey = "cf-vp-predictor:last-result:v1";
type Snapshot = { name: string; data: Data; keys: string[]; saved: number };
function restore(): Snapshot | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(snapshotKey) || "null");
    if (
      saved &&
      typeof saved.name === "string" &&
      /^[\w.-]{1,32}$/.test(saved.name) &&
      Number.isFinite(saved.saved) &&
      Array.isArray(saved.keys) &&
      Array.isArray(saved.data?.events) &&
      saved.data.events.length &&
      Array.isArray(saved.data.official) &&
      Array.isArray(saved.data.withVP?.history) &&
      Array.isArray(saved.data.warnings) &&
      Array.isArray(saved.data.missing)
    )
      return saved;
  } catch {
    /* Storage may be blocked. */
  }
}
const date = (ts: number) =>
  new Date(ts * 1000).toISOString().replace("T", " ").slice(0, 16);
const signed = (n: number) => (n > 0 ? "+" + n : String(n));
function read(): Settings {
  const data = JSON.parse(localStorage.getItem(storage) || "{}");
  if (!data || typeof data !== "object" || Array.isArray(data)) throw Error();
  return data;
}
function initial() {
  try {
    return String(read().lastHandle || "");
  } catch {
    return "";
  }
}
const OfficialPreview = memo(function OfficialPreview({
  rows,
  name,
  label,
}: {
  rows: Official[];
  name: string;
  label: string;
}) {
  return (
    <>
      <h2>
        {name} · {label} {rows.at(-1)?.newRating}
      </h2>
      <Chart
        series={[
          {
            name: label,
            color: "official",
            points: rows.map((r) => [
              r.ratingUpdateTimeSeconds * 1000,
              r.newRating,
              r.contestName,
            ]),
          },
        ]}
      />
    </>
  );
});
function App() {
  const [language, setLanguage] = useState(() => {
    try {
      return read().language === "en" ? "en" : "zh-CN";
    } catch {
      return "zh-CN";
    }
  });
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  const en = language === "en";
  const tr = (zh: string, eng: string) => (en ? eng : zh);
  const [last, setLast] = useState(restore);
  const [handle, setHandle] = useState(() => last?.name ?? initial()),
    [owner, setOwner] = useState(last?.name ?? "");
  const [refreshing, refresh] = useState(false);
  const [data, setData] = useState<Data | undefined>(last?.data),
    [error, setError] = useState(""),
    [notice, notify] = useState(false);
  const [summary, report] = useState<Official[]>();
  const [progress, update] = useState<{
    stage: number;
    i?: number;
    total?: number;
    cid?: number;
  }>();
  const [preview, peek] = useState<Round[]>([]),
    [keys, select] = useState<string[]>(last?.keys ?? []);
  const [official, show] = useState(true),
    [unrated, display] = useState(true),
    [onlyVP, filter] = useState(false);
  const [detail, inspect] = useState(""),
    [cleared, clear] = useState(false);
  const worker = useRef<Worker | null>(null);
  const name = handle.trim();
  const active = name === owner;
  const valid = /^[\w.-]{1,32}$/.test(name);
  function save(value: string, ids?: string[]) {
    try {
      const state = read();
      if (ids)
        state.unratedVPs = { ...state.unratedVPs, [value.toLowerCase()]: ids };
      else state.lastHandle = value;
      localStorage.setItem(storage, JSON.stringify(state));
      notify(false);
    } catch {
      notify(true);
    }
  }
  const landing = !data && !progress;
  const [recent, setRecent] = useState(initial);
  const started = useRef(false);
  useEffect(() => {
    let disposed = false;
    if (last) run(last.name);
    else if (valid && "caches" in window) {
      // Previous releases stored responses but no rendered result.
      Promise.resolve()
        .then(() => caches.open("cfvp-responses-v1"))
        .then(async (db) => {
          const hits = await Promise.all(
            ["user.rating", "user.status"].map((method) =>
              db.match(
                "/api/" + method + "?handle=" + encodeURIComponent(name),
              ),
            ),
          );
          if (!disposed && !started.current && hits.every(Boolean)) run();
        })
        .catch(() => {});
    }
    return () => {
      disposed = true;
      worker.current?.terminate();
    };
  }, []);
  function stop() {
    refresh(false);
    worker.current?.terminate();
    worker.current = null;
    update(undefined);
    peek([]);
  }
  function run(target = handle.trim()) {
    if (!/^[\w.-]{1,32}$/.test(target)) return;
    const name = target;
    setHandle(name);
    started.current = true;
    stop();
    const retain = last?.name === name;
    report(undefined);
    setOwner(name);
    setData(retain ? last.data : undefined);
    setError("");
    inspect("");
    filter(false);
    clear(false);
    let ids: string[] = [];
    try {
      const saved = read().unratedVPs?.[name.toLowerCase()];
      if (Array.isArray(saved))
        ids = saved.filter((k) => typeof k === "string");
    } catch {
      notify(true);
    }
    select(retain ? last.keys : ids);
    const w = new Worker(new URL("./analysis.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.current = w;
    if (retain) refresh(true);
    else update({ stage: 0 });
    w.onerror = () => {
      if (worker.current !== w) return;
      setError(
        tr(
          "计算线程启动失败，请刷新页面。",
          "Worker unavailable. Reload this page.",
        ),
      );
      stop();
    };
    w.onmessage = ({ data: m }) => {
      if (w !== worker.current) return;
      if (m.error) {
        setError(
          retain
            ? tr(
                "后台更新失败，仍显示上次结果。",
                "Refresh failed. Showing saved results.",
              )
            : m.error,
        );
        stop();
      } else if (m.result) {
        report(undefined);
        const result: Data = m.result;
        if (
          retain &&
          !m.recomputed &&
          (result.blocked ||
            result.missing.length ||
            !result.events.length ||
            result.warnings.length)
        ) {
          setError(
            tr(
              "更新未完成，仍显示上次结果。",
              "Update incomplete. Showing saved results.",
            ),
          );
          stop();
          return;
        }
        refresh(false);
        select(m.keys);
        setData(result);
        if (!result.blocked && !result.missing.length && result.events.length) {
          const snapshot = {
            name,
            data: result,
            keys: m.keys,
            saved: m.updated,
          };
          setRecent(name);
          setLast(snapshot);
          save(name);
          try {
            localStorage.setItem(snapshotKey, JSON.stringify(snapshot));
          } catch {
            notify(true);
          }
        }
        update(undefined);
        peek([]);
      } else if (retain) return;
      else if (m.summary) report(m.summary);
      else if (m.preview) peek(m.preview);
      else update(m);
    };
    w.postMessage({ handle: name, keys: ids, fresh: retain });
  }
  async function clearCache() {
    started.current = true;
    try {
      if (recent.toLowerCase() === name.toLowerCase()) {
        setRecent("");
        save("");
      }
      if (last?.name.toLowerCase() === name.toLowerCase()) {
        localStorage.removeItem(snapshotKey);
        setLast(undefined);
      }
      if (owner.toLowerCase() === name.toLowerCase()) {
        stop();
        setData(undefined);
        setError("");
      }
      const store = await caches.open("cfvp-responses-v1");
      for (const r of await store.keys()) {
        if (
          new URL(r.url).searchParams.get("handle")?.toLowerCase() ===
          name.toLowerCase()
        )
          await store.delete(r);
      }
      clear(true);
    } catch {
      setError(tr("浏览器未开放缓存。", "Cache storage unavailable."));
    }
  }
  function toggle(key: string) {
    const next = keys.includes(key)
      ? keys.filter((k) => k !== key)
      : [...keys, key];
    select(next);
    save(owner, next);
    worker.current?.postMessage({ action: "compute", keys: next });
  }
  const path = data?.withVP;
  const incomplete = !!data && (data.blocked || !!data.missing.length);
  const real = data?.official.at(-1)?.newRating ?? 0;
  const byKey = new Map(path?.history.map((p) => [p.key, p]));
  const events = data?.events ?? [],
    vps = events.filter((e) => e.details);
  const names = new Map(events.map((e) => [e.key, e.name]));
  const current = vps.find((e) => e.key === detail) ?? vps.at(-1);
  const stats = current?.details,
    proxies = current ? byKey.get(current.key)?.proxies : undefined;
  const pts = (p?: Path): Series["points"] =>
    events.length
      ? [
          [(events[0].ts - 86400) * 1000, 0, "Start"],
          ...(p?.history ?? [])
            .filter((x) => unrated || !x.unrated)
            .map(
              (x) =>
                [x.ts * 1000, x.rating, names.get(x.key)!] as [
                  number,
                  number,
                  string,
                ],
            ),
        ]
      : [];
  const series: Series[] = [
    { name: tr("含 VP", "With VP"), color: "sim", points: pts(path) },
  ];
  if (official && data?.official.length)
    series.push({
      name: tr("官方", "Official"),
      color: "official",
      style: "dash",
      points: data.official.map((r) => [
        r.ratingUpdateTimeSeconds * 1000,
        r.newRating,
        r.contestName,
      ]),
    });
  if (vps.length)
    series.push({
      name: "VP",
      style: "dots",
      color: "vp",
      points: vps.flatMap((e) => {
        const r = byKey.get(e.key);
        return r && (unrated || !r.unrated)
          ? [[e.ts * 1000, r.rating, e.name]]
          : [];
      }),
    });
  const metrics = [
    tr("模拟 Rating", "Simulated rating"),
    tr("官方 Rating", "Official rating"),
    tr("VP 模拟贡献", "VP impact"),
  ];
  const values = [path?.rating, real, signed((path?.rating ?? 0) - real)];
  const link = (e: Round) => (
    <a
      href={"https://codeforces.com/contest/" + e.cid}
      target="_blank"
      rel="noreferrer"
    >
      {e.name}
    </a>
  );
  return (
    <>
      <header className={landing ? "start-header" : ""}>
        <nav>
          <strong>
            <img src="/logo.svg" width="26" alt="" />
            CF VP Predictor
          </strong>
          <button
            type="button"
            className="light language"
            title={tr("切换到英文", "Switch to Simplified Chinese")}
            aria-label={tr("切换到英文", "Switch to Simplified Chinese")}
            onClick={() => {
              const value = en ? "zh-CN" : "en";
              setLanguage(value);
              try {
                localStorage.setItem(
                  storage,
                  JSON.stringify({ ...read(), language: value }),
                );
              } catch {
                notify(true);
              }
            }}
          >
            <svg
              aria-hidden="true"
              width="23"
              height="23"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M8 2v3M2 5h13M12.5 5C11 11 7 15 2 17M4.5 8c1 3 3.5 5.5 6.5 7" />
              <path d="M12 22l5-13 5 13m-8.5-4h7" />
            </svg>
          </button>
          <a
            href="https://github.com/Arthyra/cf-vp-predictor"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
        </nav>
      </header>
      <main className={landing ? "landing" : ""}>
        <div className="query">
          {landing && (
            <>
              <h1>
                <img src="/logo.svg" alt="" width="46" />
                CF VP Predictor
              </h1>
              <p>
                {tr(
                  "输入 Codeforces 用户名，查看计入 VP 后的 Rating 走势。",
                  "See how virtual rounds affect your Codeforces rating.",
                )}
              </p>
            </>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run();
            }}
          >
            <input
              aria-label="Codeforces Handle"
              placeholder="Codeforces Handle"
              required
              maxLength={32}
              disabled={!!progress}
              autoFocus={landing}
              value={handle}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setHandle(e.target.value);
                started.current = true;
                clear(false);
              }}
            />
            {progress ? (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  stop();
                }}
              >
                {tr("取消", "Cancel")}
              </button>
            ) : (
              <button disabled={!valid || (refreshing && active)}>
                {active && data ? tr("刷新", "Refresh") : tr("查询", "Run")}
              </button>
            )}
          </form>
          {landing && recent && (
            <button className="recent" onClick={() => run(recent)}>
              {tr("最近查询", "Recent")} · {recent}
            </button>
          )}
          {data && last?.data === data && (
            <small role="status">
              {tr("上次更新", "Updated")}{" "}
              {new Date(last.saved).toLocaleString(en ? "en-US" : "zh-CN", {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
              {refreshing && tr(" · 正在后台更新", " · Refreshing")}
            </small>
          )}
        </div>
        {name && !valid && (
          <p role="alert">
            {tr(
              "请只输入 Handle，不要粘贴个人主页网址。",
              "Enter the handle only, without a profile URL.",
            )}
          </p>
        )}
        {notice && (
          <p role="alert">
            {tr("浏览器无法保存本地设置。", "Unable to save local settings.")}
          </p>
        )}
        {error && (
          <section role="alert">
            {error}{" "}
            <button onClick={() => run()} disabled={!valid}>
              {tr("重试", "Retry")}
            </button>
          </section>
        )}
        {progress && (
          <section aria-live="polite">
            <b>
              {
                [
                  tr(
                    "读取官方 Rating 和提交记录",
                    "Loading rating and submissions",
                  ),
                  tr("读取 VP", "Loading VPs"),
                  tr("读取比赛 Rating 变化", "Loading contest rating changes"),
                ][progress.stage]
              }
            </b>
            {progress.total && (
              <span>
                　{progress.i} / {progress.total}　#{progress.cid}
              </span>
            )}
            <progress
              max={progress.total || 1}
              value={progress.i ? progress.i - 1 : undefined}
            />
            {summary && summary.length > 0 && (
              <OfficialPreview
                rows={summary}
                name={owner}
                label={tr("官方 Rating", "Official rating")}
              />
            )}
            {preview.length > 0 && (
              <details open>
                <summary>
                  {tr("已读取的 VP（最近 10 场）", "Loaded VPs (last 10)")}
                </summary>
                {preview.map((e) => (
                  <p key={e.key}>
                    {date(e.ts)} · {e.details ? "VP" : "CF"} · {link(e)} · #
                    {e.rank}
                  </p>
                ))}
              </details>
            )}
          </section>
        )}
        {data && (
          <>
            <h2>
              {owner}
              {" · "}
              <small>
                {events.length} {tr("场比赛", "rounds")} · {vps.length} VP
              </small>
            </h2>
            {incomplete && (
              <section role="alert">
                {tr(
                  "数据不完整，暂停显示最终预测。可重试或将缺少 Rating 的 VP 标记为 Unrated。",
                  "Incomplete data. Retry or exclude VPs with missing ratings.",
                )}{" "}
                {data.missing.map((e) => e.name).join(", ")}{" "}
                {active && (
                  <button onClick={() => run()}>{tr("重试", "Retry")}</button>
                )}
              </section>
            )}
            {!!data.warnings.length && (
              <details>
                <summary>
                  {tr("数据提示", "Data notes")} ({data.warnings.length})
                </summary>
                {data.warnings.map((m, i) => (
                  <p key={i}>{m}</p>
                ))}
              </details>
            )}
            {!events.length ? (
              <section>
                {tr(
                  "未找到正式参赛或有效的 VP 记录。",
                  "No rated contests or eligible VPs found.",
                )}
              </section>
            ) : (
              <>
                <div className="metrics">
                  {metrics.map((label, i) => (
                    <div key={label}>
                      {label}
                      <strong>{incomplete && i !== 1 ? "—" : values[i]}</strong>
                    </div>
                  ))}
                </div>
                <section>
                  <div className="row">
                    <h2>{tr("Rating 走势", "Rating history")}</h2>
                    <label>
                      <input
                        type="checkbox"
                        checked={official}
                        onChange={() => show(!official)}
                      />
                      {tr("对比官方", "Official")}
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={unrated}
                        onChange={() => display(!unrated)}
                      />
                      {tr("显示 Unrated", "Show Unrated")}
                    </label>
                  </div>
                  <div className="legend">
                    {series.map((s) => (
                      <span
                        key={s.name}
                        className={s.style}
                        style={{ color: "var(--" + s.color + ")" }}
                      >
                        {s.name}
                      </span>
                    ))}
                  </div>
                  <Chart series={series} />
                  <small>
                    {tr(
                      "VP 贡献为模拟分与官方分的差值。每场正式赛后，已有差值按 75% 保留。",
                      "VP impact is the gap from official rating. Each official round retains 75% of the previous gap.",
                    )}{" "}
                  </small>
                </section>
                <section>
                  <div className="row">
                    <h2>{tr("比赛记录", "Contests")}</h2>
                    <label>
                      <input
                        type="checkbox"
                        checked={onlyVP}
                        onChange={() => filter(!onlyVP)}
                      />
                      {tr("仅 VP", "VP only")}
                    </label>
                  </div>
                  <div className="scroll records">
                    <table>
                      <thead>
                        <tr>
                          {[
                            tr("比赛", "Contest"),
                            "UTC",
                            tr("排名", "Rank"),
                            tr("解题", "Solved"),
                            "Δ Rating",
                            "Rating",
                            "Unrated",
                          ].map((v) => (
                            <th key={v}>{v}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {(onlyVP ? vps : events)
                          .slice()
                          .reverse()
                          .map((e) => {
                            const row = byKey.get(e.key);
                            return (
                              <tr key={e.key}>
                                <td>
                                  {e.details && (
                                    <button
                                      className="tag"
                                      onClick={() => {
                                        inspect(e.key);
                                        document
                                          .getElementById("details")
                                          ?.scrollIntoView({
                                            behavior: "smooth",
                                          });
                                      }}
                                    >
                                      VP ↘
                                    </button>
                                  )}{" "}
                                  {link(e)}
                                </td>
                                <td data-label="UTC">{date(e.ts)}</td>
                                <td data-label={tr("排名", "Rank")}>
                                  {e.rank}
                                </td>
                                <td data-label="AC">
                                  {e.details?.solved ?? "—"}
                                </td>
                                <td
                                  data-label="Δ Rating"
                                  className={
                                    row && row.delta > 0
                                      ? "up"
                                      : row && row.delta < 0
                                        ? "down"
                                        : ""
                                  }
                                >
                                  {row ? signed(row.delta) : "—"}
                                </td>
                                <td data-label="Rating">
                                  {row?.rating ?? "—"}
                                </td>
                                <td data-label={e.details ? "Unrated" : ""}>
                                  {e.details && (
                                    <input
                                      type="checkbox"
                                      disabled={refreshing || !worker.current}
                                      aria-label={"Unrated " + e.key}
                                      checked={keys.includes(e.key)}
                                      onChange={() => toggle(e.key)}
                                    />
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                  {!vps.length && (
                    <p>{tr("没有可管理的 VP。", "No VPs to manage.")}</p>
                  )}
                </section>
                {current && stats && (
                  <section id="details">
                    <div className="row">
                      <h2>{tr("VP 详情", "VP details")}</h2>
                      <select
                        aria-label="VP"
                        value={current.key}
                        onChange={(e) => inspect(e.target.value)}
                      >
                        {vps.map((e) => (
                          <option key={e.key} value={e.key}>
                            {date(e.ts)} · {e.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p>
                      {link(current)} · {stats.scoring} · #{stats.rank} ·{" "}
                      {stats.solved} AC · {stats.score} pts{" "}
                      {stats.penalty !== null && " · " + stats.penalty + " min"}{" "}
                      ·{" "}
                      {keys.includes(current.key)
                        ? "Unrated"
                        : "Δ " +
                          (byKey.has(current.key)
                            ? signed(byKey.get(current.key)!.model)
                            : "—")}
                    </p>
                    <details>
                      <summary>
                        {tr(
                          "解题时间和错误提交",
                          "Solutions and wrong attempts",
                        )}
                      </summary>
                      {stats.problems.map((p) => (
                        <p key={p.problem}>
                          {p.problem} · {p.minute} min · {p.wrong_attempts} WA
                        </p>
                      ))}
                      {!stats.solved && "—"}
                    </details>
                    <h3>{tr("参考选手", "Reference contestants")}</h3>
                    {proxies?.length ? (
                      <div className="scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>Handle</th>
                              <th>{tr("赛前分", "Before")}</th>
                              <th>{tr("排名", "Rank")}</th>
                              <th>{tr("官方 Δ", "Actual Δ")}</th>
                              <th>{tr("修正 Δ", "Adjusted Δ")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {proxies.map((p, i) => (
                              <tr key={i}>
                                <td>
                                  <a
                                    href={
                                      "https://codeforces.com/profile/" +
                                      encodeURIComponent(p.handle)
                                    }
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    {p.handle}
                                  </a>
                                </td>
                                <td>{p.oldRating}</td>
                                <td>{p.rank}</td>
                                <td>{signed(p.newRating - p.oldRating)}</td>
                                <td>{signed(p.adjusted)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      "—"
                    )}
                  </section>
                )}
              </>
            )}
          </>
        )}
        {!events.length && !(progress && summary?.length) && (
          <section className="empty-history">
            <h2>{tr("Rating 走势", "Rating history")}</h2>
            <Chart series={emptySeries} />
          </section>
        )}
        <footer>
          <a href="https://github.com/Arthyra/cf-vp-predictor#readme">
            {tr("模型说明", "Methodology")}
          </a>
          {valid && !progress && (
            <button
              type="button"
              className="cache-action"
              title={name}
              onClick={clearCache}
            >
              {cleared
                ? tr("缓存已清除", "Cache cleared")
                : tr("清缓存", "Clear user cache")}
            </button>
          )}
        </footer>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
