// Проба на живых сайтах (нужен интернет): node tests/live.mjs. Входа в Шикимори нет, ничего не записывает.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, sleep } from "./cdp.mjs";
const EXT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const J = "https://animejoy.ru/tv-serialy/5633-ledyanaya-stena-2-sezon.html";
const tabs = (name) => `[...document.querySelectorAll('.playlists-lists li')].find(e=>e.textContent.trim()==='${name}')?.click();await new Promise(r=>setTimeout(r,1500));[...document.querySelectorAll('.playlists-videos li')].filter(e=>e.offsetParent&&e.textContent.trim()==='3 серия')[0]?.click()`;
const LIST = [
  ...["AllVideo", "Наш плеер", "VK", "OK", "Mail", "Dzen", "CDA", "Kodik"].map((n) => ["AnimeJoy " + n, J, tabs(n)]),
  ["AniLiberty", "https://aniliberty.top/anime/releases/release/psyren/episodes"],
  ["jut.su", "https://jut.su/sousou-no-frieren/season-1/episode-3.html"],
  ["YummyAnime", "https://old.yummyani.me/catalog/item/vanpanchmen-3-chast-2", "[...document.querySelectorAll('.video-button')].filter(e=>/^\\d+$/.test(e.textContent.trim()))[2]?.click()"],
  ["Anime365", "https://smotret-anime.org/catalog/koori-no-jouheki-2nd-season-43999/3-seriya-387778"],
  ["AniDUB", "https://online.anidub.com/12458-ledjanaja-stena.html"],
  ["Animedia", "https://www.animedia.online/5826-pervyj-porjadok-2/episode/3/seriya-onlayn.html"],
  ["AnimeSpirit", "https://animesss.com/aniserials/video/fant/3367-kot-i-drakon.html"],
  ["YouTube", "https://www.youtube.com/watch?v=CFNXR6k3zwI"],
  ["ya.ru", "https://ya.ru/"],
].concat(process.argv.slice(3).map((u) => [new URL(u).hostname, u]));
const only = process.argv[2] ? new RegExp(process.argv[2], "i") : /./;
const b = await launch({ online: true });
const sess = new Map();
const worlds = new Map();
const kids = new Map();
b.on((m) => {
  if (m.method === "Target.attachedToTarget") {
    const { sessionId, targetInfo } = m.params;
    sess.set(sessionId, targetInfo);
    if (m.sessionId) kids.set(sessionId, m.sessionId);
    b.send("Runtime.enable", {}, sessionId).catch(() => {});
    if (targetInfo.type === "page" || targetInfo.type === "iframe") b.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }, sessionId).catch(() => {});
  } else if (m.method === "Target.detachedFromTarget") (sess.delete(m.params.sessionId), kids.delete(m.params.sessionId));
  else if (m.method === "Runtime.executionContextsCleared") worlds.delete(m.sessionId);
  else if (m.method === "Runtime.executionContextDestroyed") worlds.set(m.sessionId, (worlds.get(m.sessionId) || []).filter((c) => c.id !== m.params.executionContextId));
  else if (m.method === "Runtime.executionContextCreated" && m.params.context.name === "Шики рядом") worlds.set(m.sessionId, [...(worlds.get(m.sessionId) || []), { id: m.params.context.id, frame: m.params.context.auxData.frameId }]);
});
const ev = async (sid, expression, contextId) => {
  const r = await Promise.race([b.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true, ...(contextId ? { contextId } : {}) }, sid), sleep(8000).then(() => ({ result: { value: "нет ответа" } }))]).catch((e) => ({ result: { value: e.message } }));
  return r.exceptionDetails ? r.exceptionDetails.exception?.description?.slice(0, 200) : r.result.value;
};
const { id } = await b.send("Extensions.loadUnpacked", { path: EXT });
await b.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
await sleep(800);
const sw = [...sess].find(([, t]) => t.type === "service_worker" && t.url.includes(id))[0];
await ev(sw, "globalThis.F=[];chrome.runtime.onMessage.addListener((m,s)=>{if(m.t==='frame')F.push([s.tab.id,new URL(s.url||'about:blank').hostname,m.d.k,Math.round(m.d.dur),m.d.player])});1");
await Promise.all(
  LIST.filter(([n]) => only.test(n)).map(async ([name, url, js], i) => {
    await sleep(i * 700);
    const { targetId } = await b.send("Target.createTarget", { url, newWindow: true, width: 1300, height: 900 });
    let sid;
    for (let k = 0; k < 40 && !sid; k++, await sleep(100)) sid = [...sess].find(([, t]) => t.targetId === targetId)?.[0];
    const top = () => worlds.get(sid)?.find((x) => x.frame === targetId)?.id;
    // ждём готовности страницы, а не заданное время: сайты грузятся по-разному
    for (let k = 0; k < 40; k++, await sleep(400)) if (top() && (await ev(sid, "globalThis.ShikiDetect&&document.readyState==='complete'", top())) === true) break;
    await sleep(1500);
    const tabId = await ev(sw, `chrome.tabs.query({}).then(t=>t.find(y=>y.url?.startsWith(${JSON.stringify(url.slice(0, 40))})&&!(globalThis.U??=new Set()).has(y.id)&&U.add(y.id))?.id||0)`);
    if (js) await ev(sid, `(async()=>{${js}})()`);
    await sleep(3000);
    // нажать на плеер настоящей мышью, как человек; потом беззвучно запустить то, что ещё стоит
    const inside = () => [sid, ...[...kids].filter(([k, p]) => p === sid || kids.get(p) === sid).map(([k]) => k)];
    const FIND = "const e=ShikiDetect.players().find(e=>/^https?:/.test(e.src)&&!/moviead|acint/.test(e.src))||ShikiDetect.players()[0];if(!e)return null;";
    await ev(sid, `(()=>{${FIND}e.scrollIntoView({block:'center',behavior:'instant'})})()`, top());
    await sleep(1500);
    const at = await ev(sid, `(()=>{${FIND}const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,e.src.slice(0,50)]})()`, top());
    if (Array.isArray(at)) for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: type === "mouseMoved" ? "none" : "left", clickCount: 1 }, sid).catch(() => {});
    await sleep(4000);
    for (const k of inside()) for (const { id: c } of worlds.get(k) || []) await ev(k, "(()=>{const f=(r)=>{for(const v of r.querySelectorAll('video')){v.muted=true;if(v.paused)v.play().catch(()=>{})}};f(document)})()", c);
    const told = () => ev(sw, `F.some(f=>f[0]===${tabId})`);
    for (let k = 0; k < 9 && !(await told()); k++) {
      await sleep(2000);
      if (k === 1 || k === 4) for (const f of inside()) for (const { id: c } of worlds.get(f) || []) await ev(f, "(()=>{for(const v of document.querySelectorAll('video')){v.muted=true;if(v.paused&&v.clientWidth>200)v.play().catch(()=>{})}})()", c);
    }
    const c = worlds.get(sid)?.find((x) => x.frame === targetId)?.id;
    const out = await ev(sid, `(async()=>{const e=document.getElementById('shiki-near');const r=e&&chrome.dom.openOrClosedShadowRoot(e);const b=r?.querySelector('.pill:not(.off)');b?.click();await new Promise(r=>setTimeout(r,1200));const p=ShikiDetect.page();return JSON.stringify({кнопка:b?.textContent,карточка:(r?.querySelector('.card h2')?.textContent||''),строка:r?.querySelector('.line')?.textContent.slice(0,40),варианты:[...(r?.querySelectorAll('.list .it b')||[])].slice(0,3).map(x=>x.textContent),серия:ShikiDetect.episode(),страница:p?{t:p.titles.slice(0,3),y:p.year,ids:p.ids,key:p.key}:{плееры:ShikiDetect.players().map(e=>e.src),h1:document.querySelector('h1')?.textContent.trim(),фреймы:[...document.querySelectorAll('iframe')].map(e=>[e.src.slice(0,60),e.offsetWidth,e.offsetHeight])}})})()`, c);
    const vids = [];
    for (const k of inside()) for (const { id: w } of worlds.get(k) || []) { const v = await ev(k, "(()=>{const v=document.querySelector('video');return location.hostname+' '+(v?`video ${Math.round(v.currentTime)}/${Math.round(v.duration)} ${v.paused?'пауза':'идёт'}`:'без video')+' '+JSON.stringify(ShikiDetect.fromPlayer())})()", w); if (!/acint|yandex/.test(v)) vids.push(v); }
    const tab = await ev(sw, `JSON.stringify(F.filter(f=>f[0]===${tabId}).map(f=>f.slice(1)).slice(-2))`);
    console.log(`\n■ ${name}\n  ${out}\n  фреймы: ${vids.join(" | ")}\n  сообщил: ${tab} щелчок: ${at}`);
    if (process.env.SHIKI_OUT) { const { data } = await b.send("Page.captureScreenshot", { format: "png" }, sid).catch(() => ({})); if (data) (await import("node:fs")).writeFileSync(`${process.env.SHIKI_OUT}/live-${name.replace(/\W+/g, "_")}-${i}.png`, Buffer.from(data, "base64")); }
    await b.send("Target.closeTarget", { targetId }).catch(() => {});
  })
);
await b.close();
process.exit(0);
