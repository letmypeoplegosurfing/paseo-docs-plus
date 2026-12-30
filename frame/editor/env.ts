import type katex from "katex";
import type mermaid from "mermaid";

export interface Libraries {
  math: typeof katex;
  diagrams: typeof mermaid;
}

/** What the editor needs from the app around the frame, which has no network or files. */
export interface Env {
  t(key: string, values?: Record<string, string | number>): string;
  /** An address for an image that the document mentions. */
  image(source: string): Promise<string>;
  /** Whether it is on the internet, and the user wants to be asked before it is loaded. */
  isBlocked(source: string): boolean;
  /** Stores an image next to the document and resolves to its address in the text. */
  addImage(file: File): Promise<string>;
  library<Name extends keyof Libraries>(name: Name): Promise<Libraries[Name]>;
  open(address: string): void;
  readonly isDark: boolean;
  /** Whether single line breaks show, or are spaces as the standard reads them. */
  readonly hasLineBreaks: boolean;
}
