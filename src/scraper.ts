import * as cheerio from "cheerio";
import https from "node:https";
import { gunzipSync, inflateSync, brotliDecompressSync } from "node:zlib";
import { findRegion } from "@/src/regions";

export const PIB_ORIGIN = "https://www.pib.gov.in";
const LIST_PATH = "/AllRelease.aspx";

// PIB serves a WAF that returns HTTP 403 to non-browser clients. Node's global
// `fetch` (undici) — which Next.js also overrides in App Router — gets blocked,
// while the `https` module passes. So every PIB call here goes through `https`.
const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/** A single press release, normalised to the working URL form. */
export interface PibRelease {
  prid: string;
  title: string;
  ministry: string;
  /** Canonical, directly-loadable URL: PressReleasePage.aspx?PRID=<prid>. */
  url: string;
  /** The link exactly as PIB's list uses it (PressReleseDetail(m).aspx). */
  listUrl: string;
}

export interface ScrapeResult {
  region: string;
  regionName: string;
  lang: string;
  /** Requested day, ISO (YYYY-MM-DD). */
  date: string;
  /** Total the page reports for this region/language/month selection. */
  monthTotal: number;
  count: number;
  releases: PibRelease[];
  fetchedAt: string;
  sourceUrl: string;
}

export interface ScrapeOptions {
  region: string;
  lang: string;
  date: Date;
}

interface HttpResponse {
  status: number;
  body: string;
  cookies: string;
}

const HIDDEN_FIELDS = [
  "script_HiddenField",
  "__EVENTTARGET",
  "__EVENTARGUMENT",
  "__LASTFOCUS",
  "__VIEWSTATE",
  "__VIEWSTATEGENERATOR",
  "__VIEWSTATEENCRYPTED",
  "__EVENTVALIDATION",
] as const;

/** Absolute URL for the detail page PIB renders a release on. */
function canonicalUrl(prid: string): string {
  return `${PIB_ORIGIN}/PressReleasePage.aspx?PRID=${prid}`;
}

function absolute(href: string): string {
  return href.startsWith("http") ? href : `${PIB_ORIGIN}/${href.replace(/^\//, "")}`;
}

function decompress(raw: Buffer, encoding: string | undefined): string {
  try {
    switch ((encoding ?? "").toLowerCase()) {
      case "gzip":
        return gunzipSync(raw).toString("utf8");
      case "deflate":
        return inflateSync(raw).toString("utf8");
      case "br":
        return brotliDecompressSync(raw).toString("utf8");
      default:
        return raw.toString("utf8");
    }
  } catch {
    return raw.toString("utf8");
  }
}

/** Minimal HTTPS client; sends browser-like headers so PIB's WAF lets it through. */
function request(
  url: string,
  opts: { method?: "GET" | "POST"; body?: string; cookie?: string } = {},
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const headers: Record<string, string> = {
      "User-Agent": USER_AGENT,
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      "Accept-Encoding": "gzip, deflate, br",
    };
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/x-www-form-urlencoded";
      headers["Content-Length"] = String(Buffer.byteLength(opts.body));
    }
    if (opts.cookie) headers.Cookie = opts.cookie;

    const req = https.request(
      { hostname: u.hostname, path: u.pathname + u.search, method: opts.method ?? "GET", headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const setCookie = res.headers["set-cookie"] ?? [];
          resolve({
            status: res.statusCode ?? 0,
            body: decompress(Buffer.concat(chunks), res.headers["content-encoding"] as string | undefined),
            cookies: setCookie.map((c) => c.split(";")[0]).join("; "),
          });
        });
      },
    );
    req.on("error", reject);
    req.setTimeout(30_000, () => req.destroy(new Error(`PIB request timeout: ${url}`)));
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

/** Read a hidden ASP.NET form field's value. */
function hiddenValue($: cheerio.CheerioAPI, name: string): string {
  return $(`input[type="hidden"][name="${name}"]`).attr("value") ?? "";
}

