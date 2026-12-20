import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Round, type Official, type simulate } from "./model.ts";
import type { Series } from "./Chart";
import "./style.css";
import Chart from "./Chart";
type Path = ReturnType<typeof simulate>;
type Data = {
  events: Round[];
  official: Official[];
  withVP: Path;
  baseline: Path;
  warnings: string[];
  missing: Round[];
  blocked: boolean;
};
type Settings = { lastHandle?: string; unratedVPs?: Record<string, string[]> };
const storage = "cf-vp-predictor:v1";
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
function App() {
  const [en, lang] = useState(false);
  const tr = (zh: string, eng: string) => (en ? eng : zh);
  const [handle, setHandle] = useState(initial),
    [owner, setOwner] = useState("");
  const [data, setData] = useState<Data>(),
    [error, setError] = useState(""),
    [notice, notify] = useState(false);
  const [progress, update] = useState<{
    stage: number;
    i?: number;
    total?: number;
    cid?: number;
  }>();
  const [preview, peek] = useState<Round[]>([]),
    [keys, select] = useState<string[]>([]);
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
  function stop() {
    worker.current?.terminate();
    worker.current = null;
    update(undefined);
    peek([]);
  }
  function run() {
    if (!valid) return;
    stop();
    setOwner(name);
    setData(undefined);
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
    select(ids);
    save(name);
    const w = new Worker(new URL("./analysis.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.current = w;
    update({ stage: 0 });
    w.onerror = () => {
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
        setError(m.error);
        stop();
      } else if (m.result) {
        setData(m.result);
        update(undefined);
        peek([]);
      } else if (m.preview) peek(m.preview);
      else update(m);
    };
    w.postMessage({ handle: name, keys: ids });
  }
  async function clearCache() {
    try {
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
  const path = data?.withVP,
    base = data?.baseline;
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
    { name: tr("含 VP", "With VP"), color: "#4e46e5", points: pts(path) },
    {
      name: tr("不含 VP", "Without VP"),
      color: "#ef8a25",
      points: pts(base),
      style: "dash",
    },
  ];
  if (official && data?.official.length)
    series.push({
      name: tr("官方", "Official"),
      color: "#128878",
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
      color: "#6144ef",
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
    tr("基线误差", "Baseline error"),
  ];
  const values = [
    path?.rating,
    real,
    signed((path?.rating ?? 0) - (base?.rating ?? 0)),
    signed((base?.rating ?? 0) - real),
  ];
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
      <header>
        <nav>
          <strong>
            <img src="/logo.svg" width="26" alt="" />
            CF VP Predictor
          </strong>
          <button
            className="light"
            onClick={() => {
              lang(!en);
              document.documentElement.lang = en ? "zh-CN" : "en";
            }}
          >
            {en ? "简体中文" : "English"}
          </button>
          <a
            href="https://github.com/Arthyra/cf-vp-predictor"
            target="_blank"
            rel="noreferrer"
          >
            GitHub ↗
          </a>
        </nav>
      </header>
      <main>
        <h1>{tr("Rating 模拟器", "Rating simulator")}</h1>
        <p>
          {tr(
            "如果虚拟参赛也计入 Rating，你的分数会怎样变化？",
            "How would your rating change if virtual rounds counted?",
          )}
        </p>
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
            value={handle}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setHandle(e.target.value);
              save(e.target.value.trim());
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
            <button disabled={!valid}>{tr("开始模拟", "Simulate")} →</button>
          )}
          <button
            type="button"
            className="light"
            disabled={!valid || !!progress}
            onClick={clearCache}
          >
            {cleared
              ? tr("缓存已清除", "Cache cleared")
              : tr("清除账号缓存", "Clear user cache")}
          </button>
        </form>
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
            <button onClick={run} disabled={!valid}>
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
                  tr("重建 VP 排名", "Reconstructing VP ranks"),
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
            <small>
              {tr(
                "首次分析按比赛逐场读取，长历史可能需要几分钟。",
                "The first run can take several minutes for long histories.",
              )}
            </small>
            {preview.length > 0 && (
              <details>
                <summary>{tr("前 10 场预览", "First 10 rounds")}</summary>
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
        {!data && !progress && !error && (
          <section className="intro">
            <div>
              <h2>
                {tr(
                  "从一场 VP 到整条 Rating 曲线",
                  "From a virtual round to a rating history",
                )}
              </h2>
              <p>
                {tr(
                  "输入 Codeforces 用户名，自动重建每次 VP 的得分和排名，对照官方记录与两条模拟曲线。",
                  "Enter a Codeforces handle to reconstruct VP scores and compare two simulated paths with your official history.",
                )}
              </p>
              <p>
                {tr(
                  "勾选 Unrated 可排除单场 VP，立即重算，无需重新下载比赛。",
                  "Mark a VP as Unrated to recalculate without downloading the contests again.",
                )}
              </p>
            </div>
            <svg viewBox="0 0 400 164" aria-hidden="true">
              <defs>
                <linearGradient id="area" x2="0" y2="1">
                  <stop stopColor="#7967ef" stopOpacity=".25" />
                  <stop offset="1" stopColor="#7967ef" stopOpacity="0" />
                </linearGradient>
              </defs>
              {[28, 60, 92, 124, 156].map((y) => (
                <path key={y} d={"M0 " + y + "h400"} stroke="#e4e7f4" />
              ))}
              <path
                d="M0 134L40 110 80 116 120 72 160 89 200 60 240 65 280 27 320 48 360 17 390 25V164H0Z"
                fill="url(#area)"
              />
              <path
                d="M0 134L40 110 80 116 120 98 160 104 200 80 240 92 280 71 320 78 360 54 390 61"
                fill="none"
                stroke="#e69437"
                strokeWidth="3"
                strokeDasharray="6 5"
              />
              <path
                d="M0 134L40 110 80 116 120 72 160 89 200 60 240 65 280 27 320 48 360 17 390 25"
                fill="none"
                stroke="#5143db"
                strokeWidth="3"
              />
              {[
                [120, 72],
                [280, 27],
                [390, 25],
              ].map(([x, y]) => (
                <circle
                  key={x}
                  cx={x}
                  cy={y}
                  r="6"
                  fill="#5143db"
                  stroke="white"
                  strokeWidth="2"
                />
              ))}
            </svg>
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
                {active && <button onClick={run}>{tr("重试", "Retry")}</button>}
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
                      <span key={s.name} style={{ color: s.color }}>
                        ● {s.name}
                      </span>
                    ))}
                  </div>
                  <Chart series={series} />
                  <small>
                    {tr(
                      "VP 贡献为两条模拟曲线的终点差值。基线误差为不含 VP 的模拟分减官方分。",
                      "VP impact compares the two simulations. Baseline error is the model without VPs minus the official rating.",
                    )}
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
                            "Δ Model",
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
                                <td data-label="Δ Model">
                                  {row ? signed(row.model) : "—"}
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
        <footer>
          {tr(
            "参考分数与排名接近的五名选手，去掉极值后估算分差。结果仅供参考，特殊赛制和 Hack 可能影响准确性。",
            "Estimated from up to five similar contestants using a trimmed mean. Special rules and hacks may affect accuracy.",
          )}{" "}
          <a href="https://github.com/Arthyra/cf-vp-predictor#readme">
            {tr("模型说明", "Methodology")} ↗
          </a>
        </footer>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
