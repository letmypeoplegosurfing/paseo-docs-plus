// Turns RTF into DOCX, which the engine for documents draws. It keeps text, fonts, colors,
// paragraphs, lists, tables, pictures, links, headers and footers. It runs in a worker inside the
// viewer's frame.
import { strToU8, zipSync } from "fflate";

interface Font {
  name: string;
  charset?: number;
}
interface CharacterFormat {
  font?: number;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  caps?: boolean;
  hidden?: boolean;
  position?: "superscript" | "subscript";
  color?: number;
  background?: number;
}
type Side = "top" | "left" | "bottom" | "right";
interface Border {
  style: string;
  width: number;
  color: number;
}
type Borders = Partial<Record<Side, Border>>;
interface ParagraphFormat {
  align?: string;
  left?: number;
  right?: number;
  first?: number;
  before?: number;
  after?: number;
  line?: number;
  isLineMultiple?: boolean;
  isInTable?: boolean;
  startsPage?: boolean;
  isRightToLeft?: boolean;
  background?: number;
  borders: Borders;
  tabs: { at: number; kind: string }[];
}
interface CellFormat {
  right: number;
  borders: Borders;
  background?: number;
  vertical?: string;
  before?: number;
  after?: number;
  verticalMerge?: "restart" | "continue";
  isMergedLeft?: boolean;
}
interface RowFormat {
  left: number;
  /** Space beside the text of a cell. */
  gap: number;
  height?: number;
  isHeader?: boolean;
  cells: CellFormat[];
}
interface Row {
  format: RowFormat;
  cells: string[];
}
interface State {
  character: CharacterFormat;
  paragraph: ParagraphFormat;
  /** Letters that repeat a `\u` for programs without Unicode. */
  fallback: number;
  destination: Destination;
}
/** Where the text of a group goes. */
type Destination = "body" | "skip" | "fonts" | "colors" | "picture" | "instruction" | "header" | "footer";
interface Story {
  blocks: string[];
  runs: string[];
  rows: Row[];
  cells: string[];
  cellBlocks: string[];
}
interface Picture {
  type?: string;
  width: number;
  height: number;
  scaleX: number;
  scaleY: number;
  hex: string;
  bytes?: Uint8Array;
}

const CODE_PAGES: Record<number, string> = {
  77: "macintosh",
  128: "shift_jis",
  129: "euc-kr",
  134: "gb18030",
  136: "big5",
  161: "windows-1253",
  162: "windows-1254",
  163: "windows-1258",
  177: "windows-1255",
  178: "windows-1256",
  186: "windows-1257",
  204: "windows-1251",
  222: "windows-874",
  238: "windows-1250",
};
const ANSI_PAGES: Record<number, string> = {
  874: "windows-874",
  932: "shift_jis",
  936: "gb18030",
  949: "euc-kr",
  950: "big5",
  10000: "macintosh",
  65001: "utf-8",
};
const TWO_BYTES = ["shift_jis", "euc-kr", "gb18030", "big5"];
const SYMBOLS: Record<number, string> = { 0xb7: "•", 0xa7: "▪", 0xa8: "□", 0xd8: "➢", 0xfc: "✓", 0x6f: "○" };
const TEXTS: Record<string, string> = {
  emdash: "—",
  endash: "–",
  bullet: "•",
  lquote: "‘",
  rquote: "’",
  ldblquote: "“",
  rdblquote: "”",
  emspace: "\u2003",
  enspace: "\u2002",
  qmspace: "\u2005",
};
const SKIPPED = new Set(
  ("info stylesheet listtable listoverridetable revtbl rsidtbl generator nonshppict pgdsctbl sp themedata " +
    "colorschememapping datastore latentstyles xmlnstbl mmathPr pnseclvl bkmkstart bkmkend filetbl " +
    "atnid atnauthor annotation nesttableprops fldtype datafield objdata objclass objalias wgrffmtfilter tc xe").split(" "),
);
const BORDER_STYLES: Record<string, string> = {
  brdrs: "single",
  brdrth: "thick",
  brdrdb: "double",
  brdrdot: "dotted",
  brdrdash: "dashed",
  brdrhair: "single",
  brdrdashsm: "dashSmallGap",
  brdrtriple: "triple",
  brdrwavy: "wave",
  brdrnone: "nil",
  brdrnil: "nil",
};

