import { Box, Node, Run, thumbW, validImage } from "./model";
import { runStyle, validRuns } from "./rich";
import { prioColors } from "./task";
import { textStyle } from "./textstyle";
import RichEdit from "./RichEdit";

type Props = {
  b: Box;
  n: Node;
  color: string;
  selected: boolean; // part of the selection
  dragging: boolean; // a floating topic being moved
  hit: boolean; // matches the search
  dimmed: boolean; // an earlier branch while presenting
  editing: boolean;
  linkTarget: { node: Node } | null; // where the topic's link to another topic leads, if it still exists
  onPointerDown: (e: React.PointerEvent) => void;
  onClick: (e: React.MouseEvent) => void;
  onDoubleClick: () => void;
  onDrop: (dragged: string) => void;
  onCommit: (text: string, runs: Run[] | undefined, changed: boolean) => void;
  onCancel: () => void;
  onPreview: (src: string) => void;
  onOpenLink: (url: string) => void;
  onGoTo: () => void;
  onToggle: () => void;
};

/** One topic on the canvas: its box, badges, text (or the text editor) and fold button. */
export default function Topic({ b, n, color, selected, dragging, hit, dimmed, editing, linkTarget, ...on }: Props) {
  return (
    <div
      className={`node${b.depth === 0 ? " root" : ""}${selected ? " sel" : ""}${dragging ? " dragging" : ""}${n.color ? " filled" : ""}${b.side === -1 ? " left" : ""}${b.flow !== "right" ? ` flow-${b.flow}` : ""}${hit ? " hit" : ""}${dimmed ? " dim" : ""} shape-${n.shape ?? "round"}`}
      style={{ left: b.x, top: b.y, width: b.w, height: b.h, "--c": color } as React.CSSProperties}
      data-id={b.id}
      draggable={b.depth > 0 && !editing && !n.float}
      onPointerDown={on.onPointerDown}
      onClick={on.onClick}
      onDoubleClick={on.onDoubleClick}
      onDragStart={(e) => e.dataTransfer.setData("text/plain", b.id)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => on.onDrop(e.dataTransfer.getData("text/plain"))}
    >
      {n.icon && <span className="mark">{n.icon}</span>}
      {validImage(n.image) && (
        <img className="thumb" alt="" src={n.image.src} style={{ width: thumbW(n.image) }} title="Show the picture" onClick={(e) => (e.stopPropagation(), on.onPreview(n.image!.src))} />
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
      {editing ? (
        <RichEdit autoFocus text={n.text} runs={n.runs} style={textStyle(n)} onCommit={on.onCommit} onCancel={on.onCancel} />
      ) : (
        <span style={textStyle(n)}>
          {validRuns(n.text, n.runs)?.map((r, k) => <span key={k} style={runStyle(r)}>{r.t}</span>) ?? (n.text || "…")}
        </span>
      )}
      {n.note && <span className="badge" title={n.note}>📝</span>}
      {n.link && (
        <span className="badge link" title={`Open ${n.link}`} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => (e.stopPropagation(), on.onOpenLink(n.link!))}>
          🔗
        </span>
      )}
      {linkTarget && (
        <span
          className="badge link"
          title={`Go to “${linkTarget.node.text || "…"}”`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => (e.stopPropagation(), on.onGoTo())}
        >
          ↪
        </span>
      )}
      {n.children.length > 0 && (
        <button className="fold" title={n.collapsed ? "Expand" : "Collapse"} onPointerDown={(e) => e.stopPropagation()} onClick={on.onToggle}>
          {n.collapsed ? n.children.length : "‹"}
        </button>
      )}
    </div>
  );
}
