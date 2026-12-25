import test from "node:test";
import assert from "node:assert/strict";
import "../core.js";
const C = globalThis.ShikiCore;
const eq = assert.equal;

test("подменённые буквы", () => {
  eq(C.fixLetters("Boлшeбник лeдянoгo клинкa пpaвит миpoм"), "Волшебник ледяного клинка правит миром");
  eq(C.fixLetters("Нуоukеn nо Маjutsushi gа Sеkаi wо Subеru II"), "Hyouken no Majutsushi ga Sekai wo Suberu II");
  eq(C.fixLetters("Изгнaнный peинкapниpoвaнный тяжёлый pыцapь"), "Изгнанный реинкарнированный тяжёлый рыцарь");
  eq(C.fixLetters("Тsuihоu sаrеtа Теnsеi"), "Tsuihou sareta Tensei");
  eq(C.fixLetters("Провожающая Frieren"), "Провожающая Frieren");
});
test("очистка названий", () => {
  eq(C.cleanTitle("Ледяная стена (2 сезон) [13 из 13]"), "Ледяная стена (2 сезон)");
  eq(C.cleanTitle("Смотреть Провожающая в последний путь Фрирен 1 сезон 3 серия на Jut.su"), "Провожающая в последний путь Фрирен 1 сезон на Jut.su");
  eq(C.cleanTitle("«Первый порядок 2» (2 сезон) аниме смотреть онлайн"), "Первый порядок 2 (2 сезон)");
  eq(C.cleanTitle("Смотреть аниме Koori no Jouheki 2nd Season онлайн."), "Koori no Jouheki 2nd Season");
});
test("разделение заголовка вкладки", () => {
  assert.deepEqual(C.splitTitles("Псайрен / Psyren — смотреть онлайн | AniLiberty", "aniliberty.top"), ["Псайрен", "Psyren"]);
  assert.deepEqual(C.splitTitles("Смотреть Ван Пис 1000 серия на Jut.su", "jut.su"), ["Ван Пис"]);
  assert.deepEqual(C.splitTitles("Ледяная стена 2 сезон все серии смотреть онлайн бесплатно на AniDUB Online", "online.anidub.com").map(C.normTitle), ["ледяная стена 2"].map((x) => x));
});
test("палка внутри названия", () => {
  assert.deepEqual(C.splitTitles("Ванпанчмен 3 | Часть 2 — смотреть аниме онлайн бесплатно на YummyAnime | Ями Аниме", "old.yummyani.me").map(C.normTitle)[0], "ванпанчмен 3 часть2");
});
test("единый вид", () => {
  for (const s of ["Ледяная стена (2 сезон)", "Ледяная стена 2", "Ледяная стена Сезон 2", "Ледяная стена (второй сезон)", "Ледяная стена 2 сезон [13 из 13]"]) eq(C.normTitle(s), "ледяная стена 2", s);
  for (const s of ["Koori no Jouheki 2nd Season", "Koori no Jouheki II", "Koori no Jouheki Season 2", "Koori no Jouheki S2"]) eq(C.normTitle(s), "koori no jouheki 2", s);
  eq(C.normTitle("Фрирен 1 сезон"), "фрирен");
  eq(C.normTitle("Ванпанчмен 3. Часть 2"), C.normTitle("Ванпанчмен 3 сезон 2 часть"));
  eq(C.normTitle("Ван-Пис"), C.normTitle("Ван Пис"));
});
test("номер сезона", () => {
  eq(C.seasonOf("Ледяная стена (2 сезон)"), 2);
  eq(C.seasonOf("Koori no Jouheki 2nd Season"), 2);
  eq(C.seasonOf("Третий сезон"), 3);
  eq(C.seasonOf("Псайрен"), null);
});
const A = (id, russian, name, kind = "tv", year, synonyms = []) => ({ id, russian, name, kind, synonyms, airedOn: { year } });
test("выбор нужного аниме", () => {
  const aot = [A("38524", "Атака титанов 3. Часть 2", "Shingeki no Kyojin Season 3 Part 2"), A("25777", "Атака титанов 2", "Shingeki no Kyojin Season 2"), A("16498", "Атака титанов", "Shingeki no Kyojin")];
  let r = C.choose(aot, { titles: ["Атака титанов 2 сезон"] });
  eq(r.verdict, "sure"); eq(r.list[0].anime.id, "25777");
  r = C.choose(aot, { titles: ["Атака титанов"] });
  eq(r.verdict, "sure"); eq(r.list[0].anime.id, "16498");
  const op = [A("50696", "Ван-Пис: План помощи Луффи!", "One Piece: Barto", "tv_special"), A("57557", "Ван-Пис", "The One Piece", "ona", 2027), A("21", "Ван-Пис", "One Piece", "tv", 1999)];
  r = C.choose(op, { titles: ["Ван Пис"] });
  eq(r.list[0].anime.id, "21");
  r = C.choose([A("1", "Анимация!", "Animation")], { titles: ["Бродяга (Фан-анимация)"] });
  eq(r.verdict, "none");
  r = C.choose([A("2", "Туалетный мальчик Ханако 2. Часть 2", "Hanako")], { titles: ["Хантер х Хантер 2"] });
  eq(r.verdict, "none");
  // одинаковые названия без года: не угадываем
  eq(C.choose([A("a", "Фрукт", "X", "tv", 2001), A("b", "Фрукт", "Y", "tv", 2019)], { titles: ["Фрукт"] }).verdict, "ask");
  r = C.choose([A("a", "Фрукт", "X", "tv", 2001), A("b", "Фрукт", "Y", "tv", 2019)], { titles: ["Фрукт"] });
  assert.ok(r.list.length === 2);
  r = C.choose([A("a", "Корзинка фруктов", "X", "tv", 2001), A("b", "Корзинка фруктов", "Y", "tv", 2019)], { titles: ["Корзинка фруктов"], year: 2019 });
  eq(r.list[0].anime.id, "b"); eq(r.verdict, "sure");
});
test("номер серии на кнопке", () => {
  for (const [s, n] of [["1 серия", 1], ["Серия 12", 12], ["3", 3], ["12-я серия", 12], ["Эпизод 4", 4], ["5. Псай", 5], ["1-12", null], ["12 из 12", null], ["PV1", null], ["Тизер", null], ["7.5", null], ["0", null], ["1080p", null], ["24 мин", null], ["Наш плеер", null], ["2026", 2026]]) eq(C.labelEpisode(s), n, s);
});
test("номер серии в заголовке", () => {
  for (const [s, n] of [["Псайрен — 3 серия: Псай | AniLiberty", 3], ["Смотреть Провожающая в последний путь Фрирен 1 сезон 3 серия на Jut.su", 3], ["Ван Пис 1000 серия", 1000], ["X [1-12 из 12] — смотреть", null], ["X 1-12 серия", null], ["Ледяная стена 2 сезон все серии", null], ["Серия 5 сезон 2", 5], ["X 12 серия из 24", 12], ["Эпизод Саванакло", null], ["Кухня 3 серии", 3]]) eq(C.titleEpisode(s), n, s);
});
test("номер серии в адресе", () => {
  const u = (s) => C.urlEpisode("https://x.ru" + s);
  assert.deepEqual(u("/sousou-no-frieren/season-1/episode-3.html"), { ep: 3, season: 1 });
  assert.deepEqual(u("/catalog/koori-2nd-season-43999/2-seriya-387100"), { ep: 2, season: null });
  assert.deepEqual(u("/5826-pervyj-porjadok-2/episode/3/seriya-onlayn.html"), { ep: 3, season: null });
  eq(u("/tv-serialy/5633-ledyanaya-stena-2-sezon.html"), null);
  eq(u("/anime/video/episode/a30b494e-6ac7-455d"), null);
  eq(u("/anime/video/episode/2ebd371-18eb-4ad7"), null);
});
test("куски адреса плеера", () => {
  assert.ok(C.srcTokens("https://fsst.online/embed/1049953/").includes("1049953"));
  assert.ok(C.srcTokens("https://vkvideo.ru/video_ext.php?oid=-241337656&id=456239386&hash=1ced8cccc9f9abbd&hd=3").includes("456239386"));
  assert.ok(C.srcTokens("https://ebd.cda.pl/620x395/32267799b7").includes("32267799b7"));
  assert.ok(!C.srcTokens("https://ebd.cda.pl/620x395/32267799b7").includes("620x395"));
});
test("что записать", () => {
  const an = { episodes: 12 };
  assert.deepEqual(C.planMark(an, null, 1), { act: "write", patch: { episodes: 1, status: "watching" } });
  assert.deepEqual(C.planMark(an, { status: "watching", episodes: 4 }, 5), { act: "write", patch: { episodes: 5 } });
  eq(C.planMark(an, { status: "watching", episodes: 5 }, 5).why, "seen");
  eq(C.planMark(an, { status: "watching", episodes: 3 }, 7).act, "gap");
  eq(C.planMark(an, { status: "completed", episodes: 12 }, 3).why, "done");
  eq(C.planMark(an, { status: "watching", episodes: 11 }, 12).patch.status, "completed");
  assert.deepEqual(C.planMark(an, { status: "rewatching", episodes: 11, rewatches: 1 }, 12).patch, { episodes: 12, status: "completed", rewatches: 2 });
  eq(C.planMark(an, null, 13).why, "over");
  assert.deepEqual(C.planMark({ episodes: 0 }, { status: "planned", episodes: 0 }, 1).patch, { episodes: 1, status: "watching" });
});
test("учёт просмотра", () => {
  const w = new C.Watch(1440);
  for (let t = 0; t < 1100; t++) w.tick(t, 1);
  assert.ok(!w.done()); for (let t = 1100; t < 1160; t++) w.tick(t, 1);
  assert.ok(w.done());
  const skip = new C.Watch(1440);
  for (let t = 0; t < 60; t++) skip.tick(t, 1);
  for (let t = 1380; t < 1440; t++) skip.tick(t, 1);
  assert.ok(!skip.done()); assert.ok(!skip.done(1350), "перемотка в титры не считается");
  const ed = new C.Watch(1440);
  for (let t = 90; t < 1310; t++) ed.tick(t, 1); // пропустили заставку
  assert.ok(ed.done(1300));
  const loop = new C.Watch(1440);
  for (let k = 0; k < 10; k++) { loop.last = null; for (let t = 0; t < 200; t++) loop.tick(t, 1); }
  assert.ok(loop.share() < 0.2);
  const fast = new C.Watch(1440);
  for (let t = 0; t < 1400; t += 2) fast.tick(t, 1, 2);
  assert.ok(fast.done());
});
test("длина серии", () => {
  assert.ok(!C.isEpisodeLength(30, 24)); assert.ok(!C.isEpisodeLength(200, 24)); assert.ok(C.isEpisodeLength(1440, 24));
  assert.ok(C.isEpisodeLength(200, 3)); assert.ok(C.isEpisodeLength(1440, 0)); assert.ok(!C.isEpisodeLength(Infinity, 24));
});

