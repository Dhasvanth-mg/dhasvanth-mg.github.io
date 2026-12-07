// CareerHub AI: sample-data board. A small re-creation of three ideas from the real app:
// the stage board with an append-only timeline, the Action Center, and the "quote must be found in the source" rule.
// All data below is invented. Nothing leaves the browser except what you type here staying in localStorage.

const $ = (id) => document.getElementById(id);
const STORE = 'careerhub-demo-v1';
const STAGES = [
  { id: 'saved', name: 'Saved', bg: '#e6e9f0', ink: '#6b7280', text: '#2b303b' },
  { id: 'prep', name: 'Prep', bg: '#d5f3fb', ink: '#0e7490', text: '#0b4a5c' },
  { id: 'applied', name: 'Applied', bg: '#e1e7ff', ink: '#4f46e5', text: '#2b2790' },
  { id: 'assess', name: 'Assess', bg: '#f4e0fb', ink: '#9333ea', text: '#5b1d93' },
  { id: 'interview', name: 'Interview', bg: '#ffead0', ink: '#b45309', text: '#6d3406' },
  { id: 'offer', name: 'Offer', bg: '#d2f4e0', ink: '#15803d', text: '#0d4d27' },
];
const DAY = 86400000;
const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const fmtDate = (ms) => new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const rel = (ms) => { const d = Math.round((ms - today0()) / DAY); return d === 0 ? 'today' : d > 0 ? `in ${d} day${d > 1 ? 's' : ''}` : `${-d} day${d < -1 ? 's' : ''} ago`; };

// Dates are offsets in days from today, so the sample always looks current.
function seed() {
  const t = today0();
  const at = (n) => t + n * DAY;
  const mk = (id, company, role, loc, stage, extra, timeline) => ({ id, company, role, loc, stage, ...extra, timeline: timeline.map(([d, text]) => ({ at: at(d), text })), dismissed: {}, snoozed: {} });
  return [
    mk('a1', 'Northwind Labs', 'Software Engineering Intern', 'Remote', 'saved', { deadline: at(2) }, [[-6, 'Saved from a pasted posting']]),
    mk('a2', 'Harbor & Pine', 'Data Analyst Intern', 'Boston, MA', 'prep', { deadline: at(5), task: { text: 'Tailor résumé to the requirements list', due: at(-1) } }, [[-9, 'Saved'], [-4, 'Moved from Saved to Prep']]),
    mk('a3', 'Lumen Freight', 'Backend Developer', 'Chicago, IL', 'applied', { applied: at(-12) }, [[-14, 'Saved'], [-12, 'Moved from Saved to Applied']]),
    mk('a4', 'Quillbird', 'Product Engineer', 'New York, NY', 'applied', { applied: at(-3) }, [[-5, 'Saved'], [-3, 'Moved from Saved to Applied']]),
    mk('a5', 'Fennel Health', 'Full-stack Intern', 'Remote', 'assess', { task: { text: 'Finish the 90-minute online assessment', due: at(1) } }, [[-10, 'Saved'], [-8, 'Applied'], [-2, 'Moved from Applied to Assess']]),
    mk('a6', 'Tidewater Systems', 'Junior Developer', 'Philadelphia, PA', 'interview', { interview: { at: at(2), label: 'Technical interview, round 2' } }, [[-20, 'Saved'], [-18, 'Applied'], [-9, 'Moved to Interview'], [-1, 'Round 1 debrief written']]),
    mk('a7', 'Opal Maps', 'Software Engineer', 'Austin, TX', 'offer', { task: { text: 'Reply to the offer with questions', due: at(3) } }, [[-30, 'Saved'], [-25, 'Applied'], [-12, 'Interview'], [-1, 'Moved from Interview to Offer']]),
  ];
}
let apps = (() => { try { return JSON.parse(localStorage.getItem(STORE)) ?? seed(); } catch { return seed(); } })();
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(apps)); } catch {} };

