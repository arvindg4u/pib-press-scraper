import { NextResponse } from "next/server";
import { allRegions, type PibRegion } from "@/src/regions";

export const runtime = "nodejs";

interface RegionsResponse {
  count: number;
  regions: Array<Pick<PibRegion, "code" | "name" | "languages">>;
}

/** GET /api/regions — the full region -> language map parsed from PIB. */
export async function GET(): Promise<NextResponse<RegionsResponse>> {
  return NextResponse.json({
    count: allRegions.length,
    regions: allRegions.map(({ code, name, languages }) => ({ code, name, languages })),
  });
}
