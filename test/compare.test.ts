import assert from "node:assert/strict";
import { test } from "node:test";
import { type Change, compareText, type Line } from "../viewer/compare";
import { randomFrom } from "./random";

const page = (...lines: (string | Line)[]): Line[] =>
  lines.map((line) => (typeof line === "string" ? { text: line } : line));
const cells = (...texts: string[]): Line[] => texts.map((text) => ({ text, isCell: true }));
/** The kind of a change, what it marks and what was there before. */
const brief = (changes: Change[]) =>
  changes.map(({ kind, places, old }) => [kind, places.map(({ text }) => text).join("|"), old ?? ""]);

const FIRST = "관측 장비의 가동률은 평균 97.4%로 목표치인 95%를 웃돌았다.";
const SECOND = "용존산소는 여름철에 낮아졌다가 가을에 회복되는 전형적인 흐름을 보였다.";
const THIRD = "예산 집행 내역은 분기별로 정리하여 보고하고, 증빙 서류는 5년 동안 보관한다.";

/** Breaks a text into lines of some letters, also inside words like Korean programs do. */
function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  for (let at = 0; at < text.length; at += width) lines.push(text.slice(at, at + width).trim());
  return lines.filter(Boolean);
}

test("only the changed words are marked", () => {
  const next = FIRST.replace("평균 97.4%", "평균 98.1%").replace("웃돌았다", "넘었다");
  assert.deepEqual(brief(compareText([page(FIRST, SECOND)], [page(next, SECOND)])), [
    ["edited", "98.1", "97.4"],
    ["edited", "넘었다", "웃돌았다"],
  ]);
  assert.deepEqual(compareText([page(FIRST)], [page(FIRST)]), []);
});

test("a deleted word has a place between its neighbors, a deleted line one before the next", () => {
  const [word] = compareText([page(FIRST)], [page(FIRST.replace("평균 ", ""))]);
  assert.deepEqual(word, { kind: "deleted", places: [{ page: 0, at: 9, text: "" }], old: "평균" });
  const [line] = compareText([page(FIRST, SECOND, THIRD)], [page(FIRST, THIRD)]);
  assert.equal(line.kind, "deleted");
  assert.equal(line.old, SECOND);
  assert.deepEqual(line.places, [{ page: 0, at: FIRST.replace(/\s/g, "").length, text: "", isLineStart: true }]);
  const [last] = compareText([page(FIRST, SECOND)], [page(FIRST)]);
  assert.deepEqual([last.kind, last.old, last.places[0].at], ["deleted", SECOND, FIRST.replace(/\s/g, "").length]);
});

test("other line breaks are no change, even inside words and on other pages", () => {
  const text = [FIRST, SECOND, THIRD].join(" ");
  for (let width = 7; width < 40; width += 1) {
    const lines = wrap(text, width);
    assert.deepEqual(compareText([page(...wrap(text, 30))], [page(...lines)]), [], `width ${width}`);
    assert.deepEqual(compareText([page(...wrap(text, 30))], [page(...lines.slice(0, 2)), page(...lines.slice(2))]), []);
  }
});

test("a change among other line breaks is found on its own", () => {
  const text = [FIRST, SECOND, THIRD].join(" ");
  const next = text.replace("가을에", "이듬해 봄에");
  for (let width = 9; width < 40; width += 1) {
    const changes = brief(compareText([page(...wrap(text, 24))], [page(...wrap(next, width))]));
    assert.deepEqual(changes, [["edited", "이듬해봄에", "가을에"]], `width ${width}`);
  }
});

test("a moved paragraph is marked as moved, not as deleted and added", () => {
  const changes = compareText([page(FIRST, SECOND, THIRD)], [page(SECOND, THIRD, FIRST)]);
  assert.deepEqual(changes.map(({ kind }) => kind), ["moved"]);
  assert.equal(changes[0].places[0].text, FIRST.replace(/\s/g, ""));
  assert.deepEqual(changes[0].from, { page: 0, at: 0, text: "", isLineStart: true, oldPage: 0 });
  // The same with other line breaks and a changed word next to it.
  const reflowed = compareText(
    [page(...wrap(FIRST, 20), ...wrap(SECOND, 20), ...wrap(THIRD, 20))],
    [page(...wrap(SECOND, 20), ...wrap(THIRD.replace("5년", "10년"), 20), ...wrap(FIRST, 13))],
  );
  assert.deepEqual(reflowed.map(({ kind }) => kind).sort(), ["edited", "moved"]);
});

