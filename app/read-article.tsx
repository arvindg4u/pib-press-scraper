"use client";

import { useState } from "react";
import { Check, Clipboard, Download, Eye, EyeOff, Link2, LoaderCircle, Sparkles, X } from "lucide-react";
import { slugify, toSrt, toTxt, type ExportableArticle } from "@/src/export";
import styles from "./read-article.module.css";

interface ArticleData {
  url: string;
  finalUrl: string;
  title: string;
  byline: string;
  siteName: string;
  text: string;
  wordCount: number;
  charCount: number;
  source: string;
  fetchedAt: string;
}

/**
 * Paste any public article link and copy its full text in one click. The body
 * is kept out of the way by default — the goal is a fast copy, not a reading
 * pane — but a preview toggle is there for a quick sanity check.
 */
export function ReadArticle() {
  const [url, setUrl] = useState("");
  const [article, setArticle] = useState<ArticleData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!url.trim() || loading) return;
    setLoading(true);
    setError("");
    setArticle(null);
    setShowPreview(false);
    setCopied(false);
    try {
      const res = await fetch("/api/article", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const json = (await res.json()) as { success: true; data: ArticleData } | { success: false; error: string };
      if (!json.success) throw new Error(json.error);
      setArticle(json.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not fetch that article.");
    } finally {
      setLoading(false);
    }
  }

  async function copyArticle() {
    if (!article) return;
    try {
      await navigator.clipboard.writeText(article.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy. Please check your browser permissions.");
    }
  }

  function download(format: "txt" | "srt") {
    if (!article) return;
    const payload: ExportableArticle = {
      title: article.title,
      byline: article.byline,
      siteName: article.siteName,
      url: article.finalUrl || article.url,
      text: article.text,
    };
    const body = format === "srt" ? toSrt(payload) : toTxt(payload);
    const blob = new Blob([body], { type: format === "srt" ? "application/x-subrip;charset=utf-8" : "text/plain;charset=utf-8" });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = `${slugify(article.title)}.${format}`;
    link.click();
    URL.revokeObjectURL(objectUrl);
  }

  return (
    <section className={`${styles.card} ${styles.reader}`} aria-label="Read an article from a link">
      <div className={styles.head}>
        <div>
          <p className={styles.eyebrow}>Full-article reader</p>
          <h2>Paste a link, copy the full text</h2>
          <p className={styles.sub}>
            Any public news or article page. We pull out just the article and hand you a one-tap copy — no clutter, no markup.
          </p>
        </div>
        <span className={styles.badge}><Sparkles size={14} /> Smart extraction</span>
      </div>

      <form className={styles.form} onSubmit={onSubmit}>
        <label className={styles.field}>
          Article URL
          <span className={styles.inputWrap}>
            <Link2 size={16} aria-hidden="true" />
            <input
              type="url"
              inputMode="url"
              placeholder="https://example.com/some-article"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            {url && (
              <button type="button" className={styles.clearInput} onClick={() => { setUrl(""); setArticle(null); setError(""); }} aria-label="Clear">
                <X size={15} />
              </button>
            )}
          </span>
        </label>
        <button className={styles.fetch} disabled={loading || !url.trim()}>
          {loading ? <><LoaderCircle className={styles.spinner} size={17} /> Fetching…</> : <><Sparkles size={16} /> Get article text</>}
        </button>
      </form>

      {error && <div className={styles.error} role="alert"><strong>Couldn’t fetch that page.</strong> {error}</div>}

      {article && (
        <div className={styles.result}>
          <div className={styles.resultText}>
            <p className={styles.resultTitle}>{article.title || "Untitled article"}</p>
            <p className={styles.meta}>
              {article.byline && <span>{article.byline}</span>}
              <span>{article.wordCount.toLocaleString()} words</span>
              {article.siteName && <span>{article.siteName}</span>}
            </p>
          </div>
          <div className={styles.resultActions}>
            <button type="button" className={styles.copy} onClick={copyArticle}>
              {copied ? <><Check size={16} /> Copied to clipboard</> : <><Clipboard size={16} /> Copy article</>}
            </button>
            <button type="button" className={styles.preview} onClick={() => setShowPreview((v) => !v)} aria-expanded={showPreview}>
              {showPreview ? <><EyeOff size={15} /> Hide preview</> : <><Eye size={15} /> Preview</>}
            </button>
            <span className={styles.downloadGroup} role="group" aria-label="Download article">
              <button type="button" className={styles.download} onClick={() => download("txt")}>
                <Download size={15} /> .txt
              </button>
              <button type="button" className={styles.download} onClick={() => download("srt")}>
                <Download size={15} /> .srt
              </button>
            </span>
          </div>
          {showPreview && <pre className={styles.previewBox}>{article.text}</pre>}
        </div>
      )}
    </section>
  );
}
