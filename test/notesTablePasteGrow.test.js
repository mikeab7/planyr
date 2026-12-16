/* B2671391 — pasting a table BIGGER than the selected cells grows the table instead of silently dropping rows.
 * Real note schema + real prosemirror-tables insertCells; a stub view (state + dispatch). Smaller or equal
 * pastes keep the library's fill/clip (returns false so the default handler runs). */
import { describe, it, expect } from "vitest";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { Node as PMNode, Slice, Fragment } from "@tiptap/pm/model";
import { CellSelection } from "@tiptap/pm/tables";
import { NOTE_EXTENSIONS } from "../src/workspaces/notes/lib/notesExtensions.js";
import { growOverSelection } from "../src/workspaces/notes/lib/notesTableMultiSelect.js";

const schema = getSchema(NOTE_EXTENSIONS);
const cell = (t) => ({ type: "tableCell", attrs: { colspan: 1, rowspan: 1 }, content: [{ type: "paragraph", content: t ? [{ type: "text", text: t }] : [] }] });
const tableJSON = (rows) => ({ type: "table", content: rows.map((r) => ({ type: "tableRow", content: r.map(cell) })) });
const doc = (rows) => PMNode.fromJSON(schema, { type: "doc", content: [tableJSON(rows)] });
const grid = (n, m) => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => `r${i}c${j}`));
const slice = (rows) => new Slice(Fragment.from(PMNode.fromJSON(schema, tableJSON(rows))), 0, 0);
const texts = (d) => { const o = []; d.firstChild.forEach((r) => { const row = []; r.forEach((c) => row.push(c.textContent)); o.push(row); }); return o; };

function viewWith(rows, from, to) {
  const d = doc(rows);
  const pos = [];
  d.firstChild.forEach((r, ro) => r.forEach((c, co) => pos.push(1 + ro + co)));
  const cellPos = []; d.descendants((n, p) => { if (n.type.spec.tableRole === "cell") cellPos.push(p); });
  const st0 = EditorState.create({ doc: d, schema });
  const sel = new CellSelection(st0.doc.resolve(cellPos[from]), st0.doc.resolve(cellPos[to]));
  const view = { state: st0.apply(st0.tr.setSelection(sel)) };
  view.dispatch = (tr) => { view.state = view.state.apply(tr); };
  return view;
}

describe("growOverSelection", () => {
  it("3 rows x 2 cols onto two selected cells of one row grows to take every row", () => {
    const v = viewWith(grid(3, 3), 3, 4);                       // r1c0..r1c1
    expect(growOverSelection(v, slice([["P1", "P2"], ["Q1", "Q2"], ["R1", "R2"]]))).toBe(true);
    const t = texts(v.state.doc);
    expect(t.length).toBe(4);                                    // grew by one row: row1..3 hold P,Q,R
    expect(t.slice(1).map((r) => r.slice(0, 2))).toEqual([["P1", "P2"], ["Q1", "Q2"], ["R1", "R2"]]);
  });
  it("wider than the table grows columns", () => {
    const v = viewWith(grid(2, 2), 0, 0);
    expect(growOverSelection(v, slice([["A", "B", "C"]]))).toBe(true);
    expect(texts(v.state.doc)[0]).toEqual(["A", "B", "C"]);
  });
  it("equal size is left to the library", () => {
    const v = viewWith(grid(3, 3), 3, 4);
    expect(growOverSelection(v, slice([["P1", "P2"]]))).toBe(false);
  });
  it("smaller than the selection is left to the library (it fills/repeats)", () => {
    const v = viewWith(grid(3, 3), 0, 8);
    expect(growOverSelection(v, slice([["P1", "P2"]]))).toBe(false);
  });
  it("a plain-text caret (no cell selection) is not touched", () => {
    const st = EditorState.create({ doc: doc(grid(2, 2)), schema });
    expect(growOverSelection({ state: st, dispatch() {} }, slice([["A"]]))).toBe(false);
  });
});
