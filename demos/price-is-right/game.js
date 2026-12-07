// Rho Price Is Right: solo round simulation.
// pointsFor() and the tier defaults are ported from lib/engine.ts and lib/types.ts in Dhasvanth-mg/REI-Price-is-right.
// Property facts (city, type, beds, baths, size, asking price) come from lib/properties.ts. No photos, addresses or multiplayer here.

const $ = (id) => document.getElementById(id);
const settings = { thresholds: [2, 5, 10, 20], points: [10, 7, 5, 2], exactBonus: 5, finalMultiplier: 2, closestUnder: false, roundSeconds: 45 };

const PROPS = [
  { city: 'State College, PA', cat: 'Happy Valley', type: 'Manufactured home', beds: 4, baths: 3, size: '2,184 sq ft', price: 319900, hue: 28 },
  { city: 'State College, PA', cat: 'Happy Valley', type: 'Duplex', beds: 2, baths: 4, size: '2,088 sq ft', price: 399000, hue: 40 },
  { city: 'Pittsburgh, PA', cat: 'Pennsylvania', type: 'Residential', beds: 4, baths: 3, size: '3,500 sq ft', price: 1200000, hue: 8 },
  { city: 'Lancaster, PA', cat: 'Pennsylvania', type: 'Single-family home', beds: 4, baths: 3, size: '2,768 sq ft', price: 700000, hue: 100 },
  { city: 'Philadelphia, PA', cat: 'Pennsylvania', type: 'Luxury condominium', beds: 3, baths: 4, size: '2,210 sq ft', price: 2590000, hue: 262 },
  { city: 'Chicago, IL', cat: 'Coast to coast', type: 'Single-family residence', beds: 3, baths: 3, size: '1,100 sq ft', price: 499900, hue: 205 },
  { city: 'Miami, FL', cat: 'Coast to coast', type: 'Single-family residence', beds: 3, baths: 2, size: '1,210 sq ft', price: 750000, hue: 172 },
  { city: 'Los Angeles, CA', cat: 'Coast to coast', type: 'Single-family home', beds: 3, baths: 2, size: '1,736 sq ft', price: 1050000, hue: 20 },
  { city: 'New York, NY', cat: 'Coast to coast', type: 'Luxury condominium', beds: 1, baths: 1, size: '696 sq ft', price: 2475000, hue: 290 },
  { city: 'Exumas, Bahamas', cat: 'The grand finale', type: 'Private island', beds: 6, baths: 7, size: '14 acres', price: 15900000, hue: 190 },
];

// Ported scoring (same logic as lib/engine.ts pointsFor).
function pointsFor(amount, price, s, final = false) {
  const error = (Math.abs(amount - price) / price) * 100;
  const tier = s.thresholds.findIndex((t) => error <= t + 1e-10);
  const base = s.closestUnder && amount > price ? 0 : (tier < 0 ? 0 : s.points[tier]) + (amount === price ? s.exactBonus : 0);
  return { error, tier, base, points: base * (final ? s.finalMultiplier : 1) };
}

const usd = (n) => '$' + Math.round(n).toLocaleString('en-US');
const MIN = 100000, MAX = 20000000;
const fromSlider = (v) => Math.round(MIN * (MAX / MIN) ** (v / 1000) / 1000) * 1000;
const toSlider = (n) => Math.round(1000 * Math.log(Math.max(MIN, Math.min(MAX, n)) / MIN) / Math.log(MAX / MIN));

let round = 0, total = 0, results = [], locked = false, timerId = null, deadline = 0;

function artSvg(p) {
  const h = p.hue;
  const c1 = `hsl(${h} 45% 22%)`, c2 = `hsl(${(h + 40) % 360} 55% 38%)`, c3 = `hsl(${h} 70% 82%)`;
  const island = p.type === 'Private island';
  const body = island
    ? `<ellipse cx="320" cy="270" rx="190" ry="34" fill="${c3}" opacity="0.9"/><path d="M180 262 q60 -70 140 -50 q80 -30 150 48z" fill="hsl(${h + 20} 40% 30%)"/><circle cx="470" cy="90" r="46" fill="${c3}" opacity="0.8"/>`
    : `<rect x="150" y="150" width="${200 + p.beds * 20}" height="130" rx="4" fill="${c3}" opacity="0.92"/><path d="M${130} 152 L${250 + p.beds * 10} 70 L${370 + p.beds * 20} 152z" fill="${c1}" opacity="0.95"/><rect x="${230 + p.beds * 8}" y="200" width="40" height="80" fill="${c2}"/><rect x="175" y="180" width="38" height="34" fill="${c1}" opacity="0.7"/><rect x="${290 + p.beds * 14}" y="180" width="38" height="34" fill="${c1}" opacity="0.7"/>`;
  return `<svg viewBox="0 0 640 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${c1}"/></linearGradient></defs><rect width="640" height="400" fill="url(#g)"/><rect y="280" width="640" height="120" fill="${c1}" opacity="0.85"/>${body}</svg>`;
}

