// Static site generator: data/*.json + src/ + demos/ + public/  ->  dist/
// No framework. `npm run build` (set BASE_PATH=/repo for a GitHub project site).
import { readFile, writeFile, mkdir, rm, cp, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const BASE = (process.env.BASE_PATH ?? '').replace(/\/$/, '');
const readJson = async (p) => JSON.parse(await readFile(path.join(ROOT, p), 'utf8'));

const site = await readJson('data/site.json');
const { projects: rawProjects } = await readJson('data/projects.json');
const images = await readJson('data/images.generated.json');
const SITE_URL = process.env.SITE_URL ?? site.url;

const u = (p) => BASE + p;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/* ---------- Validation: fail the build instead of shipping a broken or inaccurate page ---------- */
const errors = [];
const fail = (m) => errors.push(m);
const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(n >> 16) + 0.7152 * f((n >> 8) & 255) + 0.0722 * f(n & 255);
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const KINDS = {
  hosted: { label: 'Hosted here', filter: 'try', blurb: 'Hosted on this site, exactly as built' },
  simulation: { label: 'Simulation', filter: 'try', blurb: 'Browser re-creation hosted on this site (sample data)' },
  external: { label: 'Live elsewhere', filter: 'live', blurb: 'Presented through an existing live deployment' },
  walkthrough: { label: 'Walkthrough', filter: 'walk', blurb: 'Screenshots and a write-up' },
  none: { label: 'Source only', filter: 'src', blurb: 'Source code and a write-up' },
};
const slugs = new Set();
for (const p of rawProjects) {
  const w = `[${p.slug}]`;
  if (slugs.has(p.slug)) fail(`${w} duplicate slug`);
  slugs.add(p.slug);
  for (const k of ['title', 'tagline', 'summary', 'tier', 'collab', 'role', 'roleDetail', 'status', 'theme', 'links', 'demo', 'what', 'contribution', 'period', 'categories', 'languages'])
    if (p[k] == null) fail(`${w} missing ${k}`);
  if (!KINDS[p.demo?.kind]) fail(`${w} unknown demo.kind ${p.demo?.kind}`);
  if (p.links?.private) { if (p.links.source) fail(`${w} private projects must not have links.source`); } else if (!p.links?.source?.startsWith('https://github.com/')) fail(`${w} links.source must be a GitHub URL`);
  const t = p.theme ?? {};
  if (contrast(t.fg, t.bg) < 4.5) fail(`${w} theme fg/bg contrast ${contrast(t.fg, t.bg).toFixed(2)} < 4.5`);
  if (contrast(t.accent, t.bg) < 4.5) fail(`${w} theme accent/bg contrast ${contrast(t.accent, t.bg).toFixed(2)} < 4.5`);
  for (const v of p.visuals ?? []) if (!images[v.id]) fail(`${w} unknown image ${v.id}`);
  for (const id of p.preview ?? []) if (!images[id]) fail(`${w} unknown preview image ${id}`);
  if (['hosted', 'simulation'].includes(p.demo?.kind) && p.demo.route !== `/demos/${p.slug}/`) fail(`${w} demo.route should be /demos/${p.slug}/`);
}
const projects = rawProjects.slice().sort((a, b) => a.order - b.order);
const featured = projects.filter((p) => p.tier === 'featured');
const byDemo = projects.filter((p) => p.demo.route);

/* ---------- Helpers ---------- */
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
function endDate(period) {
  const year = period.match(/(\d{4})\s*$/)?.[1];
  const tail = period.split('–').pop().trim();
  const m = tail.match(/([A-Z][a-z]{2})\w* (\d{1,2})/);
  if (!year || !m) { fail(`cannot parse period "${period}"`); return '0000-00-00'; }
  return `${year}-${String(MONTHS[m[1]] + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}
const collabLabel = { solo: 'Solo repo', contributor: 'Collaborative · contributor', fork: 'Fork' };

function picture(id, { alt, sizes = '100vw', priority = false, cls = '' } = {}) {
  const im = images[id];
  const srcset = im.variants.map((v) => `${u('/img/' + v.file)} ${v.width}w`).join(', ');
  const big = im.variants.at(-1);
  return `<img${cls ? ` class="${cls}"` : ''} src="${u('/img/' + big.file)}" srcset="${srcset}" sizes="${sizes}" width="${big.width}" height="${big.height}" alt="${esc(alt ?? '')}" ${priority ? 'fetchpriority="high"' : 'loading="lazy" decoding="async"'}>`;
}
function stage(p, { sizes, priority = false, vt = false, cls = '' } = {}) {
  const ids = p.preview?.length ? p.preview : p.visuals.map((v) => v.id).slice(0, 1);
  const alts = Object.fromEntries(p.visuals.map((v) => [v.id, v.alt]));
  const n = ids.length;
  const frames = ids.map((id, i) => `<div class="stage__frame" style="--i:${i}">${picture(id, { alt: i === 0 ? (alts[id] ?? p.title) : '', sizes, priority: priority && i === 0 })}</div>`).join('');
  const style = `--t-bg:${p.theme.bg};--t-fg:${p.theme.fg};--t-accent:${p.theme.accent};--n:${n}${vt ? `;view-transition-name:p-${p.slug}` : ''}`;
  return `<div class="stage${n === 1 ? ' stage--single' : ''} ${cls}" ${n > 1 ? `data-n="${n}" ` : ''}style="${style}"><div class="stage__frames">${frames}</div></div>`;
}
const tag = (t, strong = false) => `<li class="tag${strong ? ' tag--strong' : ''}">${esc(t)}</li>`;
const kindTag = (p) => tag(p.links.private ? 'Private repo' : KINDS[p.demo.kind].label, ['hosted', 'simulation'].includes(p.demo.kind));
function primaryAction(p) {
  if (p.demo.route) return { href: u(p.demo.route), text: p.demo.cta };
  if (p.links.live) return { href: p.links.live, text: p.demo.kind === 'external' ? p.demo.cta : 'Open the live site', external: true };
  if (p.demo.kind === 'walkthrough') return { href: u(`/projects/${p.slug}/#walk`), text: p.demo.cta };
  return null;
}
const link = (a, text) => `<a class="btn${a.solid ? ' btn--solid' : ''}" href="${esc(a.href)}"${a.external ? ' target="_blank" rel="noopener noreferrer"' : ''}>${text}${a.external ? ' <span aria-hidden="true">↗</span><span class="sr-only"> (opens in a new tab)</span>' : ' <span class="arrow" aria-hidden="true">→</span>'}</a>`;

function layout({ title, description, body, path: pagePath, nav = '', bodyClass = '', themeStyle = '', jsonld = '', ogImage = '/og.png' }) {
  const full = title === site.name ? title : `${title} · ${site.name}`;
  const canonical = SITE_URL.replace(/\/$/, '') + BASE + pagePath;
  const navItem = (href, label, key) => `<a href="${u(href)}"${nav === key ? ' aria-current="page"' : ''}>${label}</a>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:title" content="${esc(full)}"><meta property="og:description" content="${esc(description)}"><meta property="og:type" content="website"><meta property="og:url" content="${esc(canonical)}"><meta property="og:image" content="${esc(SITE_URL.replace(/\/$/, '') + BASE + ogImage)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f2eee4">
<link rel="icon" href="${u('/favicon.svg')}" type="image/svg+xml">
<link rel="preload" href="${u('/assets/fonts/bricolage-grotesque-latin-wght-normal.woff2')}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${u('/assets/styles.css')}">
<script src="${u('/assets/app.js')}" defer></script>
${jsonld}
</head>
<body class="${bodyClass}" style="${themeStyle}">
<a class="skip" href="#main">Skip to content</a>
<div class="wrap">
<header class="site-header">
  <a class="brand" href="${u('/')}">DV <span>Dhasvanth M. G.</span></a>
  <nav class="site-nav" aria-label="Main">
    ${navItem('/#work', 'Work', 'home')}${navItem('/projects/', 'Archive', 'archive')}${navItem('/demos/', 'Demos', 'demos')}
    <a href="${esc(site.github)}" target="_blank" rel="noopener noreferrer">GitHub ↗<span class="sr-only"> (opens in a new tab)</span></a>
  </nav>
</header>
</div>
<main id="main">
${body}
</main>
<div class="wrap">
<footer class="site-footer">
  <div>
    <p><strong>${esc(site.name)}</strong> (DV). Every project here was checked against its public GitHub repository on ${esc(site.audited)}.</p>
    <p>Demos labelled “Simulation” are small browser re-creations with sample data, not the real apps. ${esc(site.auditNote.split('. ').slice(1).join('. '))}</p>
  </div>
  <p><a href="${esc(site.github)}" target="_blank" rel="noopener noreferrer">github.com/${esc(site.githubHandle)} ↗</a><br><a href="${u('/demos/')}">What is hosted here</a></p>
</footer>
</div>
</body>
</html>`;
}

/* ---------- Pages ---------- */
const pages = []; // {path, html}
const add = (p, html) => pages.push({ path: p, html });

// Hosting table (used on home + demos page)
function hostingTable() {
  const rows = projects.map((p) => {
    const a = p.demo.route ? `<a href="${u(p.demo.route)}">${esc(p.demo.route)}</a>` : p.links.live ? `<a href="${esc(p.links.live)}" target="_blank" rel="noopener noreferrer">${esc(p.links.live.replace('https://', ''))} ↗</a>` : '<span>none</span>';
    return `<tr><td><a href="${u('/projects/' + p.slug + '/')}">${esc(p.title)}</a></td><td>${esc(p.links.private ? "Write-up only; the repository is private" : KINDS[p.demo.kind].blurb)}</td><td>${a}</td></tr>`;
  }).join('');
  return `<div class="table-wrap"><table><caption class="sr-only">How each project is presented</caption><thead><tr><th scope="col">Project</th><th scope="col">How it is presented</th><th scope="col">Where</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// Home
{
  const tryCards = byDemo.map((p) => {
    const first = p.preview[0] ?? p.visuals[0].id;
    return `<li><a class="try-card" href="${u(p.demo.route)}" style="--t-bg:${p.theme.bg}"><span class="try-card__thumb">${picture(first, { alt: '', sizes: '84px' })}</span><span><b>${esc(p.title)}</b><small>${esc(p.demo.label)} · ${esc(KINDS[p.demo.kind].label)}</small></span></a></li>`;
  }).join('');
  const rows = featured.map((p, i) => {
    const pa = primaryAction(p);
    const second = pa.href.includes('#walk') ? '' : link({ href: u(`/projects/${p.slug}/`) }, 'Read the breakdown');
    return `<article class="work reveal" style="--t-bg:${p.theme.bg}">
  ${stage(p, { sizes: '(max-width: 860px) 92vw, 700px', vt: true, priority: i === 0 })}
  <div class="work__body">
    <p class="work__num">${String(i + 1).padStart(2, '0')} · ${esc(p.period)}</p>
    <h3><a href="${u('/projects/' + p.slug + '/')}">${esc(p.title)}</a></h3>
    <p class="tagline">${esc(p.tagline)}</p>
    <ul class="tags">${kindTag(p)}${tag(collabLabel[p.collab])}${p.categories.slice(0, 2).map((c) => tag(c)).join('')}</ul>
    <div class="work__actions">${link({ ...pa, solid: true }, esc(pa.text))}${second}</div>
    ${['simulation'].includes(p.demo.kind) ? `<p class="work__fine">Simulation: a small browser re-creation with sample data, not the real app.</p>` : ''}
  </div>
</article>`;
  }).join('\n');
  const archiveCount = projects.length;
  const body = `<div class="wrap">
<section class="hero" aria-labelledby="top">
  <p class="label">Portfolio · things I have built</p>
  <h1 id="top">Dhasvanth Muthukumar Gokila <span class="dv">DV</span></h1>
  <p class="intro">${esc(site.intro)}</p>
  <div class="try" aria-labelledby="try-h">
    <p class="label" id="try-h">Try one now</p>
    <ul>${tryCards}</ul>
  </div>
</section>
<section id="work" aria-labelledby="work-h">
  <div class="section-head"><h2 id="work-h">Featured work</h2><p class="mono">${featured.length} projects · newest work first in the archive</p></div>
  ${rows}
</section>
<section class="archive-teaser reveal" aria-labelledby="arch-h">
  <div><p class="label" style="color:#cfc9b9">Archive</p><h2 id="arch-h">${archiveCount} projects, searchable</h2></div>
  <div><p>Smaller tools, earlier experiments and a collaborative project. Filter by what you can try, language or category.</p><a class="btn" href="${u('/projects/')}">Search the archive <span class="arrow" aria-hidden="true">→</span></a></div>
</section>
<section class="hosting" aria-labelledby="host-h">
  <h2 id="host-h">What is hosted here, and what is not</h2>
  <p>${esc(site.auditNote)}</p>
  ${hostingTable()}
</section>
</div>`;
  const jsonld = `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'Person', name: site.name, alternateName: 'DV', url: SITE_URL, sameAs: [site.github] })}</script>`;
  add('/', layout({ title: site.name, description: site.description, body, path: '/', nav: 'home', jsonld }));
}

// Archive
{
  const allCats = [...new Set(projects.flatMap((p) => p.categories))].sort();
  const allLangs = [...new Set(projects.flatMap((p) => p.languages))].sort();
  const demoOpts = [['try', 'Try it on this site'], ['live', 'Live elsewhere'], ['walk', 'Walkthrough'], ['src', 'Source only']];
  const rows = projects.map((p) => {
    const text = [p.title, p.tagline, p.summary, ...p.categories, ...p.languages, ...p.stack, p.role, collabLabel[p.collab], KINDS[p.demo.kind].label].join(' ').toLowerCase();
    const first = p.preview?.[0] ?? p.visuals?.[0]?.id;
    const thumb = first ? picture(first, { alt: '', sizes: '120px' }) : esc(p.title.slice(0, 1));
    return `<li class="row" style="--t-bg:${p.theme.bg};--t-fg:${p.theme.fg}" data-text="${esc(text)}" data-demo="${KINDS[p.demo.kind].filter}" data-cats="${esc(p.categories.join('|'))}" data-langs="${esc(p.languages.join('|'))}" data-role="${p.collab}" data-date="${endDate(p.period)}" data-order="${p.order}" data-title="${esc(p.title.toLowerCase())}">
  <div class="row__thumb" aria-hidden="true">${thumb}</div>
  <div><h2><a href="${u('/projects/' + p.slug + '/')}">${esc(p.title)}</a></h2><p>${esc(p.tagline)}</p><ul class="tags">${p.tier === 'featured' ? tag('Featured', true) : ''}${kindTag(p)}${tag(collabLabel[p.collab])}</ul></div>
  <div class="row__meta"><span>${esc(p.period)}</span><span>${esc(p.languages.join(', '))}</span><span>${esc(p.categories.join(' · '))}</span></div>
