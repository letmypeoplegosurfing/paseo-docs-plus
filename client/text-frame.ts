import type { PluginFilePanelProps } from "@getpaseo/plugin/client";

/** The page for the editor in `frame/`. `engine` is its code, compressed and as base64. */
export const textFrameHtml = (engine: string) => `<body><script>
(async () => {
  const bytes = Uint8Array.from(atob("${engine}"), (letter) => letter.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  new Function(await new Response(stream).text())();
})();
</script></body>`;

const COLORS = [
  "surface0",
  "surface1",
  "surface2",
  "foreground",
  "foregroundMuted",
  "border",
  "accent",
  "accentForeground",
  "statusSuccess",
  "statusWarning",
  "statusDanger",
] as const;

export function themeMessage({ colors }: PluginFilePanelProps["theme"]) {
  return {
    type: "theme",
    colors: Object.fromEntries(COLORS.map((name) => [name, colors[name]])),
    isDark: isDark(colors.surface0),
  };
}

/** Themes of plugins only have colors, not a name for how bright they are. */
export function isDark(color: string): boolean {
  const hex = /^#([\da-f]{3,8})$/i.exec(color)?.[1];
  const digits = hex && (hex.length < 6 ? [...hex].map((digit) => digit + digit).join("") : hex);
  const [red = 255, green = 255, blue = 255] = digits
    ? [0, 2, 4].map((start) => Number.parseInt(digits.slice(start, start + 2), 16))
    : (color.match(/[\d.]+/g) ?? []).map(Number);
  return red * 0.299 + green * 0.587 + blue * 0.114 < 128;
}
