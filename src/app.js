// Progressive enhancement only: every page works without this file.
document.documentElement.classList.add('js');

// Reveal on scroll + pause off-screen preview animations.
if ('IntersectionObserver' in window) {
  const reveal = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); reveal.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px' });
  document.querySelectorAll('.reveal').forEach((el) => reveal.observe(el));
  const pause = new IntersectionObserver((entries) => {
    for (const e of entries) e.target.classList.toggle('is-paused', !e.isIntersecting);
  });
  document.querySelectorAll('.stage[data-n]').forEach((el) => pause.observe(el));
} else {
  document.querySelectorAll('.reveal').forEach((el) => el.classList.add('in'));
}

// Archive search and filters.
const form = document.getElementById('filters');
if (form) {
  const rows = [...document.querySelectorAll('.row')];
  const count = document.getElementById('count');
  const empty = document.getElementById('empty');
  const list = document.getElementById('rows');
  const q = form.elements.q, demo = form.elements.demo, cat = form.elements.cat, lang = form.elements.lang, role = form.elements.role, sort = form.elements.sort;
  const keys = ['q', 'demo', 'cat', 'lang', 'role', 'sort'];

  const params = new URLSearchParams(location.search);
  for (const k of keys) if (params.has(k) && form.elements[k]) form.elements[k].value = params.get(k);

  const norm = (s) => s.toLowerCase();
  function apply(push) {
    const terms = norm(q.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const r of rows) {
      const d = r.dataset;
      const ok =
        terms.every((t) => d.text.includes(t)) &&
        (!demo.value || d.demo === demo.value) &&
        (!cat.value || d.cats.split('|').includes(cat.value)) &&
        (!lang.value || d.langs.split('|').includes(lang.value)) &&
        (!role.value || d.role === role.value);
      r.hidden = !ok;
      if (ok) shown++;
    }
    const sorted = [...rows].sort((a, b) => {
      if (sort.value === 'new') return b.dataset.date.localeCompare(a.dataset.date);
      if (sort.value === 'az') return a.dataset.title.localeCompare(b.dataset.title);
      return Number(a.dataset.order) - Number(b.dataset.order);
    });
    sorted.forEach((r) => list.appendChild(r));
    count.textContent = `${shown} of ${rows.length} projects`;
    empty.hidden = shown !== 0;
    const next = new URLSearchParams();
    for (const k of keys) if (form.elements[k].value && !(k === 'sort' && form.elements[k].value === 'featured')) next.set(k, form.elements[k].value);
    const qs = next.toString();
    if (push) history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
  }
  form.addEventListener('input', () => apply(true));
  form.addEventListener('submit', (e) => { e.preventDefault(); apply(true); });
  document.getElementById('clear').addEventListener('click', () => { form.reset(); apply(true); q.focus(); });
  apply(false);
}

// Lightbox for gallery images.
const dlg = document.getElementById('lightbox');
if (dlg) {
  const buttons = [...document.querySelectorAll('.gallery button')];
  const img = dlg.querySelector('img'), cap = dlg.querySelector('p');
  let i = 0;
  const show = (n) => {
    i = (n + buttons.length) % buttons.length;
    const b = buttons[i];
    img.src = b.dataset.full; img.alt = b.dataset.alt; cap.textContent = b.dataset.caption;
  };
  buttons.forEach((b, n) => b.addEventListener('click', () => { show(n); dlg.showModal(); }));
  dlg.querySelector('[data-prev]').addEventListener('click', () => show(i - 1));
  dlg.querySelector('[data-next]').addEventListener('click', () => show(i + 1));
  dlg.querySelector('[data-close]').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') show(i - 1);
    if (e.key === 'ArrowRight') show(i + 1);
  });
}
