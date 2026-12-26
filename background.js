// Фон: всё общение с Шикимори, вход, запись отметок, очередь без связи, запомненные ответы.
importScripts("core.js", "where.js");
const C = globalThis.ShikiCore;
const BASE = "https://shikimori.io";
// приложение владельца расширения: ключи с этой страницы берутся только по щелчку «Подключить»
const MY_APP = `${BASE}/oauth/applications/2827/edit`;
const ANISKIP = "https://api.aniskip.com";
const APP = "Shiki Nearby";
const HOUR = 3600e3;
const now = () => Date.now();
const local = chrome.storage.local;
const sync = chrome.storage.sync;
const REDIRECT = chrome.identity.getRedirectURL();
// ключ входа и Client Secret видны только самому расширению, а не его коду внутри страниц
void local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" }).catch(() => {});

class ApiError extends Error {
  constructor(kind, message) {
    super(message || kind);
    this.kind = kind; // offline | auth | limit | bad
  }
}

// ---------- запросы: по одному, не чаще 4 в секунду ----------
// правила Шикимори: 5 в секунду, 90 в минуту, и представляться своим именем, а не браузером
const uaReady = chrome.declarativeNetRequest
  .updateSessionRules({
    removeRuleIds: [1],
    addRules: [
      {
        id: 1,
        action: { type: "modifyHeaders", requestHeaders: [{ header: "user-agent", operation: "set", value: APP }] },
        condition: { urlFilter: `|${BASE}/`, tabIds: [chrome.tabs.TAB_ID_NONE], initiatorDomains: [chrome.runtime.id], resourceTypes: ["xmlhttprequest"] },
      },
    ],
  })
  .catch(() => {});
let line = Promise.resolve();
const stamps = [];
function turn() {
  const p = line.then(async () => {
    while (stamps.length && now() - stamps[0] > 60e3) stamps.shift();
    let wait = stamps.length ? 250 - (now() - stamps.at(-1)) : 0;
    if (stamps.length >= 80) wait = Math.max(wait, 60e3 - (now() - stamps[0]));
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    stamps.push(now());
  });
  line = p;
  return p;
}
async function raw(url, opt = {}) {
  await uaReady;
  for (let n = 0; ; n++) {
    await turn();
    let r;
    try {
      r = await fetch(url, { credentials: "omit", cache: "no-store", ...opt, signal: AbortSignal.timeout(15000) });
    } catch (e) {
      throw new ApiError("offline", "Шикимори не отвечает");
    }
    if (r.status === 429 && n < 3) {
      await new Promise((res) => setTimeout(res, Math.min(10, +r.headers.get("retry-after") || 1.5 * (n + 1)) * 1000));
      continue;
    }
    if (r.status === 429) throw new ApiError("limit", "Шикимори просит подождать минуту");
    if (r.status >= 500) throw new ApiError("offline", `Шикимори временно не работает (${r.status})`);
    return r;
  }
}

// ---------- вход ----------
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rnd = (n) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const getAuth = async () => (await local.get("auth")).auth || null;
const client = async () => ({ id: (await sync.get("clientId")).clientId || "", secret: (await local.get("clientSecret")).clientSecret || "" });

