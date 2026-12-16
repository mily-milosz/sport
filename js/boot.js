// Ironroad · start: motyw ustawiony, zanim strona się namaluje (bez mignięcia).
(() => {
  const get = k => { try { return localStorage.getItem('ironroad.pref.' + k); } catch (e) { return null; } };
  const R = document.documentElement, mq = matchMedia('(prefers-color-scheme: dark)');
  const apply = () => { const t = get('theme') || 'auto'; R.dataset.theme = t === 'auto' ? (mq.matches ? 'dark' : 'light') : t; };
  apply(); mq.addEventListener('change', apply);
  window.IR_BOOT = { apply };
})();
