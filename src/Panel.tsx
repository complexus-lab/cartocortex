import { Node, validImage } from "./model";
import { customColors } from "./theme";
import { PRIORITIES, PROGRESS } from "./task";
import RichEdit from "./RichEdit";

const ICONS = ["⭐", "❗", "❓", "✅", "❌", "💡", "🔥", "🚩", "⚠️", "❤️"];
const SHAPES = [["round", "Round"], ["rect", "Box"], ["line", "Line"]] as const;
const SUB_LAYOUTS = [["down", "Org chart ↓"], ["up", "Org chart ↑"], ["tree", "Tree →"], ["tree-left", "Tree ←"]] as const;

type SetNode = (p: Partial<Node>) => void;

type Props = {
  root: Node; // the open sheet's central topic: document-level settings live on it
  selNode: Node; // the primary selected topic
  count: number; // how many topics are selected
  theme: { palette: string[] };
  draft: string[] | null; // custom theme colours being edited
  setDraft: (colors: string[] | null) => void;
  setNode: SetNode; // change the selected topics
  fmt: (cmd: string, topic: Partial<Node>, arg?: string) => void;
  pickingTopic: boolean;
  setPickingTopic: (on: boolean) => void;
  where: (id: string) => { sheet: number; node: Node } | null;
  goTo: (id: string) => void;
  openLink: (url: string) => void;
  addImage: () => void;
};

