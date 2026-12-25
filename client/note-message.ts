import { z } from "zod";

/** What the frame says about a note, see viewer/notes.ts. */
export const noteSchema = z.object({
  address: z.object({ heading: z.string().optional() }).loose(),
  /** How people call the place, such as "Page 3" or "Budget!A1:B3". */
  place: z.string(),
  quote: z.string(),
  isCut: z.boolean().optional(),
  isUncertain: z.boolean().optional(),
  source: z.unknown().optional(),
  text: z.string(),
});
export type Note = z.infer<typeof noteSchema> & {
  id: number;
  /** Set if the document does not have the quoted text any more. */
  isMissing?: boolean;
};

/** The sentences around the notes, in the language of the app. */
export interface NoteTexts {
  intro(path: string): string;
  under(heading: string): string;
  cut: string;
  missing: string;
}

/**
 * What the agent gets. The text of the document could contain sentences that look like
 * instructions, so every line of it is quoted, and the message says what quotes are.
 */
export function noteMessage(path: string, notes: Note[], texts: NoteTexts): string {
  const parts = notes.map(({ address: { heading }, place, quote, isCut, isMissing, text }, index) => {
    const about = [
      oneLine(place),
      heading && texts.under(oneLine(heading)),
      isCut && texts.cut,
      isMissing && texts.missing,
    ];
    const lines = quote ? quote.split(/\r\n|[\n\r\u2028\u2029]/).map((line) => `> ${line}`) : [];
    return [`${index + 1}. ${about.filter(Boolean).join(", ")}`, ...lines, "", text].join("\n");
  });
  return [texts.intro(oneLine(path)), ...parts].join("\n\n");
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
