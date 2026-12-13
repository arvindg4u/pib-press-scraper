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

```
GET /api/releases?reg=<region>&lang=<language>&date=YYYY-MM-DD
GET /api/regions
```

Example:

```bash
curl "http://localhost:3000/api/releases?reg=3&lang=1&date=2026-12-11"
```

Response:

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
