import { useEffect } from "react";
import { baseName, confirmDiscard } from "./files";

export const isTauri = "__TAURI_INTERNALS__" in window;

/** The window title shows the file name, with a bullet while there are unsaved changes. Only the visible tab sets it. */
export function useWindowTitle(docPath: string | null, docName: string | null, dirty: boolean, active: boolean, onMeta: (name: string, dirty: boolean) => void) {
  useEffect(() => {
    const name = docPath ? baseName(docPath) : docName ?? "Untitled";
    const title = `${dirty ? "• " : ""}${name} — Cartocortex`;
    onMeta(name, dirty);
    if (!active) return;
    document.title = title;
    if (isTauri) import("@tauri-apps/api/window").then((w) => w.getCurrentWindow().setTitle(title)).catch(() => {});
  }, [docPath, docName, dirty, active]);
}

/** Escape closes an overlay (the full-size picture) while it is open in the visible tab. */
export function useEscapeToClose(open: unknown, active: boolean, close: () => void) {
  useEffect(() => {
    if (!open || !active) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

/** Ask before closing the window with unsaved changes. */
export function useCloseGuard(dirty: React.RefObject<boolean>) {
  useEffect(() => {
    if (!isTauri) {
      const warn = (e: BeforeUnloadEvent) => dirty.current && e.preventDefault();
      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
    }
    let off: (() => void) | undefined, stopped = false;
    import("@tauri-apps/api/window")
      .then((w) =>
        w.getCurrentWindow().onCloseRequested(async (e) => {
          if (dirty.current && !(await confirmDiscard())) e.preventDefault();
        }),
      )
      .then((un) => (stopped ? un() : (off = un)))
      .catch(() => {});
    return () => {
      stopped = true;
      off?.();
    };
  }, []);
}

/** Leaving full screen (Escape, or the system control) ends the presentation. */
export function useFullscreenExit(onExit: () => void) {
  useEffect(() => {
    const onFs = () => document.fullscreenElement || onExit();
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);
}

type View = { x: number; y: number; k: number };

/** Wheel pans; ctrl/cmd+wheel (and trackpad pinch) zooms. Needs a non-passive listener. */
export function useWheelZoom(stage: React.RefObject<HTMLDivElement | null>, setView: React.Dispatch<React.SetStateAction<View>>) {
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
}