async function tokenRequest(params) {
  const c = await client();
  const body = new URLSearchParams({ client_id: c.id, ...(c.secret ? { client_secret: c.secret } : {}), ...params });
  const r = await raw(`${BASE}/oauth/token`, { method: "POST", body });
  const j = await r.json().catch(() => ({}));
  // вход считаем потерянным, только если об этом сказал сам Шикимори, а не защита или сбой по дороге
  const kind = { invalid_client: "client", unauthorized_client: "client", invalid_grant: "auth" }[j.error] || "offline";
  if (!r.ok || !j.access_token) throw new ApiError(kind, j.error_description || j.error || `Шикимори не ответил на вход (${r.status})`);
  return { access: j.access_token, refresh: j.refresh_token, until: now() + (j.expires_in || 86400) * 1000 };
}
async function login(clientId, clientSecret) {
  clientId = String(clientId || "").trim();
  if (clientId) await sync.set({ clientId });
  if (clientSecret !== undefined) await local.set({ clientSecret: String(clientSecret).trim() });
  const c = await client();
  if (!c.id) throw new ApiError("client", "Сначала вставьте Client ID");
  const verifier = rnd(48);
  const state = rnd(16);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const q = new URLSearchParams({ response_type: "code", client_id: c.id, redirect_uri: REDIRECT, scope: "user_rates", state, code_challenge: challenge, code_challenge_method: "S256" });
  let back;
  try {
    back = await chrome.identity.launchWebAuthFlow({ url: `${BASE}/oauth/authorize?${q}`, interactive: true });
  } catch (e) {
    throw new ApiError("auth", /did not approve|closed|cancel/i.test(e.message) ? "Окно входа закрыто, доступ не разрешён" : "Окно входа не открылось: проверьте Client ID и адрес возврата в приложении на Шикимори");
  }
  const got = new URL(back).searchParams;
  if (got.get("state") !== state) throw new ApiError("auth", "Ответ пришёл не от того входа, попробуйте ещё раз");
  if (!got.get("code")) throw new ApiError("auth", got.get("error") === "access_denied" ? "Доступ не разрешён" : got.get("error_description") || "Шикимори не дал доступ");
  const auth = await tokenRequest({ grant_type: "authorization_code", redirect_uri: REDIRECT, code: got.get("code"), code_verifier: verifier });
  await local.set({ auth });
  const { currentUser } = await gql("{currentUser{id nickname avatarUrl}}");
  if (!currentUser) throw new ApiError("auth", "Шикимори не узнал вас, попробуйте ещё раз");
  await local.set({ auth: { ...(await getAuth()), user: { id: String(currentUser.id), name: currentUser.nickname, avatar: currentUser.avatarUrl } } });
  await dropRates(true);
  void flush();
  return me();
}
async function logout() {
  await local.remove("auth");
  await dropRates(true);
  return me();
}
// обновлять ключ можно только по одному: старый refresh сразу перестаёт действовать
let refreshing = null;
function refresh(old) {
  refreshing ??= (async () => {
    const a = await getAuth();
    if (!a) throw new ApiError("auth", "Нужен вход");
    if (a.access !== old) return a; // уже обновили
    try {
      const next = { ...a, ...(await tokenRequest({ grant_type: "refresh_token", refresh_token: a.refresh })) };
      await local.set({ auth: next });
      return next;
    } catch (e) {
      if (e.kind === "auth" || e.kind === "client") await local.set({ auth: { ...a, dead: true } });
      throw e;
    }
  })().finally(() => (refreshing = null));
  return refreshing;
}
async function authed(must) {
  let a = await getAuth();
  if (!a || a.dead) {
    if (must) throw new ApiError("auth", "Нужен вход в Шикимори");
    return null;
  }
  if (a.until - now() < 60e3) {
    try {
      a = await refresh(a.access);
    } catch (e) {
      if (must || !["auth", "client"].includes(e.kind)) throw e;
      return null;
    }
  }
  return a;
}
async function call(path, { method = "GET", json, must = false } = {}) {
  let a = await authed(must);
  for (let n = 0; ; n++) {
    const r = await raw(BASE + path, {
      method,
      headers: { ...(json ? { "content-type": "application/json" } : {}), ...(a ? { authorization: `Bearer ${a.access}` } : {}) },
      body: json ? JSON.stringify(json) : undefined,
    });
    if (r.status === 401 && a && n === 0) {
      a = await refresh(a.access);
      continue;
    }
    if (r.status === 401 || r.status === 403) throw new ApiError("auth", "Шикимори не пускает: войдите заново");
    if (r.status === 404) throw new ApiError("gone", "На Шикимори такого нет");
    if (!r.ok) throw new ApiError("bad", `Шикимори ответил ${r.status}: ${(await r.text().catch(() => "")).slice(0, 160)}`);
    return r.status === 204 ? null : r.json();
  }
}
async function gql(query, variables) {
  const j = await call("/api/graphql", { method: "POST", json: { query, variables } });
  if (!j.data) throw new ApiError("bad", j.errors?.[0]?.message || "Шикимори не понял запрос");
  return j.data;
}

// ---------- кэш ----------
const mem = new Map();
async function cached(key, ttl, load) {
  const hit = mem.get(key) || (await local.get("c:" + key))["c:" + key];
  if (hit && now() - hit.at < ttl) return hit.v;
  let v;
  try {
    v = await load();
  } catch (e) {
    if (hit && e.kind === "offline") return hit.v; // лучше старое, чем ничего
    throw e;
  }
  const rec = { at: now(), v };
  mem.set(key, rec);
  await local.set({ ["c:" + key]: rec });
  return v;
}
async function prune() {
  const all = await local.get(null);
  const keys = Object.keys(all).filter((k) => k.startsWith("c:")).sort((a, b) => all[b].at - all[a].at);
  const old = keys.filter((k, i) => i >= 900 || now() - all[k].at > 30 * 24 * HOUR);
  if (old.length) await local.remove(old);
}
/** all — вошёл или вышел человек: чужие отметки не должны остаться в кэше. */
async function dropRates(all) {
  mem.clear();
  const keys = Object.keys(await local.get(null));
  await local.remove(keys.filter((k) => /^c:(fr|sim):/.test(k) || (all && (k === "watching" || k.startsWith("r:")))));
}

