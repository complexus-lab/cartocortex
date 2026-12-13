import { Node } from "./model";
import { sheetTitle } from "./book";

type Props = {
  roots: Node[]; // every sheet, as last parked
  live: Node; // the open sheet as it is now
  cur: number;
  renaming: number | null; // sheet tab being renamed
  setRenaming: (i: number | null) => void;
  delAsk: number | null; // sheet tab awaiting delete confirmation
  setDelAsk: (i: number | null) => void;
  switchSheet: (i: number) => void;
  deleteSheet: (i: number) => void;
  addSheet: () => void;
  rename: (title: string | undefined) => void; // retitle the open sheet
};

/** The row of sheet tabs inside one map: switch, rename on double-click, delete with a confirming second click, add. */
export default function SheetTabs({ roots, live, cur, renaming, setRenaming, delAsk, setDelAsk, switchSheet, deleteSheet, addSheet, rename }: Props) {
  return (
    <div className="tabs">
      {roots.map((r0, i) => {
        const r = i === cur ? live : r0;
        return (
          <div
            key={r0.id}
            className={`tab${i === cur ? " on" : ""}`}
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
                  if (e.target.value.trim() !== sheetTitle(r, i)) rename(e.target.value.trim() || undefined);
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
            {roots.length > 1 && (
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
  );
}
