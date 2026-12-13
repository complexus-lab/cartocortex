import { Node } from "./model";
import { Menu } from "./Menu";
import { TEMPLATES } from "./templates";
import { THEMES } from "./theme";
import { baseName } from "./files";

export type ExportKind = "xmind" | "md" | "opml" | "mm" | "mmap" | "png" | "pdf";
type Layout = NonNullable<Node["layout"]>;

const STRUCTURES: readonly (readonly [Layout, string])[] = [
  ["right", "Logic (right)"], ["left", "Logic (left)"], ["map", "Map (both sides)"], ["map-ccw", "Map (anticlockwise)"], ["down", "Org chart (down)"],
  ["up", "Org chart (up)"], ["tree", "Tree (right)"], ["tree-left", "Tree (left)"], ["fish", "Fishbone (head right)"], ["fish-left", "Fishbone (head left)"],
  ["line", "Timeline (horizontal)"], ["vline", "Timeline (vertical)"], ["brace", "Brace (right)"], ["brace-left", "Brace (left)"], ["matrix", "Matrix (columns)"],
  ["matrix-row", "Matrix (rows)"],
];

type Props = {
  desktop: boolean; // the native app, which has file paths: Save as… and recent files
  recent: string[];
  layout: Layout; // the open sheet's structure
  theme: string; // the open sheet's theme id
  bounded: boolean; // the selected topic has a boundary
  linking: boolean;
  summarizing: boolean;
  outline: boolean; // the outline view is showing
  panel: boolean;
  canUndo: boolean;
  canRedo: boolean;
  dirty: boolean;
  autosaveOff: boolean;
  query: string;
  hits: number;
  searchBox: React.RefObject<HTMLInputElement | null>;
  on: {
    newDoc: () => void;
    open: (path?: string) => void;
    save: (asNew?: boolean) => void;
    startFrom: (root: Node) => void;
    exportAs: (kind: ExportKind) => void;
    newChild: () => void;
    newSibling: () => void;
    floatAtCentre: () => void;
    toggleLinking: () => void;
    toggleBound: () => void;
    summary: () => void;
    setLayout: (layout: Layout) => void;
    chooseTheme: (id: string) => void;
    toggleOutline: () => void;
    togglePanel: () => void;
    fit: () => void;
    present: () => void;
    undo: () => void;
    redo: () => void;
    del: () => void;
    search: (q: string) => void;
    nextHit: () => void;
    clearSearch: () => void;
  };
};

/** The top bar: File, Insert and View menus, undo, redo, delete, find and save. */
export default function Toolbar({ desktop, recent, layout, theme, bounded, linking, summarizing, outline, panel, canUndo, canRedo, dirty, autosaveOff, query, hits, searchBox, on }: Props) {
  return (
    <div className="toolbar">
      <Menu label="File" items={[
        { label: "New map", kbd: "⌘N", on: on.newDoc },
        { label: "Open…", kbd: "⌘O", on: () => on.open() },
        { label: "Save", kbd: "⌘S", on: () => on.save() },
        ...(desktop ? [{ label: "Save as…", kbd: "⇧⌘S", on: () => on.save(true) }] : []),
        { heading: "New from template" },
        ...TEMPLATES.map((x) => ({ label: x.name, on: () => on.startFrom(x.build()) })),
        ...(desktop && recent.length ? [{ heading: "Recent" }, ...recent.map((p) => ({ label: baseName(p), title: p, on: () => on.open(p) }))] : []),
        { heading: "Export" },
        { label: "XMind (.xmind)", on: () => on.exportAs("xmind") },
        { label: "Markdown (.md)", on: () => on.exportAs("md") },
        { label: "OPML (.opml)", on: () => on.exportAs("opml") },
        { label: "FreeMind (.mm)", on: () => on.exportAs("mm") },
        { label: "MindManager (.mmap)", on: () => on.exportAs("mmap") },
        { label: "Image (.png)", on: () => on.exportAs("png") },
        { label: "Document (.pdf)", on: () => on.exportAs("pdf") },
      ]} />
      <Menu label="Insert" items={[
        { label: "Child topic", kbd: "Tab", on: on.newChild },
        { label: "Sibling topic", kbd: "↵", on: on.newSibling },
        { label: "Floating topic", title: "Free-standing topic (or double-click the canvas)", on: on.floatAtCentre },
        "-",
        { label: linking ? "Relationship: pick the target…" : "Relationship", title: "Choose this, then click the target topic", on: on.toggleLinking },
        { label: "Boundary", checked: bounded, on: on.toggleBound },
        {
          label: summarizing ? "Summary: pick the range end…" : "Summary",
          title: "Select several sibling topics first, or choose this and then click the last topic of the range",
          on: on.summary,
        },
      ]} />
      <Menu label="View" items={[
        { heading: "Structure" },
        ...STRUCTURES.map(([v, l]) => ({ label: l, checked: layout === v, on: () => on.setLayout(v) })),
        { heading: "Theme" },
        ...[...Object.entries(THEMES).map(([id, t]) => [id, t.name]), ["custom", "Custom…"]].map(([id, name]) => ({
          label: name, checked: theme === id, on: () => on.chooseTheme(id),
        })),
        "-",
        { label: "Outline view", checked: outline, on: on.toggleOutline },
        { label: "Side panel", checked: panel, on: on.togglePanel },
        { label: "Fit map to window", disabled: outline, on: on.fit },
        { label: "Present", on: on.present },
      ]} />
      <span className="sep" />
      <button onClick={on.undo} disabled={!canUndo} title="Undo (⌘Z)">↶ Undo</button>
      <button onClick={on.redo} disabled={!canRedo} title="Redo (⇧⌘Z)">↷ Redo</button>
      <button onClick={on.del} title="Delete the selected topic (⌫)">Delete</button>
      <span className="grow" />
      <input
        ref={searchBox}
        className="search"
        placeholder={`Find ⌘F${query ? ` (${hits})` : ""}`}
        value={query}
        onChange={(e) => on.search(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") on.nextHit();
          if (e.key === "Escape") (on.clearSearch(), e.currentTarget.blur());
        }}
      />
      <button className={dirty ? "on" : ""} onClick={() => on.save()} title={dirty ? "Save: unsaved changes (⌘S)" : "Save (⌘S)"}>Save</button>
      {autosaveOff && <span className="warn" title="The browser storage is full, so no recovery copy is kept. Save to a file.">Autosave is off: save to a file</span>}
    </div>
  );
}
