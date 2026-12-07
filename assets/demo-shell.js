// Demo shell: toggles the "what is this" note and wires Escape to the way back to the project page.
(() => {
  const bar = document.querySelector('.demo-bar');
  if (!bar) return;
  const note = bar.querySelector('.demo-note');
  const toggle = bar.querySelector('[data-toggle-note]');
  if (note && toggle) {
    toggle.addEventListener('click', () => {
      const open = note.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
    // Show the note once on first load so the label ("Simulation", etc.) is never missed.
    const small = matchMedia('(max-width: 560px)').matches;
    if (small) { note.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); } else { note.classList.add('open'); toggle.setAttribute('aria-expanded', 'true'); }
    if (!small) setTimeout(() => { if (!bar.contains(document.activeElement) || document.activeElement === document.body) { note.classList.remove('open'); toggle.setAttribute('aria-expanded', 'false'); } }, 9000);
  }
  const back = bar.querySelector('a.back');
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (document.fullscreenElement) return; // the browser exits fullscreen first
    const t = e.target;
    if (t && (t.closest('input, select, textarea, dialog[open], [role="dialog"]') )) return;
    if (back) location.href = back.href;
  });
})();