// ---------- аниме ----------
const SHORT = "id name russian english licenseNameRu synonyms kind episodes episodesAired status score airedOn{year month} poster{mainUrl}";
const RATE = "userRate{id status episodes score rewatches}";
const FULL = `${SHORT} nextEpisodeAt duration franchise genres{russian} studios{name} descriptionHtml url`;
const plain = (html) =>
  C.unescapeHtml(
    String(html || "")
      .replace(/<br\s*\/?>|<\/(?:p|div|li)>/gi, "\n")
      .replace(/<[^>]*>/g, "")
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();
function shape(a) {
  if (!a) return null;
  const { descriptionHtml, userRate, ...x } = a;
  if (x.status === "released" && x.episodes) x.episodesAired = x.episodes;
  x.id = String(x.id);
  x.poster = a.poster?.mainUrl || "";
  if (descriptionHtml !== undefined) x.about = plain(descriptionHtml);
  return x;
}
const cleanRate = (r) => (r ? { id: String(r.id), status: r.status, episodes: r.episodes || 0, score: r.score || 0, rewatches: r.rewatches || 0 } : null);
const okId = (id) => {
  id = String(id);
  if (!/^\d{1,9}$/.test(id)) throw new ApiError("bad", "Неверный номер аниме");
  return id;
};

/** Сведения и свежая запись из вашего списка одним запросом. */
async function detail(id) {
  id = okId(id);
  // ключ не обновился из-за сбоя — это не выход: показываем последнее известное
  let lost = false;
  const auth = await authed(false).catch(() => ((lost = true), null));
  try {
    const d = await gql(`{animes(ids:"${id}",limit:1){${FULL} ${auth ? RATE : ""}}}`);
    if (!d.animes[0]) throw new ApiError("gone", "На Шикимори такого аниме нет");
    const anime = shape(d.animes[0]);
    const rec = { at: now(), v: anime };
    mem.set("a:" + id, rec);
    await local.set({ ["c:a:" + id]: rec });
    const rate = lost ? (await local.get("r:" + id))["r:" + id] || null : cleanRate(d.animes[0].userRate);
    if (auth) await local.set({ ["r:" + id]: rate });
    return { anime, rate: await withPending(id, rate), authed: !!auth || lost };
  } catch (e) {
    if (e.kind !== "offline") throw e;
    const s = await local.get(["c:a:" + id, "r:" + id]);
    if (!s["c:a:" + id]) throw e;
    return { anime: s["c:a:" + id].v, rate: await withPending(id, s["r:" + id] || null), authed: !!(await getAuth()) && !(await getAuth()).dead, offline: true };
  }
}
const info = (id) => cached("a:" + okId(id), 6 * HOUR, async () => (await detail(id)).anime);

async function search(q) {
  q = C.cleanTitle(q).slice(0, 120);
  if (q.length < 2) return [];
  return cached("q:" + q.toLowerCase(), 72 * HOUR, async () => (await gql(`query($q:String){animes(search:$q,limit:12){${SHORT}}}`, { q })).animes.map(shape));
}
/** Все сезоны, фильмы и спешлы франшизы по дате выхода, с вашими статусами. */
async function franchise(id) {
  const a = await info(id);
  if (!a.franchise) return [];
  return cached("fr:" + a.franchise, 2 * HOUR, async () => {
    const auth = await authed(false);
    const d = await gql(`query($f:String){animes(franchise:$f,limit:50,order:aired_on,kind:"!music,!pv,!cm"){id name russian kind episodes episodesAired status airedOn{year month} poster{mainUrl} ${auth ? RATE : ""}}}`, { f: a.franchise });
    const when = (x) => (x.airedOn?.year || 9999) * 12 + (x.airedOn?.month || 0);
    return d.animes.map((x) => ({ ...shape(x), rate: cleanRate(x.userRate) })).sort((x, y) => when(x) - when(y));
  });
}
async function similar(id) {
  id = okId(id);
  return cached("sim:" + id, 6 * HOUR, async () => {
    const ids = (await call(`/api/animes/${id}/similar`)).slice(0, 12).map((x) => okId(x.id));
    if (!ids.length) return [];
    const auth = await authed(false);
    const d = await gql(`{animes(ids:"${ids.join(",")}",limit:12){id name russian kind episodes score status airedOn{year} poster{mainUrl} ${auth ? RATE : ""}}}`);
    const by = new Map(d.animes.map((x) => [String(x.id), { ...shape(x), rate: cleanRate(x.userRate) }]));
    return ids.map((i) => by.get(i)).filter(Boolean);
  });
}

// ---------- запомненные ответы «Это оно?» (общие для ПК и Mac) ----------
// ключ страницы → [[с какой серии, номер аниме], …]; пустой список — «не аниме»
const BUCKETS = 8;
const hash = (key) => {
  let h = 0;
  for (const c of key) h = (h * 31 + c.codePointAt(0)) | 0;
  return h >>> 0;
};
const bucket = (key) => "b" + (hash(key) % BUCKETS);
// у длинных названий сезон стоит в самом конце: просто обрезать нельзя, сезоны слились бы
const short = (key) => (key.length <= 90 ? key : `${key.slice(0, 80)}~${hash(key).toString(36)}`);
async function getBind(key) {
  const b = bucket(short(key));
  return (await sync.get(b))[b]?.[short(key)]?.m || null;
}
let bindLine = Promise.resolve();
const putBind = (key, m) =>
  (bindLine = bindLine.catch(() => {}).then(async () => {
    const b = bucket(short(key));
    const all = (await sync.get(b))[b] || {};
    if (m) all[short(key)] = { m, at: Math.round(now() / 1000) };
    else delete all[short(key)];
    const size = () => new TextEncoder().encode(JSON.stringify(all)).length;
    const old = Object.keys(all).sort((x, y) => all[x].at - all[y].at);
    while (size() > 7000 && old.length) delete all[old.shift()];
    await sync.set({ [b]: all });
  }));

// ---------- узнавание ----------
async function identify({ titles, year, ids, exact, side }) {
  const page = { titles, year, side };
  // номер прямо на странице надёжнее любых названий, но проверяем: ссылка могла быть из блока «похожее»
  const found = new Map();
  for (const id of ids || []) {
    try {
      const a = await info(id);
      const like = C.scoreAnime(a, page);
      if (like >= 0.45) found.set(a.id, a); // может оказаться ссылкой на соседний сезон: пусть сравнится с остальными
      if (exact || !titles.length || like >= C.SURE || (like >= 0.45 && C.sameNumbers(a, titles))) return { verdict: "sure", list: [{ anime: a, score: 1 }] };
    } catch (e) {
      if (e.kind !== "gone") throw e;
    }
  }
  let best = { verdict: "none", list: [] };
  for (const q of titles.slice(0, 4)) {
    for (const a of await search(q)) found.set(a.id, a);
    best = C.choose([...found.values()], page);
    if (best.verdict === "sure") return best;
  }
  if (!found.size && titles[0]) {
    // длинные заголовки с хвостом: пробуем первые слова
    const words = titles[0].split(" ");
    if (words.length > 4) {
      for (const a of await search(words.slice(0, 4).join(" "))) found.set(a.id, a);
      best = C.choose([...found.values()], page);
    }
  }
  return best;
}
const isSeries = (a) => a.kind === "tv" || (a.kind === "ona" && a.episodes !== 1);
const LIB = "https://aniliberty.top";
/** AniLiberty: точный номер аниме, серия, начало титров и адрес следующей серии. */
async function lib({ ep, alias }) {
  const get = async (path) => {
    const r = await fetch(`${LIB}/api/v1/anime/releases/${path}`, { credentials: "omit", signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(String(r.status));
    return r.json();
  };
  if (ep) alias = await cached(`le:${ep}`, 30 * 24 * HOUR, async () => (await get(`episodes/${encodeURIComponent(ep)}`)).release.alias);
  const r = await cached(`lr:${alias}`, HOUR, async () => {
    const x = await get(encodeURIComponent(alias));
    return { id: x.shikimori?.id || x.mal?.id || null, alias: x.alias, eps: (x.episodes || []).map((e) => ({ id: e.id, n: e.ordinal, ed: e.ending?.start > e.duration / 2 ? e.ending.start : null })) };
  });
  if (!r.id) return null;
  const i = ep ? r.eps.findIndex((e) => e.id === ep) : -1;
  const e = r.eps[i];
  const next = e && r.eps.find((x) => x.n === e.n + 1);
  return { id: okId(r.id), alias: r.alias, ep: Number.isInteger(e?.n) && e.n > 0 ? e.n : null, odd: !!e && !(Number.isInteger(e.n) && e.n > 0), ed: e?.ed || null, next: next ? `${LIB}/anime/video/episode/${next.id}` : null };
}
async function find({ key, titles, year, ids, season, exact, side }) {
  const m = await getBind(key);
  if (m) {
    if (!m.length) return { verdict: "off" };
    return { verdict: "sure", map: m, saved: true, ...(await detail(m[0][1])) };
  }
  const base = await identify({ titles, year, ids, exact, side });
  let pick = base;
  // сезон назвал только плеер (все сезоны на одной странице)
  if (season >= 2 && base.verdict === "sure") {
    const a = base.list[0].anime;
    const tv = (await franchise(a.id)).filter(isSeries);
    const pos = tv.findIndex((x) => x.id === a.id);
    if (pos <= 0) {
      const names = [a.russian, a.name].filter(Boolean).map((t) => `${t} ${season}`);
      const exact = C.choose(tv, { titles: names });
      pick = exact.verdict === "sure" && exact.list[0].score >= 0.97 ? exact : { verdict: "ask", list: [tv[season - 1], ...tv].filter(Boolean).filter((x, i, l) => l.indexOf(x) === i).slice(0, 6).map((anime) => ({ anime })) };
    }
  }
  const list = pick.list.map((r) => brief(r.anime));
  if (pick.verdict !== "sure") return { verdict: pick.verdict, list };
  return { verdict: "sure", map: [[0, list[0].id]], list, ...(await detail(list[0].id)) };
}
const brief = (a) => ({ id: a.id, russian: a.russian, name: a.name, kind: a.kind, episodes: a.episodes, airedOn: a.airedOn, poster: a.poster, score: a.score, status: a.status });

/** Серия больше, чем есть у аниме: сайт считает сезоны подряд. Куда она попадает? */
async function overflow({ id, ep }) {
  const tv = (await franchise(id)).filter(isSeries);
  let i = tv.findIndex((x) => x.id === String(id));
  let from = 0;
  while (i >= 0 && tv[i] && tv[i].episodes && ep - from > tv[i].episodes) {
    from += tv[i].episodes;
    i++;
  }
  return i >= 0 && tv[i] && from ? { from, anime: brief(tv[i]) } : null;
}

// ---------- запись ----------
const locks = new Map();
/** Действия с одним аниме идут строго по очереди: две вкладки не запишут одно и то же дважды. */
function locked(id, fn) {
  const p = (locks.get(id) || Promise.resolve()).catch(() => {}).then(fn);
  locks.set(id, p);
  p.catch(() => {}).finally(() => locks.get(id) === p && locks.delete(id));
  return p;
}
async function readRate(id, user) {
  const l = await call(`/api/v2/user_rates?user_id=${user}&target_id=${id}&target_type=Anime`, { must: true });
  return cleanRate(l[0]);
}
async function writeRate(id, user, rate, patch) {
  const body = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, String(v)]));
  const r = rate
    ? await call(`/api/v2/user_rates/${rate.id}`, { method: "PATCH", json: { user_rate: body }, must: true })
    : await call("/api/v2/user_rates", { method: "POST", json: { user_rate: { user_id: user, target_id: id, target_type: "Anime", ...body } }, must: true });
  const next = cleanRate(r);
  await local.set({ ["r:" + id]: next });
  return next;
}
const getQueue = async () => (await local.get("queue")).queue || [];
/** Очередь того, кто сейчас вошёл: чужие отметки ждут своего хозяина. */
async function myQueue() {
  const user = (await getAuth())?.user?.id;
  return user ? (await getQueue()).filter((o) => o.user === user) : [];
}
/** Показывать то, что вы уже нажали, даже если Шикимори ещё не ответил. */
async function withPending(id, rate) {
  for (const o of await myQueue()) if (o.id === id) rate = { id: rate?.id || "", status: "watching", episodes: 0, score: 0, rewatches: 0, ...rate, ...o.patch, pending: true };
  return rate;
}
async function note(entry) {
  const { journal = [] } = await local.get("journal");
  journal.unshift(entry);
  await local.set({ journal: journal.slice(0, 80) });
}
async function patchNote(token, change) {
  const { journal = [] } = await local.get("journal");
  const e = journal.find((x) => x.token === token);
  if (e) Object.assign(e, change);
  await local.set({ journal });
  return e;
}
const FIELDS = ["episodes", "status", "score", "rewatches"];
const only = (o) => Object.fromEntries(FIELDS.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]));