export function convert(bytes: Uint8Array): { bytes: Uint8Array } {
  return { bytes: new Converter(bytes).convert() };
}

const escape = (text: string) =>
  text
    .replace(/[&<>"]/g, (letter) => `&#${letter.charCodeAt(0)};`)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");

class Converter {
  private readonly source: string;
  private at = 0;
  private state: State = {
    character: {},
    paragraph: { borders: {}, tabs: [] },
    fallback: 1,
    destination: "body",
  };
  private readonly stack: State[] = [];
  private readonly fonts = new Map<number, Font>();
  private readonly colors: (string | undefined)[] = [];
  private color = { red: 0, green: 0, blue: 0, isSet: false };
  private ansi = "windows-1252";
  private defaultFont = 0;
  private fontId = 0;
  private codes: number[] = [];
  private skipping = 0;
  private isIgnorable = false;
  private story: Story = newStory();
  private readonly body = this.story;
  private readonly margins: Record<string, Story> = {};
  private row: RowFormat = { left: 0, gap: 108, cells: [] };
  private cell: CellFormat = { right: 0, borders: {} };
  private border?: Border;
  private borderOwner: "paragraph" | "cell" = "paragraph";
  private picture?: Picture;
  private instruction = "";
  private readonly links: { depth: number; url: string }[] = [];
  private readonly page = { width: 12240, height: 15840, left: 1800, right: 1800, top: 1440, bottom: 1440, isLandscape: false };
  private readonly files: Record<string, Uint8Array> = {};
  private readonly relations: string[] = [];

  constructor(private readonly bytes: Uint8Array) {
    let source = "";
    for (let start = 0; start < bytes.length; start += 0x8000) {
      source += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
    }
    this.source = source;
    if (!/^\s*\{\\rtf/.test(source)) throw new Error("Not an RTF file");
  }

  convert(): Uint8Array {
    const { source } = this;
    while (this.at < source.length) {
      const letter = source[this.at];
      if (letter === "{") {
        this.flush();
        this.at += 1;
        this.stack.push(this.state);
        const { character, paragraph } = this.state;
        this.state = { ...this.state, character: { ...character }, paragraph: { ...paragraph } };
        this.skipping = 0;
      } else if (letter === "}") {
        this.at += 1;
        this.closeGroup();
        if (!this.stack.length) break;
      } else if (letter === "\\") {
        this.readControl();
      } else {
        this.at += 1;
        if (letter !== "\r" && letter !== "\n") this.addCode(letter.charCodeAt(0));
      }
    }
    this.flush();
    this.story = this.body;
    if (this.story.runs.length) this.endParagraph();
    this.endTable();
    return this.pack();
  }

  private closeGroup() {
    this.flush();
    const closed = this.state;
    const next = this.stack.pop();
    if (!next) return;
    if (closed.destination === "picture" && next.destination !== "picture") this.endPicture();
    if (closed.destination === "instruction" && next.destination !== "instruction") {
      const url = /HYPERLINK\s+(?:\\l\s+)?"?([^"\s]+)/i.exec(this.instruction)?.[1];
      if (url && /^(https?|mailto):/i.test(url)) this.links.push({ depth: this.stack.length, url });
      if (/^\s*PAGE\b/i.test(this.instruction)) this.links.push({ depth: this.stack.length, url: "PAGE" });
    }
    if (closed.destination === "header" || closed.destination === "footer") {
      if (next.destination !== closed.destination) {
        if (this.story.runs.length) this.endParagraph();
        this.endTable();
        this.story = this.body;
      }
    }
    while (this.links.length && this.links[this.links.length - 1].depth > this.stack.length) {
      this.links.pop();
    }
    this.state = next;
    this.skipping = 0;
  }

  private readControl() {
    const { source } = this;
    const next = source[this.at + 1];
    if (/[a-zA-Z]/.test(next ?? "")) {
      const match = /\\([a-zA-Z]+)(-?\d+)? ?/y;
      match.lastIndex = this.at;
      const [whole, word, number] = match.exec(source) ?? ["\\"];
      this.at += whole.length;
      this.handleWord(word ?? "", number === undefined ? undefined : Number(number));
      return;
    }
    this.at += 2;
    if (next === "'") {
      this.addCode(parseInt(source.slice(this.at, this.at + 2), 16) || 0x3f, true);
      this.at += 2;
    } else if (next === "*") this.isIgnorable = true;
    else if (next === "~") this.addText("\u00a0");
    else if (next === "_") this.addText("\u2011");
    else if (next === "\n" || next === "\r") this.handleWord("par");
    else if (next === "\\" || next === "{" || next === "}") this.addCode(next.charCodeAt(0));
  }

  private addCode(code: number, isEscaped = false) {
    if (this.skipping > 0) {
      this.skipping -= 1;
      return;
    }
    const { destination } = this.state;
    if (destination === "picture") {
      if (this.picture) this.picture.hex += String.fromCharCode(code);
      return;
    }
    if (destination === "colors") {
      if (code !== 0x3b) return;
      const { red, green, blue, isSet } = this.color;
      const hex = [red, green, blue].map((part) => part.toString(16).padStart(2, "0")).join("");
      this.colors.push(isSet ? hex.toUpperCase() : undefined);
      this.color = { red: 0, green: 0, blue: 0, isSet: false };
      return;
    }
    const charset = this.fonts.get(this.state.character.font ?? this.defaultFont)?.charset;
    if (isEscaped && charset === 2 && destination !== "fonts") {
      this.addText(SYMBOLS[code] ?? "•");
      return;
    }
    this.codes.push(code);
  }

  /** Letters can have two bytes, so they are decoded together. */
  private flush() {
    if (!this.codes.length) return;
    const codes = Uint8Array.from(this.codes);
    this.codes = [];
    const isAscii = codes.every((code) => code < 0x80);
    const font = this.state.destination === "fonts" ? this.fontId : this.state.character.font;
    const charset = this.fonts.get(font ?? this.defaultFont)?.charset ?? 0;
    let page = CODE_PAGES[charset] ?? this.ansi;
    // Some programs name a western font for text in the language of the computer.
    if (!isAscii && !CODE_PAGES[charset] && TWO_BYTES.includes(this.ansi)) page = this.ansi;
    this.addText(isAscii ? String.fromCharCode(...codes) : new TextDecoder(page).decode(codes));
  }

  private addText(text: string) {
    if (this.codes.length) this.flush();
    const { destination, character } = this.state;
    if (destination === "fonts") {
      const font = this.fonts.get(this.fontId) ?? { name: "" };
      font.name += text;
      this.fonts.set(this.fontId, font);
    } else if (destination === "instruction") {
      this.instruction += text;
    } else if (destination !== "skip" && destination !== "colors" && destination !== "picture") {
      if (character.hidden) return;
      this.addRun(`<w:t xml:space="preserve">${escape(text)}</w:t>`);
    }
  }

  private addRun(content: string) {
    const link = this.links[this.links.length - 1];
    if (link?.url === "PAGE") {
      const properties = this.runProperties();
      const field = `<w:fldSimple w:instr=" PAGE "><w:r>${properties}<w:t>1</w:t></w:r></w:fldSimple>`;
      if (this.story.runs[this.story.runs.length - 1] !== field) this.story.runs.push(field);
      return;
    }
    const run = `<w:r>${this.runProperties()}${content}</w:r>`;
    if (!link) {
      this.story.runs.push(run);
      return;
    }
    const id = this.addRelation("hyperlink", link.url, true);
    this.story.runs.push(`<w:hyperlink r:id="${id}">${run}</w:hyperlink>`);
  }

  private runProperties(): string {
    const { character } = this.state;
    const name = this.fonts.get(character.font ?? this.defaultFont)?.name.replace(/;.*$/s, "").trim();
    const font = escape(name ?? "");
    const color = this.colors[character.color ?? 0];
    const background = this.colors[character.background ?? 0];
    return [
      "<w:rPr>",
      font && `<w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}"/>`,
      character.bold && "<w:b/>",
      character.italic && "<w:i/>",
      character.caps && "<w:caps/>",
      character.strike && "<w:strike/>",
      color && `<w:color w:val="${color}"/>`,
      `<w:sz w:val="${character.size ?? 24}"/>`,
      character.underline && '<w:u w:val="single"/>',
      background && `<w:shd w:val="clear" w:color="auto" w:fill="${background}"/>`,
      character.position && `<w:vertAlign w:val="${character.position}"/>`,
      "</w:rPr>",
    ]
      .filter(Boolean)
      .join("");
  }

  private handleWord(word: string, value?: number) {
    this.flush();
    const { state, story } = this;
    const isIgnorable = this.isIgnorable;
    this.isIgnorable = false;
    if (word === "bin") {
      const length = Math.max(0, value ?? 0);
      if (this.picture) this.picture.bytes = this.bytes.slice(this.at, this.at + length);
      this.at += length;
      return;
    }
    if (word === "u") {
      const code = (value ?? 0x3f) & 0xffff;
      // Letters of symbol fonts are in a private range that other fonts do not have.
      const text = code >> 8 === 0xf0 ? SYMBOLS[code & 0xff] ?? "•" : String.fromCharCode(code);
      if (state.destination !== "skip") this.addText(text);
      this.skipping = state.fallback;
      return;
    }
    if (word === "uc") {
      state.fallback = value ?? 1;
      return;
    }
    if (state.destination === "skip") return;
    if (this.enterDestination(word, isIgnorable)) return;
    if (this.handleTable(word, value) || this.handleBorder(word, value)) return;
    if (this.handleParagraph(word, value) || this.handleCharacter(word, value)) return;
    if (this.handlePicture(word, value) || this.handlePage(word, value)) return;
    if (TEXTS[word]) this.addText(TEXTS[word]);
    else if (word === "tab") this.addRun("<w:tab/>");
    else if (word === "line") this.addRun("<w:br/>");
    else if (word === "page" || word === "column") this.addRun(`<w:br w:type="${word}"/>`);
    else if (word === "par") this.endParagraph();
    else if (word === "sect") {
      this.endParagraph();
      story.runs.push('<w:r><w:br w:type="page"/></w:r>');
    } else if (word === "ansicpg" && value) this.ansi = ANSI_PAGES[value] ?? `windows-${value}`;
    else if (word === "deff") this.defaultFont = value ?? 0;
    // A character style is marked like this too, although its text counts.
    else if (isIgnorable && word !== "cs") state.destination = "skip";
  }

  private enterDestination(word: string, isIgnorable: boolean): boolean {
    const { state } = this;
    if (word === "fonttbl") state.destination = "fonts";
    else if (word === "colortbl") state.destination = "colors";
    else if (word === "fldinst") {
      state.destination = "instruction";
      this.instruction = "";
    } else if (word === "pict") {
      state.destination = "picture";
      this.picture = { width: 0, height: 0, scaleX: 100, scaleY: 100, hex: "" };
    } else if (/^(header|footer)[lrf]?$/.test(word)) {
      const kind = word.startsWith("header") ? "header" : "footer";
      // Paper with other margins on the left page is rare. The first definition is good enough.
      if (this.margins[kind]) state.destination = "skip";
      else {
        state.destination = kind;
        this.story = this.margins[kind] = newStory();
      }
    } else if (SKIPPED.has(word)) state.destination = "skip";
    else if (isIgnorable && word === "shppict") return true;
    else return false;
    return true;
  }

  private handleTable(word: string, value = 0): boolean {
    const { row, cell, story } = this;
    if (word === "trowd") {
      this.row = { left: 0, gap: 108, cells: [] };
      this.cell = { right: 0, borders: {} };
    } else if (word === "trleft") row.left = value;
    else if (word === "trgaph" || word === "trpaddl") row.gap = value;
    else if (word === "trrh") row.height = value;
    else if (word === "trhdr") row.isHeader = true;
    else if (word === "clcbpat") cell.background = value;
    // Word mixed up the names for left and top, and everyone follows it.
    else if (word === "clpadt") cell.before = value;
    else if (word === "clpadr") cell.after = value;
    else if (word === "clvertalc") cell.vertical = "center";
    else if (word === "clvertalb") cell.vertical = "bottom";
    else if (word === "clvmgf") cell.verticalMerge = "restart";
    else if (word === "clvmrg") cell.verticalMerge = "continue";
    else if (word === "clmrg") cell.isMergedLeft = true;
    else if (/^clbrdr[tlbr]$/.test(word)) {
      this.borderOwner = "cell";
      this.startBorder(cell.borders, word[6]);
    } else if (word === "cellx") {
      row.cells.push({ ...cell, right: value });
      this.cell = { right: 0, borders: {} };
    } else if (word === "cell") {
      this.endParagraph(true);
      story.cells.push(story.cellBlocks.join(""));
      story.cellBlocks = [];
    } else if (word === "nestcell") this.addRun("<w:tab/>");
    else if (word === "nestrow") this.endParagraph(true);
    else if (word === "row") {
      if (story.cells.length) story.rows.push({ format: this.row, cells: story.cells });
      story.cells = [];
    } else return false;
    return true;
  }

  private startBorder(owner: Borders, side: string) {
    const sides: Record<string, Side> = { t: "top", l: "left", b: "bottom", r: "right" };
    this.border = { style: "single", width: 10, color: 0 };
    owner[sides[side]] = this.border;
  }

  private handleBorder(word: string, value = 0): boolean {
    if (/^brdr[tlbr]$/.test(word)) {
      const { paragraph } = this.state;
      paragraph.borders = { ...paragraph.borders };
      this.startBorder(paragraph.borders, word[4]);
    } else if (BORDER_STYLES[word] && this.border) this.border.style = BORDER_STYLES[word];
    else if (word === "brdrw" && this.border) this.border.width = value;
    else if (word === "brdrcf" && this.border) this.border.color = value;
    else return word.startsWith("brdr") || word === "brsp";
    return true;
  }

  private handleParagraph(word: string, value?: number): boolean {
    const { paragraph } = this.state;
    const aligned = { ql: "left", qr: "right", qc: "center", qj: "both", qd: "distribute" }[word];
    if (aligned) paragraph.align = aligned;
    else if (word === "pard") this.state.paragraph = { borders: {}, tabs: [] };
    else if (word === "intbl") paragraph.isInTable = true;
    else if (word === "li" || word === "lin") paragraph.left = value;
    else if (word === "ri" || word === "rin") paragraph.right = value;
    else if (word === "fi") paragraph.first = value;
    else if (word === "sb") paragraph.before = value;
    else if (word === "sa") paragraph.after = value;
    else if (word === "sl") paragraph.line = value;
    else if (word === "slmult") paragraph.isLineMultiple = value !== 0;
    else if (word === "pagebb") paragraph.startsPage = true;
    else if (word === "rtlpar") paragraph.isRightToLeft = true;
    else if (word === "cbpat") paragraph.background = value;
    else if (word === "tx") paragraph.tabs = [...paragraph.tabs, { at: value ?? 0, kind: "left" }];
    else return false;
    return true;
  }

  private handleCharacter(word: string, value?: number): boolean {
    const { state } = this;
    const { character, destination } = state;
    const isOn = value !== 0;
    if (word === "plain") state.character = {};
    else if (word === "f" && destination === "fonts") {
      this.fontId = value ?? 0;
      this.fonts.set(this.fontId, { name: "" });
    } else if (word === "fcharset") {
      const font = this.fonts.get(this.fontId);
      if (font) font.charset = value;
    } else if (word === "f") character.font = value;
    else if (word === "fs") character.size = value;
    else if (word === "b") character.bold = isOn;
    else if (word === "i") character.italic = isOn;
    else if (word === "ulnone") character.underline = false;
    else if (/^ul(d|db|w|th|dash|wave)?$/.test(word)) character.underline = isOn;
    else if (word === "strike" || word === "striked") character.strike = isOn;
    else if (word === "caps") character.caps = isOn;
    else if (word === "v") character.hidden = isOn;
    else if (word === "super") character.position = isOn ? "superscript" : undefined;
    else if (word === "sub") character.position = isOn ? "subscript" : undefined;
    else if (word === "nosupersub") character.position = undefined;
    else if (word === "cf") character.color = value;
    else if (word === "highlight" || word === "cb" || word === "chcbpat") character.background = value;
    else if (word === "red" || word === "green" || word === "blue") {
      this.color[word] = value ?? 0;
      this.color.isSet = true;
    } else return false;
    return true;
  }

  private handlePicture(word: string, value = 0): boolean {
    const { picture } = this;
    if (!picture || this.state.destination !== "picture") return false;
    const type = { pngblip: "png", jpegblip: "jpeg", emfblip: "emf", wmetafile: "wmf" }[word];
    if (type) picture.type = type;
    else if (word === "picwgoal") picture.width = value;
    else if (word === "pichgoal") picture.height = value;
    else if (word === "picscalex") picture.scaleX = value;
    else if (word === "picscaley") picture.scaleY = value;
    return true;
  }

  private handlePage(word: string, value = 0): boolean {
    const { page } = this;
    const property = {
      paperw: "width",
      paperh: "height",
      margl: "left",
      margr: "right",
      margt: "top",
      margb: "bottom",
    }[word] as "width" | "height" | "left" | "right" | "top" | "bottom" | undefined;
    if (property) page[property] = Math.abs(value);
    else if (word === "landscape" || word === "lndscpsxn") page.isLandscape = true;
    else return false;
    return true;
  }

  private endPicture() {
    const { picture } = this;
    this.picture = undefined;
    if (!picture?.type) return;
    const digits = picture.hex.replace(/[^\da-f]/gi, "");
    const bytes = picture.bytes ?? new Uint8Array(digits.length >> 1);
    if (!picture.bytes) {
      for (let index = 0; index < bytes.length; index += 1) {
        bytes[index] = parseInt(digits.slice(index * 2, index * 2 + 2), 16);
      }
    }
    if (!bytes.length) return;
    const number = Object.keys(this.files).length + 1;
    const name = `media/image${number}.${picture.type}`;
    this.files[`word/${name}`] = bytes;
    const id = this.addRelation("image", name);
    // 635 EMU make a twip.
    const width = Math.round((picture.width || 2880) * (picture.scaleX / 100) * 635);
    const height = Math.round((picture.height || 2880) * (picture.scaleY / 100) * 635);
    this.addRun(
      `<w:drawing><wp:inline><wp:extent cx="${width}" cy="${height}"/><wp:docPr id="${number}" name="${number}"/><a:graphic><a:graphicData uri="${DRAWING}/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${number}" name="${number}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${width}" cy="${height}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`,
    );
  }

  private endParagraph(isInCell = false) {
    const { story } = this;
    const { paragraph } = this.state;
    const { left = 0, right = 0, first = 0, before = 0, after = 0, line = 0, borders } = paragraph;
    const spacing = line
      ? ` w:line="${Math.abs(line)}" w:lineRule="${paragraph.isLineMultiple ? "auto" : line < 0 ? "exact" : "atLeast"}"`
      : "";
    const background = this.colors[paragraph.background ?? 0];
    const indent = first < 0 ? `w:hanging="${-first}"` : `w:firstLine="${first}"`;
    const properties = [
      paragraph.startsPage && "<w:pageBreakBefore/>",
      Object.keys(borders).length && `<w:pBdr>${this.bordersOf(borders)}</w:pBdr>`,
      background && `<w:shd w:val="clear" w:color="auto" w:fill="${background}"/>`,
      paragraph.tabs.length &&
        `<w:tabs>${paragraph.tabs.map(({ at, kind }) => `<w:tab w:val="${kind}" w:pos="${at}"/>`).join("")}</w:tabs>`,
      paragraph.isRightToLeft && "<w:bidi/>",
      `<w:spacing w:before="${before}" w:after="${after}"${spacing}/>`,
      `<w:ind w:left="${left}" w:right="${right}" ${indent}/>`,
      paragraph.align && `<w:jc w:val="${paragraph.align}"/>`,
      this.runProperties(),
    ];
    const block = `<w:p><w:pPr>${properties.filter(Boolean).join("")}</w:pPr>${story.runs.join("")}</w:p>`;
    story.runs = [];
    if (isInCell || paragraph.isInTable) {
      story.cellBlocks.push(block);
      return;
    }
    this.endTable();
    story.blocks.push(block);
  }

  private bordersOf(borders: Borders): string {
    return (["top", "left", "bottom", "right"] as const)
      .map((side) => {
        const border = borders[side];
        if (!border) return "";
        const color = this.colors[border.color] ?? "auto";
        // From twentieths to eighths of a point.
        const size = Math.max(2, Math.round((border.width * 8) / 20));
        return `<w:${side} w:val="${border.style}" w:sz="${size}" w:space="0" w:color="${color}"/>`;
      })
      .join("");
  }

  /** Rows can have other columns than the ones above, so all edges together make the grid. */
  private endTable() {
    const { story } = this;
    const { rows } = story;
    if (!rows.length) return;
    story.rows = [];
    const left = Math.min(...rows.map(({ format }) => format.left));
    const { gap } = rows[0].format;
    const edges = [...new Set(rows.flatMap(({ format }) => format.cells.map(({ right }) => right)))]
      .filter((edge) => edge > left)
      .sort((one, other) => one - other);
    const grid = edges.map((edge, index) => edge - (edges[index - 1] ?? left));
    const xml = rows.map(({ format, cells }) => {
      let start = 0;
      const columns: string[] = [];
      for (let index = 0; index < cells.length; index += 1) {
        const content = cells[index];
        const cell = format.cells[index] ?? { right: 0, borders: {} };
        let { right } = cell;
        while (format.cells[index + 1]?.isMergedLeft) {
          index += 1;
          ({ right } = format.cells[index]);
        }
        const end = Math.max(start, edges.indexOf(right));
        const width = grid.slice(start, end + 1).reduce((sum, part) => sum + part, 0);
        const background = this.colors[cell.background ?? 0];
        const properties = [
          `<w:tcW w:w="${width}" w:type="dxa"/>`,
          end > start && `<w:gridSpan w:val="${end - start + 1}"/>`,
          cell.verticalMerge && `<w:vMerge w:val="${cell.verticalMerge}"/>`,
          `<w:tcBorders>${this.bordersOf(cell.borders)}</w:tcBorders>`,
          background && `<w:shd w:val="clear" w:color="auto" w:fill="${background}"/>`,
          `<w:tcMar><w:left w:w="${cell.before ?? gap}" w:type="dxa"/><w:right w:w="${cell.after ?? gap}" w:type="dxa"/></w:tcMar>`,
          cell.vertical && `<w:vAlign w:val="${cell.vertical}"/>`,
        ];
        columns.push(`<w:tc><w:tcPr>${properties.filter(Boolean).join("")}</w:tcPr>${content || "<w:p/>"}</w:tc>`);
        start = end + 1;
      }
      const height = format.height
        ? `<w:trHeight w:val="${Math.abs(format.height)}" w:hRule="${format.height < 0 ? "exact" : "atLeast"}"/>`
        : "";
      const header = format.isHeader ? "<w:tblHeader/>" : "";
      return `<w:tr><w:trPr>${height}${header}</w:trPr>${columns.join("")}</w:tr>`;
    });
    story.blocks.push(
      `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblInd w:w="${left}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid.map((width) => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>${xml.join("")}</w:tbl>`,
    );
  }

  private addRelation(type: string, target: string, isExternal = false): string {
    const id = `rId${this.relations.length + 1}`;
    const mode = isExternal ? ' TargetMode="External"' : "";
    this.relations.push(
      `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${escape(target)}"${mode}/>`,
    );
    return id;
  }

  private pack(): Uint8Array {
    const { page } = this;
    const margins = Object.entries(this.margins).map(([kind, story]) => {
      const tag = kind === "header" ? "hdr" : "ftr";
      this.files[`word/${kind}1.xml`] = strToU8(`<w:${tag} ${NAMESPACES}>${story.blocks.join("") || "<w:p/>"}</w:${tag}>`);
      return `<w:${kind}Reference w:type="default" r:id="${this.addRelation(kind, `${kind}1.xml`)}"/>`;
    });
    const size = page.isLandscape ? ' w:orient="landscape"' : "";
    const section = `<w:sectPr>${margins.join("")}<w:pgSz w:w="${page.width}" w:h="${page.height}"${size}/><w:pgMar w:top="${page.top}" w:right="${page.right}" w:bottom="${page.bottom}" w:left="${page.left}" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr>`;
    const relations = `<Relationships xmlns="${PACKAGE}/relationships">${this.relations.join("")}</Relationships>`;
    // Pictures of the header share the relations of the document.
    for (const kind of Object.keys(this.margins)) {
      this.files[`word/_rels/${kind}1.xml.rels`] = strToU8(relations);
    }
    const kinds = Object.keys(this.margins).map(
      (kind) => `<Override PartName="/word/${kind}1.xml" ContentType="${WORD_TYPE}.${kind}+xml"/>`,
    );
    return zipSync({
      "[Content_Types].xml": strToU8(
        `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="emf" ContentType="image/x-emf"/><Default Extension="wmf" ContentType="image/x-wmf"/><Override PartName="/word/document.xml" ContentType="${WORD_TYPE}.document.main+xml"/>${kinds.join("")}</Types>`,
      ),
      "_rels/.rels": strToU8(
        `<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="word/document.xml"/></Relationships>`,
      ),
      "word/document.xml": strToU8(
        `<w:document ${NAMESPACES}><w:body>${this.body.blocks.join("")}${section}</w:body></w:document>`,
      ),
      "word/_rels/document.xml.rels": strToU8(relations),
      ...this.files,
    }, { level: 1 });
  }
}

function newStory(): Story {
  return { blocks: [], runs: [], rows: [], cells: [], cellBlocks: [] };
}

const DRAWING = "http://schemas.openxmlformats.org/drawingml/2006";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml";
const NAMESPACES = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${OFFICE}" xmlns:wp="${DRAWING}/wordprocessingDrawing" xmlns:a="${DRAWING}/main" xmlns:pic="${DRAWING}/picture"`;
