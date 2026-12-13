import { CSSProperties, useEffect, useLayoutEffect, useRef } from "react";
import type { Run } from "./model";
import { DomLike, fromDom, isStyled, plainOf, toHtml, validRuns } from "./rich";

type Props = {
  text: string;
  runs?: Run[];
  multiline?: boolean;
  autoFocus?: boolean; // focus on mount and select everything, like a text input
  placeholder?: string;
  className?: string;
  style?: CSSProperties;
  /** Called when the editor loses focus. `changed` is false if neither text nor styling differ from the props. */
  onCommit: (text: string, runs: Run[] | undefined, changed: boolean) => void;
  onCancel?: () => void; // Escape
};

/**
 * Text editor that can style single words (bold, italic, strikethrough, colour) through the browser's
 * contenteditable commands. It never stores HTML: on blur the DOM is read back into plain text plus runs.
 */
export default function RichEdit({ text, runs, multiline, autoFocus, placeholder, className, style, onCommit, onCancel }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const cancelled = useRef(false);
  const typed = useRef(false); // edited since the last commit
  const latest = useRef({ text, runs, onCommit });
  latest.current = { text, runs, onCommit };

  /** Turn the DOM back into a commit: text and runs, and whether they differ from the props. */
  const commitNow = (el: HTMLDivElement) => {
    const { text, runs, onCommit } = latest.current;
    const found = fromDom(el as unknown as DomLike, !!multiline);
    const now = { text: plainOf(found), runs: isStyled(found) ? found : undefined };
    const before = validRuns(text, runs);
    const changed = now.text !== text || JSON.stringify(now.runs ?? null) !== JSON.stringify(before && isStyled(before) ? before : null);
    typed.current = false;
    onCommit(now.text, now.runs, changed);
  };
  // Clicking elsewhere can unmount the editor before the browser sends blur: keep what was typed.
  useLayoutEffect(() => {
    const el = ref.current!;
    return () => {
      if (typed.current && !cancelled.current) commitNow(el);
    };
  }, []);

  // Fill once on mount: React must not manage the children of a contenteditable.
  useEffect(() => {
    const el = ref.current!;
    el.innerHTML = toHtml(text, validRuns(text, runs), !!multiline);
    if (autoFocus) {
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
    }
  }, []);

  return (
    <div
      ref={ref}
      className={`rich${className ? ` ${className}` : ""}`}
      style={style}
      contentEditable
      suppressContentEditableWarning
      spellCheck={false}
      role="textbox"
      aria-multiline={!!multiline}
      data-placeholder={placeholder}
      onInput={() => (typed.current = true)}
      onBlur={() => {
        if (!cancelled.current) commitNow(ref.current!);
      }}
      onKeyDown={(e) => {
        e.stopPropagation(); // the canvas shortcuts must not see keys typed here
        const mod = (e.metaKey || e.ctrlKey) && !e.altKey;
        if (e.key === "Enter" && !multiline) {
          e.preventDefault();
          ref.current!.blur();
        } else if (e.key === "Escape") {
          e.preventDefault();
          cancelled.current = true;
          if (onCancel) onCancel();
          else ref.current!.blur();
        } else if (mod && (e.key === "b" || e.key === "i")) {
          e.preventDefault();
          document.execCommand(e.key === "b" ? "bold" : "italic");
        }
      }}
      onPaste={(e) => {
        e.preventDefault(); // plain text only
        const t = e.clipboardData.getData("text/plain");
        document.execCommand("insertText", false, multiline ? t : t.replace(/\s*[\r\n]+\s*/g, " "));
      }}
      onDrop={(e) => e.preventDefault()}
    />
  );
}
