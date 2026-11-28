import { useEffect, useMemo, useRef, useState } from "react";
import {
  Box, Node, addChild, addSibling, clone, findNode, discard, layout, mk, moveAll, neighbour, parentOf, patch, patchAll, rename,
  reveal, search, thumbW, toMarkdown, toggle, validImage, visibleIds,
} from "./model";
import { exportXmind } from "./xmind";
import { toOpml } from "./outline-io";
import { toFreemind } from "./freemind";
import { toMindmanager } from "./mindmanager";
import { downscale } from "./image";
import { TEMPLATES } from "./templates";
import { customColors, customTheme } from "./theme";
import { Menu } from "./Menu";
import { Opened, baseName, confirmDiscard, docBytes, download, extOf, keepsPath, loadRecent, parseDocReport, pickImage, pickOpen, pickSavePath, pushRecent, readPath, saveRecent, writePath } from "./files";
import { Book, bookJson, parseBook, sheetTitle } from "./book";
import { clearTab, saveTab, setUnsaved, wasUnsaved } from "./recovery";
import { branchD, braces, mapSvg, mapToPdf, mapToPng, relD } from "./export";
import Outline from "./Outline";
import { normalizeUrl } from "./links";
import { PRIORITIES, PROGRESS, prioColors } from "./task";
import { textStyle } from "./textstyle";
import RichEdit from "./RichEdit";
import { runStyle, validRuns } from "./rich";
import { addSummary, canSummarize, editSummary, removeSummary, siblingSpan, summaryD, summaryGeo } from "./summary";

type S = { root: Node; past: Node[]; future: Node[]; sel: string; edit: string | null };
type Hist = { past: Node[]; future: Node[]; sel: string };
// Sheets. The open sheet lives in `S`; `roots[cur]` here is stale until the sheet is parked (see `park` below).
type Sheets = { roots: Node[]; hist: Hist[]; cur: number };
const MAX_UNDO = 200; // each step keeps a version of the tree alive
const emptyHist = (r: Node): Hist => ({ past: [], future: [], sel: r.id });

const THEMES: Record<string, { name: string; root: string; accent: string; palette: string[] }> = {
  classic: { name: "Glossolalie", root: "#0d9488", accent: "#0d9488", palette: ["#0d9488", "#1e3a5f", "#156775", "#3d5f8a", "#0a6f66", "#5e7fa3"] },
  ocean: { name: "Ocean", root: "#0b6e99", accent: "#0b6e99", palette: ["#1098ad", "#3b5bdb", "#1971c2", "#0ca678", "#7048e8", "#15aabf"] },
  forest: { name: "Forest", root: "#2b8a3e", accent: "#2b8a3e", palette: ["#5c940d", "#2f9e44", "#099268", "#e67700", "#a61e4d", "#4263eb"] },
  sunset: { name: "Sunset", root: "#d9480f", accent: "#d9480f", palette: ["#f03e3e", "#f76707", "#fab005", "#d6336c", "#ae3ec9", "#e8590c"] },
  mono: { name: "Mono", root: "#343a40", accent: "#343a40", palette: ["#495057", "#868e96", "#6c757d", "#343a40", "#adb5bd", "#212529"] },
};
const ICONS = ["⭐", "❗", "❓", "✅", "❌", "💡", "🔥", "🚩", "⚠️", "❤️"];
const SHAPES = [["round", "Round"], ["rect", "Box"], ["line", "Line"]] as const;

export const KEY = "mindmap.autosave";
const load = (primary: boolean, restored?: string): Book => {
  try {
    if (restored) return parseBook(restored); // an unsaved tab left by a previous run
    if (!primary) throw 0; // otherwise only the first tab restores and keeps the autosave
    return parseBook(localStorage.getItem(KEY) ?? "");
  } catch {
    return { roots: [{ ...mk("Central topic"), children: [mk("Branch 1"), mk("Branch 2")] }], cur: 0 };
  }
};

const isTauri = "__TAURI_INTERNALS__" in window;

async function saveFile(name: string, ext: string, content: string | Uint8Array) {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  if (isTauri) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { writeFile } = await import("@tauri-apps/plugin-fs");
    const path = await save({ defaultPath: name, filters: [{ name: ext, extensions: [ext] }] });
    if (path) await writeFile(path, bytes);
  } else {
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(new Blob([bytes as BlobPart])),
      download: name,
    });
    a.click();
    URL.revokeObjectURL(a.href);
  }
}

