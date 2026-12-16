// Ironroad · start: interfejs i motyw ustawione, zanim strona się namaluje (bez mignięcia).
(() => {
  const get = k => { try { return localStorage.getItem('ironroad.pref.' + k); } catch (e) { return null; } };
  const R = document.documentElement, UIS = ['droga', 'kokpit', 'dziennik', 'lab'];
  const q = (location.search.match(/[?&]ui=(\w+)/) || [])[1];
  const ui = UIS.includes(q) ? q : UIS.includes(get('ui')) ? get('ui') : 'droga';
  R.dataset.ui = ui;
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const apply = () => { const t = get('theme') || 'auto'; R.dataset.theme = t === 'auto' ? (R.dataset.ui === 'droga' || mq.matches ? 'dark' : 'light') : t; }; // Droga to asfalt: bez wyboru motywu jest ciemna
  apply(); mq.addEventListener('change', apply);
  window.IR_BOOT = { apply, UIS };
})();