/** Записать изменение, а если связи нет — положить в очередь. plan(rate) решает, что писать. */
async function apply(id, plan, meta) {
  id = okId(id);
  return locked(id, async () => {
    const a = await getAuth();
    if (!a?.user || a.dead) throw new ApiError("auth", "Нужен вход в Шикимори");
    const { anime } = await info(id).then((anime) => ({ anime }));
    const title = anime.russian || anime.name;
    const token = rnd(9);
    let rate;
    try {
      if ((await myQueue()).some((o) => o.id === id)) throw new ApiError("offline"); // сначала уйдёт старое
      rate = await readRate(id, a.user.id);
      const p = plan(anime, rate);
      if (p.act !== "write") return { ...p, rate, anime };
      const next = await writeRate(id, a.user.id, rate, p.patch);
      await note({ token, user: a.user.id, at: now(), id, title, poster: anime.poster, prev: rate && only(rate), next: only(next), ...meta });
      await afterWrite(id, next);
      return { act: "write", rate: next, prev: rate, token, anime, finished: next.status === "completed" && rate?.status !== "completed" };
    } catch (e) {
      if (e.kind !== "offline" && e.kind !== "limit") throw e;
      rate = await withPending(id, (await local.get("r:" + id))["r:" + id] || null);
      const p = plan(anime, rate);
      if (p.act !== "write") return { ...p, rate, anime };
      const queue = await getQueue();
      queue.push({ token, user: a.user.id, id, at: now(), patch: p.patch, kind: meta.kind, ep: meta.ep, onlyNew: !!meta.onlyNew });
      await local.set({ queue });
      await note({ token, user: a.user.id, at: now(), id, title, poster: anime.poster, prev: rate && only(rate), next: { ...only(rate), ...p.patch }, wait: true, ...meta });
      retryLater();
      return { act: "write", queued: true, rate: await withPending(id, rate), prev: rate, token, anime, finished: p.patch.status === "completed" };
    }
  });
}
async function afterWrite(id, rate) {
  await dropRates();
  // список «Продолжить» устарел; сам он остаётся на случай, если связи нет
  const { watching: w } = await local.get("watching");
  if (w) await local.set({ watching: { ...w, at: 0 } });
  if (rate.status === "completed") await forget(id);
}
const retryLater = () => chrome.alarms.create("flush", { delayInMinutes: 0.5, periodInMinutes: 2 });
/** Что из отложенного ещё имеет смысл: за это время запись могли поменять на другом компьютере. */
async function planLate(op, rate) {
  if (op.onlyNew && rate) return null;
  if (op.kind !== "ep") return op.patch;
  if (rate?.status === "completed") return null;
  const p = C.planMark(await info(op.id), rate, op.ep, { force: true });
  return p.act === "write" ? p.patch : null;
}
let flushing = false;
async function flush() {
  if (flushing) return;
  flushing = true;
  try {
    for (;;) {
      const op = (await myQueue())[0];
      if (!op) {
        await chrome.alarms.clear("flush");
        return;
      }
      const a = await getAuth();
      if (!a?.user || a.dead) return;
      let done = {};
      const stop = await locked(op.id, async () => {
        if (!(await getQueue()).some((o) => o.token === op.token)) return false; // успели отменить
        try {
          const rate = await readRate(op.id, a.user.id);
          const patch = await planLate(op, rate);
          if (!patch) await patchNote(op.token, { wait: false, skipped: true });
          else {
            const next = (done = await writeRate(op.id, a.user.id, rate, patch));
            await patchNote(op.token, { wait: false, next: only(next), prev: rate && only(rate) });
          }
        } catch (e) {
          if (["offline", "limit", "auth", "client"].includes(e.kind)) return true;
          await patchNote(op.token, { wait: false, failed: e.message });
        }
        await local.set({ queue: (await getQueue()).filter((o) => o.token !== op.token) });
        return false;
      });
      if (stop) return retryLater();
      await afterWrite(op.id, done);
    }
  } finally {
    flushing = false;
  }
}

