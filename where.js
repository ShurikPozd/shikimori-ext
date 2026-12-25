// «Где смотреть»: ищет аниме на сайтах. Запросы уходят, только когда вы открыли эту вкладку.
globalThis.ShikiWhere = (() => {
  "use strict";
  const C = globalThis.ShikiCore;
  const VOICE = "озвучка";
  const SUB = "субтитры";
  const q = encodeURIComponent;

  async function load(url, body) {
    const r = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(9000), ...(body ? { method: "POST", body: new URLSearchParams(body) } : {}) });
    if (!r.ok) throw new Error(String(r.status));
    return r;
  }
  /** jut.su отвечает в windows-1251 — сам fetch это не учитывает. */
  async function text(url, body) {
    const r = await load(url, body);
    const cs = /charset=([\w-]+)/i.exec(r.headers.get("content-type") || "")?.[1] || "utf-8";
    return new TextDecoder(cs).decode(await r.arrayBuffer());
  }
  const json = async (url, body) => (await load(url, body)).json();

  const names = (a) => [a.russian, a.name, a.english, a.licenseNameRu, ...(a.synonyms || [])].filter(Boolean);
  /** Лучшее из найденного: название должно совпасть почти точно, вместе с номером сезона. */
  const SIDE = /movie|film|фильм|(?<!\p{L})(?:ova|ова|оав|oad)(?!\p{L})|special|спешл|спецвыпуск|recap|рекап/iu;
  /** «Кэйон!! (второй сезон) / K-On!!»: номер назван в одной половине, а относится к обеим. */
  function halves(titles) {
    const l = titles.flatMap((t) => C.splitTitles(t)).map(C.normTitle).filter(Boolean);
    const n = l.map(C.nums).find(Boolean);
    return n ? l.map((g) => (C.nums(g) ? g : `${g} ${n.replace(/,/g, " ")}`)) : l;
  }
  // «Токийский гуль √A» и «Токийский гуль» почти одинаковы по буквам, но лишнее слово в хвосте — другой сезон
  const like = (g, w) => C.similar(g, w) - (g.startsWith(w + " ") || w.startsWith(g + " ") ? 0.2 : 0);
  function best(list, a, wanted = names(a)) {
    const want = wanted.map(C.normTitle).filter(Boolean);
    let top = null;
    for (const x of list) {
      const got = halves(x.titles);
      let s = 0;
      for (const g of got) for (const w of want) s = Math.max(s, like(g, w));
      if (x.year && a.airedOn?.year && Math.abs(x.year - a.airedOn.year) > 1) s -= 0.2;
      // «Ван-Пис: фильм первый» вместо сериала — не то
      if (a.kind) {
        const side = SIDE.test(x.titles.join(" ") + " " + (x.url || ""));
        if (side && /^(tv|ona)$/.test(a.kind) && !SIDE.test(names(a).join(" "))) s -= 0.3;
        if (x.eps === 1 && a.kind === "tv" && (a.episodesAired || a.episodes) > 3) s -= 0.3;
        if (x.eps > 3 && a.kind === "movie") s -= 0.3;
      }
      if (!top || s > top.s) top = { s, x };
    }
    return top && top.s >= 0.88 ? top.x : null;
  }
  const strip = (h) => C.unescapeHtml(h.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
  const count = (s) => +(/(?:\d+\s*-\s*)?(\d+)\s+из\s/.exec(s) || /(\d+)\s*(?:-я\s*)?сери/i.exec(s) || [])[1] || 0;
  /** Поиск на сайтах с движком DLE: одна и та же форма, разная вёрстка ответа. */
  async function dle(origin, a, re, pick) {
    for (const t of [a.russian, a.name].filter(Boolean)) {
      // знаки в названии поиск на таких сайтах только сбивают
      const story = t.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      for (const more of ["", "&search_start=2&full_search=0&result_from=11"]) {
        const html = await text(`${origin}/index.php?do=search&subaction=search${more}&story=${q(story)}`);
        const got = [...html.matchAll(re)].map(pick);
        const x = best(got, a);
        if (x) return x;
        if (new Set(got.map((y) => y.url)).size < 10) break; // выдача уместилась на одной странице
      }
    }
    return null;
  }

  const SITES = [
    {
      name: "AnimeJoy", host: "animejoy.ru",
      async find(a) {
        const x = await dle("https://animejoy.ru", a, /<a[^>]+href="(https:\/\/animejoy\.ru\/[\w/-]+\/\d+-[^"#]+\.html)"[^>]*>([^<]{2,200})<\/a>/g, (m) => ({ url: m[1], titles: [m[2]], eps: count(m[2]) }));
        return x && { ...x, kinds: [SUB] };
      },
    },
    {
      name: "AniLiberty", host: "aniliberty.top",
      async find(a) {
        for (const t of [a.russian, a.name].filter(Boolean)) {
          const l = await json(`https://aniliberty.top/api/v1/app/search/releases?query=${q(t)}`);
          const x = l.find((r) => String(r.shikimori?.id || r.mal?.id) === a.id);
          if (x) return { url: `https://aniliberty.top/anime/releases/${q(x.alias)}`, eps: 0, kinds: [VOICE] };
        }
        return null;
      },
    },
    {
      name: "YummyAnime", host: "yummyani.me",
      async find(a) {
        for (const t of [a.russian, a.name].filter(Boolean)) {
          const l = (await json(`https://api.yani.tv/search?q=${q(t)}&limit=20`)).response || [];
          const x = l.find((r) => String(r.remote_ids?.shikimori_id || r.remote_ids?.myanimelist_id) === a.id);
          if (!x) continue;
          const v = await json(`https://api.yani.tv/anime/${+x.anime_id}/videos`).then((r) => r.response || [], () => []);
          const dub = [...new Set(v.map((y) => String(y.data?.dubbing || "")))];
          const kinds = [dub.some((d) => !/субтитр/i.test(d)) && VOICE, dub.some((d) => /субтитр/i.test(d)) && SUB].filter(Boolean);
          if (!kinds.length) return null; // страница есть, серий ещё нет
          return { url: `https://yummyani.me/catalog/item/${q(x.anime_url)}`, eps: Math.max(0, ...v.map((y) => parseInt(y.number, 10) || 0)), kinds };
        }
        return null;
      },
    },
    {
      name: "Anime365", host: "smotret-anime.org",
      async find(a) {
        const x = (await json(`https://smotret-anime.org/api/series?myAnimeListId=${a.id}&fields=id,url`)).data?.[0];
        if (!x) return null;
        const has = async (type) => (await json(`https://smotret-anime.org/api/translations?seriesId=${+x.id}&type=${type}&limit=1&fields=id`).catch(() => ({}))).data?.length > 0;
        const [v, s] = await Promise.all([has("voiceRu"), has("subRu")]);
        const path = new URL(x.url).pathname;
        return v || s ? { url: `https://smotret-anime.org${path}`, eps: 0, kinds: [v && VOICE, s && SUB].filter(Boolean) } : null;
      },
    },
    {
      name: "jut.su", host: "jut.su",
      async find(a) {
        // все сезоны на одной странице: ищем первый, а нужный подставляем в адрес
        const season = names(a).map(C.seasonOf).find(Boolean) || +(/ (\d)$/.exec(C.normTitle(a.russian || a.name)) || [])[1] || 1;
        if (/ часть\d/.test(` ${C.normTitle(a.russian)} ${C.normTitle(a.name)}`)) return null;
        const base = (t) => C.normTitle(t).replace(/ \d+$/, "");
        for (const t of [a.russian, a.name].filter(Boolean)) {
          const html = await text("https://jut.su/anime/", { ajax_load: "yes", start_from_page: "1", show_search: base(t), anime_of_user: "" });
          const list = html.split('<div class="all_anime_global').slice(1).map((b) => ({ slug: /<a href="\/([\w-]+)\/"/.exec(b)?.[1], titles: [strip(/class="aaname">([^<]*)/.exec(b)?.[1] || "")], seasons: +(/(\d+)\s+сезон/.exec(b) || [])[1] || 1 })).filter((x) => x.slug);
          const x = best(list, {}, names(a).map(base));
          if (!x || season > x.seasons) continue;
          return { url: `https://jut.su/${x.slug}/${x.seasons > 1 ? `season-${season}/` : ""}`, eps: 0, kinds: [VOICE] };
        }
        return null;
      },
    },
    {
      name: "AniDUB", host: "online.anidub.com",
      async find(a) {
        const x = await dle("https://online.anidub.com", a, /<a class="th-in" href="(https:\/\/online\.anidub\.com\/\d+-[^"]+\.html)">([\s\S]*?)<div class="th-title">([^<]*)<\/div>\s*<div class="th-subtitle[^"]*">\s*(?:<span>([^<]*)<\/span>)?/g, (m) => ({ url: m[1], titles: [`${m[3]} ${m[4] || ""}`], eps: +(/<span>\+?\s*(\d+)<\/span>/.exec(m[2]) || [])[1] || 0 }));
        return x && { ...x, kinds: [VOICE] };
      },
    },
    {
      name: "AnimeVost", host: "animevost.org",
      async find(a) {
        for (const t of [a.russian, a.name].filter(Boolean)) {
          const l = (await json("https://api.animevost.org/v1/search", { name: t.replace(/ \d+$/, "") }).catch((e) => (e.message === "404" ? {} : Promise.reject(e)))).data || [];
          const x = best(l.map((r) => ({ id: +r.id, titles: [r.title], year: +r.year || 0, eps: count(r.title) })), a);
          if (x) return { url: `https://animevost.org/tip/tv/${x.id}-x.html`, eps: x.eps, kinds: [VOICE] };
        }
        return null;
      },
    },
    {
      name: "Animedia", host: "animedia.online",
      async find(a) {
        const x = await dle("https://www.animedia.online", a, /<a href="(https:\/\/www\.animedia\.online\/\d+-[^"]+\.html)" class="poster__link">([\s\S]*?)<\/a>([\s\S]{0,700}?<div class="vysser">([^<]*))?/g, (m) => ({ url: m[1], titles: [strip(m[2])], eps: count(m[4] || "") }));
        return x && { ...x, kinds: [VOICE] };
      },
    },
  ];
  /** Один сайт: { name, host, url, kinds, eps } или null, если аниме там нет. */
  async function where(n, a) {
    const s = SITES[n];
    if (!s) return null;
    const x = await s.find(a);
    if (!x) return null;
    const u = new URL(x.url);
    return u.protocol === "https:" && u.hostname.replace(/^www\./, "") === s.host ? { name: s.name, host: s.host, url: u.href, kinds: x.kinds, eps: x.eps || 0 } : null;
  }
  return { where, best, names: SITES.map((s) => s.name) };
})();
