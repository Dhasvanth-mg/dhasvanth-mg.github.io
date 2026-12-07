// End-to-end checks against the built site (dist/). Uses the system Chrome via playwright-core.
// Usage: npm run build && npm test      (or: node tests/site.test.mjs http://localhost:4173 to test a running/live site)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { readFile, mkdir } from 'node:fs/promises';

const external = process.argv[2];
const PORT = 4199;
const ORIGIN = (external ?? `http://localhost:${PORT}`).replace(/\/$/, '');
const SHOTS = process.env.SHOTS_DIR;
let server;
if (!external) {
  server = spawn(process.execPath, ['scripts/serve.mjs', 'dist', String(PORT)], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 800));
}
if (SHOTS) await mkdir(SHOTS, { recursive: true });

const { projects } = JSON.parse(await readFile('data/projects.json', 'utf8'));
const demoProjects = projects.filter((p) => p.demo.route);
let pass = 0; const failures = [];
const ok = (cond, msg) => { if (cond) { pass++; } else { failures.push(msg); console.log('  FAIL', msg); } };
const section = (s) => console.log('\n' + s);

async function getStatus(ctx, url) { for (let i = 0; i < 4; i++) { try { return (await ctx.request.get(url)).status(); } catch (e) { if (i === 3) throw e; await new Promise((r) => setTimeout(r, 700 * (i + 1))); } } }
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

async function open(viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, isMobile: viewport.width < 600, hasTouch: viewport.width < 600, reducedMotion: opts.reducedMotion ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  const errs = [];
  const rawGoto = page.goto.bind(page);
  page.goto = async (url, o) => { for (let i = 0; ; i++) { try { return await rawGoto(url, o); } catch (e) { if (i >= 3 || !/ERR_CONNECTION|ERR_TIMED_OUT|ERR_NETWORK|ECONNRESET/.test(String(e))) throw e; await new Promise((r) => setTimeout(r, 800 * (i + 1))); } } };
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_FAILED|net::ERR/.test(m.text())) errs.push('console: ' + m.text()); });
  page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) errs.push(`HTTP ${r.status()} ${r.url()}`); });
  return { ctx, page, errs };
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
async function noOverflow(page, label) {
  const o = await page.evaluate(() => { const el = document.scrollingElement; return el.scrollWidth - el.clientWidth; });
  ok(o <= 1, `${label}: horizontal overflow of ${o}px`);
}

