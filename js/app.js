/* 3MLND · лента — план денег карточками.
   Колонки — платёжные окна (по умолчанию от 10-го до 25-го и от 25-го до 10-го).
   Доход — отдельная карточка с конкретным названием («Саид — должок 10 000»).
   Трата висит под доходом, из которого её оплатишь (src), или в «без источника».
   Всё перетаскивается: доход — на другое окно, трата — на другой доход или в «без источника».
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
    return s;
  }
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
  function mutate(fn, msg) {
    undo.push(JSON.stringify(S)); if (undo.length > 200) undo.shift(); redo = [];
    fn(); save(); render(); if (msg) toast(msg);
  }
  const doUndo = () => { if (!undo.length) return; redo.push(JSON.stringify(S)); S = JSON.parse(undo.pop()); save(); render(); toast('Отменено'); };
  const doRedo = () => { if (!redo.length) return; undo.push(JSON.stringify(S)); S = JSON.parse(redo.pop()); save(); render(); };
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
    const isWait = x => x.kind === 'inc' && x.wait && !x.done;
    const pending = x => x.kind === 'exp' && !x.done && x.src && incs[x.src] && isWait(incs[x.src]);
    const shown = x => !(x.done && parse(x.date) < first);
    const view = cols.map(c => ({ ...c, incs: [], exps: [], life: 0 }));
    S.items.forEach(x => {
      if (!shown(x)) return;
      const k = colOf(parse(x.date)); if (k < 0) return;
      (x.kind === 'inc' ? view[k].incs : view[k].exps).push(x);
    });
    // в списке трат: сначала неоплаченные по дате, ждущие денег — в конце, оплаченные — внизу
    const rank = x => (x.done ? 2 : pending(x) ? 1 : 0);
    view.forEach(c => { c.incs.sort((a, b) => a.date.localeCompare(b.date)); c.exps.sort((a, b) => rank(a) - rank(b) || a.date.localeCompare(b.date)); });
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
      c.sure = c.incs.filter(x => !x.done && !isWait(x)).reduce((s, x) => s + x.amount, 0);
      c.waitIn = c.incs.filter(isWait).reduce((s, x) => s + x.amount, 0);
      c.hand = c.k === 0 ? base : 0;
      c.spend = c.exps.filter(x => !x.done && !pending(x)).reduce((s, x) => s + x.amount, 0);
      c.waitSpend = c.exps.filter(x => pending(x)).reduce((s, x) => s + x.amount, 0);
      c.free = c.hand + c.sure - c.spend - c.life;
    });
    const hole = view.find(c => c.bal < 0);
    const waitSum = S.items.filter(isWait).reduce((s, x) => s + x.amount, 0);
    const parts = {}; S.items.forEach(x => { if (x.part) parts[x.part] = (parts[x.part] || 0) + 1; });
    C = { parts, cols: view, colOf, incs, deps, isWait, pending, base, hole, waitSum, first, lastEnd };
  }
  const usedOf = id => (C.deps[id] || []).reduce((s, x) => s + x.amount, 0);

  /* ---------- копилки ---------- */
  function goalStat(g) {
    const due = parse(g.due); let saved = +g.saved0 || 0, plan = 0;
    S.items.forEach(x => { if (x.goal === g.id && x.kind === 'exp' && parse(x.date) <= due) { if (x.done) saved += x.amount; else plan += x.amount; } });
    return { due, saved, plan, short: Math.max(0, g.target - saved - plan) };
  }

  /* ---------- отрисовка ---------- */
  const board = $('board');
  function render() {
    compute();
    renderTiles(); renderGoals();
    const out = [];
    C.cols.forEach(c => {
      const now = TODAY >= c.start && TODAY <= c.end;
      const outs = c.exps.filter(x => !x.done);
      out.push(`<section class="col${now ? ' now' : ''}${isShut(c) ? ' shut' : ''}" data-col="${c.k}">
        ${graphHTML(c.k)}
        <header class="ch" data-tog="${c.k}"><span class="cd"><b>${dShort(c.start)}</b> <span>— ${dShort(c.end)}</span>${now ? '<i>сейчас</i>' : ''}</span>
          <span class="cb ${c.bal < 0 ? 'bad' : ''}" title="Остаток к ${dShort(c.end)}">${sfmt(c.bal)}</span><span class="chev" aria-hidden="true">›</span>
          <span class="csum">${c.sure ? `<em class="in">+${fmt(c.sure)}</em>` : ''}${c.waitIn ? `<em class="w">жду ${fmt(c.waitIn)}</em>` : ''}${c.spend ? `<em class="out">−${fmt(c.spend)}</em>` : ''}<em class="${c.free < 0 ? 'bad' : ''}">${c.free < 0 ? 'не хватает ' + fmt(-c.free) : 'свободно ' + fmt(c.free)}</em></span></header>`);
      // доходы окна — полосой наверху
      out.push(`<div class="istrip">${c.incs.map(incHTML).join('') || '<div class="noinc">в этом окне доходов нет</div>'}</div>`);
      out.push(`<div class="pool">${c.hand ? `<span>на руках ${sfmt(c.hand)}</span>` : ''}<span>${c.hand ? '+ придёт' : 'точно'} <b>${fmt(c.sure)}</b></span>${c.waitIn ? `<span class="w">жду ${fmt(c.waitIn)}</span>` : ''}</div>`);
      S.goals.forEach(g => { const d = parse(g.due); if (d >= c.start && d <= c.end) { const st = goalStat(g); out.push(`<div class="buy" title="Покупка из копилки — остаток не трогает">◎ ${esc(g.name)} — ${fmt(g.target)} из копилки${st.short ? ` · не хватит ${fmt(st.short)}` : ' ✓'}</div>`); } });
      // траты окна — общий список, платятся из котла
      out.push(`<div class="exps${c.exps.length ? '' : ' empty'}" data-exps="${c.k}">${c.exps.length ? `<div class="lh">траты · ${fmt(c.spend)}${c.waitSpend ? ` <span class="w">+ ждут денег ${fmt(c.waitSpend)}</span>` : ''}</div>` : ''}${c.exps.map(expHTML).join('')}</div>`);
      out.push(`<button class="addc" data-a="addc" data-col="${c.k}">＋ в это окно</button>`);
      out.push(`<footer class="cf"><div class="fr"><span>${c.free < 0 ? 'не хватает в окне' : 'свободно в окне'}</span><b class="${c.free < 0 ? 'bad' : 'ok'}">${c.free < 0 ? fmt(-c.free) : fmt(c.free)}</b></div>
        <div class="sub">${c.life ? `<span title="Еда и бензин считаются сами: ${fmt(lifePerDay())} в день">еда и бензин −${fmt(c.life)}</span>` : ''}<span class="${c.bal < 0 ? 'bad' : ''}">остаток ${sfmt(c.bal)}</span></div></footer></section>`);
    });
    board.innerHTML = out.join('');
    document.querySelector('[data-top=undo]').disabled = !undo.length;
    document.querySelector('[data-top=redo]').disabled = !redo.length;
  }
  const mq = window.matchMedia('(max-width: 700px)');
  const plural = (n, a1, a2, a5) => (n % 10 === 1 && n % 100 !== 11 ? a1 : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? a2 : a5);
  // на телефоне открыты два ближайших окна, остальные свёрнуты в строку с итогом; выбор запоминается
  const isShut = c => { const v = (UI.shut || {})[iso(c.start)]; return v != null ? v : mq.matches && c.k >= 2; };
  function toggleCol(k) {
    const c = C.cols[k]; UI.shut = UI.shut || {}; UI.shut[iso(c.start)] = !isShut(c); saveUI();
    const el = board.querySelector(`[data-col="${k}"]`); if (el) el.classList.toggle('shut', UI.shut[iso(c.start)]);
  }
  function incHTML(x) {
    const wait = C.isWait(x), d = parse(x.date), late = !x.done && (wait ? parse(x.wait) < TODAY : d < TODAY);
    const deps = (C.deps[x.id] || []).filter(e => !e.done);
    const st = x.done ? '✓ пришли' : wait ? (late ? 'должны были до ' : 'жду до ') + dShort(parse(x.wait)) : late ? 'не отмечен ✓' : dShort(d) + ', ' + WD[parts(d).wd];
    return `<div class="card inc${wait ? ' wait' : ''}${x.done ? ' done' : ''}${late ? ' late' : ''}" data-id="${x.id}" title="${esc((x.cat && x.cat !== x.name ? x.cat + ' · ' : '') + (x.note || ''))}">
      <span class="nm">${esc(x.name || 'Доход')}</span><b class="amt">${wait ? '~' : '+'}${fmt(x.amount)}</b>
      <span class="meta">${st}${x.note ? ' · ' + esc(x.note.split('\n')[0]) : ''}${deps.length ? ` · <span class="dw">ждут: ${deps.map(e => esc(e.name)).join(', ')}</span>` : ''}</span>
      <span class="btns">${x.done ? '' : wait ? '<button data-a="got" class="g">пришли</button>' : '<button data-a="ck" title="Пришли">✓</button>'}</span>
    </div>`;
  }
  function expHTML(x) {
    const d = parse(x.date), late = !x.done && d < TODAY, g = x.goal && goalById(x.goal);
    return `<div class="card exp${x.done ? ' done' : ''}${C.pending(x) ? ' pend' : ''}${late ? ' late' : ''}${g ? ' gl' : ''}" data-id="${x.id}" title="${esc((x.cat && x.cat !== x.name ? x.cat + ' · ' : '') + (x.note || ''))}">
      <span class="ck" data-a="ck">${x.done ? '✓' : ''}</span>
      <span class="nm">${g ? '→ ' : ''}${esc(x.name || 'Трата')}${x.src && C.incs[x.src] ? `<i class="part${C.pending(x) ? ' w' : ''}">${C.pending(x) ? 'ждёт' : 'из'}: ${esc(C.incs[x.src].name)}</i>` : ''}${x.note ? `<small>${esc(x.note.split('\n')[0])}</small>` : ''}</span>
      <span class="dt">${dShort(d)}</span><b>${fmt(x.amount)}</b></div>`;
  }
  function renderTiles() {
    const t = [], cur = C.cols[0];
    const T = (title, val, cls, sub, act) => t.push(`<div class="tile ${cls || ''}${act ? ' click' : ''}"${act ? ` data-act="${act}"` : ''}><span>${title}</span><b>${val}</b>${sub ? `<small>${sub}</small>` : ''}</div>`);
    T('На руках', sfmt(C.base) + ' ₽', C.base < 0 ? 'bad' : '', S.onHand.ts ? 'сверка ' + new Date(S.onHand.ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) + ' · нажми, чтобы ввести' : 'нажми, чтобы ввести', 'hand');
    if (C.hole) T('Не хватит', fmt(-C.hole.bal) + ' ₽', 'bad', 'к ' + dShort(C.hole.end) + ' — закрой доходом или сдвинь траты', 'hole');
    else T('Хватает', '✓', 'good', 'до ' + dShort(C.lastEnd));
    T('Остаток к ' + dShort(cur.end), sfmt(cur.bal) + ' ₽', cur.bal < 0 ? 'bad' : '', 'текущее окно');
    if (C.waitSum) T('Жду', fmt(C.waitSum) + ' ₽', 'wait', 'без точной даты — не в плане');
    $('tiles').innerHTML = t.join('');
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
    return `<div class="cg${neg ? ' neg' : ''}" data-cg="${k}" title="Остаток к ${dShort(cs[k].end)}: ${sfmt(v)} ₽ — нажми, чтобы увидеть, из чего он">
      <svg viewBox="0 0 100 48" preserveAspectRatio="none" aria-hidden="true">
        <path class="area" d="M-6 ${y0} L-6 ${yl} L50 ${yc} L106 ${yr} L106 ${y0} Z"/>
        <line class="zero" x1="-6" x2="106" y1="${y0}" y2="${y0}"/>
        <polyline points="-6,${yl} 50,${yc} 106,${yr}"/>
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
    const nd = c.start, delta = nd - d;
    mutate(() => { x.date = iso(nd); if (x.wait) x.wait = iso(Math.max(nd, parse(x.wait) + delta)); shiftDeps(x, nd); }, `${x.name}: ${dShort(d)} → ${dShort(nd)}`);
  }
  function linkExp(e, inc) {
    if (e.src === inc.id) return;
    const moved = parse(e.date) < parse(inc.date);
    const sib = e.part && S.items.find(y => y !== e && y.part === e.part && y.src === inc.id && !y.done && !e.done);
    if (sib) { mutate(() => { sib.amount += e.amount; S.items = S.items.filter(y => y !== e); }, `${e.name}: части соединены — ${fmt(sib.amount)} из «${inc.name}»`); return; }
    mutate(() => { e.src = inc.id; if (moved) e.date = inc.date; }, `${e.name} — ждёт «${inc.name}»${moved ? ', сдвинута на ' + dShort(parse(inc.date)) : ''}${C.isWait(inc) ? ': пока не придут, не в плане' : ''}`);
  }
  // нехватка под доходом: последние траты (целиком или частью) переезжают на другой доход или в «без источника»
  function coverGap(inc, target) {
    if (target && target.id === inc.id) return;
    let need = usedOf(inc.id) - inc.amount; if (need <= 0) return;
    const total = need, deps = (C.deps[inc.id] || []).filter(e => !e.done).slice().reverse();
    mutate(() => {
      for (const e of deps) {
        if (need <= 0) break;
        const take = Math.min(need, e.amount); need -= take;
        const date = target && parse(e.date) < parse(target.date) ? target.date : e.date;
        const part = e.part || (e.part = 'p' + e.id);
        const sib = S.items.find(y => y !== e && y.part === part && !y.done && (y.src || null) === (target ? target.id : null));
        if (sib) sib.amount += take;
        else if (take === e.amount) { e.src = target ? target.id : null; e.date = date; continue; }
        else S.items.push({ ...clone(e), id: uid(), amount: take, src: target ? target.id : null, date, done: false, doneTs: 0 });
        e.amount -= take;
        if (e.amount <= 0) S.items = S.items.filter(y => y !== e);
      }
    }, `${fmt(total)} перенесено ${target ? 'на «' + target.name + '»' : 'в «без источника»'}`);
  }
  async function pickGap(inc) {
    const need = usedOf(inc.id) - inc.amount;
    const r = await modal('Не хватает ' + fmt(need), `<p>«${esc(inc.name)}» не покрывает траты под ним. Откуда взять ${fmt(need)}? Трата разделится на части.</p><label class="f">Из какого дохода<select name="s">${incOptions(null).replace('— без источника —', '— пока без источника —')}</select></label>`,
      [{ t: 'Отмена', skip: true, v: null }, { t: 'Перенести', cls: 'primary', read: f => ({ s: f.s.value }) }]);
    if (!r) return;
    coverGap(inc, r.s ? byId(r.s) : null);
  }
  function looseExp(e, k) {
    const c = C.cols[k], d = parse(e.date), inside = d >= c.start && d <= c.end;
    if (!e.src && inside) return;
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
    const it = x ? clone(x) : { id: uid(), kind, name: '', amount: '', date: iso(def.date != null ? def.date : TODAY), note: '', src: def.src || null, goal: null, cat: '' };
    const inc = kind === 'inc', ser = x && x.series ? S.items.filter(y => y.series === x.series && y.date > x.date).length : 0;
    const body = `
      <label class="f">Название<input name="name" value="${esc(it.name)}" list="dlNames" required placeholder="${inc ? 'Саид — должок' : 'Зубик'}" autocomplete="off"></label>
      <datalist id="dlNames">${names(kind).map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="two"><label class="f">Сумма<input name="amount" value="${it.amount === '' ? '' : it.amount}" inputmode="decimal" required placeholder="10000 или 10к"></label>
      <label class="f">${inc ? 'Когда придут' : 'Когда платить'}<input name="date" type="date" value="${it.date}" required></label></div>
      ${inc ? `<label class="chk"><input type="checkbox" name="w"${it.wait ? ' checked' : ''}> Точной даты нет — жду до <input name="wait" type="date" value="${it.wait || iso(parse(it.date) + 10)}"></label>
        <p class="hint">Пока не пришли, этот доход и траты под ним не входят в план. Пришли — жми «пришли».</p>`
      : `<label class="f">Ждёт конкретный доход <small>(обычно не нужно — трата платится из общего котла окна)</small><select name="src">${incOptions(it.src)}</select></label>
        ${S.goals.length ? `<label class="f">В копилку<select name="goal"><option value="">—</option>${S.goals.map(g => `<option value="${g.id}"${g.id === it.goal ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>` : ''}`}
      <label class="f">Статья <small>(для себя, необязательно)</small><input name="cat" value="${esc(it.cat || '')}" list="dlCats" autocomplete="off" placeholder="${inc ? 'Долги, Темки, Зарплата' : 'Здоровье, Тачка'}"></label>
      <datalist id="dlCats">${cats().map(n => `<option value="${esc(n)}">`).join('')}</datalist>
      <label class="f">Комментарий<textarea name="note" rows="2" placeholder="что, кому, детали">${esc(it.note || '')}</textarea></label>
      ${isNew ? `<label class="chk"><input type="checkbox" name="rep"> Повторять каждый месяц, ${'<input name="repN" type="number" min="2" max="36" value="6" class="n">'} раз</label>`
      : ser ? `<label class="chk"><input type="checkbox" name="all"> Сумму, название и число месяца — и для следующих в серии (${ser})</label>` : ''}
      ${x ? `<label class="chk"><input type="checkbox" name="done"${x.done ? ' checked' : ''}> ${inc ? 'Пришли ✓' : 'Оплачено ✓'}</label>` : ''}`;
    const btns = [];
    if (x) btns.push({ t: 'Удалить', cls: 'danger', skip: true, v: 'del' });
    btns.push({ t: 'Отмена', skip: true, v: null }, {
      t: isNew ? 'Добавить' : 'Сохранить', cls: 'primary',
      check: f => { const ok = parseAmt(f.amount.value) > 0; if (!ok) { f.amount.setCustomValidity('Сумма?'); f.amount.reportValidity(); f.amount.oninput = () => f.amount.setCustomValidity(''); } return ok; },
      read: f => { const r = {}; [...f.elements].forEach(el => { if (el.name) r[el.name] = el.type === 'checkbox' ? el.checked : el.value; }); return r; }
    });
    const r = await modal(isNew ? (inc ? 'Новый доход' : 'Новая трата') : esc(x.name || ''), body, btns, f => setTimeout(() => (isNew ? f.name : f.amount).focus(), 30));
    if (!r) return;
    if (r === 'del') { delItem(x); return; }
    const amount = parseAmt(r.amount), d = parse(r.date);
    mutate(() => {
      const tgt = x || it;
      const oldD = x ? parse(x.date) : d;
      Object.assign(tgt, { name: r.name.trim(), amount, date: iso(d), note: r.note.trim(), cat: r.cat.trim() });
      if (inc) { tgt.wait = r.w ? (r.wait || iso(d + 10)) : null; }
      else {
        tgt.src = r.src || null; tgt.goal = r.goal || null;
        const s = tgt.src && byId(tgt.src); if (s && parse(s.date) > d) tgt.date = s.date;
      }
      if (x) {
        const was = !!x.done; tgt.done = !!r.done; if (tgt.done && !was) { tgt.doneTs = Date.now(); if (inc) tgt.wait = null; } if (!tgt.done) tgt.doneTs = 0;
        if (inc && d !== oldD) { compute(); shiftDeps(tgt, d); }
        if (r.all && x.series) S.items.forEach(y => { if (y.series === x.series && y.date > x.date) { const p = parts(parse(y.date)); y.amount = amount; y.name = tgt.name; y.date = iso(dnum(p.y, p.m, Math.min(parts(d).dd, dim(p.y, p.m)))); } });
      } else {
        S.items.push(tgt);
        if (r.rep) {
          const n = Math.max(2, Math.min(36, +r.repN || 6)), p = parts(d); tgt.series = 's' + tgt.id;
          for (let k = 1; k < n; k++) { const yy = p.y + Math.floor((p.m + k) / 12), mm = (p.m + k) % 12; S.items.push({ ...clone(tgt), id: uid(), date: iso(dnum(yy, mm, Math.min(p.dd, dim(yy, mm)))), src: null, done: false, doneTs: 0 }); }
        }
      }
    }, isNew ? (inc ? 'Доход добавлен' : 'Трата добавлена') + (r.rep ? ' — на каждый месяц' : '') : 'Сохранено');
  }
  async function delItem(x) {
    const later = x.series ? S.items.filter(y => y.series === x.series && y.date > x.date) : [];
    const deps = x.kind === 'inc' ? (C.deps[x.id] || []) : [];
    let all = false;
    if (later.length || deps.length) {
      const r = await modal('Удалить «' + esc(x.name) + '»?', `${deps.length ? `<p>Траты под ним (${deps.length}) перейдут в «без источника».</p>` : ''}${later.length ? `<label class="chk"><input type="checkbox" name="all"> И следующие в серии (${later.length})</label>` : ''}`,
        [{ t: 'Отмена', skip: true, v: null }, { t: 'Удалить', cls: 'danger', read: f => ({ all: !!(f.all && f.all.checked) }) }]);
      if (!r) return; all = r.all;
    }
    const kill = new Set([x.id, ...(all ? later.map(y => y.id) : [])]);
    mutate(() => { S.items = S.items.filter(y => !kill.has(y.id)); S.items.forEach(y => { if (kill.has(y.src)) y.src = null; }); });
    toast(`«${x.name}» удалено${kill.size > 1 ? ' (' + kill.size + ')' : ''}`, 6000, { t: 'Вернуть', f: doUndo });
  }
  async function gotMoney(x) {
    const r = await modal('Пришли: ' + esc(x.name), `<div class="two"><label class="f">Сколько<input name="a" value="${x.amount}" inputmode="decimal" required></label><label class="f">Когда<input name="d" type="date" value="${iso(TODAY)}" required></label></div>`,
      [{ t: 'Отмена', skip: true, v: null }, { t: 'Пришли ✓', cls: 'primary', read: f => ({ a: parseAmt(f.a.value), d: parse(f.d.value) }) }], f => setTimeout(() => f.a.select(), 30));
    if (!r || !(r.a > 0)) return;
    const deps = (C.deps[x.id] || []).map(e => e.name);
    mutate(() => { x.amount = r.a; x.date = iso(r.d); x.wait = null; x.done = true; x.doneTs = Date.now(); }, `${x.name}: пришли ${fmt(r.a)}` + (deps.length ? ' — можно: ' + deps.join(', ') : ''));
  }
  async function editHand() {
    const r = await modal('Сколько сейчас на руках', `<label class="f">Карты + наличные<input name="a" value="${Math.round(C.base)}" inputmode="decimal" required></label><p class="hint">Это точка отсчёта: дальше всё, что отмечено ✓, само прибавляется или вычитается.</p>`,
      [{ t: 'Отмена', skip: true, v: null }, { t: 'Сохранить', cls: 'primary', read: f => f.a.value }], f => setTimeout(() => f.a.select(), 30));
    if (r == null) return;
    const neg = /^\s*[-−]/.test(r), a = parseAmt(r.replace(/^\s*[-−]/, ''));
    if (!(a >= 0)) return;
    mutate(() => { S.onHand = { amount: neg ? -a : a, ts: Date.now() }; }, 'На руках: ' + sfmt(neg ? -a : a));
  }
  async function editGoal(g) {
    const r = await modal(g ? 'Копилка «' + esc(g.name) + '»' : 'Новая копилка', `
      <label class="f">На что<input name="n" value="${esc(g ? g.name : '')}" required placeholder="Цветы"></label>
      <div class="two"><label class="f">Сколько нужно<input name="t" value="${g ? g.target : ''}" inputmode="decimal" required placeholder="200000"></label>
      <label class="f">К какой дате<input name="d" type="date" value="${g ? g.due : ''}" required></label></div>
      <label class="f">Уже отложено<input name="s" value="${g && g.saved0 ? g.saved0 : ''}" inputmode="decimal" placeholder="0"></label>
      <label class="f">Комментарий<textarea name="note" rows="2">${esc(g && g.note || '')}</textarea></label>
      <p class="hint">Взносы — траты «→ ${esc(g ? g.name : 'Цветы')}» под доходами. Сама покупка берётся из копилки и остаток не трогает.</p>`,
    [...(g ? [{ t: 'Удалить', cls: 'danger', skip: true, v: 'del' }] : []), { t: 'Отмена', skip: true, v: null }, { t: 'Сохранить', cls: 'primary', read: f => ({ n: f.n.value.trim(), t: parseAmt(f.t.value), d: f.d.value, s: parseAmt(f.s.value) || 0, note: f.note.value.trim() }) }]);
    if (!r) return;
    if (r === 'del') { mutate(() => { S.goals = S.goals.filter(y => y !== g); S.items.forEach(x => { if (x.goal === g.id) x.goal = null; }); }, 'Копилка убрана, взносы остались тратами'); return; }
    if (!(r.t > 0) || !r.d) { toast('Нужны сумма и дата'); return; }
    mutate(() => { const t = g || { id: 'g' + uid() }; Object.assign(t, { name: r.n, target: r.t, due: r.d, saved0: r.s, note: r.note }); if (!g) S.goals.push(t); S.items.forEach(x => { if (x.goal === t.id) x.name = t.name; }); }, g ? 'Копилка сохранена' : 'Копилка добавлена — жми «разложить»');
  }
  async function splitGoal(g) {
    const st = goalStat(g);
    const list = S.items.filter(x => x.kind === 'inc' && !x.done && !x.wait && parse(x.date) >= TODAY - 1 && parse(x.date) <= st.due).sort((a, b) => a.date.localeCompare(b.date));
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
  function moreMenu(x, y) {
    openMenu([
      { t: 'Вперёд на: ' + [2, 3, 6, 12].map(m => (m === UI.months ? `[${m} мес]` : m + ' мес')).join(' · '), f: () => { const o = [2, 3, 6, 12]; UI.months = o[(o.indexOf(UI.months) + 1) % o.length]; saveUI(); render(); } },
      { t: '⚙ Настройки…', f: settings },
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
    if (t) { if (t.dataset.act === 'hand') editHand(); else if (t.dataset.act === 'hole') { const el = board.querySelector(`[data-col="${C.hole.k}"]`); if (el) { if (el.classList.contains('shut')) toggleCol(C.hole.k); el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: mq.matches ? 'start' : 'nearest' }); } } return; }
    if (!b) return;
    const a = b.dataset.top;
    if (a === 'inc' || a === 'exp') edit(null, a); else if (a === 'goal') editGoal();
    else if (a === 'undo') doUndo(); else if (a === 'redo') doRedo();
    else if (a === 'today') { board.scrollTo({ left: 0, behavior: 'smooth' }); window.scrollTo({ top: 0, behavior: 'smooth' }); }
    else if (a === 'more') { const r = b.getBoundingClientRect(); moreMenu(r.right - 240, r.bottom + 4); }
  });
  $('goals').addEventListener('click', e => {
    const b = e.target.closest('[data-ga]'), gEl = e.target.closest('.goal'); if (!gEl) return;
    const g = S.goals.find(x => x.id === gEl.dataset.goal);
    if (b && b.dataset.ga === 'split') splitGoal(g); else editGoal(g);
  });
  function onCardTap(card, target) {
    const x = byId(card.dataset.id); if (!x) return;
    const a = target.closest('[data-a]');
    if (a && a.dataset.a === 'ck') toggleDone(x);
    else if (a && a.dataset.a === 'got') gotMoney(x);
    else if (a && a.dataset.a === 'addto') edit(null, 'exp', { src: x.id, date: Math.max(parse(x.date), TODAY < parse(x.date) ? parse(x.date) : TODAY) });
    else edit(x);
  }
  board.addEventListener('click', e => {
    const cg = e.target.closest('[data-cg]'); if (cg) { explainCol(+cg.dataset.cg); return; }
    const tog = e.target.closest('[data-tog]');
    if (tog && mq.matches) { toggleCol(+tog.dataset.tog); return; }
    const add = e.target.closest('[data-a=addc]');
    if (add) { const c = C.cols[+add.dataset.col]; const r = add.getBoundingClientRect(); openMenu([{ t: '＋ Доход в это окно', f: () => edit(null, 'inc', { date: Math.max(c.start, Math.min(TODAY, c.end)) }) }, { t: '＋ Трата в это окно', f: () => edit(null, 'exp', { date: Math.max(c.start, Math.min(TODAY, c.end)) }) }], r.left, r.bottom + 4); }
  });

  /* ---------- перетаскивание: мышью сразу, пальцем — после долгого нажатия ---------- */
  let dg = null;
  board.addEventListener('pointerdown', e => {
    const card = e.target.closest('.card'); if (!card || e.button > 0) return;
    if (e.target.closest('button,[data-a=ck]')) return;
    dg = { card, id: card.dataset.id, gap: !!card.dataset.gap, x0: e.clientX, y0: e.clientY, touch: e.pointerType !== 'mouse', on: false, timer: null };
    if (dg.touch) { card.classList.add('press'); dg.timer = setTimeout(() => { if (dg) { startDrag(dg.x0, dg.y0); if (navigator.vibrate) navigator.vibrate(15); } }, 380); }
  });
  function startDrag(x, y) {
    dg.on = true; dg.card.classList.remove('press');
    const r = dg.card.getBoundingClientRect();
    const g = dg.card.cloneNode(true); g.classList.add('ghost'); g.style.width = r.width + 'px';
    dg.dx = x - r.left; dg.dy = y - r.top; dg.ghost = g; document.body.appendChild(g);
    dg.card.classList.add('dragging'); document.body.classList.add('dragging', byId(dg.id).kind === 'inc' && !dg.gap ? 'drag-inc' : 'drag-exp');
    moveGhost(x, y);
  }
  function moveGhost(x, y) {
    dg.x = x; dg.y = y;
    dg.ghost.style.transform = `translate(${x - dg.dx}px,${y - dg.dy}px) rotate(1.5deg)`;
    board.querySelectorAll('.over').forEach(el => el.classList.remove('over'));
    const t = dropTarget(x, y, dg.id, dg.gap); if (t) t.el.classList.add('over');
    autoScroll();
  }
  function dropTarget(x, y, id, gap) {
    const el = document.elementFromPoint(x, y); if (!el) return null;
    const it = byId(id); if (!it) return null;
    const col = el.closest('.col'); if (!col) return null;
    if (it.kind === 'exp' || gap) {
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
    if (!d.on) { if (!cancel && e && e.type === 'pointerup') { if (d.gap) pickGap(byId(d.id)); else onCardTap(d.card, e.target); } return; }
    d.ghost.remove(); document.body.classList.remove('dragging', 'drag-inc', 'drag-exp');
    board.querySelectorAll('.over').forEach(el => el.classList.remove('over'));
    if (cancel) return;
    const t = dropTarget(d.x, d.y, d.id, d.gap), it = byId(d.id); if (!t || !it) return;
    if (d.gap) coverGap(it, t.inc || null);
    else if (it.kind === 'inc') moveIncTo(it, t.col);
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
    if (e.target.closest && e.target.closest('input,textarea,select,dialog')) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
    if (e.key === 'Escape') { menu.hidden = true; if (dg) endDrag(null, true); }
  });
  window.addEventListener('storage', e => { if (e.key === LS && e.newValue) { const s = safeJSON(e.newValue); if (s) { S = normalize(s); render(); } } });
  const dayCheck = () => { const n = new Date(); if (dnum(n.getFullYear(), n.getMonth(), n.getDate()) !== TODAY && !dlg.open) location.reload(); };
  setInterval(dayCheck, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) dayCheck(); });

  mq.addEventListener('change', render);
  render();
  window.__lenta = { get S() { return S; }, get C() { return C; } };
})();
