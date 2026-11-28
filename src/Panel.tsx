import { Node, validImage } from "./model";
import { customColors } from "./theme";
import { PRIORITIES, PROGRESS } from "./task";
import RichEdit from "./RichEdit";

const ICONS = ["⭐", "❗", "❓", "✅", "❌", "💡", "🔥", "🚩", "⚠️", "❤️"];
const SHAPES = [["round", "Round"], ["rect", "Box"], ["line", "Line"]] as const;

type Props = {
  root: Node; // the open sheet's central topic: document-level settings live on it
  selNode: Node; // the primary selected topic
  count: number; // how many topics are selected
  theme: { palette: string[] };
  draft: string[] | null; // custom theme colours being edited
  setDraft: (colors: string[] | null) => void;
  setNode: (p: Partial<Node>) => void; // change the selected topics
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
      {root.theme === "custom" && (
        <>
          <label>Custom theme colours</label>
          <div className="row">
            {customColors(draft ?? root.themeColors).map((c, i) => (
              <span key={i} className="pick" title={i ? `Branch ${i}` : "Central topic and accent"}>
                <input
                  type="color"
                  aria-label={i ? `Branch ${i} colour` : "Central topic and accent colour"}
                  value={c}
                  onChange={(e) => setDraft(customColors(draft ?? root.themeColors).map((x, k) => (k === i ? e.target.value : x)))}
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
      {(root.layout === "map" || root.layout === "map-ccw") && !selNode.float && root.children.some((c) => c.id === selNode.id) && (
        <>
          <label>Side of the map</label>
          <div className="row">
            <button className={!selNode.side ? "on" : ""} title="Let the map place this topic to keep its two sides balanced" onClick={() => setNode({ side: undefined })}>Auto</button>
            <button className={selNode.side === "left" ? "on" : ""} onClick={() => setNode({ side: "left" })}>← Left</button>
            <button className={selNode.side === "right" ? "on" : ""} onClick={() => setNode({ side: "right" })}>Right →</button>
          </div>
        </>
      )}
      {["right", "left", "map", undefined].includes(root.layout) && selNode.id !== root.id && selNode.children.length > 0 && (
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
  );
}
