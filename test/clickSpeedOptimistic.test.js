/* Click speed (B2671485): pins show on the click; writes in flight are laid over every read; a review opened again
 * right after being left waits for its own outgoing write. */
import { describe, it, expect } from "vitest";
import { applyPendingPins } from "../src/shared/pins/pinStore.js";
import { whenReviewWritten } from "../src/workspaces/doc-review/lib/reviewStore.js";

const a = { type: "file", id: "a", projectId: null, label: "A" };
const b = { type: "folder", id: "b", projectId: "p", label: "B" };

describe("applyPendingPins", () => {
  it("adds a pin at the front, once", () => {
    expect(applyPendingPins([b], [{ on: true, pin: a }])).toEqual([a, b]);
    expect(applyPendingPins([a, b], [{ on: true, pin: a }])).toEqual([a, b]);
  });
  it("removes a pin, and the later click on the same star wins", () => {
    expect(applyPendingPins([a, b], [{ on: false, pin: { type: "file", id: "a" } }])).toEqual([b]);
    expect(applyPendingPins([], [{ on: true, pin: a }, { on: false, pin: a }])).toEqual([]);
  });
});

describe("whenReviewWritten", () => {
  it("resolves straight away when nothing is queued", async () => {
    await expect(whenReviewWritten("none")).resolves.toBeUndefined();
    await expect(whenReviewWritten(null)).resolves.toBeUndefined();
  });
});
