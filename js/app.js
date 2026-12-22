/* 3MLND · лента — план денег карточками.
   Наверху: сколько заработал в этом месяце, щит обязательных платежей по месяцам, «сверху» — что можно взять.
   Потенциал — деньги, которые ещё не точно: отдельной полосой, в расчёт не входят, пока не «в факт».
   Колонки — платёжные окна (по умолчанию 10 и 25). Окно — общий котёл: доходы полосой, траты общим списком.
   Факт-доход отметки не требует: в свою дату он считается пришедшим сам.
   Данные — в localStorage этого браузера. */
(function () {
  'use strict';
  const LS = 'mlnd2.v1', LSUI = 'mlnd2.ui';
  const DAY = 864e5;
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clone = x => JSON.parse(JSON.stringify(x));
  const safeJSON = t => { try { return t ? JSON.parse(t) : null; } catch (e) { return null; } };
  const uid = () => 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const MON = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
  const MS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
  const MN = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

  /* ---------- даты: номер дня от 1970 (UTC) ---------- */
  const dnum = (y, m, d) => Math.floor(Date.UTC(y, m, d) / DAY);
  const parse = s => { const [y, m, d] = String(s).split('-').map(Number); return dnum(y, m - 1, d); };
  const iso = d => new Date(d * DAY).toISOString().slice(0, 10);
  const parts = d => { const x = new Date(d * DAY); return { y: x.getUTCFullYear(), m: x.getUTCMonth(), dd: x.getUTCDate(), wd: x.getUTCDay() }; };
  const dim = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const dShort = d => { const p = parts(d); return p.dd + ' ' + MON[p.m]; };
  const now0 = new Date(), TODAY = dnum(now0.getFullYear(), now0.getMonth(), now0.getDate());

  /* ---------- числа ---------- */
  const fmt = n => Math.round(Math.abs(n)).toLocaleString('ru-RU');
  const sfmt = n => (n < 0 ? '−' : '') + fmt(n);
  function parseAmt(s) {
    let t = String(s == null ? '' : s).toLowerCase().replace(/[\s  ₽]/g, '').replace(',', '.');
    let k = 1; if (/[кk]$/.test(t)) { k = 1000; t = t.slice(0, -1); }
    if (/^[-+*/().\d]+$/.test(t) && /\d/.test(t)) { try { const v = Function('"use strict";return(' + t + ')')(); if (isFinite(v)) return Math.abs(Math.round(v * k)); } catch (e) { /* */ } }
    return NaN;
  }

  /* ---------- данные ---------- */
  function normalize(s) {
    s.settings = Object.assign({ paydays: [10, 25], foodPerDay: 500, fuelPerWeek: 2400, life: false, months: 6 }, s.settings || {});
    // еду и бензин теперь вписываешь сам тратами — авторасчёт выключен (включить можно в настройках)
    if (!s.settings.lifeManual) { s.settings.life = false; s.settings.lifeManual = true; }
    s.items = (s.items || []).filter(x => x && x.id);
    s.goals = s.goals || [];
    s.onHand = s.onHand || { amount: 0, ts: 0 };
    if (!s.pool) { poolMigrate(s); s.pool = true; }
    if (!s.v3) { v3Migrate(s); s.v3 = true; }
    // раньше приход писался полночью по UTC — из-за этого утренняя сверка удваивала доход
    s.items.forEach(x => { if (x.kind === 'inc' && x.done && x.doneTs === parse(x.date) * DAY) x.doneTs = dayTs(parse(x.date)); });
    return s;
  }
  // «жду»-доходы становятся потенциалом; квартира, кредит, связь и зал — обязательными (щит)
  function v3Migrate(s) {
    s.items.forEach(x => {
      if (x.kind === 'inc' && x.wait && !x.done) { x.pot = true; x.wait = null; }
      if (x.kind === 'exp' && !x.goal && /квартир|кредит|связь|(^|[^а-яё])зал([^а-яё]|$)/i.test(x.name || '')) x.must = true;
    });
  }
  // факт-доход в свою дату считается пришедшим сам (✓ не нужна)
  // время прихода — местная полночь этого дня: сверка, сделанная в тот же день, доход уже включает
  function dayTs(d) { const p = parts(d); return new Date(p.y, p.m, p.dd).getTime(); }
  function arriveIn(s) {
    let n = 0;
    s.items.forEach(x => { if (x.kind === 'inc' && !x.done && !x.pot && !x.wait && parse(x.date) <= TODAY) { x.done = true; x.doneTs = Math.max(dayTs(parse(x.date)), x.cts || 0); n++; } });
    return n;
  }
  function arrive() { if (arriveIn(S)) save(); }
  // Переход на «окно = котёл»: привязки к обычным доходам растворяются, к «жду»-доходам остаются.
  // Куски одной траты в одном окне (еда 8 000 + 3 000 + 3 000) склеиваются обратно в одну строку.
  function poolMigrate(s) {
    const inc = {}; s.items.forEach(x => { if (x.kind === 'inc') inc[x.id] = x; });
    const loosed = new Set();
    s.items.forEach(x => { if (x.kind === 'exp' && x.src) { const i = inc[x.src]; if (!i || !(i.wait && !i.done)) { delete x.src; loosed.add(x.id); } } });
    const pd = (s.settings.paydays || [10, 25]).map(Number).sort((p, q) => p - q);
    const wkey = d => { const p = parts(parse(d)), le = pd.filter(q => q <= p.dd); return le.length ? (p.y * 12 + p.m) + '-' + le[le.length - 1] : (p.y * 12 + p.m - 1) + '-' + pd[pd.length - 1]; };
    const groups = {};
    s.items.forEach(x => {
      if (x.kind !== 'exp' || x.done || x.src || !(x.part || loosed.has(x.id))) return;
      const k = (x.part || (x.name || '').trim().toLowerCase()) + '|' + wkey(x.date) + '|' + (x.goal || '');
      (groups[k] = groups[k] || []).push(x);
    });
    const drop = new Set();
    Object.values(groups).forEach(g => { if (g.length < 2) return; g.sort((p, q) => p.date.localeCompare(q.date)); g.slice(1).forEach(y => { g[0].amount += y.amount; if (y.note && !g[0].note) g[0].note = y.note; drop.add(y.id); }); });
    s.items = s.items.filter(x => !drop.has(x.id));
    s.items.forEach(x => { if (x.part && !s.items.some(y => y !== x && y.part === x.part)) delete x.part; });
  }
  let S = normalize(safeJSON(localStorage.getItem(LS)) || clone(window.MLND2_SEED || { items: [] }));
  let UI = Object.assign({ months: S.settings.months || 6 }, safeJSON(localStorage.getItem(LSUI)) || {});
  const save = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) { toast('Не сохранилось: ' + e.message); } };
  const saveUI = () => { try { localStorage.setItem(LSUI, JSON.stringify(UI)); } catch (e) { /* */ } };
  let undo = [], redo = [];
  // метки для синхрона: изменённая карточка (доход, трата, копилка) получает u = время правки, удалённая попадает в S.del
  function stamp(prevStr) {
    const p = JSON.parse(prevStr), now = Date.now(); S.del = S.del || {};
    const strip = x => { const r = Object.assign({}, x); delete r.u; return JSON.stringify(r); };
    ['items', 'goals'].forEach(k => {
      const pm = new Map((p[k] || []).map(x => [x.id, strip(x)])), cur = new Set();
      (S[k] || []).forEach(x => { cur.add(x.id); if (pm.get(x.id) !== strip(x)) { x.u = now; delete S.del[x.id]; } });
      pm.forEach((v, id) => { if (!cur.has(id)) S.del[id] = now; });
    });
    if (JSON.stringify(p.settings) !== JSON.stringify(S.settings)) S.sTs = now;
    if (strip(p.onHand || {}) !== strip(S.onHand)) S.onHand.u = now;
  }
  function mutate(fn, msg) {
    const prev = JSON.stringify(S);
    undo.push(prev); if (undo.length > 200) undo.shift(); redo = [];
    fn(); stamp(prev); save(); render(); if (typeof msg === 'function') msg = msg(); if (msg) toast(msg);
    syncSoon();
  }
  const doUndo = () => { if (!undo.length) return; const prev = JSON.stringify(S); redo.push(prev); S = JSON.parse(undo.pop()); stamp(prev); save(); render(); toast('Отменено'); syncSoon(); };
  const doRedo = () => { if (!redo.length) return; const prev = JSON.stringify(S); undo.push(prev); S = JSON.parse(redo.pop()); stamp(prev); save(); render(); syncSoon(); };
  let toastT;
  function toast(msg, ms, act) {
    const t = $('toast'); t.textContent = msg;
    if (act) { const b = document.createElement('button'); b.textContent = act.t; b.onclick = () => { t.classList.remove('on'); act.f(); }; t.appendChild(b); }
    t.classList.toggle('act', !!act); t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms || 2600);
  }

  const byId = id => S.items.find(x => x.id === id);
  const goalById = id => S.goals.find(g => g.id === id);
  const lifePerDay = () => (S.settings.life ? (+S.settings.foodPerDay || 0) + (+S.settings.fuelPerWeek || 0) / 7 : 0);

  /* ---------- платёжные окна ---------- */
  const paydays = () => [...new Set((S.settings.paydays || [10, 25]).map(Number).filter(d => d >= 1 && d <= 31))].sort((a, b) => a - b);
  function startsBetween(from, to) {
    const out = [], pd = paydays(); let { y, m } = parts(from); m -= 1;
    for (let k = 0; k < 400; k++) {
      const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12;
      for (const p of pd) { const d = dnum(yy, mm, Math.min(p, dim(yy, mm))); if (d <= to) out.push(d); }
      if (dnum(yy, mm, 1) > to) break; m++;
    }
    return [...new Set(out)].sort((a, b) => a - b);
  }
  function windowStart(d) { const s = startsBetween(d - 40, d).filter(x => x <= d); return s[s.length - 1]; }
  function buildCols() {
    const first = windowStart(TODAY), last = TODAY + (UI.months || 6) * 30.5;
    const st = startsBetween(first, last + 31).filter(d => d >= first);
    const cols = [];
    for (let k = 0; k + 1 < st.length && st[k] <= last; k++) cols.push({ k, start: st[k], end: st[k + 1] - 1 });
    return cols;
  }

  /* ---------- расчёт ---------- */
  let C = null;
  function compute() {
    const cols = buildCols(), first = cols[0].start, lastEnd = cols[cols.length - 1].end;
    const colOf = d => { if (d < first) return 0; for (const c of cols) if (d >= c.start && d <= c.end) return c.k; return -1; };
    const incs = {}, deps = {};
    S.items.forEach(x => { if (x.kind === 'inc') incs[x.id] = x; });
    S.items.forEach(x => { if (x.kind === 'exp' && x.src && incs[x.src]) (deps[x.src] = deps[x.src] || []).push(x); });
    Object.values(deps).forEach(a => a.sort((p, q) => p.date.localeCompare(q.date)));
    const isWait = x => x.kind === 'inc' && !x.done && !!(x.pot || x.wait);
    const pending = x => x.kind === 'exp' && !x.done && x.src && incs[x.src] && isWait(incs[x.src]);
    const shown = x => !(x.done && parse(x.date) < first);
    const view = cols.map(c => ({ ...c, incs: [], exps: [], pots: [], life: 0 }));
    S.items.forEach(x => {
      if (!shown(x)) return;
      const k = colOf(parse(x.date)); if (k < 0) return;
      if (x.kind === 'exp') view[k].exps.push(x); else (isWait(x) ? view[k].pots : view[k].incs).push(x);
    });
    // в списке трат: сначала неоплаченные по дате, ждущие денег — в конце, оплаченные — внизу
    const rank = x => (x.done ? 2 : pending(x) ? 1 : 0);
    view.forEach(c => { c.incs.sort((a, b) => a.date.localeCompare(b.date)); c.pots.sort((a, b) => a.date.localeCompare(b.date)); c.exps.sort((a, b) => rank(a) - rank(b) || a.date.localeCompare(b.date)); });
    // на руках: последняя сверка + всё, что отмечено ✓ после неё
    const base = S.onHand.amount + S.items.reduce((s, x) => s + (x.done && (x.doneTs || 0) > S.onHand.ts ? (x.kind === 'inc' ? x.amount : -x.amount) : 0), 0);
    const lpd = lifePerDay();
    const counted = S.items.filter(x => !x.done && !isWait(x) && !pending(x));
    view.forEach(c => {
      const E = c.end;
      c.life = lpd * Math.max(0, E - Math.max(c.start, TODAY) + 1);
      c.bal = base + counted.reduce((s, x) => s + (parse(x.date) <= E ? (x.kind === 'inc' ? x.amount : -x.amount) : 0), 0) - lpd * Math.max(0, E - TODAY + 1);
    });
    // котёл окна: в текущем окне — то, что на руках, плюс точные доходы, которые ещё придут; дальше — точные доходы окна
    view.forEach(c => {
      c.sure = c.incs.filter(x => !x.done).reduce((s, x) => s + x.amount, 0);
      c.potSum = c.pots.reduce((s, x) => s + x.amount, 0);
      c.spend = c.exps.filter(x => !x.done && !pending(x)).reduce((s, x) => s + x.amount, 0);
      c.waitSpend = c.exps.filter(x => pending(x)).reduce((s, x) => s + x.amount, 0);
    });
    view.forEach((c, k) => { c.was = k ? view[k - 1].bal : base; });
    const hole = view.find(c => c.bal < 0);
    const waitSum = S.items.filter(isWait).reduce((s, x) => s + x.amount, 0);
    const partN = {}; S.items.forEach(x => { if (x.part) partN[x.part] = (partN[x.part] || 0) + 1; });
    // поток денег от сегодня (без потенциала): «сверху» — самый низкий остаток впереди, щит — обязательные платятся первыми
    const ev = [];
    S.items.forEach(x => {
      if (x.done || isWait(x) || pending(x)) return;
      const d = Math.max(parse(x.date), TODAY); if (d > lastEnd) return;
      ev.push({ d, inc: x.kind === 'inc', x });
    });
    ev.sort((p, q) => p.d - q.d || q.inc - p.inc);
    let run = base, low = base, lowD = TODAY, pool = base; const cover = {}, mLow = {};
    const mkOf = d => { const p = parts(d); return p.y * 12 + p.m; }, curMk = mkOf(TODAY);
    ev.forEach(e => {
      run += e.inc ? e.x.amount : -e.x.amount; if (run < low) { low = run; lowD = e.d; }
      const em = mkOf(e.d); mLow[em] = Math.min(em in mLow ? mLow[em] : Infinity, run);
      if (e.inc) pool += e.x.amount;
      else if (e.x.must) { const c = Math.max(0, Math.min(e.x.amount, pool)); cover[e.x.id] = c; pool -= c; }
    });
    const shields = [curMk, curMk + 1].map(mk => {
      const rows = S.items.filter(x => x.kind === 'exp' && x.must && !pending(x) && mkOf(parse(x.date)) === mk).sort((p, q) => p.date.localeCompare(q.date))
        .map(x => { const c = x.done ? x.amount : (cover[x.id] || 0); return { x, c, left: x.amount - c }; });
      const total = rows.reduce((s, r) => s + r.x.amount, 0), got = rows.reduce((s, r) => s + r.c, 0);
      return { mk, rows, total, got, pct: total ? got / total : 1, rest: Math.max(0, -(mLow[mk] || 0) - (total - got)), urgent: rows.some(r => r.left > 0 && parse(r.x.date) <= TODAY + 7) };
    });
    const earn = {};
    S.items.forEach(x => { if (x.kind === 'inc' && !isWait(x)) { const k = mkOf(parse(x.date)), e = earn[k] = earn[k] || { all: 0, got: 0 }; e.all += x.amount; if (x.done) e.got += x.amount; } });
    const beyond = S.items.filter(x => !x.done && colOf(parse(x.date)) < 0).length;
    const pots = S.items.filter(isWait).sort((p, q) => p.date.localeCompare(q.date));
    C = { parts: partN, cols: view, colOf, incs, deps, isWait, pending, base, hole, waitSum, first, lastEnd, safe: Math.max(0, low), low, lowD, shields, earn, curMk, mkOf, pots, beyond };
  }

  /* ---------- копилки ---------- */
  function goalStat(g) {
    const due = parse(g.due); let saved = +g.saved0 || 0, plan = 0;
    S.items.forEach(x => { if (x.goal === g.id && x.kind === 'exp' && parse(x.date) <= due) { if (x.done) saved += x.amount; else plan += x.amount; } });
    return { due, saved, plan, short: Math.max(0, g.target - saved - plan) };
  }

  /* ---------- отрисовка ---------- */
  const board = $('board');
  function render() {
    arrive(); compute();
    renderTiles(); renderGoals();
    const out = [];
    C.cols.forEach(c => {
      const now = TODAY >= c.start && TODAY <= c.end;
      const outs = c.exps.filter(x => !x.done);
      out.push(`<section class="col${now ? ' now' : ''}${isShut(c) ? ' shut' : ''}" data-col="${c.k}">
        ${graphHTML(c.k)}
        <header class="ch" data-tog="${c.k}"><span class="cd"><b>${dShort(c.start)}</b> <span>— ${dShort(c.end)}</span>${now ? '<i>сейчас</i>' : ''}</span>
          <span class="cb ${c.bal < 0 ? 'bad' : ''}" title="Остаток к ${dShort(c.end)}">${sfmt(c.bal)}</span><span class="chev" aria-hidden="true">›</span>
          <span class="csum">${c.sure ? `<em class="in">+${fmt(c.sure)}</em>` : ''}${c.spend ? `<em class="out">−${fmt(c.spend)}</em>` : ''}${c.potSum ? `<em class="w">~${fmt(c.potSum)}</em>` : ''}</span></header>`);
      // доходы окна — полосой наверху
      out.push(`<div class="istrip">${c.incs.map(incHTML).join('') + potsHTML(c) || '<div class="noinc">в этом окне доходов нет</div>'}</div>`);
      S.goals.forEach(g => { const d = parse(g.due); if (d >= c.start && d <= c.end) { const st = goalStat(g); out.push(`<div class="buy" title="Покупка из копилки — остаток не трогает">◎ ${esc(g.name)} — ${fmt(g.target)} из копилки${st.short ? ` · не хватит ${fmt(st.short)}` : ' ✓'}</div>`); } });
      // траты окна — общий список, платятся из котла
      // траты свёрнуты в строку — раскрываются по нажатию
      const op = isOpenExp(c), mustSum = c.exps.filter(x => x.must && !x.done).reduce((s, x) => s + x.amount, 0);
      out.push(`<div class="exps${c.exps.length ? '' : ' empty'}${op ? ' open' : ' closed'}" data-exps="${c.k}">${c.exps.length ? `<button class="lh" data-ex="${c.k}" aria-expanded="${op}">Траты, ${outs.length}${mustSum ? `<span class="m" title="Обязательные">⛨ ${fmt(mustSum)}</span>` : ''}${c.waitSpend ? `<span class="w">ждут ${fmt(c.waitSpend)}</span>` : ''}<b>${c.spend ? '−' : ''}${fmt(c.spend)}</b><i class="chev" aria-hidden="true">›</i></button>` : ''}${c.exps.map(expHTML).join('')}</div>`);
      out.push(`<button class="addc" data-a="addc" data-col="${c.k}">＋ в это окно</button>`);
      const pb = c.bal + c.potSum - c.exps.filter(x => C.pending(x) && c.pots.some(p => p.id === x.src)).reduce((s, x) => s + x.amount, 0);
      out.push(`<footer class="cf"><div class="calc"><span>${c.k ? 'Было' : 'На руках'}</span><b>${sfmt(c.was)}</b>
        <span>Придёт</span><b>${c.sure ? '+' : ''}${fmt(c.sure)}</b><span>Траты</span><b>${c.spend ? '−' : ''}${fmt(c.spend)}</b>${c.life ? `<span>Еда и бензин</span><b>−${fmt(c.life)}</b>` : ''}</div>
        <div class="fr"><span>${c.bal < 0 ? 'Не хватит' : 'Останется'}</span><b class="${c.bal < 0 ? 'bad' : 'ok'}">${fmt(Math.abs(c.bal))}</b></div>
        ${c.potSum ? `<div class="sub"><span>${c.pots.length === 1 ? `Если придёт «${esc(c.pots[0].name)}»` : 'Если придёт возможное'}</span><span>${pb < 0 ? 'не хватит' : 'останется'} ${fmt(Math.abs(pb))}</span></div>` : ''}</footer></section>`);
    });
    if (C.beyond) out.push(`<button class="beyond" data-a="far">ещё ${C.beyond} ${plural(C.beyond, 'карточка', 'карточки', 'карточек')} после ${dShort(C.lastEnd)}<br><b>${UI.months < 18 ? 'показать дальше' : 'дальше полутора лет'}</b></button>`);
    board.innerHTML = out.join(''); fresh = null;
    document.querySelector('[data-top=undo]').disabled = !undo.length;
    document.querySelector('[data-top=redo]').disabled = !redo.length;
  }
  const mq = window.matchMedia('(max-width: 700px)');
  const plural = (n, a1, a2, a5) => (n % 10 === 1 && n % 100 !== 11 ? a1 : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? a2 : a5);
  // на телефоне открыты два ближайших окна, остальные свёрнуты в строку с итогом; выбор запоминается
  const isShut = c => { const v = (UI.shut || {})[iso(c.start)]; return v != null ? v : mq.matches && c.k >= 2; };
  const isOpenExp = c => !!(UI.ex || {})[iso(c.start)];
  function toggleExp(k) {
    const c = C.cols[k]; UI.ex = UI.ex || {}; UI.ex[iso(c.start)] = !isOpenExp(c); saveUI();
    const el = board.querySelector(`[data-exps="${k}"]`); if (el) { el.classList.toggle('open', UI.ex[iso(c.start)]); el.classList.toggle('closed', !UI.ex[iso(c.start)]); const b = el.querySelector('.lh'); if (b) b.setAttribute('aria-expanded', UI.ex[iso(c.start)]); }
  }
  function toggleCol(k) {
    const c = C.cols[k]; UI.shut = UI.shut || {}; UI.shut[iso(c.start)] = !isShut(c); saveUI();
    const el = board.querySelector(`[data-col="${k}"]`); if (el) el.classList.toggle('shut', UI.shut[iso(c.start)]);
  }
  function incHTML(x) {
    const d = parse(x.date), deps = (C.deps[x.id] || []).filter(e => !e.done);
    const st = x.done ? dShort(d) : 'придут ' + dShort(d) + ', ' + WD[parts(d).wd];
    return `<div class="card inc${x.done ? ' done' : ''}${x.id === fresh ? ' fresh' : ''}" data-id="${x.id}" tabindex="0" title="${esc((x.cat && x.cat !== x.name ? x.cat + ' · ' : '') + (x.note || ''))}">
      <span class="nm">${x.done ? '✓ ' : ''}${esc(x.name || 'Доход')}</span><b class="amt">+${fmt(x.amount)}</b>
      <span class="meta">${st}${x.note && !x.done ? ' · ' + esc(x.note.split('\n')[0]) : ''}${deps.length ? ` · <span class="dw">ждут: ${deps.map(e => esc(e.name)).join(', ')}</span>` : ''}</span>
    </div>`;
  }
  // потенциал — бледная пунктирная карточка в своём окне, в суммы не входит
  function potHTML(x, i, list) {
    const d = parse(x.date), late = d < TODAY, deps = (C.deps[x.id] || []).filter(e => !e.done);
    return `<div class="card inc potc${late ? ' late' : ''}" data-id="${x.id}" tabindex="0" title="Возможные деньги, пока не считаем. ${esc(x.note || '')}">
      <span class="nm">${list.length === 1 ? 'Возможно: ' : ''}${esc(x.name || 'Доход')}</span><b class="amt">~${fmt(x.amount)}</b>
      <span class="meta">${late ? 'ждал к ' : 'к '}${dShort(d)}${x.note ? ' · ' + esc(x.note.split('\n')[0]) : ''}${deps.length ? ` · <span class="dw">ждут: ${deps.map(e => esc(e.name)).join(', ')}</span>` : ''}</span>
      <span class="btns"><button data-a="fact" title="Деньги точно будут — в план">в факт</button></span>
    </div>`;
  }
  // несколько возможных сворачиваются в одну строку, один виден сразу
  const isOpenPot = c => !!(UI.pt || {})[iso(c.start)];
  function potsHTML(c) {
    const cards = c.pots.map(potHTML).join(''); if (c.pots.length < 2) return cards;
    const op = isOpenPot(c);
    return `<div class="potl-list ${op ? 'open' : 'closed'}"><button class="poth" data-pt="${c.k}" aria-expanded="${op}">Возможно, ${c.pots.length}<b>~${fmt(c.potSum)}</b><i class="chev" aria-hidden="true">›</i></button>${cards}</div>`;
  }
  function togglePot(k, btn) {
    const c = C.cols[k], op = !isOpenPot(c); UI.pt = UI.pt || {}; UI.pt[iso(c.start)] = op; saveUI();
    btn.setAttribute('aria-expanded', op); btn.parentElement.classList.toggle('open', op); btn.parentElement.classList.toggle('closed', !op);
  }
  function expHTML(x) {
    const d = parse(x.date), late = !x.done && d < TODAY, g = x.goal && goalById(x.goal);
    return `<div class="card exp${x.done ? ' done' : ''}${C.pending(x) ? ' pend' : ''}${late ? ' late' : ''}${g ? ' gl' : ''}" data-id="${x.id}" tabindex="0" title="${esc((x.cat && x.cat !== x.name ? x.cat + ' · ' : '') + (x.note || ''))}">
      <button class="ck" data-a="ck" aria-label="Оплачено: ${esc(x.name || 'трата')}" aria-pressed="${!!x.done}">${x.done ? '✓' : ''}</button>
      <span class="nm">${x.must ? '<i class="must" title="Обязательная — в щите месяца">⛨</i>' : ''}${g ? '→ ' : ''}${esc(x.name || 'Трата')}${x.src && C.incs[x.src] ? `<i class="part${C.pending(x) ? ' w' : ''}">${C.pending(x) ? 'ждёт' : 'из'}: ${esc(C.incs[x.src].name)}</i>` : ''}${x.note ? `<small>${esc(x.note.split('\n')[0])}</small>` : ''}</span>
      <span class="dt">${dShort(d)}</span><b>${fmt(x.amount)}</b></div>`;
  }
  let fresh = null, earnAnim = null; const prevPct = {};
  const mkName = mk => MN[((mk % 12) + 12) % 12];
  function renderTiles() {
    const mk = C.curMk, e = C.earn[mk] || { all: 0, got: 0 }, t = [];
    // заработано в этом месяце: всё фактовое с датой в месяце; столбики — соседние месяцы
    const ks = [-3, -2, -1, 0, 1, 2].map(i => mk + i), vals = ks.map(k => (C.earn[k] || {})[k === mk ? 'got' : 'all'] || 0), mx = Math.max(1, ...vals);
    const prevBest = Math.max(0, ...Object.keys(C.earn).filter(k => +k < mk).map(k => C.earn[k].all));
    const seen = UI.earnSeen; let burst = false;
    if (seen && seen.got != null && seen.mk === mk) {
      if (e.got > seen.got) earnAnim = { from: seen.got, to: e.got, t0: performance.now() };
      burst = e.all > seen.v;
    }
    if (!seen || seen.mk !== mk || seen.v !== e.all || seen.got !== e.got) { UI.earnSeen = { mk, v: e.all, got: e.got }; saveUI(); }
    const animOn = earnAnim && earnAnim.to === e.got && performance.now() - earnAnim.t0 < 1100;
    t.push(`<div class="hero"><span class="lbl">${mkName(mk)}, заработано</span><b class="big" id="earnNum">${fmt(animOn ? earnAnim.from : e.got)}</b>
      <small>${e.all - e.got ? `Ещё придёт ${fmt(e.all - e.got)}<span class="will">, будет ${fmt(e.all)}</span> ` : 'Всё, что ждал, пришло '}${prevBest && e.got > prevBest ? '<i class="rec">★ рекорд </i>' : ''}${C.pots.length ? `<i class="potl">Возможно ещё ~${fmt(C.pots.reduce((s, x) => s + x.amount, 0))}</i>` : ''}</small>
      <div class="bars">${ks.map((k, i) => `<i class="${k === mk ? 'cur' : k > mk ? 'fut' : ''}" style="height:${Math.max(4, vals[i] / mx * 100)}%" title="${mkName(k)}: ${fmt(vals[i])}"><em>${MS[((k % 12) + 12) % 12]}</em></i>`).join('')}</div></div>`);
    // щит: обязательные платежи месяца, деньги идут на них первыми
    let closed = null;
    C.shields.forEach((sh, i) => {
      const pct = Math.round(sh.pct * 100), from = prevPct[sh.mk] != null ? Math.round(prevPct[sh.mk] * 100) : pct;
      if (prevPct[sh.mk] != null && prevPct[sh.mk] < 1 && sh.pct >= 1 && sh.total && !sh.rest) closed = sh;
      prevPct[sh.mk] = sh.pct;
      const open = sh.rows.filter(r => r.left > 0);
      t.push(`<div class="shield${sh.pct >= 1 ? ' full' : ''}${sh.urgent ? ' urgent' : ''}${sh.rest ? ' short' : ''}" role="button" tabindex="0" data-act="sh${i}" data-mk="${sh.mk}"><span class="lbl">Обязательное, ${mkName(sh.mk).toLowerCase()}</span>
        <b>${!sh.total ? 'платежей нет' : sh.pct >= 1 ? 'закрыт ✓' : `закрыт на ${pct}%`}</b>
        <div class="sbar"><i style="width:${from}%" data-w="${pct}"></i></div>
        <div class="srows">${sh.rows.map(r => `<span class="${r.left > 0 ? 'open' : 'okk'}">${esc(r.x.name)} ${r.left > 0 ? fmt(r.left) : '✓'}</span>`).join('')}${open.length || sh.rest || !sh.total ? '' : '<span class="okk">можно выдохнуть</span>'}</div>${sh.rest ? `<small class="rest">на остальное −${fmt(sh.rest)}</small>` : ''}</div>`);
    });
    t.push(`<div class="safe${C.safe ? '' : ' zero'}" title="Самый низкий остаток впереди по всему, что вписано: столько можно взять, и ни один платёж не сломается"><span class="lbl">Сверху</span><b>${fmt(C.safe)}</b><small>${C.safe ? 'можно взять, платежи не пострадают' : C.low < 0 ? `к ${dShort(C.lowD)} −${fmt(-C.low)}` : 'всё вписанное уже расписано'}</small></div>`);
    t.push(`<div class="hand" role="button" tabindex="0" data-act="hand"><span class="lbl">На руках</span><b>${sfmt(C.base)}</b><small>${S.onHand.ts ? 'сверка ' + new Date(S.onHand.ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : 'нажми, чтобы ввести'}</small></div>`);
    $('tiles').innerHTML = t.join('');
    requestAnimationFrame(() => requestAnimationFrame(() => document.querySelectorAll('.sbar i[data-w]').forEach(i => { i.style.width = i.dataset.w + '%'; })));
    if (animOn) runEarn();
    if (burst) { const h = $('tiles').querySelector('.hero'); h.classList.add('pop'); coins($('earnNum'), 14); }
    if (closed) setTimeout(() => { coins($('tiles').querySelector(`[data-mk="${closed.mk}"]`), 28); toast(`${mkName(closed.mk)}: обязательное закрыто ✓ Можно выдохнуть.`, 4000); }, 0);
  }
  function runEarn() {
    const step = () => {
      if (!earnAnim) return;
      const p = Math.min(1, (performance.now() - earnAnim.t0) / 1000), k = 1 - Math.pow(1 - p, 3), el = $('earnNum');
      if (el) el.textContent = fmt(earnAnim.from + (earnAnim.to - earnAnim.from) * k);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  // монетки: разлетаются от элемента
  function coins(el, n) {
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = el.getBoundingClientRect();
    for (let i = 0; i < n; i++) {
      const c = document.createElement('i'); c.className = 'coin';
      c.style.left = (r.left + r.width / 2 + (Math.random() - .5) * r.width * .6) + 'px'; c.style.top = (r.top + r.height / 2) + 'px';
      c.style.setProperty('--dx', ((Math.random() - .5) * 220).toFixed(0) + 'px'); c.style.setProperty('--dy', (-40 - Math.random() * 130).toFixed(0) + 'px');
      c.style.setProperty('--r', ((Math.random() - .5) * 540).toFixed(0) + 'deg'); c.style.animationDelay = (Math.random() * 180).toFixed(0) + 'ms';
      document.body.appendChild(c); setTimeout(() => c.remove(), 1500);
    }
  }
  function renderGoals() {
    $('goals').innerHTML = S.goals.map(g => {
      const st = goalStat(g), pS = Math.min(100, st.saved / g.target * 100), pP = Math.min(100 - pS, st.plan / g.target * 100);
      return `<div class="goal" data-goal="${g.id}"><div class="gt"><b>◎ ${esc(g.name)}</b><span>${fmt(g.target)} к ${dShort(st.due)}</span></div>
        <div class="gbar"><i style="width:${pS}%"></i><em style="width:${pP}%"></em></div>
        <div class="gs"><span>отложено ${fmt(st.saved)}${st.plan ? ` · в плане ${fmt(st.plan)}` : ''}</span>${st.short ? `<span class="bad">не хватает ${fmt(st.short)}</span><button data-ga="split" class="primary">разложить</button>` : '<span class="ok">успеваешь ✓</span>'}<button data-ga="edit" title="Изменить">✎</button></div>
        ${g.note ? `<div class="note">${esc(g.note)}</div>` : ''}</div>`;
    }).join('');
  }
  // линия остатка над колонками: точка — остаток к концу окна, к соседям линия идёт до края колонки
  function graphHTML(k) {
    const cs = C.cols, v = cs[k].bal, prev = k ? cs[k - 1].bal : v, next = k + 1 < cs.length ? cs[k + 1].bal : v;
    // шкала сжата логарифмом: видно и ±10 тысяч, и сотни тысяч, одна большая сумма не сплющит линию
    const T = x => Math.sign(x) * Math.log1p(Math.abs(x) / 1000);
    const vals = cs.map(c => T(c.bal)), mx = Math.max(0, ...vals), mn = Math.min(0, ...vals), rng = mx - mn || 1;
    const Y = x => (4 + (mx - T(x)) / rng * 40).toFixed(1); // 0..48 по высоте
    const y0 = Y(0), yl = Y((prev + v) / 2), yc = Y(v), yr = Y((v + next) / 2);
    const neg = v < 0;
    return `<div class="cg${neg ? ' neg' : ''}" role="button" tabindex="0" data-cg="${k}" title="Остаток к ${dShort(cs[k].end)}: ${sfmt(v)} ₽ — нажми, чтобы увидеть, из чего он">
      <svg viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true">
        <path class="area" d="M0 ${y0} L0 ${yl} L50 ${yc} L100 ${yr} L100 ${y0} Z"/>
        <line class="zero" x1="0" x2="100" y1="${y0}" y2="${y0}"/>
        <polyline points="0,${yl} 50,${yc} 100,${yr}"/>
      </svg>
      <i class="dot" style="top:${(yc / 48 * 100).toFixed(1)}%"></i>
      <span class="cgv" style="${+yc > 26 ? 'top:2px' : 'bottom:2px'}">${sfmt(v)}</span>
    </div>`;
  }
  // нажатие на график: из чего сложился остаток окна
  function explainCol(k) {
    const c = C.cols[k], prevBal = k ? C.cols[k - 1].bal : C.base;
    const inn = S.items.filter(x => x.kind === 'inc' && !x.done && !C.isWait(x) && parse(x.date) >= (k ? c.start : -1e9) && parse(x.date) <= c.end);
    const out = S.items.filter(x => x.kind === 'exp' && !x.done && !C.pending(x) && parse(x.date) >= (k ? c.start : -1e9) && parse(x.date) <= c.end);
    const si = inn.reduce((s, x) => s + x.amount, 0), so = out.reduce((s, x) => s + x.amount, 0);
    toast(`${k ? 'Было ' + sfmt(prevBal) : 'На руках ' + sfmt(C.base)} · придёт +${fmt(si)} · уйдёт −${fmt(so)}${c.life ? ' · еда и бензин −' + fmt(c.life) : ''} → к ${dShort(c.end)} останется ${sfmt(c.bal)}`, 7000);
  }

  /* ---------- действия ---------- */
  function shiftDeps(inc, newD) { (C.deps[inc.id] || []).forEach(e => { if (parse(e.date) < newD) e.date = iso(newD); }); }
  function moveIncTo(x, k) {
    const c = C.cols[k], d = parse(x.date);
    if (d >= c.start && d <= c.end) return;
    if (x.done) { toast(`${x.name}: деньги уже пришли, переносить нечего. Ошибся датой — поправь в карточке`, 4000); return; }
    // в текущем окне начало уже прошло: ставим последний день окна, иначе доход сразу считался бы пришедшим
    const nd = c.start > TODAY ? c.start : c.end;
    mutate(() => { x.date = iso(nd); if (nd <= TODAY) x.cts = Date.now(); shiftDeps(x, nd); }, `${x.name}: ${dShort(d)} → ${dShort(nd)}`);
  }
  function linkExp(e, inc) {
    if (e.src === inc.id) return;
    const moved = parse(e.date) < parse(inc.date);
    const sib = e.part && S.items.find(y => y !== e && y.part === e.part && y.src === inc.id && !y.done && !e.done);
    if (sib) { mutate(() => { sib.amount += e.amount; S.items = S.items.filter(y => y !== e); }, `${e.name}: части соединены — ${fmt(sib.amount)} из «${inc.name}»`); return; }
    mutate(() => { e.src = inc.id; if (moved) e.date = inc.date; }, `${e.name} — ждёт «${inc.name}»${moved ? ', сдвинута на ' + dShort(parse(inc.date)) : ''}${C.isWait(inc) ? ': пока не придут, не в плане' : ''}`);
  }
  function looseExp(e, k) {
    const c = C.cols[k], d = parse(e.date), inside = d >= c.start && d <= c.end;
    if (!e.src && inside) return;
    if (e.done && !inside) { toast(`${e.name}: уже оплачено, переносить нечего`, 3000); return; }
    const nd = inside ? d : Math.max(c.start, Math.min(c.end, TODAY > c.start && TODAY <= c.end ? TODAY : c.start));
    mutate(() => { e.src = null; e.date = iso(nd); }, `${e.name} — ${inside ? 'из общего котла окна' : 'на ' + dShort(nd)}`);
  }
  function toggleDone(x) {
    const was = !!x.done;
    mutate(() => { x.done = !was; x.doneTs = was ? 0 : Date.now(); if (!was && x.kind === 'inc') x.wait = null; },
      was ? `${x.name}: снова в плане` : x.kind === 'inc' ? `${x.name}: пришли ✓` + ((C.deps[x.id] || []).length ? ' — можно тратить: ' + C.deps[x.id].map(e => e.name).join(', ') : '') : `${x.name}: оплачено ✓`);
  }

  /* ---------- диалоги ---------- */
  const dlg = $('dlg');
  function modal(title, body, buttons, onOpen) {
    return new Promise(resolve => {
      // отправляет форму (Enter, «Готово» на клавиатуре телефона) только главная кнопка;
      // «Удалить» и «Отмена» — обычные кнопки, их нельзя нажать случайно с клавиатуры
      dlg.innerHTML = `<form method="dialog" class="dlg"><div class="dh">${title}<button type="button" class="x" aria-label="Закрыть">×</button></div><div class="db">${body}</div><div class="df">${buttons.map((b, i) => `<button type="${b.skip ? 'button' : 'submit'}" value="${i}" class="${b.cls || ''}">${b.t}</button>`).join('')}</div></form>`;
      const f = dlg.firstChild; let res = null;
      f.querySelector('.x').onclick = () => dlg.close();
      f.querySelectorAll('.df button[type=button]').forEach(btn => { btn.onclick = () => { res = buttons[+btn.value].v; dlg.close(); }; });
      f.addEventListener('submit', e => { const b = buttons[e.submitter ? +e.submitter.value : -1]; if (!b) return; if (b.check && !b.check(f)) { e.preventDefault(); return; } res = b.read ? b.read(f) : b.v; });
      dlg.onclose = () => resolve(res);
      if (onOpen) onOpen(f);
      dlg.showModal();
    });
  }
  const names = kind => [...new Set(S.items.filter(x => x.kind === kind).map(x => x.name).filter(Boolean))].sort();
  const cats = () => [...new Set(S.items.map(x => x.cat).filter(Boolean))].sort();
  function incOptions(sel, minD) {
    const list = S.items.filter(x => x.kind === 'inc' && parse(x.date) >= C.first && parse(x.date) <= C.lastEnd).sort((a, b) => a.date.localeCompare(b.date));
    return '<option value="">— из общего котла окна —</option>' + list.map(x => `<option value="${x.id}"${x.id === sel ? ' selected' : ''}>${dShort(parse(x.date))} · ${esc(x.name)} ${C.isWait(x) ? '~' : '+'}${fmt(x.amount)}${minD != null && parse(x.date) > minD ? ' (трата сдвинется)' : ''}</option>`).join('');
  }

  // редактор карточки: новая (kind, defaults) или существующая
  async function edit(x, kind, def) {
    const isNew = !x; kind = x ? x.kind : kind; def = def || {};
    const it = x ? clone(x) : { id: uid(), kind, name: '', amount: '', date: iso(def.date != null ? def.date : TODAY), note: '', src: def.src || null, goal: null, cat: '', pot: !!def.pot, must: false };
    const inc = kind === 'inc', ser = x && x.series ? S.items.filter(y => y.series === x.series && y.date > x.date).length : 0;
    const pot = inc && !!(it.pot || (it.wait && !it.done)), day = parts(parse(it.date)).dd;
    const amountF = `<label class="f">Сумма<input name="amount" value="${it.amount === '' ? '' : it.amount}" inputmode="decimal" required placeholder="10000 или 10к"></label>`;
    const dateF = `<label class="f">${inc ? 'Когда придут' : 'Когда платить'}<input name="date" type="date" value="${it.date}" required></label>`;
    const nameF = `<label class="f">${inc ? 'Откуда' : 'Название'}<input name="name" value="${esc(it.name)}" list="dlNames" required placeholder="${inc ? 'Саид — должок' : 'Энергодвижение'}" autocomplete="off"></label>
      <datalist id="dlNames">${names(kind).map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
    const repF = !ser ? `<label class="chk"><input type="checkbox" name="rep"> Повторять по месяцам</label>
      <div class="repbox"><div class="mrow">${MS.map((m, i) => `<label class="mchip"><input type="checkbox" name="m${i}" checked><span>${m}</span></label>`).join('')}<button type="button" class="mall">все / ни одного</button></div>
        <label class="f inl">Какого числа<input name="rday" type="number" min="1" max="31" value="${day}" class="n"></label>
        <p class="hint">Такая же карточка встанет на это число в отмеченные месяцы на год вперёд, начиная с ближайшего.</p></div>`
      : `<label class="chk"><input type="checkbox" name="all"> Сумму, название и число месяца — и для следующих в серии (${ser})</label>`;
    const moreO = `<details class="more"${it.note || it.cat || it.src || it.goal ? ' open' : ''}><summary>Ещё: комментарий, статья${inc ? '' : ', ждёт доход'}</summary><div>`;
    const body = (inc
      ? `<div class="two">${amountF}${dateF}</div>${nameF}
        <label class="chk potk"><input type="checkbox" name="pot"${pot ? ' checked' : ''}> Возможные деньги: ещё не точно, пока не считаем</label>`
      : `${nameF}<div class="two">${amountF}${dateF}</div>
        <label class="chk"><input type="checkbox" name="must"${it.must ? ' checked' : ''}> ⛨ Обязательная — в щит месяца</label>
        ${moreO}<label class="f">Ждёт конкретный доход (обычно не нужно)<select name="src">${incOptions(it.src)}</select></label>
        ${S.goals.length ? `<label class="f">В копилку<select name="goal"><option value="">—</option>${S.goals.map(g => `<option value="${g.id}"${g.id === it.goal ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>` : ''}`) + `
      ${inc ? moreO : ''}<label class="f">Статья<input name="cat" value="${esc(it.cat || '')}" list="dlCats" autocomplete="off" placeholder="${inc ? 'Долги, Темки, Зарплата' : 'Здоровье, Тачка'}"></label>
      <datalist id="dlCats">${cats().map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <label class="f">Комментарий<textarea name="note" rows="2" placeholder="что, кому, детали">${esc(it.note || '')}</textarea></label></div></details>
      ${repF}
      ${x && !inc ? `<label class="chk"><input type="checkbox" name="done"${x.done ? ' checked' : ''}> Оплачено ✓</label>` : ''}`;
    const btns = [];
    if (x) btns.push({ t: 'Удалить', cls: 'danger', skip: true, v: 'del' });
    btns.push({ t: 'Отмена', skip: true, v: null }, {
      t: isNew ? 'Добавить' : 'Сохранить', cls: 'primary',
      check: f => { const ok = parseAmt(f.amount.value) > 0; if (!ok) { f.amount.setCustomValidity('Сумма?'); f.amount.reportValidity(); f.amount.oninput = () => f.amount.setCustomValidity(''); } return ok; },
      read: f => { const r = {}; [...f.elements].forEach(el => { if (el.name) r[el.name] = el.type === 'checkbox' ? el.checked : el.value; }); return r; }
    });
    const title = isNew ? (inc ? (it.pot ? 'Возможный доход' : 'Новый доход') : 'Новая трата') : esc(x.name || '');
    const r = await modal(title, body, btns, f => {
      setTimeout(() => (isNew && !inc ? f.name : f.amount).focus(), 30);
      // число повтора следует за датой, пока его не поменяли руками
      if (f.rday) { let own = false; f.rday.oninput = () => { own = true; }; f.date.onchange = () => { if (!own && f.date.value) f.rday.value = parts(parse(f.date.value)).dd; }; }
      const b = f.querySelector('.mall'); if (b) b.onclick = () => { const cs = [...f.querySelectorAll('.mchip input')], on = !cs.every(c => c.checked); cs.forEach(c => { c.checked = on; }); };
    });
    if (!r) return;
    if (x) x = byId(x.id) || x;
    if (r === 'del') { delItem(x); return; }
    const amount = parseAmt(r.amount), d = parse(r.date);
    let added = 0;
    mutate(() => {
      const tgt = x || it;
      const oldD = x ? parse(x.date) : d;
      Object.assign(tgt, { name: r.name.trim(), amount, date: iso(d), note: r.note.trim(), cat: r.cat.trim() });
      if (inc) {
        const wasPot = x ? C.isWait(x) : true;
        tgt.pot = !!r.pot; tgt.wait = null;
        if (tgt.pot || d > TODAY) { tgt.done = false; tgt.doneTs = 0; }
        if (!tgt.pot && !tgt.done) { tgt.cts = Date.now(); if (wasPot) fresh = tgt.id; }
      } else {
        tgt.src = r.src || null; tgt.goal = r.goal || null; tgt.must = !!r.must;
        const s = tgt.src && byId(tgt.src); if (s && parse(s.date) > d) tgt.date = s.date;
        if (x) { const was = !!x.done; tgt.done = !!r.done; if (tgt.done && !was) tgt.doneTs = Date.now(); if (!tgt.done) tgt.doneTs = 0; }
      }
      if (x && inc && d !== oldD) { compute(); shiftDeps(tgt, d); }
      if (r.all && x && x.series) S.items.forEach(y => { if (y.series === x.series && y.date > x.date) { const p = parts(parse(y.date)); y.amount = amount; y.name = tgt.name; y.must = tgt.must; y.date = iso(dnum(p.y, p.m, Math.min(parts(d).dd, dim(p.y, p.m)))); } });
      if (!x) S.items.push(tgt);
      // повтор: на это число в отмеченные месяцы, на год вперёд
      if (r.rep) {
        const rd = Math.max(1, Math.min(31, +r.rday || parts(d).dd)), p = parts(d);
        tgt.series = tgt.series || 's' + tgt.id;
        const on = [];
        for (let k = 0; k <= 12; k++) {
          const yy = p.y + Math.floor((p.m + k) / 12), mm = (p.m + k) % 12, nd = dnum(yy, mm, Math.min(rd, dim(yy, mm)));
          if (r['m' + mm] && nd >= d && nd < d + 365) on.push(nd);
        }
        if (!x && on.length) tgt.date = iso(on.shift()); // новая карточка — сама первая в серии
        on.filter(nd => nd > parse(tgt.date)).forEach(nd => { S.items.push({ ...clone(tgt), id: uid(), date: iso(nd), src: null, done: false, doneTs: 0 }); added++; });
      }
    }, () => (isNew ? (inc ? (r.pot ? `Возможно ~${fmt(amount)}` : `+${fmt(amount)} — ${r.name.trim()}`) : 'Трата добавлена') : 'Сохранено') + (added ? ` · и ещё ${added} ${plural(added, 'раз', 'раза', 'раз')} по месяцам` : ''));
  }
  async function delItem(x) {
    const later = x.series ? S.items.filter(y => y.series === x.series && y.date > x.date) : [];
    const deps = x.kind === 'inc' ? (C.deps[x.id] || []) : [];
    let all = false;
    if (later.length || deps.length) {
      const r = await modal('Удалить «' + esc(x.name) + '»?', `${deps.length ? `<p>Траты, которые ждут этот доход (${deps.length}), станут обычными тратами окна.</p>` : ''}${later.length ? `<label class="chk"><input type="checkbox" name="all"> И следующие в серии (${later.length})</label>` : ''}`,
        [{ t: 'Отмена', skip: true, v: null }, { t: 'Удалить', cls: 'danger', read: f => ({ all: !!(f.all && f.all.checked) }) }]);
      if (!r) return; all = r.all;
    }
    const kill = new Set([x.id, ...(all ? later.map(y => y.id) : [])]);
    mutate(() => { S.items = S.items.filter(y => !kill.has(y.id)); S.items.forEach(y => { if (kill.has(y.src)) y.src = null; }); });
    toast(`«${x.name}» удалено${kill.size > 1 ? ' (' + kill.size + ')' : ''}`, 6000, { t: 'Вернуть', f: doUndo });
  }
  async function toFact(x) {
    const r = await modal('В факт: ' + esc(x.name), `<p class="hint">Деньги точно будут — заказ оплачен, договорились. С этого момента они в плане.</p><div class="two"><label class="f">Сколько<input name="a" value="${x.amount}" inputmode="decimal" required></label><label class="f">Когда придут<input name="d" type="date" value="${iso(Math.max(TODAY, parse(x.date)))}" required></label></div>`,
      [{ t: 'Отмена', skip: true, v: null }, { t: 'В факт ✓', cls: 'primary', read: f => ({ a: parseAmt(f.a.value), d: parse(f.d.value) }) }], f => setTimeout(() => f.a.select(), 30));
    if (!r || !(r.a > 0)) return;
    x = byId(x.id) || x;
    mutate(() => { x.amount = r.a; x.date = iso(r.d); x.pot = false; x.wait = null; x.cts = Date.now(); fresh = x.id; }, `${x.name} — в факте: +${fmt(r.a)}${r.d > TODAY ? ', придут ' + dShort(r.d) : ''}`);
  }
  async function editHand() {
    const td = S.items.filter(x => x.kind === 'inc' && x.done && parse(x.date) === TODAY);
    const r = await modal('Сколько сейчас на руках', `<label class="f">Карты + наличные<input name="a" value="${Math.round(C.base)}" inputmode="decimal" required></label><p class="hint">Это точка отсчёта: дальше факт-доходы в свою дату и оплаченные ✓ траты сами прибавляются или вычитаются.</p>${td.length ? `<label class="chk"><input type="checkbox" name="inc" checked> Сегодняшние доходы (${td.map(x => esc(x.name) + ' ' + fmt(x.amount)).join(', ')}) уже в этой сумме</label>` : ''}`,
      [{ t: 'Отмена', skip: true, v: null }, { t: 'Сохранить', cls: 'primary', read: f => ({ v: f.a.value, inc: !f.inc || f.inc.checked }) }], f => setTimeout(() => f.a.select(), 30));
    if (!r) return;
    const neg = /^\s*[-−]/.test(r.v), a = parseAmt(r.v.replace(/^\s*[-−]/, ''));
    if (!(a >= 0)) return;
    mutate(() => { const ts = Date.now(); S.onHand = { amount: neg ? -a : a, ts }; S.items.forEach(x => { if (td.some(y => y.id === x.id)) x.doneTs = r.inc ? Math.min(x.doneTs, ts) : ts + 1; }); }, 'На руках: ' + sfmt(neg ? -a : a));
  }
  async function editGoal(g) {
    const r = await modal(g ? 'Копилка «' + esc(g.name) + '»' : 'Новая копилка', `
      <label class="f">На что<input name="n" value="${esc(g ? g.name : '')}" required placeholder="Цветы"></label>
      <div class="two"><label class="f">Сколько нужно<input name="t" value="${g ? g.target : ''}" inputmode="decimal" required placeholder="200000"></label>
      <label class="f">К какой дате<input name="d" type="date" value="${g ? g.due : ''}" required></label></div>
      <label class="f">Уже отложено<input name="s" value="${g && g.saved0 ? g.saved0 : ''}" inputmode="decimal" placeholder="0"></label>
      <label class="f">Комментарий<textarea name="note" rows="2">${esc(g && g.note || '')}</textarea></label>
      <p class="hint">Взносы — траты «→ ${esc(g ? g.name : 'Цветы')}» в окнах. Сама покупка берётся из копилки и остаток не трогает.</p>`,
    [...(g ? [{ t: 'Удалить', cls: 'danger', skip: true, v: 'del' }] : []), { t: 'Отмена', skip: true, v: null }, { t: 'Сохранить', cls: 'primary', read: f => ({ n: f.n.value.trim(), t: parseAmt(f.t.value), d: f.d.value, s: parseAmt(f.s.value) || 0, note: f.note.value.trim() }) }]);
    if (!r) return;
    if (r === 'del') { mutate(() => { S.goals = S.goals.filter(y => y !== g); S.items.forEach(x => { if (x.goal === g.id) x.goal = null; }); }, 'Копилка убрана, взносы остались тратами'); return; }
    if (!(r.t > 0) || !r.d) { toast('Нужны сумма и дата'); return; }
    mutate(() => { const t = g || { id: 'g' + uid() }; Object.assign(t, { name: r.n, target: r.t, due: r.d, saved0: r.s, note: r.note }); if (!g) S.goals.push(t); S.items.forEach(x => { if (x.goal === t.id) x.name = t.name; }); }, g ? 'Копилка сохранена' : 'Копилка добавлена — жми «разложить»');
  }
  async function splitGoal(g) {
    const st = goalStat(g);
    const list = S.items.filter(x => x.kind === 'inc' && !x.done && !C.isWait(x) && parse(x.date) >= TODAY - 1 && parse(x.date) <= st.due).sort((a, b) => a.date.localeCompare(b.date));
    if (!list.length) { toast('До срока нет доходов с точной датой'); return; }
    // по умолчанию — регулярные (зарплаты): название встречается хотя бы дважды или это серия
    const cnt = {}; list.forEach(x => { cnt[x.name] = (cnt[x.name] || 0) + 1; });
    const reg = list.some(x => cnt[x.name] > 1 || x.series), on = list.map(x => !reg || cnt[x.name] > 1 || !!x.series);
    const step = n => Math.ceil(st.short / Math.max(1, n) / 500) * 500;
    const r = await modal('Разложить «' + esc(g.name) + '»', `<p>Не хватает <b>${fmt(st.short)}</b> к ${dShort(st.due)}. С каких доходов откладывать:</p>
      <div class="incs">${list.map((x, k) => `<label class="chk"><input type="checkbox" name="i${k}"${on[k] ? ' checked' : ''}> ${dShort(parse(x.date))} · ${esc(x.name)} ${fmt(x.amount)}</label>`).join('')}</div>
      <label class="f">С каждого<input name="a" value="${step(on.filter(Boolean).length)}" inputmode="decimal" required></label>`,
    [{ t: 'Отмена', skip: true, v: null }, { t: 'Разложить', cls: 'primary', read: f => ({ a: parseAmt(f.a.value), on: list.map((x, k) => f['i' + k].checked) }) }],
    f => f.addEventListener('change', e => { if (e.target.type === 'checkbox') f.a.value = step(list.filter((x, k) => f['i' + k].checked).length); }));
    if (!r || !(r.a > 0)) return;
    const pick = list.filter((x, k) => r.on[k]);
    mutate(() => {
      let left = st.short;
      for (const x of pick) {
        if (left <= 0) break;
        const put = Math.min(r.a, left); left -= put;
        const ex = S.items.find(y => y.goal === g.id && y.date === x.date && !y.done);
        if (ex) ex.amount += put; else S.items.push({ id: uid(), kind: 'exp', name: g.name, cat: 'Копилка', amount: put, date: x.date, src: null, goal: g.id, note: '' });
      }
    }, `«${g.name}»: по ${fmt(r.a)} с ${pick.length} доходов`);
  }
  async function settings() {
    const s = S.settings;
    const r = await modal('Настройки', `
      <label class="f">Дни зарплат (окна ленты)<input name="p" value="${paydays().join(', ')}" placeholder="10, 25"></label>
      <div class="two"><label class="f">Еда в день<input name="food" value="${s.foodPerDay}" inputmode="decimal"></label><label class="f">Бензин в неделю<input name="fuel" value="${s.fuelPerWeek}" inputmode="decimal"></label></div>
      <label class="chk"><input type="checkbox" name="life"${s.life ? ' checked' : ''}> Считать еду и бензин сами по дням</label>`,
    [{ t: 'Отмена', skip: true, v: null }, { t: 'Сохранить', cls: 'primary', read: f => ({ p: f.p.value, food: parseAmt(f.food.value) || 0, fuel: parseAmt(f.fuel.value) || 0, life: f.life.checked }) }]);
    if (!r) return;
    const pd = r.p.split(/[^\d]+/).map(Number).filter(d => d >= 1 && d <= 31);
    mutate(() => { if (pd.length) s.paydays = pd; s.foodPerDay = r.food; s.fuelPerWeek = r.fuel; s.life = r.life; }, 'Настройки сохранены');
  }

  /* ---------- синхрон через твой GitHub ----------
     Файл lenta.enc.json в ветке sync репозитория mlnd-lenta (сайт с этой ветки не собирается).
     Внутри — те же данные, зашифрованные паролем (AES-256-GCM): GitHub видит только шифр.
     На устройстве хранятся ключ доступа GitHub и ключ шифрования (не пароль).
     Склейка по карточкам: у каждой своя метка времени правки, побеждает более свежая. */
  const GH = { repo: 'gbwfgkrcgq-dotcom/mlnd-lenta', branch: 'sync', path: 'lenta.enc.json' };
  const LSSYNC = 'mlnd2.sync', SYNC_SALT = 'mlnd-lenta-sync-v1', SYNC_ITER = 600000;
  const b64e = buf => { let s = ''; new Uint8Array(buf).forEach(c => { s += String.fromCharCode(c); }); return btoa(s); };
  const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  let syncCfg = safeJSON(localStorage.getItem(LSSYNC)), sKey = null, sBusy = false, sAgain = false, sTimer = null, sState = '';
  async function deriveKey(pass, salt) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: SYNC_ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  }
  async function getKey() { if (!sKey) sKey = await crypto.subtle.importKey('raw', b64d(syncCfg.key), 'AES-GCM', false, ['encrypt', 'decrypt']); return sKey; }
  async function encS(obj, key) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key || await getKey(), new TextEncoder().encode(JSON.stringify(obj)));
    return JSON.stringify({ v: 1, iv: b64e(iv), ct: b64e(ct) });
  }
  async function decS(txt, key) {
    const o = JSON.parse(txt);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(o.iv) }, key || await getKey(), b64d(o.ct));
    return JSON.parse(new TextDecoder().decode(pt));
  }
  function ghErr(status) {
    const e = new Error(status === 401 ? 'GitHub не принял ключ доступа (истёк или неверный)' : status === 403 || status === 404 ? 'У ключа нет доступа к mlnd-lenta (нужно Contents: Read and write)' : 'GitHub ответил ' + status);
    e.status = status; return e;
  }
  async function ghGet(token) {
    const r = await fetch(`https://api.github.com/repos/${GH.repo}/contents/${GH.path}?ref=${GH.branch}`, { cache: 'no-store', headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' } });
    if (r.status === 404) {
      // файла ещё нет — или ключ не видит репозиторий: проверяем доступ к самому репозиторию
      const rr = await fetch(`https://api.github.com/repos/${GH.repo}`, { cache: 'no-store', headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' } });
      if (!rr.ok) throw ghErr(rr.status);
      return { sha: null, text: null };
    }
    if (!r.ok) throw ghErr(r.status);
    const j = await r.json();
    return { sha: j.sha, text: atob((j.content || '').replace(/\s/g, '')) };
  }
  async function ghPut(token, text, sha) {
    const r = await fetch(`https://api.github.com/repos/${GH.repo}/contents/${GH.path}`, {
      method: 'PUT', headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'синхрон ' + new Date().toISOString().slice(0, 16), content: btoa(text), branch: GH.branch, ...(sha ? { sha } : {}) })
    });
    if (r.status === 409 || r.status === 422) { const e = new Error('конфликт'); e.conflict = true; throw e; }
    if (!r.ok) throw ghErr(r.status);
  }
  // склейка двух версий: по карточкам побеждает более свежая правка; удаления помнятся
  const seedIds = new Set(((window.MLND2_SEED || {}).items || []).map(x => x.id));
  function merge(loc, rem) {
    const del = Object.assign({}, rem.del || {});
    Object.entries(loc.del || {}).forEach(([k, v]) => { if (!(del[k] >= v)) del[k] = v; });
    const pick = (la, lb) => {
      const m = new Map(); (lb || []).forEach(x => m.set(x.id, x));
      (la || []).forEach(x => { const o = m.get(x.id); if (o ? (x.u || 0) > (o.u || 0) : (x.u || !seedIds.has(x.id))) m.set(x.id, x); });
      return [...m.values()].filter(x => !(del[x.id] >= (x.u || 0)));
    };
    const out = Object.assign({}, rem, loc);
    out.items = pick(loc.items, rem.items); out.goals = pick(loc.goals, rem.goals); out.del = del;
    const hv = s => (s.onHand || {}).u || (s.onHand || {}).ts || 0;
    out.onHand = hv(loc) > hv(rem) ? loc.onHand : rem.onHand || loc.onHand;
    if ((rem.sTs || 0) >= (loc.sTs || 0) && rem.settings) { out.settings = rem.settings; out.sTs = rem.sTs; }
    out.pool = !!(loc.pool || rem.pool); out.v3 = !!(loc.v3 || rem.v3);
    return clone(out);
  }
  const canon = s => JSON.stringify({ i: [...(s.items || [])].sort((p, q) => (p.id < q.id ? -1 : 1)), g: [...(s.goals || [])].sort((p, q) => (p.id < q.id ? -1 : 1)), d: s.del || {}, h: s.onHand, st: s.settings, t: s.sTs || 0 });
  function setSync(st, msg) {
    sState = st;
    const b = document.querySelector('[data-top=sync]'); if (!b) return;
    b.className = 'syncb ' + st;
    b.textContent = { off: '☁ синхрон', ok: '☁ ✓', busy: '☁ …', err: '☁ !', offline: '☁ нет сети' }[st] || '☁';
    b.title = { off: 'Синхрон между устройствами выключен — нажми, чтобы включить', ok: 'Синхронизировано' + (msg ? ': ' + msg : ''), busy: 'Синхронизирую…', err: 'Синхрон не прошёл: ' + (msg || ''), offline: 'Нет сети — отправлю, когда появится' }[st] || '';
  }
  function syncSoon(ms) { if (!syncCfg) return; clearTimeout(sTimer); sTimer = setTimeout(() => { sTimer = null; syncNow(); }, ms || 1500); }
  async function syncNow() {
    if (!syncCfg) return;
    if (sBusy) { sAgain = true; return; }
    if (!navigator.onLine) { setSync('offline'); return; }
    sBusy = true; setSync('busy');
    try {
      for (let tries = 0; ; tries++) {
        const r = await ghGet(syncCfg.token);
        const rem = r.text ? normalize(await decS(r.text)) : null; if (rem) arriveIn(rem);
        const merged = rem ? merge(S, rem) : clone(S);
        if (canon(merged) !== canon(S)) {
          // пока открыт редактор или идёт перетаскивание — не подменяем данные под руками
          if (dlg.open || dg) { sBusy = false; syncSoon(3000); setSync('busy'); return; }
          S = normalize(merged); undo = []; redo = []; save(); render();
        }
        if (rem && canon(merged) === canon(rem)) break;
        try { await ghPut(syncCfg.token, await encS(S), r.sha); break; }
        catch (e) { if (!e.conflict || tries >= 3) throw e; }
      }
      setSync('ok', new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }));
    } catch (e) {
      setSync(navigator.onLine ? 'err' : 'offline', e.name === 'OperationError' ? 'пароль не подходит к данным в облаке' : e.message);
    }
    sBusy = false;
    if (sAgain) { sAgain = false; syncNow(); }
  }
  async function syncSetup() {
    const r = await modal('Синхрон между устройствами', `
      <p>Данные будут лежать в твоём репозитории <b>mlnd-lenta</b> (ветка sync), зашифрованные паролем — GitHub видит только шифр. Включи на каждом устройстве: телефон, комп.</p>
      <label class="f">GitHub-ключ доступа<input name="t" required placeholder="github_pat_…" autocomplete="off" spellcheck="false"></label>
      <p class="hint">Ключ создаётся на GitHub: <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Settings → Developer settings → Fine-grained tokens → Generate</a>. Repository access — Only select repositories → mlnd-lenta. Permissions → Contents → Read and write. Один ключ подойдёт для всех устройств.</p>
      <label class="f">Пароль от приложения<input name="p" type="password" required autocomplete="current-password"></label>
      <p class="hint">Тот же, что на входе. Нужен, чтобы шифровать данные; сам пароль на устройстве не хранится.</p>`,
    [{ t: 'Отмена', skip: true, v: null }, { t: 'Включить', cls: 'primary', read: f => ({ t: f.t.value.trim(), p: f.p.value }) }]);
    if (!r || !r.t || !r.p) return;
    setSync('busy'); toast('Проверяю ключ и пароль…', 8000);
    try {
      // пароль сверяем с зашифрованной копией сайта (если открыт сайт) — чтобы опечатка не уехала в облако
      if (window.MLND_ENC) { const E = window.MLND_ENC; await decS(JSON.stringify({ iv: E.iv, ct: E.ct }), await deriveKey(r.p, b64d(E.salt))); }
      const key = await deriveKey(r.p, new TextEncoder().encode(SYNC_SALT));
      const g = await ghGet(r.t);
      if (g.text) await decS(g.text, key);
      syncCfg = { token: r.t, key: b64e(await crypto.subtle.exportKey('raw', key)) }; sKey = null;
      localStorage.setItem(LSSYNC, JSON.stringify(syncCfg));
      toast(g.text ? 'Синхрон включён — подтягиваю данные с других устройств' : 'Синхрон включён — это устройство первое, отправляю данные');
      syncNow();
    } catch (e) {
      setSync(syncCfg ? 'err' : 'off', e.message);
      toast(e.name === 'OperationError' ? 'Пароль не подходит' : e.message, 6000);
    }
  }
  function syncMenu(x, y) {
    if (!syncCfg) { syncSetup(); return; }
    openMenu([
      { t: '↻ Синхронизировать сейчас', f: syncNow },
      { t: 'Ключ или пароль сменились…', f: syncSetup },
      '-',
      { t: 'Выключить на этом устройстве', cls: 'danger', f: () => { localStorage.removeItem(LSSYNC); syncCfg = null; sKey = null; setSync('off'); toast('Синхрон выключен на этом устройстве. Данные здесь остались.'); } }
    ], x, y);
  }

  /* ---------- меню ---------- */
  const menu = $('menu');
  function openMenu(items, x, y) {
    menu.innerHTML = items.map((it, i) => (it === '-' ? '<hr>' : `<button data-i="${i}" class="${it.cls || ''}">${it.t}</button>`)).join('');
    menu.hidden = false;
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px'; menu.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
    menu.onclick = e => { const b = e.target.closest('button[data-i]'); if (!b) return; menu.hidden = true; items[+b.dataset.i].f(); };
  }
  document.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target)) menu.hidden = true; }, true);
  function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
  function themeMenu(x, y) {
    const T = window.MLND_THEME, m = T.get();
    openMenu([['auto', 'Как в системе'], ['light', 'День'], ['dark', 'Ночь']].map(([k, t]) => ({ t: (k === m ? '✓ ' : '') + t, f: () => T.set(k) })), x, y);
  }
  function moreMenu(x, y) {
    openMenu([
      { t: 'Вперёд на: ' + [2, 3, 6, 12, 18].map(m => (m === UI.months ? `[${m} мес]` : m + ' мес')).join(' · '), f: () => { const o = [2, 3, 6, 12, 18]; UI.months = o[(o.indexOf(UI.months) + 1) % o.length]; saveUI(); render(); } },
      { t: '⚙ Настройки…', f: settings },
      { t: '☁ Синхрон между устройствами…', f: () => syncMenu(x, y) },
      '-',
      { t: '💾 Скачать копию', f: () => download('3MLND-lenta_' + iso(TODAY) + '.json', JSON.stringify(S, null, 1)) },
      { t: '📂 Загрузить копию…', f: () => $('fileIn').click() },
      '-',
      { t: 'Сбросить к исходным данным', cls: 'danger', f: async () => { const ok = await modal('Сбросить?', '<p>Всё, что сделано в этом браузере, заменится исходными данными. Отменить можно через ↶.</p>', [{ t: 'Отмена', skip: true, v: null }, { t: 'Сбросить', cls: 'danger', v: 1 }]); if (ok) mutate(() => { S = normalize(clone(window.MLND2_SEED)); }, 'Сброшено'); } }
    ], x, y);
  }
  $('fileIn').onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    f.text().then(t => { const s = safeJSON(t); if (!s || !Array.isArray(s.items)) { toast('Это не копия ленты'); return; } mutate(() => { S = normalize(s); }, 'Копия загружена'); });
    e.target.value = '';
  };

  /* ---------- клики ---------- */
  document.querySelector('.top').addEventListener('click', e => {
    const b = e.target.closest('[data-top]'), t = e.target.closest('[data-act]');
    if (t) {
      if (t.dataset.act === 'hand') editHand();
      else if (/^sh\d$/.test(t.dataset.act)) {
        // щит: показать окно с первым незакрытым (или первым) обязательным платежом
        const sh = C.shields[+t.dataset.act.slice(2)], row = sh.rows.find(r => r.left > 0) || sh.rows[0]; if (!row) return;
        const k = C.colOf(parse(row.x.date)); if (k < 0) return;
        const c = C.cols[k]; if (!isOpenExp(c)) toggleExp(k);
        const el = board.querySelector(`[data-col="${k}"]`); if (el) { if (el.classList.contains('shut')) toggleCol(k); el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: mq.matches ? 'start' : 'nearest' }); }
        const card = board.querySelector(`.card[data-id="${row.x.id}"]`); if (card) { card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash'); }
      }
      return;
    }
    if (!b) return;
    const a = b.dataset.top;
    if (a === 'inc' || a === 'exp') edit(null, a); else if (a === 'goal') editGoal();
    else if (a === 'undo') doUndo(); else if (a === 'redo') doRedo();
    else if (a === 'today') { board.scrollTo({ left: 0, behavior: 'smooth' }); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    else if (a === 'more') { const r = b.getBoundingClientRect(); moreMenu(r.right - 240, r.bottom + 4); }
    else if (a === 'theme') { const r = b.getBoundingClientRect(); themeMenu(r.left, r.bottom + 4); }
    else if (a === 'sync') { const r = b.getBoundingClientRect(); syncMenu(r.left, r.bottom + 4); }
  });
  $('goals').addEventListener('click', e => {
    const b = e.target.closest('[data-ga]'), gEl = e.target.closest('.goal'); if (!gEl) return;
    const g = S.goals.find(x => x.id === gEl.dataset.goal);
    if (b && b.dataset.ga === 'split') splitGoal(g); else editGoal(g);
  });
  function onCardTap(card, target) {
    const x = byId(card.dataset.id); if (!x) return;
    if (target && target.nodeType !== 1) target = target.parentElement;
    const a = target && target.closest('[data-a]');
    if (a && a.dataset.a === 'ck' && x.kind === 'exp') toggleDone(x);
    else if (a && a.dataset.a === 'fact') toFact(x);
    else edit(x);
  }
  board.addEventListener('click', e => {
    const cg = e.target.closest('[data-cg]'); if (cg) { explainCol(+cg.dataset.cg); return; }
    const pt = e.target.closest('[data-pt]'); if (pt) { togglePot(+pt.dataset.pt, pt); return; }
    const ex = e.target.closest('[data-ex]'); if (ex) { toggleExp(+ex.dataset.ex); return; }
    const tog = e.target.closest('[data-tog]');
    if (tog && mq.matches) { toggleCol(+tog.dataset.tog); return; }
    if (e.target.closest('[data-a=far]')) { UI.months = UI.months < 12 ? 12 : 18; saveUI(); render(); return; }
    const add = e.target.closest('[data-a=addc]');
    if (add) { const c = C.cols[+add.dataset.col]; const r = add.getBoundingClientRect(); openMenu([{ t: '＋ Доход в это окно', f: () => edit(null, 'inc', { date: Math.max(c.start, Math.min(TODAY, c.end)) }) }, { t: '＋ Возможный доход в это окно', f: () => edit(null, 'inc', { pot: true, date: Math.max(c.start, Math.min(TODAY, c.end)) }) }, { t: '＋ Трата в это окно', f: () => edit(null, 'exp', { date: Math.max(c.start, Math.min(TODAY, c.end)) }) }], r.left, r.bottom + 4); }
  });

  /* ---------- перетаскивание: мышью сразу, пальцем — после долгого нажатия ---------- */
  let dg = null;
  board.addEventListener('pointerdown', e => {
    const card = e.target.closest('.card'); if (!card || e.button > 0) return;
    if (e.target.closest('button,[data-a=ck]')) return;
    dg = { card, id: card.dataset.id, x0: e.clientX, y0: e.clientY, touch: e.pointerType !== 'mouse', on: false, timer: null };
    if (dg.touch) { card.classList.add('press'); dg.timer = setTimeout(() => { if (dg) { startDrag(dg.x0, dg.y0); if (navigator.vibrate) navigator.vibrate(15); } }, 380); }
  });
  function startDrag(x, y) {
    dg.on = true; dg.card.classList.remove('press');
    const r = dg.card.getBoundingClientRect();
    const g = dg.card.cloneNode(true); g.classList.add('ghost'); g.style.width = r.width + 'px';
    dg.dx = x - r.left; dg.dy = y - r.top; dg.ghost = g; document.body.appendChild(g);
    dg.card.classList.add('dragging'); document.body.classList.add('dragging', byId(dg.id).kind === 'inc' ? 'drag-inc' : 'drag-exp');
    moveGhost(x, y);
  }
  function moveGhost(x, y) {
    dg.x = x; dg.y = y;
    dg.ghost.style.transform = `translate(${x - dg.dx}px,${y - dg.dy}px) rotate(1.5deg)`;
    document.querySelectorAll('.over').forEach(el => el.classList.remove('over'));
    const t = dropTarget(x, y, dg.id); if (t) t.el.classList.add('over');
    autoScroll();
  }
  function dropTarget(x, y, id) {
    const el = document.elementFromPoint(x, y); if (!el) return null;
    const it = byId(id); if (!it) return null;
    const pot = el.closest('.pot'); if (pot && it.kind === 'exp') return { el: pot, inc: byId(pot.dataset.pot) };
    const col = el.closest('.col'); if (!col) return null;
    if (it.kind === 'exp') {
      const inc = el.closest('.card.inc');
      if (inc && inc.dataset.id !== id) return { el: inc, inc: byId(inc.dataset.id) };
      return { el: el.closest('.exps') || col.querySelector('.exps'), col: +col.dataset.col };
    }
    return { el: col, col: +col.dataset.col };
  }
  let asT = null;
  function autoScroll() {
    cancelAnimationFrame(asT);
    if (!dg || !dg.on) return;
    const br = board.getBoundingClientRect(), m = 60; let sx = 0, sy = 0;
    if (dg.x < br.left + m) sx = -14; else if (dg.x > br.right - m) sx = 14;
    if (dg.y < m) sy = -12; else if (dg.y > innerHeight - m) sy = 12;
    if (sx || sy) { board.scrollLeft += sx; window.scrollBy(0, sy); asT = requestAnimationFrame(() => { if (dg && dg.on) moveGhost(dg.x, dg.y); }); }
  }
  window.addEventListener('pointermove', e => {
    if (!dg) return;
    const dist = Math.hypot(e.clientX - dg.x0, e.clientY - dg.y0);
    if (!dg.on) {
      if (dg.touch) { if (dist > 8) { clearTimeout(dg.timer); dg.card.classList.remove('press'); dg = null; } return; }
      if (dist < 5) return;
      startDrag(e.clientX, e.clientY);
    }
    e.preventDefault(); moveGhost(e.clientX, e.clientY);
  }, { passive: false });
  document.addEventListener('touchmove', e => { if (dg && dg.on) e.preventDefault(); }, { passive: false });
  function endDrag(e, cancel) {
    if (!dg) return;
    const d = dg; dg = null; clearTimeout(d.timer); cancelAnimationFrame(asT);
    d.card.classList.remove('press', 'dragging');
    if (!d.on) { if (!cancel && e && e.type === 'pointerup') { onCardTap(d.card, e.target); } return; }
    d.ghost.remove(); document.body.classList.remove('dragging', 'drag-inc', 'drag-exp');
    document.querySelectorAll('.over').forEach(el => el.classList.remove('over'));
    if (cancel) return;
    const t = dropTarget(d.x, d.y, d.id), it = byId(d.id); if (!t || !it) return;
    if (it.kind === 'inc') moveIncTo(it, t.col);
    else if (t.inc) linkExp(it, t.inc);
    else looseExp(it, t.col);
  }
  window.addEventListener('pointerup', e => endDrag(e));
  window.addEventListener('pointercancel', e => endDrag(e, true));
  board.addEventListener('contextmenu', e => { if (dg || e.target.closest('.card')) e.preventDefault(); });
  // кнопки внутри карточек (✓, пришли, ＋) — обычный клик
  board.addEventListener('click', e => { const b = e.target.closest('.card button, .card [data-a=ck]'); if (b) { e.stopPropagation(); onCardTap(b.closest('.card'), b); } });

  /* ---------- клавиши, синхронизация ---------- */
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.card,[role=button]')) { e.preventDefault(); if (e.target.matches('.card')) onCardTap(e.target); else e.target.click(); return; }
    if (e.target.closest && e.target.closest('input,textarea,select,dialog')) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    if (e.key === 'Escape') { menu.hidden = true; if (dg) endDrag(null, true); }
  });
  window.addEventListener('storage', e => { if (e.key === LS && e.newValue) { const s = safeJSON(e.newValue); if (s) { S = normalize(s); render(); } } });
  // синхрон: при открытии, при возврате в приложение, раз в минуту и когда появилась сеть
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncSoon(300);
    else if (sTimer) { clearTimeout(sTimer); sTimer = null; syncNow(); } // уходим из приложения — досылаем правку сразу
  });
  window.addEventListener('online', () => syncSoon(300));
  window.addEventListener('offline', () => { if (syncCfg) setSync('offline'); });
  setInterval(() => { if (!document.hidden) syncSoon(10); }, 60000);
  const dayCheck = () => { const n = new Date(); if (dnum(n.getFullYear(), n.getMonth(), n.getDate()) !== TODAY && !dlg.open) location.reload(); };
  setInterval(dayCheck, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) dayCheck(); });

  mq.addEventListener('change', render);
  render();
  setSync(syncCfg ? 'ok' : 'off'); syncSoon(50);
  window.__lenta = { get S() { return S; }, get C() { return C; }, merge, canon, syncNow };
})();
