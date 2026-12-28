import { PDFDocument, PDFString, StandardFonts, rgb } from "pdf-lib";
import type { Color, PDFFont, PDFPage } from "pdf-lib";
import type { Tune, TuneSet } from "../types";
import { tuneEntry } from "./entries";
import type { LinkLine, TuneEntry } from "./entries";

/**
 * Draws the collection as a PDF: every tune, then the name of every set.
 * Uses the fonts built into every PDF reader, so there are no font files
 * to ship; the few characters those lack are substituted in `encodable`.
 */

// US Letter, in points.
const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 54;
const FOOTER_Y = 30;
const LEADING = 1.35;

const BLACK = rgb(0.04, 0.04, 0.04);
const MUTED = rgb(0.36, 0.36, 0.36);

type Run = { text: string; font: PDFFont; size: number; color: Color };
type Line = { runs: Run[]; height: number; url?: string };

const SUBSTITUTES: Record<string, string> = { "♭": "b", "♯": "#", "♮": "" };

/** Swaps out characters the font can't draw, which pdf-lib would throw on. */
function encodable(text: string, supported: Set<number>): string {
  const canDraw = (char: string) => supported.has(char.codePointAt(0) ?? -1);

  return Array.from(text.normalize("NFC").replace(/\s+/g, " "))
    .map((char) => {
      if (canDraw(char)) return char;
      const substitute = SUBSTITUTES[char];
      if (substitute !== undefined) return substitute;
      // Drop the accent if the bare letter is available: "ḃ" -> "b".
      const bare = Array.from(char.normalize("NFKD")).filter(canDraw).join("");
      return bare || "?";
    })
    .join("");
}

/**
 * Width as drawn. pdf-lib's own measurement of a whole string allows for kerning
 * that `drawText` never applies, so it comes up short; single characters don't.
 */
function textWidth(text: string, font: PDFFont, size: number): number {
  return Array.from(text).reduce((sum, char) => sum + font.widthOfTextAtSize(char, size), 0);
}

/** Breaks runs at spaces, or mid-word when a word (a long URL) can't fit alone. */
function wrap(runs: Run[], url?: string): Line[] {
  const available = PAGE_WIDTH - 2 * MARGIN;
  const height = Math.max(...runs.map((run) => run.size)) * LEADING;
  const lines: Line[] = [];
  let current: Run[] = [];
  let used = 0;

  const flush = () => {
    if (current.length > 0) lines.push({ runs: current, height, url });
    current = [];
    used = 0;
  };

  const append = (text: string, style: Run) => {
    const last = current.at(-1);
    if (last && last.font === style.font && last.size === style.size && last.color === style.color) {
      last.text += text;
    } else {
      current.push({ ...style, text });
    }
    used += textWidth(text, style.font, style.size);
  };

  for (const run of runs) {
    const measure = (text: string) => textWidth(text, run.font, run.size);

    for (const token of run.text.match(/ +|[^ ]+/g) ?? []) {
      if (used + measure(token) <= available) {
        if (token.trim() || current.length > 0) append(token, run);
        continue;
      }
      flush();
      if (!token.trim()) continue;
      if (measure(token) <= available) {
        append(token, run);
        continue;
      }
      for (const char of token) {
        if (used + measure(char) > available) flush();
        append(char, run);
      }
    }
  }

  flush();
  return lines;
}

/** Makes a rectangle of the page open a URL when clicked. */
function addLink(page: PDFPage, url: string, x: number, y: number, width: number, height: number) {
  if (!URL.canParse(url)) return;
  // `href` is pure ASCII, but parentheses and backslashes delimit PDF strings.
  const uri = new URL(url).href.replace(/[\\()]/g, "\\$&");
  const { context } = page.doc;
  const annotation = context.obj({
    Type: "Annot",
    Subtype: "Link",
    Rect: [x, y, x + width, y + height],
    Border: [0, 0, 0],
    A: { Type: "Action", S: "URI", URI: PDFString.of(uri) },
  });
  page.node.addAnnot(context.register(annotation));
}

export async function renderCollectionPdf(
  tunes: Tune[],
  sets: TuneSet[],
  exportedOn: Date,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Pancake Tunes");
  doc.setCreationDate(exportedOn);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const supported = new Set(regular.getCharacterSet());

  const run = (text: string, font: PDFFont, size: number, color: Color = BLACK): Run => ({
    text: encodable(text, supported),
    font,
    size,
    color,
  });

  let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  const newPage = () => {
    page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    y = PAGE_HEIGHT - MARGIN;
  };

  /** Draws lines as a block, moving it to a new page rather than splitting it. */
  const draw = (lines: Line[], gapAfter: number) => {
    const total = lines.reduce((sum, line) => sum + line.height, 0);
    const atTop = y === PAGE_HEIGHT - MARGIN;
    if (!atTop && y - total < MARGIN) newPage();

    for (const line of lines) {
      // Only reached by a block taller than a whole page.
      if (y - line.height < MARGIN) newPage();
      y -= line.height;

      let x = MARGIN;
      for (const { text, font, size, color } of line.runs) {
        page.drawText(text, { x, y: y + size * 0.3, font, size, color });
        x += textWidth(text, font, size);
      }
      if (line.url) addLink(page, line.url, MARGIN, y, x - MARGIN, line.height);
    }
    y -= gapAfter;
  };

  const linkLines = (link: LinkLine) => wrap([run(link.text, regular, 9, MUTED)], link.url);

  const tuneLines = (entry: TuneEntry): Line[] => [
    ...wrap(
      [
        run(entry.title, bold, 11),
        ...(entry.details ? [run(` · ${entry.details}`, regular, 11)] : []),
      ],
    ),
    ...(entry.sheetMusic ? linkLines(entry.sheetMusic) : []),
    ...entry.recordings.flatMap(linkLines),
  ];

  const heading = (text: string) => wrap([run(text, bold, 16)]);

  const date = exportedOn.toISOString().slice(0, 10);
  draw(wrap([run("Pancake Tunes", bold, 22)]), 0);
  draw(wrap([run(`Exported ${date}`, regular, 9, MUTED)]), 16);

  draw(heading(`Tunes (${tunes.length})`), 8);
  for (const tune of tunes) draw(tuneLines(tuneEntry(tune)), 9);

  // A set's name is its tunes in order, which is all the export needs to say.
  const setLines = sets.map((set) => wrap([run(set.name, regular, 11)]));
  // The heading travels with the first set so it is never stranded at a page end.
  const [firstSet = [], ...otherSets] = setLines;
  y -= 16;
  draw([...heading(`Sets (${sets.length})`), ...firstSet], 6);
  for (const lines of otherSets) draw(lines, 6);

  const pages = doc.getPages();
  pages.forEach((each, index) => {
    const text = `${index + 1} / ${pages.length}`;
    const x = PAGE_WIDTH - MARGIN - textWidth(text, regular, 9);
    each.drawText(text, { x, y: FOOTER_Y, font: regular, size: 9, color: MUTED });
  });

  return doc.save();
}
