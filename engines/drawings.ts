/** Pages as HTML or SVG. DRAWINGS_SCRIPT in client/page-frame.ts shows them. */
export interface Drawings {
  pages: {
    /** In px. A page without a height is as long as its text. */
    width: number;
    height?: number;
    /** Each line of SVG text is in a group of the class `line`. */
    html: string;
    /** Left out when presenting. */
    isHidden?: boolean;
  }[];
  /** The ones that the pages call `blob:` and their name. */
  pictures: Record<string, { bytes: Uint8Array; type: string }>;
  /** See `resultMessage` in client/engine-panel.tsx. */
  note?: "simplified";
}