const mark = ({ id, ep, force, auto, where }) => apply(id, (anime, rate) => C.planMark(anime, rate, ep, { force }), { kind: "ep", ep, auto: !!auto, where });
const STATUSES = ["planned", "watching", "rewatching", "completed", "on_hold", "dropped"];
/** onlyNew — «В планы» из списков: если аниме уже отмечено, ничего не трогаем. */
const set = ({ id, patch, where, onlyNew }) =>
  apply(
    id,
    (anime, rate) => {
      if (onlyNew && rate) return { act: "none", why: "exists" };
      const p = {};
      if (STATUSES.includes(patch.status)) p.status = patch.status;
      if (Number.isInteger(patch.score) && patch.score >= 0 && patch.score <= 10) p.score = patch.score;
      if (Number.isInteger(patch.episodes) && patch.episodes >= 0) p.episodes = anime.episodes ? Math.min(patch.episodes, anime.episodes) : patch.episodes;
      if (p.status === "completed" && anime.episodes && p.episodes === undefined) p.episodes = anime.episodes;
      if (p.status === "rewatching" && p.episodes === undefined && rate?.status === "completed") p.episodes = 0;
      if (p.episodes !== undefined && !p.status) {
        if (rate?.status === "completed" && p.episodes < (anime.episodes || Infinity)) p.status = "watching";
        else if (!rate) p.status = "watching";
      }
      if (!rate && !p.status) p.status = "planned";
      for (const k of Object.keys(p)) if (rate && rate[k] === p[k]) delete p[k];
      return Object.keys(p).length ? { act: "write", patch: p } : { act: "none", why: "same" };
    },
    { kind: "set", where, onlyNew }
  );

