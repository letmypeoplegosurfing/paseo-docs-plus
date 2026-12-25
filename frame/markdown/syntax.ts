import type { Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { frontmatterFromMarkdown } from "mdast-util-frontmatter";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { mathFromMarkdown } from "mdast-util-math";
import { cjkFriendlyExtension } from "micromark-extension-cjk-friendly";
import { gfmStrikethroughCjkFriendly } from "micromark-extension-cjk-friendly-gfm-strikethrough";
import { frontmatter } from "micromark-extension-frontmatter";
import { gfm } from "micromark-extension-gfm";
import { math } from "micromark-extension-math";
import type {
  Code,
  Construct,
  Effects,
  Extension,
  State,
  TokenizeContext,
} from "micromark-util-types";

const DOLLAR = 36;
const isSpace = (code: Code) => code === null || code < 0 || code === 32;
const isDigit = (code: Code) => code !== null && code >= 48 && code <= 57;

/**
 * Lets a single dollar start a formula only where Pandoc does, so that prices stay text: no space
 * inside the dollars, and no digit after them.
 */
function carefulMath(): Extension {
  const extension = math();
  const original = extension.text?.[DOLLAR] as Construct;
  const guard: Construct = {
    partial: true,
    tokenize(effects, ok, nok) {
      let previous: Code = null;
      const inside: State = (code) => {
        if (code === null) return nok(code);
        if (code === DOLLAR) {
          if (isSpace(previous)) return nok(code);
          effects.consume(code);
          return after;
        }
        previous = code;
        effects.consume(code);
        return inside;
      };
      const after: State = (code) => {
        if (isDigit(code)) return nok(code);
        effects.exit("data");
        return ok(code);
      };
      const second: State = (code) => {
        if (code === DOLLAR) {
          effects.exit("data");
          return ok(code);
        }
        return isSpace(code) ? nok(code) : inside(code);
      };
      return (code) => {
        effects.enter("data");
        effects.consume(code);
        return second;
      };
    },
  };
  return {
    ...extension,
    text: {
      [DOLLAR]: {
        ...original,
        tokenize(this: TokenizeContext, effects: Effects, ok: State, nok: State) {
          return effects.check(guard, original.tokenize.call(this, effects, ok, nok), nok);
        },
      },
    },
  };
}

const common = () => [frontmatter(["yaml", "toml"]), carefulMath()];
/** Accepts emphasis next to Korean particles and brackets, which plain CommonMark refuses. */
const friendly = [gfm(), ...common(), cjkFriendlyExtension(), gfmStrikethroughCjkFriendly()];
/** What GitHub and most other programs accept. */
const strict = [gfm(), ...common()];
const mdast = [gfmFromMarkdown(), frontmatterFromMarkdown(["yaml", "toml"]), mathFromMarkdown()];

export function parseSyntax(markdown: string, options: { strict?: boolean } = {}): Root {
  return fromMarkdown(markdown, {
    extensions: options.strict ? strict : friendly,
    mdastExtensions: mdast,
  });
}
