import assert from "node:assert/strict";
import { test } from "node:test";
import type { Node } from "prosemirror-model";
import { emojisIn, withEmojis } from "../frame/editor/emoji";
import { parseMarkdown } from "../frame/markdown/parse";

/**
 * What GitHub makes of each text, from its own converter (`gh api markdown`, mode gfm, December
 * 2026). `{b|text}` is text in bold, `{m|x}` a formula, and `NOTE: ` an alert.
 */
const GITHUB: Record<string, [markdown: string, shown: string][]> = {
  emphasis: [
    ["**굵게**는", "{b|굵게}는"],
    ["**굵게(강조)**는 끝", "**굵게(강조)**는 끝"],
    ["*기울임(강조)*은 끝", "*기울임(강조)*은 끝"],
    ["**\"인용\"**이라고", "**\"인용\"**이라고"],
    ["“**굵게**”는", "“{b|굵게}”는"],
    ["**굵게.**다음", "**굵게.**다음"],
    ["**굵게**.다음", "{b|굵게}.다음"],
    ["가**나**다", "가{b|나}다"],
    ["가**(나)**다", "가**(나)**다"],
    ["__밑줄__은", "__밑줄__은"],
    ["__밑줄__ 끝", "{b|밑줄} 끝"],
    ["_밑줄_은", "_밑줄_은"],
    ["가__밑줄__", "가__밑줄__"],
    ["snake_case_name", "snake_case_name"],
    ["***셋***은", "{b+i|셋}은"],
    ["**~~굵게~~**는", "{b+s|굵게}는"],
    ["*a*b*c*", "{i|a}b{i|c}"],
    ["**a **b", "**a **b"],
    ["** a**", "** a**"],
    ["2 * 3 * 4", "2 * 3 * 4"],
    ["\\*\\*별표\\*\\*", "**별표**"],
    ["<strong>굵게(강조)</strong>는", "{b|굵게(강조)}는"],
    ["`**코드**`는", "{code|**코드**}는"],
  ],
  tildes: [
    ["~취소~는 끝", "{s|취소}는 끝"],
    ["~~취소~~는 끝", "{s|취소}는 끝"],
    ["~~취소(강조)~~는 끝", "~~취소(강조)~~는 끝"],
    ["10~20명, 30~40명", "10{s|20명, 30}40명"],
    ["10\\~20명, 30\\~40명", "10~20명, 30~40명"],
    ["9:00 ~ 10:00, 11:00 ~ 12:00", "9:00 ~ 10:00, 11:00 ~ 12:00"],
    ["\\~~취소~~ 끝", "~~취소~~ 끝"],
    ["a ~~~취소~~~ 끝", "a ~~~취소~~~ 끝"],
    ["H~2~O", "H{s|2}O"],
    ["~~a~b~~ c", "{s|a~b} c"],
    ["~a~~b~ c", "{s|a~~b} c"],
    ["a~b~~c~d", "a{s|b~~c}d"],
    ["~100개, ~200개", "~100개, ~200개"],
  ],
  dollars: [
    ["값은 $x$는", "값은 {m|x}는"],
    ["가격$5$원", "가격$5$원"],
    ["가$x$ 나", "가$x$ 나"],
    ["가격 $5 그리고 6$ 끝", "가격 {m|5 그리고 6} 끝"],
    ["$5 and $10", "$5 and $10"],
    ["$20,000 and USD$30,000", "$20,000 and USD$30,000"],
    ["a $5 and 6$7", "a $5 and 6$7"],
    ["a $x$b", "a $x$b"],
    ["a $x$_b", "a $x$_b"],
    ["a $x$, b", "a {m|x}, b"],
    ["($x$)", "({m|x})"],
    ["[a $x$ b", "[a {m|x} b"],
    ["\"$x$\"", "\"$x$\""],
    ["a -$x$ b", "a -$x$ b"],
    ["a $ x$ b", "a $ x$ b"],
    ["a $x $ b", "a $x $ b"],
    ["a $$x$$는", "a {m|x}는"],
    ["가$$x$$ b", "가$$x$$ b"],
    ["a $$ x $$ b", "a $$ x $$ b"],
    ["a $$$x$$$ b", "a $$$x$$$ b"],
    ["a $$x$ b", "a $$x$ b"],
    ["a $x and $y$ b", "a $x and {m|y} b"],
    ["a $x$ and 5$ b", "a {m|x} and 5$ b"],
    ["**굵게 $x$**는", "**굵게 {m|x}**는"],
    ["**b**$x$ c", "{b|b}{m|x} c"],
    ["~~a $x$~~", "{s|a }{m|x}"],
    ["a $x_1 + y_1$ b $z_1$", "a {m|x_1 + y_1} b {m|z_1}"],
    ["a $\\frac{1}{2}$ b", "a {m|\\frac{1}{2}} b"],
    ["`$x$`", "{code|$x$}"],
    ["가$`x`$나", "가{m|x}나"],
    ["a $`x$ y`$ b", "a {m|x$ y} b"],
    ["a $` x `$ b", "a {m|x} b"],
    ["a $``x``$ b", "a {m|x} b"],
    ["a $`\\{x\\}`$ b", "a {m|\\{x\\}} b"],
    ["a $`x`$$`y`$ b", "a {m|x}{m|y} b"],
    ["a $$`x`$$ b", "a ${m|x}$ b"],
    ["a $`x`b", "a ${code|x}b"],
    ["a \\$x$ b", "a {m|x} b"],
    ["*$x$* 끝", "{i|$x$} 끝"],
    ["[$x$](https://example.com)", "{a|$x$}"],
  ],
  codes: [
    [":smile:", "😄"],
    [":+1: 좋아요", "👍 좋아요"],
    ["가:smile:나", "가:smile:나"],
    ["(:smile:)", "(:smile:)"],
    ["a:smile:", "a:smile:"],
    ["a :smile:b", "a 😄b"],
    [":smile::heart:", "😄❤️"],
    [":smile:smile:", "😄smile:"],
    [":nope_nope:", ":nope_nope:"],
    [":Smile:", ":Smile:"],
    ["`:smile:`", "{code|:smile:}"],
    ["**:smile:** a", "{b|😄} a"],
    ["a **b**:smile:", "a {b|b}😄"],
    ["1:100:2", "1:100:2"],
    [":100:", "💯"],
    [":tada", ":tada"],
    ["10:30:20", "10:30:20"],
    [":kr:", "🇰🇷"],
    ["\\:smile:", "😄"],
    [":smile: :unknown: :heart:", "😄 :unknown: ❤️"],
  ],
  alerts: [
    ["> [!NOTE]\n> 본문", "NOTE: 본문"],
    ["> [!tip]\n> 본문", "TIP: 본문"],
    ["> [!WARNING]\n>\n> 본문", "WARNING: 본문"],
    [">[!CAUTION]\n>본문", "CAUTION: 본문"],
    ["> [!IMPORTANT] 제목\n> 본문", "quote: [!IMPORTANT] 제목 본문"],
    ["> [!FOO]\n> 본문", "quote: [!FOO] 본문"],
    ["> 인용", "quote: 인용"],
  ],
  others: [
    ["==x==", "==x=="],
    ["[[x]]", "[[x]]"],
    ["[TOC]", "[TOC]"],
    ["[글](https://example.com)은", "{a|글}은"],
    ["a<br>b", "a b"],
    ["- [x] 완료", "완료"],
    ["<u>밑줄</u> 끝", "밑줄 끝"],
  ],
};

