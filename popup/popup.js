"use strict";
const app = document.getElementById("app");
const h = (tag, props, ...kids) => {
  const [name, ...cls] = tag.split(".");
  const e = document.createElement(name || "div");
  if (cls.length) e.className = cls.join(" ");
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(3)) if (k !== null && k !== undefined && k !== false) e.append(k);
  return e;
};
const ask = async (t, d = {}) => {
  const r = await chrome.runtime.sendMessage({ t, ...d });
  if (!r) throw new Error("Расширение перезапускается, откройте окошко ещё раз");
  if (r.err) throw Object.assign(new Error(r.err.message), { kind: r.err.kind });
  return r.ok;
};
const img = (src) => (/^https:\/\//.test(src || "") ? h("img", { src, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : h("span.no"));
const ago = (ms) => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "только что";
  if (m < 60) return `${m} мин назад`;
  const d = new Date(ms);
  const t = d.toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? `сегодня в ${t}` : `${d.toLocaleDateString("ru", { day: "numeric", month: "long" })}, ${t}`;
};
const soon = (iso) => {
  const d = new Date(iso || NaN);
  if (isNaN(d) || d < Date.now() - 36e5) return "";
  const day = new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0);
  return day < 432e5 ? "сегодня" : day < 1296e5 ? "завтра" : d.toLocaleDateString("ru", { day: "numeric", month: "long" });
};
const STATUS = { watching: "Смотрю", planned: "В планах", completed: "Просмотрено", rewatching: "Пересматриваю", on_hold: "Отложено", dropped: "Брошено" };
const st = { tab: "go", me: null, page: null, tabId: null, list: null, journal: null, error: "", busy: false };

/** Уже открытую вкладку показываем, а не плодим вторую такую же. */
async function open(url, more) {
  await ask("open", { url, ...more }).catch(() => chrome.tabs.create({ url }));
  if (!TAB) close();
}
app.addEventListener("click", (e) => {
  const a = e.target.closest('a[target="_blank"]');
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  void open(a.href);
});
async function pageState() {
  try {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!/^https?:/.test(t?.url || "")) return;
    st.tabId = t.id;
    st.page = await chrome.tabs.sendMessage(t.id, { t: "state" }, { frameId: 0 });
  } catch {}
}
async function load(force) {
  st.error = "";
  try {
    if (st.tab === "go" && st.me.user) st.list = await ask("watching", { force });
    if (st.tab === "log") st.journal = await ask("journal");
  } catch (e) {
    st.error = e.message;
  }
  draw();
}
async function run(fn) {
  st.busy = true;
  st.error = "";
  draw();
  try {
    await fn();
  } catch (e) {
    st.error = e.message;
  }
  st.busy = false;
  draw();
}