async function undo({ token }) {
  const read = async () => (await local.get("journal")).journal?.find((x) => x.token === token);
  const first = await read();
  if (!first) throw new ApiError("bad", "Этой отметки уже нет в журнале");
  return locked(first.id, async () => {
    // пока ждали очереди, отложенная отметка могла уйти и запись журнала обновилась
    const e = await read();
    if (!e || e.undone) throw new ApiError("bad", "Уже отменено");
    if (e.user !== (await getAuth())?.user?.id) throw new ApiError("bad", "Это отметка другого пользователя");
    const queue = await getQueue();
    if (queue.some((o) => o.token === token)) {
      await local.set({ queue: queue.filter((o) => o.token !== token) });
      await patchNote(token, { undone: true, wait: false });
      return { rate: await withPending(e.id, (await local.get("r:" + e.id))["r:" + e.id] || null) };
    }
    const a = await getAuth();
    if (!a?.user) throw new ApiError("auth", "Нужен вход в Шикимори");
    const cur = await readRate(e.id, a.user.id);
    if (!cur) throw new ApiError("bad", "Этой записи на Шикимори уже нет");
    if (FIELDS.some((k) => e.next[k] !== undefined && e.next[k] !== cur[k])) throw new ApiError("bad", "После этого запись уже меняли, отменить не могу");
    let rate = null;
    if (e.prev) rate = await writeRate(e.id, a.user.id, cur, e.prev);
    else {
      // записи до отметки не было: возвращаем как было, то есть убираем созданную нами
      await call(`/api/v2/user_rates/${cur.id}`, { method: "DELETE", must: true });
      await local.set({ ["r:" + e.id]: null });
    }
    await patchNote(token, { undone: true });
    await afterWrite(e.id, rate || {});
    return { rate };
  });
}

// ---------- «Продолжить», новые серии ----------
async function remember({ id, url, host, next }) {
  id = okId(id);
  // обрезанная ссылка ведёт в никуда: слишком длинные не храним
  const fits = (u) => /^https?:/.test(u || "") && u.length <= 900;
  if (!fits(url)) return;
  if (!fits(next)) next = undefined;
  const { last = {} } = await sync.get("last");
  if (last[id]?.u === url && last[id]?.n === next) return;
  last[id] = { u: url, h: String(host).slice(0, 60), ...(next ? { n: next } : {}), at: Math.round(now() / 1000) };
  const ids = Object.keys(last).sort((a, b) => last[b].at - last[a].at);
  while (ids.length > 14 || new TextEncoder().encode(JSON.stringify(last)).length > 7000) delete last[ids.pop()];
  await sync.set({ last });
}
async function forget(id) {
  const { last = {} } = await sync.get("last");
  if (last[id]) {
    delete last[id];
    await sync.set({ last });
  }
}
async function watching(fresh) {
  const a = await getAuth();
  if (!a?.user || a.dead) return [];
  const { watching: w } = await local.get("watching");
  if (w && !fresh && now() - w.at < 10 * 60e3) return w.v;
  try {
    const q = (s) => `${s}:userRates(userId:$u,targetType:Anime,status:${s},limit:50,order:{field:updated_at,order:desc}){id status episodes score rewatches anime{id name russian kind episodes episodesAired status nextEpisodeAt poster{mainUrl}}}`;
    const d = await gql(`query($u:ID){${q("watching")} ${q("rewatching")}}`, { u: a.user.id });
    const v = [...d.watching, ...d.rewatching].filter((r) => r.anime).map((r) => ({ anime: shape(r.anime), rate: cleanRate(r) }));
    await local.set({ watching: { at: now(), v } });
    return v;
  } catch (e) {
    if (w && e.kind === "offline") return w.v;
    throw e;
  }
}
const fresh = (x) => (x.anime.status === "ongoing" ? Math.max(0, (x.anime.episodesAired || 0) - x.rate.episodes) : 0);

