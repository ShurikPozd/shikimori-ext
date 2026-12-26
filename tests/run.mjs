// Сквозная проверка в настоящем Chrome без окна: node tests/run.mjs. В сеть не ходит.
// Снимки: SHIKI_OUT=папка (с настоящими обложками: SHIKI_ONLINE=1).
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "./cdp.mjs";
import { shikimori, ANIMES } from "./mock.mjs";

// Пять независимых части идут одновременно, каждая со своим Chrome и своим сервером
if (!process.env.SHIKI_PART) {
  const res = await Promise.all([1, 2, 3, 4, 5].map((n) => new Promise((r) => {
    const c = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, SHIKI_PART: String(n) } });
    let out = "";
    for (const st of [c.stdout, c.stderr]) st.on("data", (d) => (out += d));
    c.on("exit", (code) => (console.log(out.trim()), r(code)));
  })));
  process.exit(res.some(Boolean) ? 1 : 0);
}
const PART = +process.env.SHIKI_PART;
const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(HERE, "..");
const OUT = process.env.SHIKI_OUT;
const ONLINE = !!process.env.SHIKI_ONLINE;
if (OUT) mkdirSync(OUT, { recursive: true });
const { db, api, rateOf } = shikimori();
if (ONLINE) {
  // у части аниме на стенде выдуманные номера: обложку берём у настоящего, а не чужую
  const REAL = { 60000: 60852, 70001: 120, 70002: 38680, 80001: 63098, 90001: 32281 };
  const ids = ANIMES.map((a) => REAL[a.id] || a.id);
  const r = await fetch("https://shikimori.io/api/graphql", { method: "POST", headers: { "content-type": "application/json", "user-agent": "Shiki Nearby" }, body: JSON.stringify({ query: `{animes(ids:"${ids}",limit:50){id poster{mainUrl}}}` }) }).then((x) => x.json()).catch(() => null);
  const by = Object.fromEntries((r?.data?.animes || []).map((a) => [a.id, a.poster?.mainUrl]));
  for (const a of ANIMES) a.poster.mainUrl = by[REAL[a.id] || a.id] || "";
}

// тишина нужной длины: плееру хватает
function wav(sec, rate = 3000) {
  const n = Math.round(sec * rate);
  const b = Buffer.alloc(44 + n, 128);
  b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(n, 40);
  return b;
}
const page = (title, body, head = "") => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title>${head}<style>body{font:16px system-ui;margin:0;padding:24px;background:#20272b;color:#dfe7ea}iframe,video{width:860px;height:480px;border:0;background:#000;display:block}li{display:inline-block;padding:8px 12px;margin:3px;background:#36424a;cursor:pointer}.active{background:#3f7f95}</style></head><body>${body}</body></html>`;
const PLAYER = (n, extra = "") => page("Player", `<video id="v" src="/a${n}.wav" style="width:100vw;height:100vh"></video>${extra}`).replace("padding:24px", "padding:0");
const eps = (n, src, on = 1) => Array.from({ length: n }, (_, i) => `<li data-file="${src(i + 1)}" class="${i + 1 === on ? "active" : ""}" onclick="document.querySelectorAll('li').forEach(l=>l.classList.toggle('active',l===this));document.querySelector('iframe').src=this.dataset.file">${i + 1} серия</li>`).join("");
const PORT = { v: 0 };
const pl = (n) => `http://player.test:${PORT.v}/embed/${1049900 + n}/`;
const PAGES = {
  "/anime/video/episode/a30b494e-6ac7-455d-9dc7-58be991bc6a9": () => page("Псай · Псайрен — смотреть онлайн | AniLiberty", `<h1>Псай</h1><video id="v" src="/ep.webm"></video>`),
  "/oauth/applications/5/edit": () => page("Shiki Nearby", `<h1>Shiki Nearby</h1><textarea name="oauth_application[redirect_uri]">https://djcpfmiiegenkodlcfifkkchngiidoag.chromiumapp.org/</textarea><div><p>Client ID</p><p>${"CLIENT".padEnd(64, "0")}</p><p>Client Secret</p><p>${"s".repeat(64)}</p></div>`),
  "/oauth/applications/6/edit": () => page("Чужое", `<h1>Чужое</h1><textarea name="oauth_application[redirect_uri]">https://other.test/</textarea><div><p>Client ID</p><p>${"o".repeat(64)}</p><p>Client Secret</p><p>${"o".repeat(64)}</p></div>`),
  "/animes/64534-koori": () => page("Ледяная стена 2 / Аниме", `<h1>Ледяная стена 2 / Koori no Jouheki 2nd Season</h1><p>Страница Шикимори</p>`),
  // как на AnimeJoy: подменённые буквы, список с адресами плееров, фрейм с другого домена
  "/tv/5633-wall-2.html": () => page("Лeдянaя стeнa (2 сезон) субтитры смотреть аниме онлайн", `<h1>Лeдянaя стeнa (2 ceзoн) [13 из 13]</h1><h2 class="romanji">Kооri nо Jоuheki 2nd Season</h2><iframe allowfullscreen src="${pl(1)}"></iframe><ul>${eps(13, pl)}</ul>`),
  "/anime/fruits": () => page("Корзинка фруктов смотреть аниме онлайн", `<h1>Корзинка фруктов</h1><iframe src="${pl(1)}"></iframe><ul>${eps(12, pl)}</ul>`),
  "/anime/aot": () => page("Атака титанов — смотреть аниме онлайн", `<h1>Атака титанов</h1><iframe src="http://player.test:${PORT.v}/kodik"></iframe>`),
  "/anime/aot-all": () => page("Атака титанов 27 серия смотреть аниме", `<h1>Атака титанов 27 серия</h1><iframe src="${pl(3)}"></iframe>`),
  "/anime/psyren/3": () => page("Псайрен — 3 серия: Псай | Сайт", `<h1>Псайрен</h1><video id="v" src="/a200.wav"></video>`),
  "/anime/psyren/7": () => page("Псайрен — 7 серия: Псай | Сайт", `<h1>Псайрен</h1><video id="v" src="/a200.wav"></video>`),
  "/movie": () => page("Имя твоё смотреть аниме онлайн", `<h1>Имя твоё / Kimi no Na wa.</h1><video id="v" src="/a200.wav"></video>`),
  "/noep": () => page("Псайрен смотреть аниме онлайн", `<h1>Псайрен</h1><video id="v" src="/a200.wav"></video>`),
  "/shadow": () => page("Псайрен 2 серия смотреть аниме онлайн", `<h1>Псайрен</h1><iframe src="http://player.test:${PORT.v}/shadowpl"></iframe>`),
  "/news": () => page("Новости", `<h1>Как приготовить борщ</h1><video id="v" src="/a200.wav"></video>`),
  "/kodik": () => PLAYER(200, `<div class="serial-seasons-box" style="position:fixed;top:0"><select><option>1 сезон</option><option selected>2 сезон</option></select></div><div class="serial-series-box" style="position:fixed;top:0;left:120px"><select><option data-title="1 серия">1 серия</option><option selected data-title="2 серия">2 серия</option></select></div>`),
  "/shadowpl": () => page("P", `<x-player></x-player><script>customElements.define('x-player',class extends HTMLElement{connectedCallback(){const r=this.attachShadow({mode:'closed'});const v=document.createElement('video');v.src='/a200.wav';v.style.cssText='width:800px;height:440px';r.append(v);globalThis.v=v}})</script>`),
};
const server = createServer((q, s) => {
  const chunks = [];
  q.on("data", (c) => chunks.push(c)).on("end", () => {
    const host = q.headers.host.split(":")[0];
    const path = q.url.split("?")[0];
    if (host === "shikimori.test" && !PAGES[path]) return api(q, s, Buffer.concat(chunks).toString()).catch((e) => s.writeHead(500).end(e.stack));
    if (host === "aniskip.test") return s.writeHead(404, { "content-type": "application/json" }).end('{"found":false}');
    const w = /^\/a(\d+)\.wav$/.exec(path);
    if (w) {
      const b = wav(+w[1]);
      const r = /bytes=(\d+)-(\d*)/.exec(q.headers.range || "");
      const from = r ? +r[1] : 0;
      const to = r && r[2] ? +r[2] : b.length - 1;
      return s.writeHead(r ? 206 : 200, { "content-type": "audio/wav", "accept-ranges": "bytes", "content-length": to - from + 1, ...(r ? { "content-range": `bytes ${from}-${to}/${b.length}` } : {}) }).end(b.subarray(from, to + 1));
    }
    const p = path.startsWith("/embed/") ? () => PLAYER(200) : PAGES[path];
    if (!p) return s.writeHead(404).end();
    s.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(p());
  });
});
await new Promise((r) => server.listen(0, r));
PORT.v = server.address().port;

// копия расширения, которая смотрит на подставной сервер
const EXT = mkdtempSync(join(tmpdir(), "shiki-ext-"));
cpSync(SRC, EXT, { recursive: true, filter: (f) => !/[\\/](tests|plan|research|\.git)([\\/]|$)/.test(f) });
const det = join(EXT, "detect.js");
writeFileSync(det, readFileSync(det, "utf8").replace("^(www\\.)?(shikimori\\.\\w+|", "^(www\\.)?(shikimori\\.test|"));
const bg = join(EXT, "background.js");
writeFileSync(bg, readFileSync(bg, "utf8").replace('"https://shikimori.io"', `"http://shikimori.test:${PORT.v}"`).replace('"https://api.aniskip.com"', `"http://aniskip.test:${PORT.v}"`));

const b = await launch({ online: ONLINE });
let failed = 0;
const ok = (name, cond, extra = "") => {
  if (!cond) failed++;
  console.log(`${cond ? "ok  " : "FAIL"} ${name}${cond ? "" : " " + JSON.stringify(extra)}`);
};
const targets = new Map();
const worlds = new Map(); // sessionId → контекст расширения
const errors = [];
b.on((m) => {
  if (m.method === "Target.attachedToTarget") {
    const { sessionId, targetInfo } = m.params;
    targets.set(sessionId, targetInfo);
    b.send("Runtime.enable", {}, sessionId).catch(() => {});
    if (targetInfo.type === "page") b.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId).catch(() => {});
  } else if (m.method === "Target.detachedFromTarget") targets.delete(m.params.sessionId);
  else if (m.method === "Runtime.executionContextCreated" && m.params.context.name === "Шики рядом") worlds.set(m.sessionId, m.params.context.id);
  else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});
