import { describe, expect, test } from "bun:test";
import { PDFDocument } from "pdf-lib";
import type { Tune, TuneSet } from "../types";
import { tuneEntry } from "./entries";
import { renderCollectionPdf } from "./pdf";

const NOW = "2026-01-01T00:00:00.000Z";

function makeTune(overrides: Partial<Tune> = {}): Tune {
  return {
    id: "kerry-polka",
    title: "Kerry Polka",
    alternateTitles: [],
    type: "polka",
    key: "D major",
    tags: [],
    links: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makeSet(tuneIds: string[]): TuneSet {
  return { id: "a-set", name: "A set", tuneIds, tags: [], createdAt: NOW, updatedAt: NOW };
}

async function pageCount(tunes: Tune[], sets: TuneSet[]): Promise<number> {
  const bytes = await renderCollectionPdf(tunes, sets, new Date(NOW));
  return (await PDFDocument.load(bytes)).getPageCount();
}

describe("tuneEntry", () => {
  test("puts other names, type and key on the first line", () => {
    const entry = tuneEntry(makeTune({ alternateTitles: ["Egan's", "The Kerry"] }));
    expect(entry.title).toBe("Kerry Polka");
    expect(entry.details).toBe("aka Egan's, The Kerry · polka · D major");
  });

  test("leaves out whatever is missing", () => {
    expect(tuneEntry(makeTune({ key: "" }))).toEqual({
      title: "Kerry Polka",
      details: "polka",
      sheetMusic: null,
      recordings: [],
    });
  });

  test("lists the sheet music and every recording", () => {
    const entry = tuneEntry(
      makeTune({
        sheetMusicUrl: "https://thesession.org/tunes/39",
        links: [
          { label: "", url: "https://example.com/a" },
          { label: "Live", url: "https://example.com/b" },
        ],
      }),
    );
    expect(entry.sheetMusic?.url).toBe("https://thesession.org/tunes/39");
    expect(entry.recordings.map((recording) => recording.text)).toEqual([
      "https://example.com/a",
      "Live: https://example.com/b",
    ]);
  });
});

describe("renderCollectionPdf", () => {
  test("handles an empty collection and an empty set", async () => {
    expect(await pageCount([], [])).toBe(1);
    expect(await pageCount([], [makeSet([])])).toBe(1);
  });

  test("survives characters the built-in fonts lack", async () => {
    const tune = makeTune({ title: "Port an Ḃuaċaill – Ó Riada’s 🥞", key: "B♭\nmajor" });
    expect(await pageCount([tune], [])).toBe(1);
  });

  test("survives unusual and very long links", async () => {
    const tune = makeTune({
      sheetMusicUrl: "https://",
      links: [{ label: "", url: `https://example.com/a_(b)\\${"x".repeat(500)}` }],
    });
    expect(await pageCount([tune], [])).toBe(1);
  });

  test("flows a large collection onto more pages", async () => {
    const tunes = Array.from({ length: 100 }, (_, i) => makeTune({ id: `tune-${i}` }));
    expect(await pageCount(tunes, [])).toBeGreaterThan(1);
  });
});
