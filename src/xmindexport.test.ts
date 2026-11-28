import { expect, test } from "vitest";
import { Node, mk } from "./model";
import { exportXmind, importXmindReport } from "./xmind";

// 1x1 transparent PNG
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const build = (): Node => {
  const [a, b, c, d] = ["A", "B", "C", "D"].map(mk);
  const pic = { ...mk("pic"), image: { src: PNG, w: 120, h: 80 } };
  const free = { ...mk("free"), float: { x: 210, y: -35 }, children: [mk("free kid")] };
  return {
    ...mk("root"),
    children: [a, { ...b, children: [c, d, pic] }, free],
    rels: [{ id: "rel1", from: a.id, to: d.id }, { id: "rel2", from: a.id, to: "gone" }],
    summaries: [{ id: "s1", from: c.id, to: pic.id, text: "C to pic" }, { id: "s2", from: a.id, to: a.id, text: "just A" }],
  };
};

test("relationships, summaries, floating topics and pictures survive a round trip", async () => {
  const { roots, lost } = await importXmindReport(exportXmind(build()));
  expect(lost).toEqual([]);
  const r = roots[0], [a, b, free] = r.children, [c, , pic] = b.children;
  expect(r.children.map((k) => k.text)).toEqual(["A", "B", "free"]);
  expect(free.float).toEqual({ x: 210, y: -35 });
  expect(free.children[0].text).toBe("free kid");
  expect(pic.image).toEqual({ src: PNG, w: 120, h: 80 }); // the exact bytes come back
  expect(r.rels).toEqual([{ id: expect.any(String), from: a.id, to: b.children[1].id }]); // the dangling relationship is not written
  expect(r.summaries).toEqual(expect.arrayContaining([
    { id: expect.any(String), from: c.id, to: pic.id, text: "C to pic" },
    { id: expect.any(String), from: a.id, to: a.id, text: "just A" },
  ]));
  expect(r.summaries).toHaveLength(2);
});

test("an unusable picture is left out instead of corrupting the file", async () => {
  const bad = { ...mk("root"), children: [{ ...mk("x"), image: { src: "not a data url", w: 1, h: 1 } }, { ...mk("y"), image: { src: "data:image/bmp;base64,AAAA", w: 1, h: 1 } }] };
  const { roots, lost } = await importXmindReport(exportXmind(bad));
  expect(roots[0].children.map((k) => k.image)).toEqual([undefined, undefined]);
  expect(lost).toEqual([]);
});

test("boundaries, icons and fills survive a round trip", async () => {
  const [a, b] = [mk("A"), mk("B")];
  const doc: Node = { ...mk("root"), icon: "⭐", color: "#ffeeac", children: [{ ...a, icon: "❗", color: "#0d9488" }, { ...b, icon: "💡" }], bounds: ["will-be-root", a.id, b.id] };
  doc.bounds = [doc.id, a.id, b.id];
  const { roots, lost } = await importXmindReport(exportXmind(doc));
  const r = roots[0], [ra, rb] = r.children;
  expect(r.icon).toBe("⭐");
  expect(r.color).toBe("#ffeeac");
  expect([ra.icon, ra.color]).toEqual(["❗", "#0d9488"]);
  expect(rb.icon).toBeUndefined(); // 💡 has no XMind marker we can write
  expect(r.bounds).toEqual([r.id, ra.id, rb.id]);
  expect(lost).toEqual([]);
});

test("a map whose topics were given a side goes out as XMind's unbalanced map and comes back with those sides", async () => {
  const kid = (text: string, side?: "left" | "right"): Node => ({ ...mk(text), ...(side ? { side } : {}) });
  const root: Node = { ...mk("R"), layout: "map", children: [kid("L1", "left"), kid("R1", "right"), kid("L2", "left"), kid("L3", "left"), { ...mk("free"), float: { x: 10, y: 20 } }] };
  const { roots: [back], lost } = await importXmindReport(exportXmind([root]));
  expect(lost).toEqual([]); // nothing approximated
  expect(back.layout).toBe("map");
  expect(back.children.map((c) => [c.text, c.side])).toEqual([["R1", "right"], ["L1", "left"], ["L2", "left"], ["L3", "left"], ["free", undefined]]); // right side first, as XMind counts them
  const { roots: [auto] } = await importXmindReport(exportXmind([{ ...mk("R"), layout: "map", children: [mk("a"), mk("b"), mk("c")] }]));
  expect(auto.children.map((c) => c.side)).toEqual([undefined, undefined, undefined]); // a map that balances itself stays that way
});

test("export survives a bad picture and never builds a zip path from a topic id", () => {
  const bad = { ...mk("x"), image: { src: "data:image/png;base64,@@@", w: 1, h: 1 } };
  const evil = { ...mk("y"), id: "../../x", image: { src: PNG, w: 1, h: 1 } };
  const zip = exportXmind({ ...mk("root"), children: [bad, evil] }); // does not throw
  const text = new TextDecoder("latin1").decode(zip);
  expect(text).toContain("resources/img0.png");
  expect(text).not.toContain("resources/../"); // the id stays an id in content.json, never a path
});
