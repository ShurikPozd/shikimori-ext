// Подставной Шикимори: свои аниме, свой список, настоящие адреса и ответы.
const A = (id, russian, name, x = {}) => ({ id: String(id), malId: String(id), russian, name, english: null, licenseNameRu: null, synonyms: [], kind: "tv", episodes: 12, episodesAired: 0, nextEpisodeAt: null, status: "released", score: 8.12, duration: 3, franchise: null, airedOn: { year: 2026, month: 10 }, poster: { mainUrl: "" }, genres: [{ russian: "Драма" }], studios: [{ name: "Madhouse" }], descriptionHtml: "<div>Описание <a href='#'>героя</a> &amp; <b>мира</b></div>", ...x });
export const ANIMES = [
  A(64534, "Ледяная стена 2", "Koori no Jouheki 2nd Season", { episodes: 13, franchise: "wall" }),
  A(60000, "Ледяная стена", "Koori no Jouheki", { episodes: 14, franchise: "wall", airedOn: { year: 2026, month: 4 } }),
  A(16498, "Атака титанов", "Shingeki no Kyojin", { episodes: 25, franchise: "aot", airedOn: { year: 2013, month: 4 } }),
  A(25777, "Атака титанов 2", "Shingeki no Kyojin Season 2", { franchise: "aot", airedOn: { year: 2017, month: 4 } }),
  A(35760, "Атака титанов 3", "Shingeki no Kyojin Season 3", { franchise: "aot", airedOn: { year: 2018, month: 7 } }),
  A(38524, "Атака титанов 3. Часть 2", "Shingeki no Kyojin Season 3 Part 2", { episodes: 10, franchise: "aot", airedOn: { year: 2019, month: 4 } }),
  A(70001, "Корзинка фруктов", "Fruits Basket", { airedOn: { year: 2001, month: 7 }, episodes: 26 }),
  A(70002, "Корзинка фруктов", "Fruits Basket (2019)", { airedOn: { year: 2019, month: 4 }, episodes: 25 }),
  A(80001, "Псайрен", "Psyren", { status: "ongoing", episodesAired: 7, nextEpisodeAt: new Date(Date.now() + 864e5).toISOString() }),
  A(90001, "Имя твоё", "Kimi no Na wa.", { kind: "movie", episodes: 1 }),
];
export function shikimori() {
  const db = { rates: new Map(), seq: 100, down: false, log: [], tokens: new Set(["T0"]), refresh: "R0", ua: new Set(), codes: new Map(), refreshes: 0 };
  const rateOf = (id) => [...db.rates.values()].find((r) => String(r.target_id) === String(id)) || null;
  const api = async (q, s, body) => {
    const u = new URL(q.url, "http://shikimori.test");
    const json = (o, c = 200) => s.writeHead(c, { "content-type": "application/json" }).end(o === null ? "" : JSON.stringify(o));
    db.ua.add(q.headers["user-agent"]);
    if (db.down) return s.writeHead(503).end();
    if (u.pathname === "/oauth/authorize") {
      if (u.searchParams.get("code_challenge_method") !== "S256") return s.writeHead(400).end();
      db.codes.set("CODE", u.searchParams.get("code_challenge"));
      return s.writeHead(302, { location: `${u.searchParams.get("redirect_uri")}?code=CODE&state=${u.searchParams.get("state")}` }).end();
    }
    if (u.pathname === "/oauth/token") {
      const p = new URLSearchParams(body);
      if (p.get("grant_type") === "authorization_code") {
        const h = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(p.get("code_verifier")))).toString("base64url");
        if (h !== db.codes.get(p.get("code"))) return json({ error: "invalid_grant" }, 400);
      } else {
        db.refreshes++;
        if (p.get("refresh_token") !== db.refresh) return json({ error: "invalid_grant" }, 400);
      }
      const t = "T" + ++db.seq;
      db.tokens = new Set([t]);
      db.refresh = "R" + db.seq;
      return json({ access_token: t, refresh_token: db.refresh, expires_in: 86400 });
    }
    const tok = /^Bearer (.+)/.exec(q.headers.authorization || "")?.[1];
    if (tok && !db.tokens.has(tok)) return json({ error: "invalid_token" }, 401);
    if (u.pathname === "/api/graphql") {
      const { query, variables = {} } = JSON.parse(body);
      db.log.push("gql");
      if (query.includes("currentUser")) return json({ data: { currentUser: tok ? { id: "7", nickname: "Тест", avatarUrl: "" } : null } });
      const view = (a) => {
        const r = rateOf(a.id);
        return { ...a, ...(query.includes("descriptionHtml") ? {} : { descriptionHtml: undefined }), userRate: tok && r ? r : null };
      };
      if (query.includes("userRates")) {
        const l = (st) => [...db.rates.values()].filter((r) => r.status === st).map((r) => ({ ...r, anime: ANIMES.find((a) => a.id === String(r.target_id)) }));
        return json({ data: { watching: l("watching"), rewatching: l("rewatching") } });
      }
      const ids = /ids:"([\d,]+)"/.exec(query)?.[1].split(",");
      if (ids) return json({ data: { animes: ANIMES.filter((a) => ids.includes(a.id)).map(view) } });
      if (variables.f) return json({ data: { animes: ANIMES.filter((a) => a.franchise === variables.f).map(view) } });
      const w = String(variables.q).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((x) => x.length > 2);
      db.log.push("q:" + variables.q);
      return json({ data: { animes: ANIMES.filter((a) => w.some((x) => `${a.russian} ${a.name}`.toLowerCase().includes(x))).map(view) } });
    }
    if (/similar$/.test(u.pathname)) return json([{ id: 80001 }, { id: 90001 }]);
    if (u.pathname.startsWith("/api/v2/user_rates")) {
      if (!tok) return json({}, 401);
      const id = u.pathname.split("/")[4];
      if (q.method === "GET") return json([rateOf(u.searchParams.get("target_id"))].filter(Boolean));
      if (q.method === "DELETE") return db.rates.delete(id), db.log.push("DELETE"), json(null, 204);
      const b = JSON.parse(body).user_rate;
      db.log.push(q.method + " " + JSON.stringify(b));
      for (const k of ["episodes", "score", "rewatches"]) if (b[k] !== undefined) b[k] = +b[k];
      const cur = id ? db.rates.get(id) : { id: String(++db.seq), episodes: 0, score: 0, rewatches: 0 };
      Object.assign(cur, b);
      db.rates.set(cur.id, cur);
      return json(cur, id ? 200 : 201);
    }
    s.writeHead(404).end();
  };
  return { db, api, rateOf };
}
