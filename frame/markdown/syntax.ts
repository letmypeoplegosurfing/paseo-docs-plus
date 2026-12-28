import type { Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { frontmatterFromMarkdown } from "mdast-util-frontmatter";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { mathFromMarkdown } from "mdast-util-math";
import { frontmatter } from "micromark-extension-frontmatter";
import { gfm } from "micromark-extension-gfm";
import { math } from "micromark-extension-math";
import type { Code, Effects, Extension, State, TokenizeContext } from "micromark-util-types";

const DOLLAR = 36;
const BACKTICK = 96;
const isSpace = (code: Code) => code === null || code < 0 || code === 32;
const isEol = (code: Code) => code !== null && code < -2;
const isWord = (code: Code) => code !== null && code > 0 && /\w/.test(String.fromCharCode(code));
/** After a space or a bracket, a formula can start. The others are the end of a format or of a cell. */
const canOpen = (code: Code) => isSpace(code) || "(*_~`>|".includes(String.fromCharCode(code as number));

/**
 * Formulas in a text, where GitHub finds them: $x$ and $$x$$ stand between spaces or signs, so that
 * prices stay text, and $`x`$ stands anywhere.
 */
function tokenizeFormula(this: TokenizeContext, effects: Effects, ok: State, nok: State): State {
  const { previous } = this;
  let dollars = 0;
  let ticks = 0;
  let last: Code = null;
  let size = 0;

  const start: State = (code) => {
    effects.enter("mathText");
    effects.enter("mathTextSequence");
    return open(code);
  };
  const open: State = (code) => {
    if (code === DOLLAR && !ticks && dollars < 2) {
      dollars += 1;
      effects.consume(code);
      return open;
    }
    if (code === BACKTICK && dollars === 1) {
      ticks += 1;
      effects.consume(code);
      return open;
    }
    if (code === DOLLAR || code === BACKTICK || code === null || (!ticks && (isSpace(code) || !canOpen(previous)))) return nok(code);
    effects.exit("mathTextSequence");
    return between(code);
  };
  const between: State = (code) => {
    if (code === null) return nok(code);
    if (isEol(code)) {
      last = code;
      effects.enter("lineEnding");
      effects.consume(code);
      effects.exit("lineEnding");
      return between;
    }
    if (code === (ticks ? BACKTICK : DOLLAR)) {
      size = 0;
      effects.enter("mathTextSequence");
      return close(code);
    }
    effects.enter("mathTextData");
    return data(code);
  };
  const data: State = (code) => {
    if (code === null || isEol(code) || code === (ticks ? BACKTICK : DOLLAR)) {
      effects.exit("mathTextData");
      return between(code);
    }
    last = code;
    effects.consume(code);
    return data;
  };
  const close: State = (code) => {
    if (ticks) {
      if (code === BACKTICK) {
        size += 1;
        effects.consume(code);
        return close;
      }
      if (size === ticks) return code === DOLLAR ? finish(code) : nok(code);
      // Other backticks are a part of the formula.
      effects.exit("mathTextSequence").type = "mathTextData";
      return between(code);
    }
    if (isSpace(last)) return nok(code);
    size += 1;
    if (size === dollars) return finish(code);
    effects.consume(code);
    return (next) => (next === DOLLAR ? close(next) : nok(next));
  };
  const finish: State = (code) => {
    effects.consume(code);
    return (next) => {
      if (!ticks && isWord(next)) return nok(next);
      effects.exit("mathTextSequence");
      effects.exit("mathText");
      return ok(next);
    };
  };
  return start;
}

const formulas: Extension = { ...math(), text: { [DOLLAR]: { name: "mathText", tokenize: tokenizeFormula } } };

/** Markdown as GitHub reads it. */
const extensions = [gfm(), frontmatter(), formulas];
const mdastExtensions = [gfmFromMarkdown(), frontmatterFromMarkdown(), mathFromMarkdown()];

export const parseSyntax = (markdown: string): Root => fromMarkdown(markdown, { extensions, mdastExtensions });