</li>`;
  }).join('\n');
  const opts = (list, all) => `<option value="">${all}</option>` + list.map((x) => (Array.isArray(x) ? `<option value="${esc(x[0])}">${esc(x[1])}</option>` : `<option value="${esc(x)}">${esc(x)}</option>`)).join('');
  const body = `<div class="wrap">
<div class="page-title"><p class="label">Archive</p><h1>Everything I can verify</h1><p>${projects.length} projects. Each links to a permanent page with what it does, what I contributed and where the code is. Search or filter below.</p></div>
<form id="filters" class="filters" role="search" aria-label="Filter projects" action="${u('/projects/')}" method="get">
  <label class="wide">Search<input type="search" name="q" placeholder="Try “spotify”, “python” or “game”" autocomplete="off"></label>
  <label>Can I try it?<select name="demo">${opts(demoOpts, 'Any')}</select></label>
  <label>Category<select name="cat">${opts(allCats, 'All')}</select></label>
  <label>Language<select name="lang">${opts(allLangs, 'All')}</select></label>
  <label>My role<select name="role">${opts([['solo', 'Solo repo'], ['contributor', 'Contributor']], 'Any')}</select></label>
  <label>Sort<select name="sort"><option value="featured">Featured first</option><option value="new">Most recent work</option><option value="az">A to Z</option></select></label>