for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
  section(`== ${label}: home, archive, project pages`);
  const { ctx, page, errs } = await open(vp);
  await page.goto(ORIGIN + '/');
  ok((await page.locator('h1').innerText()).includes('Dhasvanth Muthukumar Gokila'), 'home h1 shows full name');
  ok((await page.locator('.hero .intro').innerText()).length > 40, 'home has a one-sentence intro');
  const tryLinks = await page.locator('.try-card').count();
  ok(tryLinks === demoProjects.length, `home lists ${demoProjects.length} try-it cards (got ${tryLinks})`);
  await noOverflow(page, `${label} home`);
  await shot(page, `${label}-home`);

  // Every internal link on the home page resolves.
  const hrefs = await page.$$eval('a[href]', (as) => [...new Set(as.map((a) => a.href.split('#')[0]))]);
  for (const h of hrefs.filter((h) => h.startsWith(ORIGIN))) {
    const st = await getStatus(ctx, h);
    ok(st === 200, `home link ${h} -> ${st}`);
  }

  // Archive filters
  await page.goto(ORIGIN + '/projects/');
  const total = await page.locator('.row').count();
  ok(total === projects.length, `archive lists all ${projects.length} projects (got ${total})`);
  await page.fill('input[name=q]', 'spotify');
  let visible = await page.locator('.row:visible').count();
  ok(visible >= 2 && visible < total, `search "spotify" narrows results (${visible})`);
  ok((await page.locator('#count').innerText()).startsWith(`${visible} of`), 'result count announces the number');
  ok(page.url().includes('q=spotify'), 'search is reflected in the URL');
  await page.fill('input[name=q]', '');
  await page.selectOption('select[name=demo]', 'try');
  visible = await page.locator('.row:visible').count();
  ok(visible === demoProjects.length, `"Try it on this site" shows ${demoProjects.length} (got ${visible})`);
  await page.selectOption('select[name=demo]', '');
  await page.selectOption('select[name=role]', 'contributor');
  ok((await page.locator('.row:visible').count()) === projects.filter((p) => p.collab === 'contributor').length, 'role filter: contributor');
  await page.selectOption('select[name=role]', '');
  await page.selectOption('select[name=lang]', 'Python');
  const pyN = await page.locator('.row:visible').count();
  ok(pyN === projects.filter((p) => p.languages.includes('Python')).length, `language filter: Python (${pyN})`);
  await page.fill('input[name=q]', 'zzzzqq');
  ok(await page.locator('#empty').isVisible(), 'empty state appears for no matches');
  await page.click('#clear');
  ok((await page.locator('.row:visible').count()) === total, 'Clear filters restores the list');
  await page.goto(ORIGIN + '/projects/?q=game&demo=try'); // deep-linked filters
  ok((await page.locator('.row:visible').count()) >= 1 && (await page.locator('input[name=q]').inputValue()) === 'game', 'deep-linked filters apply on load');
  await noOverflow(page, `${label} archive`);
  await shot(page, `${label}-archive`);

  // Each project page
  for (const p of projects) {
    const r = await page.goto(`${ORIGIN}/projects/${p.slug}/`);
    ok(r.status() === 200, `${p.slug} page 200`);
    ok((await page.locator('h1').innerText()).trim() === p.title, `${p.slug} h1`);
    if (p.links.private) ok((await page.locator('a[href*="github.com/Dhasvanth-mg/"]:not([href$="Dhasvanth-mg"])').count()) === 0, `${p.slug} (private) shows no repo link`);
    else ok((await page.locator(`a[href="${p.links.source}"]`).count()) >= 1, `${p.slug} links to source`);
    if (p.demo.route) ok((await page.locator(`a[href="${p.demo.route}"]`).count()) >= 1, `${p.slug} links to its demo`);
    const bad = await page.$$eval('img', (imgs) => imgs.filter((i) => !i.alt && i.closest('.stage__frame:first-child')).length);
    ok(bad === 0, `${p.slug} first preview image has alt text`);
    await noOverflow(page, `${label} ${p.slug}`);
    if (p.tier === 'featured') await shot(page, `${label}-project-${p.slug}`);
  }
  // lightbox on a gallery page
  await page.goto(`${ORIGIN}/projects/windows-dock/`);
  await page.locator('.gallery button').first().click();
  ok(await page.locator('dialog#lightbox[open]').count() === 1, 'lightbox opens');
  await page.keyboard.press('ArrowRight');
  ok((await page.locator('#lightbox img').getAttribute('alt')).length > 10, 'lightbox shows next image alt text');
  await page.keyboard.press('Escape');
  ok(await page.locator('dialog#lightbox[open]').count() === 0, 'Escape closes lightbox');
  ok(errs.length === 0, `${label}: no console or network errors on site pages: ${errs.slice(0, 3).join(' | ')}`);
  await ctx.close();
}

section('== direct links to every demo route (desktop + mobile)');
for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  for (const p of demoProjects) {
    const { ctx, page, errs } = await open(vp);
    const r = await page.goto(ORIGIN + p.demo.route, { waitUntil: 'networkidle' });
    const tag = `${p.slug}@${vp.width}`;
    ok(r.status() === 200, `${tag} direct link 200`);
    const back = page.locator('.demo-bar a.back');
    ok(await back.isVisible(), `${tag} back-to-portfolio is visible`);
    const box = await back.boundingBox();
    ok(box && box.height >= 44 - 1, `${tag} back link is a 44px target (${box?.height})`);
    ok((await page.locator('.demo-bar .kind').innerText()).length > 3, `${tag} demo is labelled (${await page.locator('.demo-bar .kind').innerText()})`);
    await noOverflow(page, `${tag} demo`);
    const wide = await page.evaluate(() => [...document.querySelectorAll('.demo-main *, .demo-bar *')].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && !el.closest('iframe') && getComputedStyle(el).position !== 'fixed' && !el.closest('.board, .tabs, #resume, pre'); }).slice(0, 4).map((el) => el.tagName + '.' + el.className));
    ok(wide.length === 0, `${tag} nothing in the demo extends past the viewport: ${wide.join(', ')}`);
    await page.waitForTimeout(500);
    await shot(page, `demo-${p.slug}-${vp.width}`);
    ok(errs.length === 0, `${tag} demo has no errors: ${errs.slice(0, 3).join(' | ')}`);
    // Leaving works
    await back.click();
    await page.waitForLoadState('load');
    ok(page.url().endsWith(`/projects/${p.slug}/`), `${tag} back link returns to the project page`);
    await ctx.close();
  }
}

