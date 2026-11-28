import { Box, Node, findNode, mirrorPath, thumbW, unflip, validImage, visibleIds } from "./model";
import { summaryD, summaryGeo } from "./summary";
import { escXml } from "./xmindxml";
import { progressText } from "./task";
import { runsSvg, validRuns } from "./rich";
import { hex } from "./textstyle";

/** Point on box `b`'s border in the direction of (tx, ty). */
export function edgePoint(b: Box, tx: number, ty: number) {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2, dx = tx - cx, dy = ty - cy;
  const s = Math.min(dx ? b.w / 2 / Math.abs(dx) : Infinity, dy ? b.h / 2 / Math.abs(dy) : Infinity);
  return { x: cx + dx * s, y: cy + dy * s };
}

/** Curve from parent `p` to child `b`, leaving on the side the child grows towards. */
export function branchD(b: Box, p: Box): string {
  if (b.flip) return mirrorPath(branchD(unflip(b), unflip({ ...p, flip: b.flip })), b.flip); // drawn in the base structure, then mirrored; the parent may be a plain box that roots the mirrored branch
  if (b.flow === "down") {
    const x0 = p.x + p.w / 2, y0 = p.y + p.h, x1 = b.x + b.w / 2, my = (y0 + b.y) / 2;
    return `M${x0} ${y0} C${x0} ${my} ${x1} ${my} ${x1} ${b.y}`;
  }
  if (b.flow === "brace") return ""; // drawn per parent by `braces`
  if (b.flow === "rmatrix") {
    const a = b.anchor;
    if (a && b.depth === 1) return `M${a.x} ${a.y}V${b.y + b.h / 2}H${b.x}`; // down the line from the previous row header, then across
    if (a) return `M${a.x} ${a.y}H${b.x}`; // along the row from the previous cell
    return `M${p.x + 12} ${p.y + p.h}V${b.y + b.h / 2}H${b.x}`; // a stack: down from its cell, then across
  }
  if (b.flow === "vline" && b.anchor) return `M${b.anchor.x} ${b.anchor.y}V${b.y + b.h / 2}H${b.side === 1 ? b.x : b.x + b.w}`; // down the line from the previous topic, then across to this one
  if (b.flow === "line" || b.flow === "matrix") {
    if (b.anchor) return `M${b.anchor.x} ${b.anchor.y}H${b.x}`; // along the line from the previous topic
    return `M${p.x + 12} ${b.y > p.y ? p.y + p.h : p.y}V${b.y + b.h / 2}H${b.x}`; // a trunk from the parent, then across to the row
  }
  if (b.flow === "fish") {
    const a = b.anchor, my = b.y + b.h / 2;
    if (a && b.depth === 1) return `M${b.x + b.w / 2} ${a.y > b.y ? b.y + b.h : b.y}L${a.x} ${a.y}H${p.x}`; // down the bone, then along the spine to the head
    if (a) return `M${b.x + b.w} ${my}L${a.x} ${a.y}`; // a short rib onto the bone
    return `M${b.x + b.w} ${my}H${p.x - 11}V${p.y + p.h / 2}H${p.x}`; // deeper rows hang off their parent
  }
  if (b.flow === "tree") return `M${p.x + 14} ${p.y + p.h}V${b.y + b.h / 2}H${b.x}`; // elbow: down the parent's edge, then across
  const left = b.side === -1;
  const x0 = left ? p.x : p.x + p.w, y0 = p.y + p.h / 2, x1 = left ? b.x + b.w : b.x, y1 = b.y + b.h / 2, mx = (x0 + x1) / 2;
  return `M${x0} ${y0} C${mx} ${y0} ${mx} ${y1} ${x1} ${y1}`;
}

/** Curly braces for the brace structure: one per parent, spanning its children, with a stem back to the parent. */
export function braces(all: Box[]) {
  const flip = all.find((b) => b.flip)?.flip, boxes = all.map(unflip); // drawn in the base structure, then mirrored
  const byId = Object.fromEntries(boxes.map((b) => [b.id, b]));
  const groups = new Map<string, Box[]>();
  for (const b of boxes) if (b.flow === "brace" && b.parent) groups.set(b.parent, [...(groups.get(b.parent) ?? []), b]);
  return [...groups].map(([pid, kids]) => {
    const p = byId[pid];
    const xc = Math.min(...kids.map((k) => k.x)), y0 = Math.min(...kids.map((k) => k.y)), y1 = Math.max(...kids.map((k) => k.y + k.h));
    const ym = (y0 + y1) / 2, x0 = p.x + p.w;
    if (y1 - y0 < 70) return { id: kids[0].id, d: mirrorPath(`M${x0} ${ym}H${xc}`, flip) }; // a row or two: a plain line will do
    const xr = xc - 10, xl = xr - 12, xt = xl - 12; // right end, spine and tip of the brace
    return {
      id: kids[0].id,
      d: mirrorPath(`M${x0} ${ym}H${xt}M${xr} ${y0}Q${xl} ${y0} ${xl} ${y0 + 12}V${ym - 12}Q${xl} ${ym} ${xt} ${ym}Q${xl} ${ym} ${xl} ${ym + 12}V${y1 - 12}Q${xl} ${y1} ${xr} ${y1}`, flip),
    };
  });
}