</form>
<div class="filters-bar"><p class="count" id="count" role="status" aria-live="polite">${projects.length} of ${projects.length} projects</p><button type="button" class="linklike" id="clear">Clear filters</button></div>
<ul class="rows" id="rows">${rows}</ul>
<p class="empty" id="empty" hidden>No project matches those filters. Try clearing one.</p>
</div>`;
  add('/projects/', layout({ title: 'Project archive', description: `Searchable archive of ${projects.length} projects by ${site.name}, with filters for demos, languages and categories.`, body, path: '/projects/', nav: 'archive' }));
}

// Detail pages
for (const [idx, p] of projects.entries()) {
  const pa = primaryAction(p);
  const isFeat = p.tier === 'featured';
  const themeStyle = `--t-bg:${p.theme.bg};--t-fg:${p.theme.fg};--t-accent:${p.theme.accent}`;
  const linksList = [
    p.demo.route && `<li><a href="${u(p.demo.route)}">${esc(p.demo.label)} (${esc(KINDS[p.demo.kind].label.toLowerCase())})</a></li>`,
    p.links.live && `<li><a href="${esc(p.links.live)}" target="_blank" rel="noopener noreferrer">Live site ↗</a></li>`,
    p.links.private ? `<li>Source: private repository</li>` : `<li><a href="${esc(p.links.source)}" target="_blank" rel="noopener noreferrer">Source on GitHub ↗</a></li>`,
    p.links.release && `<li><a href="${esc(p.links.release)}" target="_blank" rel="noopener noreferrer">GitHub release ↗</a></li>`,
    ...(p.links.docs ?? []).map((d) => `<li><a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">${esc(d.label)} ↗</a></li>`),
  ].filter(Boolean).join('');
  const facts = (p.facts ?? []).map((f) => `<dt>${esc(f.k)}</dt><dd>${esc(f.v)}</dd>`).join('');
  const gallery = p.visuals.length ? `<h2 id="walk">${p.demo.kind === 'walkthrough' ? 'Walkthrough' : 'Screenshots'}</h2>
<ul class="gallery" aria-label="Screenshots, scroll sideways">${p.visuals.map((v) => {
    const big = images[v.id].variants.at(-1);
    return `<li><figure><button type="button" data-full="${u('/img/' + big.file)}" data-alt="${esc(v.alt)}" data-caption="${esc(v.caption)}" aria-label="Enlarge: ${esc(v.caption)}">${picture(v.id, { alt: v.alt, sizes: '(max-width: 800px) 86vw, 760px' })}</button><figcaption>${esc(v.caption)}</figcaption></figure></li>`;
  }).join('')}</ul>` : '';
  const decision = p.decision ? `<h2>A decision worth highlighting</h2><div class="decision"><h3>${esc(p.decision.title)}</h3><p>${esc(p.decision.body)}</p><p><a href="${esc(p.decision.source.url)}" target="_blank" rel="noopener noreferrer">Read it in the source: ${esc(p.decision.source.label)} ↗</a></p></div>` : '';
  const breakdown = p.breakdown?.length ? `<h2>Technical breakdown</h2>${p.breakdown.map((b) => `<h3>${esc(b.h)}</h3><p>${esc(b.p)}</p>`).join('')}` : '';
  const prev = featured[(featured.indexOf(p) - 1 + featured.length) % featured.length];
  const next = featured[(featured.indexOf(p) + 1) % featured.length];
  const pager = isFeat ? `<nav class="pager" aria-label="More featured work"><a href="${u('/projects/' + prev.slug + '/')}" rel="prev"><span class="mono">← Previous</span><b>${esc(prev.title)}</b></a><a href="${u('/projects/' + next.slug + '/')}" rel="next"><span class="mono">Next →</span><b>${esc(next.title)}</b></a></nav>` : `<nav class="pager" aria-label="Archive"><a href="${u('/projects/')}"><span class="mono">← Back</span><b>Project archive</b></a><a href="${u('/')}"><span class="mono">Home →</span><b>Featured work</b></a></nav>`;
  const body = `<div class="project-hero">
<div class="wrap">
  <p class="crumbs"><a href="${u('/')}">Home</a> <span aria-hidden="true">/</span> <a href="${u(isFeat ? '/#work' : '/projects/')}">${isFeat ? 'Featured work' : 'Archive'}</a> <span aria-hidden="true">/</span> <span aria-current="page">${esc(p.title)}</span></p>
  <h1>${esc(p.title)}</h1>
  <p class="tagline">${esc(p.tagline)}</p>
  <ul class="tags">${kindTag(p)}${tag(collabLabel[p.collab])}${p.categories.map((c) => tag(c)).join('')}</ul>
  <div class="actions">${pa ? link({ ...pa, solid: true }, esc(pa.text)) : ''}${p.links.live && p.demo.route ? link({ href: p.links.live, external: true }, 'Live site') : ''}${p.links.private ? '' : link({ href: p.links.source, external: true }, 'Source')}</div>
  ${p.visuals.length ? `<div class="hero-visual">${stage(p, { sizes: '(max-width: 1240px) 92vw, 1200px', vt: true, priority: true })}</div>` : ''}
</div>
</div>
<div class="wrap">
  <aside class="demo-callout" aria-label="About the demo">
    ${kindTag(p).replace('<li', '<span').replace('</li>', '</span>')}
    <p>${esc(p.demo.note)}</p>
    ${p.demo.route ? `<a class="btn" href="${u(p.demo.route)}">${esc(p.demo.cta)} <span class="arrow" aria-hidden="true">→</span></a>` : ''}
  </aside>
  <div class="content">
    <aside class="aside" aria-label="At a glance">
      <div><h2>My role</h2><p><strong>${esc(p.role)}.</strong> ${esc(p.roleDetail)}</p></div>
      <div><h2>Period</h2><p>${esc(p.period)}</p></div>
      ${facts ? `<div><h2>Verified facts</h2><dl>${facts}</dl></div>` : ''}
      <div><h2>Built with</h2><ul class="tags">${p.stack.map((s) => tag(s)).join('')}</ul></div>
      <div><h2>Links</h2><ul>${linksList}</ul></div>
    </aside>
    <article class="prose">
      <h2>What it does</h2>
      ${p.what.map((x) => `<p>${esc(x)}</p>`).join('')}
      <h2>What I contributed</h2>
      <ul>${p.contribution.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      ${decision}
      ${gallery}
      ${breakdown}
      <h2>Status and limits</h2>
      <p class="limit">${esc(p.status)}</p>
      <p class="mono" style="color:var(--ink-2)">Checked against the repository on ${esc(site.audited)}.</p>
    </article>
  </div>
  ${pager}
</div>
<dialog id="lightbox" class="lightbox" aria-label="Screenshot viewer"><div class="lightbox__inner"><img alt=""><p></p><div class="row-btns"><button type="button" class="btn" data-prev>← Previous</button><button type="button" class="btn" data-next>Next →</button><button type="button" class="btn" data-close>Close</button></div></div></dialog>`;
  const jsonld = `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'SoftwareSourceCode', name: p.title, description: p.summary, ...(p.links.private ? {} : { codeRepository: p.links.source }), programmingLanguage: p.languages, author: { '@type': 'Person', name: site.name } })}</script>`;
  const og = p.visuals.length ? `/img/${images[p.visuals[0].id].variants.at(-1).file}` : '/og.png';
  add(`/projects/${p.slug}/`, layout({ title: p.title, description: p.summary, body, path: `/projects/${p.slug}/`, nav: isFeat ? 'home' : 'archive', themeStyle, jsonld, ogImage: og }));
}

