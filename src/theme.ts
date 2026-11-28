import { hex } from "./textstyle";

/** Central topic and accent first, then six branch colours (the Glossolalie palette). */
export const CUSTOM_DEFAULT = ["#0d9488", "#0d9488", "#1e3a5f", "#156775", "#3d5f8a", "#0a6f66", "#5e7fa3"];

/** Seven valid colours: whatever the saved list gets right, defaults for the rest (a map file may hold anything). */
export const customColors = (saved?: string[]): string[] => CUSTOM_DEFAULT.map((d, i) => hex(saved?.[i]) ?? d);

/** The user-defined theme in the shape the built-in themes use. */
export function customTheme(saved?: string[]) {
  const [root, ...palette] = customColors(saved);
  return { name: "Custom", root, accent: root, palette };
}

/** The built-in themes: central topic, accent and branch colours. */
export const THEMES: Record<string, { name: string; root: string; accent: string; palette: string[] }> = {
  classic: { name: "Glossolalie", root: "#0d9488", accent: "#0d9488", palette: ["#0d9488", "#1e3a5f", "#156775", "#3d5f8a", "#0a6f66", "#5e7fa3"] },
  ocean: { name: "Ocean", root: "#0b6e99", accent: "#0b6e99", palette: ["#1098ad", "#3b5bdb", "#1971c2", "#0ca678", "#7048e8", "#15aabf"] },
  forest: { name: "Forest", root: "#2b8a3e", accent: "#2b8a3e", palette: ["#5c940d", "#2f9e44", "#099268", "#e67700", "#a61e4d", "#4263eb"] },
  sunset: { name: "Sunset", root: "#d9480f", accent: "#d9480f", palette: ["#f03e3e", "#f76707", "#fab005", "#d6336c", "#ae3ec9", "#e8590c"] },
  mono: { name: "Mono", root: "#343a40", accent: "#343a40", palette: ["#495057", "#868e96", "#6c757d", "#343a40", "#adb5bd", "#212529"] },
};