section('== Escape leaves a demo');
{
  const { ctx, page } = await open({ width: 1280, height: 800 });
  await page.goto(ORIGIN + '/demos/price-is-right/');
  await page.locator('.pr-head').click();
  await page.keyboard.press('Escape');
  await page.waitForURL('**/projects/price-is-right/', { timeout: 5000 }).catch(() => {});
  ok(page.url().endsWith('/projects/price-is-right/'), 'Esc returns to the project page');
  await ctx.close();
}

section('== Lyricscape stage');
{
  const { ctx, page, errs } = await open({ width: 1280, height: 800 });
  await page.goto(ORIGIN + '/demos/lyricscape/', { waitUntil: 'networkidle' });
  ok((await page.locator('#songs input').count()) === 3, 'three demo songs');
  await page.click('#big-play');
  await page.waitForTimeout(6000);
  ok((await page.evaluate(() => document.getElementById('audio').currentTime)) > 3, 'audio is playing');
  ok((await page.locator('#r-line').innerText()) !== '–', 'frame inspector shows a line while playing');
  const line1 = await page.locator('#line').innerText();
  ok(line1.length > 5 && line1 !== '…', `caption shows the current lyric line ("${line1}")`);
  await shot(page, 'lyricscape-playing-velvet');
  await page.keyboard.press('2'); await page.waitForTimeout(300); await shot(page, 'lyricscape-block');
  await page.keyboard.press('3'); await page.waitForTimeout(300); await shot(page, 'lyricscape-horizon');
  // Scrubbing is exact: the same seek position yields the same frame inspector output.
  await page.evaluate(() => document.getElementById('audio').pause());
  const seekRead = async (ms) => { await page.fill('#seek', String(ms)); await page.dispatchEvent('#seek', 'input'); await page.waitForFunction(() => !document.getElementById('audio').seeking); await page.waitForTimeout(400); return page.locator('#r-word').innerText(); };
  await seekRead(12500);
  const a = await seekRead(40000).then(() => seekRead(12500));
  await seekRead(30000);
  const b = await seekRead(12500);
  ok(a === b, `seeking back to the same time gives the same frame ("${a}" vs "${b}")`);
  await page.locator('#songs label').nth(1).click();
  await page.waitForTimeout(500);
  ok((await page.locator('#big-title').innerText()).includes('Paper Planets'), 'switching song works');
  ok(parseFloat(await page.locator('#r-contrast').innerText()) >= 4.5, 'ink contrast is at least 4.5:1');
  ok(errs.length === 0, 'lyricscape: no errors while playing: ' + errs.slice(0, 3).join(' | '));
  await ctx.close();
}