// Demos hub
{
  const items = byDemo.map((p) => `<li class="demo-item"><div>${stage({ ...p, preview: p.preview.slice(0, 1) }, { sizes: '200px' })}</div><div><h2><a href="${u(p.demo.route)}">${esc(p.title)}</a></h2><p>${esc(p.demo.note)}</p><ul class="tags">${kindTag(p)}</ul></div>${link({ href: u(p.demo.route), solid: true }, esc(p.demo.cta))}</li>`).join('');
  const body = `<div class="wrap">
<div class="page-title"><p class="label">Demos</p><h1>Try it here</h1><p>${byDemo.length} demos run on this domain. Each opens full screen with a bar that always leads back (press Esc, or use “Back to portfolio”). The label on each says whether it is the project as built or a simulation.</p></div>
<ul class="demo-list">${items}</ul>
<section class="hosting" aria-labelledby="host-h"><h2 id="host-h">Everything else</h2><p>Windows Dock hooks into Windows Explorer, and the other projects need servers, keys or private data, so they are presented through walkthroughs, existing live deployments or source.</p>${hostingTable()}</section>
</div>`;
  add('/demos/', layout({ title: 'Demos', description: 'Playable and interactive demos hosted on this site, with clear labels for simulations.', body, path: '/demos/', nav: 'demos' }));
}

