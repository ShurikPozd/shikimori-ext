// Карточка, кнопка и сообщения. Живут в закрытом «теневом» блоке: стили сайта их не трогают, и наоборот.
(() => {
  "use strict";
  const C = globalThis.ShikiCore;
  const HOST_ID = "shiki-near";
  const KIND = { tv: "ТВ", movie: "Фильм", ova: "OVA", ona: "ONA", special: "Спешл", tv_special: "ТВ-спешл", music: "Клип", pv: "Ролик", cm: "Реклама" };
  const STATUS = { watching: "Смотрю", planned: "В планах", completed: "Просмотрено", rewatching: "Пересматриваю", on_hold: "Отложено", dropped: "Брошено" };
  const SCORES = ["", "Хуже некуда", "Ужасно", "Очень плохо", "Плохо", "Более-менее", "Нормально", "Хорошо", "Отлично", "Великолепно", "Эпик вин!"];
  const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
  const seasonName = (d) => (d?.year ? `${d.month ? ["зима", "весна", "лето", "осень"][Math.floor((d.month % 12) / 3)] + " " : ""}${d.year}` : "");
  const score = (n) => (n ? n.toFixed(2).replace(".", ",") : "");
  const title = (a) => a.russian || a.name;
  const eps = (n) => `${n} ${C.plural(n, "серия", "серии", "серий")}`;
  function when(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const n = Math.round((day(d) - day(new Date())) / 864e5);
    return n < 0 ? "" : n === 0 ? "сегодня" : n === 1 ? "завтра" : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  }

  const CSS = `
:host{all:initial;color-scheme:light dark}
*{box-sizing:border-box;min-width:0}
.r{--bg:light-dark(#fff,#1a262c);--ink:light-dark(#14212b,#e9f1f4);--mut:light-dark(#51626d,#a3b5bd);--line:light-dark(#d5dee2,#34454d);--sky:light-dark(#d9f0f9,#0d3542);--deep:light-dark(#0f4c5c,#8fd6e8);--hot:light-dark(#cf1d48,#ff7694);--on:light-dark(#fff,#10181c);--soft:light-dark(#eef6f9,#22313a);
 font:16px/1.4 "Segoe UI Variable Text","Segoe UI",-apple-system,system-ui,sans-serif;color:var(--ink);position:fixed;z-index:2147483600;inset:auto 16px 16px auto;display:flex;flex-direction:column;align-items:flex-end;gap:10px;pointer-events:none;max-width:calc(100vw - 32px);max-height:calc(100% - 32px)}
.r[data-side=left]{inset:auto auto 16px 16px;align-items:flex-start}
.r>*{pointer-events:auto}
button,select,input{font:inherit;color:inherit}
button{background:none;border:1px solid var(--line);border-radius:10px;min-height:44px;padding:0 14px;cursor:pointer}
button:hover{background:var(--soft)}button:active:not(:disabled),.it.site:active{transform:scale(.97)}
:focus-visible{outline:3px solid var(--hot);outline-offset:2px}
button:disabled{opacity:.45;cursor:default}
.main{background:var(--hot);border-color:var(--hot);color:var(--on);font-weight:600}.main:hover{background:color-mix(in srgb,var(--hot) 88%,#000)}
.pill{background:var(--bg);border:0;border-radius:999px;min-height:48px;padding:0 18px 0 8px;display:flex;align-items:center;gap:10px;font-weight:600;box-shadow:0 4px 18px #0006}
.pill i{width:34px;height:34px;border-radius:50%;background:var(--deep);color:var(--on);display:grid;place-items:center;flex:none}
.pill.q i{background:var(--hot)}
svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round;display:block}
.card,.toast{background:var(--bg);border-radius:16px;box-shadow:0 14px 44px #0007,0 0 0 1px var(--line)}
.box{display:flex;min-height:0;max-width:100%}
.card{width:420px;max-width:100%;display:flex;flex-direction:column;overflow:hidden}
.head{flex:none}
.head{background:var(--sky);padding:16px;display:grid;grid-template-columns:92px minmax(0,1fr);gap:14px;border-radius:16px 16px 0 0}
.head img,.head .no{width:92px;height:130px;object-fit:cover;border-radius:8px;background:var(--line);display:block}
.head h2{font-size:19px;line-height:1.25;margin:0 36px 6px 0;font-weight:650;overflow-wrap:anywhere}
::-webkit-scrollbar{width:12px;height:12px}::-webkit-scrollbar-track{background:transparent;margin:6px 0}::-webkit-scrollbar-button{display:none}::-webkit-scrollbar-corner{background:transparent}
::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--deep) 45%,transparent);background-clip:content-box;border:3px solid transparent;border-radius:6px;min-height:44px}::-webkit-scrollbar-thumb:hover{background-color:var(--deep)}
.x{position:absolute;right:8px;top:8px;width:40px;min-height:40px;padding:0;display:grid;place-items:center;border-color:transparent}
.rel{position:relative}
.mut{color:var(--mut);font-size:15px}.head .mut{color:color-mix(in srgb,var(--ink) 78%,transparent)}
a{color:var(--deep);text-underline-offset:3px}
.body{padding:16px 4px 16px 16px;scrollbar-gutter:stable;display:grid;gap:14px;min-height:0;overflow:auto;overscroll-behavior:contain;align-content:start;grid-auto-rows:max-content}
.cnt{display:grid;grid-template-columns:52px minmax(0,1fr) 52px;align-items:center;text-align:center}
.cnt button{width:52px;height:52px;padding:0;display:grid;place-items:center}
.cnt b{font-size:28px;line-height:1.1;font-weight:700;font-variant-numeric:tabular-nums;display:block}
.eps{display:grid;gap:3px;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}.eps i{height:10px;border-radius:3px;background:var(--line)}.eps .out{background:color-mix(in srgb,var(--deep) 38%,var(--line))}.eps .on{background:var(--hot)}
.bar{height:10px;border-radius:5px;background:var(--line);overflow:hidden}.bar i{display:block;height:100%;background:var(--hot)}
.two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
label{display:grid;gap:4px;font-size:14px;color:var(--mut)}
.sel{position:relative;display:block;color:var(--ink)}.sel::after{content:"";position:absolute;right:18px;top:50%;width:8px;height:8px;margin-top:-6px;border:solid currentColor;border-width:0 2px 2px 0;border-radius:1px;transform:rotate(45deg);pointer-events:none;opacity:.8}
select{appearance:none;cursor:pointer;text-overflow:ellipsis}.sel select{padding:0 38px 0 14px}select:hover{background:var(--soft)}
@supports(appearance:base-select){select,select::picker(select){appearance:base-select}select::picker-icon{display:none}.sel select{display:flex;align-items:center;justify-content:flex-start;text-align:start}
select::picker(select){border:1px solid var(--line);border-radius:12px;background:var(--bg);color:var(--ink);padding:6px;margin:6px 0;box-shadow:0 10px 30px #0007;max-height:340px}
option{min-height:40px;padding:0 10px;border-radius:8px;display:flex;align-items:center}option:hover,option:focus-visible{background:var(--soft)}option:checked{background:var(--sky);font-weight:600}option::checkmark{display:none}}
select,input{width:100%;min-height:44px;border:1px solid var(--line);border-radius:10px;background-color:var(--bg);color:var(--ink);padding:0 14px;font-size:16px}
.line{background:var(--soft);border-radius:10px;padding:10px 12px}
.tabs{display:grid;grid-auto-flow:column;grid-auto-columns:auto;gap:2px;border-top:1px solid var(--line);padding-top:12px}
.tabs button{border-color:transparent;padding:0 4px}.tabs [aria-selected=true]{background:var(--soft);font-weight:600;color:var(--deep)}
.list{display:grid;gap:2px}
.it{display:grid;grid-template-columns:44px minmax(0,1fr) auto;gap:12px;align-items:center;padding:6px;border-radius:10px;border:0;text-align:start;width:100%;min-height:0;color:var(--ink);text-decoration:none}
.it img,.it .no{width:44px;height:62px;object-fit:cover;border-radius:6px;background:var(--line);display:block}
.it b{font-weight:600;display:block;line-height:1.3;overflow-wrap:anywhere}.it.now,.it:hover{background:var(--soft)}
a.t{color:inherit;text-decoration:none}a.t:hover b{text-decoration:underline}
.it button{min-height:40px;padding:0 12px;font-size:15px}
.site{grid-template-columns:minmax(0,1fr) auto;padding:8px 6px 8px 10px}.go{border:1px solid var(--line);border-radius:10px;min-height:40px;padding:0 14px;display:flex;align-items:center;font-size:15px}.site:hover .go{border-color:var(--deep);color:var(--deep)}
.tag{font-size:14px;color:var(--deep);font-weight:600;text-align:end;max-width:110px}
.foot{display:flex;flex-wrap:wrap;gap:0 18px;border-top:1px solid var(--line);padding-top:6px}
.foot button{border:0;padding:0;color:var(--mut);font-size:15px;text-decoration:underline;text-underline-offset:3px}.foot button:hover{background:none;color:var(--ink)}
.about{white-space:pre-line}
.rate{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}.rate button{padding:0;font-weight:600}.rate [aria-pressed=true]{background:var(--deep);color:var(--on);border-color:var(--deep)}
.fin{background:var(--sky);border-radius:12px;padding:14px;display:grid;gap:12px}.fin b{font-size:18px}
.toast{position:relative;overflow:clip;padding:12px 14px;width:420px;flex:none;max-width:100%;display:grid;gap:10px;background:light-dark(#0f4c5c,#8fd6e8);color:light-dark(#fff,#10181c)}
.toast .row{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.toast p{margin:0;flex:1 1 180px;overflow-wrap:anywhere}
.toast .acts{display:flex;gap:8px;flex-wrap:wrap}.toast button{border-color:color-mix(in srgb,currentColor 45%,transparent);font-weight:600}.toast button:hover{background:color-mix(in srgb,currentColor 14%,transparent)}
.toast .main{background:light-dark(#fff,#10181c);color:light-dark(#0f4c5c,#8fd6e8);border-color:transparent}.toast .main:hover{background:light-dark(#e4f3f8,#1a262c)}
.toast [data-k]::after{content:attr(data-k);font-size:12px;line-height:1;font-weight:600;margin-left:9px;padding:3px 6px;border:1px solid color-mix(in srgb,currentColor 45%,transparent);border-radius:5px}.toast [data-k]{display:inline-flex;align-items:center;justify-content:center}
.toast .x{right:6px;top:5px;width:36px;min-height:36px;border-color:transparent}.toast:has(.x) .row{padding-right:32px}.toast:has(.acts button) .x{top:16px}
.toast .time{position:absolute;inset:auto 0 0;height:4px;background:currentColor;opacity:.5;transform-origin:left}
.card:focus{outline:none}
.err{color:var(--hot);font-weight:600}
.off{display:none!important}
@media(max-width:460px){.r,.r[data-side=left]{inset:auto 8px 8px;max-width:none;align-items:stretch}.pill{align-self:flex-end}.r[data-side=left] .pill{align-self:flex-start}.r{max-height:calc(100% - 16px)}.card,.toast{width:100%}.head{grid-template-columns:72px minmax(0,1fr);padding:12px}.head img,.head .no{width:72px;height:102px}.body{padding:12px 0 12px 12px}}
@media(max-height:430px){.card{overflow:auto}.body{overflow:visible;flex:none;padding-right:16px}}
@media(prefers-reduced-motion:no-preference){.card,.toast{animation:in .18s ease-out}@keyframes in{from{opacity:0;transform:translateY(10px)}}.eps i,.bar i{transition:background .2s,width .2s}button,.site{transition:transform .1s,background .15s}}
`;
  const NS = "http://www.w3.org/2000/svg";
  const ICON = { play: "M8 5.5v13l10.5-6.5z", check: "M5 12.5l4.5 4.5L19 7.5", x: "M6 6l12 12M18 6L6 18", plus: "M12 5v14M5 12h14", minus: "M5 12h14", ask: "M9 9a3 3 0 1 1 4.2 2.7c-.8.4-1.2 1-1.2 1.8M12 17.4v.1" };
  function icon(name) {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", ICON[name]);
    s.append(p);
    return s;
  }
  /** h("div.cls", {onclick, …}, дети). Текст только через textContent, чужой HTML не вставляется. */
  function h(tag, props, ...kids) {
    const [name, ...cls] = tag.split(".");
    const e = document.createElement(name || "div");
    if (cls.length) e.className = cls.join(" ");
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (k in e && k !== "list" && typeof v !== "string") e[k] = v;
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat(3)) if (k !== null && k !== undefined && k !== false) e.append(k);
    return e;
  }
  const img = (src) => (/^https:\/\//.test(src || "") ? h("img", { src, alt: "", referrerpolicy: "no-referrer", loading: "lazy", onerror: (e) => e.target.replaceWith(h("span.no")) }) : h("span.no"));
  const link = (a) => (a.url && /^https:\/\/shikimori\.\w+\//.test(a.url) ? a.url : `https://shikimori.io/animes/${a.id}`);

  class UI {
    constructor(act) {
      this.act = act;
      document.getElementById(HOST_ID)?.remove();
      this.host = document.createElement(HOST_ID);
      this.host.id = HOST_ID;
      this.shadow = this.host.attachShadow({ mode: "closed" });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      this.shadow.adoptedStyleSheets = [sheet];
      this.toasts = h("div.off", { role: "status" });
      this.cardBox = h("div.box.off");
      this.pill = h("button.pill.off", { onclick: () => act.toggle() });
      this.root = h("div.r", null, this.toasts, this.cardBox, this.pill);
      this.shadow.append(this.root);
      // ссылка уже открыта в другой вкладке — переходим туда. С Ctrl, Cmd или Shift всё как обычно
      this.root.addEventListener("click", (e) => {
        const a = e.target.closest?.('a[target="_blank"]');
        if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        act.open(a.href);
      });
      this.root.addEventListener("pointerdown", () => (this.mouse = true));
      // буквы и пробел в поле поиска не должны управлять плеером сайта
      for (const n of ["keydown", "keyup", "keypress"])
        this.root.addEventListener(n, (e) => {
          if (e.key === "Tab") this.mouse = false;
          if (n === "keydown" && this.key(e)) e.preventDefault();
          e.stopPropagation();
        });
    }
    /** Esc закрывает; Enter подтверждает вопрос, а сообщение без вопроса закрывает. true — клавиша пригодилась нам, сайту её не отдаём. */
    key({ key, repeat, isComposing, ctrlKey, altKey, metaKey, shiftKey } = {}) {
      if (repeat || isComposing || ctrlKey || altKey || metaKey || shiftKey || document.fullscreenElement) return false;
      const f = this.shadow.activeElement;
      const toast = !this.toasts.classList.contains("off") && this.pending;
      const card = !this.cardBox.classList.contains("off");
      if (key === "Escape") {
        if (this.listOpen()) return false; // сначала закроется сам список
        if (toast) this.dismiss();
        else if (card) this.act.close();
        else return false;
        return true;
      }
      if (key !== "Enter") return false;
      if (f?.localName === "input") {
        // пока идёт поиск, на экране ещё старый список: выбирать из него нельзя
        if (!this.act.searching()) this.cardBox.querySelector(".list .it")?.click();
        return true;
      }
      // Enter на нашей кнопке нажимает её сам. Но если кнопку нажали мышью, Enter относится к сообщению: иначе «+1» сработает второй раз
      if (f && f.dataset.f !== "card" && !(toast && this.mouse)) return false;
      if (!toast || this.listOpen()) return false;
      const yes = this.toasts.querySelector(".main");
      if (yes) yes.click();
      else this.dismiss();
      return true;
    }
    dismiss() {
      const t = this.pending;
      this.pending = null;
      this.showToast();
      t?.acts?.find((a) => a.no)?.run?.();
    }
    /** Убрать сообщение без ответа. */
    drop() {
      this.pending = null;
      this.showToast();
    }
    mount() {
      if (!this.host.isConnected) document.documentElement.append(this.host);
    }
    remove() {
      this.host.remove();
    }
    /** Не вставать поверх видео: справа, слева, а если занято везде — спрятать кнопку. */
    place(videos) {
      const r = this.pill.classList.contains("off") ? { width: 150, height: 48 } : this.pill.getBoundingClientRect();
      const hit = (x) => videos.some((v) => v.bottom > innerHeight - 16 - r.height && v.top < innerHeight - 16 && v.right > x && v.left < x + r.width);
      const right = hit(innerWidth - 16 - r.width);
      const left = hit(16);
      this.root.dataset.side = right && !left ? "left" : "right";
      this.pill.style.visibility = right && left && this.cardBox.classList.contains("off") ? "hidden" : "";
    }
    setPill(v) {
      this.pill.classList.toggle("off", !v);
      if (!v) return;
      this.mount();
      this.pill.classList.toggle("q", !!v.ask);
      this.pill.replaceChildren(h("i", null, icon(v.ask ? "ask" : v.play ? "play" : "check")), v.text);
      this.pill.setAttribute("aria-label", `Шикимори: ${v.text}. Открыть карточку`);
    }
    listOpen() {
      try {
        return !!this.cardBox.querySelector("select:open");
      } catch {
        return false; // старый Chrome без :open
      }
    }
    /** Перерисовать карточку, не теряя фокус, прокрутку и введённый текст. */
    setCard(node) {
      // раскрытый список не трогаем: перерисуем, когда закроется
      clearInterval(this.later);
      if (node && this.listOpen()) {
        this.later = setInterval(() => !this.listOpen() && this.setCard(node), 120);
        return;
      }
      const f = this.shadow.activeElement;
      const inside = !!f && this.cardBox.contains(f);
      const key = f?.dataset?.f;
      const caret = f?.localName === "input" ? [f.selectionStart, f.selectionEnd] : null;
      const pos = [...this.cardBox.querySelectorAll("[data-scroll]")].map((e) => [e.dataset.scroll, e.scrollTop]);
      this.pill.style.display = node ? "none" : "";
      const was = !this.cardBox.classList.contains("off");
      this.cardBox.classList.toggle("off", !node);
      if (node && !was) this.back = f || document.activeElement;
      const keys = inside && f.matches(":focus-visible");
      this.cardBox.replaceChildren(...(node ? [node] : []));
      if (!node) {
        // закрыли с клавиатуры — вернуться туда, откуда открывали
        if (keys && was) (this.back?.isConnected && this.back !== document.body ? this.back : this.pill).focus({ preventScroll: true });
        return;
      }
      this.mount();
      if (was) node.style.animation = "none";
      for (const [k, y] of pos) {
        const e = this.cardBox.querySelector(`[data-scroll="${k}"]`);
        if (e) e.scrollTop = y;
      }
      const to = key && this.cardBox.querySelector(`[data-f="${key}"]`);
      if (to) {
        to.focus({ preventScroll: true });
        if (caret && to.localName === "input") to.setSelectionRange(...caret);
      } else if (!was || inside) node.focus({ preventScroll: true });
    }

    /** Открыли вкладку — поднять её к верху карточки, чтобы содержимое было видно сразу. */
    showTab() {
      const t = this.cardBox.querySelector(".body .tabs");
      if (!t) return;
      // в низком окне прокручивается вся карточка, а не её середина
      const body = t.closest(".body");
      const b = getComputedStyle(body).overflowY === "visible" ? body.closest(".card") : body;
      b.scrollTo({ top: t.getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop - 4, behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
    }

    // ---------- сообщения ----------
    /** t: {text, acts:[{label, run, main}], ms}. ms=0 — ждать ответа. */
    toast(t) {
      this.pending = t;
      this.showToast();
    }
    showToast() {
      this.pause?.();
      const t = this.pending;
      this.toasts.classList.toggle("off", !t);
      if (!t) return this.toasts.replaceChildren();
      // в полном экране и на скрытой вкладке не показываем и время не тратим
      if (document.fullscreenElement || document.hidden) return this.toasts.classList.add("off");
      this.mount();
      const done = () => {
        if (this.pending === t) this.pending = null;
        this.showToast();
      };
      const strip = t.ms ? h("div.time") : null;
      // остаток живёт в самом сообщении: навели мышь или ушли с вкладки — время стоит, вернулись — идёт с того же места
      t.left ??= t.ms;
      let since = 0;
      const pause = (this.pause = () => {
        if (!since) return;
        clearTimeout(this.timer);
        this.time.pause();
        t.left = Math.max(0, t.left - (performance.now() - since));
        since = 0;
      });
      const run = () => {
        if (!t.ms || since || this.pending !== t) return;
        since = performance.now();
        this.time.currentTime = t.ms - t.left;
        this.time.play();
        this.timer = setTimeout(done, t.left);
      };
      const box = h(
        "div.toast",
        { onmouseenter: pause, onmouseleave: run },
        h("div.row", null, h("p", null, t.text), h("div.acts", null, ...(t.acts || []).map((a) => h(a.main ? "button.main" : "button", { "data-k": a.main ? "Enter" : a.no ? "Esc" : null, onclick: () => (done(), a.run?.()) }, a.label)))),
        // где есть «Нет» или «Закрыть», крестик лишний
        t.acts?.some((a) => a.no) ? null : h("button.x", { "aria-label": "Закрыть сообщение", title: "Закрыть (Enter или Esc)", onclick: () => this.dismiss() }, icon("x")),
        strip
      );
      this.toasts.replaceChildren(box);
      if (t.ms) this.time = strip.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(0)" }], { duration: t.ms, fill: "both" });
      run();
    }

    // ---------- карточка ----------
    shell(kids, label) {
      return h("div.card", { role: "dialog", "aria-label": label, tabindex: "-1", "data-f": "card", "data-scroll": "card" }, kids);
    }
    closeBtn() {
      return h("button.x", { "aria-label": "Закрыть", "data-f": "x", onclick: () => this.act.close() }, icon("x"));
    }
    row(a, side, { now = false, pick } = {}) {
      const sub = [KIND[a.kind], a.airedOn?.year, a.kind !== "movie" && a.episodes ? eps(a.episodes) : ""].filter(Boolean).join(", ");
      const text = h("div", null, h("b", null, title(a)), h("span.mut", null, sub));
      if (pick) return h("button.it", { onclick: pick }, img(a.poster), text, h("span"));
      return h(now ? "div.it.now" : "div.it", null, img(a.poster), h("a.t", { href: link(a), target: "_blank", rel: "noopener noreferrer" }, text), side || h("span"));
    }
    askCard(s) {
      const list = s.results || s.list || [];
      return this.shell(
        h(
          "div.body.rel",
          { "data-scroll": "body" },
          this.closeBtn(),
          h("h2", { style: "margin:0 40px 0 0;font-size:20px" }, s.manual ? "Найти аниме" : "Это оно?"),
          s.over ? h("div.mut", null, s.over) : null,
          h("input", { type: "search", "data-f": "q", placeholder: "Название на любом языке", "aria-label": "Название аниме", value: s.q ?? "", oninput: (e) => this.act.query(e.target.value) }),
          s.searching ? h("div.mut", null, "Ищу…") : null,
          s.error ? h("div.err", null, s.error) : null,
          list.length ? h("div.list", null, list.map((a) => this.row(a, null, { pick: () => this.act.choose(a) }))) : !s.searching && (s.q || s.manual) ? h("div.mut", null, s.q ? "Ничего не нашлось. Попробуйте оригинальное название." : "Введите название.") : null,
          h("div.foot", null, s.anime ? h("button", { onclick: () => this.act.back() }, "Назад") : null, h("button", { onclick: () => this.act.notAnime() }, "Это не аниме, не спрашивать"))
        ),
        "Выбор аниме"
      );
    }
    mainCard(s) {
      const a = s.anime;
      const r = s.rate;
      const total = a.episodes || 0;
      const n = s.draft ?? r?.episodes ?? 0;
      const aired = a.status === "ongoing" ? a.episodesAired || 0 : a.status === "anons" ? 0 : total;
      const head = h(
        "div.head.rel",
        null,
        img(a.poster),
        h(
          "div",
          null,
          h("h2", null, title(a)),
          h("div.mut", null, [KIND[a.kind], seasonName(a.airedOn), a.duration ? `${a.duration} мин` : ""].filter(Boolean).join(", ")),
          a.score ? h("div.mut", null, `Оценка ${score(a.score)}`) : null,
          s.shiki ? null : h("a", { href: link(a), target: "_blank", rel: "noopener noreferrer", style: "display:inline-block;padding:8px 0" }, "Открыть на Шикимори")
        ),
        this.closeBtn()
      );
      const strip =
        total > 1 && total <= 30
          ? h("div.eps", { "aria-hidden": "true" }, Array.from({ length: total }, (_, i) => h(i < n ? "i.on" : i < aired && a.status === "ongoing" ? "i.out" : "i")))
          : total > 30
            ? h("div.bar", { "aria-hidden": "true" }, h("i", { style: `width:${(100 * n) / total}%` }))
            : null;
      const next = a.status === "ongoing" ? [aired ? `Вышло ${eps(aired)}.` : "", a.nextEpisodeAt && when(a.nextEpisodeAt) ? `Следующая выйдет ${when(a.nextEpisodeAt)} в Японии.` : ""].filter(Boolean).join(" ") : a.status === "anons" ? `Ещё не вышло${a.airedOn?.year ? `, ожидается ${seasonName(a.airedOn)}` : ""}.` : "";

      let body;
      if (!s.authed)
        body = [
          h("div.line", null, "Войдите в Шикимори, и серии будут отмечаться сами. Вход в окошке расширения: значок «Шики рядом» справа от адреса сайта."),
          next && h("div.mut", null, next),
        ];
      else {
        const opts = Object.entries(STATUS).filter(([k]) => k !== "rewatching" || r?.status === "rewatching" || r?.status === "completed");
        body = [
          s.finale ? this.finale(s) : null,
          h(
            "div.cnt",
            null,
            h("button", { "aria-label": "Убрать серию", "data-f": "dec", disabled: n <= 0, onclick: () => this.act.count(n - 1) }, icon("minus")),
            h("div", { "aria-live": "polite" }, h("b", null, total ? `${n} из ${total}` : eps(n)), h("span.mut", null, r?.pending ? "Отправлю, когда Шикимори ответит" : r ? STATUS[r.status] + (r.rewatches ? `, просмотров: ${r.rewatches + 1}` : "") : "Нет в вашем списке")),
            h("button", { "aria-label": "Отметить серию", "data-f": "inc", disabled: !!total && n >= total, onclick: () => this.act.count(n + 1) }, icon("plus"))
          ),
          strip,
          next && h("div.mut", null, next),
          s.now ? h("div.line", null, s.now) : null,
          h(
            "div.two",
            null,
            h("label", null, "Статус", h("span.sel", null, h("select", { "data-f": "st", onchange: (e) => this.act.status(e.target.value) }, r ? null : h("option", { value: "", selected: true }, "Не в списке"), opts.map(([k, t]) => h("option", { value: k, selected: r?.status === k }, k === "rewatching" && r?.status === "completed" ? "Смотрю заново" : t))))),
            h("label", null, "Моя оценка", h("span.sel", null, h("select", { "data-f": "sc", onchange: (e) => this.act.score(+e.target.value) }, h("option", { value: "0" }, "Нет"), Array.from({ length: 10 }, (_, i) => h("option", { value: String(10 - i), selected: r?.score === 10 - i }, `${10 - i}, ${SCORES[10 - i].toLowerCase()}`)))))
          ),
        ];
      }
      const TABS = [["where", "Смотреть"], ["order", "Порядок"], ["similar", "Похожее"], ["about", "Описание"]];
      return this.shell(
        [
          head,
          h(
            "div.body",
            { "data-scroll": "body" },
            s.error ? h("div.err", { role: "alert" }, s.error) : null,
            body,
            h("div.tabs", { role: "tablist" }, TABS.map(([k, t]) => h("button", { role: "tab", "data-f": "t-" + k, "aria-selected": String(s.tab === k), onclick: () => this.act.tab(k) }, t))),
            s.tab ? this.pane(s) : null,
            h("div.foot", null, s.shiki ? null : h("button", { onclick: () => this.act.change() }, "Это другое аниме"), h("button", { onclick: () => this.act.hideSite() }, "Не показывать на этом сайте"))
          ),
        ],
        title(a)
      );
    }
    where(w) {
      const cap = (t) => t[0].toUpperCase() + t.slice(1);
      const rows = [...w.rows];
      const i = w.last ? rows.findIndex((x) => x.host === w.last.h || w.last.h.endsWith("." + x.host)) : -1;
      const mine = w.last && /^https?:/.test(w.last.u) ? { ...(i >= 0 ? rows.splice(i, 1)[0] : { name: w.last.h, kinds: [] }), url: w.last.n || w.last.u, mine: true } : null;
      if (mine) rows.unshift(mine);
      return h(
        "div.list",
        null,
        rows.map((x) => h("a.it.site", { href: x.url, target: "_blank", rel: "noopener noreferrer", "data-f": "w-" + x.name }, h("div", null, h("b", null, x.name), h("span.mut", null, [cap((x.kinds || []).join(" и ") || " ").trim(), x.eps > 1 ? eps(x.eps) : ""].filter(Boolean).join(", ")), x.mine ? h("span.tag", { style: "display:block;text-align:start;max-width:none" }, "Здесь вы смотрели") : null), h("span.go", null, "Открыть"))),
        w.left ? h("div.mut", { style: "padding:8px 6px" }, `Ищу ещё на ${w.left} ${C.plural(w.left, "сайте", "сайтах", "сайтах")}…`) : !rows.length ? h("div.mut", null, "На известных мне сайтах не нашлось.") : null,
        !w.left && w.failed.length ? h("div.mut", { style: "padding:8px 6px" }, `Не ответили: ${w.failed.join(", ")}`) : null
      );
    }
    pane(s) {
      if (s.tab === "about") {
        const a = s.anime;
        return h("div.about", null, [a.genres?.map((g) => g.russian).join(", "), a.studios?.length ? `Студия ${a.studios.map((x) => x.name).join(", ")}` : "", "", a.about || "Описания на Шикимори пока нет."].join("\n").trim());
      }
      const l = s.lists?.[s.tab];
      if (l?.error) return h("div.err", null, l.error);
      if (!l) return h("div.mut", null, "Загружаю…");
      if (s.tab === "where") return this.where(l);
      if (!l.length) return h("div.mut", null, s.tab === "order" ? "Продолжений и связанных фильмов нет." : "На Шикимори похожих пока не добавили.");
      return h(
        "div.list",
        null,
        l.map((x) =>
          this.row(
            x,
            x.rate
              ? h("span.tag", null, x.rate.status === "completed" ? "Просмотрено" : x.rate.episodes && x.episodes ? `${x.rate.episodes} из ${x.episodes}` : STATUS[x.rate.status])
              : s.authed && x.id !== s.anime.id
                ? h("button", { "data-f": "p-" + x.id, "aria-label": `В планы: ${title(x)}`, onclick: () => this.act.plan(x) }, "В планы")
                : null,
            { now: x.id === s.anime.id }
          )
        )
      );
    }
    finale(s) {
      const nx = s.nextSeason;
      return h(
        "div.fin",
        null,
        h("b", null, "Досмотрено. Как вам?"),
        h("div.rate", { role: "group", "aria-label": "Оценка" }, Array.from({ length: 10 }, (_, i) => h("button", { "aria-pressed": String(s.rate?.score === i + 1), "aria-label": `${i + 1}, ${SCORES[i + 1]}`, "data-f": "r" + i, onclick: () => this.act.score(i + 1) }, String(i + 1)))),
        nx ? h("div", null, `Дальше по порядку: ${title(nx)}`, nx.airedOn?.year ? h("span.mut", null, `, ${nx.airedOn.year}`) : null, " ", nx.rate ? h("span.tag", null, STATUS[nx.rate.status]) : h("button", { style: "margin-top:8px", onclick: () => this.act.plan(nx) }, "В планы")) : null
      );
    }
  }
  globalThis.ShikiUI = { UI, title, eps, STATUS };
})();
