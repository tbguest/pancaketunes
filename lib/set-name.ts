import type { Tune } from "./types";

/**
 * Sets are never named by hand: a set is called after its tunes, in order. The
 * name is worked out on read and not stored, so it follows tune renames and
 * reordering.
 */
export function setName(tuneIds: string[], tunes: Pick<Tune, "id" | "title">[]): string {
  if (tuneIds.length === 0) return "Empty set";
  const titlesById = new Map(tunes.map((tune) => [tune.id, tune.title]));
  return tuneIds.map((id) => titlesById.get(id) ?? "Missing tune").join(" / ");
}
