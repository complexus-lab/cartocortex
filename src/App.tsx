import { useEffect, useMemo, useRef, useState } from "react";
import {
  Box, Node, addChild, addSibling, clone, discard, layout, mk, moveAll, neighbour, parentOf, patch, patchAll, rename,
  reveal, search, toMarkdown, toggle,
} from "./model";
import { exportXmind } from "./xmind";
import { toOpml } from "./outline-io";
import { toFreemind } from "./freemind";
import { toMindmanager } from "./mindmanager";
import { downscale } from "./image";
import { THEMES, customTheme } from "./theme";
import { Opened, baseName, confirmDiscard, docBytes, download, extOf, keepsPath, loadRecent, parseDocReport, pickImage, pickOpen, pickSavePath, pushRecent, readPath, saveRecent, writePath } from "./files";
import { Book, bookJson, parseBook } from "./book";
import { clearTab, saveTab, setUnsaved, wasUnsaved } from "./recovery";
import { mapSvg, mapToPdf, mapToPng } from "./export";
import Outline from "./Outline";
import { normalizeUrl } from "./links";
import Panel from "./Panel";
import { S, Sheets, emptyHist, parkSheets, pushPast, recordEdit, redoStep, sheetState, undoStep, withSheetAdded, withSheetDeleted } from "./history";
import { addSummary, canSummarize, editSummary, removeSummary, siblingSpan, summaryGeo } from "./summary";
import Toolbar, { ExportKind } from "./Toolbar";
import SheetTabs from "./SheetTabs";
import Topic from "./Topic";
import { Bounds, Edges, Hud, Marquee, SummaryLabel } from "./MapParts";
import { isTauri, useCloseGuard, useEscapeToClose, useFullscreenExit, useWheelZoom, useWindowTitle } from "./useWindow";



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