/* ---------- Board ---------- */
let query = '';
const stageById = Object.fromEntries(STAGES.map((s) => [s.id, s]));
function render() {
  const q = query.trim().toLowerCase();
  const visible = apps.filter((a) => !q || `${a.company} ${a.role} ${a.loc}`.toLowerCase().includes(q));
  $('board').innerHTML = STAGES.map((s) => {
    const cards = visible.filter((a) => a.stage === s.id);
    return `<section class="col" data-stage="${s.id}" style="--stage-bg:${s.bg};--stage-ink:${s.ink};--stage-text:${s.text}" aria-label="${s.name}, ${cards.length} application${cards.length === 1 ? '' : 's'}">
      <h2><span>${s.name}</span><span>${cards.length}</span></h2>
      <ul>${cards.map((a) => `<li class="card" draggable="true" data-id="${a.id}">
        <h3><button type="button" data-open="${a.id}">${esc(a.company)}</button></h3>
        <p>${esc(a.role)} · ${esc(a.loc)}</p>
        <span class="meta">${meta(a)}</span>
        <label>Move to <select data-move="${a.id}" aria-label="Move ${esc(a.company)} to a stage">${STAGES.map((x) => `<option value="${x.id}"${x.id === a.stage ? ' selected' : ''}>${x.name}</option>`).join('')}</select></label>
      </li>`).join('')}</ul></section>`;
  }).join('');
  const counts = STAGES.map((s) => apps.filter((a) => a.stage === s.id).length);
  const everApplied = apps.filter((a) => ['applied', 'assess', 'interview', 'offer'].includes(a.stage)).length;
  $('funnel').textContent = `${apps.length} applications · ${everApplied} past the application stage. Unknown outcomes are never counted as rejections.`;
  renderActions();
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function meta(a) {
  if (a.interview) return `${esc(a.interview.label)} · ${fmtDate(a.interview.at)}`;
  if (a.deadline) return `Deadline ${fmtDate(a.deadline)} (${rel(a.deadline)})`;
  if (a.applied) return `Applied ${fmtDate(a.applied)}`;
  return 'No dates yet';
}
function move(id, stage, via) {
  const a = apps.find((x) => x.id === id);
  if (!a || a.stage === stage) return;
  const from = stageById[a.stage].name, to = stageById[stage].name;
  a.stage = stage;
  if (stage === 'applied' && !a.applied) a.applied = today0();
  a.timeline.push({ at: Date.now(), text: `Moved from ${from} to ${to}` });
  save(); render();
  $('board-status').textContent = `${a.company} moved from ${from} to ${to}.`;
  if (via === 'select') document.querySelector(`select[data-move="${id}"]`)?.focus();
}
const board = $('board');
board.addEventListener('change', (e) => { const s = e.target.closest('select[data-move]'); if (s) move(s.dataset.move, s.value, 'select'); });
board.addEventListener('click', (e) => { const b = e.target.closest('button[data-open]'); if (b) openDetail(b.dataset.open); });
let dragId = null;
board.addEventListener('dragstart', (e) => { const c = e.target.closest('.card'); if (!c) return; dragId = c.dataset.id; c.classList.add('drag'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); });
board.addEventListener('dragend', () => { dragId = null; document.querySelectorAll('.drag, .over').forEach((x) => x.classList.remove('drag', 'over')); });
board.addEventListener('dragover', (e) => { const c = e.target.closest('.col'); if (c && dragId) { e.preventDefault(); document.querySelectorAll('.over').forEach((x) => x !== c && x.classList.remove('over')); c.classList.add('over'); } });
board.addEventListener('drop', (e) => { const c = e.target.closest('.col'); if (c && dragId) { e.preventDefault(); move(dragId, c.dataset.stage); } });

function openDetail(id) {
  const a = apps.find((x) => x.id === id);
  $('d-title').textContent = `${a.company} · ${a.role}`;
  $('d-meta').textContent = `${a.loc} · currently ${stageById[a.stage].name}`;
  $('d-timeline').innerHTML = a.timeline.slice().sort((x, y) => x.at - y.at).map((t) => `<li><strong>${fmtDate(t.at)}</strong> · ${esc(t.text)}</li>`).join('');
  $('detail').showModal();
}

/* ---------- Action Center ---------- */
function computeActions() {
  const t = today0(), out = [];
  for (const a of apps) {
    const push = (kind, title, why, due, late) => { const key = `${kind}`; if (a.dismissed[key]) return; if (a.snoozed[key] && a.snoozed[key] > t) return; out.push({ id: a.id, key, title, why, due, late }); };
    if (a.task && a.task.due < t) push('task', `${a.company}: ${a.task.text}`, `Task was due ${fmtDate(a.task.due)} (${rel(a.task.due)})`, a.task.due, true);
    else if (a.task && a.task.due - t <= 3 * DAY) push('task', `${a.company}: ${a.task.text}`, `Task due ${fmtDate(a.task.due)} (${rel(a.task.due)})`, a.task.due, false);
    if (a.deadline && a.deadline - t <= 7 * DAY && ['saved', 'prep'].includes(a.stage)) push('deadline', `${a.company}: application closes soon`, `Deadline ${fmtDate(a.deadline)} (${rel(a.deadline)}) and still in ${stageById[a.stage].name}`, a.deadline, a.deadline - t <= 2 * DAY);
    if (a.interview && a.interview.at - t <= 7 * DAY && a.interview.at >= t) push('interview', `${a.company}: prepare for ${a.interview.label.toLowerCase()}`, `Interview ${fmtDate(a.interview.at)} (${rel(a.interview.at)})`, a.interview.at, false);
    if (a.stage === 'applied' && a.applied && t - a.applied >= 10 * DAY) push('quiet', `${a.company}: consider a follow-up`, `Applied ${fmtDate(a.applied)} (${rel(a.applied)}) with no stage change since`, a.applied, false);
  }
  return out.sort((x, y) => x.due - y.due);
}
function renderActions() {
  const list = computeActions();
  $('action-count').textContent = String(list.length);
  $('actions').innerHTML = list.map((x, i) => `<li class="${x.late ? 'late' : ''}"><div><strong>${esc(x.title)}</strong><span class="why">${esc(x.why)}</span></div><div class="btns"><button type="button" data-snooze="${i}">Snooze 3 days</button><button type="button" data-dismiss="${i}">Dismiss</button></div></li>`).join('');
  $('actions-empty').hidden = list.length > 0;
  $('actions')._list = list;
}
$('actions').addEventListener('click', (e) => {
  const list = $('actions')._list; const sn = e.target.closest('[data-snooze]'), di = e.target.closest('[data-dismiss]');
  const idx = sn ? sn.dataset.snooze : di?.dataset.dismiss; if (idx == null) return;
  const item = list[idx], a = apps.find((x) => x.id === item.id);
  if (sn) a.snoozed[item.key] = today0() + 3 * DAY; else a.dismissed[item.key] = true;
  save(); renderActions(); $('actions').querySelector('button')?.focus();
});

/* ---------- Evidence check (same rule as src/lib/ai/grounding.ts: normalize, min length, verbatim containment) ---------- */
const RESUME = `Jordan Rivera (sample résumé, invented)

PROJECTS
Course scheduler: built a web app in TypeScript and React that lets
students compare class schedules; reduced planning time for a
12-person study group from an hour to ten minutes.
Campus bike share dashboard: wrote Python scripts that cleaned
trip data and produced weekly charts for the club officers.

EXPERIENCE
Library help desk, student assistant: answered patron questions,
trained 4 new staff members and kept the returns queue under
a day's backlog during finals week.`;
const normalize = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();
function locateQuote(quote, sources) {
  if (!quote) return null;
  const q = normalize(quote);
  if (q.length < 8) return null;
  for (const s of sources) if (normalize(s.text).includes(q)) return s.label;
  return null;
}
const SOURCES = [{ label: 'Sample résumé', text: RESUME }];
const QUOTES = [
  'built a web app in TypeScript and React',
  'trained 4 new staff members',
  'led a team of 20 engineers to ship a payments platform',
  'Python scripts',
  'reduced planning time for a 12-person study group from an hour to ten minutes',
];
$('resume').textContent = RESUME;
const verdict = (q) => { const hit = locateQuote(q, SOURCES); return hit ? `<span class="verdict v-ok">Found in ${esc(hit)}: shown</span>` : `<span class="verdict v-no">${normalize(q).length < 8 ? 'Too short to count as evidence: dropped' : 'Not found in any source: dropped'}</span>`; };
$('quotes').innerHTML = QUOTES.map((q) => `<li><q>${esc(q)}</q>${verdict(q)}</li>`).join('');
$('own').addEventListener('input', (e) => { $('own-result').innerHTML = e.target.value ? `<q>${esc(e.target.value)}</q> ${verdict(e.target.value)}` : ''; });

/* ---------- Tabs, search, add, reset ---------- */
const tabs = [...document.querySelectorAll('[role="tab"]')];
function showTab(t) {
  for (const x of tabs) { const on = x === t; x.setAttribute('aria-selected', String(on)); x.tabIndex = on ? 0 : -1; $(x.getAttribute('aria-controls')).hidden = !on; }
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => showTab(t));
  t.addEventListener('keydown', (e) => {
    const n = e.key === 'ArrowRight' ? (i + 1) % tabs.length : e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : -1;
    if (n >= 0) { e.preventDefault(); tabs[n].focus(); showTab(tabs[n]); }
  });
});
$('q').addEventListener('input', (e) => { query = e.target.value; render(); });
$('reset').addEventListener('click', () => { apps = seed(); save(); render(); $('board-status').textContent = 'Sample data reset.'; });
$('add').addEventListener('click', () => { $('newform').reset(); $('newapp').showModal(); });
$('newform').addEventListener('submit', (e) => {
  const v = e.submitter?.value; if (v !== 'ok') return;
  const f = new FormData($('newform'));
  const company = String(f.get('company')).trim(), role = String(f.get('role')).trim();
  if (!company || !role) return;
  apps.push({ id: 'a' + Date.now(), company, role, loc: 'Not set', stage: 'saved', timeline: [{ at: Date.now(), text: 'Saved manually' }], dismissed: {}, snoozed: {} });
  save(); render(); $('board-status').textContent = `${company} added to Saved.`;
});
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest('input, select, textarea, dialog')) return;
  if (e.key === '/') { e.preventDefault(); showTab(tabs[0]); $('q').focus(); }
  if (e.key === 'n') { e.preventDefault(); $('add').click(); }
});
render();
