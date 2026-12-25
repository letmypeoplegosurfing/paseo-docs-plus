import { z } from "zod";
import { type Draft, draftSchema } from "./text-session";

/** Texts that are not saved yet, by the path of their file. */
export const draftsSchema = z.object({ drafts: z.record(z.string(), draftSchema) });
export const noDrafts: z.infer<typeof draftsSchema> = { drafts: {} };
/** Tabs keep their state in a small store. */
const MAX_FILES = 3;

const kept = new Map<string, Record<string, Draft>>();

/**
 * Paseo may show another file in a tab that is open already, and keeps the tab's state. A draft
 * must never end up in that file, and the one of the file before must not get lost.
 */
export function openDrafts(tabId: string, state: Record<string, Draft>): void {
  kept.set(tabId, state);
}

/** The new state of the tab. A file that was closed can still get its draft after others opened. */
export function withDraft(tabId: string, path: string, draft: Draft | null): Record<string, Draft> {
  const { [path]: _, ...others } = kept.get(tabId) ?? {};
  const entries = Object.entries(others);
  const drafts = draft ? { ...Object.fromEntries(entries.slice(1 - MAX_FILES)), [path]: draft } : others;
  kept.set(tabId, drafts);
  return drafts;
}
