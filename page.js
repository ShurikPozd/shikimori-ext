// Главная часть на странице: узнаёт аниме, держит состояние карточки, решает, когда отмечать серию.
(() => {
  "use strict";
  if (window !== window.top) return;
  globalThis.__shikiPage?.();
  const C = globalThis.ShikiCore;
  const D = globalThis.ShikiDetect;
  const { UI, title, eps } = globalThis.ShikiUI;
  const host = location.hostname.replace(/^www\./, "");
  const ctl = new AbortController();
  const later = (n) => ({ signal: ctl.signal, ...n });

  const s = {}; // состояние карточки
  let page = null;
  let settings = { mode: "auto", sites: {} };
  let player = null; // что сказал фрейм плеера
  let share = 0;
  let open = false;
  let gen = 0; // меняется со страницей: ответы на старые вопросы не нужны
  let ready = null;
  const handled = new Set(); // серии, о которых уже сообщили на этой странице

  async function ask(t, d = {}) {
    if (!chrome.runtime?.id) {
      dispose();
      throw new Error("reload");
    }
    const r = await chrome.runtime.sendMessage({ t, ...d });
    if (!r) throw new Error("Расширение перезапускается, попробуйте ещё раз");
    if (r.err) throw Object.assign(new Error(r.err.message), { kind: r.err.kind });
    return r.ok;
  }
  const allowed = () => settings.sites?.[host] ?? (!!D.shikiId() || !D.offByDefault(location.hostname));
  /** Прогресс поменялся: списки с вашими статусами перечитать, найденные сайты оставить. */
  const dropLists = () => (s.lists = s.lists?.where ? { where: s.lists.where } : {});

  // ---------- кнопка и карточка ----------
  const act = {
    open: (url) => void ask("open", { url, id: s.anime?.id }).catch(() => window.open(url, "_blank", "noopener")),
    toggle: () => (open ? act.close() : show()),
    close() {
      open = false;
      s.manual = false;
      s.finale = false;
      render();
      if (!allowed()) void scan(); // ушли со страницы аниме, пока карточка была открыта
    },
    searching: () => !!s.searching,
    count(n) {
      const total = s.anime.episodes || Infinity;
      s.draft = Math.max(0, Math.min(total, n));
      s.error = "";
      clearTimeout(act.t);
      act.t = setTimeout(saveCount, 500); // пять быстрых нажатий — одна запись
      render();
    },
    status: (v) => v && write("set", { patch: { status: v } }, (r) => `Теперь «${globalThis.ShikiUI.STATUS[r.rate.status]}»`),
    score: (v) => write("set", { patch: { score: v } }, () => (v ? `Оценка ${v} сохранена` : "Оценка убрана")),
    async plan(x) {
      try {
        const r = await ask("set", { id: x.id, patch: { status: "planned" }, where: host, onlyNew: true });
        for (const l of Object.values(s.lists || {})) if (Array.isArray(l)) for (const y of l) if (y.id === x.id) y.rate = r.rate;
        if (s.nextSeason?.id === x.id) s.nextSeason.rate = r.rate;
        if (r.act === "write") said(`«${title(x)}» в планах`, r);
        else ui.toast({ text: `«${title(x)}» уже в вашем списке: ${globalThis.ShikiUI.STATUS[r.rate.status].toLowerCase()}`, ms: 6000 });
      } catch (e) {
        fail(e);
      }
      render();
    },
    async tab(k) {
      s.tab = s.tab === k ? "" : k;
      render();
      const up = () => s.tab === k && ui.showTab();
      up();
      if (s.tab && s.tab !== "about" && (!s.lists[s.tab] || s.lists[s.tab].error)) (await loadList(s.tab), up());
    },
    change() {
      s.manual = true;
      s.q = "";
      s.results = null;
      s.over = "";
      render();
    },
    back() {
      s.manual = false;
      s.overflow = null;
      s.over = "";
      render();
    },
    query(q) {
      s.q = q;
      clearTimeout(act.q);
      const was = s.searching;
      s.searching = q.trim().length > 1;
      if (!was && s.searching) render(); // «Ищу…»: старый список уже не про то, что набрано
      act.q = setTimeout(async () => {
        const g = gen;
        try {
          const l = s.searching ? await ask("search", { q }) : null;
          if (g !== gen || s.q !== q) return;
          s.results = l;
          s.error = "";
        } catch (e) {
          if (g !== gen || s.q !== q) return;
          s.error = e.message;
        }
        s.searching = false;
        render();
      }, 450);
    },
    async choose(a) {
      const g = gen;
      const o = s.overflow;
      const map = o ? [...s.map.filter(([f]) => f < o.from), [o.from, a.id]] : [[0, a.id]];
      try {
        const r = await ask("bind", { key: key(), map });
        if (g !== gen) return;
        handled.clear();
        take({ verdict: "sure", ...r });
        if (o) await onEpisode(o.ep, { sure: true });
        else void ask("again").catch(() => {});
      } catch (e) {
        s.error = e.message;
      }
      render();
    },
    async notAnime() {
      try {
        await ask("bind", { key: key(), map: [] });
      } catch {}
      reset();
      s.verdict = "off";
      render();
    },
    async hideSite() {
      act.close();
      settings.sites = { ...settings.sites, [host]: false };
      render();
      const { sites = {} } = await chrome.storage.sync.get("sites");
      await chrome.storage.sync.set({ sites: { ...sites, [host]: false } });
      ui.toast({ text: `На ${host} больше не показываюсь. Вернуть можно в окошке расширения.`, ms: 8000 });
    },
  };
  const ui = new UI(act);
  const key = () => (page ? (page.bind || page.key) + (s.season ? `|s${s.season}` : "") : `${host}|${C.normTitle(document.title)}`);

  function epNow() {
    if (s.lib?.odd) return null; // серия 4.5: в счётчик такие не идут
    if (s.anime?.episodes === 1) return { ep: 1, sure: true };
    const e = s.lib?.ep ? { ep: s.lib.ep, sure: true } : D.episode(player);
    if (!e) return null;
    const m = [...(s.map || [])].reverse().find(([from]) => e.ep > from) || [0];
    return { ...e, site: e.ep, ep: e.ep - m[0], id: m[1] };
  }
  function nowLine() {
    if (s.shiki) return "";
    const e = s.anime && epNow();
    if (!e) return share ? `Просмотрено ${Math.round(share * 100)}% серии` : "";
    if (s.anime.episodes === 1) return share ? `Просмотрено ${Math.round(share * 100)}%` : "";
    const have = s.rate?.episodes || 0;
    if (s.rate?.status === "completed") return `Серия ${e.ep}. Аниме уже просмотрено, счётчик не трогаю.`;
    if (e.ep <= have) return `Серия ${e.ep}, она уже отмечена.`;
    return `Серия ${e.ep}${share ? `, просмотрено ${Math.round(share * 100)}%` : ""}. ${settings.mode === "auto" ? "Отметится сама, когда досмотрите." : "Спрошу, когда досмотрите."}`;
  }
  function render() {
    const on = allowed() || open;
    const n = s.draft ?? s.rate?.episodes ?? 0;
    const total = s.anime?.episodes;
    if (!on) ui.setPill(null);
    else if (s.shiki && s.anime) ui.setPill({ text: "Где смотреть", play: true });
    else if (s.verdict === "sure") ui.setPill({ text: !s.authed ? "Шикимори" : s.rate?.status === "completed" ? "Просмотрено" : total ? `${n} из ${total}` : eps(n) });
    else if (s.verdict === "ask") ui.setPill({ text: "Это оно?", ask: true });
    else ui.setPill(open ? { text: "Найти аниме", ask: true } : null);
    if (!open) ui.setCard(null);
    else {
      s.now = nowLine();
      ui.setCard(s.anime && !s.manual && !s.overflow ? ui.mainCard(s) : ui.askCard({ ...s, manual: s.manual || s.verdict !== "ask" }));
    }
    place();
  }
  const place = () => ui.host.isConnected && ui.place(D.players().map((e) => e.getBoundingClientRect()));
  function show() {
    open = true;
    s.error = "";
    if (s.shiki && !s.tab) {
      s.tab = "where";
    }
    if (!s.anime && s.verdict !== "ask") s.manual = true;
    render();
    fillTab();
    if (s.anime) void refreshRate(0);
  }
  /** Списки сбрасываются, когда меняется прогресс: открытую вкладку наполняем заново. */
  function fillTab() {
    if (open && s.anime && s.tab && s.tab !== "about" && !s.lists[s.tab]) void loadList(s.tab);
  }
  /** Список мог измениться на другом компьютере: при открытии карточки перечитываем. */
  async function refreshRate(min = 15e3) {
    if (!s.anime || s.draft !== undefined || Date.now() - (s.at || 0) < min) return;
    const g = gen;
    const id = s.anime.id;
    try {
      const r = await ask("anime", { id });
      if (g !== gen || s.anime?.id !== id || s.draft !== undefined) return;
      Object.assign(s, r, { at: Date.now() });
      render();
    } catch {}
  }
  /** Сайты отвечают с разной скоростью: показываем каждый сразу, как нашёлся. */
  async function loadWhere() {
    const g = gen;
    const id = s.anime.id;
    const w = (s.lists.where = { rows: [], left: 1, failed: [] });
    const same = () => g === gen && s.lists.where === w;
    try {
      const { names, last } = await ask("whereStart", { id });
      if (!same()) return;
      Object.assign(w, { left: names.length, last });
      render();
      await Promise.all(
        names.map(async (name, n) => {
          try {
            const x = await ask("where", { id, n });
            if (x) w.rows.push({ ...x, n });
          } catch {
            w.failed.push(name);
          }
          w.left--;
          w.rows.sort((a, b) => a.n - b.n);
          if (same() && open) render();
        })
      );
    } catch (e) {
      if (same()) s.lists.where = { error: e.message };
      render();
    }
  }
  async function loadList(k) {
    if (k === "where") return loadWhere();
    const g = gen;
    const id = s.anime.id;
    let l;
    try {
      l = await ask(k === "order" ? "franchise" : "similar", { id });
    } catch (e) {
      l = { error: e.message };
    }
    if (g !== gen || s.anime?.id !== id) return;
    s.lists[k] = l;
    render();
  }
  function fail(e) {
    if (e.message === "reload") return;
    s.error = e.message;
    if (e.kind === "auth") s.authed = false;
    if (!open) ui.toast({ text: e.message, ms: 8000, acts: [{ label: "Карточка", run: show }] });
    render();
  }
  function said(text, r, more = []) {
    const acts = [...more];
    if (r.token)
      acts.push({
        label: "Отменить",
        run: async () => {
          try {
            const u = await ask("undo", { token: r.token });
            if (r.anime?.id === s.anime?.id) {
              s.rate = u.rate;
              s.finale = false;
            }
            dropLists();
            fillTab();
            ui.toast({ text: "Вернул как было", ms: 3000 });
          } catch (e) {
            fail(e);
          }
          render();
        },
      });
    ui.toast({ text: r.queued ? `${text}. Шикимори не отвечает, отправлю позже` : text, ms: 10000, acts, id: more.length ? s.anime?.id : null });
  }
  async function write(t, d, text, more) {
    const g = gen;
    const id = d.id || s.anime.id;
    s.error = "";
    try {
      const r = await ask(t, { where: host, ...d, id });
      if (g !== gen || s.anime?.id !== id) return r;
      s.rate = r.rate;
      s.at = Date.now();
      if (r.act === "write") {
        dropLists();
        fillTab();
        keepPlace();
        if (r.finished && !r.rate.score) return await finale(r), r;
        said(text(r), r, more);
      }
      return r;
    } catch (e) {
      fail(e);
    } finally {
      if (g === gen) render();
    }
  }
  async function finale(r) {
    s.finale = open;
    said(`${s.anime.episodes === 1 ? "Просмотрено" : "Сезон досмотрен"}: «${title(s.anime)}»`, r, open ? [] : [{ label: "Оценить", main: true, run: () => ((s.finale = true), show()) }]);
    const g = gen;
    const id = s.anime.id;
    try {
      const l = await ask("franchise", { id });
      if (g !== gen || s.anime?.id !== id) return;
      s.lists.order = l;
      s.nextSeason = l.slice(l.findIndex((x) => x.id === id) + 1).find((x) => ["tv", "ona", "movie"].includes(x.kind) && x.rate?.status !== "completed") || null;
      render();
    } catch {}
  }
  async function saveCount() {
    const n = s.draft;
    if (n === undefined) return;
    const have = s.rate?.episodes || 0;
    if (n !== have || !s.rate) await write(n > have ? "mark" : "set", n > have ? { ep: n, force: true } : { patch: { episodes: n } }, (r) => (s.anime.episodes ? `Теперь ${r.rate.episodes} из ${s.anime.episodes}` : `Теперь ${eps(r.rate.episodes)}`));
    if (s.draft === n) s.draft = undefined;
    render();
  }

  // ---------- узнавание ----------
  function reset() {
    gen++;
    clearTimeout(act.t);
    if (ui.pending?.once) ui.drop();
    for (const k of Object.keys(s)) delete s[k];
    s.lists = {};
    share = 0;
  }
  function take(r) {
    const { q, results, manual, overflow, over, ...keep } = s;
    for (const k of Object.keys(s)) delete s[k];
    Object.assign(s, { season: keep.season, tab: keep.tab, lib: keep.lib, lists: {} }, r, { at: Date.now() });
    // вопрос был про другое аниме: здесь он только запутает
    if (ui.pending?.id && ui.pending.id !== s.anime?.id) ui.drop();
    fillTab();
  }
  /** Перечитать страницу. Возвращает обещание с готовым ответом. */
  function scan() {
    void offerConnect();
    if (!allowed()) {
      // на Шикимори ушли со страницы аниме: кнопка от прошлого не нужна
      if (page && !open) {
        page = null;
        reset();
        render();
      }
      return (ready = Promise.resolve());
    }
    const own = D.shikiId();
    if (own) return scanShiki(own);
    const p = D.page();
    if (!p) {
      if (page && !open) {
        page = null;
        reset();
        render();
      }
      return (ready = Promise.resolve());
    }
    // сезон из плеера или списка сезонов нужен, только если его нет в названии
    const picked = p.season ? null : player?.season || D.season();
    const season = picked >= 2 ? picked : null;
    if (page && p.key === page.key && (s.season || null) === season && s.verdict) return ready;
    if (page && p.key === page.key && (s.season || null) === season && s.loading) return ready;
    page = p;
    reset();
    s.season = season;
    s.loading = true;
    const g = gen;
    return (ready = (async () => {
      try {
        const l = p.lib && (await ask("lib", p.lib).catch(() => null));
        if (g !== gen) return;
        if (l) {
          s.lib = l;
          page.bind = "aniliberty|" + l.alias;
          Object.assign(p, { ids: [l.id], exact: true });
        }
        const r = await ask("find", { ...p, key: key(), season });
        if (g !== gen) return;
        // на случайной странице со словом «аниме» с вопросами не лезем
        if (r.verdict === "ask" && !p.strong && !r.saved) r.verdict = "none";
        take(r);
        s.season = season;
        await align();
        if (g !== gen) return;
        if (s.anime) keepPlace();
      } catch (e) {
        if (g !== gen) return;
        s.loading = false;
        if (e.kind === "offline" || e.kind === "limit") setTimeout(() => g === gen && !s.verdict && scan(), 60e3);
      }
      render();
    })());
  }
  // ---------- вход одной кнопкой ----------
  /** Страница нашего приложения на Шикимори → ключи с неё. Чужие приложения не трогаем: у них другой адрес возврата. */
  function appKeys() {
    if (!/^(www\.)?shikimori\.\w+$/.test(location.hostname) || !/^\/oauth\/applications\/\d+(\/edit)?$/.test(location.pathname)) return null;
    if (document.querySelector('[name="oauth_application[redirect_uri]"]')?.value.trim() !== `https://${chrome.runtime.id}.chromiumapp.org/`) return null;
    const p = [...document.querySelectorAll("p")].map((e) => e.textContent.trim());
    const after = (label) => p[p.indexOf(label) + 1] || "";
    const keys = { clientId: after("Client ID"), secret: after("Client Secret") };
    return p.includes("Client ID") && p.includes("Client Secret") && Object.values(keys).every((k) => /^[\w-]{40,90}$/.test(k)) ? keys : null;
  }
  let offered = "";
  async function offerConnect() {
    const keys = appKeys();
    if (!keys) {
      offered = "";
      if (ui.pending?.connect) ui.drop();
      return;
    }
    if (offered === location.pathname) return;
    offered = location.pathname;
    if (await ask("connected", { clientId: keys.clientId }).catch(() => true)) return ui.toast({ text: "Расширение «Шики рядом» уже подключено на этом компьютере", ms: 8000, connect: true });
    const go = async () => {
      ui.toast({ text: "Открываю окно Шикимори. Нажмите в нём «Разрешить»", ms: 0, connect: true });
      try {
        const name = await ask("connect", appKeys() || keys);
        ui.toast({ text: `Готово, ${name}! Теперь серии отмечаются сами`, ms: 8000, connect: true });
      } catch (e) {
        ui.toast({ text: e.message, ms: 0, connect: true, acts: [{ label: "Ещё раз", main: true, run: go }, { label: "Закрыть", no: true }] });
      }
    };
    ui.toast({ text: "Подключить «Шики рядом» к вашему списку на этом компьютере?", ms: 0, connect: true, acts: [{ label: "Подключить", main: true, run: go }, { label: "Нет", no: true }] });
  }
  /** На самом Шикимори узнавать нечего: номер в адресе, карточка нужна ради «Где смотреть». */
  function scanShiki(id) {
    if (page?.key === "shiki|" + id && (s.verdict || s.loading)) return ready;
    page = { key: "shiki|" + id, titles: [], ids: [id] };
    reset();
    s.loading = true;
    const g = gen;
    return (ready = (async () => {
      try {
        const r = await ask("anime", { id });
        if (g !== gen) return;
        take({ verdict: "sure", map: [[0, id]], shiki: true, ...r });
        if (location.hash === "#shiki-near") return show();
      } catch {
        if (g === gen) s.loading = false;
      }
      if (g === gen) render();
    })());
  }
  function keepPlace() {
    if (s.shiki || !s.authed || !["watching", "rewatching"].includes(s.rate?.status)) return;
    const e = epNow();
    void ask("remember", { id: s.anime.id, url: location.href, host, next: !e || e.ep > s.rate.episodes ? null : s.lib ? s.lib.next : D.nextLink(e.site || e.ep) }).catch(() => {});
  }

  /** Запись может делиться на несколько аниме: показываем то, к которому относится текущая серия. */
  async function align(id = epNow()?.id) {
    if (!id || !s.anime || id === s.anime.id) return;
    const g = gen;
    const r = await ask("anime", { id });
    if (g !== gen) return;
    Object.assign(s, r, { lists: {}, at: Date.now() });
    fillTab();
  }

  // ---------- серия досмотрена ----------
  async function onEpisode(site, { sure, long } = {}) {
    // на странице может идти уже другой сезон той же записи
    let from = 0;
    let id = s.anime.id;
    for (const [f, i] of s.map || []) if (site > f) [from, id] = [f, i];
    const g = gen;
    await align(id);
    if (g !== gen) return;
    const ep = site - from;
    const total = s.anime.episodes || 0;
    if (total && ep > total) {
      const o = await ask("overflow", { id, ep }).catch(() => null);
      if (!o) return ui.toast({ text: `Серия ${ep}, а на Шикимори их ${total}. Проверьте, то ли это аниме`, ms: 12000, acts: [{ label: "Карточка", run: show }] });
      s.overflow = { from: from + o.from, ep: site };
      s.list = [o.anime, ...(s.list || [])].filter((x, i, l) => x.id !== s.anime.id && l.findIndex((y) => y.id === x.id) === i);
      s.over = `Серия ${site} на этом сайте. У «${title(s.anime)}» их ${total}, значит, это уже продолжение.`;
      return ui.toast({ text: `Серия ${site}: это уже «${title(o.anime)}»?`, ms: 0, once: true, acts: [{ label: "Да", main: true, run: () => act.choose(o.anime) }, { label: "Выбрать", run: show }, { label: "Нет", no: true, run: act.back }] });
    }
    // вопрос может провисеть долго, а страница смениться: аниме запоминаем сразу
    const mark = (force) => write("mark", { id, ep, force, auto: !force }, () => `Серия ${ep} отмечена`);
    const askMark = (text, label = "Отметить") => ui.toast({ text, ms: 0, id, acts: [{ label, main: true, run: () => mark(true) }, { label: "Нет", no: true }] });
    if (settings.mode === "ask" || !sure || long) {
      const p = C.planMark(s.anime, s.rate, ep);
      if (p.act === "none") return;
      if (p.act === "gap") return askMark(gapText(s.rate?.episodes || 0, ep));
      if (settings.mode === "ask" || long || !s.rate?.episodes) return askMark(`Досмотрели серию ${ep}?`);
    }
    const r = await mark(false);
    if (r?.act === "gap") askMark(gapText(r.from, r.to), `Отметить по ${ep}-ю`);
  }
  const gapText = (from, to) => (from ? `В списке ${eps(from)}, а досмотрели ${to}-ю. Отметить всё между ними?` : `Досмотрели ${to}-ю серию, а в списке пока пусто. Отметить с 1-й по ${to}-ю?`);

  async function onFrame(m) {
    if (m.k === "hot") return hot(), null;
    if (m.k === "key") return ui.key({ key: m.key }), null;
    if (!allowed() || D.shikiId()) return null; // на Шикимори играют только трейлеры
    player = m.player || null; // другой плеер на той же странице: номер от прежнего уже не годится
    if (m.k === "progress") share = m.share;
    if (m.k === "start") share = 0;
    await scan();
    if (s.verdict === "ask") return null;
    if (!s.anime) return null;
    if (m.k === "start") {
      const e = epNow();
      render();
      const ed = s.lib?.ed && s.lib.ed < m.dur ? s.lib.ed : e && s.anime.episodes !== 1 ? await ask("ending", { id: s.anime.id, ep: e.ep, dur: m.dur }).catch(() => null) : null;
      keepPlace();
      return { track: true, mins: s.anime.duration || 0, ed };
    }
    if (m.k === "progress") {
      if (open) render();
      return null;
    }
    if (m.k === "done") {
      share = m.share;
      if (s.lib?.odd) return null;
      const e = epNow();
      if (!s.authed) await refreshRate(0); // вход мог вернуться, пока шла серия
      if (!s.authed) {
        if (await ask("nag").catch(() => false)) ui.toast({ text: "Серия досмотрена. Войдите в Шикимори, и отмечать буду я", ms: 12000, acts: [{ label: "Как войти", run: show }] });
        return null;
      }
      if (!e) {
        await refreshRate(0);
        const next = (s.rate?.episodes || 0) + 1;
        if (s.rate?.status === "completed" || (s.anime.episodes && next > s.anime.episodes)) return null;
        const { id } = s.anime;
        ui.toast({ text: `Не вижу номер серии. Отметить ${next}-ю?`, ms: 0, id, acts: [{ label: "Отметить", main: true, run: () => write("mark", { id, ep: next, force: true }, () => `Серия ${next} отмечена`) }, { label: "Нет", no: true }] });
        return null;
      }
      const k = `${s.anime.id}:${e.site || e.ep}`;
      if (handled.has(k)) return null;
      handled.add(k);
      try {
        // видео вдвое длиннее серии: возможно, это игровой сериал с тем же названием
        await onEpisode(e.site || e.ep, { sure: e.sure, long: s.anime.duration > 0 && m.dur > s.anime.duration * 120 + 60 });
      } catch (err) {
        handled.delete(k);
        fail(err);
      }
    }
    return null;
  }
  globalThis.__shikiFrame = onFrame;
  globalThis.__shikiActive = () => !!s.verdict && s.verdict !== "off";

  const onMessage = (m, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (m.t === "frame") {
      onFrame(m).then(reply, () => reply(null));
      return true;
    }
    if (m.t === "toggle") flip();
    else if (m.t === "show") show();
    else if (m.t === "auth" && s.anime) void refreshRate(0);
    else if (m.t === "state") reply({ host, id: s.anime?.id, on: allowed(), verdict: s.verdict || "", title: s.anime ? title(s.anime) : "", poster: s.anime?.poster });
  };
  chrome.runtime.onMessage.addListener(onMessage);
  const onStore = (ch, area) => {
    if (area === "sync" && (ch.mode || ch.sites)) {
      if (ch.mode) settings.mode = ch.mode.newValue || "auto";
      if (ch.sites) settings.sites = ch.sites.newValue || {};
      if (allowed()) void scan();
      render();
    }
  };
  chrome.storage.onChanged.addListener(onStore);

  function dispose() {
    ctl.abort();
    clearInterval(tidy);
    for (const t of timers) clearTimeout(t);
    ui.remove();
    try {
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.storage.onChanged.removeListener(onStore);
    } catch {}
  }
  globalThis.__shikiPage = dispose;

  let timers = [];
  /** После загрузки и переходов внутри сайта смотрим несколько раз: плеер часто появляется позже. */
  function watch() {
    for (const t of timers) clearTimeout(t);
    timers = [0, 1200, 3500, 8000, 16000].map((ms) => setTimeout(scan, ms));
  }
  // наши клавиши: только когда открыто что-то наше и человек не печатает на сайте
  const typing = (e) => /^(input|textarea|select)$/.test(e?.localName) || e?.isContentEditable;
  // кнопку сайта нажали мышью, и фокус остался на ней: Enter тогда относится к нашему сообщению, а не к этой кнопке
  let mouse = false;
  // На Mac Chrome узнаёт клавиши по напечатанному знаку: в раскладке «Русская — ПК» Option+Shift+A даёт «d», и команда не срабатывает.
  // Тогда нажатие доходит до страницы, и узнаём его по самой клавише
  let flipped = -1e9;
  function flip() {
    if (performance.now() - flipped < 300) return;
    flipped = performance.now();
    act.toggle();
  }
  const hot = async () => (await ask("hotkey").catch(() => false)) && flip();
  addEventListener("keydown", (e) => D.isHotkey(e) && !typing(e.composedPath()[0]) && void hot(), later({ capture: true }));
  addEventListener("pointerdown", () => (mouse = true), later({ capture: true, passive: true }));
  addEventListener(
    "keydown",
    (e) => {
      if (/^(Tab|Arrow)/.test(e.key)) mouse = false;
      if (!e.isTrusted || (e.key !== "Escape" && e.key !== "Enter")) return;
      const t = e.composedPath()[0];
      if (e.composedPath().includes(ui.host)) return; // внутри карточки разберётся она сама
      if (typing(t) || (e.key === "Enter" && !mouse && t?.closest?.("a,button,[role=button]"))) return;
      if (!ui.key(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    later({ capture: true })
  );
  addEventListener("click", D.onClick, later({ capture: true }));
  addEventListener("click", () => setTimeout(() => open && render(), 600), later({ capture: true, passive: true }));
  addEventListener("scroll", () => (place.f ??= requestAnimationFrame(() => ((place.f = null), place()))), later({ passive: true }));
  addEventListener("resize", place, later());
  document.addEventListener("fullscreenchange", () => ui.showToast(), later());
  document.addEventListener("visibilitychange", () => (ui.pending && ui.showToast(), !document.hidden && void refreshRate(120e3)), later());
  let href = location.href;
  const moved = () => {
    if (location.href === href) return;
    const path = new URL(href).pathname;
    href = location.href;
    if (path !== location.pathname) player = null;
    watch();
  };
  globalThis.navigation?.addEventListener("currententrychange", () => setTimeout(moved, 50), later());
  // сайт мог стереть наш блок; заодно замечаем обновление расширения
  const tidy = setInterval(() => {
    if (!chrome.runtime?.id) return dispose();
    moved();
    if (s.verdict && (allowed() || open)) {
      if (!ui.host.isConnected) render();
      else place();
    }
  }, 3000);

  ask("settings")
    .then((r) => {
      settings = { ...settings, ...r };
      watch();
    })
    .catch(() => {});
})();