/** Open a topic link in the system browser. Only http(s) and mailto links are allowed. */
async function openLink(raw: string) {
  const url = normalizeUrl(raw);
  if (!url) return alert(`This link cannot be opened: ${raw}`);
  if (isTauri) await (await import("@tauri-apps/plugin-opener")).openUrl(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}

export type AppProps = {
  active: boolean; // only the visible tab handles keys and sets the window title
  primary: boolean;
  tabId: number;
  restored?: string; // the unsaved document a previous run left in this tab
  openPath?: string; // a file to load when the tab is created
  onMeta: (name: string, dirty: boolean) => void;
  openTab: (path: string) => void;
};

export default function App({ active, primary, tabId, restored, openPath, onMeta, openTab }: AppProps) {
  const [sheets, setSheets] = useState<Sheets>(() => {
    const b = load(primary, restored);
    return { roots: b.roots, hist: b.roots.map(emptyHist), cur: b.cur };
  });
  const [s, setS] = useState<S>(() => {
    const root = sheets.roots[sheets.cur];
    return { root, past: [], future: [], sel: root.id, edit: null };
  });
  const [docName, setDocName] = useState<string | null>(null); // file name of an imported map (it has no path to save back to)
  const [docPath, setDocPath] = useState<string | null>(null); // where the document lives on disk (desktop app)
  const [dirty, setDirty] = useState(false); // changed since it was last saved or opened
  const [autosaveOff, setAutosaveOff] = useState(false); // the recovery copy could not be written (storage full): only a saved file is safe
  const [recent, setRecent] = useState<string[]>(loadRecent);
  const savedJson = useRef<string | null>(restored || (primary && wasUnsaved()) ? "" : null); // the document as last saved or opened; "" when an autosave restored unsaved work, which then counts as changed
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const [renaming, setRenaming] = useState<number | null>(null); // sheet tab being renamed
  const [delAsk, setDelAsk] = useState<number | null>(null); // sheet tab awaiting delete confirmation
  const [view, setView] = useState({ x: 80, y: Math.round(window.innerHeight / 2) - 40, k: 1 });
  const [panel, setPanel] = useState(true);
  const [mode, setMode] = useState<"map" | "outline">("map");
  const [linking, setLinking] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [pickingTopic, setPickingTopic] = useState(false); // choosing the target of a link to a topic
  const [preview, setPreview] = useState<string | null>(null); // a topic's picture shown full size
  const [draft, setDraft] = useState<string[] | null>(null); // custom theme colours being edited, before they are saved
  const [sumSel, setSumSel] = useState<string | null>(null);
  const [sumEdit, setSumEdit] = useState<string | null>(null);
  const [present, setPresent] = useState<number | null>(null); // presentation step, null = off
  const [group, setGroup] = useState<string[]>([]); // multi-selection; only counts while it contains the primary topic
  const [marq, setMarq] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [dragging, setDragging] = useState<string | null>(null); // floating topic being moved
  const [relSel, setRelSel] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [hit, setHit] = useState(-1);
  const [doc, setDoc] = useState(0); // bumps when a different document is loaded
  const stage = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const clip = useRef<Node | null>(null);

  const theme = s.root.theme === "custom" ? customTheme(draft ?? s.root.themeColors) : (THEMES[s.root.theme ?? "classic"] ?? THEMES.classic);
  const boxes = useMemo(() => layout(s.root), [s.root]);
  const byId = useMemo(() => Object.fromEntries(boxes.map((b) => [b.id, b])), [boxes]);
  const byNode = useMemo(() => {
    const m: Record<string, Node> = {};
    const walk = (n: Node) => ((m[n.id] = n), n.children.forEach(walk));
    walk(s.root);
    return m;
  }, [s.root]);
  const hits = useMemo(() => search(s.root, q), [s.root, q]); // topics under a collapsed branch count too: finding one opens the branch
  const colorOf = (b: Box) => byNode[b.id].color ?? (b.branch < 0 ? theme.root : theme.palette[b.branch % theme.palette.length]);
  const selNode = byNode[s.sel];
  // Selected topics in layout order. The primary topic (`s.sel`) is always part of it.
  const ids = useMemo(() => (group.includes(s.sel) ? boxes.filter((b) => group.includes(b.id)).map((b) => b.id) : [s.sel]), [group, s.sel, boxes]);
  const picked = useMemo(() => new Set(ids), [ids]);
  const multi = ids.length > 1;
  const sums = useMemo(
    () => (s.root.summaries ?? []).flatMap((x) => {
      const g = summaryGeo(s.root, boxes, x);
      return g ? [{ x, g }] : [];
    }),
    [s.root, boxes],
  );
  // Presenting reveals one top-level branch per step; the root is always shown.
  const steps = (s.root.collapsed ? 0 : s.root.children.length) + 1;
  const shown = (id: string) => present === null || (byId[id]?.branch ?? 0) < present;

  useEffect(() => {
    const json = bookJson(park().roots, sheets.cur);
    let stored = true;
    try {
      if (primary) localStorage.setItem(KEY, json);
    } catch {
      stored = false; // storage full or unavailable: drop the older copy so a restore never offers stale work
      try { localStorage.removeItem(KEY); } catch { /* best-effort */ }
    }
    savedJson.current ??= json; // the first document counts as saved
    const changed = json !== savedJson.current;
    if (!primary) changed ? (stored = saveTab(tabId, json)) : clearTab(tabId); // other tabs keep a copy only while they hold unsaved changes
    setAutosaveOff(!stored);
    setDirty(changed);
  }, [s.root, sheets]);

  useEffect(() => {
    if (primary) setUnsaved(dirty && !autosaveOff); // lets the next launch know whether the autosave holds unsaved work
  }, [dirty, autosaveOff]);

  /** Apply an edit to the tree, recording undo history. */
  const commit = (fn: (r: Node) => Node, sel?: string, edit: string | null = null) =>
    setS((p) => {
      const root = fn(p.root);
      return root === p.root ? p : { root, past: [...p.past.slice(-(MAX_UNDO - 1)), p.root], future: [], sel: sel ?? p.sel, edit };
    });
  const setNode = (p: Partial<Node>) => commit((r) => patchAll(r, ids, p));
  const setDocProp = (p: Partial<Node>) => commit((r) => patch(r, r.id, p));
  // Links between topics: which sheet holds the target, and the target itself, if it still exists.
  const topicIndex = useMemo(() => {
    const m = new Map<string, { sheet: number; node: Node }>();
    const walk = (n: Node, sheet: number) => {
      if (!m.has(n.id)) m.set(n.id, { sheet, node: n });
      n.children.forEach((c) => walk(c, sheet));
    };
    sheets.roots.forEach((r, i) => walk(i === sheets.cur ? s.root : r, i)); // the open sheet is the live one
    return m;
  }, [sheets.roots, sheets.cur, s.root]);
  const where = (id: string) => topicIndex.get(id) ?? null;
  const goTo = (id: string) => {
    const at = where(id);
    if (!at) return;
    if (at.sheet === sheets.cur) return setS((p) => ({ ...p, root: reveal(p.root, id), sel: id }));
    const b = park();
    openSheet(at.sheet, { ...b, roots: b.roots.map((r, k) => (k === at.sheet ? reveal(r, id) : r)) });
    setS((p) => ({ ...p, sel: id }));
  };
  // With the cursor in a topic or in the notes, style the selected words (browser editing command); otherwise the whole topic.
  const fmt = (cmd: string, topic: Partial<Node>, arg?: string) =>
    (document.activeElement as HTMLElement | null)?.isContentEditable ? document.execCommand(cmd, false, arg) : setNode(topic);

  const undo = () =>
    setS((p) => {
      const root = p.past.at(-1);
      if (!root) return p;
      return { root, past: p.past.slice(0, -1), future: [p.root, ...p.future], sel: findNode(root, p.sel) ? p.sel : root.id, edit: null };
    });
  const redo = () =>
    setS((p) => {
      const [root, ...future] = p.future;
      if (!root) return p;
      return { root, past: [...p.past.slice(-(MAX_UNDO - 1)), p.root], future, sel: findNode(root, p.sel) ? p.sel : root.id, edit: null };
    });

  const newChild = () => {
    const n = mk();
    commit((r) => addChild(r, s.sel, n), n.id, n.id);
  };
  const newSibling = () => {
    const n = mk();
    commit((r) => addSibling(r, s.sel, n), n.id, n.id);
  };
  /** New free-standing topic with its top-left corner at canvas position (x, y). */
  const newFloat = (x: number, y: number) => {
    const n = { ...mk(), float: { x, y } };
    commit((r) => addChild(r, r.id, n), n.id, n.id);
  };
  const floatAtCentre = () => {
    const el = stage.current;
    if (el?.clientWidth) newFloat((el.clientWidth / 2 - view.x) / view.k - 28, (el.clientHeight / 2 - view.y) / view.k - 17);
  };
  const del = () => {
    if (sumSel) {
      commit((r) => removeSummary(r, sumSel));
      return setSumSel(null);
    }
    if (relSel) {
      commit((r) => patch(r, r.id, { rels: (r.rels ?? []).filter((x) => x.id !== relSel) }));
      return setRelSel(null);
    }
    if (multi) {
      const tops = ids.filter((id) => id !== s.root.id);
      const keep = parentOf(s.root, tops[0])?.id;
      commit((r) => discard(r, tops), keep && !tops.includes(keep) ? keep : s.root.id);
      return setGroup([]);
    }
    const p = parentOf(s.root, s.sel);
    if (p) commit((r) => discard(r, [s.sel]), p.id);
  };
  const copy = () => void (clip.current = selNode);
  const paste = () => {
    if (!clip.current) return;
    const n = clone(clip.current);
    commit((r) => addChild(r, s.sel, n), n.id);
  };
  const duplicate = () => {
    const n = clone(selNode);
    commit((r) => addSibling(r, s.sel, n), n.id);
  };
  const toggleBound = () =>
    commit((r) => {
      const b = r.bounds ?? [];
      return patch(r, r.id, { bounds: b.includes(s.sel) ? b.filter((x) => x !== s.sel) : [...b, s.sel] });
    });
  const linkTo = (to: string) => {
    commit((r) => patch(r, r.id, { rels: [...(r.rels ?? []), { id: crypto.randomUUID(), from: s.sel, to }] }));
    setLinking(false);
  };

  const fileName = (ext: string) => `${s.root.text.replace(/[\\/:*?"<>|]/g, "_") || "cartocortex"}.${ext}`;

  /** The document is now what's on disk at `path` (null in the browser, where there is no path). */
  const markSaved = (path: string | null, json = bookJson(park().roots, sheets.cur)) => {
    savedJson.current = json;
    setDirty(false);
    setDocPath(path);
    if (path) {
      const next = pushRecent(recent, path);
      saveRecent(next);
      setRecent(next);
    }
  };
  /** Save: overwrite the current file, or ask where to put it. `asNew` always asks. */
  const saveDoc = async (asNew = false) => {
    try {
      const roots = park().roots;
      if (!isTauri) return (download(fileName("json"), docBytes("map.json", roots, sheets.cur)), markSaved(null));
      let path = !asNew && docPath ? docPath : await pickSavePath(docPath ? baseName(docPath) : fileName("json"));
      if (!path) return;
      if (!extOf(path)) path += ".json";
      await writePath(path, docBytes(path, roots, sheets.cur));
      markSaved(path);
    } catch (e) {
      alert(`Could not save: ${(e as Error).message}`);
    }
  };
  const loadOpened = async (f: Opened) => {
    const book = await parseDocReport(f.name, f.bytes);
    setDocName(f.name);
    openSheet(book.cur, { roots: book.roots, hist: book.roots.map(emptyHist), cur: book.cur });
    // Any format but our own JSON is an import: the map stays "unsaved", so Save asks for a new file instead of overwriting the original.
    const own = keepsPath(f.name);
    markSaved(own ? f.path : null, own ? bookJson(book.roots, book.cur) : "");
    if (book.lost.length) alert(`${f.name} opened, but not everything could be kept:\n\n${book.lost.map((l) => `• ${l}`).join("\n")}`);
  };
  const occupied = useRef(!!openPath); // this tab already holds a file, so another one opens in a new tab
  const open = async (path?: string) => {
    try {
      const f = path ? await readPath(path) : await pickOpen();
      if (!f) return;
      if (isTauri && f.path && (occupied.current || dirtyRef.current || docPath)) return openTab(f.path);
      occupied.current = true;
      await loadOpened(f);
    } catch (e) {
      alert(`Could not open file: ${(e as Error).message}`);
    }
  };
  useEffect(() => {
    if (openPath) readPath(openPath).then(loadOpened).catch((e) => alert(`Could not open file: ${(e as Error).message}`));
  }, []);
  const startFrom = async (root: Node) => {
    if (dirtyRef.current && !(await confirmDiscard())) return;
    setDocName(null);
    openSheet(0, { roots: [root], hist: [emptyHist(root)], cur: 0 });
    markSaved(null, bookJson([root], 0));
  };
  const newDoc = () => startFrom({ ...mk("Central topic"), children: [mk("Branch 1"), mk("Branch 2")] });

  // The window title shows the file name, with a bullet while there are unsaved changes.
  useEffect(() => {
    const name = docPath ? baseName(docPath) : docName ?? "Untitled";
    const title = `${dirty ? "• " : ""}${name} — Cartocortex`;
    onMeta(name, dirty);
    if (!active) return;
    document.title = title;
    if (isTauri) import("@tauri-apps/api/window").then((w) => w.getCurrentWindow().setTitle(title)).catch(() => {});
  }, [docPath, docName, dirty, active]);

  // Custom theme colours preview live; half a second after the last change they are saved as one undo step.
  useEffect(() => {
    if (!draft) return;
    const id = setTimeout(() => {
      setDocProp({ themeColors: draft });
      setDraft(null);
    }, 500);
    return () => clearTimeout(id);
  }, [draft]);
  const addImage = async () => {
    try {
      const file = await pickImage();
      if (file) setNode({ image: await downscale(file) });
    } catch (e) {
      alert(`Could not add the picture: ${(e as Error).message}`);
    }
  };
  useEffect(() => {
    if (!preview || !active) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setPreview(null);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [preview]);

  // Ask before closing the window with unsaved changes.
  useEffect(() => {
    if (!isTauri) {
      const warn = (e: BeforeUnloadEvent) => dirtyRef.current && e.preventDefault();
      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
    }
    let off: (() => void) | undefined, stopped = false;
    import("@tauri-apps/api/window")
      .then((w) =>
        w.getCurrentWindow().onCloseRequested(async (e) => {
          if (dirtyRef.current && !(await confirmDiscard())) e.preventDefault();
        }),
      )
      .then((un) => (stopped ? un() : (off = un)))
      .catch(() => {});
    return () => {
      stopped = true;
      off?.();
    };
  }, []);

  // Other sheets sit in `sheets` with their own undo history; the open one is `s`, folded back in by `park`.
  const park = (): Sheets => ({
    ...sheets,
    roots: sheets.roots.map((r, i) => (i === sheets.cur ? s.root : r)),
    hist: sheets.hist.map((h, i) => (i === sheets.cur ? { past: s.past, future: s.future, sel: s.sel } : h)),
  });
  const openSheet = (to: number, b: Sheets) => {
    const root = b.roots[to], h = b.hist[to];
    setSheets({ ...b, cur: to });
    setS({ root, past: h.past, future: h.future, sel: findNode(root, h.sel) ? h.sel : root.id, edit: null });
    setGroup([]);
    setRelSel(null);
    setSumSel(null);
    setRenaming(null);
    setDelAsk(null);
    setDraft(null);
    setDoc((d) => d + 1);
  };
  const switchSheet = (to: number) => to !== sheets.cur && openSheet(to, park());
  const addSheet = () => {
    const b = park(), root = { ...mk("Central topic"), theme: s.root.theme, layout: s.root.layout };
    openSheet(b.roots.length, { ...b, roots: [...b.roots, root], hist: [...b.hist, emptyHist(root)] });
  };
  const deleteSheet = (i: number) => {
    const b = park();
    if (b.roots.length < 2) return;
    const roots = b.roots.filter((_, k) => k !== i), hist = b.hist.filter((_, k) => k !== i);
    openSheet(i === sheets.cur ? Math.min(i, roots.length - 1) : sheets.cur - (sheets.cur > i ? 1 : 0), { ...b, roots, hist });
  };
  const exportImage = async (kind: "png" | "pdf") => {
    try {
      const m = mapSvg(s.root, boxes, colorOf);
      await saveFile(fileName(kind), kind, kind === "png" ? await mapToPng(m) : await mapToPdf(m));
    } catch (e) {
      alert(`Could not export: ${(e as Error).message}`);
    }
  };

  const fitTo = (bs: Box[]) => {
    const el = stage.current;
    if (!el || !el.clientWidth || !bs.length) return; // hidden while the outline is showing
    const x0 = Math.min(...bs.map((b) => b.x)), x1 = Math.max(...bs.map((b) => b.x + b.w));
    const y0 = Math.min(...bs.map((b) => b.y)), y1 = Math.max(...bs.map((b) => b.y + b.h));
    const k = Math.min(1.5, (el.clientWidth - 100) / (x1 - x0), (el.clientHeight - 100) / (y1 - y0));
    setView({ k, x: (el.clientWidth - (x1 - x0) * k) / 2 - x0 * k, y: (el.clientHeight - (y1 - y0) * k) / 2 - y0 * k });
  };
  const fit = () => fitTo([...boxes, ...sums.map(({ g }) => ({ ...g.label }) as Box)]); // summary labels sit outside the topic boxes
  useEffect(() => { if (active) fit(); }, [doc, s.root.layout, active]); // a hidden tab has no size to fit to

  const startPresenting = () => {
    setMode("map");
    setPresent(0);
    document.documentElement.requestFullscreen?.().catch(() => {}); // optional; some webviews refuse it
  };
  const stopPresenting = () => {
    setPresent(null);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  // Camera follows the newest branch (plus the root) at each step.
  useEffect(() => {
    if (present !== null) fitTo(boxes.filter((b) => b.branch < 0 || b.branch === present - 1));
  }, [present, boxes, mode]);
  useEffect(() => {
    const onFs = () => document.fullscreenElement || setPresent(null);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const nextHit = () => {
    if (!hits.length) return;
    const i = (hit + 1) % hits.length;
    setHit(i);
    setS((p) => ({ ...p, root: reveal(p.root, hits[i]), sel: hits[i] }));
  };

  // Keyboard-first editing (XMind-style).
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (present !== null) {
        const next = ["ArrowRight", "ArrowDown", " ", "Enter", "PageDown"], prev = ["ArrowLeft", "ArrowUp", "Backspace", "PageUp"];
        if (e.key === "Escape") stopPresenting();
        else if (next.includes(e.key)) setPresent(Math.min(steps - 1, present + 1));
        else if (prev.includes(e.key)) setPresent(Math.max(0, present - 1));
        else return;
        return e.preventDefault();
      }
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && k === "f") return void (e.preventDefault(), searchBox.current?.focus());
      if (s.edit || (e.target as HTMLElement).closest("input,textarea,select,[contenteditable='true']")) return; // fields handle their own keys
      const go = (dir: "left" | "right" | "up" | "down") => setS((p) => ({ ...p, sel: neighbour(p.root, layout(p.root), p.sel, dir) }));
      if (mod) {
        const m: Record<string, () => void> = {
          z: e.shiftKey ? redo : undo, s: () => saveDoc(e.shiftKey), o: () => open(), n: newDoc, c: copy, v: paste, d: duplicate, a: () => setGroup(boxes.map((b) => b.id)),
          b: () => setNode({ bold: selNode.bold ? undefined : true }),
          i: () => setNode({ italic: selNode.italic ? undefined : true }),
          x: () => (copy(), del()),
        };
        if (m[k] && !e.altKey) (e.preventDefault(), m[k]());
        return;
      }
      if (e.altKey) return;
      const actions: Record<string, () => void> = {
        tab: newChild,
        enter: newSibling,
        " ": () => setS((p) => ({ ...p, edit: p.sel })),
        f2: () => setS((p) => ({ ...p, edit: p.sel })),
        delete: del,
        backspace: del,
        escape: () => (setLinking(false), setPickingTopic(false), setSummarizing(false), setRelSel(null), setSumSel(null), setGroup([])),
        arrowleft: () => go("left"),
        arrowright: () => go("right"),
        arrowup: () => go("up"),
        arrowdown: () => go("down"),
      };
      if ((k === "enter" || k === " ") && (e.target as HTMLElement).closest("button")) return; // a focused button keeps Enter/Space for itself
      if (actions[k]) (e.preventDefault(), actions[k]());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Wheel pans; ctrl/cmd+wheel (and trackpad pinch) zooms. Needs a non-passive listener.
  useEffect(() => {
    const el = stage.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setView((v) =>
        e.ctrlKey || e.metaKey
          ? { ...v, k: Math.min(3, Math.max(0.25, v.k * Math.exp(-e.deltaY * 0.01))) }
          : { ...v, x: v.x - e.deltaX, y: v.y - e.deltaY },
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Keep the selected node on screen.
  useEffect(() => {
    const b = byId[s.sel];
    const el = stage.current;
    if (!b || !el) return;
    setView((v) => {
      const x0 = v.x + b.x * v.k, x1 = x0 + b.w * v.k, y0 = v.y + b.y * v.k, y1 = y0 + b.h * v.k;
      const dx = x0 < 20 ? 20 - x0 : x1 > el.clientWidth - 20 ? el.clientWidth - 20 - x1 : 0;
      const dy = y0 < 60 ? 60 - y0 : y1 > el.clientHeight - 20 ? el.clientHeight - 20 - y1 : 0;
      return dx || dy ? { ...v, x: v.x + dx, y: v.y + dy } : v;
    });
  }, [s.sel, byId]);

  /** Drag a floating topic with the pointer. Releasing over another topic attaches it there. One undo step. */
  const startFloatDrag = (e: React.PointerEvent, b: Box) => {
    const startRoot = s.root, k = view.k;
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    const move = (m: PointerEvent) => {
      const dx = (m.clientX - sx) / k, dy = (m.clientY - sy) / k;
      if (!moved && Math.hypot(dx, dy) * k < 4) return; // a click, not a drag
      moved = true;
      setDragging(b.id);
      setS((p) => ({ ...p, root: patch(p.root, b.id, { float: { x: b.x + dx, y: b.y + dy } }) }));
    };
    const up = (m: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDragging(null);
      if (!moved) return;
      const under = document.elementFromPoint(m.clientX, m.clientY)?.closest<HTMLElement>("[data-id]")?.dataset.id;
      setS((p) => ({ ...p, root: under && under !== b.id ? moveAll(p.root, [b.id], under) : p.root, past: [...p.past.slice(-(MAX_UNDO - 1)), startRoot], future: [] }));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Shift-drag on empty canvas draws a selection box; ⌘/Ctrl-drag adds to the current selection.
  const marquee = (e: React.PointerEvent) => {
    const r = stage.current!.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    const base = e.metaKey || e.ctrlKey ? ids : [];
    const rect = (m: { clientX: number; clientY: number }) => ({ x0: sx, y0: sy, x1: m.clientX - r.left, y1: m.clientY - r.top });
    const move = (m: PointerEvent) => setMarq(rect(m));
    const up = (m: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setMarq(null);
      const q = rect(m);
      const [ax, bx] = [q.x0, q.x1].sort((a, b) => a - b).map((v) => (v - view.x) / view.k);
      const [ay, by] = [q.y0, q.y1].sort((a, b) => a - b).map((v) => (v - view.y) / view.k);
      const hit = boxes.filter((b) => shown(b.id) && b.x < bx && b.x + b.w > ax && b.y < by && b.y + b.h > ay).map((b) => b.id);
      const all = [...new Set([...base, ...hit])];
      setGroup(all);
      if (all.length) setS((p) => ({ ...p, sel: all.includes(p.sel) ? p.sel : all[0], edit: null }));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const pan = (e: React.PointerEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.shiftKey || e.metaKey || e.ctrlKey) return marquee(e);
    const start = { px: e.clientX, py: e.clientY, ...view };
    const move = (m: PointerEvent) => setView((v) => ({ ...v, x: start.x + m.clientX - start.px, y: start.y + m.clientY - start.py }));
    const up = () => (window.removeEventListener("pointermove", move), window.removeEventListener("pointerup", up));
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    setS((p) => ({ ...p, edit: null }));
    setRelSel(null);
    setSumSel(null);
    setGroup([]);
  };

  const rels = (s.root.rels ?? []).filter((r) => byId[r.from] && byId[r.to] && shown(r.from) && shown(r.to));
  const bounds = (s.root.bounds ?? []).filter((id) => byId[id] && shown(id));

  return (
    <div className={`app${present !== null ? " present" : ""}`} style={{ "--accent": theme.accent } as React.CSSProperties}>
      <div className="toolbar">
        <Menu label="File" items={[
          { label: "New map", kbd: "⌘N", on: newDoc },
          { label: "Open…", kbd: "⌘O", on: () => open() },
          { label: "Save", kbd: "⌘S", on: () => saveDoc() },
          ...(isTauri ? [{ label: "Save as…", kbd: "⇧⌘S", on: () => saveDoc(true) }] : []),
          { heading: "New from template" },
          ...TEMPLATES.map((x) => ({ label: x.name, on: () => startFrom(x.build()) })),
          ...(isTauri && recent.length ? [{ heading: "Recent" }, ...recent.map((p) => ({ label: baseName(p), title: p, on: () => open(p) }))] : []),
          { heading: "Export" },
          { label: "XMind (.xmind)", on: () => saveFile(fileName("xmind"), "xmind", exportXmind(park().roots)) },
          { label: "Markdown (.md)", on: () => saveFile(fileName("md"), "md", toMarkdown(s.root)) },
          { label: "OPML (.opml)", on: () => saveFile(fileName("opml"), "opml", toOpml(park().roots)) },
          { label: "FreeMind (.mm)", on: () => saveFile(fileName("mm"), "mm", toFreemind(park().roots)) },
          { label: "MindManager (.mmap)", on: () => saveFile(fileName("mmap"), "mmap", toMindmanager(park().roots)) },
          { label: "Image (.png)", on: () => exportImage("png") },
          { label: "Document (.pdf)", on: () => exportImage("pdf") },
        ]} />
        <Menu label="Insert" items={[
          { label: "Child topic", kbd: "Tab", on: newChild },
          { label: "Sibling topic", kbd: "↵", on: newSibling },
          { label: "Floating topic", title: "Free-standing topic (or double-click the canvas)", on: floatAtCentre },
          "-",
          { label: linking ? "Relationship: pick the target…" : "Relationship", title: "Choose this, then click the target topic", on: () => setLinking(!linking) },
          { label: "Boundary", checked: !!s.root.bounds?.includes(s.sel), on: toggleBound },
          {
            label: summarizing ? "Summary: pick the range end…" : "Summary",
            title: "Select several sibling topics first, or choose this and then click the last topic of the range",
            on: () => {
              const span = siblingSpan(s.root, ids);
              if (span) commit((r) => addSummary(r, span[0], span[1]));
              else setSummarizing(!summarizing);
            },
          },
        ]} />
        <Menu label="View" items={[
          { heading: "Structure" },
          ...([["right", "Logic (right)"], ["left", "Logic (left)"], ["map", "Map (both sides)"], ["map-ccw", "Map (anticlockwise)"], ["down", "Org chart (down)"], ["up", "Org chart (up)"], ["tree", "Tree (right)"], ["tree-left", "Tree (left)"], ["fish", "Fishbone (head right)"], ["fish-left", "Fishbone (head left)"], ["line", "Timeline (horizontal)"], ["vline", "Timeline (vertical)"], ["brace", "Brace (right)"], ["brace-left", "Brace (left)"], ["matrix", "Matrix (columns)"], ["matrix-row", "Matrix (rows)"]] as const).map(([v, l]) => ({
            label: l, checked: (s.root.layout ?? "right") === v, on: () => setDocProp({ layout: v }),
          })),
          { heading: "Theme" },
          ...[...Object.entries(THEMES).map(([id, t]) => [id, t.name]), ["custom", "Custom…"]].map(([id, name]) => ({
            label: name, checked: (s.root.theme ?? "classic") === id,
            on: () => {
              setDraft(null);
              // Choosing "Custom" starts from the colours you are looking at now.
              setDocProp(id === "custom" && !s.root.themeColors ? { theme: id, themeColors: [theme.root, ...theme.palette.slice(0, 6)] } : { theme: id });
            },
          })),
          "-",
          { label: "Outline view", checked: mode === "outline", on: () => setMode(mode === "map" ? "outline" : "map") },
          { label: "Side panel", checked: panel, on: () => setPanel(!panel) },
          { label: "Fit map to window", disabled: mode === "outline", on: fit },
          { label: "Present", on: startPresenting },
        ]} />
        <span className="sep" />
        <button onClick={undo} disabled={!s.past.length} title="Undo (⌘Z)">↶ Undo</button>
        <button onClick={redo} disabled={!s.future.length} title="Redo (⇧⌘Z)">↷ Redo</button>
        <button onClick={del} title="Delete the selected topic (⌫)">Delete</button>
        <span className="grow" />
        <input
          ref={searchBox}
          className="search"
          placeholder={`Find ⌘F${q ? ` (${hits.length})` : ""}`}
          value={q}
          onChange={(e) => (setQ(e.target.value), setHit(-1))}
          onKeyDown={(e) => {
            if (e.key === "Enter") nextHit();
            if (e.key === "Escape") (setQ(""), e.currentTarget.blur());
          }}
        />
        <button className={dirty ? "on" : ""} onClick={() => saveDoc()} title={dirty ? "Save: unsaved changes (⌘S)" : "Save (⌘S)"}>Save</button>
        {autosaveOff && <span className="warn" title="The browser storage is full, so no recovery copy is kept. Save to a file.">Autosave is off: save to a file</span>}
      </div>
      <div className="tabs">
        {sheets.roots.map((r0, i) => {
          const r = i === sheets.cur ? s.root : r0;
          return (
            <div
              key={r0.id}
              className={`tab${i === sheets.cur ? " on" : ""}`}
              onClick={() => switchSheet(i)}
              onDoubleClick={() => (switchSheet(i), setRenaming(i))}
              onMouseLeave={() => delAsk === i && setDelAsk(null)}
            >
              {renaming === i ? (
                <input
                  autoFocus
                  defaultValue={sheetTitle(r, i)}
                  onClick={(e) => e.stopPropagation()}
                  onFocus={(e) => e.target.select()}
                  onBlur={(e) => {
                    setRenaming(null);
                    if (e.target.value.trim() !== sheetTitle(r, i)) setDocProp({ title: e.target.value.trim() || undefined });
                  }}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setRenaming(null);
                  }}
                />
              ) : (
                <span>{sheetTitle(r, i)}</span>
              )}
              {sheets.roots.length > 1 && (
                <button
                  className="x"
                  title={delAsk === i ? "Click again to delete this sheet" : "Delete sheet"}
                  onClick={(e) => (e.stopPropagation(), delAsk === i ? deleteSheet(i) : setDelAsk(i))}
                >
                  {delAsk === i ? "Delete?" : "×"}
                </button>
              )}
            </div>
          );
        })}
        <button className="add" onClick={addSheet} title="New sheet">+</button>
      </div>
      <div className="main">
        {mode === "outline" && <Outline root={s.root} sel={s.sel} commit={commit} onSelect={(id) => setS((p) => (p.sel === id ? p : { ...p, sel: id }))} />}
        <div
          className="stage"
          ref={stage}
          onPointerDown={pan}
          onDoubleClick={(e) => {
            if (e.target !== e.currentTarget || present !== null) return;
            const r = e.currentTarget.getBoundingClientRect();
            newFloat((e.clientX - r.left - view.x) / view.k - 28, (e.clientY - r.top - view.y) / view.k - 17);
          }} style={mode === "outline" ? { display: "none" } : undefined}>
          <div className="world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
            {bounds.map((id) => {
              const bs = visibleIds(byNode[id]).map((x) => byId[x]);
              const x0 = Math.min(...bs.map((b) => b.x)) - 12, y0 = Math.min(...bs.map((b) => b.y)) - 12;
              const x1 = Math.max(...bs.map((b) => b.x + b.w)) + 12, y1 = Math.max(...bs.map((b) => b.y + b.h)) + 12;
              return <div key={id} className="bound" style={{ left: x0, top: y0, width: x1 - x0, height: y1 - y0, "--c": colorOf(byId[id]) } as React.CSSProperties} />;
            })}
            <svg className="edges">
              <defs>
                <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">
                  <path d="M0 0L10 5L0 10z" style={{ fill: "var(--muted)", stroke: "none" }} />
                </marker>
              </defs>
              {boxes.filter((b) => b.parent && b.flow !== "brace" && shown(b.id)).map((b) => {
                return <path key={b.id} style={{ stroke: colorOf(b) }} d={branchD(b, byId[b.parent!])} />;
              })}
              {braces(boxes.filter((b) => shown(b.id))).map((g) => (
                <path key={`brace-${g.id}`} style={{ stroke: colorOf(byId[g.id]) }} d={g.d} />
              ))}
              {rels.map((r) => {
                const d = relD(byId[r.from], byId[r.to]);
                return (
                  <g key={r.id}>
                    <path className={`rel${relSel === r.id ? " sel" : ""}`} d={d} markerEnd="url(#arr)" />
                    <path className="rel-hit" d={d} onPointerDown={(e) => (e.stopPropagation(), setRelSel(r.id))} />
                  </g>
                );
              })}
              {sums.filter(({ x }) => shown(x.from) && shown(x.to)).map(({ x, g }) => (
                <path key={x.id} className={`sum${sumSel === x.id ? " sel" : ""}`} d={summaryD(g)} />
              ))}
            </svg>
            {boxes.filter((b) => shown(b.id)).map((b) => {
              const n = byNode[b.id];
              return (
                <div
                  key={b.id}
                  className={`node${b.depth === 0 ? " root" : ""}${picked.has(b.id) ? " sel" : ""}${dragging === b.id ? " dragging" : ""}${n.color ? " filled" : ""}${b.side === -1 ? " left" : ""}${b.flow !== "right" ? ` flow-${b.flow}` : ""}${hits.includes(b.id) ? " hit" : ""}${present !== null && b.branch >= 0 && b.branch < present - 1 ? " dim" : ""} shape-${n.shape ?? "round"}`}
                  style={{ left: b.x, top: b.y, width: b.w, height: b.h, "--c": colorOf(b) } as React.CSSProperties}
                  data-id={b.id}
                  draggable={b.depth > 0 && s.edit !== b.id && !n.float}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setRelSel(null);
                    setSumSel(null);
                    if (summarizing) {
                      setSummarizing(false);
                      if (canSummarize(s.root, s.sel, b.id)) commit((r) => addSummary(r, s.sel, b.id));
                      return;
                    }
                    if (pickingTopic) {
                      setPickingTopic(false);
                      if (b.id !== s.sel) commit((r) => patch(r, s.sel, { topicLink: b.id }));
                      return;
                    }
                    if (linking && b.id !== s.sel) return linkTo(b.id);
                    if (e.shiftKey || e.metaKey || e.ctrlKey) {
                      const has = picked.has(b.id);
                      const next = has ? ids.filter((x) => x !== b.id) : [...ids, b.id];
                      setGroup(next);
                      return setS((p) => ({ ...p, sel: has ? (next.at(-1) ?? p.sel) : b.id, edit: null }));
                    }
                    if (!picked.has(b.id)) setGroup([]); // pressing inside a multi-selection keeps it, so the whole group can be dragged
                    setS((p) => ({ ...p, sel: b.id, edit: p.edit === b.id ? p.edit : null }));
                    if (n.float && s.edit !== b.id) startFloatDrag(e, b);
                  }}
                  onClick={(e) => multi && !(e.shiftKey || e.metaKey || e.ctrlKey) && picked.has(b.id) && setGroup([])}
                  onDoubleClick={() => setS((p) => ({ ...p, edit: b.id }))}
                  onDragStart={(e) => e.dataTransfer.setData("text/plain", b.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const d = e.dataTransfer.getData("text/plain");
                    commit((r) => moveAll(r, picked.has(d) ? ids : [d], b.id), d);
                  }}
                >
                  {n.icon && <span className="mark">{n.icon}</span>}
                  {validImage(n.image) && (
                    <img className="thumb" alt="" src={n.image.src} style={{ width: thumbW(n.image) }} title="Show the picture" onClick={(e) => (e.stopPropagation(), setPreview(n.image!.src))} />
                  )}
                  {n.priority ? (
                    <span className="prio" title={`Priority ${n.priority}`} style={{ background: prioColors(n.priority).bg, color: prioColors(n.priority).fg }}>
                      {n.priority}
                    </span>
                  ) : null}
                  {n.progress != null && (
                    <span className="prog" title={`${n.progress}% done`} style={{ "--p": n.progress } as React.CSSProperties}>
                      {n.progress >= 100 ? "✓" : ""}
                    </span>
                  )}
                  {s.edit === b.id ? (
                    <RichEdit
                      autoFocus
                      text={n.text}
                      runs={n.runs}
                      style={textStyle(n)}
                      onCommit={(text, runs, changed) => (changed ? commit((r) => patch(r, b.id, { text, runs })) : setS((p) => ({ ...p, edit: null })))}
                      onCancel={() => setS((p) => ({ ...p, edit: null }))}
                    />
                  ) : (
                    <span style={textStyle(n)}>
                      {validRuns(n.text, n.runs)?.map((r, k) => <span key={k} style={runStyle(r)}>{r.t}</span>) ?? (n.text || "…")}
                    </span>
                  )}
                  {n.note && <span className="badge" title={n.note}>📝</span>}
                  {n.link && (
                    <span className="badge link" title={`Open ${n.link}`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => (e.stopPropagation(), openLink(n.link!))}>
                      🔗
                    </span>
                  )}
                  {n.topicLink && where(n.topicLink) && (
                    <span
                      className="badge link"
                      title={`Go to “${where(n.topicLink)!.node.text || "…"}”`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => (e.stopPropagation(), goTo(n.topicLink!))}
                    >
                      ↪
                    </span>
                  )}
                  {n.children.length > 0 && (
                    <button
                      className="fold"
                      title={n.collapsed ? "Expand" : "Collapse"}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => commit((r) => toggle(r, b.id))}
                    >
                      {n.collapsed ? n.children.length : "‹"}
                    </button>
                  )}
                </div>
              );
            })}
            {sums.filter(({ x }) => shown(x.from) && shown(x.to)).map(({ x, g }) => (
              <div
                key={x.id}
                className={`node sumlabel${sumSel === x.id ? " sel" : ""}`}
                style={{ left: g.label.x, top: g.label.y, width: g.label.w, height: g.label.h }}
                onPointerDown={(e) => (e.stopPropagation(), setSumSel(x.id), setRelSel(null))}
                onDoubleClick={() => setSumEdit(x.id)}
              >
                {sumEdit === x.id ? (
                  <input
                    autoFocus
                    defaultValue={x.text}
                    onFocus={(e) => e.target.select()}
                    onBlur={(e) => (setSumEdit(null), e.target.value !== x.text && commit((r) => editSummary(r, x.id, e.target.value)))}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      if (e.key === "Escape") setSumEdit(null);
                    }}
                  />
                ) : (
                  <span>{x.text || "…"}</span>
                )}
              </div>
            ))}
          </div>
          {marq && (
            <div
              className="marquee"
              style={{ left: Math.min(marq.x0, marq.x1), top: Math.min(marq.y0, marq.y1), width: Math.abs(marq.x1 - marq.x0), height: Math.abs(marq.y1 - marq.y0) }}
            />
          )}
        </div>
        {panel && (
          <aside className="panel" key={s.sel}>
            <h4>{multi ? `${ids.length} topics` : selNode.text || "Topic"}</h4>
            {s.root.theme === "custom" && (
              <>
                <label>Custom theme colours</label>
                <div className="row">
                  {customColors(draft ?? s.root.themeColors).map((c, i) => (
                    <span key={i} className="pick" title={i ? `Branch ${i}` : "Central topic and accent"}>
                      <input
                        type="color"
                        aria-label={i ? `Branch ${i} colour` : "Central topic and accent colour"}
                        value={c}
                        onChange={(e) => setDraft(customColors(draft ?? s.root.themeColors).map((x, k) => (k === i ? e.target.value : x)))}
                      />
                    </span>
                  ))}
                </div>
              </>
            )}
            <label>Fill</label>
            <div className="row">
              {[...theme.palette, "#9fd3cf", "#8a9bb0"].map((c) => (
                <button key={c} className={`sw${selNode.color === c ? " on" : ""}`} style={{ background: c }} onClick={() => setNode({ color: c })} />
              ))}
              <button onClick={() => setNode({ color: undefined })}>Auto</button>
            </div>
            <label>Shape</label>
            <div className="row">
              {SHAPES.map(([id, label]) => (
                <button key={id} className={(selNode.shape ?? "round") === id ? "on" : ""} onClick={() => setNode({ shape: id })}>{label}</button>
              ))}
            </div>
            {(s.root.layout === "map" || s.root.layout === "map-ccw") && !selNode.float && s.root.children.some((c) => c.id === selNode.id) && (
              <>
                <label>Side of the map</label>
                <div className="row">
                  <button className={!selNode.side ? "on" : ""} title="Let the map place this topic to keep its two sides balanced" onClick={() => setNode({ side: undefined })}>Auto</button>
                  <button className={selNode.side === "left" ? "on" : ""} onClick={() => setNode({ side: "left" })}>← Left</button>
                  <button className={selNode.side === "right" ? "on" : ""} onClick={() => setNode({ side: "right" })}>Right →</button>
                </div>
              </>
            )}
            {["right", "left", "map", undefined].includes(s.root.layout) && selNode.id !== s.root.id && selNode.children.length > 0 && (
              <>
                <label>Branch structure</label>
                <div className="row">
                  <button className={!selNode.layout ? "on" : ""} title="Draw this branch like the rest of the map" onClick={() => setNode({ layout: undefined })}>Same</button>
                  {([["down", "Org chart ↓"], ["up", "Org chart ↑"], ["tree", "Tree →"], ["tree-left", "Tree ←"]] as const).map(([id, label]) => (
                    <button key={id} className={selNode.layout === id ? "on" : ""} onClick={() => setNode({ layout: id })}>{label}</button>
                  ))}
                </div>
              </>
            )}
            <label>Marker</label>
            <div className="row">
              {ICONS.map((i) => (
                <button key={i} className={selNode.icon === i ? "on" : ""} onClick={() => setNode({ icon: i })}>{i}</button>
              ))}
              <button onClick={() => setNode({ icon: undefined })}>None</button>
            </div>
            <label title="With the cursor in a topic or in the notes these style the selected words; otherwise the whole topic">Text</label>
            <div className="row" onMouseDown={(e) => e.preventDefault() /* keep the editor's selection */}>
              <button className={selNode.bold ? "on" : ""} title="Bold (⌘B)" onClick={() => fmt("bold", { bold: selNode.bold ? undefined : true })}><b>B</b></button>
              <button className={selNode.italic ? "on" : ""} title="Italic (⌘I)" onClick={() => fmt("italic", { italic: selNode.italic ? undefined : true })}><i>I</i></button>
              <button className={selNode.strike ? "on" : ""} title="Strikethrough" onClick={() => fmt("strikeThrough", { strike: selNode.strike ? undefined : true })}><s>S</s></button>
            </div>
            <div className="row" onMouseDown={(e) => e.preventDefault()}>
              {theme.palette.map((c) => (
                <button key={c} className={`sw${selNode.textColor === c ? " on" : ""}`} style={{ background: c }} title="Text colour" onClick={() => fmt("foreColor", { textColor: c }, c)} />
              ))}
              <button title="Remove the style" onClick={() => fmt("removeFormat", { textColor: undefined })}>Auto</button>
            </div>
            <label>Priority</label>
            <div className="row">
              {PRIORITIES.map((p) => (
                <button key={p} className={selNode.priority === p ? "on" : ""} onClick={() => setNode({ priority: p })}>{p}</button>
              ))}
              <button onClick={() => setNode({ priority: undefined })}>None</button>
            </div>
            <label>Progress</label>
            <div className="row">
              {PROGRESS.map((p) => (
                <button key={p} className={selNode.progress === p ? "on" : ""} onClick={() => setNode({ progress: p })}>{p}%</button>
              ))}
              <button onClick={() => setNode({ progress: undefined })}>None</button>
            </div>
            {!multi && (
              <>
            <label>Link</label>
            <input key={selNode.link ?? ""} defaultValue={selNode.link ?? ""} placeholder="https://…" onBlur={(e) => e.target.value !== (selNode.link ?? "") && setNode({ link: e.target.value || undefined })} />
            {selNode.link && <button onClick={() => openLink(selNode.link!)}>Open link ↗</button>}
            <label>Link to a topic</label>
            <div className="row">
              <button className={pickingTopic ? "on" : ""} onClick={() => setPickingTopic(!pickingTopic)}>
                {pickingTopic ? "Click a topic…" : selNode.topicLink ? "Change…" : "Pick a topic…"}
              </button>
              {selNode.topicLink && where(selNode.topicLink) && <button onClick={() => goTo(selNode.topicLink!)}>Go ↪</button>}
              {selNode.topicLink && <button onClick={() => setNode({ topicLink: undefined })}>Clear</button>}
            </div>
            {selNode.topicLink && (
              <div className="hint">{where(selNode.topicLink) ? `→ ${where(selNode.topicLink)!.node.text || "…"}` : "The linked topic no longer exists."}</div>
            )}
            <label>Picture</label>
            <div className="row">
              <button onClick={addImage}>{validImage(selNode.image) ? "Replace…" : "Add…"}</button>
              {selNode.image && <button onClick={() => setNode({ image: undefined })}>Remove</button>}
            </div>
            <label>Notes</label>
            <RichEdit
              key={`${selNode.note ?? ""}\u0000${selNode.noteRuns ? JSON.stringify(selNode.noteRuns) : ""}`} // an undo changes the model: show it, so a blur cannot write the old text back
              multiline
              className="notes"
              text={selNode.note ?? ""}
              runs={selNode.noteRuns}
              placeholder="Notes for this topic"
              onCommit={(note, noteRuns, changed) => changed && setNode({ note: note || undefined, noteRuns })}
            />
              </>
            )}
          </aside>
        )}
      </div>
      {preview && (
        <div className="preview" onClick={() => setPreview(null)}>
          <img src={preview} alt="" />
        </div>
      )}
      {present !== null && (
        <div className="hud">
          <button onClick={() => setPresent(Math.max(0, present - 1))}>←</button>
          <span>{present + 1} / {steps}</span>
          <button onClick={() => setPresent(Math.min(steps - 1, present + 1))}>→</button>
          <button onClick={stopPresenting}>Exit</button>
        </div>
      )}
    </div>
  );
}
