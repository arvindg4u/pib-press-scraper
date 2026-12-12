#!/usr/bin/env node
/**
 * Regenerate data/pib-regions.json from PIB's own dropdowns.
 *
 * Languages are per-region on pib.gov.in (there is no global language list),
 * so this fetches every region's AllRelease page and records the language
 * options it offers. Run:  node scripts/generate-regions.mjs
 */
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ORIGIN = "https://www.pib.gov.in";
const LIST = `${ORIGIN}/AllRelease.aspx`;
const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const __dirname = dirname(fileURLToPath(import.meta.url));

async function get(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
  });
  if (!res.ok) throw new Error(`GET ${url} -> HTTP ${res.status}`);
  return res.text();
}

/** Pull <option value>label</option> pairs out of a <select id="...">. */
function selectOptions(html, id) {
  const sel = html.match(
    new RegExp(`<select[^>]*id="${id}"[^>]*>([\\s\\S]*?)</select>`, "i"),
  );
  if (!sel) return [];
  const out = [];
  const re = /<option[^>]*value="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi;
  let m;
  while ((m = re.exec(sel[1])) !== null) {
    const code = m[1].trim();
    const name = m[2].replace(/<[^>]+>/g, "").trim();
    if (code) out.push({ code, name });
  }
  return out;
}

function decode(s) {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&nbsp;/g, " ")
    .trim();
}

async function main() {
  const base = await get(`${LIST}?reg=3&lang=1`);
  const regions = selectOptions(base, "Bar1_ddlregion");

  const result = {
    generatedAt: new Date().toISOString(),
    source: `${LIST}`,
    note: "Region->language map parsed from PIB's own dropdowns. Languages are per-region (a global list is wrong).",
    regionParam: "reg",
    languageParam: "lang",
    regions: [],
  };

  for (const r of regions) {
    let languages = [];
    try {
      const doc = await get(`${LIST}?reg=${r.code}&lang=1`);
      languages = selectOptions(doc, "Bar1_ddlLang");
    } catch (err) {
      process.stderr.write(`  ! ${r.code} ${r.name}: ${err.message}\n`);
      languages = [{ code: "1", name: "English" }];
    }
    result.regions.push({
      code: r.code,
      name: decode(r.name),
      languages: languages.map((l) => ({ code: l.code, name: decode(l.name) })),
    });
    process.stdout.write(
      `  reg=${r.code.padEnd(3)} ${r.name.padEnd(22)} langs=${languages.map((l) => l.name).join(", ")}\n`,
    );
  }

  const out = join(__dirname, "..", "data", "pib-regions.json");
  await writeFile(out, JSON.stringify(result, null, 2) + "\n", "utf8");
  process.stdout.write(`\nWrote ${out} (${result.regions.length} regions)\n`);
}

main().catch((err) => {
  process.stderr.write(`generate-regions failed: ${err.stack}\n`);
  process.exit(1);
});