function pageBox() {
  const p = st.page;
  if (!p) return null;
  const open = async () => {
    await chrome.tabs.sendMessage(st.tabId, { t: "show" }, { frameId: 0 });
    close();
  };
  return h("div.now", null, p.title ? img(p.poster) : null, h("div", null, h("b", null, p.title || "На этой странице аниме не узнал"), h("div.mut", null, p.host)), h("button", { onclick: open }, p.title ? "Открыть карточку" : "Найти аниме"));
}
function go() {
  if (!st.me.user) return login();
  const l = st.list;
  return [
    pageBox(),
    !l ? h("p.mut", null, st.error ? "" : "Загружаю ваш список…") : !l.length ? h("p.mut", null, "Пока пусто. Начните смотреть или поставьте аниме статус «Смотрю».") : null,
    l?.length
      ? h(
          "div.scroll",
          null,
          [...l]
            .sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0) || b.fresh - a.fresh)
            .map((x) => {
              const n = x.rate.episodes + 1;
              const waits = x.anime.status === "ongoing" && x.anime.episodesAired <= x.rate.episodes;
              const all = x.anime.episodes || x.anime.episodesAired;
              const part = (k) => `width:${Math.min(100, (100 * k) / all)}%`;
              const url = x.last ? x.last.n || x.last.u : "";
              return h(
                "div.it",
                null,
                img(x.anime.poster),
                h("a.t", { href: `https://shikimori.io/animes/${x.anime.id}`, target: "_blank", rel: "noopener noreferrer" }, h("b", null, x.anime.russian || x.anime.name), h("span.mut", null, waits ? (soon(x.anime.nextEpisodeAt) ? `Серия ${n} выйдет ${soon(x.anime.nextEpisodeAt)} в Японии` : "Ждём следующую серию") : `Серия ${n}${x.anime.episodes ? ` из ${x.anime.episodes}` : ""}`, x.last ? `, ${x.last.h}` : ""), x.fresh ? h("div.mut", null, x.fresh === 1 ? "Вышла новая серия" : `Вышло серий: ${x.anime.episodesAired}`) : null, all ? h("div.bar", { "aria-hidden": "true" }, x.fresh ? h("i.out", { style: part(x.anime.episodesAired) }) : null, h("i", { style: part(x.rate.episodes) })) : null),
                url ? h("button", { onclick: () => open(url, { from: x.last.u, id: x.anime.id }) }, "Открыть") : h("button", { onclick: () => open(`https://shikimori.io/animes/${x.anime.id}`, { near: true }) }, "Где смотреть")
              );
            })
        )
      : null,
  ];
}
function log() {
  const l = st.journal;
  if (!l) return h("p.mut", null, "Загружаю…");
  if (!l.length) return h("p.mut", null, "Здесь будут последние отметки. Любую можно отменить.");
  const what = (e) => {
    const p = [];
    if (e.next?.episodes !== undefined && e.next.episodes !== (e.prev?.episodes || 0)) p.push(`Серий: ${e.prev?.episodes || 0} → ${e.next.episodes}`);
    if (e.next?.status && e.next.status !== e.prev?.status) p.push(STATUS[e.next.status]);
    if (e.next?.score && e.next.score !== e.prev?.score) p.push(`Оценка ${e.next.score}`);
    return p.join(", ") || "Без изменений";
  };
  return h(
    "div.scroll",
    null,
    l.map((e) =>
      h(
        "div.it",
        null,
        img(e.poster),
        h("div", null, h("b", null, e.title), h("div.mut", null, what(e)), h("div.mut", null, ago(e.at)), e.wait ? h("div.mut", null, "Ждёт связи") : e.failed ? h("div.err", null, `Не записалось: ${e.failed}`) : e.skipped ? h("div.mut", null, "Уже было отмечено") : null),
        e.undone ? h("span.mut", null, "Отменено") : e.failed || e.skipped ? h("span") : h("button", { disabled: st.busy, onclick: () => run(async () => (await ask("undo", { token: e.token }), (st.journal = await ask("journal")))) }, "Отменить")
      )
    )
  );
}
function toggle(title, sub, on, fn) {
  const i = h("input", { type: "checkbox", role: "switch", onchange: () => fn(i.checked) });
  i.checked = on;
  return h("label.set", null, h("div", null, title, sub ? h("div.mut", null, sub) : null), i);
}
function options() {
  const s = st.me.settings;
  const off = Object.entries(s.sites).filter(([, v]) => v === false);
  return [
    st.page ? toggle("Узнавать аниме на открытом сайте", (s.sites[st.page.host] ?? st.page.on) ? st.page.host : `${st.page.host}: сейчас выключено, кнопка здесь не появится`, s.sites[st.page.host] ?? st.page.on, (on) => run(async () => (st.me.settings = await ask("site", { host: st.page.host, on })))) : null,
    toggle("Отмечать серии без вопросов", "Если выключить, спрошу после каждой серии", s.mode === "auto", (on) => run(async () => (st.me.settings = await ask("mode", { mode: on ? "auto" : "ask" })))),
    off.length
      ? h("details", null, h("summary", null, `Выключено на сайтах: ${off.length}`), off.map(([host]) => h("div.set", null, h("span", null, host), h("button", { onclick: () => run(async () => (st.me.settings = await ask("site", { host, on: null }))) }, "Включить"))))
      : null,
    st.me.queue ? h("div.set", null, h("div", null, `Ждут отправки: ${st.me.queue}`, h("div.mut", null, "Шикимори не отвечал")), h("button", { disabled: st.busy, onclick: () => run(async () => (st.me = await ask("flush"))) }, "Отправить")) : null,
    h("hr"),
    st.me.user
      ? h("div.set", null, h("div", null, st.me.user.name, h("div.mut", null, "Вход в Шикимори выполнен")), h("button", { disabled: st.busy, onclick: () => run(async () => ((st.me = await ask("logout")), (st.list = null))) }, "Выйти"))
      : login(),
    h("div.keys", null, "Открыть и закрыть карточку", st.keys ? h("span", null, st.keys.map((k) => h("kbd", null, k))) : h("button", { onclick: () => (chrome.tabs.create({ url: "chrome://extensions/shortcuts" }), close()) }, "Назначить клавиши")),
  ];
}
let typed = {};
const TAB = location.search === "?tab";
document.documentElement.classList.toggle("tab", TAB);
function login() {
  const m = st.me;
  const field = (v) => {
    const i = h("input", { type: "text", readonly: true, value: v, "aria-label": "Скопировать", onclick: (e) => e.target.select() });
    const b = h("button", { onclick: async () => (await navigator.clipboard.writeText(v), (b.textContent = "Готово")) }, "Копировать");
    return h("div.copy", null, i, b);
  };
  const id = h("input", { type: "text", spellcheck: "false", autocomplete: "off", value: typed.id ?? m.clientId, oninput: (e) => (typed.id = e.target.value) });
  const secret = h("input", { type: "password", autocomplete: "off", value: typed.secret ?? "", placeholder: m.hasSecret ? "Сохранён" : "", oninput: (e) => (typed.secret = e.target.value) });
  const enter = () => run(async () => {
    const clientId = (typed.id ?? m.clientId).trim();
    st.me = await ask("login", { clientId, ...(typed.secret !== undefined ? { secret: typed.secret } : {}) });
    typed = {};
    st.tab = "go";
    void load(true);
  });
  const go = h("button.main", { disabled: st.busy, onclick: enter }, st.busy ? "Жду ответа Шикимори…" : "Войти");
  const title = h("h2", null, m.dead ? "Вход устарел, войдите ещё раз" : "Вход в Шикимори");
  // всё уже есть: обычный повторный вход
  if (m.clientId && m.hasSecret && !typed.edit)
    return [title, h("p", null, "Нажмите «Войти», а на странице Шикимори «Разрешить»."), go, h("button", { onclick: () => ((typed.edit = true), draw()) }, "Изменить Client ID или Secret")];
  // окошко закрывается, стоит щёлкнуть мимо, а копировать нужно туда и обратно: шаги показываем в обычной вкладке
  const tab = (url) => () => (chrome.tabs.create({ url }), close());
  if (!TAB)
    return [
      title,
      h("p", null, "Откроется страница Шикимори. Нажмите на ней «Подключить», а в новом окне «Разрешить». Пароль расширению не нужен."),
      h("button.main", { onclick: tab(m.appUrl) }, "Подключить"),
      h("button", { onclick: tab(chrome.runtime.getURL("popup/popup.html?tab")) }, "Нужен другой аккаунт"),
    ];
  const app = (t) => h("a", { href: "https://shikimori.io/oauth/applications", target: "_blank", rel: "noopener noreferrer" }, t);
  const keys = [h("label.f", null, "Client ID", id), h("label.f", null, "Client Secret", secret, h("span.mut", null, "Хранится только на этом компьютере."))];
  const manual = h("details", null, h("summary", null, "Ввести ключи вручную"), h("div.keysin", null, keys, go));
  manual.open = !!typed.edit || typed.id !== undefined || typed.secret !== undefined;
  return [
    title,
    h("p", null, "Для своего аккаунта нужно один раз создать приложение на Шикимори. Пароль расширению не нужен."),
    h(
      "ol",
      null,
      h("li", null, "Откройте ", app("приложения на Шикимори"), " и нажмите «создать» рядом с заголовком."),
      h("li", null, "Название:", field("Shiki Nearby")),
      h("li", null, "Redirect URI:", field(m.redirect)),
      h("li", null, "Поставьте галочку user_rates. Остальные не нужны."),
      h("li", null, "Нажмите внизу «Создать». В углу страницы появится сообщение расширения: нажмите «Подключить», а в новом окне «Разрешить».")
    ),
    manual,
  ];
}
function draw() {
  const keep = document.activeElement?.id;
  const y = document.documentElement.scrollTop;
  const T = [["go", "Продолжить"], ["log", "Журнал"], ["set", "Настройки"]];
  const body = { go, log, set: options }[st.tab]();
  app.replaceChildren(
    h("header", null, h("img", { src: "../icons/128.png", alt: "" }), h("div", null, h("h1", null, "Шики рядом"), h("div.mut", null, st.me.user ? (st.list?.length ? `${st.me.user.name}, смотрю: ${st.list.length}` : st.me.user.name) : "Сам отмечает серии на Шикимори")), st.me.user ? h("a", { href: `https://shikimori.io/${encodeURIComponent(st.me.user.name)}/list/anime`, target: "_blank", rel: "noopener noreferrer" }, "Мой список") : null),
    h("div.tabs", { role: "tablist" }, T.map(([k, t]) => h("button", { id: "t-" + k, role: "tab", "aria-selected": String(st.tab === k), onclick: () => ((st.tab = k), (document.documentElement.scrollTop = 0), draw(), load()) }, t))),
    h("section", null, st.error ? h("p.err", { role: "alert" }, st.error) : null, body)
  );
  if (keep) document.getElementById(keep)?.focus();
  if (y) document.documentElement.scrollTop = y;
}
// на Mac полоса прокрутки ложится поверх правого края: отодвигаем содержимое, саму ширину окошка не трогаем, иначе оно начнёт сжиматься
const fit = () => {
  const lost = TAB ? 0 : document.body.offsetWidth - document.documentElement.clientWidth;
  app.style.paddingRight = lost > 0 && lost <= 24 ? `${lost}px` : "";
};
addEventListener("resize", fit);
new ResizeObserver(fit).observe(app);
(async () => {
  let cmd;
  [st.me, , cmd] = await Promise.all([ask("me"), pageState(), chrome.commands.getAll().catch(() => [])]);
  // на Mac Chrome сам отдаёт знаки: «⌥⇧A»
  const keys = cmd.find((c) => c.name === "toggle-card")?.shortcut;
  st.keys = keys ? (keys.includes("+") ? keys.split("+") : [...keys]) : null;
  draw();
  void load();
})().catch((e) => app.replaceChildren(h("section", null, h("p.err", null, e.message))));
