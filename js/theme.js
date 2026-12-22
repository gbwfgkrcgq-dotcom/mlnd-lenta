/* Тема: auto — как в системе, light — день, dark — ночь. Ставится до отрисовки, чтобы экран не мигал. */
(function () {
  const KEY = 'mlnd2.theme', mq = matchMedia('(prefers-color-scheme: dark)'), root = document.documentElement;
  const get = () => { try { return localStorage.getItem(KEY) || 'auto'; } catch (e) { return 'auto'; } };
  function apply() {
    const m = get(), dark = m === 'dark' || (m !== 'light' && mq.matches);
    root.dataset.theme = dark ? 'dark' : 'light';
    const c = document.querySelector('meta[name=theme-color]'); if (c) c.content = dark ? '#20282d' : '#ffffff';
  }
  window.MLND_THEME = { get, set(m) { try { localStorage.setItem(KEY, m); } catch (e) { /* без запоминания */ } apply(); } };
  mq.addEventListener('change', apply);
  addEventListener('storage', e => { if (e.key === KEY) apply(); });
  apply();
})();
