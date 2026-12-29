/**
 * The colors of diagrams: warm autumn tones close to gruvbox, like those of the plugin Project
 * Icons. Mermaid derives everything that is not named here from these.
 */
interface Palette {
  ink: string;
  fill: string;
  edge: string;
  line: string;
  group: string;
  groupEdge: string;
  note: string;
  noteEdge: string;
  /** Something urgent in a plan. */
  alarm: string;
  alarmEdge: string;
  /** Backgrounds for things in a row, such as the parts of a pie, and the edges that go with them. */
  fills: string[];
  edges: string[];
}

const LIGHT: Palette = {
  ink: "#3c3836",
  fill: "#fbf1dc",
  edge: "#d79921",
  line: "#928374",
  group: "#fdf9ef",
  groupEdge: "#e6d8b5",
  note: "#e9ecd0",
  noteEdge: "#a9a94f",
  alarm: "#f0a08c",
  alarmEdge: "#cc241d",
  fills: ["#f3cf8e", "#c9d3a0", "#eeb49a", "#b5d1c6", "#e2b9c0", "#d8c3a5"],
  edges: ["#d79921", "#98971a", "#d65d0e", "#689d6a", "#b16286", "#a07d55"],
};

const DARK: Palette = {
  ink: "#ebdbb2",
  fill: "#423620",
  edge: "#c9942b",
  line: "#a89984",
  group: "#292623",
  groupEdge: "#504945",
  note: "#373a1f",
  noteEdge: "#8b8b33",
  alarm: "#8a2a22",
  alarmEdge: "#fb4934",
  fills: ["#76551b", "#53582a", "#7a3d1e", "#3a5a4e", "#63384c", "#5c4a35"],
  edges: ["#d79921", "#98971a", "#d65d0e", "#689d6a", "#b16286", "#a89984"],
};

/** Readable on all of `edges`, in both palettes. */
const ON_EDGE = "#1d1a17";
/** Mermaid has this many slots in its longest list, and falls back to colors of its own. */
const SLOTS = 20;
const cycle = (colors: string[], count: number) => Array.from({ length: count }, (_, index) => colors[index % colors.length]);

/** A document can choose a theme of Mermaid's own. Its colors must not be mixed with these. */
const OWN_THEME = /^\s*---[\s\S]*?\btheme(Variables)?\s*:[\s\S]*?^\s*---|%%\{[\s\S]*?\btheme(Variables)?\b[\s\S]*?\}%%/m;
export const hasOwnTheme = (source: string) => OWN_THEME.test(source);

/** What Mermaid is told about colors. `background` is that of the page. */
export function diagramTheme(isDark: boolean, background: string) {
  const { ink, fill, edge, line, group, groupEdge, note, noteEdge, alarm, alarmEdge, fills, edges } = isDark ? DARK : LIGHT;
  return {
    theme: "base" as const,
    journey: { actorColours: edges },
    themeVariables: {
      darkMode: isDark,
      background,
      primaryColor: fill,
      primaryTextColor: ink,
      primaryBorderColor: edge,
      secondaryColor: fills[1],
      tertiaryColor: group,
      lineColor: line,
      textColor: ink,
      titleColor: ink,
      mainBkg: fill,
      nodeBorder: edge,
      nodeTextColor: ink,
      clusterBkg: group,
      clusterBorder: groupEdge,
      edgeLabelBackground: background,
      noteBkgColor: note,
      noteBorderColor: noteEdge,
      noteTextColor: ink,
      actorBkg: fill,
      actorBorder: edge,
      actorLineColor: groupEdge,
      signalColor: line,
      signalTextColor: ink,
      strokeWidth: "1.25px",
      clusterStrokeWidth: "1px",
      radius: "8px",
      dropShadow: "none",
      bkgColorArray: fills,
      borderColorArray: edges,
      seriesColorArray: cycle(fills, SLOTS),
      // A line often runs over bars in the color before it.
      plotColorArray: cycle([edges[0], edges[4], edges[3], edges[2], edges[1], edges[5]], 12),
      cScale: cycle(fills, 12),
      cScaleInv: cycle(edges, 12),
      cScaleLabel: cycle([ink], 12),
      // The middle of a mind map.
      git: cycle(edges, 8),
      gitBranchLabel: cycle([ON_EDGE], 8),
      gitNodeColors: true,
      gitTextInk: ink,
      ...Object.fromEntries(cycle(fills, 8).map((color, index) => [`gitBranchLabelBkg${index}`, color])),
      sectionBkgColor: group,
      altSectionBkgColor: background,
      sectionBkgColor2: group,
      gridColor: groupEdge,
      taskBkgColor: fills[0],
      taskBorderColor: edge,
      taskTextColor: ink,
      taskTextOutsideColor: ink,
      activeTaskBkgColor: fills[1],
      activeTaskBorderColor: edges[1],
      doneTaskBkgColor: groupEdge,
      doneTaskBorderColor: line,
      critBkgColor: alarm,
      critBorderColor: alarmEdge,
      critTextColor: ink,
      todayLineColor: alarmEdge,
      ...Object.fromEntries(fills.map((color, index) => [`pie${index + 1}`, color])),
      pieStrokeColor: background,
      pieStrokeWidth: "2px",
      pieOuterStrokeWidth: "0px",
      pieOpacity: "1",
      pieTitleTextColor: ink,
      pieSectionTextColor: ink,
      pieLegendTextColor: ink,
    },
  };
}

/** Groups are quiet, whatever row they are in. A group that the document colors keeps its color. */
export function calmGroups(svg: SVGSVGElement, isDark: boolean): void {
  const { fills, edges, group, groupEdge } = isDark ? DARK : LIGHT;
  for (const box of svg.querySelectorAll(".cluster > rect")) {
    if (fills.includes(box.getAttribute("fill") ?? "")) box.setAttribute("fill", group);
    if (edges.includes(box.getAttribute("stroke") ?? "")) box.setAttribute("stroke", groupEdge);
  }
}
