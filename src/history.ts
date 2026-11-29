import { Node, findNode } from "./model";

/** The open sheet: its tree, undo history, selection and the topic being edited. */
export type S = { root: Node; past: Node[]; future: Node[]; sel: string; edit: string | null };
export type Hist = { past: Node[]; future: Node[]; sel: string };
/** Every sheet of a document. The open sheet lives in `S`; `roots[cur]` here is stale until the sheet is parked (see `parkSheets`). */
export type Sheets = { roots: Node[]; hist: Hist[]; cur: number };

export const MAX_UNDO = 200; // each step keeps a version of the tree alive
export const emptyHist = (r: Node): Hist => ({ past: [], future: [], sel: r.id });

/** `past` with `root` added at the end, the oldest steps dropped past the cap. */
export const pushPast = (past: Node[], root: Node) => [...past.slice(-(MAX_UNDO - 1)), root];

/** The state after an edit: `root` is the new tree; the same tree (an edit that changed nothing) records no undo step. */
export const recordEdit = (p: S, root: Node, sel?: string, edit: string | null = null): S =>
  root === p.root ? p : { root, past: pushPast(p.past, p.root), future: [], sel: sel ?? p.sel, edit };

const keepSel = (root: Node, sel: string) => (findNode(root, sel) ? sel : root.id);

export const undoStep = (p: S): S => {
  const root = p.past.at(-1);
  return root ? { root, past: p.past.slice(0, -1), future: [p.root, ...p.future], sel: keepSel(root, p.sel), edit: null } : p;
};

export const redoStep = (p: S): S => {
  const [root, ...future] = p.future;
  return root ? { root, past: pushPast(p.past, p.root), future, sel: keepSel(root, p.sel), edit: null } : p;
};

/** Fold the open sheet back into the list, so every sheet's tree and history are current. */
export const parkSheets = (sheets: Sheets, s: S): Sheets => ({
  ...sheets,
  roots: sheets.roots.map((r, i) => (i === sheets.cur ? s.root : r)),
  hist: sheets.hist.map((h, i) => (i === sheets.cur ? { past: s.past, future: s.future, sel: s.sel } : h)),
});

/** The state of sheet `to` of a parked list. */
export const sheetState = (b: Sheets, to: number): S => {
  const root = b.roots[to], h = b.hist[to];
  return { root, past: h.past, future: h.future, sel: keepSel(root, h.sel), edit: null };
};

export const withSheetAdded = (b: Sheets, root: Node): Sheets => ({ ...b, roots: [...b.roots, root], hist: [...b.hist, emptyHist(root)] });

/** The list without sheet `i` and the sheet to show afterwards; null when it is the only one. */
export function withSheetDeleted(b: Sheets, i: number): { sheets: Sheets; to: number } | null {
  if (b.roots.length < 2) return null;
  const roots = b.roots.filter((_, k) => k !== i), hist = b.hist.filter((_, k) => k !== i);
  return { sheets: { ...b, roots, hist }, to: i === b.cur ? Math.min(i, roots.length - 1) : b.cur - (b.cur > i ? 1 : 0) };
}
