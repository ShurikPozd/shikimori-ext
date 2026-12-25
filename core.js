// Чистая логика без обращений к странице и сети: названия, сезоны, номера серий, учёт просмотренного.
// Подключается везде: в страницы, в фон (importScripts) и в тесты node.
(() => {
  "use strict";

  // ---------- названия ----------
  // AnimeJoy и другие подменяют часть русских букв похожими латинскими (и наоборот), чтобы их не находил поиск
  const LAT2CYR = { a: "а", c: "с", e: "е", o: "о", p: "р", x: "х", y: "у", k: "к", m: "м", t: "т", n: "п", u: "и", r: "г", b: "ь", i: "і", A: "А", B: "В", C: "С", E: "Е", H: "Н", K: "К", M: "М", O: "О", P: "Р", T: "Т", X: "Х" };
  const CYR2LAT = { а: "a", с: "c", е: "e", о: "o", р: "p", х: "x", у: "y", к: "k", м: "m", т: "t", і: "i", ѕ: "s", ј: "j", А: "A", В: "B", С: "C", Е: "E", Н: "H", К: "K", М: "M", О: "O", Р: "P", Т: "T", Х: "X", І: "I" };
  const CYR = /[а-яёіѕј]/i;
  const LAT = /[a-z]/i;
  const CYR_ONLY = /[бвгджзийлпфцчшщъыьэюя]/i; // этих букв в латинице нет даже похожих

  function fixLetters(s) {
    return String(s || "").replace(/[\p{L}]+/gu, (w) => {
      if (!CYR.test(w) || !LAT.test(w)) return w;
      // слово из одних двойников («cocк») решаем по большинству букв
      const cyr = (w.match(/[а-яёіѕј]/gi) || []).length;
      const toCyr = CYR_ONLY.test(w.replace(/В/g, "")) || (!/[bdfghijlnqrsuvwz]/i.test(w) && cyr * 2 >= w.length);
      const map = toCyr ? LAT2CYR : CYR2LAT;
      return [...w].map((c) => map[c] || c).join("");
    });
  }

  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", laquo: "«", raquo: "»", mdash: "—", ndash: "–", hellip: "…" };
  const unescapeHtml = (s) =>
    String(s || "").replace(/&(#x?[\da-f]+|[a-z]+);/gi, (m, e) => {
      if (e[0] !== "#") return ENT[e.toLowerCase()] ?? m;
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    });

  // «Кайдзю № 8 серия 3»: после слова «серия» стоит ещё одно число, значит, номер серии — оно, а первое из названия.
  // Год, дата, качество, «из 12» и «2 сезон» после слова номером не считаются
  const NUM_AFTER = "\\s*[№#]?\\s*(?!(?:19|20)\\d\\d(?!\\d))\\d{1,4}(?![\\da-zа-яё])(?!\\s*(?:сезон|из(?![а-яё])|янв|фев|мар|апр|ма[йя]|июн|июл|авг|сен|окт|ноя|дек))";

  const JUNK = [
    /\[[^\]]*\]/g, // [13 из 13], [OVA-2]
    /\((?:\s*(?:19|20)\d\d\s*(?:[-–—]\s*(?:(?:19|20)\d\d)?\s*)?)\)/g, // (2026)
    /\(\s*(?:тв|tv|ova|ona|фильм|movie|все серии|сериал|субтитры|озвучка)[^)]*\)/gi,
    /(?:^|\s)(?:смотреть|смотри(?:те)?)(?=\s|$)/gi,
    /(?:^|\s)(?:аниме|anime)(?=\s|$|[,.!])/gi,
    /(?:^|\s)(?:онлайн|online|бесплатно|в хорошем качестве|в высоком качестве|на русском(?: языке)?|русская озвучка|с субтитрами|субтитры|без рекламы|без регистрации)(?=\s|$|[,.!])/gi,
    /(?:^|\s)(?:в\s+)?(?:hd|full\s*hd|1080p?|720p?|4k)(?:\s+качестве)?(?=\s|$)/gi,
    /(?:^|\s)все серии(?:\s+и\s+сезоны)?(?:\s+подряд)?(?=\s|$)/gi,
    new RegExp(`(?:^|\\s)\\d+(?:[.,]\\d+)?\\s*(?:[-–—]\\s*\\d+\\s*)?(?:сери[яийюе]|эпизод(?:ы|ов|а)?|выпуск)(?:\\s+из\\s+\\d+)?(?=\\s|$|[,.:])(?!${NUM_AFTER})`, "gi"),
    /(?:^|\s)(?:сери[яи]|эпизоды?)\s+\d+(?:\s*[-–—]\s*\d+)?(?=\s|$|[,.:])/gi,
    /(?:^|\s)\d+\s+из\s+(?:\d+|\?+|x+)(?=\s|$)/gi,
  ];
  /** Название с сайта → то, что можно искать. */
  function cleanTitle(s) {
    let t = fixLetters(unescapeHtml(s)).replace(/\s+/g, " ").trim();
    for (const re of JUNK) for (let i = 0; i < 3; i++) t = t.replace(re, " ");
    t = t.replace(/\s+(?:озвучк|субтитр|перевод)[а-я]*\s+(?:от|by)\s.+$/i, " ");
    t = t.replace(/(?:^|\s)на\s*$/i, " ").replace(/\s+/g, " ");
    t = t.replace(/^[\s«"“\-–—|/»:,.]+|[\s"“\-–—|/:,]+$|\s+\.$/g, "");
    if (/»$/.test(t) && !/«/.test(t)) t = t.slice(0, -1);
    return t.replace(/»(?=\s*\()/, "").trim();
  }

  /** Заголовок вкладки: отрезать имя сайта и разделить «Русское / Romaji». */
  function splitTitles(s, host = "") {
    const site = (host.split(".").slice(-2)[0] || "").replace(/[^a-zа-я0-9]/gi, "").toLowerCase();
    // «Ванпанчмен 3 | Часть 2» — одно название, а не два
    const t = unescapeHtml(s).replace(/\s+/g, " ").trim().replace(/\s+[|/]\s+(?=(?:часть|сезон|part|season)\s*\d|\d+\s*(?:часть|сезон))/gi, " ");
    // «… на Jut.su», «… на AniDUB Online»
    const noSite = (x) => x.replace(/\s+на\s+(?:сайте\s+)?([\w.-]+(?:\s+online)?)\s*$/i, (m, w) => (site && w.replace(/[^a-z0-9]/gi, "").toLowerCase().startsWith(site.slice(0, 5)) ? "" : m));
    const parts = t.split(/\s+[|»]\s+|\s+\/\s+/).map(noSite);
    return parts
      .map(cleanTitle)
      .filter((p) => p.length > 1 && p.length < 180 && !/^(?:часть|сезон|part|season)?\s*\d*$/i.test(p))
      .filter((p) => !site || p.replace(/[^a-zа-я0-9]/gi, "").toLowerCase() !== site);
  }

  const WORD_NUM = { перв: 1, втор: 2, трет: 3, четв: 4, четыр: 4, пят: 5, шест: 6, седьм: 7, восьм: 8, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6 };
  const ROMAN = { ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8 };

  /** Единый вид для сравнения: «X (2 сезон)», «X 2nd Season», «X II», «X S2» → «x 2». */
  function normTitle(s) {
    let t = ` ${cleanTitle(s).toLowerCase().replace(/ё/g, "е")} `;
    t = t.replace(/['’`´]/g, "");
    t = t.replace(/[^\p{L}\p{N}]+/gu, " ");
    t = t.replace(/ (перв|втор|трет|четв|пят|шест|седьм|восьм)[а-я]* (сезон|част)[а-я]* /g, (m, w, k) => ` ${WORD_NUM[w]} ${k === "част" ? "часть" : "сезон"} `);
    t = t.replace(/ (first|second|third|fourth|fifth|sixth) (season|part|cour) /g, (m, w, k) => ` ${WORD_NUM[w]} ${k === "season" ? "сезон" : "часть"} `);
    t = t.replace(/ (\d+)(?:st|nd|rd|th) (season|part|cour) /g, (m, n, k) => ` ${n} ${k === "season" ? "сезон" : "часть"} `);
    t = t.replace(/ (?:season|s|тв|tv) ?(\d{1,2}) /g, " $1 сезон ").replace(/ (?:part|cour|часть|ч) (\d{1,2}|ii|iii|iv) /g, (m, n) => ` часть${ROMAN[n] || n} `);
    t = t.replace(/ (\d{1,2}) ?(?:й|ой|ый|ий|я|ая)? (?:часть|part) /g, " часть$1 ").replace(/ сезон (\d{1,2}) /g, " $1 сезон ");
    t = t.replace(/ (\d{1,2}) ?(?:й|ой|ый|ий)? ?сезон[а-я]* /g, (m, n) => (n === "1" ? " " : ` ${n} `));
    t = t.replace(/ (ii|iii|iv|vi|vii|viii) (?=$|часть)/g, (m, r) => ` ${ROMAN[r]} `);
    return t.replace(/\s+/g, " ").trim();
  }

  /** Номер сезона, если он назван в заголовке: «2 сезон», «Season 2», «… II». Не назван — null. */
  function seasonOf(s) {
    const t = ` ${fixLetters(unescapeHtml(s)).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ")} `;
    let m = / (\d{1,2}) ?(?:й|ой|ый|ий)? ?сезон/.exec(t) || / (?:сезон|season) (\d{1,2}) /.exec(t) || / (\d{1,2})(?:st|nd|rd|th) season /.exec(t) || / s(\d{1,2}) /.exec(t);
    if (m) return +m[1];
    m = / (перв|втор|трет|четв|пят|шест|седьм|восьм)[а-я]* сезон/.exec(t) || / (first|second|third|fourth|fifth|sixth) season /.exec(t);
    return m ? WORD_NUM[m[1]] : null;
  }

  const bigrams = (s) => {
    const m = new Map();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      m.set(g, (m.get(g) || 0) + 1);
    }
    return m;
  };
  const nums = (t) => (t.match(/\d+/g) || []).join(",");
  /** Похожесть уже нормализованных названий, 0…1. */
  function similar(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const x = bigrams(a.replace(/ /g, ""));
    const y = bigrams(b.replace(/ /g, ""));
    let common = 0;
    let total = 0;
    for (const [g, n] of x) {
      common += Math.min(n, y.get(g) || 0);
      total += n;
    }
    for (const n of y.values()) total += n;
    let r = total ? (2 * common) / total : 0;
    // разные номера сезонов или частей — это разные аниме, как бы ни совпадал остальной текст
    if (nums(a) !== nums(b)) r -= 0.2;
    return Math.max(0, Math.min(0.99, r));
  }

  const allNames = (a) => [a.russian, a.name, a.english, a.licenseNameRu, ...(a.synonyms || [])].map(normTitle).filter(Boolean);
  /** Номер сезона и части на странице тот же, что у аниме. */
  function sameNumbers(anime, titles) {
    const on = titles.map(normTitle).map(nums).filter(Boolean);
    const has = allNames(anime).map(nums);
    return on.length ? on.some((n) => has.includes(n)) : has.includes("");
  }
  // пометка на сайте «(OVA)» или «фильм» → какие виды подходят
  const SIDE_KINDS = { ova: ["ova", "special", "tv_special", "ona"], movie: ["movie"] };
  const sideOk = (a, page) => !page.side || SIDE_KINDS[page.side].includes(a.kind);
  const yearGap = (a, page) => (page.year && a.airedOn?.year ? Math.abs(page.year - a.airedOn.year) : 0);
  const KIND_BONUS = { tv: 0.015, movie: 0.005, ona: 0.005, ova: 0, special: -0.01, tv_special: -0.01, music: -0.08, pv: -0.08, cm: -0.08 };

  /** Похожесть аниме из Шикимори на то, что написано на странице. */
  function scoreAnime(anime, page) {
    const names = allNames(anime);
    let best = 0;
    for (const t of page.titles.map(normTitle)) for (const n of names) best = Math.max(best, similar(t, n));
    if (page.year && anime.airedOn?.year) {
      const d = yearGap(anime, page);
      best += d === 0 ? 0.02 : d === 1 ? 0 : -0.06;
    }
    // при равных названиях сериал вероятнее ролика, клипа или фан-версии
    best += KIND_BONUS[anime.kind] ?? 0;
    if (page.side) best += sideOk(anime, page) ? 0.04 : -0.04;
    if (anime.status === "anons") best -= 0.05; // ещё не вышло — смотреть его не могут
    return best;
  }

  const SURE = 0.86;
  const MAYBE = 0.6;
  /** Выбор из найденного: sure — можно не спрашивать, ask — «Это оно?», none — не похоже ни на что. */
  function choose(list, page) {
    const seen = new Set();
    const ranked = list
      .filter((a) => a && !seen.has(a.id) && seen.add(a.id))
      .map((anime) => ({ anime, score: scoreAnime(anime, page) }))
      .sort((a, b) => b.score - a.score);
    const top = ranked[0];
    if (!top || top.score < MAYBE) return { verdict: "none", list: ranked.slice(0, 5) };
    const second = ranked[1];
    // сериал и фильм с одним названием: различить их может только человек
    const plain = (r) => r.score - (KIND_BONUS[r.anime.kind] ?? 0);
    const twins = second && /^(tv|ona|ova|movie)$/.test(second.anime.kind) && plain(top) - plain(second) < 0.009;
    // почти точное совпадение и явный отрыв от второго; годы и вид («OVA», «фильм») сходятся
    const sure = top.score >= SURE && top.score - (second?.score ?? 0) >= 0.009 && !twins && yearGap(top.anime, page) <= 1 && sideOk(top.anime, page);
    return { verdict: sure ? "sure" : "ask", list: ranked.filter((r) => r.score >= MAYBE - 0.15).slice(0, 5) };
  }

  // ---------- номер серии ----------
  const EP_WORD = "(?:сери[яиюей]+|эпизод(?:а|ы)?|эп\\.?|episode|ep\\.?|выпуск)";
  const EP_LABEL = new RegExp(`^(?:${EP_WORD}\\s*[№#]?\\s*)?(\\d{1,4})(?:\\s*[-–]?\\s*(?:я|ая))?(?:\\s*${EP_WORD})?(?:\\s*[.:(\\[—–-]\\s*.{0,80})?$`, "i");
  /** Подпись кнопки или пункта списка → номер: «1 серия», «Серия 1», «1», «3. Название». Диапазон — не номер. */
  function labelEpisode(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (!t || t.length > 100 || /^\D{0,12}\d+\s*[-–—]\s*\d/.test(t) || /^\D{0,12}\d+[.,:]\d/.test(t) || /\d\s+из\s+\d/.test(t)) return null;
    const m = EP_LABEL.exec(t);
    return m && +m[1] > 0 ? +m[1] : null;
  }
  const isWorded = (text) => new RegExp(EP_WORD, "i").test(text || "");

  /** Номер серии в заголовке: «Псайрен — 3 серия: Псай». «1-12 серия» и «12 из 12» — не номер. */
  function titleEpisode(s) {
    const t = ` ${fixLetters(unescapeHtml(s)).replace(/\s+/g, " ")} `;
    const re = new RegExp(`(\\d+\\s*[-–—]\\s*)?(?<!\\d[.,])\\b(\\d{1,4})(?:\\s*-?\\s*(?:я|ая))?\\s+(?:сери[яию]|эпизод|выпуск)(?![а-яё])(?!${NUM_AFTER})(\\s+из\\s)?|(?:сери[яию]|эпизод|episode|ep\\.?)\\s*[№#]?\\s*(\\d{1,4})(?![\\da-zа-яё]|[.,]\\d)(\\s*[-–—]\\s*\\d)?(?!\\s*(?:из(?![а-яё])|сезон(?!\\s*\\d)))`, "gi");
    const found = new Set();
    for (const m of t.matchAll(re)) {
      if (m[1] || m[5]) return null;
      const n = +(m[2] || m[4]);
      if (n > 0) found.add(n);
    }
    return found.size === 1 ? [...found][0] : null;
  }

  /** Номер серии (и сезона) в адресе страницы. */
  function urlEpisode(url) {
    let p;
    try {
      const u = new URL(url);
      p = decodeURIComponent(u.pathname + u.search + u.hash);
    } catch {
      return null;
    }
    // одиночная «e» бывает и частью названия («kyoushitsu-e-2»): номер должен стоять вплотную
    const ep = /(?:^|[/?&#_-])(?:episode|episod|seriya|seria|seriia|ep)[=/_-]?(\d{1,4})(?![\da-z])/i.exec(p) || /(?:[/?&#_-]|s\d{1,2})e[=:]?(\d{1,4})(?![\da-z])/i.exec(p) || /(?:^|[/_-])(\d{1,4})-(?:seriya|seria|seriia|episode)(?![a-z])/i.exec(p);
    if (!ep || !+ep[1]) return null;
    const se = /(?:^|[/?&#_-])(?:(?:season|sezon)[=/_-]?|s[=:/_-]?)(\d{1,2})(?![\da-df-z])/i.exec(p) || /(?:^|[/_-])(\d{1,2})-(?:sezon|season)/i.exec(p);
    return { ep: +ep[1], season: se ? +se[1] : null };
  }

  /** Длинные куски адреса плеера, по которым его можно найти в списке серий: 1049953, 456239386, a8f3… */
  function srcTokens(src) {
    let s = String(src || "");
    try {
      s = decodeURIComponent(s);
    } catch {}
    s = s.replace(/^(?:https?:)?\/\/[^/]+/, "");
    const parts = s.split(/[/?&=#,;:|[\]]+/).filter((p) => p.length >= 5 && /\d/.test(p) && !/^\d{1,4}x\d{1,4}$/.test(p) && !/^(?:1080p?|720p?)$/.test(p));
    return [...new Set(parts)].sort((a, b) => b.length - a.length).slice(0, 6);
  }

  // ---------- что записать в Шикимори ----------
  const DONE = "completed";
  /**
   * rate — что сейчас в списке (или null), ep — досмотренная серия.
   * → { act: "none" | "gap" | "write", patch, why }
   */
  function planMark(anime, rate, ep, { force = false } = {}) {
    const total = anime.episodes || 0;
    const have = rate?.episodes || 0;
    if (!(ep > 0) || !Number.isInteger(ep)) return { act: "none", why: "bad" };
    if (total && ep > total) return { act: "none", why: "over" };
    if (rate?.status === DONE && !force) return { act: "none", why: "done" };
    if (ep <= have) return { act: "none", why: "seen" }; // назад — только кнопкой «минус»
    if (ep > have + 1 && !force) return { act: "gap", from: have, to: ep };
    const patch = { episodes: ep };
    const again = rate?.status === "rewatching";
    if (total && ep >= total) {
      patch.status = DONE;
      if (again) patch.rewatches = (rate.rewatches || 0) + 1;
    } else if (!again && rate?.status !== "watching") patch.status = "watching";
    return { act: "write", patch };
  }

  // ---------- сколько на самом деле просмотрено ----------
  const BUCKET = 5; // секунд
  /** Копит просмотренные отрезки. Перемотка, пауза и повтор одного куска просмотра не добавляют. */
  class Watch {
    constructor(duration) {
      this.duration = duration || 0;
      this.seen = new Set();
      this.last = null;
    }
    /** cur — позиция сейчас, real — сколько секунд прошло на часах, rate — скорость. */
    tick(cur, real, rate = 1) {
      const prev = this.last;
      this.last = cur;
      if (prev === null) return;
      const d = cur - prev;
      if (d <= 0 || d > real * Math.max(rate, 0.25) * 1.6 + 1.5) return; // перемотка
      for (let b = Math.floor(prev / BUCKET); b <= Math.floor(cur / BUCKET); b++) this.seen.add(b);
    }
    share() {
      return this.duration ? Math.min(1, (this.seen.size * BUCKET) / this.duration) : 0;
    }
    /** Досмотрено: 80% серии или пошли финальные титры, а до них посмотрели большую часть. */
    done(ed) {
      const s = this.share();
      if (s >= 0.8) return true;
      if (!ed || this.last === null || this.last < ed) return false;
      return (this.seen.size * BUCKET) / ed >= 0.75;
    }
  }
  /** Похоже ли видео на серию, а не на рекламу или трейлер. mins — длина серии по Шикимори. */
  function isEpisodeLength(duration, mins) {
    if (!(duration > 0) || !isFinite(duration)) return false;
    if (mins && mins <= 6) return duration >= Math.min(60, mins * 30);
    return duration >= 180 && (!mins || duration >= mins * 60 * 0.45);
  }

  /** «1 серия», «2 серии», «5 серий». */
  function plural(n, one, few, many) {
    const a = Math.abs(n) % 100;
    const b = a % 10;
    return a > 10 && a < 20 ? many : b === 1 ? one : b > 1 && b < 5 ? few : many;
  }

  globalThis.ShikiCore = { fixLetters, unescapeHtml, cleanTitle, splitTitles, normTitle, seasonOf, similar, scoreAnime, sameNumbers, SURE, nums, choose, labelEpisode, isWorded, titleEpisode, urlEpisode, srcTokens, planMark, Watch, isEpisodeLength, plural };
})();
