# PIB Press Release Scraper

Get **every** press-release link for a chosen **region**, **language** and **date**
from the Press Information Bureau (PIB), Government of India — as a clean, always-working URL:

```
https://www.pib.gov.in/PressReleasePage.aspx?PRID=2348410
```

A Next.js app that ships an API **and** a web UI, and deploys to Vercel with zero config.

## Why this exists (the parts PIB makes tricky)

1. **The list page is not plain HTML for dates.** PIB's `AllRelease.aspx` date filter is an
   **ASP.NET postback** — it needs `__VIEWSTATE` / `__EVENTVALIDATION` from a first GET, then a
   POST with `ddlday` / `ddlMonth` / `ddlYear`. A `?date=…` query string is silently ignored.
   This app performs the real postback.

2. **The list's links point at a broken page.** Rows link to `PressReleseDetail.aspx?PRID=N`,
   which redirects to `PressReleaseDetail.aspx?PRID=N` — a page that returns **HTTP 200 but an
   empty "no release available" shell**. The one that actually renders the release is
   `PressReleasePage.aspx?PRID=N`, so this app rewrites every link to that form.

3. **Languages are per-region.** There is no global language list. Delhi offers English/हिन्दी/Urdu;
   Jaipur offers English/`Hindi_RJ`; National offers English/हिन्दी. The map lives in
   [`data/pib-regions.json`](data/pib-regions.json) and is regenerated from PIB's own dropdowns.

## Read any article (paste a link → copy or download)

Paste any public article URL and the app pulls out just the article text — no
navigation, ads, or markup — then lets you **copy it in one tap** or **download
it as a `.txt` or `.srt` file** (each file leads with the article title, byline
and source). It is built for links where the full text is awkward to grab,
including pages whose on-screen body is trimmed by a soft paywall while the
complete article still ships in a metadata tag.

How the extraction works, in order, and the richest plausible result wins:

1. **Mozilla Readability** — the engine behind Firefox Reader View, the best
   general extractor for ordinary news and blog pages.
2. **JSON-LD `articleBody`** — the schema.org field publishers use for full text.
3. **Full-text meta tags** (`twitter:description`, `og:description`, `description`)
   — some publishers (IAI TV among them) place the whole article here.
4. **Known containers** (`[itemprop=articleBody]`, `#pibReleaseBody`, `article`,
   `main`, …) — a last resort, with link-dense fragments filtered out.

The fetch is SSRF-hardened: only `http(s)`, no credentials, and every hostname
is checked against private, loopback, link-local and cloud-metadata ranges at
connect time — including on each redirect — so a pasted link can never reach
internal infrastructure.

Parsing uses Mozilla Readability over a **jsdom** DOM. `jsdom` is pinned to
**v26**: v27+ depend on an ESM-only package that Vercel's Node runtime refuses
to `require()` (it disables `require(esm)`), which crashed the function. v26
avoids that dependency, and jsdom is loaded lazily so a future load failure
returns a clean error instead of a blank 500. Re-test against the deployed
runtime before bumping the jsdom major.

## Regions included

| Region        | `reg` | Languages            |
| ------------- | ----- | -------------------- |
| PIB Delhi     | `3`   | English, हिन्दी, Urdu |
| PIB Jaipur    | `39`  | English, Hindi_RJ    |
| National      | `48`  | English, हिन्दी       |

Want more of PIB's 29 regions? Run the generator, then add the codes to
`FEATURED_REGION_CODES` in [`src/regions.ts`](src/regions.ts):

```bash
npm run generate:regions
```

## Run locally

```bash
npm install
npm run dev          # http://localhost:3000
```

## API

```text
GET  /api/releases?reg=<region>&lang=<language>&date=YYYY-MM-DD
GET  /api/regions
POST /api/article          body: { "url": "https://example.com/article" }
```

### Releases

```bash
curl "http://localhost:3000/api/releases?reg=3&lang=1&date=2026-12-11"
```

```json
{
  "success": true,
  "data": {
    "region": "3",
    "regionName": "PIB Delhi",
    "lang": "1",
    "date": "2026-12-11",
    "monthTotal": 490,
    "count": 64,
    "releases": [
      {
        "prid": "2348410",
        "title": "PARLIAMENTARY DELEGATION FROM ROMANIA CALLS ON THE PRESIDENT",
        "ministry": "President's Secretariat",
        "url": "https://www.pib.gov.in/PressReleasePage.aspx?PRID=2348410",
        "listUrl": "https://www.pib.gov.in/PressReleseDetail.aspx?PRID=2348410"
      }
    ],
    "fetchedAt": "2026-12-12T00:00:00.000Z",
    "sourceUrl": "https://www.pib.gov.in/AllRelease.aspx?reg=3&lang=1"
  }
}
```

### Article

```bash
curl -X POST http://localhost:3000/api/article \
  -H "Content-Type: application/json" \
  -d '{"url":"https://iai.tv/articles/mental-health-turns-problems-of-life-into-diseases-auid-3752"}'
```

```json
{
  "success": true,
  "data": {
    "url": "https://iai.tv/articles/…",
    "finalUrl": "https://iai.tv/articles/…",
    "title": "\"Mental health\" turns problems of life into diseases",
    "byline": "Justin Garson",
    "siteName": "",
    "text": "Psychiatry is built on the assumption that …",
    "wordCount": 2668,
    "charCount": 16082,
    "source": "meta:twitter:description",
    "fetchedAt": "2026-12-15T00:00:00.000Z"
  }
}
```

## Deploy on Vercel

1. On [vercel.com](https://vercel.com) → **Add New… → Project** → import this repository.
2. Vercel auto-detects **Next.js** and the defaults (`next build`, output `.next`, root `./`) — leave them.
3. **Deploy.** Every push to `main` then auto-deploys to production; any other branch gets a preview URL.

## Notes

- The scraper reads public pages only; it is not affiliated with PIB. Please be gentle on their servers
  (the API is uncached by design, `force-dynamic`, and returns one region/language/date per call).
- Date is interpreted as a calendar day; the postback uses day/month/year parts directly.

## Install as an app

Scraper Desk is installable in supported browsers over HTTPS (or on localhost).
Use the browser's **Install app** option; on iPhone or iPad, use Safari's Share
menu and choose **Add to Home Screen**. The service worker is enabled in production
only. After an online visit, a helpful offline page appears if a later navigation
cannot reach the network. Fetching PIB releases requires a connection; API
responses are never cached or represented as fresh while offline. Service worker
updates take effect when older app tabs are closed.

To test locally, run `npm run build && npm start`, open the app online once,
then use DevTools to verify the manifest and service worker and simulate offline
navigation. For installability and iOS behavior, also test on actual devices over
HTTPS; browser support and install prompts vary.