// 404
add('/404.html', layout({ title: 'Page not found', description: 'Page not found.', path: '/404.html', body: `<div class="wrap"><div class="page-title"><p class="label">404</p><h1>Nothing here</h1><p>That page doesn’t exist. Try the <a href="${u('/')}">home page</a>, the <a href="${u('/projects/')}">archive</a> or the <a href="${u('/demos/')}">demos</a>.</p></div></div>` }));

/* ---------- Write output ---------- */
if (errors.length) { console.error('Build failed:\n - ' + errors.join('\n - ')); process.exit(1); }

await rm(DIST, { recursive: true, force: true });
await mkdir(path.join(DIST, 'assets/fonts'), { recursive: true });
await cp(path.join(ROOT, 'public'), DIST, { recursive: true });
await cp(path.join(ROOT, 'node_modules/@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2'), path.join(DIST, 'assets/fonts/bricolage-grotesque-latin-wght-normal.woff2'));
const css = (await readFile(path.join(ROOT, 'src/styles.css'), 'utf8')).replace('url("/assets/', `url("${BASE}/assets/`) + '\n.sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}\n';
await writeFile(path.join(DIST, 'assets/styles.css'), css);
await cp(path.join(ROOT, 'src/app.js'), path.join(DIST, 'assets/app.js'));
await cp(path.join(ROOT, 'src/demo-shell.css'), path.join(DIST, 'assets/demo-shell.css'));
await cp(path.join(ROOT, 'src/demo-shell.js'), path.join(DIST, 'assets/demo-shell.js'));

