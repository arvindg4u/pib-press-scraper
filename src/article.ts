import { Readability } from "@mozilla/readability";
import http from "node:http";
import https from "node:https";
import { gunzipSync, inflateSync, brotliDecompressSync } from "node:zlib";
import { assertSafeUrl, guardedLookup } from "@/src/ssrf";

/**
 * Fetch an arbitrary public article URL and return its readable text as plain
 * text — no Markdown, no formatting. The output is what a reader would copy out
 * of the page, so it can be offered behind a single "Copy article" button.
 *
 * Extraction is candidate-based and deliberately generous: several extractors
 * run and the richest plausible result wins. That matters for the cases this
 * feature exists for:
 *
 *  - Pages whose on-screen body is truncated by a soft paywall but whose full
 *    text still ships in a metadata tag (IAI TV puts the whole article in
 *    `twitter:description`; Readability only sees the teaser).
 *  - Government/legacy ASP.NET pages with a stable container id (PIB's
 *    `#pibReleaseBody`).
 *  - Ordinary news/blog articles, where Mozilla Readability (the engine behind
 *    Firefox Reader View) is the best general extractor.
 */

const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 6;
const MAX_BYTES = 3 * 1024 * 1024;
/** Below this many characters a page is not worth extracting. */
const MIN_CONTENT_CHARS = 200;

export interface Article {
  /** The URL as pasted by the user. */
  url: string;
  /** The URL after following redirects. */
  finalUrl: string;
  title: string;
  byline: string;
  siteName: string;
  /** Plain-text body, ready to copy. */
  text: string;
  wordCount: number;
  charCount: number;
  /** Which extractor produced the winning result (for diagnostics). */
  source: string;
  fetchedAt: string;
}

export interface FetchArticleOptions {
  /** Injectable browser-like User-Agent (tests). */
  userAgent?: string;
}

/**
 * jsdom is loaded lazily and through dynamic import. Two reasons:
 *
 *  1. Vercel's Node runtime runs with `require(esm)` disabled, and recent jsdom
 *     releases pull ESM-only transitive deps. A *static* import would fail at
 *     module-evaluation time and crash the whole route (an empty 500) before any
 *     try/catch could run. Loading it inside the request lets us turn that into a
 *     clean error instead. jsdom is also pinned to a CJS-safe major in
 *     package.json: v27+ pull ESM-only transitive deps that break on Vercel, so
 *     bumping the jsdom major must be re-tested against the deployed runtime.
 *  2. The DOM library is heavy and only needed when an article is actually
 *     fetched, so deferring it keeps the route's cold start light.
 */
type DomConstructor = new (html: string, options?: { url?: string }) => { window: { document: Document } };
let jsdomPromise: Promise<DomConstructor> | undefined;

function loadJsdom(): Promise<DomConstructor> {
  jsdomPromise ??= import("jsdom").then((mod) => (mod as { JSDOM: DomConstructor }).JSDOM);
  return jsdomPromise;
}

/** A lazily-loaded DOM factory, so fragment and page parsing share one jsdom. */
interface DomKit {
  create(html: string, url?: string): Document;
}

async function loadDom(): Promise<DomKit> {
  let JSDOM: DomConstructor;
  try {
    JSDOM = await loadJsdom();
  } catch {
    throw new Error("The article reader is unavailable on this deployment (DOM engine failed to load).");
  }
  return {
    create(html: string, url?: string) {
      return new JSDOM(html, url ? { url } : undefined).window.document;
    },
  };
}

/** Perform one HTTP GET, resolving through the SSRF-guarded lookup. */
function httpGet(
  url: URL,
  userAgent: string,
  signal: AbortSignal,
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "http:" ? http : https;
    const request = lib.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || undefined,
        path: url.pathname + url.search,
        method: "GET",
        // Validate the resolved address at connect time (also stops DNS rebinding).
        lookup: guardedLookup,
        headers: {
          "User-Agent": userAgent,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          "Accept-Encoding": "gzip, deflate, br",
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let total = 0;
        response.on("data", (chunk: Buffer) => {
          total += chunk.length;
          if (total > MAX_BYTES) {
            request.destroy(new Error("TOO_LARGE"));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) });
        });
      },
    );
    signal.addEventListener("abort", () => request.destroy(new Error("ABORTED")), { once: true });
    request.on("error", reject);
    request.end();
  });
}

