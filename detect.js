// Что на странице: аниме или нет, как называется, какая серия выбрана. Только чтение страницы.
(() => {
  "use strict";
  const C = globalThis.ShikiCore;
  const txt = (e) => (e?.textContent || "").replace(/\s+/g, " ").trim();

  // здесь кнопка не нужна; включить можно в окошке расширения
  const OFF = /(^|\.)(shikimori\.\w+|shiki\.one|shiki-mori\.com|myanimelist\.net|anilist\.co|anidb\.net|world-art\.ru|youtube\.com|youtu\.be|google\.[\w.]+|yandex\.\w+|ya\.ru|dzen\.ru|bing\.com|duckduckgo\.com|vk\.com|vkvideo\.ru|vk\.ru|ok\.ru|mail\.ru|rutube\.ru|twitch\.tv|tiktok\.com|instagram\.com|facebook\.com|x\.com|twitter\.com|reddit\.com|pinterest\.\w+|telegram\.org|t\.me|discord\.com|github\.com|wikipedia\.org|claude\.ai|anthropic\.com|chatgpt\.com|ozon\.ru|wildberries\.ru|avito\.ru|localhost)$/i;
  const offByDefault = (host) => OFF.test(host);

  const ANIME = /аниме|anime|дорам|дунхуа|мультсериал|мультфильм/i;
  const HOST = /anim|anil|jut\.?su|(?:^|\.)ani|yumm|rezka|shiki|kodik|dreamerscast|sovetromantica|crunchyroll|wakanim|onime|otaku/i;

  const big = (e, w = 300, h = 160) => {
    const r = e.getBoundingClientRect();
    return r.width >= w && r.height >= h;
  };
  /** Все плееры страницы, большие впереди. */
  function players(doc = document) {
    return [...doc.querySelectorAll("iframe,video")]
      .map((e) => ({ e, r: e.getBoundingClientRect() }))
      .filter(({ e, r }) => r.width >= 300 && r.height >= 160 && !/youtube|youtu\.be/.test(e.src || ""))
      .sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)
      .map((x) => x.e);
  }

  const REJECT = /pag|comment|rating|rate|vote|star|season|sezon|сезон|calendar|quality|speed|volume|menu|nav(?!_video)|slider|tags/i;
  const nameOf = (e) => `${e.id || ""} ${typeof e.className === "string" ? e.className : ""} ${e.getAttribute?.("name") || ""}`;
  /** Элемент — кнопка серии? → { ep, worded }. Голые цифры годятся, только если вокруг такие же. */
  function episodeItem(e) {
    const own = txt(e);
    if (own.length > 100) return null;
    let ep = C.labelEpisode(own);
    if (!ep) return null;
    const worded = C.isWorded(own);
    if (worded) return { ep, worded };
    if (ep > 1999 && ep < 2100) return null; // год
    let box = e.parentElement;
    for (let i = 0; box && i < 3; i++, box = box.parentElement) {
      if (REJECT.test(nameOf(box))) return null;
      const same = [...box.children].slice(0, 60).filter((x) => C.labelEpisode(txt(x)));
      if (same.length >= 2) return { ep, worded: /сери|эпизод|episode|seri/i.test(nameOf(box) + nameOf(e)) || !!box.closest("[class*=episod],[class*=seri],[id*=episod],[id*=seri]") };
    }
    return null;
  }

  const ACTIVE = '.active,.selected,.current,.sel-active,.playing,[class*="active"],[class*="Active"],[class*="current"],[class*="selected"],[aria-selected="true"],[aria-current]:not([aria-current="false"]),[data-active="true"]';
  // «inactive» — наоборот, а «active» у карусели значит всего лишь «сейчас на экране»
  const lit = (e) => {
    if (e.matches('.active,.selected,.current,.sel-active,.playing,[aria-selected="true"],[aria-current]:not([aria-current="false"]),[data-active="true"]')) return true;
    return [...e.classList].some((c) => /active|current|selected/i.test(c) && !/inactive|deactiv|not-?active|disactiv|swiper|slick|owl-|splide/i.test(c));
  };
  /** Сезон, выбранный на самой странице: подсвеченная кнопка «Сезон 2» или номер в адресе. */
  function season() {
    const got = new Set();
    for (const e of [...document.querySelectorAll(ACTIVE)].slice(0, 500)) {
      const m = e.textContent.length < 40 && lit(e) && /^(?:сезон\s*(\d{1,2})|(\d{1,2})(?:-?й)?\s*сезон)$/i.exec(txt(e));
      if (m) got.add(+(m[1] || m[2]));
    }
    return got.size === 1 ? [...got][0] : got.size ? null : C.urlEpisode(location.href)?.season || null;
  }
  /** Подсвеченная серия в списке. */
  function activeEpisode(doc = document) {
    let weak = null;
    const sure = new Set();
    for (const s of doc.querySelectorAll("select")) {
      const o = s.selectedOptions?.[0];
      const ep = o && s.options.length > 1 && !REJECT.test(nameOf(s)) ? C.labelEpisode(txt(o)) : null;
      if (ep && C.isWorded(txt(o))) return { ep, sure: true };
    }
    const seen = [...doc.querySelectorAll(ACTIVE)].slice(0, 500).filter(lit);
    if (doc === document) for (const a of doc.querySelectorAll(`a[href]`)) if (a.href === location.href && a.textContent.length < 100) seen.push(a);
    for (const e of seen) {
      const it = episodeItem(e);
      if (!it) continue;
      if (it.worded) sure.add(it.ep);
      weak ??= { ep: it.ep, sure: false };
    }
    // подсвечено несколько разных серий — какая открыта, неясно
    return sure.size ? { ep: [...sure][0], sure: sure.size === 1 } : weak;
  }

  // data-vid бывает и номером серии, и номером самого видео
  const vid = (e, tok) => (/^\d{1,4}$/.test(e.dataset?.vid || "") && e.dataset.vid !== tok ? +e.dataset.vid : 0);
  // поиск адреса по всей странице небыстрый: найденное помним, ненайденное повторяем не чаще раза в 3 секунды
  const bySrc = new Map();
  /** Серия, в кнопке которой записан адрес открытого плеера. */
  function episodeBySrc(doc = document) {
    for (const f of players(doc)) {
      const src = f.getAttribute("src") || f.currentSrc;
      let hit = bySrc.get(src);
      if (!hit || (!hit.r && performance.now() - hit.at > 3000)) {
        if (bySrc.size > 50) bySrc.clear();
        bySrc.set(src, (hit = { r: findSrc(doc, src), at: performance.now() }));
      }
      if (hit.r) return hit.r;
    }
    return null;
  }
  function findSrc(doc, src) {
    for (const tok of C.srcTokens(src)) {
      if (/["'\\]/.test(tok)) continue;
      const it = doc.evaluate(`//body//*[not(self::iframe) and not(self::video) and not(self::script) and @*[contains(., "${tok}")]]`, doc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      const eps = new Set();
      for (let i = 0; i < Math.min(it.snapshotLength, 60); i++) {
        const ep = C.labelEpisode(txt(it.snapshotItem(i))) || C.labelEpisode(it.snapshotItem(i).getAttribute("title")) || vid(it.snapshotItem(i), tok);
        if (ep) eps.add(ep);
      }
      if (eps.size === 1) return { ep: [...eps][0], sure: true };
      // AnimeVost: var data = {"1 серия":"2147…"}
      for (const s of doc.scripts) {
        const t = s.src || s.textContent.length > 4e5 ? "" : s.textContent;
        const at = t.indexOf(tok);
        if (at < 0 || t.indexOf(tok, at + tok.length) > 0) continue;
        const m = [...t.slice(Math.max(0, at - 90), at).matchAll(/["'](\d{1,4})\s*сери[яи]["']\s*:/g)].at(-1);
        if (m) return { ep: +m[1], sure: true };
      }
    }
    return null;
  }

  /** Что сообщает сам плеер (этот код работает и внутри чужого фрейма). */
  function fromPlayer(doc = document) {
    const sel = (box) => {
      const o = doc.querySelector(`${box} option:checked`) || doc.querySelector(`${box} option[selected]`);
      return o ? parseInt(o.dataset?.title || txt(o), 10) || null : null;
    };
    const ep = sel(".serial-series-box") || sel(".series-options") || null;
    if (ep) return { ep, season: sel(".serial-seasons-box"), sure: true };
    const a = activeEpisode(doc);
    if (a?.sure) return a;
    // в углу плеера часто одна подпись «Серия 5»
    const labels = new Set();
    let n = 0;
    for (const e of doc.querySelectorAll("body div,body span,body b,body p")) {
      if (++n > 1500) return null;
      if (e.childElementCount || e.textContent.length > 60 || !C.isWorded(e.textContent)) continue;
      const x = C.labelEpisode(txt(e));
      if (x) labels.add(x);
    }
    return labels.size === 1 ? { ep: [...labels][0], sure: false } : null;
  }

  let click = null;
  function onClick(ev) {
    if (!ev.isTrusted) return;
    for (const e of ev.composedPath().slice(0, 5)) {
      if (!(e instanceof Element)) continue;
      const it = episodeItem(e);
      if (it) return void (click = { ...it, url: location.pathname });
    }
  }

  /** Номер серии на странице. player — что сказал фрейм плеера. */
  function episode(player) {
    const src = episodeBySrc();
    if (src) return { ...src, season: player?.season };
    if (player?.ep && player.sure) return player;
    const act = activeEpisode();
    if (act?.sure) return act;
    if (click && click.url === location.pathname) return { ep: click.ep, sure: true };
    const t = C.titleEpisode(document.title) || C.titleEpisode(txt(document.querySelector("h1")));
    if (t) return { ep: t, sure: true };
    const u = C.urlEpisode(location.href);
    if (u) return { ep: u.ep, sure: true, season: u.season };
    return player?.ep ? player : act;
  }
  /** Ссылка на следующую серию, если у каждой серии своя страница. */
  function nextLink(ep) {
    for (const a of document.querySelectorAll("a[href]")) {
      if (a.textContent.length > 100 || a.origin !== location.origin || a.pathname === location.pathname) continue;
      const it = episodeItem(a);
      if (it?.ep === ep + 1) return a.href;
    }
    return null;
  }

  function ids() {
    const got = { s: new Set(), m: new Set() };
    for (const a of document.querySelectorAll('a[href*="shiki"],a[href*="myanimelist.net/anime"]')) {
      let m = /shiki[\w-]*\.\w+\/animes\/[a-z]*(\d+)/i.exec(a.href);
      if (m) got.s.add(m[1]);
      else if ((m = /myanimelist\.net\/anime\/(\d+)/i.exec(a.href))) got.m.add(m[1]);
    }
    if (got.s.size === 1) return [...got.s];
    if (got.m.size === 1) return [...got.m];
    return [...got.s].filter((x) => got.m.has(x)).slice(0, 1);
  }
  function ldNames() {
    const out = [];
    const walk = (o, d = 0) => {
      if (!o || typeof o !== "object" || d > 4) return;
      if (Array.isArray(o)) return o.slice(0, 20).forEach((x) => walk(x, d + 1));
      if (/^(TVSeries|TVSeason|Movie|CreativeWorkSeries|TVEpisode|Episode|VideoObject)$/.test(o["@type"])) for (const k of ["alternateName", "alternativeHeadline", "name"]) for (const v of [o[k]].flat()) if (typeof v === "string") out.push(v);
      for (const k of ["@graph", "partOfSeries", "partOfTVSeries", "itemListElement"]) walk(o[k], d + 1);
    };
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        walk(JSON.parse(s.textContent));
      } catch {}
    }
    return out;
  }

  /** Страница аниме на самом Шикимори → номер. */
  function shikiId() {
    if (!/^(www\.)?(shikimori\.\w+|shiki\.one|shiki-mori\.com)$/.test(location.hostname)) return null;
    return /^\/animes\/[a-z]*(\d+)/.exec(location.pathname)?.[1] || null;
  }

  /** AniLiberty: адрес релиза или серии. По нему сайт сам называет точный номер аниме. */
  function lib() {
    if (!/(^|\.)ani(liberty|libria)\.\w+$/.test(location.hostname)) return null;
    const ep = /^\/anime\/video\/episode\/([\da-f-]{36})\/?$/.exec(location.pathname)?.[1];
    if (ep) return { ep };
    const alias = /^\/anime\/releases\/([\w-]+)\/?$/.exec(location.pathname)?.[1];
    return alias && alias !== "latest" ? { alias } : null;
  }

  /** Страница одного аниме → { key, titles, year, ids, strong } или null. */
  function page() {
    const host = location.hostname;
    if (location.pathname === "/" && !location.search) return null;
    const h1 = document.querySelector("h1");
    const meta = (n) => document.querySelector(`meta[property="${n}"],meta[name="${n}"]`)?.content || "";
    const words = `${document.title} ${txt(h1)} ${meta("description")} ${meta("og:title")} ${meta("keywords")}`;
    const id = ids();
    if (!HOST.test(host) && !ANIME.test(C.fixLetters(words)) && !id.length) return null;
    const player = players().length > 0;
    const listed = !!episodeBySrc() || !!activeEpisode()?.sure || !!C.titleEpisode(document.title);
    const own = lib();
    if (!player && !listed && !own) return null;

    const raw = [];
    const add = (s) => s && raw.push(...C.splitTitles(s, host));
    const orig = document.querySelectorAll('.romanji,.b-post__origtitle,[itemprop="alternativeHeadline"],[itemprop="alternateName"],[class*="orig-title"],[class*="origtitle"],[class*="original-name"],[class*="title-orig"],[class*="orig_name"]');
    for (const e of [...orig].slice(0, 3)) if (txt(e).length < 200) add(txt(e));
    add(txt(h1));
    // подпись под заголовком: часто оригинальное название
    const sub = h1?.nextElementSibling;
    if (sub && txt(sub).length < 120 && /[a-z]{3}/i.test(txt(sub)) && !sub.querySelector("a,button")) add(txt(sub));
    for (const s of ldNames().slice(0, 4)) add(s);
    add(meta("og:title"));
    add(document.title);
    const seen = new Set();
    let titles = raw.filter((t) => {
      const n = C.normTitle(t);
      return n.length > 1 && !/^\d+$/.test(n) && !seen.has(n) && seen.add(n);
    });
    // оригинальное латиницей ищется точнее всего
    const lat = (t) => /[a-z]{3}/i.test(t) && !/[а-яё]/i.test(t);
    titles = [...titles.filter(lat).slice(0, 2), ...titles.filter((t) => !lat(t))].slice(0, 6);
    if (!titles.length && !id.length) return null;
    const head = `${txt(h1)} ${document.title}`;
    // текст страницы читать дорого, а год нужен один раз, при поиске: считаем, только когда спросят
    const year = () => {
      const body = (document.body.innerText || "").slice(0, 30000);
      return +(/\(((?:19|20)\d\d)\)/.exec(head) || /(?:Год(?: выпуска| выхода)?|Дата выхода|Дата выпуска|Премьера|Вышел|Сезон|Выпуск)\s*:?[^\d]{0,25}((?:19|20)\d\d)/i.exec(body) || [])[1] || null;
    };
    const mark = /[[(]\s*(?:(ova|ова|oad|оав|special|спешл|спецвыпуск)|(фильм|movie))(?![\p{L}])/iu.exec(head) || /(?<!\p{L})(OVA|ОВА|OAD)(?!\p{L})/u.exec(head);
    const side = mark ? (mark[1] ? "ova" : "movie") : null;
    const named = titles.map(C.seasonOf).find((n) => n) ?? null;
    const main = raw.map(C.normTitle).find(Boolean) || titles[0] || "";
    return { key: `${host.replace(/^www\./, "")}|${own ? own.ep || own.alias : main}`, lib: own, titles, get year() { return year(); }, side, ids: id, season: named, strong: HOST.test(host) || id.length > 0 };
  }

  /** Клавиши карточки по самой клавише, а не по букве: в разных раскладках буква разная. */
  const isHotkey = (e) => e.isTrusted && e.code === "KeyA" && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.repeat;

  globalThis.ShikiDetect = { isHotkey, shikiId, page, season, episode, fromPlayer, activeEpisode, episodeBySrc, players, onClick, nextLink, offByDefault, big };
})();
