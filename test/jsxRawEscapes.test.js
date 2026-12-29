// source-scan: the defect is a spelling in JSX source that no unit render of one component would catch app-wide
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "@babel/parser";

/* JSX text and quoted JSX attributes are NOT JavaScript strings: "\u25BE" written there is shown to the
 * person as those six characters, not as ▾. The build and lint are both green. It shipped in the Schedule
 * print panel ("Tip: click \u25BE on a row…", owner report 2026-12-28). Type the character itself, or use
 * {"\u25BE"}. */

const ESCAPE = /\\(u[0-9a-fA-F]{4}|u\{[0-9a-fA-F]+\}|x[0-9a-fA-F]{2})/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith(".jsx")) out.push(p);
  }
  return out;
}

function rawEscapes(code) {
  const hits = [];
  (function visit(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    const text = node.type === "JSXText" ? node.value
      : node.type === "JSXAttribute" && node.value?.type === "StringLiteral" ? node.value.value : null;
    if (text && ESCAPE.test(text)) hits.push(`line ${node.loc.start.line}: ${text.trim().slice(0, 80)}`);
    for (const k of Object.keys(node)) if (k !== "loc" && k !== "extra") visit(node[k]);
  })(parse(code, { sourceType: "module", plugins: ["jsx"] }).program);
  return hits;
}

describe("no raw \\uXXXX codes in visible JSX text", () => {
  it("the detector catches text and attributes, and leaves real strings alone", () => {
    expect(rawEscapes(String.raw`const a = <p>click \u25BE here</p>;`)).toHaveLength(1);
    expect(rawEscapes(String.raw`const a = <p title="a \u2014 b" />;`)).toHaveLength(1);
    expect(rawEscapes(String.raw`const a = <p title={"a \u2014 b"}>{"\u25BE"} ▾</p>;`)).toEqual([]);
  });

  it("no component shows one", () => {
    const files = walk("src");
    expect(files.length).toBeGreaterThan(0);
    const offenders = files.flatMap(f => rawEscapes(readFileSync(f, "utf8")).map(h => `${f} ${h}`));
    expect(offenders, offenders.join("\n")).toEqual([]);
  });
});
