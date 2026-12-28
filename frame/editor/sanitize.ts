import type { Env } from "./env";
import { h } from "../../viewer/dom";
import { withEmojis } from "./emoji";

const TAGS = new Set(
  (
    "a abbr b bdi bdo blockquote br caption center cite code col colgroup dd del details dfn div dl dt em " +
    "figcaption figure h1 h2 h3 h4 h5 h6 hr i img ins kbd li mark ol p picture pre q rp rt ruby s samp " +
    "small span strike strong sub summary sup table tbody td tfoot th thead tr tt u ul var"
  ).split(" "),
);
const ATTRIBUTES = new Set("align alt colspan dir height lang open rowspan start title valign width".split(" "));
/** Elements whose content is not text either. */
const DROPPED = new Set("script style iframe object embed template noscript svg math textarea select".split(" "));

/** Shows HTML of a document without anything that could run or reach the network. */
export function sanitize(html: string, env: Env): DocumentFragment {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  const result = document.createDocumentFragment();
  for (const child of [...body.childNodes]) result.append(...clean(child, env));
  return result;
}

function clean(node: Node, env: Env): Node[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.nodeValue ?? "";
    return [document.createTextNode(node.parentElement?.closest("code, pre") ? text : withEmojis(text))];
  }
  if (!(node instanceof HTMLElement) && node.nodeType !== Node.ELEMENT_NODE) return [];
  const element = node as HTMLElement;
  const name = element.localName;
  if (DROPPED.has(name)) return [];
  const children = [...element.childNodes].flatMap((child) => clean(child, env));
  if (!TAGS.has(name)) return children;
  const copy = document.createElement(name);
  for (const attribute of element.attributes) {
    if (ATTRIBUTES.has(attribute.name)) copy.setAttribute(attribute.name, attribute.value);
  }
  const href = element.getAttribute("href");
  if (name === "a" && href && isSafe(href)) copy.setAttribute("href", href);
  if (name === "img") {
    const picture = element.closest<HTMLElement>("picture");
    const source = (picture && pictureSource(picture, env)) ?? element.getAttribute("src") ?? "";
    showImage(copy as HTMLImageElement, source, env);
  }
  copy.append(...children);
  return [copy];
}

export const isSafe = (address: string) =>
  !/^[\s\u0000-\u001f]*(?!https?:|mailto:|tel:)[a-z][a-z\d+.-]*:/i.test(address);

/** What the app says about files, in the language of the user. */
const REASONS: Record<string, string> = {
  "The file does not exist": "imageMissing",
  "The file is outside of the workspace": "imageOutside",
  "This is not an image": "imageUnsupported",
};

/** Loads an image. One from the internet can wait for a click, because its server learns about it. */
export function showImage(image: HTMLImageElement, source: string, env: Env): void {
  let current: HTMLElement = image;
  const show = (next: HTMLElement) => {
    if (next !== current) current.replaceWith(next);
    current = next;
  };
  const watch = <Element extends HTMLElement>(element: Element) => {
    if (!source.startsWith("data:")) element.dataset.source = source;
    element.addEventListener("refresh", load);
    return element;
  };
  const fail = (reason: string) => {
    image.dataset.state = "failed";
    show(watch(placeholder(source, `${env.t("imageFailed")} ${reason}`)));
  };
  function load(): void {
    env.image(source).then(
      (address) => {
        image.src = address;
        image.dataset.state = "ready";
        show(image);
      },
      ({ message }: Error) => fail(REASONS[message] ? env.t(REASONS[message]) : message),
    );
  }
  image.addEventListener("error", () => fail(env.t("imageUnsupported")));
  image.dataset.state = "loading";
  watch(image);
  if (!env.isBlocked(source)) return load();
  // The image is not in the page yet.
  queueMicrotask(() => show(watch(placeholder(source, env.t("loadImage"), load))));
}

/** The image of a <picture> that fits the colors of the page. */
function pictureSource(picture: HTMLElement, env: Env): string | null {
  for (const source of picture.querySelectorAll("source")) {
    const scheme = /^\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)$/.exec(source.media.trim())?.[1];
    const fits = scheme ? (scheme === "dark") === env.isDark : !source.media || matchMedia(source.media).matches;
    const address = source.getAttribute("srcset")?.trim().split(/,?\s+/)[0];
    if (fits && address) return address;
  }
  return null;
}

export function placeholder(source: string, text: string, onclick?: () => void): HTMLElement {
  const name = source.startsWith("data:") ? "" : source;
  return h(
    onclick ? "button" : "span",
    {
      class: "image-placeholder",
      contenteditable: "false",
      onmousedown: (event: MouseEvent) => event.preventDefault(),
      onclick: (event: MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        onclick?.();
      },
    },
    h("span", {}, text),
    h("small", {}, name),
  );
}
