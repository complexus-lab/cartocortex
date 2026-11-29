import { expect, test } from "vitest";
import { MAX_UNDO, S, Sheets, emptyHist, parkSheets, recordEdit, redoStep, sheetState, undoStep, withSheetAdded, withSheetDeleted } from "./history";
import { addChild, mk, patch } from "./model";

const start = (): S => {
  const root = mk("root");
  return { root, past: [], future: [], sel: root.id, edit: null };
};

test("an edit records one undo step, undo and redo walk it, a no-op records nothing", () => {
  const a = start();
  const child = mk("c");
  const b = recordEdit(a, addChild(a.root, a.root.id, child), child.id, child.id);
  expect(b).toMatchObject({ sel: child.id, edit: child.id, past: [a.root], future: [] });
  expect(recordEdit(b, b.root)).toBe(b); // same tree: no step
  const u = undoStep(b);
  expect(u).toMatchObject({ root: a.root, past: [], future: [b.root], edit: null });
  expect(u.sel).toBe(a.root.id); // the selected topic no longer exists in the older tree
  expect(redoStep(u)).toMatchObject({ root: b.root, past: [a.root], future: [] });
  expect(undoStep(a)).toBe(a);
  expect(redoStep(a)).toBe(a);
});

test("an edit clears the redo list, and history stops growing at MAX_UNDO", () => {
  let s = start();
  for (let i = 0; i < MAX_UNDO + 20; i++) s = recordEdit(s, patch(s.root, s.root.id, { text: `v${i}` }));
  expect(s.past).toHaveLength(MAX_UNDO);
  expect(s.past.at(-1)!.text).toBe(`v${MAX_UNDO + 18}`); // the newest steps are kept
  const u = undoStep(s);
  expect(recordEdit(u, patch(u.root, u.root.id, { text: "x" })).future).toEqual([]);
});

test("sheets: park the open one, add, delete and keep the right sheet open", () => {
  const [r0, r1, r2] = [mk("s0"), mk("s1"), mk("s2")];
  const sheets: Sheets = { roots: [r0, r1, r2], hist: [r0, r1, r2].map(emptyHist), cur: 1 };
  const open: S = { ...start(), root: patch(r1, r1.id, { text: "edited" }), sel: r1.id, past: [r1] };
  const parked = parkSheets(sheets, open);
  expect(parked.roots[1].text).toBe("edited");
  expect(parked.hist[1].past).toEqual([r1]);
  expect(sheetState(parked, 1)).toMatchObject({ root: parked.roots[1], past: [r1], sel: r1.id, edit: null });

  expect(withSheetAdded(parked, mk("s3")).roots).toHaveLength(4);
  expect(withSheetDeleted(parked, 1)).toMatchObject({ to: 1 }); // the open sheet goes: the one that takes its place
  expect(withSheetDeleted({ ...parked, cur: 2 }, 0)).toMatchObject({ to: 1 }); // an earlier sheet goes: the open one shifts left
  expect(withSheetDeleted({ ...parked, cur: 0 }, 2)).toMatchObject({ to: 0 }); // a later sheet goes: nothing moves
  expect(withSheetDeleted({ ...parked, cur: 2 }, 2)).toMatchObject({ to: 1 }); // the last sheet goes: the new last one
  expect(withSheetDeleted({ roots: [r0], hist: [emptyHist(r0)], cur: 0 }, 0)).toBeNull(); // the only sheet stays
});
