import type { Command, EditorState } from "prosemirror-state";
import { schema } from "../markdown/schema";
import { blockAt, blocksIn, type Kind, kindOf, lastOf, outOfTable, parentOf, pathAt } from "./blocks";
import { cursorIn, targetOf } from "./block-selection";
import { turnInto } from "./commands";
import type { MenuItem } from "../../viewer/dom";
import type { IconName } from "../../viewer/icons";
import type { Env } from "./env";
import { insertBlocks } from "./commands";

const { nodes } = schema;

/** The kinds in menus, with their icons, shortcuts and what else people call them. */
export const KINDS: { kind: Kind; icon: IconName; hint: string; words: string }[] = [
  { kind: "text", icon: "text", hint: "", words: "text plain paragraph 텍스트 글 본문 일반" },
  { kind: "h1", icon: "h1", hint: "#", words: "h1 #1 heading1 title 제목1 큰제목 대제목" },
  { kind: "h2", icon: "h2", hint: "##", words: "h2 #2 heading2 subtitle 제목2 중간제목 중제목" },
  { kind: "h3", icon: "h3", hint: "###", words: "h3 #3 heading3 제목3 작은제목 소제목" },
  { kind: "h4", icon: "h4", hint: "####", words: "h4 #4 heading4 제목4" },
  { kind: "bullet", icon: "bullet", hint: "-", words: "bullet list ul 글머리 기호 목록 리스트 불릿" },
  { kind: "number", icon: "number", hint: "1.", words: "number numbered ordered list ol 번호 숫자 목록 리스트" },
  { kind: "todo", icon: "todo", hint: "[]", words: "todo to-do task checkbox 할일 체크 박스 체크리스트" },
  { kind: "toggle", icon: "toggle", hint: "", words: "toggle details fold collapse 토글 접기 펼치기" },
  { kind: "quote", icon: "quote", hint: ">", words: "quote blockquote 인용 인용문" },
  { kind: "callout", icon: "callout", hint: "", words: "callout alert note tip warning 콜아웃 알림 강조 참고 주의" },
  { kind: "code", icon: "codeBlock", hint: "```", words: "code codeblock 코드 블록 소스" },
  { kind: "math", icon: "formula", hint: "$$", words: "equation math latex katex block 수학 공식 방정식 수식 블록" },
];

export function kindItems(env: Env, run: (command: Command) => void, current?: Kind | null): MenuItem[] {
  return KINDS.map(({ kind, icon, words }) => ({
    id: kind,
    icon,
    label: env.t(`kind_${kind}`),
    words,
    isOn: kind === current,
    run: () => run(turnInto(kind)),
  }));
}

/** The kind of the block with the cursor, or null for several kinds. */
export function currentKind(state: EditorState): Kind | null {
  const target = targetOf(state, true);
  if (!target) return null;
  const blocks = blocksIn(blockAt(state.doc, target.parent).node).slice(target.from, target.to + 1);
  const kinds = new Set(blocks.map(kindOf));
  return kinds.size === 1 ? [...kinds][0] : null;
}

/** Puts a block at the cursor: instead of an empty line, or below one with text. */
export function insertAtCursor(create: () => ReturnType<typeof nodes.paragraph.create>, cursor = true): Command {
  return (state, dispatch, view) => {
    const inner = pathAt(state.doc, state.selection.from);
    if (!inner) return false;
    const path = outOfTable(state.doc, inner);
    const { node, list } = blockAt(state.doc, path);
    const isEmpty = !list && node.type === nodes.paragraph && node.content.size === 0;
    const place = [...parentOf(path), lastOf(path) + 1];
    const block = { node: create(), list: null };
    const siblings = blocksIn(blockAt(state.doc, parentOf(path)).node);
    const isLast = lastOf(path) === siblings.length - 1;
    // Something to go on writing in.
    const after = isLast && (block.node.isAtom || block.node.type === nodes.table);
    const added = after ? [block, { node: nodes.paragraph.create(), list: null }] : [block];
    return insertBlocks(place, added)(
      state,
      dispatch &&
        ((tr) => {
          if (isEmpty) {
            const position = tr.doc.resolve(state.selection.from);
            tr.delete(position.before(), position.after());
          }
          const target = isEmpty ? path : place;
          const next = block.node.isAtom && !cursor ? [...parentOf(target), lastOf(target) + 1] : target;
          dispatch(cursorIn(tr, next).scrollIntoView());
        }),
      view,
    );
  };
}

export function emptyTable(rows = 3, columns = 3) {
  const cells = (type: typeof nodes.table_cell) => Array.from({ length: columns }, () => type.create(null, nodes.paragraph.create()));
  return nodes.table.create(
    null,
    Array.from({ length: rows }, (_, row) =>
      nodes.table_row.create(null, cells(row === 0 ? nodes.table_header : nodes.table_cell)),
    ),
  );
}
