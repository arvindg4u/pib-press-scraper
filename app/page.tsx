"use client";

import { useMemo, useState } from "react";
import styles from "./page.module.css";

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
  const [copied, setCopied] = useState(false);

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
    setCopied(false);
    try {
      const res = await fetch(`/api/releases?reg=${regionCode}&lang=${langCode}&date=${date}`);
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
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <div className={styles.page}>
      <header className={styles.appbar}>
        <div className={styles.appbarTop}>
          <h1 className={styles.appbarTitle}>PIB Press Releases</h1>
          <p className={styles.appbarSub}>region · language · date</p>
        </div>
      </header>

      <main className={styles.content}>
        <section className={styles.section}>
          <div className={styles.sectionHeadRow}>
            <h2 className={styles.sectionHead}>Filters</h2>
          </div>
          <ul className={styles.group}>
            <li className={styles.fieldRow}>
              <span>Region</span>
              <select
                value={regionCode}
                onChange={(e) => onRegionChange(e.target.value)}
                aria-label="Region"
              >
                {REGIONS.map((r) => (
                  <option key={r.code} value={r.code}>{r.name}</option>
                ))}
              </select>
            </li>
            <li className={styles.fieldRow}>
              <span>Language</span>
              <select
                value={langCode}
                onChange={(e) => setLangCode(e.target.value)}
                aria-label="Language"
              >
                {region.languages.map((l) => (
                  <option key={l.code} value={l.code}>{l.name}</option>
                ))}
              </select>
            </li>
            <li className={styles.fieldRow}>
              <span>Date</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-label="Date"
              />
            </li>
          </ul>
          <button
            type="button"
            className={styles.btnPrimary}
            onClick={onFetch}
            disabled={loading}
          >
            {loading ? "Fetching…" : "Get links"}
          </button>
        </section>

        {error && (
          <div className={`${styles.banner} ${styles.bannerDanger}`} role="alert">
            <strong>Could not fetch</strong>
            <span>{error}</span>
          </div>
        )}

        {data && (
          <>
            <section className={styles.section}>
              <div className={styles.sectionHeadRow}>
                <h2 className={styles.sectionHead}>{data.regionName}</h2>
                <span className={styles.stats}>
                  {data.count} on {data.date} · {data.monthTotal} in month
                </span>
              </div>
              <div className={styles.banner}>
                <strong>{data.count} {data.count === 1 ? "release" : "releases"} on {data.date}</strong>
                <span>{data.monthTotal} in the month (all dates) · lang {data.lang}</span>
              </div>
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHeadRow}>
                <h2 className={styles.sectionHead}>Copy all links</h2>
                <button type="button" className={styles.textButton} onClick={onCopy}>
                  {copied ? "Copied ✓" : "Copy"}
                </button>
              </div>
              <div style={{ padding: "0 1rem" }}>
                <textarea
                  readOnly
                  className={styles.linkBlock}
                  value={allLinks}
                  aria-label="All links"
                />
              </div>
            </section>

            <section className={styles.section}>
              <div className={styles.sectionHeadRow}>
                <h2 className={styles.sectionHead}>
                  {data.releases.length} {data.releases.length === 1 ? "link" : "links"}
                </h2>
              </div>
              {data.releases.length === 0 ? (
                <p className={styles.empty}>No releases found for this date.</p>
              ) : (
                <ul className={styles.group}>
                  {data.releases.map((r, i) => (
                    <li className={styles.row} key={r.prid}>
                      <span className={styles.rowIndex}>{i + 1}</span>
                      <div className={styles.rowMain}>
                        <div className={styles.rowTitle}>{r.title}</div>
                        <p className={styles.rowSub}>
                          {r.ministry} · <span className={styles.mono}>PRID {r.prid}</span>
                        </p>
                        <a
                          className={styles.rowLink}
                          href={r.url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {r.url}
                        </a>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}