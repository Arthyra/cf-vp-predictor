const methods = new Set([
  "user.rating",
  "user.status",
  "contest.list",
  "contest.ratingChanges",
  "contest.standings",
]);
export default {
  async fetch(request, env, ctx) {
    const { pathname, searchParams: p } = new URL(request.url);
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const method = pathname.slice(5);
    if (request.method !== "GET" || !methods.has(method))
      return new Response("Not found", { status: 404 });
    const user = method.startsWith("user.");
    const list = method === "contest.list";
    const value = p.get(user ? "handle" : "contestId") || "";
    if (!list && !(user ? /^[\w.-]{1,32}$/ : /^[1-9]\d{0,5}$/).test(value))
      return new Response("Invalid parameter", { status: 400 });
    const query = list
      ? "gym=false"
      : user
        ? "handle=" + value
        : "contestId=" + value;
    const key = new Request(new URL(pathname + "?" + query, request.url));
    const cache = caches.default;
    if (!user) {
      const hit = await cache.match(key);
      if (hit) return hit;
      // Parallel probes must never fan out to Codeforces.
      if (p.get("cached") === "1")
        return new Response(null, {
          status: 204,
          headers: { "Cache-Control": "no-store" },
        });
    }
    const upstream = await fetch(
      "https://codeforces.com/api/" + method + "?" + query,
      {
        headers: { Accept: "application/json" },
        redirect: "manual",
      },
    );
    const json = upstream.headers
      .get("content-type")
      ?.includes("application/json");
    if (!json)
      return new Response("Codeforces HTTP " + upstream.status, {
        status: upstream.status === 429 ? 429 : 502,
      });
    const ttl = list ? 86400 : 2592000;
    const result = new Response(upstream.body, {
      status: upstream.status,
      headers: {
        "Content-Type": "application/json;charset=utf-8",
        "Cache-Control":
          user || !upstream.ok ? "no-store" : "public, max-age=" + ttl,
        "X-Content-Type-Options": "nosniff",
      },
    });
    if (!user && upstream.ok) ctx.waitUntil(cache.put(key, result.clone()));
    return result;
  },
};