// ---------- перейти на уже открытую вкладку ----------
const SHIKI = /^(www\.)?shikimori\.\w+$/;
/** Одинаковый ключ — та же страница. На Шикимори имя в адресе аниме бывает разным, важен номер. */
function tabKey(url) {
  try {
    const u = new URL(url);
    if (SHIKI.test(u.hostname)) {
      const m = /^\/animes\/[a-z]*(\d+)[^/]*\/?$/.exec(u.pathname);
      if (m) return "anime " + m[1];
      const l = /^\/([^/]+)\/list\/anime(\/|$)/.exec(u.pathname);
      if (l) return "list " + l[1].toLowerCase();
    }
    // якорь обычно лишь место на странице, но бывает и адресом: #/anime/5
    return u.host.replace(/^www\./, "") + u.pathname.replace(/\/+$/, "") + u.search + (/^#[!/]/.test(u.hash) ? u.hash : "");
  } catch {
    return "";
  }
}
/** from: где смотрели в прошлый раз; id: аниме, которое ищем на этом сайте; near: сразу показать карточку. */
async function openTab({ url, from, id, near }, sender) {
  if (!/^https?:\/\//.test(url || "")) throw new ApiError("bad", "Непонятная ссылка");
  const here = sender.tab;
  const tabs = (await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] }))
    .filter((t) => t.id !== here?.id && t.incognito === !!here?.incognito)
    .sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  const by = (u) => u && tabs.find((t) => tabKey(t.url) === tabKey(u));
  let hit = by(url);
  let go = null;
  // серию досмотрели: в той же вкладке включаем следующую
  if (!hit && (hit = by(from))) go = url;
  const { hostname } = new URL(url);
  if (!hit && id && !SHIKI.test(hostname)) {
    const bare = (h) => h.replace(/^www\./, "");
    const same = tabs.filter((t) => !t.discarded && bare(new URL(t.url).hostname) === bare(hostname));
    const states = await Promise.all(same.map((t) => Promise.race([chrome.tabs.sendMessage(t.id, { t: "state" }, { frameId: 0 }).catch(() => null), new Promise((r) => setTimeout(r, 500))])));
    hit = same[states.findIndex((s) => s?.id && String(s.id) === String(id))];
  }
  const full = near ? url + "#shiki-near" : url;
  if (!hit) {
    const own = !here || here.url?.startsWith(chrome.runtime.getURL(""));
    await chrome.tabs.create({ url: full, ...(own ? {} : { index: here.index + 1, openerTabId: here.id, windowId: here.windowId }) });
    return "new";
  }
  await chrome.tabs.update(hit.id, { active: true, ...(go ? { url: go } : {}) });
  await chrome.windows.update(hit.windowId, { focused: true });
  // вкладка могла спать: тогда карточку покажет сама страница, когда загрузится
  if (near) await chrome.tabs.sendMessage(hit.id, { t: "show" }, { frameId: 0 }).catch(() => chrome.tabs.update(hit.id, { url: full }));
  return "old";
}

// ---------- начало титров ----------
async function ending({ id, ep, dur }) {
  if (!(ep > 0) || !(dur > 0)) return null;
  try {
    const r = await cached(`skip:${okId(id)}:${+ep}`, 14 * 24 * HOUR, async () => {
      const q = await fetch(`${ANISKIP}/v2/skip-times/${id}/${+ep}?types[]=ed&episodeLength=0`, { credentials: "omit", signal: AbortSignal.timeout(6000) });
      if (q.status !== 200 && q.status !== 404) throw new ApiError("bad");
      const j = await q.json();
      const x = j.found && j.results?.find((y) => y.skipType === "ed");
      return x ? { start: x.interval.startTime, len: x.episodeLength } : 0;
    });
    // у разных сайтов серия длиннее или короче на заставку студии: считаем от конца
    if (!r || Math.abs(r.len - dur) > 40) return null;
    const ed = dur - (r.len - r.start);
    return ed > dur * 0.7 ? ed : null;
  } catch {
    return null;
  }
}