test("headers, footers and page numbers do not move with the text", () => {
  const body = [FIRST, SECOND, THIRD, ...wrap(`${THIRD} ${SECOND}`, 12)];
  const paged = (lines: string[], size: number, header = "분기 보고서") => {
    const pages: Line[][] = [];
    for (let at = 0; at < lines.length; at += size) {
      const number: Line = { text: `- ${pages.length + 1} -` };
      pages.push([{ text: header }, ...page(...lines.slice(at, at + size)), number, { text: `${pages.length + 1} / 9쪽` }]);
    }
    return pages;
  };
  assert.deepEqual(compareText(paged(body, 5), paged(body, 3)), []);
  assert.deepEqual(brief(compareText(paged(body, 5), paged(["새 문단입니다.", ...body], 3))), [
    ["added", "새문단입니다.", ""],
  ]);
  const [header, ...others] = compareText(paged(body, 5), paged(body, 5, "연간 보고서"));
  assert.deepEqual([header.kind, header.places.length > 1, header.old, others], ["edited", true, "분기 보고서", []]);
});

test("a number that stands alone is content, unless it counts the pages", () => {
  const slide = (index: number, total: string) => page(`${index}분기 예산`, "합계", total, String(index));
  const before = [slide(1, "12,000"), slide(2, "8,500"), slide(3, "7,100")];
  const after = [slide(1, "12,000"), slide(2, "9,300"), slide(3, "7,100")];
  assert.deepEqual(brief(compareText(before, after)), [["edited", "9,300", "8,500"]]);
  assert.deepEqual(brief(compareText([page("합계", "5")], [page("합계", "7")])), [["edited", "7", "5"]]);
  // A new first page changes all page numbers, also after a section starts with 1 again.
  const numbered = (...parts: string[][]) => parts.flatMap((part) => part.map((text, index) => page(text, `${index + 1}`)));
  assert.deepEqual(brief(compareText(numbered([FIRST, SECOND], [THIRD, "가", "나"]), numbered(["새 쪽", FIRST, SECOND], [THIRD, "가", "나"]))), [
    ["added", "새쪽", ""],
  ]);
});

test("a footnote that stays at the end of its page has not moved", () => {
  const lines = wrap([FIRST, SECOND, THIRD, "이 문장은 다음 쪽으로 넘어간다."].join(" "), 14);
  const note = "각주: 관측 지점은 모두 열두 곳이다.";
  const before = [page(...lines.slice(0, 6), note), page(...lines.slice(6))];
  const after = [page("새로 넣은 줄", ...lines.slice(0, 5), note), page(...lines.slice(5))];
  assert.deepEqual(brief(compareText(before, after)), [["added", "새로넣은줄", ""]]);
  assert.deepEqual(brief(compareText(after, before)), [["deleted", "", "새로 넣은 줄"]]);
});

test("cells next to each other are changes of their own", () => {
  const table = (...texts: string[]) => [[...page(FIRST), ...cells(...texts), ...page(SECOND)]];
  assert.deepEqual(
    brief(compareText(table("지점", "수온", "산소", "통영", "24.8", "6.2"), table("지점", "수온", "산소", "통영", "25.1", "6.4"))),
    [["edited", "25.1", "24.8"], ["edited", "6.4", "6.2"]],
  );
  assert.deepEqual(brief(compareText(table("지점", "통영"), table("지점", "여수", "통영"))), [["added", "여수", ""]]);
});

test("a rewritten sentence is one change", () => {
  const changes = compareText(
    [page("관측 자료는 매일 서버에 저장한다")],
    [page("측정값은 매주 서버로 옮겨 보관한다")],
  );
  assert.equal(changes.length, 1);
});

test("Chinese and Japanese text is compared by letters", () => {
  assert.deepEqual(brief(compareText([page("本报告总结了第三季度的结果")], [page("本报告总结了第四季度的结果")])), [["edited", "四", "三"]]);
});

test("case counts, spaces do not", () => {
  assert.deepEqual(brief(compareText([page("dissolved oxygen fell")], [page("Dissolved  oxygen fell")])), [["edited", "Dissolved", "dissolved"]]);
});