/** Follow redirects manually, re-validating scheme/host on every hop. */
async function fetchHtml(
  startUrl: URL,
  userAgent: string,
  signal: AbortSignal,
): Promise<{ html: string; finalUrl: string; contentType: string }> {
  let current = startUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    current = assertSafeUrl(current.toString());
    const { status, headers, body } = await httpGet(current, userAgent, signal);

    if (status >= 300 && status < 400 && headers.location) {
      current = new URL(headers.location, current);
      continue;
    }
    if (status < 200 || status >= 300) {
      throw new Error(`The page responded with HTTP ${status}.`);
    }
    return {
      html: decodeBody(body, headers["content-encoding"]),
      finalUrl: current.toString(),
      contentType: String(headers["content-type"] ?? ""),
    };
  }
  throw new Error("Too many redirects.");
}

/**
 * Decompress a response body; tolerate an unknown or absent encoding. The
 * output is capped so a small compressed payload cannot expand into a
 * decompression bomb and exhaust memory.
 */
function decodeBody(body: Buffer, encoding: string | string[] | undefined): string {
  const value = (Array.isArray(encoding) ? encoding[0] : encoding ?? "").toLowerCase();
  if (value !== "gzip" && value !== "br" && value !== "deflate") {
    return body.toString("utf8");
  }
  try {
    const raw =
      value === "gzip"
        ? gunzipSync(body, { maxOutputLength: MAX_BYTES })
        : value === "br"
          ? brotliDecompressSync(body, { maxOutputLength: MAX_BYTES })
          : inflateSync(body, { maxOutputLength: MAX_BYTES });
    return raw.toString("utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && (error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") {
      throw new Error("TOO_LARGE");
    }
    // A decode failure is not fatal: fall back to the raw bytes as text.
    return body.toString("utf8");
  }
}

// ---- DOM helpers -----------------------------------------------------------

const INLINE_TAGS = new Set([
  "a", "span", "strong", "em", "b", "i", "u", "s", "code", "sub", "sup",
  "small", "mark", "abbr", "cite", "q", "time", "bdi", "bdo", "kbd", "var",
]);

const STRUCTURAL_BLOCK = new Set([
  "p", "div", "section", "article", "header", "footer", "main", "aside",
  "blockquote", "pre", "figure", "figcaption", "table", "tr", "td", "th",
  "thead", "tbody", "hr", "dd", "dt", "dl", "form", "fieldset", "address",
]);

/**
 * Render a DOM subtree as plain text, preserving block breaks, headings and
 * list structure with blank lines and "-" bullets. This is the copyable text.
 */
function nodeToText(node: Node): string {
  if (node.nodeType === 3) return node.nodeValue?.replace(/\s+/g, " ") ?? "";
  if (node.nodeType !== 1) return "";
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (tag === "br") return "\n";
  if (tag === "script" || tag === "style" || tag === "noscript" || tag === "template") return "";

  const inner = Array.from(el.childNodes).map(nodeToText).join("");
  if (tag === "li") return `\n- ${inner.trim()}`;
  if (/^h[1-6]$/.test(tag)) return `\n\n${inner.replace(/\s+\n/g, "\n").trim()}\n`;
  if (STRUCTURAL_BLOCK.has(tag) || tag === "ul" || tag === "ol") {
    const body = inner.replace(/[ \t]+\n/g, "\n").replace(/[ \t]{2,}/g, " ").trim();
    return body ? `${body}\n\n` : "";
  }
  if (INLINE_TAGS.has(tag)) return inner;
  return inner;
}