for (const pg of pages) {
  const file = pg.path.endsWith('.html') ? path.join(DIST, pg.path) : path.join(DIST, pg.path, 'index.html');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, pg.html);
}

// Demos: copy, then inject the shared shell into every demo entry page.
await cp(path.join(ROOT, 'demos'), path.join(DIST, 'demos'), { recursive: true });
const demoDirs = (await readdir(path.join(ROOT, 'demos'), { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
for (const p of byDemo) if (!demoDirs.includes(p.slug)) throw new Error(`demo folder missing for ${p.slug}`);
for (const dir of demoDirs) {
  const p = projects.find((x) => x.slug === dir);
  if (!p) throw new Error(`demos/${dir} has no matching project in data/projects.json`);
  const file = path.join(DIST, 'demos', dir, 'index.html');
  let html = await readFile(file, 'utf8');
  if (!html.includes('<!--SHELL_HEAD-->') || !html.includes('<!--SHELL_BAR-->')) throw new Error(`demos/${dir}/index.html needs <!--SHELL_HEAD--> and <!--SHELL_BAR-->`);
  const head = `<meta name="robots" content="noindex"><link rel="icon" href="${u('/favicon.svg')}" type="image/svg+xml"><link rel="stylesheet" href="${u('/assets/demo-shell.css')}"><script src="${u('/assets/demo-shell.js')}" defer></script>`;
  const bar = `<header class="demo-bar">
<a class="back" href="${u('/projects/' + p.slug + '/')}"><span aria-hidden="true">←</span> Back to portfolio</a>
<span class="title">${esc(p.title)}</span>
<span class="kind">${esc(KINDS[p.demo.kind].label)}</span>
<button type="button" class="plain" data-toggle-note aria-expanded="true" aria-controls="demo-note">About this demo</button>
${p.links.private ? '' : `<a class="plain" href="${esc(p.links.source)}" target="_blank" rel="noopener noreferrer">Source ↗</a>`}
<a class="plain" href="${u('/')}">Home</a>
<span class="esc-hint mono" style="font:0.72rem ui-monospace,Consolas,monospace">Esc to leave</span>
<p class="demo-note open" id="demo-note"><strong>${esc(KINDS[p.demo.kind].label)}.</strong> ${esc(p.demo.note.replace(/^(Simulation|Hosted as built)\.\s*/, ''))}</p>
</header>`;
  html = html.replace('<!--SHELL_HEAD-->', head).replace('<!--SHELL_BAR-->', bar);
  await writeFile(file, html);
}

// Social image, sitemap, robots, 404 hosting hint, .nojekyll
await sharp(path.join(DIST, 'img', images['lyricscape-gallery'].variants.at(-1).file)).resize(1200, 630, { fit: 'cover', position: 'top' }).png().toFile(path.join(DIST, 'og.png'));
const urls = pages.filter((p) => !p.path.endsWith('.html')).map((p) => p.path);
const origin = SITE_URL.replace(/\/$/, '') + BASE;
await writeFile(path.join(DIST, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((x) => `<url><loc>${origin}${x}</loc></url>`).join('\n')}\n</urlset>\n`);
await writeFile(path.join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /demos/*/app/\nSitemap: ${origin}/sitemap.xml\n`);
await writeFile(path.join(DIST, '.nojekyll'), '');

const total = async (d) => { let n = 0; for (const e of await readdir(d, { withFileTypes: true })) n += e.isDirectory() ? await total(path.join(d, e.name)) : (await stat(path.join(d, e.name))).size; return n; };
console.log(`Built ${pages.length} pages, ${byDemo.length} demos -> dist/ (${(await total(DIST) / 1048576).toFixed(1)} MB, base "${BASE}")`);
