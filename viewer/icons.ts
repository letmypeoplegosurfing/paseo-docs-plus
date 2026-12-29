/** The icons of the bars. All are lines of one width on a grid of 16, drawn in the color of the text. */
const SHAPES = {
  search: '<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/>',
  more: '<path d="M3.5 8h.01M8 8h.01M12.5 8h.01" stroke-width="2.2"/>',
  pencil: '<path d="M3 13l.7-3 7-7.1a1.2 1.2 0 0 1 1.7 0l.7.7a1.2 1.2 0 0 1 0 1.7L6 12.3zM9.3 4.4l2.3 2.3"/>',
  chevron: '<path d="m5 6.5 3 3 3-3"/>',
  bold: '<path d="M5 3h3.8a2.4 2.4 0 0 1 0 4.8H5zM5 7.8h4.5a2.6 2.6 0 0 1 0 5.2H5z"/>',
  italic: '<path d="M7 3h5M4 13h5M9.5 3l-3 10"/>',
  strike: '<path d="M2.5 8h11M11.3 5C10.9 3.7 9.7 3 8 3 6 3 4.7 3.9 4.7 5.3c0 .5.1.9.4 1.2M4.5 10.8C4.9 12.2 6.2 13 8.1 13c2.1 0 3.4-1 3.4-2.5 0-.3 0-.6-.2-.9"/>',
  code: '<path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"/>',
  link: '<path d="M6.6 9.4a2.8 2.8 0 0 0 4 0l2.1-2.1a2.83 2.83 0 0 0-4-4l-.8.8M9.4 6.6a2.8 2.8 0 0 0-4 0L3.3 8.7a2.83 2.83 0 0 0 4 4l.8-.8"/>',
  formula: '<path d="M1.5 8.5H3L5.2 13 7.7 3H14M9.3 7l4 5M13.3 7l-4 5"/>',
  table: '<path d="M2.5 3.5h11v9h-11zM2.5 8h11M8 3.5v9"/>',
  plus: '<path d="M8 3.5v9M3.5 8h9"/>',
  grip: '<path d="M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01" stroke-width="2"/>',
  dots: '<path d="M8 4h.01M8 8h.01M8 12h.01" stroke-width="2.2"/>',
  indent: '<path d="M2.5 4v8M5.5 8h8M10.5 5l3 3-3 3"/>',
  outdent: '<path d="M13.5 4v8M10.5 8h-8M5.5 5l-3 3 3 3"/>',
  undo: '<path d="M3 6h6.5a3.5 3.5 0 0 1 0 7H6M6 3 3 6l3 3"/>',
  redo: '<path d="M13 6H6.5a3.5 3.5 0 0 0 0 7H10M10 3l3 3-3 3"/>',
};

export type IconName = keyof typeof SHAPES;

export function icon(name: IconName): Element {
  const shape = `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">${SHAPES[name]}</svg>`;
  return new DOMParser().parseFromString(shape, "text/html").body.firstElementChild as Element;
}