function collapse(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function fragmentToText(dom: DomKit, html: string): string {
  const document = dom.create(`<body>${html}</body>`);
  return collapse(Array.from(document.body.childNodes).map(nodeToText).join(""));
}

/** Fraction of the text that sits inside links — high values mean chrome, not prose. */
function linkDensity(dom: DomKit, html: string): number {
  const body = dom.create(`<body>${html}</body>`).body;
  const total = body.textContent?.replace(/\s+/g, "").length ?? 0;
  if (!total) return 1;
  let linked = 0;
  body.querySelectorAll("a").forEach((a) => {
    linked += a.textContent?.replace(/\s+/g, "").length ?? 0;
  });
  return linked / total;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

interface Candidate {
  source: string;
  text: string;
  title?: string;
  byline?: string;
  siteName?: string;
  /** Higher wins; link-dense fragments are penalised. */
  score: number;
}

function makeCandidate(
  source: string,
  rawText: string,
  extra: { title?: string; byline?: string; siteName?: string; linkRatio?: number } = {},
): Candidate | null {
  const text = collapse(rawText);
  const chars = text.length;
  if (chars < MIN_CONTENT_CHARS) return null;
  const linkRatio = extra.linkRatio ?? 0;
  // Prefer longer text, but reject fragments that are mostly links (nav/menus).
  const score = chars * (1 - Math.min(linkRatio, 0.9));
  return {
    source,
    text,
    title: extra.title?.trim() || undefined,
    byline: extra.byline?.trim() || undefined,
    siteName: extra.siteName?.trim() || undefined,
    score,
  };
}

// ---- Extractors ------------------------------------------------------------

function fromReadability(dom: DomKit, html: string, url: string): Candidate | null {
  try {
    const article = new Readability(dom.create(html, url), { charThreshold: 100 }).parse();
    if (!article) return null;
    const rawHtml = article.content ?? "";
    const text = rawHtml ? fragmentToText(dom, rawHtml) : collapse(article.textContent ?? "");
    return makeCandidate("readability", text, {
      title: article.title ?? undefined,
      byline: article.byline ?? undefined,
      siteName: article.siteName ?? undefined,
      linkRatio: rawHtml ? linkDensity(dom, rawHtml) : 0,
    });
  } catch {
    return null;
  }
}

/** JSON-LD `articleBody`, the schema.org field publishers use for full text. */
function fromJsonLd(document: Document): Candidate | null {
  let best: Candidate | null = null;
  document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(script.textContent ?? "");
    } catch {
      return;
    }
    const nodes = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === "object" && "@graph" in parsed
        ? (parsed as { "@graph": unknown[] })["@graph"]
        : [parsed];
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      const record = node as Record<string, unknown>;
      const body = record.articleBody;
      if (typeof body !== "string" || !body.trim()) continue;
      const author = record.author;
      const byline =
        typeof author === "string"
          ? author
          : Array.isArray(author)
            ? author.map((a) => (a && typeof a === "object" && "name" in a ? String((a as { name: unknown }).name) : "")).filter(Boolean).join(", ")
            : author && typeof author === "object" && "name" in author
              ? String((author as { name: unknown }).name)
              : undefined;
      const candidate = makeCandidate(`json-ld:${String(record["@type"] ?? "Article")}`, body, {
        title: typeof record.headline === "string" ? record.headline : undefined,
        byline,
      });
      if (candidate && (!best || candidate.score > best.score)) best = candidate;
    }
  });
  return best;
}

const FULLTEXT_META = ["twitter:description", "og:description", "description"] as const;

/**
 * Metadata fallbacks, ordered richest first. Some publishers (IAI TV among
 * them) place the entire article in `twitter:description` while the visible DOM
 * stops at a paywall, so a metadata candidate can legitimately be the full text.
 */
function fromMeta(dom: DomKit, document: Document): Candidate | null {
  let best: Candidate | null = null;
  for (const key of FULLTEXT_META) {
    const el = document.querySelector(`meta[name="${key}"], meta[property="${key}"]`);
    const content = el?.getAttribute("content")?.trim();
    if (!content) continue;
    // Escaped markup is common; decode it so paragraph breaks survive.
    const text = /<[a-z!/]/i.test(content) ? fragmentToText(dom, content) : content;
    const candidate = makeCandidate(`meta:${key}`, text);
    if (candidate && (!best || candidate.score > best.score)) best = candidate;
  }
  return best;
}

const CONTAINER_SELECTORS = [
  "[itemprop='articleBody']",
  "#pibReleaseBody",
  ".article--content",
  ".article-body",
  ".article__body",
  ".post-content",
  ".entry-content",
  ".story-body",
  "article",
  "main",
  "[role='main']",
];