section('== CareerHub sample board');
{
  const { ctx, page, errs } = await open({ width: 1440, height: 900 });
  await page.goto(ORIGIN + '/demos/careerhub/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.clear()); await page.reload({ waitUntil: 'networkidle' });
  ok((await page.locator('.card').count()) === 7, 'seven sample applications');
  const before = Number(await page.locator('#action-count').innerText());
  ok(before >= 3, `Action Center has items (${before})`);
  await page.selectOption('select[data-move="a1"]', 'applied');
  ok((await page.locator('#board-status').innerText()).includes('moved from Saved to Applied'), 'moving a card announces it');
  ok((await page.locator('.col[data-stage=applied] .card').count()) === 3, 'card lands in Applied');
  await page.locator('button[data-open="a1"]').click();
  ok((await page.locator('#d-timeline li').last().innerText()).includes('Moved from Saved to Applied'), 'timeline records the move (append-only)');
  await page.keyboard.press('Escape');
  // drag and drop
  await page.dragAndDrop('.card[data-id="a4"]', '.col[data-stage=assess]');
  ok((await page.locator('.col[data-stage=assess] .card').count()) === 2, 'drag and drop moves a card');
  await page.fill('#q', 'opal');
  ok((await page.locator('.card').count()) === 1, 'search filters the board');
  await page.fill('#q', '');
  await page.click('#t-action'); await shot(page, 'careerhub-actions');
  const items = await page.locator('#actions li').count();
  await page.locator('[data-snooze="0"]').click();
  ok((await page.locator('#actions li').count()) === items - 1, 'snooze removes an action');
  await page.click('#t-evidence');
  const verdicts = await page.locator('#quotes .verdict').allInnerTexts();
  ok(verdicts.filter((v) => /^found/i.test(v)).length === 4 && verdicts.filter((v) => /dropped/i.test(v)).length === 1, `grounding rule: 4 found, 1 dropped (${verdicts.length})`);
  await page.fill('#own', 'short'); ok(/too short/i.test(await page.locator('#own-result').innerText()), 'short quote rejected');
  await shot(page, 'careerhub-evidence');
  await page.click('#t-board'); await page.keyboard.press('Home');
  await shot(page, 'careerhub-board');
  ok(errs.length === 0, 'careerhub: no errors: ' + errs.slice(0, 3).join(' | '));
  await ctx.close();
}

section('== Price Is Right solo round');
{
  const { ctx, page, errs } = await open({ width: 1280, height: 900 });
  await page.goto(ORIGIN + '/demos/price-is-right/', { waitUntil: 'networkidle' });
  ok(/^round 1 of 10/i.test(await page.locator('#round-h').innerText()), 'round 1 of 10');
  await page.fill('#amount', '320000');
  await page.click('#lock');
  const txt = await page.locator('#reveal').innerText();
  ok(txt.includes('$319,900') && txt.includes('+10'), 'near-exact guess scores 10 points');
  await shot(page, 'price-reveal');
  await page.click('#next');
  await page.fill('#amount', '1'); await page.click('#lock');
  ok((await page.locator('#reveal').innerText()).includes('+0'), 'wild guess scores 0');
  for (let i = 2; i < 10; i++) { await page.click('#next'); await page.fill('#amount', '500000'); await page.click('#lock'); }
  ok(/final round/i.test(await page.locator('#round-h').innerText()), 'final round is flagged');
  await page.click('#next');
  ok(await page.locator('#done').isVisible(), 'final score screen appears');
  ok((await page.locator('#rows tr').count()) === 10, 'score table has ten rows');
  await shot(page, 'price-final');
  ok(errs.length === 0, 'price: no errors: ' + errs.slice(0, 3).join(' | '));
  await ctx.close();
}

section('== Little Happy Valley prototype');
{
  const { ctx, page, errs } = await open({ width: 1280, height: 800 });
  await page.goto(ORIGIN + '/demos/little-happy-valley/', { waitUntil: 'networkidle' });
  const frame = page.frameLocator('#game');
  await frame.locator('canvas#world').waitFor();
  const c0 = await frame.locator('#coordinates').innerText();
  await page.locator('#game').click();
  await page.keyboard.down('KeyD'); await page.waitForTimeout(800); await page.keyboard.up('KeyD');
  const c1 = await frame.locator('#coordinates').innerText();
  ok(c0 !== c1, `WASD moves the player inside the original build (${c0} -> ${c1})`);
  await shot(page, 'lhv-playing');
  ok(errs.length === 0, 'lhv: no errors: ' + errs.slice(0, 3).join(' | '));
  await ctx.close();
}

section('== Keyboard, reduced motion, 404');
{
  const { ctx, page } = await open({ width: 1280, height: 800 });
  await page.goto(ORIGIN + '/');
  await page.keyboard.press('Tab');
  ok((await page.evaluate(() => document.activeElement.className)) === 'skip', 'first Tab stop is the skip link');
  await page.keyboard.press('Enter');
  ok((await page.evaluate(() => location.hash)) === '#main', 'skip link jumps to main content');
  const ring = await page.evaluate(() => { document.querySelector('.try-card').focus(); return getComputedStyle(document.activeElement).outlineStyle; });
  ok(ring !== 'none', 'focused cards show an outline');
  const anim = await page.evaluate(() => getComputedStyle(document.querySelector('.stage[data-n] .stage__frame:nth-child(2)')).animationName);
  ok(anim !== 'none', 'previews animate by default');
  const st404 = await getStatus(ctx, ORIGIN + '/definitely-missing/');
  ok(st404 === 404, 'missing pages return 404');
  await ctx.close();
}
{
  const { ctx, page } = await open({ width: 1280, height: 800 }, { reducedMotion: true });
  await page.goto(ORIGIN + '/');
  const anim = await page.evaluate(() => getComputedStyle(document.querySelector('.stage[data-n] .stage__frame:nth-child(2)')).animationName);
  ok(anim === 'none', 'reduced motion: preview cycling is off');
  const op = await page.evaluate(() => [...document.querySelectorAll('.reveal')].every((e) => getComputedStyle(e).opacity === '1'));
  ok(op, 'reduced motion: content is visible without reveal animation');
  await page.goto(ORIGIN + '/demos/lyricscape/', { waitUntil: 'networkidle' });
  ok(!(await page.locator('#motion').isChecked()) && (await page.locator('#reduced-note').isVisible()), 'reduced motion: lyric stage starts with motion off and says so');
  await ctx.close();
}

await browser.close();
server?.kill();
console.log(`\n${pass} checks passed, ${failures.length} failed`);
if (failures.length) { console.log(failures.map((f) => ' - ' + f).join('\n')); process.exit(1); }
