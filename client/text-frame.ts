import type { PluginFilePanelProps } from "@getpaseo/plugin/client";
import type { TextTheme } from "../shared/view-options";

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

type Colors = Record<(typeof COLORS)[number], string>;

const PAGES = {
  light: {
    surface0: "#ffffff",
    surface1: "#fafafa",
    surface2: "#f1f1f0",
    foreground: "#1f1f1e",
    foregroundMuted: "#6b6a66",
    border: "#e4e4e2",
  },
  dark: {
    surface0: "#191919",
    surface1: "#202020",
    surface2: "#2c2c2c",
    foreground: "#e6e6e5",
    foregroundMuted: "#9b9a97",
    border: "#373737",
  },
};
/** For pages that are not as bright as the theme, whose signal colors would be hard to see. */
const SIGNALS = {
  light: {
    accent: "#1f6fc4",
    accentForeground: "#ffffff",
    statusSuccess: "#1a7f45",
    statusWarning: "#96610a",
    statusDanger: "#c93a32",
  },
  dark: {
    accent: "#6aa9ec",
    accentForeground: "#10151b",
    statusSuccess: "#6cc08b",
    statusWarning: "#e0a84e",
    statusDanger: "#ee7b73",
  },
};

/** The colors for the editor. */
export function editorColors({ colors }: PluginFilePanelProps["theme"], choice: TextTheme): Colors {
  const own = Object.fromEntries(COLORS.map((name) => [name, colors[name]])) as Colors;
  if (choice === "paseo") return own;
  const isSame = isDark(own.surface0) === (choice === "dark");
  return { ...own, ...(isSame ? {} : SIGNALS[choice]), ...PAGES[choice] };
}

export function themeMessage(theme: PluginFilePanelProps["theme"], choice: TextTheme = "paseo") {
  const colors = editorColors(theme, choice);
  return { type: "theme", colors, isDark: isDark(colors.surface0) };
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