const ev = async (sid, expression, contextId) => {
  const r = await b.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true, ...(contextId ? { contextId } : {}) }, sid);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const until = async (fn, ms = 6000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await sleep(80);
  }
};
const find = (pred) => until(async () => { for (const [sid, t] of [...targets].reverse()) if (pred(t)) return sid; }); // свежие впереди: фреймы закрытых вкладок остаются в списке
const shot = async (sid, name) => {
  if (!OUT) return;
  await sleep(ONLINE ? 1200 : 250);
  const { data } = await b.send("Page.captureScreenshot", { format: "png" }, sid);
  writeFileSync(join(OUT, name + ".png"), Buffer.from(data, "base64"));
};
const ROOT = `(()=>{const e=document.getElementById('shiki-near');return e&&chrome.dom.openOrClosedShadowRoot(e)})()`;
const ui = (sid, expr) => ev(sid, `(()=>{const r=${ROOT};if(!r)return null;const vis=(s)=>{const e=r.querySelector(s);return e&&!e.closest('.off')?e:null};const txt=(s)=>vis(s)?.textContent||'';const btn=(t)=>[...r.querySelectorAll('button')].find(b=>!b.closest('.off')&&b.textContent.trim()===t);return ${expr}})()`, worlds.get(sid));
const pill = (sid) => ui(sid, "txt('.pill')");
const toast = (sid) => ui(sid, "txt('.toast p')");
const key = async (sid, k) => { for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: k === "Enter" ? 13 : 27, ...(k === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }, sid); await sleep(250); };
const press = (sid, t) => ui(sid, `(btn(${JSON.stringify(t)})?.click(),!!btn)`);