/** Where Docs+ differs on purpose, with the reason. */
const OTHERWISE: Record<string, string> = {
  // A backslash is the only way to write a dollar that is no formula, and it works in other programs.
  "a \\$x$ b": "a $x$ b",
  // Someone who puts a formula into italic text wants to see it there.
  "*$x$* 끝": "{m|x} 끝",
};

const NAMES: Record<string, string> = { strong: "b", em: "i", strike: "s", code: "code", link: "a" };

function shown(markdown: string): string {
  const parts: [marks: string, text: string][] = [];
  let kind = "";
  parseMarkdown(markdown).doc.descendants((node: Node) => {
    const { name } = node.type;
    if (name === "callout") kind = `${node.attrs.kind}: `;
    if (name === "blockquote") kind = "quote: ";
    if (!node.isInline) return;
    const marks = node.marks.map(({ type, attrs }) => NAMES[type.name] ?? attrs.name).filter((mark) => mark !== "u").sort().join("+");
    const text = marks.includes("code") ? (node.text ?? "") : withEmojis(node.text ?? " ");
    const last = parts[parts.length - 1];
    if (name === "math_inline") parts.push(["m", node.attrs.value]);
    else if (last?.[0] === marks && marks !== "m") last[1] += text;
    else parts.push([marks, text]);
  });
  return (kind + parts.map(([marks, text]) => (marks ? `{${marks}|${text}}` : text)).join("")).replace(/\s+/g, " ").trim();
}

for (const [name, cases] of Object.entries(GITHUB)) {
  test(`shows ${name} as GitHub does`, () => {
    for (const [markdown, expected] of cases) assert.equal(shown(markdown), OTHERWISE[markdown] ?? expected, markdown);
  });
}

test("emojis know their place in the text", () => {
  assert.deepEqual(emojisIn("a :+1::tada:"), [{ from: 2, to: 6, emoji: "👍" }, { from: 6, to: 12, emoji: "🎉" }]);
  assert.deepEqual(emojisIn(":constructor: :toString:"), []);
});
