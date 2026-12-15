# Repository Guidelines

## Project Structure & Module Organization

This is a Next.js (App Router) TypeScript app that scrapes PIB press releases.

- `app/` — UI and routes: `page.tsx` (client dashboard), `layout.tsx`, `globals.css`, `page.module.css`, plus `api/releases`, `api/regions` and `api/article` route handlers. `read-article.tsx` (+ `.module.css`) is the paste-a-link reader.
- `src/` — core logic: `scraper.ts` (PIB fetching/parsing), `regions.ts` (region/language helpers), `article.ts` (URL → article plain text), `ssrf.ts` (URL/DNS guards for the fetcher), and `export.ts` (article → TXT/SRT builders).
- `scripts/generate-regions.mjs` — regenerates `data/pib-regions.json` from PIB dropdowns.
- `data/pib-regions.json` — generated region→language map (do not hand-edit).
- `public/` — static assets, PWA files (`sw.js`, `offline.html`), and `icons/`.

## Build, Test, and Development Commands

- `npm install` — install dependencies (Node >= 20 required).
- `npm run dev` — start dev server at http://localhost:3000.
- `npm run build` — production build.
- `npm run start` — serve the production build.
- `npm run lint` — run ESLint (flat config in `eslint.config.mjs`).
- `npm run generate:regions` — refresh the region data file from PIB.

## Coding Style & Naming Conventions

- TypeScript, strict mode; 2-space indentation; double-quoted strings; semicolons.
- React components: PascalCase (`Home`, `PwaRegister`); files use kebab-case (`pwa-register.tsx`).
- Functions/variables: camelCase (`scrapePibDate`, `findRegion`); exported interfaces: PascalCase (`PibRelease`, `ScrapeResult`).
- Import shared modules via the `@/*` path alias (e.g. `@/src/scraper`).
- CSS is module-scoped (`*.module.css`). Run `npm run lint` before committing.

## Testing Guidelines

No automated test suite exists. Verify changes manually: run `npm run build` to catch type/build errors, then exercise `/api/releases?reg=3&lang=1&date=YYYY-MM-DD`, `POST /api/article` with
`{"url":"…"}`, and the dashboard UI. Test PWA behavior with `npm run build && npm start`.

## Commit & Pull Request Guidelines

- Commit messages are short, imperative, and capitalized (e.g. `Add PWA installation and offline fallback`, `Upgrade interface icons with Lucide`). One logical change per commit.
- PRs: describe the change and its motivation, link related issues, and include screenshots for UI changes. Note any new PIB regions or generated-file updates.

## Security & Configuration Tips

- Scrape public PIB pages only; be gentle on their servers (API is `force-dynamic`, one region/language/date per call).
- The article reader accepts arbitrary URLs, so it must keep the SSRF guards in `src/ssrf.ts`: allow only `http(s)`, reject credentials and private/loopback/link-local/metadata addresses, and validate at connect time (which also re-runs on every redirect).
- Never hardcode secrets; `.env*` is git-ignored.
