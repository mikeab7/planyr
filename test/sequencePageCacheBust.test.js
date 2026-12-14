import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

// Cloudflare serves any .js with a 4-hour browser cache whatever _headers says (measured live 2026-12-14), so a
// deploy's Schedule fix reached returning tabs hours late, and an old tab re-saving a newer schedule stripped data
// the old code didn't know (a "6mo" lag became "6d"). The deployed index.html must point at page.js by content hash.
const cfg = readFileSync(new URL("../vite.config.js", import.meta.url), "utf8");
describe("Schedule page.js is cache-busted by content in the build", () => {
  it("the build rewrites the script tag to page.js?v=<hash of the minified bytes>", () => {
    expect(cfg).toMatch(/createHash\("sha1"\)\.update\(code\)/);
    expect(cfg).toMatch(/page\.js\?v=\$\{v\}/);
  });
  it("fails the build loudly if the tag is not found", () => {
    expect(cfg).toMatch(/the page\.js script tag is missing/);
  });
  it("the committed index.html keeps the plain tag (tests and harnesses read it)", () => {
    expect(readFileSync(new URL("../public/sequence/index.html", import.meta.url), "utf8")).toContain('<script src="/sequence/page.js"></script>');
  });
});