/** Curved relationship line between two boxes, border to border. */
export function relD(f: Box, t: Box) {
  const a = edgePoint(f, t.x + t.w / 2, t.y + t.h / 2), z = edgePoint(t, f.x + f.w / 2, f.y + f.h / 2);
  const len = Math.hypot(z.x - a.x, z.y - a.y) || 1;
  const cx = (a.x + z.x) / 2 - ((z.y - a.y) / len) * len * 0.2, cy = (a.y + z.y) / 2 + ((z.x - a.x) / len) * len * 0.2;
  return `M${a.x} ${a.y} Q${cx} ${cy} ${z.x} ${z.y}`;
}

const esc = escXml; // also drops the control characters XML forbids, which would make the SVG unreadable

/** Standalone light-theme SVG of the whole visible map. */
export function mapSvg(root: Node, boxes: Box[], rawColorOf: (b: Box) => string) {
  const colorOf = (b: Box) => esc(rawColorOf(b)); // colours can come from opened files: never put them in markup unescaped
  const pad = 40;
  const sums = (root.summaries ?? []).flatMap((s) => {
    const g = summaryGeo(root, boxes, s);
    return g ? [{ s, g }] : [];
  });
  const rects = [...boxes, ...sums.map(({ g }) => g.label)];
  const x0 = Math.min(...rects.map((b) => b.x)) - pad, y0 = Math.min(...rects.map((b) => b.y)) - pad;
  const w = Math.ceil(Math.max(...rects.map((b) => b.x + b.w)) + pad - x0);
  const h = Math.ceil(Math.max(...rects.map((b) => b.y + b.h)) + pad - y0);
  const byId = Object.fromEntries(boxes.map((b) => [b.id, b]));
  const out: string[] = [];

  for (const id of root.bounds ?? []) {
    const bs = byId[id] ? visibleIds(findNode(root, id)!).map((x) => byId[x]).filter(Boolean) : [];
    if (!bs.length) continue;
    const bx = Math.min(...bs.map((b) => b.x)) - 12, by = Math.min(...bs.map((b) => b.y)) - 12;
    const bw = Math.max(...bs.map((b) => b.x + b.w)) + 12 - bx, bh = Math.max(...bs.map((b) => b.y + b.h)) + 12 - by;
    const c = colorOf(byId[id]);
    out.push(`<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="14" fill="${c}" fill-opacity=".08" stroke="${c}" stroke-width="2" stroke-dasharray="6 4"/>`);
  }
  for (const b of boxes) if (b.parent && b.flow !== "brace") out.push(`<path d="${branchD(b, byId[b.parent])}" fill="none" stroke="${colorOf(b)}" stroke-width="2"/>`);
  for (const g of braces(boxes)) out.push(`<path d="${g.d}" fill="none" stroke="${colorOf(byId[g.id])}" stroke-width="2"/>`);
  for (const r of root.rels ?? []) {
    if (byId[r.from] && byId[r.to]) out.push(`<path d="${relD(byId[r.from], byId[r.to])}" fill="none" stroke="#5c7391" stroke-width="1.5" stroke-dasharray="6 4" marker-end="url(#arr)"/>`);
  }
  for (const b of boxes) {
    const n = findNode(root, b.id)!, c = colorOf(b), isRoot = b.depth === 0, shape = n.shape ?? "round";
    if (shape === "line" && !isRoot) out.push(`<path d="M${b.x} ${b.y + b.h}H${b.x + b.w}" stroke="${c}" stroke-width="2"/>`);
    else {
      const rx = shape === "rect" ? 4 : b.h / 2;
      out.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${rx}" fill="#fff" stroke="${c}" stroke-width="${isRoot ? 3 : 2}"/>`);
      if (isRoot || n.color) out.push(`<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${rx}" fill="${c}" fill-opacity="${isRoot ? ".18" : ".2"}"/>`);
    }
    const pre = [n.icon, n.priority ? `P${n.priority}` : "", n.progress != null ? progressText(n.progress) : ""].filter(Boolean).join(" ");
    const post = [n.note ? "📝" : "", n.link ? "🔗" : ""].filter(Boolean).join(" ");
    const im = validImage(n.image) ? n.image : undefined; // only a checked data URL ever reaches the markup
    const shift = im ? (thumbW(im) + 6) / 2 : 0; // the text makes room for the thumbnail on its left
    if (im) out.push(`<image href="${im.src}" x="${b.x + 10}" y="${b.y + (b.h - 22) / 2}" width="${thumbW(im)}" height="22" preserveAspectRatio="xMidYMid meet"/>`);
    const runs = validRuns(n.text, n.runs);
    const label = [pre && esc(pre), runs ? runsSvg(runs) : esc(n.text || "…"), post && esc(post)].filter(Boolean).join(" ");
    out.push(`<text x="${b.x + b.w / 2 + shift}" y="${b.y + b.h / 2}" text-anchor="middle" dominant-baseline="central" font-size="14" font-weight="${n.bold ? 700 : isRoot ? 600 : 400}"${n.italic ? ' font-style="italic"' : ""}${n.strike ? ' text-decoration="line-through"' : ""} fill="${hex(n.textColor) ?? "#1e3a5f"}">${label}</text>`);
  }
  for (const { s, g } of sums) {
    const l = g.label;
    out.push(`<path d="${summaryD(g)}" fill="none" stroke="#5c7391" stroke-width="2"/>`);
    out.push(`<rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" rx="${l.h / 2}" fill="#fff" stroke="#5c7391" stroke-width="2" stroke-dasharray="6 4"/>`);
    out.push(`<text x="${l.x + l.w / 2}" y="${l.y + l.h / 2}" text-anchor="middle" dominant-baseline="central" font-size="14" fill="#1e3a5f">${esc(s.text || "…")}</text>`);
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x0} ${y0} ${w} ${h}" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif">` +
    `<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5L0 10z" fill="#5c7391"/></marker></defs>` +
    `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="#fff"/>${out.join("")}</svg>`;
  return { svg, w, h };
}

