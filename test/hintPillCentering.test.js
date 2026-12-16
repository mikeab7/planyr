import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HintPill } from "../src/shared/ui/NoticeCard.jsx";
import { NOTICE_BOTTOM } from "../src/shared/ui/FloatingNotice.jsx";

describe("hint pills are centred through ONE shared component (owner 2026-12-16)", () => {
  const html = renderToStaticMarkup(createElement(HintPill, { icon: createElement("svg"), "data-testid": "x" }, "Click lots"));
  it("is a flex row centred both ways, text centred when it wraps", () => {
    expect(html).toMatch(/display:flex/);
    expect(html).toMatch(/align-items:center/);
    expect(html).toMatch(/justify-content:center/);
    expect(html).toMatch(/text-align:center/);
  });
  it("puts the icon and the text on the same row, and passes extra props through", () => {
    expect(html).toMatch(/<svg><\/svg><span[^>]*>Click lots<\/span>/);
    expect(html).toMatch(/data-testid="x"/);
  });
});

describe("bottom notices clear the map's coordinates/elevation chip", () => {
  it("the shared notice sits above the chip (chip bottom 8 + ~24 tall)", () => {
    expect(NOTICE_BOTTOM).toBeGreaterThanOrEqual(8 + 24);
  });
});
