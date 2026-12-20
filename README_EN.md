# Codeforces VP Rating Simulator

[简体中文](README.md) · **English**

[Live demo](https://cfvp.arthyra.cn/)

![Codeforces VP Rating Simulator preview showing the rating history, VP manager, and per-contest prediction details](assets/cf-vp-predictor-banner.png)

A **React + TypeScript** tool that reconstructs Codeforces Virtual Participation (VP) results from a user's submission history and estimates a hypothetical Rating trajectory that includes VPs alongside officially rated contests.

> [!IMPORTANT]
> **This is not an official Codeforces Rating calculator.** VP rankings and Rating changes are estimates. Historical contest rules, hacks, Rated eligibility restrictions, and missing API data may affect accuracy.

## Features

- **Chronological contest history:** Combine `user.rating` and `user.status` data and order official rounds and VPs by their **actual start times**, rather than the later Rating update timestamps.
- **Interactive VP manager:** Each VP session has a row showing the contest, date, estimated rank, estimated internal Delta, solved count, and a Codeforces link. Check `Unrated` to recalculate the simulation without downloading data again. Repeated VPs of the same contest are managed separately.
- **Per-contest prediction details:** Inspect estimated ranking, score, accepted problems, ICPC time penalty (when applicable), and up to five real proxy participants used to estimate Rating Delta, including their Handles, profile links, pre-contest Ratings, ranks, actual Deltas, and adjusted Deltas.
- **Two simulated trajectories:** Plot a REAL-only model and a REAL+VP model, optionally alongside the official Rating history. The difference between the two modeled final Ratings is reported as the **VP modeled contribution**. The REAL-only model's deviation from the official Rating is displayed separately.
- **Automatic newcomer handling:** For histories covered by the modern Codeforces newcomer policy, use an internal initial Rating of 1400 and an initial displayed Rating of 0; the first six counted Rated contests apply display bonuses of 500, 350, 250, 150, 100, and 50. No newcomer checkbox is needed. Older histories and the policy transition period remain approximate.
- **Browser-local preferences:** Save the last entered Handle and per-VP Unrated selections in this browser's `localStorage`. Different Handles have separate settings; clearing site data may remove them.

**Unrated selection note:** Mark individual sessions Unrated in the VP manager. It shows a table on wide screens and automatically uses cards on narrow screens. Selections are saved in the current browser. An unexcluded VP is **not** guaranteed to have been eligible for an official Rated result.

## Prediction methodology

1. Read officially rated contest history from `user.rating` and identify virtual submissions via `user.status`.
2. Prefer `author.startTimeSeconds` to distinguish repeated VP sessions, limit submissions to the contest duration, and use `contest.standings` to estimate a historical rank. CF and ICPC scoring are handled separately; unsupported contest types are not silently interpreted as CF.
3. For each potentially rated event, use `contest.ratingChanges` to find real participants with nearby pre-contest Ratings and rankings. The proxy distance is:
   `cost = 0.8 × |R_i − R| + 1.5 × |rank_i − rank|`
   Up to five nearest proxies are selected. When at least three are available, the largest and smallest adjusted Deltas are removed before averaging.
4. Simulate the timeline twice. **VP modeled contribution = final model Rating with VP − final model Rating with REAL contests only.** This is a counterfactual estimate, **not** the points Codeforces would necessarily have awarded.
5. Surface warnings when contest start times, standings, or historical Rating changes are unavailable. Missing data can make a simulation incomplete.

**Empirical leave-one-out check:** Across 10 official contests and 250 sampled rated users, the five-proxy single-contest Delta estimator achieved **MAE 16.57 Rating**, **P90 absolute error 51**, and **mean signed error +0.08**. See the [backtest report (Chinese)](BACKTEST.md) and run `python backtest.py` to reproduce. These are **not** measurements of VP reconstruction or cumulative simulated Rating accuracy. The original heuristic and its parameters remain unchanged.

## Running the web app

Use Node.js 24 and npm. Run `npm ci`, `npm test`, then `npm run build`. Serve the production bundle with `wrangler pages dev dist` to include the API proxy. See [deployment](DEPLOY.md).

Simulation runs in a browser Web Worker. The browser calls Codeforces or a read-only Cloudflare Pages Worker, spacing uncached requests by at least 2.1 seconds per analysis. Browser Cache Storage reuses user rating and virtual submissions for five minutes, the contest list for one day and historical standings and rating changes for 30 days. Clearing a handle’s cache leaves VP selections untouched.

Python remains a reference implementation. Use `python -m pip install -r requirements.txt` and `streamlit run app.py` for the previous interface. See [backtests](BACKTEST.md).

## Credits

Forked from [vividStareium/cf-vp-predictor](https://github.com/vividStareium/cf-vp-predictor). The original approach of estimating Rating Delta from nearby historical competitors is preserved, while data handling, interactive controls, and prediction explanations have been expanded.
