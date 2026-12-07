# Dhasvanth Muthukumar Gokila: portfolio

A project-first portfolio. Live at **https://dhasvanth-mg.github.io**.

It is a small static-site generator with no framework. `scripts/build.mjs` reads one data file and writes plain HTML, CSS and a little JavaScript to `dist/`. Several projects are tryable in the browser on this domain (`/demos/<name>/`).

## Run it locally

```powershell
npm install
npm run dev        # builds into dist/ and serves it at http://localhost:4173
npm test           # end-to-end checks (Playwright driving the system Chrome); builds first with `npm run build`
```

Node 20+ is needed. The tests start their own server, or run against a live URL: `node tests/site.test.mjs https://dhasvanth-mg.github.io`.

## Add or change a project

Everything shown on the site comes from **`data/projects.json`** (plus `data/site.json` for the name, intro and links).

1. Add an entry to `projects` (copy a nearby one). Fields are checked at build time, so a missing field, a non-GitHub source link, an unknown image id or a low-contrast theme fails the build with a message.
2. `tier` is `featured` (gets a full page and a spot on the home page) or `archive` (searchable list; still gets a page). `order` sorts within a tier.
3. `demo.kind` is one of `hosted`, `simulation`, `external`, `walkthrough`, `none`. Only `hosted` and `simulation` have a `route` of `/demos/<slug>/`.
4. Screenshots: drop sources in `assets-src/` (gitignored), list them in `data/images.manifest.json`, run `npm run images` to produce responsive WebP files in `public/img/`, then reference their ids from `visuals` and `preview`.
5. `npm run dev`, look at it, `npm test`.

Only claim what the repository shows. `facts`, `decision.source` and `status` are there to hold verifiable specifics (commit counts, file paths, what is not hosted).

## Demos hosted here

| Route | What it is |
| --- | --- |
| `/demos/little-happy-valley/` | The unmodified Vite build of the repo's `p1-walking-proof` branch, in an iframe (see `demos/little-happy-valley/provenance.txt`). |
| `/demos/lyricscape/` | Simulation: the lyric stage, driven by the app's own CC0 demo songs and word-timed lyric files. `npm run build` copies them in; `scripts/prepare-lyricscape-demo.mjs <path to Lyricscape/public/demo>` regenerates the compressed audio. |
| `/demos/careerhub/` | Simulation: a sample-data application board, Action Center and evidence check. Data lives in `localStorage` only. |
| `/demos/price-is-right/` | Simulation: a solo round using the game's scoring rules on ten property facts, with generated art instead of listing photos. |

Each demo page gets a shared top bar (`src/demo-shell.*`) with **Back to portfolio**, a label saying what kind of demo it is, a note, and Esc to leave. Demos hold no keys or personal data; anything needing a server is linked to the source instead.

## Deploy

GitHub Pages serves the `gh-pages` branch of this repository.

```powershell
npm run deploy     # build, then force-push dist/ to the gh-pages branch of `origin`
```

One-time: in the repository's *Settings, Pages*, choose **Deploy from a branch**, branch `gh-pages`, folder `/`. The repository is named `dhasvanth-mg.github.io`, so the site lives at the root. For a project site under a sub-path, build with `BASE_PATH=/repo-name SITE_URL=https://user.github.io`. (The deploy script uses a branch rather than a GitHub Actions workflow only because the token used to set this up could not create workflow files; a workflow running `npm ci && npm run build` and publishing `dist/` works equally well.)

## Layout

```
data/        projects.json (the single source of truth), site.json, image manifest
demos/       hosted demos (each index.html carries SHELL markers the build fills in)
public/      favicon, generated images, self-hosted font
scripts/     build, image pipeline, deploy, local static server
src/         site and demo-shell CSS/JS
tests/       end-to-end checks
```