test("номер серии, когда число есть и в названии", () => {
  for (const [t, ep] of [["Ванпанчмен 3 серия 5", 5], ["Кайдзю № 8 серия 3", 3], ["Моб Психо 100 серия 3", 3], ["X 12.5 серия", null], ["X — 4.5 серия", null], ["X 1 серия 2 сезон", 1], ["X 5 серия 1080p", 5], ["X 5 серия 25 декабря", 5]]) assert.equal(C.titleEpisode(t), ep, t);
  assert.equal(C.cleanTitle("Кайдзю № 8 серия 3"), "Кайдзю № 8");
  for (const [t, ep] of [["Серии 13-24", null], ["Серия 12.5", null], ["Серия 5", 5]]) assert.equal(C.labelEpisode(t), ep, t);
  assert.equal(C.urlEpisode("https://a.ru/youkoso-no-kyoushitsu-e-2/"), null);
  assert.deepEqual(C.urlEpisode("https://a.ru/x#t:1-s:2-e:5"), { ep: 5, season: 2 });
});
test("сомнительное сходство: спросить, а не решать самим", () => {
  const op = { id: "1", russian: "Ванпанчмен", name: "One Punch Man", kind: "tv", airedOn: { year: 2015 } };
  const v = (l, p) => C.choose(l, p).verdict;
  assert.equal(v([op], { titles: ["Ванпанчмен"], year: 2023 }), "ask"); // игровой сериал с тем же названием
  assert.equal(v([op], { titles: ["Ванпанчмен"], side: "ova" }), "ask");
  assert.equal(v([op, { ...op, id: "2", kind: "movie" }], { titles: ["Ванпанчмен"] }), "ask");
  assert.equal(v([op, { ...op, id: "2", kind: "special" }], { titles: ["Ванпанчмен"] }), "sure");
  assert.equal(C.sameNumbers(op, ["Ванпанчмен 2 сезон"]), false);
  assert.equal(C.sameNumbers(op, ["Ванпанчмен"]), true);
});