/** Parse releases, attaching each anchor to the nearest preceding <h3> ministry. */
function parseReleases($: cheerio.CheerioAPI): PibRelease[] {
  const out: PibRelease[] = [];
  let ministry = "";
  $("h3, a").each((_, el) => {
    if (el.tagName === "h3") {
      ministry = $(el).text().trim();
      return;
    }
    const href = $(el).attr("href") ?? "";
    const m = href.match(/PressRel[ea]seDetailm?\.aspx\?PRID=(\d+)/i);
    if (!m) return;
    out.push({
      prid: m[1],
      title: ($(el).attr("title") ?? $(el).text()).trim(),
      ministry,
      url: canonicalUrl(m[1]),
      listUrl: absolute(href),
    });
  });

  const seen = new Set<string>();
  return out.filter((r) => (seen.has(r.prid) ? false : (seen.add(r.prid), true)));
}

// PIB renders the count locally: English "Displaying 492 Press Releases",
// Hindi "प्रदर्शित 493 प्रेस विज्ञप्ति". Match either before the number.
const COUNT_RE = /(?:Displaying|प्रदर्शित)\s+(\d+)/i;

function parseMonthTotal($: cheerio.CheerioAPI): number {
  const m = $("body").text().match(COUNT_RE);
  return m ? Number(m[1]) : 0;
}

/**
 * Scrape all press releases published on `date` for a region + language.
 *
 * PIB's date filter is an ASP.NET postback: fetch the page first to obtain
 * __VIEWSTATE/__EVENTVALIDATION, then re-post with the day/month/year selects
 * set. A plain `?date=` query string is silently ignored by the server.
 */
export async function scrapePibDate(opts: ScrapeOptions): Promise<ScrapeResult> {
  const day = opts.date.getDate();
  const month = opts.date.getMonth() + 1;
  const year = opts.date.getFullYear();
  const isoDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  const url = `${PIB_ORIGIN}${LIST_PATH}?reg=${encodeURIComponent(opts.region)}&lang=${encodeURIComponent(opts.lang)}`;
  const first = await request(url);
  if (first.status !== 200) throw new Error(`PIB GET ${url} -> HTTP ${first.status}`);

  const $base = cheerio.load(first.body);

  const body = new URLSearchParams();
  for (const name of HIDDEN_FIELDS) body.set(name, hiddenValue($base, name));
  body.set("ctl00$Bar1$ddlregion", opts.region);
  body.set("ctl00$Bar1$ddlLang", opts.lang);
  body.set("ctl00$ContentPlaceHolder1$ddlregion", opts.region);
  body.set("ctl00$ContentPlaceHolder1$ddlMinistry", "0");
  body.set("ctl00$ContentPlaceHolder1$ddlday", String(day));
  body.set("ctl00$ContentPlaceHolder1$ddlMonth", String(month));
  body.set("ctl00$ContentPlaceHolder1$ddlYear", String(year));
  body.set("__EVENTTARGET", "ctl00$ContentPlaceHolder1$ddlMonth");
  body.set("__EVENTARGUMENT", "");

  const posted = await request(url, {
    method: "POST",
    body: body.toString(),
    cookie: first.cookies,
  });
  if (posted.status !== 200) throw new Error(`PIB POST ${url} -> HTTP ${posted.status}`);

  const $result = cheerio.load(posted.body);
  const releases = parseReleases($result);
  // The postback page reports only the selected day's count, so take the month
  // total from the unfiltered base page ("Displaying N ... for ALL dates").
  const monthTotal = parseMonthTotal($base);

  return {
    region: opts.region,
    regionName: findRegion(opts.region)?.name ?? `reg=${opts.region}`,
    lang: opts.lang,
    date: isoDate,
    monthTotal,
    count: releases.length,
    releases,
    fetchedAt: new Date().toISOString(),
    sourceUrl: url,
  };
}
