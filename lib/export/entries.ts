import type { Tune } from "../types";

/** What the export says about each tune, independent of how it is drawn. */

export type LinkLine = { text: string; url: string };

export type TuneEntry = {
  title: string;
  /** Rest of the first line: other names, type and key. */
  details: string;
  sheetMusic: LinkLine | null;
  recordings: LinkLine[];
};

export function tuneEntry(tune: Tune): TuneEntry {
  const aka = tune.alternateTitles.length > 0 ? `aka ${tune.alternateTitles.join(", ")}` : "";

  return {
    title: tune.title,
    details: [aka, tune.type, tune.key].filter(Boolean).join(" · "),
    sheetMusic: tune.sheetMusicUrl ? { text: tune.sheetMusicUrl, url: tune.sheetMusicUrl } : null,
    // Addresses are spelled out so they survive being printed.
    recordings: tune.links.map((link) => ({
      text: link.label ? `${link.label}: ${link.url}` : link.url,
      url: link.url,
    })),
  };
}