function show() {
  const p = PROPS[round];
  locked = false;
  $('round-h').textContent = `Round ${round + 1} of ${PROPS.length}${round === PROPS.length - 1 ? ' · final round, double points' : ''}`;
  $('city').textContent = p.city;
  $('kind').textContent = `${p.cat} · ${p.type}`;
  $('facts').innerHTML = [['Beds', p.beds], ['Baths', p.baths], ['Size', p.size]].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  const art = $('art'); art.innerHTML = artSvg(p); art.setAttribute('aria-label', `Illustration for ${p.type} in ${p.city} (generated, not a listing photo)`);
  $('amount').value = ''; $('slider').value = 400; $('amount').disabled = false; $('slider').disabled = false; $('lock').disabled = false;
  $('reveal').hidden = true;
  $('amount').focus({ preventScroll: true });
  startTimer();
}
function startTimer() {
  clearInterval(timerId); $('bar').style.width = '0%';
  if (!$('timer').checked) return;
  deadline = Date.now() + settings.roundSeconds * 1000;
  timerId = setInterval(() => {
    const left = deadline - Date.now();
    $('bar').style.width = `${Math.min(100, 100 * (1 - left / (settings.roundSeconds * 1000)))}%`;
    if (left <= 0) { clearInterval(timerId); lock(true); }
  }, 100);
}
function readAmount() { const n = Number(String($('amount').value).replace(/[^0-9]/g, '')); return Number.isFinite(n) ? n : 0; }
function lock(auto = false) {
  if (locked) return;
  const amount = readAmount();
  if (!amount) { if (auto) { $('amount').value = String(fromSlider($('slider').value)); } else { $('hint').textContent = 'Enter a price greater than zero first.'; $('amount').focus(); return; } }
  locked = true; clearInterval(timerId);
  const a = readAmount(), p = PROPS[round], final = round === PROPS.length - 1;
  const r = pointsFor(a, p.price, { ...settings, closestUnder: $('under').checked }, final);
  total += r.points; results.push({ p, a, r, final });
  $('amount').disabled = $('slider').disabled = $('lock').disabled = true;
  const why = r.base === 0 && $('under').checked && a > p.price ? 'Over the price, and “closest without going over” is on, so this round scores 0.'
    : r.tier < 0 ? `Off by more than ${settings.thresholds.at(-1)}%, so no tier is reached.`
    : `Within ${settings.thresholds[r.tier]}% earns ${settings.points[r.tier]} points${a === p.price ? ` plus an exact-guess bonus of ${settings.exactBonus}` : ''}${final ? ', doubled for the final round' : ''}.`;
  $('reveal').hidden = false;
  $('reveal').innerHTML = `<h3>${a === p.price ? 'Exactly right!' : a > p.price ? 'You guessed high.' : 'You guessed low.'}</h3>
    <div class="grid"><div><span>Asking price</span><b>${usd(p.price)}</b></div><div><span>Your guess</span><b>${usd(a)}</b></div><div><span>Off by</span><b>${r.error.toFixed(1)}%</b></div><div><span>Points</span><b>+${r.points}</b></div><div><span>Total</span><b>${total}</b></div></div>
    <p class="why">${why}</p>
    <button class="b" id="next" type="button">${round === PROPS.length - 1 ? 'See final score' : 'Next property'}</button>`;
  $('next').focus();
  $('next').addEventListener('click', next);
}
function next() {
  if (round === PROPS.length - 1) return finish();
  round++; show(); window.scrollTo?.(0, 0); document.querySelector('.demo-main').scrollTo?.({ top: 0 });
}
function finish() {
  $('play').hidden = true; $('done').hidden = false;
  const max = PROPS.length * (settings.points[0] + settings.exactBonus) + (settings.points[0] + settings.exactBonus) * (settings.finalMultiplier - 1);
  $('total').textContent = `${total} points`;
  $('rows').innerHTML = results.map((x, i) => `<tr><td>${i + 1}${x.final ? ' (×2)' : ''}</td><td>${x.p.city}</td><td>${usd(x.a)}</td><td>${usd(x.p.price)}</td><td>${x.r.error.toFixed(1)}%</td><td>${x.r.points}</td></tr>`).join('');
  $('done-h').focus?.(); $('done-h').setAttribute('tabindex', '-1'); $('done-h').focus();
}
function reset() { round = 0; total = 0; results = []; $('done').hidden = true; $('play').hidden = false; show(); }

$('guess').addEventListener('submit', (e) => { e.preventDefault(); lock(); });
$('amount').addEventListener('input', () => {
  const n = readAmount();
  $('amount').value = n ? n.toLocaleString('en-US') : '';
  if (n) $('slider').value = toSlider(n);
});
$('slider').addEventListener('input', () => { $('amount').value = fromSlider($('slider').value).toLocaleString('en-US'); });
$('timer').addEventListener('change', () => { if (!locked) startTimer(); });
$('again').addEventListener('click', reset);
show();
