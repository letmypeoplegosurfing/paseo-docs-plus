import { type PluginFilePanelProps, useRpc } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { z } from "zod";
import { countMatchesRpc, openDocumentRpc, pageLinesRpc, renderPageRpc } from "../shared/hwp";
import { DocumentFrame, type PostToFrame } from "./document-frame";

/** A message to the frame can hold 4 MB, and a page with pictures can be larger. */
const PART_LENGTH = 1_000_000;

const requestMessage = z.discriminatedUnion("type", [
  z.object({ type: z.literal("need"), page: z.number() }),
  z.object({ type: z.literal("count"), query: z.string() }),
  z.object({ type: z.literal("lines") }),
]);

const STYLE = `
.page { background: #fff; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3); overflow: hidden; }
.page text { white-space: pre; }`;

// Only pages near the view are in the frame, so documents with hundreds of pages stay fast.
const SCRIPT = `
const parts = new Map();
const waiting = new Map();
let counted = () => {};
let listed = () => {};
const pageLines = () => new Promise((resolve) => {
  listed = resolve;
  post({ type: "lines" });
});
const drawn = (page) => pages[page].dataset.drawn
  ? Promise.resolve()
  : new Promise((resolve) => waiting.set(page, resolve));
const countMatches = (query) => new Promise((resolve) => {
  counted = resolve;
  post({ type: "count", query });
});
// Documents can come from anyone, so only shapes, text and pictures inside the file are kept.
const STATIC = new Set(("svg g defs symbol use title desc path rect circle ellipse line polyline polygon "
  + "text tspan image clipPath mask pattern marker linearGradient radialGradient stop filter feBlend "
  + "feColorMatrix feComponentTransfer feComposite feDropShadow feFlood feFuncA feFuncB feFuncG "
  + "feFuncR feGaussianBlur feMerge feMergeNode feMorphology feOffset").split(" "));
function staticSvg(text) {
  // Nothing runs or loads in a document made by the parser.
  const svg = new DOMParser().parseFromString(text, "text/html").body.querySelector("svg");
  for (const element of svg?.querySelectorAll("*") ?? []) {
    if (element.namespaceURI !== svg.namespaceURI || !STATIC.has(element.localName)) element.remove();
  }
  for (const element of svg ? [svg, ...svg.querySelectorAll("*")] : []) {
    for (const { name, value } of [...element.attributes]) {
      const isLink = /(^|:)(href|src)$/i.test(name);
      if (/^on/i.test(name) || (isLink && !/^(#|data:image\\/)/i.test(value))) element.removeAttribute(name);
    }
  }
  return svg ? [svg] : [];
}
const observer = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const page = Number(target.dataset.page);
    if (isIntersecting) {
      if (!target.dataset.asked) { target.dataset.asked = "1"; post({ type: "need", page }); }
    } else if (target.dataset.asked) {
      delete target.dataset.asked;
      delete target.dataset.drawn;
      target.replaceChildren();
    }
  }
}, { root: scroller, rootMargin: "1500px 0px" });
onMessage((message) => {
  if (message.type === "pages") {
    observer.disconnect();
    parts.clear();
    const elements = message.pages.map(({ width, height }, page) => {
      // After an update, a page keeps its old picture until the new one arrives.
      const element = pages[page] ?? document.createElement("div");
      delete element.dataset.asked;
      delete element.dataset.drawn;
      element.className = "page";
      element.dataset.page = page;
      element.style.width = width + "px";
      element.style.height = height + "px";
      return element;
    });
    setPages(elements, elements);
    pages.forEach((element) => observer.observe(element));
  } else if (message.type === "part") {
    const { page, index, text, last } = message;
    const svg = (index === 0 ? "" : parts.get(page) ?? "") + text;
    if (!last) return void parts.set(page, svg);
    parts.delete(page);
    if (!pages[page]?.dataset.asked) return;
    // Pages use the same ids for different things.
    const drawing = svg.replace(/( id="|url\\(#|href="#)/g, "$1p" + page + "-");
    pages[page].replaceChildren(...staticSvg(drawing));
    pages[page].dataset.drawn = "1";
    markChanges();
    waiting.get(page)?.();
    waiting.delete(page);
  } else if (message.type === "counts") {
    counted(message.counts);
  } else if (message.type === "lines") {
    listed(message.lines);
  }
});
// Every letter is an element of its own, so lines and spaces have to come from their places.
addEventListener("copy", (event) => {
  const selection = getSelection();
  if (event.target instanceof HTMLInputElement || !selection.rangeCount) return;
  const range = selection.getRangeAt(0);
  let copied = "";
  let previous;
  for (const element of container.querySelectorAll("text")) {
    if (!range.intersectsNode(element)) continue;
    const box = element.getBoundingClientRect();
    if (previous) {
      if (Math.abs(box.bottom - previous.bottom) > box.height / 2) copied += "\\n";
      else if (box.left - previous.right > box.height / 8 && !copied.endsWith(" ")) copied += " ";
    }
    copied += element.textContent;
    previous = box;
  }
  event.clipboardData.setData("text/plain", copied);
  event.preventDefault();
});`;

export function HwpPanel(props: PluginFilePanelProps) {
  const { file } = props;
  const queryClient = useQueryClient();
  const openDocument = useRpc(openDocumentRpc);
  const renderPage = useRpc(renderPageRpc);
  const countMatches = useRpc(countMatchesRpc);
  const pageLines = useRpc(pageLinesRpc);

  const { data, error } = useQuery({
    queryKey: ["hwp", file.path],
    queryFn: async () => {
      const result = await openDocument({ path: file.path });
      if ("failure" in result) throw new Error(result.failure);
      return result;
    },
    retry: false,
    staleTime: 0,
  });
  useEffect(
    () => file.watch(() => void queryClient.invalidateQueries({ queryKey: ["hwp", file.path] })),
    [file, queryClient],
  );

  const sendPage = async (page: number, version: string, post: PostToFrame) => {
    const { svg } = await renderPage({ path: file.path, version, page });
    for (let index = 0; index * PART_LENGTH < svg.length; index += 1) {
      post({
        type: "part",
        page,
        index,
        text: svg.slice(index * PART_LENGTH, (index + 1) * PART_LENGTH),
        last: (index + 1) * PART_LENGTH >= svg.length,
      });
    }
  };
  // A request that fails because the file changed is made again after the reload.
  const report = (reason: unknown) => console.warn("[docs-plus]", reason);

  return (
    <DocumentFrame
      panel={props}
      content={data ?? null}
      failure={error?.message}
      style={STYLE}
      script={SCRIPT}
      send={({ pages }, post) => post({ type: "pages", pages })}
      onMessage={(value, post) => {
        const message = requestMessage.safeParse(value).data;
        if (!message || !data) return;
        const { version } = data;
        const source = { path: file.path, version };
        if (message.type === "need") {
          sendPage(message.page, version, post).catch(report);
        } else if (message.type === "count") {
          countMatches({ ...source, query: message.query })
            .then(({ counts }) => post({ type: "counts", counts }))
            .catch(report);
        } else {
          pageLines(source)
            .then(({ lines }) => post({ type: "lines", lines }))
            .catch(report);
        }
      }}
    />
  );
}