try {
  const { id } = await b.send("Extensions.loadUnpacked", { path: EXT });
  ok("номер расширения постоянный", id === "djcpfmiiegenkodlcfifkkchngiidoag", id);
  await b.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
  await b.send("Target.setDiscoverTargets", { discover: true });
  const sw = await find((t) => t.type === "service_worker" && t.url.includes(id));
  await sleep(400);
  const store = (o) => ev(sw, `chrome.storage.local.set(${JSON.stringify(o)})`);
  const user = { auth: { access: "T0", refresh: "R0", until: Date.now() + 1e9, user: { id: "7", name: "Тест" } } };
  const open = async (path, { host = "animesite.test", w = 1280, h = 860 } = {}) => {
    const { targetId } = await b.send("Target.createTarget", { url: `http://${host}:${PORT.v}${path}`, newWindow: true, width: w, height: h });
    const sid = await find((t) => t.targetId === targetId);
    await until(() => worlds.get(sid));
    const frame = () => find((t) => t.type === "iframe");
    return { sid, frame, close: async () => { await b.send("Target.closeTarget", { targetId }); await sleep(150); } };
  };
  // 200-секундная «серия» на скорости 16 — это 10 секунд
  const play = (sid) => ev(sid, "v.muted=true;v.playbackRate=16;v.play()");
  const rate = (a, episodes, x = {}) => { const id = String(++db.seq); db.rates.set(id, { id, user_id: 7, target_id: a, target_type: "Anime", status: "watching", episodes, score: 0, rewatches: 0, ...x }); };
  const fresh = async () => { db.rates.clear(); db.log.length = 0; await ev(sw, "(async()=>{const a=await chrome.storage.local.get(null);await chrome.storage.local.remove(Object.keys(a).filter(k=>/^(c:|r:|journal|queue|watching|nag)/.test(k)));mem.clear()})()"); };

  const pop = async (tail = "") => { const { targetId } = await b.send("Target.createTarget", { url: `chrome-extension://${id}/popup/popup.html${tail}`, newWindow: true, width: tail ? 900 : 460, height: tail ? 860 : 640 }); const sid = await find((t) => t.targetId === targetId); await until(() => ev(sid, "!!document.querySelector('section')")); return { sid, close: () => b.send("Target.closeTarget", { targetId }) }; };
  let p, q, f, t;
  if (PART > 1) await store(user);
  if (PART === 1) {
  console.log("— без входа");
  p = await open("/tv/5633-wall-2.html");
  ok("аниме узнано, кнопка есть", (await until(() => pill(p.sid))) === "Шикимори", await pill(p.sid));
  await ui(p.sid, "vis('.pill').click()");
  ok("в карточке нужный сезон", (await ui(p.sid, "txt('h2')")) === "Ледяная стена 2", await ui(p.sid, "txt('.card')"));
  ok("просит войти", /Войдите в Шикимори/.test(await ui(p.sid, "txt('.card')")));
  await p.close();
  p = await open("/news", { host: "news.test" });
  await sleep(2500);
  ok("на обычной странице ничего и ни одного запроса о ней", !(await pill(p.sid)) && !db.log.some((x) => /борщ/.test(x)), db.log);
  await p.close();

  console.log("— вход");
  // настоящее окошко, а не вкладка: его ширину Chrome берёт из самой страницы
  await ev(sw, "chrome.action.openPopup()");
  const box = await until(async () => (await b.send("Target.getTargets")).targetInfos.find((x) => x.type === "page" && x.url.endsWith("/popup/popup.html")));
  t = (await b.send("Target.attachToTarget", { targetId: box.targetId, flatten: true })).sessionId;
  await until(() => ev(t, "!!document.querySelector('section')")); await sleep(500);
  const wide = await ev(t, "({w:innerWidth,body:document.body.offsetWidth,over:[...document.querySelectorAll('.tabs button')].some(b=>b.scrollWidth>b.clientWidth)})");
  ok("окошко нужной ширины, вкладки не налезают", wide.body === 440 && wide.w >= 440 && !wide.over, wide);
  await b.send("Target.closeTarget", { targetId: box.targetId }).catch(() => {}); await sleep(300);
  q = await pop();
  ok("в окошке кнопка входа", /Подключить/.test(await ev(q.sid, "document.querySelector('.main')?.textContent")));
  await shot(q.sid, "popup-start");
  await q.close();
  q = await pop("?tab");
  ok("шаги входа и адрес возврата видны", await ev(q.sid, `[...document.querySelectorAll('input')].some(i=>i.value==='https://${id}.chromiumapp.org/')`));
  await shot(q.sid, "popup-login");
  await q.close();
  p = await open("/oauth/applications/6/edit", { host: "shikimori.test" }); await sleep(1500);
  ok("чужое приложение не трогает", !(await toast(p.sid)), await toast(p.sid));
  await p.close();
  p = await open("/oauth/applications/5/edit", { host: "shikimori.test" });
  await until(() => toast(p.sid));
  ok("на странице приложения предлагает подключиться", /Подключить/.test(await toast(p.sid)), await toast(p.sid));
  await shot(p.sid, "connect");
  await press(p.sid, "Подключить");
  await until(async () => /Готово/.test(await toast(p.sid)), 12000);
  const login = /Готово, (.+?)!/.exec((await toast(p.sid)) || "")?.[1];
  ok("вход одной кнопкой через окно Шикимори с PKCE", login === "Тест", await toast(p.sid));
  await shot(p.sid, "connect-done");
  await ui(p.sid, "vis('.toast .x').click()"); await sleep(200);
  ok("сообщение закрывается крестиком", !(await toast(p.sid)), await toast(p.sid));
  t = await ev(sw, "Promise.all([sync.get(null),local.get('clientSecret')]).then(([s,l])=>({id:s.clientId?.length,url:s.appUrl,leak:JSON.stringify(s).includes('ssss'),secret:l.clientSecret?.length}))");
  ok("секрет только на этом компьютере", t.id === 64 && t.secret === 64 && !t.leak && /applications\/5\/edit$/.test(t.url), t);
  await p.close();
  if (login !== "Тест") await store(user);

  console.log("— отметка сама");
  await fresh();
  rate(64534, 0, { status: "planned" });
  p = await open("/tv/5633-wall-2.html");
  ok("на кнопке счёт", (await until(async () => (await pill(p.sid)) === "0 из 13" && "да")) === "да", await pill(p.sid));
  f = await p.frame();
  await ev(f, "v.muted=true;v.play().then(()=>{v.currentTime=190})"); await sleep(3500);
  ok("перемотка в конец не считается", rateOf(64534).episodes === 0 && !(await toast(p.sid)));
  await ev(f, "v.currentTime=0"); await play(f);
  await until(() => rateOf(64534).episodes === 1, 15000);
  ok("досмотрели — отмечено, статус «Смотрю»", rateOf(64534).episodes === 1 && rateOf(64534).status === "watching", rateOf(64534));
  await until(() => toast(p.sid));
  ok("сообщение с отменой", /Серия 1 отмечена/.test(await toast(p.sid)), await toast(p.sid));
  await shot(p.sid, "toast");
  const mid = await ui(p.sid, "(()=>{const m=(e)=>{const b=e.getBoundingClientRect();return b.top+b.height/2};const t=vis('.toast'),s=vis('.toast .time').getBoundingClientRect();return {box:m(t),text:m(vis('.toast p')),btn:m(vis('.toast .acts')),x:m(vis('.toast .x')),gap:t.getBoundingClientRect().bottom-s.bottom}})()");
  ok("текст, кнопка и крестик ровно посередине, полоса по нижнему краю", Math.max(...[mid.text, mid.btn, mid.x].map((v) => Math.abs(v - mid.box))) <= 1 && mid.gap === 0, mid);
  // мышь на сообщении: время стоит, ушла — идёт с того же места, а не заново
  const spot = await ui(p.sid, "(()=>{const b=vis('.toast').getBoundingClientRect();return {x:b.left+20,y:b.top+20}})()");
  const strip = () => ui(p.sid, "(vis('.toast .time')?.getAnimations()[0]?.currentTime ?? -1)");
  const mouse = (x, y) => b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }, p.sid);
  await until(async () => (await strip()) > 500);
  await mouse(spot.x, spot.y); await sleep(200);
  const t1 = await strip(); await sleep(1000); const t2 = await strip();
  await mouse(5, 5); await sleep(400); const t3 = await strip();
  ok("мышь ставит таймер на паузу, дальше он идёт с того же места", t1 > 100 && Math.abs(t2 - t1) < 30 && t3 > t2 + 200 && t3 < t2 + 1500, [t1, t2, t3]);
  await press(p.sid, "Отменить");
  await until(() => rateOf(64534).episodes === 0);
  ok("«Отменить» вернуло как было", rateOf(64534).episodes === 0 && rateOf(64534).status === "planned", rateOf(64534));
  ok("представляемся своим именем", [...db.ua].at(-1) === "Shiki Nearby" || [...db.ua].includes("Shiki Nearby"), [...db.ua]);
  await until(async () => /Вернул/.test(await toast(p.sid)) && (await sleep(3300), true));

  console.log("— следующая серия в том же плеере, скачок, две вкладки");
  await ev(p.sid, "document.querySelectorAll('li')[3].click()"); await sleep(1200);
  f = await p.frame(); await play(f);
  await until(() => toast(p.sid), 15000);
  ok("скачок серий — вопрос", /4-ю/.test(await toast(p.sid)) && rateOf(64534).episodes === 0, await toast(p.sid));
  await shot(p.sid, "gap");
  await key(f, "Enter"); // фокус в плеере
  await until(() => rateOf(64534).episodes === 4);
  ok("согласились — отмечено 4", rateOf(64534).episodes === 4, rateOf(64534));
  // Enter закрывает сообщение, даже если фокус остался на кнопке, нажатой мышью
  const click = async (x, y) => { for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }, p.sid); await sleep(200); };
  const said = (re) => until(async () => re.test(await toast(p.sid)));
  await said(/4 отмечена/);
  await ev(p.sid, "(()=>{const x=document.createElement('button');x.id='site';x.style.cssText='position:fixed;left:0;top:0;width:60px;height:40px;z-index:9';x.onclick=()=>x.dataset.n=+(x.dataset.n||0)+1;document.body.append(x)})()");
  await click(20, 20); await key(p.sid, "Enter");
  t = [await toast(p.sid), await ev(p.sid, "site.dataset.n"), rateOf(64534).episodes];
  ok("Enter закрыл сообщение, отметка осталась, кнопка сайта не нажалась", !t[0] && t[1] === "1" && t[2] === 4, t);
  await key(p.sid, "Enter");
  ok("сообщения нет — Enter достаётся сайту", (await ev(p.sid, "site.dataset.n")) === "2");
  await ui(p.sid, "vis('.pill').click()"); await until(() => ui(p.sid, "!!vis('[data-f=inc]')")); await sleep(400);
  const inc = await ui(p.sid, "(()=>{const b=vis('[data-f=inc]').getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}})()");
  await click(inc.x, inc.y); await until(() => rateOf(64534).episodes === 5);
  const had = await said(/5/); await key(p.sid, "Enter"); await sleep(500);
  ok("после «+1» мышью Enter закрывает сообщение, а не отмечает ещё раз", had && !(await toast(p.sid)) && rateOf(64534).episodes === 5, [had, await toast(p.sid), rateOf(64534)]);
  await key(p.sid, "Escape");
  // Mac, «Русская — ПК»: Option+Shift+A даёт «d», Chrome команду не узнаёт, и нажатие приходит на страницу
  const hot = async (sid) => { for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "d", code: "KeyA", windowsVirtualKeyCode: 68, modifiers: 9 }, sid); await sleep(450); return ui(p.sid, "!!vis('.card')"); };
  const keys = (k) => ev(sw, `chrome.commands.getAll=async()=>[{name:'toggle-card',shortcut:'${k}'}],1`);
  await keys("⌥⇧D"); t = [await hot(p.sid)];
  await keys("⌥⇧A"); t.push(await hot(p.sid), await hot(f), await hot(f), await hot(p.sid));
  ok("клавиши карточки работают в русской раскладке: на странице и в плеере; переназначенные не перехватываются", t.join() === "false,true,false,true,false", t);
  const two = await Promise.all([1, 2].map(() => ev(sw, "mark({id:'64534',ep:6,auto:true}).then(r=>r.act+(r.why||''))")));
  ok("две вкладки — одна запись", two.sort().join() === "noneseen,write" && db.log.filter((x) => /"episodes":"6"/.test(x)).length === 1, two);

  await p.close();
  }

  if (PART === 5) {
  console.log("— карточка");
  await fresh(); rate(64534, 5);
  p = await open("/tv/5633-wall-2.html"); await until(() => pill(p.sid));
  await ev(p.sid, "document.querySelectorAll('li')[3].click()"); await sleep(500);
  await ui(p.sid, "vis('.pill').click()"); await until(async () => (await ui(p.sid, "txt('.cnt b')")) === "5 из 13");
  ok("в карточке свежий счёт", (await ui(p.sid, "txt('.cnt b')")) === "5 из 13", await ui(p.sid, "txt('.cnt b')"));
  await shot(p.sid, "card");
  const puts = db.log.length;
  await ui(p.sid, "(()=>{for(let i=0;i<3;i++)r.querySelector('[data-f=inc]').click()})()");
  ok("цифра меняется сразу", (await ui(p.sid, "txt('.cnt b')")) === "8 из 13");
  await until(() => rateOf(64534).episodes === 8);
  await sleep(300);
  ok("три нажатия — одна запись", rateOf(64534).episodes === 8 && db.log.slice(puts).filter((x) => /^PATCH/.test(x)).length === 1, db.log.slice(puts));
  await ui(p.sid, "r.querySelector('[data-f=dec]').click()");
  await until(() => rateOf(64534).episodes === 7);
  ok("минус работает", rateOf(64534).episodes === 7);
  await ui(p.sid, "(()=>{const s=r.querySelector('[data-f=sc]');s.value='9';s.dispatchEvent(new Event('change'))})()");
  await until(() => rateOf(64534).score === 9);
  ok("оценка сохранена", rateOf(64534).score === 9);
  await ui(p.sid, "r.querySelector('[data-f=st]').focus()");
  if (OUT) { const [x, y] = await ui(p.sid, "(()=>{const q=r.querySelector('[data-f=st]').getBoundingClientRect();return [q.left+40,q.top+20]})()"); for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }, p.sid); await sleep(200); ok("список раскрывается", await ui(p.sid, "r.querySelector('[data-f=st]').matches(':open')")); await ev(sw, "chrome.tabs.query({}).then(t=>{for(const x of t)chrome.tabs.sendMessage(x.id,{t:'frame',k:'progress',dur:200,share:0.4},{frameId:0}).catch(()=>0);return 1})"); await sleep(400); ok("перерисовка не закрывает список", await ui(p.sid, "r.querySelector('[data-f=st]').matches(':open')")); await shot(p.sid, "select"); await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, p.sid); await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, p.sid); await sleep(400); }
  ok("Esc закрывает список, а не карточку", await ui(p.sid, "!!vis('.card')&&!r.querySelector('select:open')"));
  await press(p.sid, "Порядок");
  await until(() => ui(p.sid, "r.querySelectorAll('.list .it').length===2"));
  ok("порядок просмотра по годам", /Ледяная стена.*Ледяная стена 2/.test(await ui(p.sid, "txt('.list')")), await ui(p.sid, "txt('.list')"));
  await shot(p.sid, "card-order");
  await press(p.sid, "В планы");
  await until(() => rateOf(60000));
  ok("в планы из списка", rateOf(60000)?.status === "planned", rateOf(60000));
  await press(p.sid, "Похожее"); await until(() => ui(p.sid, "/Псайрен/.test(txt('.list'))"));
  ok("похожее", /Псайрен/.test(await ui(p.sid, "txt('.list')")));
  await press(p.sid, "Описание");
  ok("описание без разметки", /Описание героя & мира/.test(await ui(p.sid, "txt('.about')")), await ui(p.sid, "txt('.about')"));
  ok("карточка влезает в окно", await ui(p.sid, "(()=>{const c=r.querySelector('.card').getBoundingClientRect();return c.top>=0&&c.bottom<=innerHeight&&c.right<=innerWidth})()"));
  await ui(p.sid, "r.querySelector('[data-f=x]').click()");
  ok("закрылась", !(await ui(p.sid, "!!vis('.card')")));

  await p.close();
  }

  if (PART === 2) {
  console.log("— последняя серия, без связи");
  await fresh(); rate(64534, 12);
  p = await open("/tv/5633-wall-2.html"); await until(() => pill(p.sid));
  await ev(p.sid, "document.querySelectorAll('li')[12].click()"); await sleep(1200);
  f = await p.frame(); await play(f);
  await until(() => rateOf(64534).status === "completed", 15000);
  ok("последняя — «Просмотрено»", rateOf(64534).status === "completed" && rateOf(64534).episodes === 13, rateOf(64534));
  await until(() => toast(p.sid));
  await press(p.sid, "Оценить"); await sleep(500);
  ok("предложена оценка", /Как вам/.test(await ui(p.sid, "txt('.fin')")), await ui(p.sid, "txt('.card')"));
  await shot(p.sid, "finale");
  await p.close();
  await fresh(); rate(80001, 2);
  p = await open("/anime/psyren/3");
  await until(async () => (await pill(p.sid)) === "2 из 12");
  db.down = true;
  await play(p.sid);
  await until(() => toast(p.sid), 15000);
  ok("нет связи — обещает отправить позже", /отправлю позже/.test(await toast(p.sid)), await toast(p.sid));
  ok("а счёт уже новый", (await pill(p.sid)) === "3 из 12", await pill(p.sid));
  db.down = false;
  await ev(sw, "flush()");
  ok("связь вернулась — записано", rateOf(80001).episodes === 3, rateOf(80001));
  // отложенное: пока ждали связи, на другом компьютере ушли вперёд
  const late = async (op) => (await ev(sw, `chrome.storage.local.set({queue:[${JSON.stringify({ token: "q", user: "7", id: "80001", at: 1, ...op })}]}).then(flush)`), rateOf(80001));
  rateOf(80001).episodes = 6;
  t = await late({ kind: "ep", ep: 4, patch: { episodes: 4 } });
  ok("старая отметка не откатывает новую", t.episodes === 6, t);
  t = await late({ kind: "ep", ep: 7, patch: { episodes: 7 } });
  ok("а нужная доходит", t.episodes === 7, t);
  t = await late({ kind: "ep", ep: 9, patch: { episodes: 9 }, user: "99" });
  ok("чужая очередь ждёт хозяина", t.episodes === 7 && (await ev(sw, "getQueue().then(q=>q.length)")) === 1, t);
  await ev(sw, "chrome.storage.local.remove('queue')");
  Object.assign(rateOf(80001), { status: "completed", episodes: 12 });
  t = await ev(sw, "set({id:'80001',patch:{status:'planned'},onlyNew:true}).then(r=>r.act)");
  ok("«В планы» не стирает «Просмотрено»", t === "none" && rateOf(80001).status === "completed", [t, rateOf(80001)]);
  await p.close();

  console.log("— вопрос не переезжает на другое аниме");
  await fresh();
  p = await open("/anime/psyren/3"); await until(() => pill(p.sid));
  await play(p.sid); await until(() => toast(p.sid), 15000);
  ok("спросил про пропущенные", /3-ю/.test(await toast(p.sid)), await toast(p.sid));
  await ev(p.sid, `history.pushState({},"","/tv/other.html");document.title="Ледяная стена 2 смотреть аниме онлайн";document.querySelector("h1").textContent="Ледяная стена 2";v.pause();1`);
  await until(async () => !(await toast(p.sid)), 12000);
  ok("на другом аниме вопрос убран", !(await toast(p.sid)) && !rateOf(80001) && !rateOf(64534), await toast(p.sid));
  await p.close();

  console.log("— сомнение и память ответов");
  await fresh();
  p = await open("/anime/fruits");
  ok("одинаковые названия — вопрос", (await until(() => pill(p.sid))) === "Это оно?", await pill(p.sid));
  await ui(p.sid, "vis('.pill').click()");
  await shot(p.sid, "ask");
  await ui(p.sid, "[...r.querySelectorAll('.list .it')].find(e=>/2019/.test(e.textContent)).click()");
  await until(() => ui(p.sid, "/Корзинка/.test(txt('h2'))"));
  ok("выбрали нужное", /весна 2019/.test(await ui(p.sid, "txt('.head')")), await ui(p.sid, "txt('.head')"));
  await p.close();
  p = await open("/anime/fruits");
  ok("второй раз не спрашивает", (await until(() => pill(p.sid))) === "0 из 25", await pill(p.sid));
  await p.close();

  console.log("— сезон из плеера, сквозная нумерация");
  p = await open("/anime/aot");
  await until(() => pill(p.sid));
  f = await p.frame(); await play(f);
  await until(async () => rateOf(25777), 15000);
  const s2 = await until(() => toast(p.sid));
  if (/2-ю/.test(s2 || "")) await press(p.sid, "Отметить по 2-ю");
  await until(() => rateOf(25777));
  ok("Kodik сказал «2 сезон» — отмечен второй сезон", rateOf(25777)?.episodes === 2 && !rateOf(16498), [...db.rates.values()]);
  await p.close();
  await fresh(); rate(16498, 25, { status: "completed" });
  p = await open("/anime/aot-all");
  await until(() => pill(p.sid));
  f = await p.frame(); await play(f);
  await until(() => toast(p.sid), 15000);
  ok("27-я при 25 сериях — спрашивает про второй сезон", /Атака титанов 2/.test(await toast(p.sid)), await toast(p.sid));
  await press(p.sid, "Да");
  await until(async () => /2-ю/.test((await toast(p.sid)) || "") || rateOf(25777));
  await press(p.sid, "Отметить по 2-ю"); await until(() => rateOf(25777));
  ok("и отмечает там 2-ю", rateOf(25777)?.episodes === 2, rateOf(25777));
  await p.close();

  }

  if (PART === 3) {
  console.log("— фильм, неизвестная серия, закрытый плеер, режим вопросов");
  await fresh();
  p = await open("/movie"); await until(() => pill(p.sid)); await play(p.sid);
  await until(() => rateOf(90001), 15000);
  ok("фильм сразу «Просмотрено»", rateOf(90001)?.status === "completed", rateOf(90001));
  await p.close();
  rate(80001, 4);
  p = await open("/noep"); await until(() => pill(p.sid)); await play(p.sid);
  await until(() => toast(p.sid), 15000);
  ok("номер не виден — предлагает следующую, сам не отмечает", /Отметить 5-ю/.test(await toast(p.sid)) && rateOf(80001).episodes === 4, await toast(p.sid));
  await key(p.sid, "Escape");
  ok("Esc — «нет»", !(await toast(p.sid)) && rateOf(80001).episodes === 4, await toast(p.sid));
  await ui(p.sid, "vis('.pill').click()"); await key(p.sid, "Escape");
  ok("Esc закрывает карточку", !(await ui(p.sid, "!!vis('.card')")));
  await ui(p.sid, "vis('.pill').click()"); await press(p.sid, "Это другое аниме");
  await ui(p.sid, "(()=>{const i=r.querySelector('input');i.focus();i.value='Имя твоё';i.dispatchEvent(new Event('input'))})()");
  await until(() => ui(p.sid, "/Имя твоё/.test(txt('.list'))")); await key(p.sid, "Enter");
  await until(() => ui(p.sid, "/Имя твоё/.test(txt('h2'))"));
  ok("Enter в поиске выбирает первое", (await ui(p.sid, "txt('h2')")) === "Имя твоё", await ui(p.sid, "txt('.card')"));
  await ev(sw, "chrome.storage.sync.get(null).then(a=>chrome.storage.sync.remove(Object.keys(a).filter(k=>/^b\\d/.test(k))))");
  await p.close();
  await fresh(); rate(80001, 1);
  await ev(sw, "chrome.storage.sync.set({mode:'ask'})");
  p = await open("/shadow"); await until(() => pill(p.sid)); f = await p.frame(); await sleep(3200); await play(f);
  await until(() => toast(p.sid), 15000);
  ok("плеер в закрытом блоке виден, режим вопросов спрашивает", /Досмотрели серию 2/.test(await toast(p.sid)) && rateOf(80001).episodes === 1, await toast(p.sid));
  await ev(sw, "chrome.storage.sync.set({mode:'auto'})");
  await p.close();

  console.log("— на самом Шикимори, где смотреть");
  await fresh(); rate(64534, 5);
  await ev(sw, "sync.set({last:{64534:{u:'https://animejoy.ru/tv/5633.html',h:'animejoy.ru',at:1}}})");
  await ev(sw, `globalThis.realFetch??=fetch;globalThis.fetch=(u,o)=>{u=String(u);const J=(x)=>Promise.resolve(new Response(typeof x==='string'?x:JSON.stringify(x)));
    if(u.includes('animejoy.ru'))return J('<a href="https://animejoy.ru/tv-serialy/5497-wall.html">Лeдянaя стeнa (1 ceзoн) [14 из 14]</a><a href="https://animejoy.ru/tv-serialy/5633-wall-2.html">Лeдянaя стeнa (2 ceзoн) [13 из 13]</a>');
    if(u.includes('aniliberty'))return J([{alias:'wall',shikimori:{id:60000}},{alias:'wall-2',shikimori:{id:64534}}]);
    if(u.includes('yani.tv/search'))return J({response:[]});if(u.includes('smotret'))return Promise.reject(new Error('x'));if(/anidub|vost|animedia|jut/.test(u))return J(u.includes('api.animevost')?{data:[]}:'');return realFetch(u,o)};1`);
  p = await open("/animes/64534-koori", { host: "shikimori.test" });
  ok("на Шикимори кнопка «Где смотреть»", (await until(() => pill(p.sid))) === "Где смотреть", await pill(p.sid));
  await ui(p.sid, "vis('.pill').click()");
  await until(() => ui(p.sid, "/Не ответили/.test(txt('.list'))"), 9000);
  const wh = await ui(p.sid, "[...r.querySelectorAll('.site')].map(e=>e.textContent+' '+e.href)");
  ok("сайты с пометкой, свой первым, сезон верный", wh?.length === 2 && /AnimeJoyСубтитры, 13 серийЗдесь вы смотрелиОткрыть/.test(wh[0]) && /AniLibertyОзвучкаОткрыть .*releases\/wall-2$/.test(wh[1]), wh);
  ok("кто не ответил, написано", /Не ответили: Anime365/.test(await ui(p.sid, "txt('.list')")), await ui(p.sid, "txt('.list')"));
  await shot(p.sid, "where");
  await p.close();
  await ev(sw, "globalThis.fetch=realFetch;sync.remove('last');1");

  console.log("— уже открытая вкладка");
  const shiki = await open("/animes/64534-koori", { host: "shikimori.test" });
  const site = await open("/tv/5633-wall-2.html"); await until(() => pill(site.sid)); await until(() => pill(shiki.sid));
  const siteUrl = await ev(site.sid, "location.href");
  const other = await open("/oauth/applications/6/edit", { host: "shikimori.test" });
  // без экрана каждая страница живёт в своём окне: собираем их в одно
  const win = await ev(sw, "chrome.tabs.query({url:'http://*/*'}).then(async a=>{const w=a[0].windowId;await chrome.tabs.move(a.slice(1).map(t=>t.id),{windowId:w,index:-1});return w})");
  const tabs = () => ev(sw, `chrome.tabs.query({}).then(a=>({n:a.length,at:a.find(t=>t.active&&t.windowId===${win})?.url}))`);
  const go = async (m) => { const n = (await tabs()).n; const r = await ev(sw, `openTab(${JSON.stringify(m)},{})`); await sleep(300); const t = await tabs(); return { r, more: t.n - n, at: t.at }; };
  t = await go({ url: siteUrl + "#player" });
  ok("тот же адрес — переходим, новой вкладки нет", t.r === "old" && t.more === 0 && t.at === siteUrl, t);
  t = await go({ url: "https://shikimori.io/animes/z64534-other-name", near: true });
  ok("Шикимори узнаём по номеру аниме", t.r === "old" && t.more === 0 && /shikimori\.test.*64534/.test(t.at), t);
  ok("и карточка сразу раскрыта", await until(() => ui(shiki.sid, "!!vis('.card')")));
  t = await go({ url: new URL("/search?q=wall", siteUrl).href, id: "64534" });
  ok("другая страница сайта, но то же аниме — эта вкладка", t.r === "old" && t.at === siteUrl, t);
  await ui(site.sid, "vis('.pill').click()"); await until(() => ui(site.sid, "!!vis('a[target=_blank]')"));
  const before = (await tabs()).n;
  await ui(site.sid, "vis('a[target=_blank]').click()"); await sleep(700);
  t = await tabs();
  ok("ссылка в карточке ведёт в открытую вкладку", t.n === before && /shikimori\.test.*64534/.test(t.at), t);
  await go({ url: "https://shikimori.io/animes/64534" });
  q = await pop(); await until(() => ev(q.sid, "!!document.querySelector('.it button')"));
  const label = await ev(q.sid, "(()=>{const b=document.querySelector('.it button');b.click();return b.textContent})()"); await sleep(900);
  t = await tabs();
  ok("«Открыть» в окошке ведёт в открытую вкладку", label === "Открыть" && t.n === before && t.at === siteUrl, [label, before, t]);
  const nextUrl = siteUrl + "?ep=6";
  t = await go({ url: nextUrl, from: siteUrl, id: "64534" });
  await until(async () => (await tabs()).at === nextUrl); t.at = (await tabs()).at;
  ok("досмотренная серия: в той же вкладке следующая", t.r === "old" && t.more === 0 && t.at === nextUrl, t);
  t = await go({ url: new URL("/search?q=none", siteUrl).href, id: "1" });
  ok("другое аниме — новая вкладка", t.r === "new" && t.more === 1, t);
  for (const x of [shiki, site, other]) await x.close();

  }

  if (PART === 4) {
  console.log("— просмотренное, ключ, выключение, узкое окно");
  await fresh(); rate(80001, 12, { status: "completed", score: 8 });
  p = await open("/anime/psyren/7"); await until(() => pill(p.sid)); await play(p.sid); await until(() => ev(p.sid, "v.currentTime>190"), 14000);
  ok("просмотренное не трогаем", rateOf(80001).episodes === 12 && !db.log.some((x) => /^(PATCH|POST)/.test(x)), db.log);
  await b.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 640, deviceScaleFactor: 1, mobile: false }, p.sid);
  await ui(p.sid, "vis('.pill').click()"); await sleep(400);
  ok("узкое окно: ничего не вылезает", await ui(p.sid, "(()=>{const c=r.querySelector('.card');const q=c.getBoundingClientRect();return q.left>=0&&q.right<=innerWidth&&c.scrollWidth<=c.clientWidth})()"));
  await shot(p.sid, "card-narrow");
  await b.send("Emulation.clearDeviceMetricsOverride", {}, p.sid);
  await b.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] }, p.sid);
  await shot(p.sid, "card-dark");
  await b.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] }, p.sid);
  await shot(p.sid, "card-light");
  await press(p.sid, "Не показывать на этом сайте"); await sleep(400);
  ok("выключается на сайте", !(await ui(p.sid, "!!vis('.pill')")));
  await ev(sw, "chrome.storage.sync.set({sites:{}})");
  await p.close();
  await ev(sw, "local.get('auth').then(({auth})=>local.set({auth:{...auth,until:0}}))");
  const n0 = db.refreshes;
  const r3 = await ev(sw, "Promise.all([1,2,3].map(()=>call('/api/v2/user_rates?target_id=80001',{must:true}))).then(x=>x.length,e=>e.message)");
  ok("ключ обновился один раз на три запроса", r3 === 3 && db.refreshes === n0 + 1, [r3, db.refreshes - n0]);

  console.log("— AniLiberty: точный номер от самого сайта");
  await fresh(); rate(80001, 2);
  await ev(sw, `globalThis.realFetch??=fetch;globalThis.fetch=(u,o)=>{u=String(u);const J=(x)=>Promise.resolve(new Response(JSON.stringify(x)));
    if(u.includes('/releases/episodes/'))return J({release:{alias:'psyren'}});
    if(u.includes('/releases/psyren'))return J({alias:'psyren',shikimori:{id:80001},episodes:[{id:'x',ordinal:2},{id:'a30b494e-6ac7-455d-9dc7-58be991bc6a9',ordinal:3,duration:1420,ending:{start:1324}},{id:'n4',ordinal:4}]});return realFetch(u,o)};1`);
  p = await open("/anime/video/episode/a30b494e-6ac7-455d-9dc7-58be991bc6a9", { host: "aniliberty.test" });
  ok("узнано без вопроса", /^(?!Это оно).+/.test((await until(() => pill(p.sid))) || ""), await pill(p.sid));
  await ui(p.sid, "vis('.pill').click()"); await until(() => ui(p.sid, "txt('.card h2')"));
  ok("серия 3 из адреса", /Серия 3/.test(await ui(p.sid, "txt('.line')")), await ui(p.sid, "txt('.line')"));
  const l4 = (await until(() => ev(sw, "sync.get('last').then(x=>x.last?.[80001])")));
  ok("серию только открыли: «Продолжить» ведёт на неё", /bc6a9$/.test(l4?.u || "") && !l4.n, l4);
  await ui(p.sid, "vis('[data-f=inc]').click()"); await until(() => rateOf(80001).episodes === 3);
  const l5 = await until(() => ev(sw, "sync.get('last').then(x=>x.last?.[80001]?.n)"));
  ok("отметили: ведёт на следующую", /episode\/n4$/.test(l5 || ""), l5);
  await p.close();
  await ev(sw, "globalThis.fetch=realFetch;1");

  console.log("— окошко");
  await fresh(); rate(80001, 3); rate(64534, 5);
  await ev(sw, "remember({id:'64534',url:'https://animejoy.ru/x.html',host:'animejoy.ru'})");
  await ev(sw, "mark({id:'80001',ep:4})");
  q = await pop();
  await until(() => ev(q.sid, "document.querySelectorAll('.it').length===2"));
  t = await ev(q.sid, "document.body.innerText");
  ok("«Продолжить»: серия, сайт, сколько вышло", /Серия 6 из 13, animejoy\.ru/.test(t) && /Вышло серий: \d/.test(t), t);
  ok("на значке нет цифр", (await ev(sw, "chrome.action.getBadgeText({})")) === "");
  await shot(q.sid, "popup-go");
  await ev(q.sid, "document.getElementById('t-log').click()"); await until(() => ev(q.sid, "/Серий: 3 → 4/.test(document.body.innerText)"));
  ok("журнал", /Серий: 3 → 4/.test(await ev(q.sid, "document.body.innerText")));
  await shot(q.sid, "popup-log");
  await ev(q.sid, "[...document.querySelectorAll('.it button')][0].click()"); await until(() => rateOf(80001).episodes === 3);
  ok("отмена из журнала", rateOf(80001).episodes === 3);
  await ev(q.sid, "document.getElementById('t-set').click()"); await sleep(300);
  ok("настройки", /Отмечать серии без вопросов/.test(await ev(q.sid, "document.body.innerText")));
  ok("окошко не шире себя", await ev(q.sid, "document.documentElement.scrollWidth<=innerWidth"));
  await shot(q.sid, "popup-set");
  await b.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] }, q.sid);
  await shot(q.sid, "popup-light");
  await q.close();
  // настоящее окошко с длинным списком: полоса прокрутки не должна закрывать правый край
  await ev(sw, "local.get('watching').then(({watching:w})=>local.set({watching:{at:Date.now(),v:Array.from({length:14},(_,i)=>w.v[i%w.v.length])}}))");
  p = await open("/tv/5633-wall-2.html"); await until(() => pill(p.sid));
  await ev(sw, "chrome.action.openPopup()");
  const long = await until(async () => (await b.send("Target.getTargets")).targetInfos.find((x) => x.type === "page" && x.url.endsWith("/popup/popup.html")));
  t = (await b.send("Target.attachToTarget", { targetId: long.targetId, flatten: true })).sessionId;
  await until(() => ev(t, "document.querySelectorAll('.it').length===14")); await sleep(400);
  await shot(t, "popup-long");
  // обложки настоящие, на стенде они есть только с SHIKI_ONLINE=1
  if (ONLINE) ok("в окошке открытое аниме с постером", await ev(t, "!!document.querySelector('.now img')"));
  await b.send("Target.closeTarget", { targetId: long.targetId }).catch(() => {});
  await p.close();
  // на Mac полоса отнимает место у самих 440 px; настоящее окошко так не сжать, поэтому вкладкой
  q = await pop();
  await b.send("Emulation.setDeviceMetricsOverride", { width: 440, height: 600, deviceScaleFactor: 1, mobile: false }, q.sid);
  await until(() => ev(q.sid, "document.querySelectorAll('.it').length===14")); await sleep(400);
  const edge = await ev(q.sid, "({see:document.documentElement.clientWidth,body:document.body.offsetWidth,right:Math.max(...[...document.querySelectorAll('header a,.it button')].map(e=>e.getBoundingClientRect().right))})");
  ok("полоса прокрутки не закрывает правый край", edge.body === 440 && edge.see < 440 && edge.right <= edge.see - 12, edge);
  await shot(q.sid, "popup-mac");
  await q.close();
  }
  ok("ошибок в консоли нет", !errors.length, errors.slice(0, 5));
} catch (e) {
  failed++;
  console.log("FAIL прогон оборвался: " + e.stack);
} finally {
  await b.close();
  server.close();
  rmSync(EXT, { recursive: true, force: true });
}
console.log(failed ? `Часть ${PART}, плохо: ${failed}` : `Часть ${PART}: всё хорошо`);
process.exit(failed ? 1 : 0);
