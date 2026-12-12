import raw from "@/data/pib-regions.json";

export interface PibLanguage {
  code: string;
  name: string;
}

export interface PibRegion {
  code: string;
  name: string;
  languages: PibLanguage[];
}

export interface PibRegionMap {
  generatedAt: string;
  source: string;
  note?: string;
  regionParam: string;
  languageParam: string;
  regions: PibRegion[];
}

const map = raw as PibRegionMap;

/** Every region present in data/pib-regions.json. */
export const allRegions: PibRegion[] = map.regions;

/**
 * Regions surfaced in the picker. The app is scoped to these three
 * (keyed by PIB's official `reg` code). Add codes here to broaden it;
 * regenerate the data file with `npm run generate:regions` first.
 */
export const FEATURED_REGION_CODES = ["3", "39", "48"];

export const featuredRegions: PibRegion[] = FEATURED_REGION_CODES.map((code) =>
  allRegions.find((r) => r.code === code),
).filter((r): r is PibRegion => Boolean(r));

export function findRegion(code: string): PibRegion | undefined {
  return allRegions.find((r) => r.code === code);
}