async function saveFile(name: string, ext: string, content: string | Uint8Array) {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  if (isTauri) {
    const { save } = await import("@tauri-apps/plugin-dialog");
    const { writeFile } = await import("@tauri-apps/plugin-fs");
    const path = await save({ defaultPath: name, filters: [{ name: ext, extensions: [ext] }] });
    if (path) await writeFile(path, bytes);
  } else {
    download(name, bytes);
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
  const commit = (fn: (r: Node) => Node, sel?: string, edit: string | null = null) => setS((p) => recordEdit(p, fn(p.root), sel, edit));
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

  const undo = () => setS(undoStep);
  const redo = () => setS(redoStep);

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

  useWindowTitle(docPath, docName, dirty, active, onMeta);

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
  useEscapeToClose(preview, active, () => setPreview(null));

  useCloseGuard(dirtyRef);

  // Other sheets sit in `sheets` with their own undo history; the open one is `s`, folded back in by `park`.
  const park = (): Sheets => parkSheets(sheets, s);
  const openSheet = (to: number, b: Sheets) => {
    setSheets({ ...b, cur: to });
    setS(sheetState(b, to));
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
    openSheet(b.roots.length, withSheetAdded(b, root));
  };
  const deleteSheet = (i: number) => {
    const next = withSheetDeleted(park(), i);
    if (next) openSheet(next.to, next.sheets);
  };
  const exportImage = async (kind: "png" | "pdf") => {
    try {
      const m = mapSvg(s.root, boxes, colorOf);
      await saveFile(fileName(kind), kind, kind === "png" ? await mapToPng(m) : await mapToPdf(m));
    } catch (e) {
      alert(`Could not export: ${(e as Error).message}`);
    }
  };

  const exportAs = (kind: ExportKind) => {
    if (kind === "png" || kind === "pdf") return exportImage(kind);
    if (kind === "md") return saveFile(fileName("md"), "md", toMarkdown(s.root));
    const write = { xmind: exportXmind, opml: toOpml, mm: toFreemind, mmap: toMindmanager }[kind];
    return saveFile(fileName(kind), kind, write(park().roots));
  };
  const chooseTheme = (id: string) => {
    setDraft(null);
    // Choosing "Custom" starts from the colours you are looking at now.
    setDocProp(id === "custom" && !s.root.themeColors ? { theme: id, themeColors: [theme.root, ...theme.palette.slice(0, 6)] } : { theme: id });
  };
  const summary = () => {
    const span = siblingSpan(s.root, ids);
    if (span) commit((r) => addSummary(r, span[0], span[1]));
    else setSummarizing(!summarizing);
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
  const fitted = useRef<string | null>(null);
  useEffect(() => {
    const key = `${doc}|${s.root.layout}`;
    if (!active || fitted.current === key) return; // a hidden tab has no size to fit to; coming back to a tab keeps its pan and zoom
    fitted.current = key;
    fit();
  }, [doc, s.root.layout, active]);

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
  useFullscreenExit(() => setPresent(null));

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

  useWheelZoom(stage, setView);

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
      setS((p) => ({ ...p, root: under && under !== b.id ? moveAll(p.root, [b.id], under) : p.root, past: pushPast(p.past, startRoot), future: [] }));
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

  /** Pointer down on a topic: finish a pending summary, topic link or relationship, else select it (and start dragging a floating one). */
  const pressTopic = (e: React.PointerEvent, b: Box, n: Node) => {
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
  };

  const visible = boxes.filter((b) => shown(b.id));
  const visibleSums = sums.filter(({ x }) => shown(x.from) && shown(x.to));
  const rels = (s.root.rels ?? []).filter((r) => byId[r.from] && byId[r.to] && shown(r.from) && shown(r.to));
  const bounds = (s.root.bounds ?? []).filter((id) => byId[id] && shown(id));

  return (
    <div className={`app${present !== null ? " present" : ""}`} style={{ "--accent": theme.accent } as React.CSSProperties}>
      <Toolbar
        desktop={isTauri}
        recent={recent}
        layout={s.root.layout ?? "right"}
        theme={s.root.theme ?? "classic"}
        bounded={!!s.root.bounds?.includes(s.sel)}
        linking={linking}
        summarizing={summarizing}
        outline={mode === "outline"}
        panel={panel}
        canUndo={!!s.past.length}
        canRedo={!!s.future.length}
        dirty={dirty}
        autosaveOff={autosaveOff}
        query={q}
        hits={hits.length}
        searchBox={searchBox}
        on={{
          newDoc, open, save: saveDoc, startFrom, exportAs, newChild, newSibling, floatAtCentre,
          toggleLinking: () => setLinking(!linking), toggleBound, summary,
          setLayout: (v) => setDocProp({ layout: v }), chooseTheme,
          toggleOutline: () => setMode(mode === "map" ? "outline" : "map"), togglePanel: () => setPanel(!panel),
          fit, present: startPresenting, undo, redo, del,
          search: (v) => (setQ(v), setHit(-1)), nextHit, clearSearch: () => setQ(""),
        }}
      />
      <SheetTabs
        roots={sheets.roots}
        live={s.root}
        cur={sheets.cur}
        renaming={renaming}
        setRenaming={setRenaming}
        delAsk={delAsk}
        setDelAsk={setDelAsk}
        switchSheet={switchSheet}
        deleteSheet={deleteSheet}
        addSheet={addSheet}
        rename={(title) => setDocProp({ title })}
      />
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
            <Bounds ids={bounds} byNode={byNode} byId={byId} colorOf={colorOf} />
            <Edges boxes={visible} byId={byId} colorOf={colorOf} rels={rels} relSel={relSel} onRelPress={setRelSel} sums={visibleSums} sumSel={sumSel} />
            {visible.map((b) => {
              const n = byNode[b.id];
              return (
                <Topic
                  key={b.id}
                  b={b}
                  n={n}
                  color={colorOf(b)}
                  selected={picked.has(b.id)}
                  dragging={dragging === b.id}
                  hit={hits.includes(b.id)}
                  dimmed={present !== null && b.branch >= 0 && b.branch < present - 1}
                  editing={s.edit === b.id}
                  linkTarget={n.topicLink ? where(n.topicLink) : null}
                  onPointerDown={(e) => pressTopic(e, b, n)}
                  onClick={(e) => multi && !(e.shiftKey || e.metaKey || e.ctrlKey) && picked.has(b.id) && setGroup([])}
                  onDoubleClick={() => setS((p) => ({ ...p, edit: b.id }))}
                  onDrop={(d) => commit((r) => moveAll(r, picked.has(d) ? ids : [d], b.id), d)}
                  onCommit={(text, runs, changed) => (changed ? commit((r) => patch(r, b.id, { text, runs })) : setS((p) => ({ ...p, edit: null })))}
                  onCancel={() => setS((p) => ({ ...p, edit: null }))}
                  onPreview={setPreview}
                  onOpenLink={openLink}
                  onGoTo={() => goTo(n.topicLink!)}
                  onToggle={() => commit((r) => toggle(r, b.id))}
                />
              );
            })}
            {visibleSums.map(({ x, g }) => (
              <SummaryLabel
                key={x.id}
                x={x}
                g={g}
                selected={sumSel === x.id}
                editing={sumEdit === x.id}
                onPress={() => (setSumSel(x.id), setRelSel(null))}
                onStartEdit={() => setSumEdit(x.id)}
                onEndEdit={(text) => (setSumEdit(null), text !== x.text && commit((r) => editSummary(r, x.id, text)))}
                onCancel={() => setSumEdit(null)}
              />
            ))}
          </div>
          {marq && <Marquee m={marq} />}
        </div>
        {panel && (
          <Panel
            key={s.sel}
            root={s.root}
            selNode={selNode}
            count={ids.length}
            theme={theme}
            draft={draft}
            setDraft={setDraft}
            setNode={setNode}
            fmt={fmt}
            pickingTopic={pickingTopic}
            setPickingTopic={setPickingTopic}
            where={where}
            goTo={goTo}
            openLink={openLink}
            addImage={addImage}
          />
        )}
      </div>
      {preview && (
        <div className="preview" onClick={() => setPreview(null)}>
          <img src={preview} alt="" />
        </div>
      )}
      {present !== null && <Hud present={present} steps={steps} go={setPresent} stop={stopPresenting} />}
    </div>
  );
}