/** Rasterise an SVG on a white canvas (browser only). Scale is capped so the longest side stays under 8192px. */
export async function rasterize(m: { svg: string; w: number; h: number }, type: "image/png" | "image/jpeg", scale = 2) {
  const k = Math.min(scale, 8192 / Math.max(m.w, m.h));
  const url = URL.createObjectURL(new Blob([m.svg], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise<void>((ok, fail) => {
      img.onload = () => ok();
      img.onerror = () => fail(new Error("the map could not be rendered"));
      img.src = url;
    });
    const c = document.createElement("canvas");
    c.width = Math.ceil(m.w * k);
    c.height = Math.ceil(m.h * k);
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, type, 0.92));
    if (!blob) throw new Error("export failed (the map may be too large)");
    return { bytes: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ponytail: the PDF is a single page holding a JPEG of the map, so text is not selectable; swap in a vector PDF writer if that matters.
/** One-page PDF of `pw`×`ph` points showing a `iw`×`ih` JPEG. */
export function pdfFromJpeg(jpg: Uint8Array, iw: number, ih: number, pw: number, ph: number) {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const put = (b: string | Uint8Array) => {
    const u = typeof b === "string" ? enc.encode(b) : b;
    parts.push(u);
    len += u.length;
  };
  const obj = (n: number, dict: string, stream?: Uint8Array) => {
    offsets[n] = len;
    put(`${n} 0 obj\n${dict}`);
    if (stream) (put("\nstream\n"), put(stream), put("\nendstream"));
    put("\nendobj\n");
  };
  const page = enc.encode(`q ${pw} 0 0 ${ph} 0 0 cm /Im Do Q`);
  put("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im 5 0 R >> >> /Contents 4 0 R >>`);
  obj(4, `<< /Length ${page.length} >>`, page);
  obj(5, `<< /Type /XObject /Subtype /Image /Width ${iw} /Height ${ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
  const xref = len;
  put(
    "xref\n0 6\n0000000000 65535 f \n" +
      [1, 2, 3, 4, 5].map((n) => `${String(offsets[n]).padStart(10, "0")} 00000 n \n`).join("") +
      `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  );
  const out = new Uint8Array(len);
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
}

export async function mapToPng(m: ReturnType<typeof mapSvg>) {
  return (await rasterize(m, "image/png")).bytes;
}

export async function mapToPdf(m: ReturnType<typeof mapSvg>) {
  const j = await rasterize(m, "image/jpeg");
  const k = Math.min(1, 14400 / Math.max(m.w, m.h)); // PDF page size limit
  return pdfFromJpeg(j.bytes, j.w, j.h, Math.ceil(m.w * k), Math.ceil(m.h * k));
}
