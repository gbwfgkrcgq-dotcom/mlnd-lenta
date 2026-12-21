// Перенос из старого 3MLND: node tools/convert.mjs ../3MLD/js/data.js js/data.js
// Каждое значение старой таблицы становится отдельной карточкой. Доход ставится на конец пятидневки
// (осторожно: деньги могут прийти позже), трата — на начало (платить могут раньше).
import fs from 'node:fs';
import path from 'node:path';
const [src, out] = process.argv.slice(2);
const w = {};
new Function('window', fs.readFileSync(src, 'utf8'))(w);
new Function('window', fs.readFileSync(path.join(path.dirname(src), 'model.js'), 'utf8'))(w);
const M = w.MLND, S = w.MLND_SEED;
const now = new Date(), TODAY = M.dnum(now.getFullYear(), now.getMonth(), now.getDate());
const C = M.compute(S, TODAY);
const paydays = [10, 25];
const ds = d => { const x = new Date(d * M.DAY); return { y: x.getUTCFullYear(), m: x.getUTCMonth(), dd: x.getUTCDate() }; };
// начало текущего платёжного окна
function periodStart(d) { const { y, m, dd } = ds(d); const ps = paydays.filter(p => p <= dd); return ps.length ? M.dnum(y, m, ps[ps.length - 1]) : M.dnum(y, m - 1, paydays[paydays.length - 1]); }
const curStart = periodStart(TODAY);
const cap = s => (s || '').trim().toLowerCase().replace(/^./, c => c.toUpperCase());
const items = [], byCell = {};
let n = 0; const id = () => 'i' + (++n).toString(36) + Math.random().toString(36).slice(2, 6);
for (const r of S.rows) {
  if (!(r.section === 'income' || r.section === 'expense') || r.auto || r.special) continue;
  C.periods.forEach((p, i) => {
    const v = C.V[r.id][i];
    const maybe = typeof v === 'string' ? M.maybeAmount(v) : 0;
    if (!(typeof v === 'number' && v !== 0) && !maybe) return;
    const done = !!C.D[r.id][i];
    let d = r.section === 'income' ? p.end : p.d;
    if (C.K[r.id][i] === 'rule') { const rule = M.ruleFor(r, p); const { y, m } = ds(p.d); d = M.dnum(y, m, Math.min(M.ruleDay(rule), p.mo.dim)); }
    if (done ? d < curStart : d < TODAY - 61) return;
    const amt = Math.abs(typeof v === 'number' ? v : maybe);
    // в комментариях старой таблицы — конкретика («Саид - должок»): она становится названием, статья — подписью
    const lines = (r.notes[p.key] || '').split('\n').map(s => s.trim()).filter(Boolean);
    const cat = r.section === 'income' ? cap(r.name) : (r.name || '').trim();
    const it = { id: id(), kind: r.section === 'income' ? 'inc' : 'exp', name: lines.length ? lines[0].replace(/^./, c => c.toUpperCase()) : cat, cat, amount: amt, date: M.iso(d), note: lines.slice(1).join('\n') };
    if (it.kind === 'inc' && (typeof v === 'string' || v < 0)) { if (typeof v === 'string') it.wait = M.iso(p.end); }
    if (it.kind === 'exp' && typeof v === 'number' && v > 0) it.kind = 'inc';
    if (done) { it.done = true; it.doneTs = 0; }
    if (C.K[r.id][i] === 'rule') it.series = 's' + r.id;
    items.push(it); byCell[r.id + '|' + p.key] = it;
  });
}
for (const r of S.rows) if (r.links) for (const k of Object.keys(r.links)) { const a = byCell[r.id + '|' + k], l = r.links[k], b = byCell[l.row + '|' + l.key]; if (a && b) a.src = b.id; }
items.sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'inc' ? -1 : 1));
const seed = {
  version: 1, source: 'перенос из 3MLND ' + M.iso(TODAY),
  settings: { paydays, foodPerDay: S.settings.foodPerDay || 500, fuelPerWeek: S.settings.fuelPerWeek || 2400, life: false, lifeManual: true, months: 6 },
  onHand: { amount: C.kpi.live.onHand, ts: Date.now() },
  items, goals: []
};
fs.writeFileSync(out, '/* Данные 3MLND·лента. Не публиковать в открытом виде. */\nwindow.MLND2_SEED = ' + JSON.stringify(seed, null, 1) + ';\n');
console.log('карточек:', items.length, 'на руках:', seed.onHand.amount, 'доходов:', items.filter(x => x.kind === 'inc').length);
