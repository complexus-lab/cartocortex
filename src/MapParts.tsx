import { Box, Node, Rel, Summary, visibleIds } from "./model";
import { branchD, braces, relD } from "./export";
import { SumGeo, summaryD } from "./summary";

/** Frames drawn around the topics in `ids` and everything visible below them. */
export function Bounds({ ids, byNode, byId, colorOf }: { ids: string[]; byNode: Record<string, Node>; byId: Record<string, Box>; colorOf: (b: Box) => string }) {
  return (
    <>
      {ids.map((id) => {
        const bs = visibleIds(byNode[id]).map((x) => byId[x]);
        const x0 = Math.min(...bs.map((b) => b.x)) - 12, y0 = Math.min(...bs.map((b) => b.y)) - 12;
        const x1 = Math.max(...bs.map((b) => b.x + b.w)) + 12, y1 = Math.max(...bs.map((b) => b.y + b.h)) + 12;
        return <div key={id} className="bound" style={{ left: x0, top: y0, width: x1 - x0, height: y1 - y0, "--c": colorOf(byId[id]) } as React.CSSProperties} />;
      })}
    </>
  );
}

type EdgesProps = {
  boxes: Box[]; // the topics on show
  byId: Record<string, Box>;
  colorOf: (b: Box) => string;
  rels: Rel[];
  relSel: string | null;
  onRelPress: (id: string) => void;
  sums: { x: Summary; g: SumGeo }[];
  sumSel: string | null;
};

/** Everything drawn as lines: branches, braces, relationships and summary brackets. */
export function Edges({ boxes, byId, colorOf, rels, relSel, onRelPress, sums, sumSel }: EdgesProps) {
  return (
    <svg className="edges">
      <defs>
        <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto">
          <path d="M0 0L10 5L0 10z" style={{ fill: "var(--muted)", stroke: "none" }} />
        </marker>
      </defs>
      {boxes.filter((b) => b.parent && b.flow !== "brace").map((b) => {
        return <path key={b.id} style={{ stroke: colorOf(b) }} d={branchD(b, byId[b.parent!])} />;
      })}
      {braces(boxes).map((g) => (
        <path key={`brace-${g.id}`} style={{ stroke: colorOf(byId[g.id]) }} d={g.d} />
      ))}
      {rels.map((r) => {
        const d = relD(byId[r.from], byId[r.to]);
        return (
          <g key={r.id}>
            <path className={`rel${relSel === r.id ? " sel" : ""}`} d={d} markerEnd="url(#arr)" />
            <path className="rel-hit" d={d} onPointerDown={(e) => (e.stopPropagation(), onRelPress(r.id))} />
          </g>
        );
      })}
      {sums.map(({ x, g }) => (
        <path key={x.id} className={`sum${sumSel === x.id ? " sel" : ""}`} d={summaryD(g)} />
      ))}
    </svg>
  );
}

type SummaryLabelProps = {
  x: Summary;
  g: SumGeo;
  selected: boolean;
  editing: boolean;
  onPress: () => void;
  onStartEdit: () => void;
  onEndEdit: (text: string) => void; // the edit is over, with the text in the field
  onCancel: () => void;
};

/** The text box at the tip of a summary bracket, editable on double-click. */
export function SummaryLabel({ x, g, selected, editing, onPress, onStartEdit, onEndEdit, onCancel }: SummaryLabelProps) {
  return (
    <div
      className={`node sumlabel${selected ? " sel" : ""}`}
      style={{ left: g.label.x, top: g.label.y, width: g.label.w, height: g.label.h }}
      onPointerDown={(e) => (e.stopPropagation(), onPress())}
      onDoubleClick={onStartEdit}
    >
      {editing ? (
        <input
          autoFocus
          defaultValue={x.text}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => onEndEdit(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") onCancel();
          }}
        />
      ) : (
        <span>{x.text || "…"}</span>
      )}
    </div>
  );
}

/** The selection box drawn while shift-dragging on the canvas. */
export function Marquee({ m }: { m: { x0: number; y0: number; x1: number; y1: number } }) {
  return <div className="marquee" style={{ left: Math.min(m.x0, m.x1), top: Math.min(m.y0, m.y1), width: Math.abs(m.x1 - m.x0), height: Math.abs(m.y1 - m.y0) }} />;
}

/** Presentation controls: step back, step count, step forward, exit. */
export function Hud({ present, steps, go, stop }: { present: number; steps: number; go: (step: number) => void; stop: () => void }) {
  return (
    <div className="hud">
      <button onClick={() => go(Math.max(0, present - 1))}>←</button>
      <span>{present + 1} / {steps}</span>
      <button onClick={() => go(Math.min(steps - 1, present + 1))}>→</button>
      <button onClick={stop}>Exit</button>
    </div>
  );
}