/** The inspector beside the map: fill, shape, markers, text style, links, picture and notes of the selection. */
export default function Panel({ root, selNode, count, theme, draft, setDraft, setNode, fmt, pickingTopic, setPickingTopic, where, goTo, openLink, addImage }: Props) {
  const multi = count > 1;
  return (
    <aside className="panel">
      <h4>{multi ? `${count} topics` : selNode.text || "Topic"}</h4>
      {root.theme === "custom" && <CustomColours saved={root.themeColors} draft={draft} setDraft={setDraft} />}
      <label>Fill</label>
      <Swatches colors={[...theme.palette, "#9fd3cf", "#8a9bb0"]} current={selNode.color} setNode={setNode} />
      <label>Shape</label>
      <div className="row">
        {SHAPES.map(([id, label]) => (
          <button key={id} className={(selNode.shape ?? "round") === id ? "on" : ""} onClick={() => setNode({ shape: id })}>{label}</button>
        ))}
      </div>
      {(root.layout === "map" || root.layout === "map-ccw") && !selNode.float && root.children.some((c) => c.id === selNode.id) && <MapSide n={selNode} setNode={setNode} />}
      {["right", "left", "map", undefined].includes(root.layout) && selNode.id !== root.id && selNode.children.length > 0 && <BranchStructure n={selNode} setNode={setNode} />}
      <label>Marker</label>
      <PickRow values={ICONS} current={selNode.icon} label={(i) => i} pick={(icon) => setNode({ icon })} />
      <label title="With the cursor in a topic or in the notes these style the selected words; otherwise the whole topic">Text</label>
      <TextStyle n={selNode} palette={theme.palette} fmt={fmt} />
      <label>Priority</label>
      <PickRow values={PRIORITIES} current={selNode.priority} label={(p) => p} pick={(priority) => setNode({ priority })} />
      <label>Progress</label>
      <PickRow values={PROGRESS} current={selNode.progress} label={(p) => `${p}%`} pick={(progress) => setNode({ progress })} />
      {!multi && (
        <>
          <WebLink n={selNode} setNode={setNode} openLink={openLink} />
          <TopicLink n={selNode} setNode={setNode} picking={pickingTopic} setPicking={setPickingTopic} where={where} goTo={goTo} />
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
  );
}

/** The seven colours of the custom theme: central topic (and accent), then the branches. Edits preview as a draft. */
function CustomColours({ saved, draft, setDraft }: { saved?: string[]; draft: string[] | null; setDraft: (colors: string[] | null) => void }) {
  const colors = customColors(draft ?? saved);
  return (
    <>
      <label>Custom theme colours</label>
      <div className="row">
        {colors.map((c, i) => (
          <span key={i} className="pick" title={i ? `Branch ${i}` : "Central topic and accent"}>
            <input
              type="color"
              aria-label={i ? `Branch ${i} colour` : "Central topic and accent colour"}
              value={c}
              onChange={(e) => setDraft(customColors(draft ?? saved).map((x, k) => (k === i ? e.target.value : x)))}
            />
          </span>
        ))}
      </div>
    </>
  );
}

/** Fill colour swatches, then Auto to go back to the branch colour. */
function Swatches({ colors, current, setNode }: { colors: string[]; current?: string; setNode: SetNode }) {
  return (
    <div className="row">
      {colors.map((c) => (
        <button key={c} className={`sw${current === c ? " on" : ""}`} style={{ background: c }} onClick={() => setNode({ color: c })} />
      ))}
      <button onClick={() => setNode({ color: undefined })}>Auto</button>
    </div>
  );
}

/** One button per value, the current one highlighted, then None to clear it. */
function PickRow<T extends string | number>({ values, current, label, pick }: { values: readonly T[]; current?: T; label: (v: T) => React.ReactNode; pick: (v: T | undefined) => void }) {
  return (
    <div className="row">
      {values.map((v) => (
        <button key={v} className={current === v ? "on" : ""} onClick={() => pick(v)}>{label(v)}</button>
      ))}
      <button onClick={() => pick(undefined)}>None</button>
    </div>
  );
}

/** In a two-sided map, which side a top-level topic hangs on. */
function MapSide({ n, setNode }: { n: Node; setNode: SetNode }) {
  return (
    <>
      <label>Side of the map</label>
      <div className="row">
        <button className={!n.side ? "on" : ""} title="Let the map place this topic to keep its two sides balanced" onClick={() => setNode({ side: undefined })}>Auto</button>
        <button className={n.side === "left" ? "on" : ""} onClick={() => setNode({ side: "left" })}>← Left</button>
        <button className={n.side === "right" ? "on" : ""} onClick={() => setNode({ side: "right" })}>Right →</button>
      </div>
    </>
  );
}

/** A branch drawn with a structure of its own (org chart or tree) inside a logic chart or map. */
function BranchStructure({ n, setNode }: { n: Node; setNode: SetNode }) {
  return (
    <>
      <label>Branch structure</label>
      <div className="row">
        <button className={!n.layout ? "on" : ""} title="Draw this branch like the rest of the map" onClick={() => setNode({ layout: undefined })}>Same</button>
        {SUB_LAYOUTS.map(([id, label]) => (
          <button key={id} className={n.layout === id ? "on" : ""} onClick={() => setNode({ layout: id })}>{label}</button>
        ))}
      </div>
    </>
  );
}

/** Bold, italic, strikethrough and text colour: of the selected words while editing, otherwise of the whole topic. */
function TextStyle({ n, palette, fmt }: { n: Node; palette: string[]; fmt: Props["fmt"] }) {
  return (
    <>
      <div className="row" onMouseDown={(e) => e.preventDefault() /* keep the editor's selection */}>
        <button className={n.bold ? "on" : ""} title="Bold (⌘B)" onClick={() => fmt("bold", { bold: n.bold ? undefined : true })}><b>B</b></button>
        <button className={n.italic ? "on" : ""} title="Italic (⌘I)" onClick={() => fmt("italic", { italic: n.italic ? undefined : true })}><i>I</i></button>
        <button className={n.strike ? "on" : ""} title="Strikethrough" onClick={() => fmt("strikeThrough", { strike: n.strike ? undefined : true })}><s>S</s></button>
      </div>
      <div className="row" onMouseDown={(e) => e.preventDefault()}>
        {palette.map((c) => (
          <button key={c} className={`sw${n.textColor === c ? " on" : ""}`} style={{ background: c }} title="Text colour" onClick={() => fmt("foreColor", { textColor: c }, c)} />
        ))}
        <button title="Remove the style" onClick={() => fmt("removeFormat", { textColor: undefined })}>Auto</button>
      </div>
    </>
  );
}

/** A web link on the topic, saved when the field loses focus. */
function WebLink({ n, setNode, openLink }: { n: Node; setNode: SetNode; openLink: (url: string) => void }) {
  return (
    <>
      <label>Link</label>
      <input key={n.link ?? ""} defaultValue={n.link ?? ""} placeholder="https://…" onBlur={(e) => e.target.value !== (n.link ?? "") && setNode({ link: e.target.value || undefined })} />
      {n.link && <button onClick={() => openLink(n.link!)}>Open link ↗</button>}
    </>
  );
}

type TopicLinkProps = {
  n: Node;
  setNode: SetNode;
  picking: boolean;
  setPicking: (on: boolean) => void;
  where: Props["where"];
  goTo: (id: string) => void;
};

/** A link from the topic to another topic, on any sheet: pick it on the map, follow it, clear it. */
function TopicLink({ n, setNode, picking, setPicking, where, goTo }: TopicLinkProps) {
  const target = n.topicLink ? where(n.topicLink) : null;
  return (
    <>
      <label>Link to a topic</label>
      <div className="row">
        <button className={picking ? "on" : ""} onClick={() => setPicking(!picking)}>
          {picking ? "Click a topic…" : n.topicLink ? "Change…" : "Pick a topic…"}
        </button>
        {target && <button onClick={() => goTo(n.topicLink!)}>Go ↪</button>}
        {n.topicLink && <button onClick={() => setNode({ topicLink: undefined })}>Clear</button>}
      </div>
      {n.topicLink && <div className="hint">{target ? `→ ${target.node.text || "…"}` : "The linked topic no longer exists."}</div>}
    </>
  );
}