test("random edits: the old version follows from the new one and its changes", () => {
  const random = randomFrom(7);
  const words = `${FIRST} ${SECOND} ${THIRD}`.split(" ");
  for (let round = 0; round < 300; round += 1) {
    const old = Array.from({ length: 5 + random(60) }, () => words[random(words.length)]);
    const next = [...old];
    for (let edits = random(6); edits >= 0; edits -= 1) {
      const at = random(next.length);
      if (random(5) < 2) next.splice(at, 1);
      else next.splice(at, random(2), `새단어${edits}`);
    }
    const before = [page(...wrap(old.join(" "), 20))];
    const after = [page(...wrap(next.join(" "), 17))];
    const letters = next.join("");
    // Take back every change, from the end on. Moves go back to where they were.
    const edits = compareText(before, after).flatMap(({ kind, places, old: text = "", from }) => {
      const [{ at, text: added }] = places;
      if (kind !== "moved") return [{ at, length: added.length, text: text.replace(/\s|…/g, "") }];
      return [{ at, length: added.length, text: "" }, { at: from!.at, length: 0, text: added }];
    });
    if (edits.some(({ length }, index) => !length && edits.some((other, also) => also !== index && other.at === edits[index].at))) continue;
    let result = letters;
    for (const { at, length, text } of edits.sort((one, other) => other.at - one.at)) {
      assert.ok(at >= 0);
      result = result.slice(0, at) + text + result.slice(at + length);
    }
    assert.equal(result, old.join(""), `round ${round}`);
  }
});

test("sentences that repeat on every page are no header", () => {
  const paragraph = (index: number) => [`${index}번째 항목에서는 지금까지의 운영`, `결과와 남은 과제를 살펴본다. ${[FIRST, SECOND, THIRD][index % 3]}`];
  const paged = (numbers: number[]) => {
    const lines = numbers.flatMap(paragraph);
    return Array.from({ length: Math.ceil(lines.length / 10) }, (_, index) => page(...lines.slice(index * 10, index * 10 + 10)));
  };
  const all = Array.from({ length: 24 }, (_, index) => index + 1);
  const changes = compareText(paged(all), paged(all.filter((number) => number !== 8)));
  assert.deepEqual(brief(changes), [["deleted", "", paragraph(8).join("\n")]]);
});

test("slides that swap places are moved", () => {
  const slides = [["현황", FIRST], ["일정", "1단계 조명 교체", "2단계 인력 배치"], ["예산", "시설 정비 12,000천원", "인력 배치 8,500천원"], ["효과", SECOND]];
  const [one, two, three, four] = slides.map((lines) => page(...lines));
  const changes = compareText([one, two, three, four], [one, three, two, four]);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, "moved");
});

test("text deleted at the end of a slide stays with that slide", () => {
  const [change, ...others] = compareText(
    [page("현황", FIRST, "야간 대출 업무 담당 없음"), page("일정", SECOND), page("예산", THIRD)],
    [page("현황", FIRST), page("예산", THIRD), page("일정", SECOND)],
  );
  assert.deepEqual(change.places, [{ page: 0, at: `현황${FIRST}`.replace(/\s/g, "").length, text: "" }]);
  assert.deepEqual(others.map(({ kind, from }) => [kind, from?.oldPage]), [["moved", others[0].places[0].text.startsWith("예산") ? 2 : 1]]);
});

test("a slide that moved and changed shows both", () => {
  const plan = page("추진 일정", "1단계 열람실 조명 교체", "2단계 야간 근무 인력 배치");
  const longer = [...plan, ...page("3단계 이용자 만족도 조사", "4단계 다음 해 계획 반영")];
  const now = page("현황", "주말 오후 어린이 자료실 이용 집중", "야간 대출 업무 담당 없음");
  const cost = (total: string, ...more: string[]) => page("예산", "시설 정비 12,000천원", "인력 배치", total, ...more);
  const kinds = (before: Line[][], after: Line[][]) =>
    compareText(before, after).map(({ kind, places, old, from }) => [kind, places[0].page, places[0].text, old ?? "", from?.oldPage]);
  const moved = ["moved", 1, "예산시설정비12,000천원인력배치", "", 2];
  // When two swap places, the shorter one has moved.
  assert.deepEqual(kinds([now, plan, cost("8,500")], [now, cost("9,300"), plan]), [
    ["edited", 1, "9,300", "8,500", undefined], ["moved", 2, "추진일정1단계열람실조명교체2단계야간근무인력배치", "", 1],
  ]);
  assert.deepEqual(kinds([now, longer, cost("8,500")], [now.slice(0, 2), cost("9,300"), longer]), [
    ["deleted", 0, "", "야간 대출 업무 담당 없음", undefined], moved, ["edited", 1, "9,300", "8,500", undefined],
  ]);
  // What is gone from it is told where it is now.
  assert.deepEqual(kinds([now, longer, cost("8,500", "남은 돈은 넘긴다")], [now, cost("8,500"), longer]), [
    ["moved", 1, "예산시설정비12,000천원인력배치8,500", "", 2], ["deleted", 1, "", "남은 돈은 넘긴다", undefined],
  ]);
});
