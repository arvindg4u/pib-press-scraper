/**
 * Turn an extracted article into a downloadable file. Pure string builders, so
 * they run in the browser with no Node APIs. Two formats are offered:
 *
 *  - TXT — the article as plain text: a title heading, an optional byline and
 *    source, then the full body. This is the "save what I copied" format.
 *  - SRT — the same article as SubRip subtitles, one cue per sentence group.
 *    Handy for turning a read into captions or timing a teleprompter read; the
 *    title leads as the first cue so the file is self-describing.
 */

export interface ExportableArticle {
  title: string;
  byline: string;
  siteName: string;
  url: string;
  text: string;
}

/** A filesystem-safe name derived from the article title. */
export function slugify(title: string, fallback = "article"): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return slug || fallback;
}

/** Plain-text export: title heading, byline/source, then the full body. */
export function toTxt(article: ExportableArticle): string {
  const heading = article.title || "Untitled article";
  const lines = [heading, "=".repeat(Math.min(heading.length, 72))];
  if (article.byline) lines.push(`By ${article.byline}`);
  if (article.siteName) lines.push(article.siteName);
  if (article.url) lines.push(article.url);
  lines.push("", article.text.trim(), "");
  return lines.join("\n");
}

/**
 * Build subtitle-sized cues: split into sentences, then break any sentence that
 * is still too long for two lines at a clause boundary (comma, semicolon, dash).
 */
function toCues(text: string, maxChars = 84): string[] {
  const paragraphs = text.replace(/\r\n?/g, "\n").split(/\n{2,}/);
  const sentences: string[] = [];
  for (const paragraph of paragraphs) {
    const clean = paragraph.replace(/\s+/g, " ").trim();
    if (!clean) continue;
    const parts = clean.match(/[^.!?…]+[.!?…]+[\])'"”’]?|\S[^.!?…]*$/g) ?? [clean];
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed) sentences.push(trimmed);
    }
  }

  const cues: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= maxChars) {
      cues.push(sentence);
      continue;
    }
    // Break on clause punctuation, keeping the punctuation with the left piece.
    const clauses = sentence.match(/[^,;:—–]+[,;:—–]?/g) ?? [sentence];
    let current = "";
    for (const clause of clauses) {
      const piece = clause.trim();
      if (!piece) continue;
      if (current && (current + " " + piece).length > maxChars) {
        cues.push(current);
        current = piece;
      } else {
        current = current ? `${current} ${piece}` : piece;
      }
    }
    if (current) cues.push(current);
  }
  return cues;
}

/** Wrap a cue into lines of at most ~42 characters. */
function wrapCue(cue: string, maxLine = 42): string {
  const words = cue.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && (line + " " + word).length > maxLine) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.join("\n");
}

function formatTimestamp(totalSeconds: number): string {
  const ms = Math.round(totalSeconds * 1000);
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  const millis = ms % 1000;
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)},${pad(millis, 3)}`;
}

/**
 * SubRip export. Each cue is timed from its length at a comfortable reading
 * speed (~15 characters/second) with a floor so short cues stay legible. The
 * title is the first cue.
 */
export function toSrt(article: ExportableArticle): string {
  const cues = [article.title || "Untitled article", ...toCues(article.text)];
  const CHARS_PER_SECOND = 15;
  const MIN_SECONDS = 1.5;

  let clock = 0;
  const blocks: string[] = [];
  cues.forEach((cue, index) => {
    const duration = Math.max(MIN_SECONDS, wrapCue(cue).replace(/\n/g, "").length / CHARS_PER_SECOND);
    const start = clock;
    const end = clock + duration;
    clock = end;
    blocks.push(`${index + 1}\n${formatTimestamp(start)} --> ${formatTimestamp(end)}\n${wrapCue(cue)}\n`);
  });
  return blocks.join("\n");
}
