// В каждом фрейме: считает, сколько серии просмотрено на самом деле, и сообщает странице.
(() => {
  "use strict";
  const alive = () => !!chrome.runtime?.id;
  globalThis.__shikiVideo?.();
  const C = globalThis.ShikiCore;
  const D = globalThis.ShikiDetect;
  const top = window === window.top;
  const MIN = 60; // короче минуты — точно не серия
  const past = new Map(); // длительность → счётчик: реклама посреди серии не сбивает просмотренное
  let cur = null;
  let watched = null; // за каким видео следим
  const ctl = new AbortController();
  const stop = () => {
    ctl.abort();
    try {
      chrome.runtime.onMessage.removeListener(onAgain);
    } catch {}
    clearInterval(timer);
  };
  globalThis.__shikiVideo = stop;

  const send = (d) => (top ? Promise.resolve(globalThis.__shikiFrame?.(d)) : chrome.runtime.sendMessage({ t: "frame", d })).catch(() => null);
  // AnimeJoy пишет время заставки или титров прямо в адрес плеера: skip=1316-1406
  function skipParam(dur) {
    const m = /[?&]skip=(\d+)-(\d+)/.exec(location.search);
    return m && +m[1] > dur * 0.7 ? +m[1] : null;
  }
  const playerInfo = () => (top ? null : D.fromPlayer());

  async function start(s) {
    s.asked++;
    s.retry = Infinity;
    const r = await send({ k: "start", dur: s.w.duration, player: playerInfo() });
    if (r?.track) {
      s.on = true;
      s.mins = r.mins;
      s.ed = skipParam(s.w.duration) || r.ed || null;
      s.sent = performance.now();
          check(s);
    } else s.retry = performance.now() + (s.asked < 6 ? 8000 * s.asked : 45000);
  }
  function check(s) {
    if (s.done || !s.w.done(s.ed) || !C.isEpisodeLength(s.w.duration, s.mins)) return;
    s.done = true;
    void send({ k: "done", dur: s.w.duration, share: s.w.share(), player: playerInfo() });
  }
  // аниме назвали посреди серии или уже после неё: просмотренное посчитано, осталось спросить ещё раз
  const onAgain = (m, sender) => {
    if (sender.id === chrome.runtime.id && m.t === "again" && cur && !cur.on) void start(cur);
  };
  chrome.runtime.onMessage.addListener(onAgain);
  function tick(v) {
    if (!alive()) return stop();
    const dur = v.duration;
    if (!(dur >= MIN) || !isFinite(dur) || v.loop || v.clientWidth < 200) return;
    const t = performance.now();
    if (v !== watched) {
      if (watched && !watched.paused && !watched.ended && watched.isConnected && watched.duration >= dur && watched.clientWidth >= 200) return;
      watched = v;
    }
    const key = Math.round(dur);
    const src = v.currentSrc;
    if (!cur || cur.key !== key || cur.src !== src) {
      let s = past.get(key);
      // тот же файл или то же место после смены качества — продолжаем, иначе это новая серия
      if (!s || (s.src !== src && (s.w.last === null || v.currentTime < s.w.last - 60 || s.done))) {
        s = { key, w: new C.Watch(dur), asked: 0, retry: 0, on: false, done: false, sent: 0 };
        past.set(key, s);
      }
      s.src = src;
      s.real = null;
      cur = s;
    }
    const s = cur;
    if (s.real === null || s.real === undefined) s.w.last = null;
    else if (t - s.real < 200) return;
    s.w.tick(v.currentTime, s.real ? (t - s.real) / 1000 : 0, v.playbackRate);
    s.real = t;
    if (!s.on) {
      if (t >= s.retry) void start(s);
      return;
    }
    if (s.done) return;
    check(s);
    if (!s.done && t - s.sent > 30000) {
      s.sent = t;
      void send({ k: "progress", dur, share: s.w.share(), player: playerInfo() });
    }
  }
  const on = (e) => {
    const v = e.target;
    if (v instanceof HTMLVideoElement && !v.paused) tick(v);
  };
  document.addEventListener("timeupdate", on, { capture: true, signal: ctl.signal });
  document.addEventListener("playing", on, { capture: true, signal: ctl.signal });
  // на паузе часы стоят
  document.addEventListener("pause", (e) => e.target === watched && cur && (cur.real = null), { capture: true, signal: ctl.signal });

  // после щелчка по плееру клавиши достаются ему: Esc, Enter и клавиши карточки передаём странице
  if (!top)
    addEventListener("keydown", (e) => D.isHotkey(e) && !/^(input|textarea|select)$/.test(e.target?.localName) && void send({ k: "hot" }), { capture: true, signal: ctl.signal });
  if (!top)
    addEventListener(
      "keydown",
      (e) => {
        if (!cur?.on || !e.isTrusted || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || !/^(Escape|Enter)$/.test(e.key) || document.fullscreenElement) return;
        if (/^(input|textarea|select)$/.test(e.target?.localName)) return;
        if (e.key === "Enter" && e.target?.closest?.("a,button,[role=button]")) return; // это нажатие кнопки плеера
        void send({ k: "key", key: e.key });
      },
      { capture: true, signal: ctl.signal }
    );

  // плееры внутри закрытых «теневых» блоков (ВК и другие) событий наружу не дают — ищем и слушаем сами
  const hooked = new WeakSet();
  const root = (e) => {
    try {
      return chrome.dom?.openOrClosedShadowRoot?.(e) || e.shadowRoot;
    } catch {
      return null;
    }
  };
  function dig(node, depth = 0) {
    if (depth > 5) return;
    for (const e of node.querySelectorAll("*")) {
      if (!e.localName.includes("-") && !(e instanceof HTMLDivElement && e.shadowRoot)) continue;
      const r = root(e);
      if (!r) continue;
      if (!hooked.has(r)) {
        hooked.add(r);
        for (const n of ["timeupdate", "playing"]) r.addEventListener(n, on, { capture: true, signal: ctl.signal });
        r.addEventListener("pause", (x) => x.target === watched && cur && (cur.real = null), { capture: true, signal: ctl.signal });
      }
      dig(r, depth + 1);
    }
  }
  let looks = 0;
  const look = () => {
    if (!alive()) return stop();
    if (watched?.isConnected || document.hidden) return;
    if (innerWidth < 280 || innerHeight < 150) return;
    if (top && !globalThis.__shikiActive?.()) return;
    if (++looks > 200) return clearInterval(timer);
    if (looks > 10 && looks % 10) return; // сразу не нашлось — дальше раз в полминуты
    dig(document);
  };
  const timer = setInterval(look, 3000);
})();
