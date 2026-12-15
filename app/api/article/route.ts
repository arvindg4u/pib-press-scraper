import { NextResponse } from "next/server";
import { fetchArticle, type Article } from "@/src/article";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Vercel: give the fetch + extraction room. Well under the 300s fluid-compute
// ceiling; the extractor's own request timeout is 20s.
export const maxDuration = 60;

interface ApiSuccess {
  success: true;
  data: Article;
}

interface ApiError {
  success: false;
  error: string;
}

function badRequest(error: string): NextResponse<ApiError> {
  return NextResponse.json({ success: false, error }, { status: 400 });
}

/**
 * POST /api/article
 *
 * Fetch a pasted article URL and return its readable plain text. The link is
 * supplied in the JSON body rather than the query string so it never lands in
 * access logs or the browser history.
 */
export async function POST(request: Request): Promise<NextResponse<ApiSuccess | ApiError>> {
  let url: unknown;
  try {
    ({ url } = (await request.json()) as { url?: unknown });
  } catch {
    return badRequest("Send a JSON body of the form { \"url\": \"https://…\" }.");
  }

  if (typeof url !== "string" || !url.trim()) {
    return badRequest("A 'url' field is required.");
  }
  if (url.length > 2048) {
    return badRequest("That URL is too long.");
  }

  try {
    const data = await fetchArticle(url);
    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unexpected error";
    // Input/SSRF problems are the caller's fault (400); fetch/extract failures are upstream (502).
    const status =
      /^(That does not look|Only http|URLs containing|The URL is missing|That address is private|Send a JSON|A 'url'|That URL is too long)/.test(
        message,
      )
        ? 400
        : 502;
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