// ---------- сообщения ----------
async function me() {
  const [a, c, s, q, { appUrl = MY_APP }] = [await getAuth(), await client(), await settings(), await myQueue(), await sync.get("appUrl")];
  return { user: a && !a.dead ? a.user : null, dead: !!a?.dead, clientId: c.id, hasSecret: !!c.secret, redirect: REDIRECT, appUrl, settings: s, queue: q.length };
}
const settings = async () => ({ mode: "auto", sites: {}, ...(await sync.get(["mode", "sites"])) });
async function setSite({ host, on }) {
  const { sites = {} } = await sync.get("sites");
  if (on === null) delete sites[host];
  else sites[host] = !!on;
  await sync.set({ sites });
  return settings();
}
const API = {
  find,
  /** Клавиши карточки не переназначены? Тогда страница вправе узнать их сама. */
  hotkey: async () => {
    const k = (await chrome.commands.getAll()).find((c) => c.name === "toggle-card")?.shortcut || "";
    return /^((Alt|Option|⌥)\+?(Shift|⇧)\+?|⇧\+?⌥\+?)A$/.test(k);
  },
  lib,
  where: async ({ id, n }) => {
    n = Number(n);
    return cached(`w:${okId(id)}:${n}`, 12 * HOUR, async () => ShikiWhere.where(n, await info(id)));
  },
  whereStart: async ({ id }) => ({ names: ShikiWhere.names, last: (await sync.get("last")).last?.[okId(id)] || null }),
  search: async ({ q }) => (await search(q)).map(brief),
  anime: ({ id }) => detail(id),
  bind: async ({ key, map }) => {
    await putBind(key, map);
    return map?.length ? { map, ...(await detail(map.at(-1)[1])) } : {};
  },
  overflow,
  mark,
  set,
  undo,
  franchise: async ({ id }) => franchise(id),
  similar: async ({ id }) => similar(id),
  ending,
  remember,
  settings,
  /** Напоминание «войдите» — не чаще раза в сутки. */
  nag: async () => {
    if (now() - ((await local.get("nag")).nag || 0) < 24 * HOUR) return false;
    await local.set({ nag: now() });
    return true;
  },
  /** Страница приложения на Шикимори: подключено ли уже именно оно. */
  connected: async ({ clientId }) => {
    const a = await getAuth();
    return !!a?.user && !a.dead && (await client()).id === clientId;
  },
  /** Человек нажал «Подключить» на странице своего приложения. */
  connect: async ({ clientId, secret }, sender) => {
    const url = new URL(sender.url);
    if (sender.frameId !== 0 || url.origin !== BASE || !/^\/oauth\/applications\/\d+(\/edit)?$/.test(url.pathname)) throw new ApiError("bad", "Подключиться можно только со страницы приложения на Шикимори");
    const { user } = await login(clientId, secret);
    await sync.set({ appUrl: url.origin + url.pathname });
    return user.name;
  },
  open: openTab,
  /** Аниме назвали посреди серии: плееры этой вкладки пусть спросят ещё раз. */
  again: (m, sender) => chrome.tabs.sendMessage(sender.tab.id, { t: "again" }).then(() => null, () => null),
};
const POPUP = {
  me,
  login: ({ clientId, secret }) => login(clientId, secret),
  logout,
  watching: async ({ force }) => {
    const v = await watching(force);
    const { last = {} } = await sync.get("last");
    return v.map((x) => ({ ...x, fresh: fresh(x), last: last[x.anime.id] || null }));
  },
  journal: async () => {
    const user = (await getAuth())?.user?.id;
    return ((await local.get("journal")).journal || []).filter((e) => e.user === user);
  },
  mode: async ({ mode }) => (await sync.set({ mode: mode === "ask" ? "ask" : "auto" }), settings()),
  site: setSite,
  flush: async () => (await flush(), me()),
};
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !m) return;
  if (m.t === "frame") {
    // плеер во фрейме → страница, на которой он стоит
    chrome.tabs.sendMessage(sender.tab.id, { t: "frame", ...m.d }, { frameId: 0 }).then(reply, () => reply(null));
    return true;
  }
  const own = sender.url?.startsWith(chrome.runtime.getURL(""));
  const fn = Object.hasOwn(API, m.t) ? API[m.t] : own && Object.hasOwn(POPUP, m.t) ? POPUP[m.t] : null;
  if (!fn) return;
  Promise.resolve()
    .then(() => fn(m, sender))
    .then(
      (v) => reply({ ok: v ?? null }),
      (e) => reply({ err: { kind: e.kind || "bug", message: e.kind ? e.message : "Ошибка расширения: " + e.message } })
    );
  return true;
});

// вошли или вышли: открытые страницы перечитают карточку
local.onChanged.addListener(async (ch) => {
  if (!ch.auth || ch.auth.newValue?.user?.id === ch.auth.oldValue?.user?.id) return;
  for (const t of await chrome.tabs.query({ url: ["http://*/*", "https://*/*"], discarded: false })) chrome.tabs.sendMessage(t.id, { t: "auth" }, { frameId: 0 }).catch(() => {});
});

chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd !== "toggle-card") return;
  tab ??= (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (tab) chrome.tabs.sendMessage(tab.id, { t: "toggle" }, { frameId: 0 }).catch(() => {});
});
chrome.runtime.onInstalled.addListener(async () => {
  void prune();
  // чтобы не перезагружать уже открытые вкладки
  const [every, top] = chrome.runtime.getManifest().content_scripts;
  for (const t of await chrome.tabs.query({ url: ["http://*/*", "https://*/*"], discarded: false })) {
    chrome.scripting
      .executeScript({ target: { tabId: t.id, allFrames: true }, files: every.js })
      .then(() => chrome.scripting.executeScript({ target: { tabId: t.id }, files: top.js }))
      .catch(() => {});
  }
});
chrome.runtime.onStartup.addListener(() => (void prune(), void flush()));
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "flush") void flush();
  else if (a.name === "dev-reload") void devAutoReload();
});
void chrome.alarms.clear("badge"); // до 0.1.3 на значке была цифра новых серий

// папку обновили на диске — расширение перезапускается само (как у остальных расширений)
async function devAutoReload() {
  try {
    if (!chrome.runtime.getManifest().update_url && !(await chrome.alarms.get("dev-reload"))) chrome.alarms.create("dev-reload", { periodInMinutes: 0.5 });
    const disk = await (await fetch(chrome.runtime.getURL("manifest.json"), { cache: "no-store" })).json();
    if (disk?.version && disk.version !== chrome.runtime.getManifest().version && !flushing && !locks.size && !refreshing) chrome.runtime.reload();
  } catch {}
}
void devAutoReload();
