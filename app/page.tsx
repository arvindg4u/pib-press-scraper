"use client";

import { useMemo, useState } from "react";

interface Language { code: string; name: string; }
interface Region { code: string; name: string; languages: Language[]; }
interface Release { prid: string; title: string; ministry: string; url: string; listUrl: string; }
interface ScrapeData {
  region: string; regionName: string; lang: string; date: string;
  monthTotal: number; count: number; releases: Release[]; fetchedAt: string;
}

const REGIONS: Region[] = [
  { code: "3", name: "PIB Delhi", languages: [
    { code: "1", name: "English" }, { code: "2", name: "हिन्दी" }, { code: "3", name: "Urdu" } ] },
  { code: "39", name: "PIB Jaipur", languages: [
    { code: "1", name: "English" }, { code: "33", name: "Hindi_RJ" } ] },
  { code: "48", name: "National", languages: [
    { code: "1", name: "English" }, { code: "2", name: "हिन्दी" } ] },
];

export default function Home() {
  const [regionCode, setRegionCode] = useState("48");
  const [langCode, setLangCode] = useState("1");
  const [date, setDate] = useState("2026-12-11");
  const [data, setData] = useState<ScrapeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const region = useMemo(
    () => REGIONS.find((r) => r.code === regionCode) ?? REGIONS[0],
    [regionCode],
  );

  const allLinks = useMemo(
    () => (data ? data.releases.map((r) => r.url).join("\n") : ""),
    [data],
  );

  function onRegionChange(code: string): void {
    setRegionCode(code);
    const next = REGIONS.find((r) => r.code === code);
    if (next) setLangCode(next.languages[0].code);
  }

  async function onFetch(): Promise<void> {
    setLoading(true);
    setError(null);
    setData(null);
    try {
      const res = await fetch(
        `/api/releases?reg=${regionCode}&lang=${langCode}&date=${date}`,
      );
      const json = (await res.json()) as
        | { success: true; data: ScrapeData }
        | { success: false; error: string };
      if (json.success) setData(json.data);
      else setError(json.error);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setLoading(false);
    }
  }

  async function onCopy(): Promise<void> {
    await navigator.clipboard.writeText(allLinks);
  }

  return (
    <main className="wrap">
      <h1>PIB Press Release Scraper</h1>
      <p className="sub">
        Every PIB press-release link for a region, language and date — as{" "}
        <code>PressReleasePage.aspx?PRID=…</code>
      </p>

      <section className="panel">
        <div className="grid">
          <div>
            <label htmlFor="region">Region</label>
            <select id="region" value={regionCode}
              onChange={(e) => onRegionChange(e.target.value)}>
              {REGIONS.map((r) => (
                <option key={r.code} value={r.code}>{r.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="lang">Language</label>
            <select id="lang" value={langCode}
              onChange={(e) => setLangCode(e.target.value)}>
              {region.languages.map((l) => (
                <option key={l.code} value={l.code}>{l.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="date">Date</label>
            <input id="date" type="date" value={date}
              onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <button onClick={onFetch} disabled={loading}>
          {loading ? "Fetching…" : "Get links"}
        </button>
      </section>

      {error && (
        <section className="panel"><p className="err">⚠ {error}</p></section>
      )}

      {data && (
        <section className="panel">
          <div className="stat">
            <div><b>{data.count}</b><div className="meta">releases on {data.date}</div></div>
            <div><b>{data.monthTotal}</b><div className="meta">in the month (all dates)</div></div>
            <div><b>{data.regionName}</b><div className="meta">region · lang {data.lang}</div></div>
          </div>

          <div className="toolbar">
            <button className="secondary" onClick={onCopy}>Copy all links</button>
            <span className="meta">or select the textarea below</span>
          </div>
          <textarea readOnly value={allLinks} />

          <div className="links" style={{ marginTop: 16 }}>
            {data.releases.map((r) => (
              <div className="link" key={r.prid}>
                <div className="meta">{r.ministry} · PRID {r.prid}</div>
                <div className="title">{r.title}</div>
                <a href={r.url} target="_blank" rel="noreferrer">{r.url}</a>
              </div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
