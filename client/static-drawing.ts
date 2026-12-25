/**
 * For the frame's script: `staticNodes(text, pictures)` turns HTML or SVG into nodes. Documents
 * can come from anyone, so only shapes, text and pictures inside the file are kept. `pictures`
 * has the addresses of the ones that the text calls `blob:` and their name.
 */
export const STATIC_DRAWING = `
const DRAWING = new Set(("svg g defs symbol use title desc path rect circle ellipse line polyline polygon "
  + "text tspan image clipPath mask pattern marker linearGradient radialGradient stop filter feBlend "
  + "feColorMatrix feComponentTransfer feComposite feDropShadow feFlood feFuncA feFuncB feFuncG "
  + "feFuncR feGaussianBlur feMerge feMergeNode feMorphology feOffset foreignObject a").split(" "));
const MARKUP = new Set("div span p br img table colgroup col tbody tr td a".split(" "));
function staticNodes(text, pictures = {}) {
  // Nothing runs or loads in a document made by the parser.
  const { body } = new DOMParser().parseFromString(text, "text/html");
  for (const element of body.querySelectorAll("*")) {
    const isDrawing = element.namespaceURI === "http://www.w3.org/2000/svg";
    if (!(isDrawing ? DRAWING : MARKUP).has(element.localName)) element.remove();
  }
  for (const element of body.querySelectorAll("*")) {
    for (const { name, value } of [...element.attributes]) {
      if (/^on/i.test(name)) element.removeAttribute(name);
      if (!/(^|:)(href|src)$/i.test(name)) continue;
      const picture = value.startsWith("blob:") && pictures[value.slice(5)];
      if (picture) element.setAttribute(name, picture);
      else if (!(element.localName === "a" ? /^(#|https?:)/i : /^(#|data:image\\/)/i).test(value)) {
        element.removeAttribute(name);
      }
    }
  }
  return [...body.childNodes];
}`;
