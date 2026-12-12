import { NextResponse } from "next/server";
import { scrapePibDate, type ScrapeResult } from "@/src/scraper";
import { findRegion } from "@/src/regions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ApiSuccess {
  success: true;
  data: ScrapeResult;
}

interface ApiError {
  success: false;
  error: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function badRequest(error: string): NextResponse<ApiError> {
  return NextResponse.json({ success: false, error }, { status: 400 });
}

/** GET /api/releases?reg=3&lang=1&date=2026-12-11 */
export async function GET(request: Request): Promise<NextResponse<ApiSuccess | ApiError>> {
  const { searchParams } = new URL(request.url);
  const reg = searchParams.get("reg");
  const lang = searchParams.get("lang");
  const date = searchParams.get("date");

  if (!reg || !lang || !date) {
    return badRequest("Query params 'reg', 'lang' and 'date' are required.");
  }
  if (!DATE_RE.test(date)) {
    return badRequest("'date' must be in YYYY-MM-DD format.");
  }

  const region = findRegion(reg);
  if (!region) {
    return badRequest(`Unknown region '${reg}'. See /api/regions.`);
  }
  if (!region.languages.some((l) => l.code === lang)) {
    return badRequest(
      `Language '${lang}' is not available for ${region.name} (${region.code}).`,
    );
  }

  // Build a UTC-local date from the parts to avoid timezone drift.
  const [y, m, d] = date.split("-").map(Number);
  const when = new Date(y, m - 1, d);

  try {
    const data = await scrapePibDate({ region: reg, lang, date: when });
    return NextResponse.json({ success: true, data });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Unexpected error";
    return NextResponse.json({ success: false, error: message }, { status: 502 });
  }
}
