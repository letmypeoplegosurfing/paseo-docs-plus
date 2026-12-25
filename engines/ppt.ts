// Turns PowerPoint 97-2003 files into drawings that a browser shows.
import { parsePpt, renderSlide } from "@file-viewer/ppt";
import type { Drawings } from "./drawings";

export function convert(bytes: Uint8Array): Drawings {
  const document = parsePpt(bytes);
  const pictures: Drawings["pictures"] = {};
  const pages = document.slides.map(({ size, hidden }, index) => {
    const { html } = renderSlide(document, index, {
      mediaControls: false,
      // WebKit misplaces HTML inside of drawings, so phones need the text as a part of them.
      textLayout: "measured",
      textOutput: "svg",
      // Many slides can use one picture, so they only get its name.
      assetUrl: ({ id, mimeType, bytes: content }) => {
        if (!/^image\/(png|jpeg|gif|bmp|webp|svg\+xml)$/.test(mimeType)) return;
        pictures[id] = { bytes: content, type: mimeType };
        return `blob:${id}`;
      },
    });
    return {
      ...size,
      html: html
        .replaceAll('href="#pptjs-slide=', 'href="#page-')
        .replaceAll("<g data-ppt-line=", '<g class="line" data-ppt-line='),
      isHidden: hidden,
    };
  });
  return { pages, pictures };
}