function fromContainers(dom: DomKit, document: Document): Candidate | null {
  let best: Candidate | null = null;
  for (const selector of CONTAINER_SELECTORS) {
    const el = document.querySelector(selector);
    if (!el) continue;
    const text = collapse(Array.from(el.childNodes).map(nodeToText).join(""));
    const candidate = makeCandidate(`dom:${selector}`, text, { linkRatio: linkDensity(dom, el.innerHTML) });
    // Containers are a last resort; keep the longest non-linky one.
    if (candidate && (!best || candidate.score > best.score)) best = candidate;
  }
  return best;
}

/** Strip a trailing site suffix like " | IAI TV" or " » IAI TV" from a title. */
function tidyTitle(title: string, siteName: string): string {
  let result = title.replace(/\s+/g, " ").trim();
  const suffixes = [siteName, siteName.replace(/\s*TV$/i, "")].filter(Boolean);
  for (const suffix of suffixes) {
    const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    result = result.replace(new RegExp(`\\s*[|»·—–-]\\s*${escaped}\\s*$`, "i"), "").trim();
  }
  return result || title.replace(/\s+/g, " ").trim();
}

/** Best-effort metadata title, independent of which extractor wins. */
function pageTitle(document: Document, fallbackUrl: string): string {
  const meta = document.querySelector("meta[property='og:title'], meta[name='twitter:title']");
  const heading = document.querySelector("h1");
  const candidates = [
    meta?.getAttribute("content"),
    heading?.textContent,
    document.querySelector("title")?.textContent,
  ];
  for (const value of candidates) {
    const trimmed = value?.replace(/\s+/g, " ").trim();
    if (trimmed) return trimmed;
  }
  try {
    return new URL(fallbackUrl).hostname;
  } catch {
    return fallbackUrl;
  }
}

/** Run every extractor and return the highest-scoring result. */
export async function extractArticle(
  html: string,
  url: string,
): Promise<{ text: string; title: string; byline: string; siteName: string; source: string } | null> {
  const dom = await loadDom();
  const document = dom.create(html, url);

  const candidates = [
    fromReadability(dom, html, url),
    fromJsonLd(document),
    fromMeta(dom, document),
    fromContainers(dom, document),
  ].filter((candidate): candidate is Candidate => candidate !== null);

  if (!candidates.length) return null;

  candidates.sort((a, b) => b.score - a.score);
  const winner = candidates[0];
  const siteName = candidates.find((c) => c.siteName)?.siteName ?? "";
  // Prefer the page's own og:title/twitter:title/h1 (usually the clean headline);
  // fall back to whatever the winning extractor reported.
  const extractorTitle = candidates.find((c) => c.title)?.title;
  const title = tidyTitle(pageTitle(document, url) || extractorTitle || "", siteName) || extractorTitle || "";

  return {
    text: winner.text,
    title,
    byline: candidates.find((c) => c.byline)?.byline ?? "",
    siteName,
    source: winner.source,
  };
}

/** Fetch a URL and extract its article as plain text. */
export async function fetchArticle(
  rawUrl: string,
  options: FetchArticleOptions = {},
): Promise<Article> {
  const startUrl = assertSafeUrl(rawUrl.trim());
  const userAgent = options.userAgent ?? USER_AGENT;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let fetched: { html: string; finalUrl: string; contentType: string };
  try {
    fetched = await fetchHtml(startUrl, userAgent, controller.signal);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (controller.signal.aborted || message === "ABORTED") {
      throw new Error("The page took too long to respond.");
    }
    if (message === "TOO_LARGE") throw new Error("That page is too large to read.");
    throw error;
  } finally {
    clearTimeout(timer);
  }

  if (!/text\/html|application\/xhtml|text\/plain/i.test(fetched.contentType) && !/<html[\s>]/i.test(fetched.html)) {
    throw new Error("That link is not an HTML article page.");
  }

  const extracted = await extractArticle(fetched.html, fetched.finalUrl);
  if (!extracted || countWords(extracted.text) < 30) {
    throw new Error("Could not find readable article text on that page.");
  }

  return {
    url: rawUrl.trim(),
    finalUrl: fetched.finalUrl,
    title: extracted.title,
    byline: extracted.byline,
    siteName: extracted.siteName,
    text: extracted.text,
    wordCount: countWords(extracted.text),
    charCount: extracted.text.length,
    source: extracted.source,
    fetchedAt: new Date().toISOString(),
  };
}
