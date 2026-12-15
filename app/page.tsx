"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { ArrowDownToLine, ArrowRight, ArrowUpRight, CalendarDays, Check, CirclePlay, Clipboard, Clock3, ExternalLink, FileSearch, Files, Filter, LoaderCircle, Moon, Newspaper, Search, Sun, X } from "lucide-react";
import { featuredRegions } from "@/src/regions";
import { ReadArticle } from "./read-article";
import styles from "./page.module.css";

interface Release { prid: string; title: string; ministry: string; url: string; listUrl: string }
interface ScrapeData { region: string; regionName: string; lang: string; date: string; monthTotal: number; count: number; releases: Release[]; fetchedAt: string }

type Theme = "light" | "dark";
const THEME_EVENT = "pib-desk-theme-change";

/** Mirror the DOM theme (set by the layout's inline script) into React state. */
function subscribeTheme(onStoreChange: () => void): () => void {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystemChange = (event: MediaQueryListEvent) => {
    try { if (localStorage.getItem("pib-desk-theme")) return; } catch { /* Use the system preference. */ }
    document.documentElement.dataset.theme = event.matches ? "dark" : "light";
    onStoreChange();
  };
  const onExternalChange = () => onStoreChange();
  media.addEventListener("change", onSystemChange);
  window.addEventListener(THEME_EVENT, onExternalChange);
  window.addEventListener("storage", onExternalChange);
  return () => {
    media.removeEventListener("change", onSystemChange);
    window.removeEventListener(THEME_EVENT, onExternalChange);
    window.removeEventListener("storage", onExternalChange);
  };
}

function readTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export default function Home() {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "light");
  function toggleTheme() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("pib-desk-theme", next); } catch { /* Theme still applies for this session. */ }
    window.dispatchEvent(new Event(THEME_EVENT));
  }
  const [regionCode, setRegionCode] = useState("48");
  const [langCode, setLangCode] = useState("1");
  const [date, setDate] = useState("");
  const [data, setData] = useState<ScrapeData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [ministry, setMinistry] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const region = featuredRegions.find((r) => r.code === regionCode) ?? featuredRegions[0];
  const ministries = useMemo(() => Array.from(new Set(data?.releases.map((r) => r.ministry).filter(Boolean) ?? [])).sort(), [data]);
  const filtered = useMemo(() => (data?.releases ?? []).filter((r) => (!ministry || r.ministry === ministry) && `${r.title} ${r.ministry} ${r.prid}`.toLowerCase().includes(search.toLowerCase().trim())), [data, ministry, search]);
  const active = filtered.find((r) => r.prid === selected);

  async function onFetch(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true); setError("");
    try {
      const params = new URLSearchParams({ reg: regionCode, lang: langCode, date });
      const res = await fetch(`/api/releases?${params}`);
      const json = await res.json() as { success: true; data: ScrapeData } | { success: false; error: string };
      if (!json.success) throw new Error(json.error);
      setData(json.data); setSearch(""); setMinistry(""); setSelected(null);
    } catch (e) { setError(e instanceof Error ? e.message : "Request failed"); }
    finally { setLoading(false); }
  }
  async function copyLinks() {
    try { await navigator.clipboard.writeText(filtered.map((r) => r.url).join("\n")); setCopied(true); window.setTimeout(() => setCopied(false), 2000); }
    catch { setError("Could not copy links. Please check your browser permissions."); }
  }
  function exportCsv() {
    const rows = [["Title", "Ministry", "PRID", "URL"], ...filtered.map((r) => [r.title, r.ministry, r.prid, r.url])];
    // Prefix leading =, +, -, @ (and whitespace before them) with an apostrophe so
    // spreadsheet apps treat scraped cell values as text instead of formulas.
    const safeCell = (value: string) => (/^[\s]*[=+\-@]/.test(value) ? `'${value}` : value);
    const csv = rows.map((row) => row.map((value) => `"${safeCell(value).replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = `pib-releases-${data?.date ?? "export"}.csv`; link.click(); URL.revokeObjectURL(url);
  }

  return <div className={styles.page}>
    <header className={styles.topbar}>
      <div className={styles.brand}><div className={styles.mark}><Image src="/icons/icon-192.png" alt="" width={42} height={42} /></div><div><div className={styles.brandName}>SCRAPER DESK</div><div className={styles.brandSub}>PIB press releases · control panel & library</div></div></div>
      <div className={styles.headerActions}><button type="button" className={styles.themeButton} onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} aria-pressed={theme === "dark"}><span aria-hidden="true">{theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}</span><span className={styles.themeLabel}>{theme === "dark" ? "Light mode" : "Dark mode"}</span></button><span className={styles.status}><i className={loading ? styles.busy : ""} />{loading ? "Fetching" : "Ready"}</span><button className={styles.ghost} onClick={exportCsv} disabled={!filtered.length}><ArrowDownToLine size={15} /> Export CSV</button></div>
    </header>
    <main className={styles.desk}>
      <section className={styles.kpiRow} aria-label="Library overview">
        <div className={`${styles.card} ${styles.kpi}`}><span className={styles.metricIcon}><Files size={18} /></span><span className={styles.eyebrow}>Indexed releases</span><b>{data?.count ?? "—"}</b><span>for the selected date</span></div>
        <div className={`${styles.card} ${styles.kpi}`}><span className={styles.metricIcon}><Filter size={18} /></span><span className={styles.eyebrow}>Showing now</span><b>{data ? filtered.length : "—"}</b><span>after current filters</span></div>
        <div className={`${styles.card} ${styles.kpi}`}><span className={styles.metricIcon}><CalendarDays size={18} /></span><span className={styles.eyebrow}>Monthly total</span><b>{data?.monthTotal ?? "—"}</b><span>releases in the month</span></div>
        <div className={`${styles.card} ${styles.kpi}`}><span className={styles.metricIcon}><Clock3 size={18} /></span><span className={styles.eyebrow}>Last run</span><b className={styles.lastRun}>{data ? new Date(data.fetchedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Never"}</b><span>{data ? data.date : "no collection yet"}</span></div>
      </section>
      <form onSubmit={onFetch}>
        <section className={`${styles.card} ${styles.hero}`}>
          <div className={styles.heroTop}><div><p className={styles.eyebrow}>Scraper control panel</p><h1>Run the collection</h1><p className={styles.runLine} role="status">{loading ? "Fetching the PIB release index…" : error ? "The request could not be completed. Your previous results are still available." : data ? `Collection complete · ${data.count} releases found for ${data.date}` : "Ready when you are — choose your scope below."}</p></div><button className={styles.primary} disabled={loading}>{loading ? <><LoaderCircle className={styles.spinner} size={17} /> Fetching releases…</> : <><CirclePlay size={18} /> Run scrape</>}</button></div>
          <div className={styles.track}><div className={loading ? styles.trackLoading : data ? styles.trackComplete : ""} /></div>
          <div className={styles.heroBottom}><span><b>{data?.count ?? "—"}</b> releases found</span><span><b>{data?.monthTotal ?? "—"}</b> in month</span><span className={styles.heroHint}>Source: PIB, Government of India</span></div>
          {error && <div className={styles.error} role="alert"><strong>Could not fetch releases.</strong> {error}</div>}
        </section>
        <section className={styles.controls} aria-label="Collection settings">
          <div className={`${styles.card} ${styles.panel}`}><h2>01 · Source & scope</h2><label className={styles.field}>Region<select value={regionCode} onChange={(e) => { const next = featuredRegions.find((r) => r.code === e.target.value); setRegionCode(e.target.value); if (next) setLangCode(next.languages[0].code); }}>{featuredRegions.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</select></label><label className={styles.field}>Language<select value={langCode} onChange={(e) => setLangCode(e.target.value)}>{region.languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select></label></div>
          <div className={`${styles.card} ${styles.panel}`}><h2>02 · Publication date</h2><label className={styles.field}>Select a date<input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label><div className={styles.scope}><span><CalendarDays size={19} /></span><div><strong>One day at a time</strong><br />Fetch the official release index for your selected date.</div></div></div>
          <div className={`${styles.card} ${styles.panel}`}><h2>03 · Your output</h2><p className={styles.outputText}>Explore the results below, copy links, or export your current view as a CSV file.</p><div className={styles.outputActions}><button type="button" className={styles.ghost} onClick={copyLinks} disabled={!filtered.length}>{copied ? <><Check size={15} /> Copied</> : <><Clipboard size={15} /> Copy links</>}</button><button type="button" className={styles.ghost} onClick={exportCsv} disabled={!filtered.length}><ArrowDownToLine size={15} /> Export CSV</button></div><p className={styles.outputHint}>Exports include only the releases currently shown.</p></div>
        </section>
      </form>
      <ReadArticle />
      <section className={`${styles.card} ${styles.library}`}>
        <div className={styles.resultsHead}><div><p className={styles.eyebrow}>Library</p><h2>All releases</h2><p className={styles.librarySub}>{data ? `${data.regionName} · ${data.date}` : "Your collected press releases will appear here."}</p></div><span className={styles.count}>{data ? `Showing ${filtered.length} of ${data.count}` : "No releases yet"}</span></div>
        <div className={styles.tools}><label className={styles.searchLabel}>Search releases<div className={styles.searchWrap}><Search size={17} aria-hidden="true" /><input type="search" placeholder="Search titles, ministries, or PRID…" value={search} onChange={(e) => setSearch(e.target.value)} /></div></label><label className={styles.filterLabel}>Ministry<select value={ministry} onChange={(e) => setMinistry(e.target.value)}><option value="">All ministries</option>{ministries.map((m) => <option key={m} value={m}>{m}</option>)}</select></label>{(search || ministry) && <button type="button" className={styles.clear} onClick={() => { setSearch(""); setMinistry(""); }}>Clear filters</button>}</div>
        {!data ? <div className={styles.empty}><div className={styles.emptyIcon}><Newspaper size={23} /></div><h3>Your library starts here</h3><p>Choose a region, language and date, then run a scrape to bring press releases into view.</p></div> : filtered.length === 0 ? <div className={styles.empty}><div className={styles.emptyIcon}><FileSearch size={23} /></div><h3>Nothing on this page</h3><p>{data.releases.length ? "No releases match your filters. Clear them or try a broader search." : "No releases were found for this date. Try another date or region."}</p>{data.releases.length > 0 && <button className={styles.clear} onClick={() => { setSearch(""); setMinistry(""); }}>Clear filters</button>}</div> : <><p className={styles.scrollHint}>Scroll sideways to see all columns <ArrowRight size={14} /></p><div className={styles.tableWrap} tabIndex={0} aria-label="Release results, scroll horizontally for more columns"><table className={styles.table}><caption>Press releases for {data.regionName} on {data.date}</caption><thead><tr><th scope="col">Release</th><th scope="col">Ministry</th><th scope="col">Date</th><th scope="col">PRID</th><th scope="col">Details</th></tr></thead><tbody>{filtered.map((r) => <tr key={r.prid} className={active?.prid === r.prid ? styles.selected : ""}><th scope="row"><button className={styles.titleButton} onClick={() => setSelected(active?.prid === r.prid ? null : r.prid)} aria-expanded={active?.prid === r.prid}>{r.title}</button></th><td>{r.ministry || "—"}</td><td>{data.date}</td><td>{r.prid}</td><td><button className={styles.viewButton} onClick={() => setSelected(active?.prid === r.prid ? null : r.prid)} aria-expanded={active?.prid === r.prid}>{active?.prid === r.prid ? "Close" : "View"} <ArrowUpRight size={15} aria-hidden="true" /></button></td></tr>)}</tbody></table></div></>}
        {active && <aside className={styles.reader} aria-label="Selected release details"><div><p className={styles.eyebrow}>Selected release · PRID {active.prid}</p><h3>{active.title}</h3><p>{active.ministry || "Press Information Bureau"} · {data?.date}</p><p>Open the original release for its full text and attachments.</p><a href={active.url} target="_blank" rel="noreferrer">Read original release <ExternalLink size={14} /></a></div><button className={styles.ghost} onClick={() => setSelected(null)} aria-label="Close release details"><X size={17} /></button></aside>}
      </section>
    </main>
    <footer className={styles.footer}><span>SCRAPER DESK <i> / </i> A quieter way to follow the news.</span><span>Independent tool · Not affiliated with PIB</span></footer>
  </div>;
}
