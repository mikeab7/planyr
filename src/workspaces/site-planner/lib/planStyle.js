/* Shared element styling for the planner canvas AND the map overview, so a
 * site plan looks identical wherever it's drawn. */

// B834581 — only for elToRingFeet's road special-case, below. The planner canvas itself never
// imports this file for road geometry (it has its own `roadStripRing`/`roadDenseCenterline` in
// SitePlanner.jsx, which this deliberately mirrors rather than replaces — see that function's
// header) so these two imports create no cycle back into the canvas.
import { roadCenterline } from "./roadGeometry.js";
import { bufferPolyline } from "./metesAndBounds.js";
import { isParkAisle } from "./parkAisle.js";
import { groundRing } from "./lotShape.js";

// Architectural presentation palette — warm poché building, soft sage landscape,
// muted desaturated water, and a DIFFERENTIATED set of surface colours so the
// paved types never read as one undifferentiated grey (the old failure: paving,
// car/trailer parking, sidewalk and road were all near-identical warm greys).
// Each surface now carries two redundant cues so it stays legible for colour-blind
// users too: a distinct hue + lightness AND, for the plainest fills, a texture
// pattern (`pattern`, painted over the fill in the renderer). Parking always shows
// its stall striping and road its centreline/curbs, so those carry their own
// secondary cue; paving stays the neutral baseline. `weight` feeds a line hierarchy
// (property line / building heaviest, surface edges medium, internal striping
// hairline). Building carries a soft drop shadow in the renderer.
export const TYPE = {
  building: { fill: "#f3ece1", stroke: "#33302b", label: "Building", weight: 2, shadow: true },
  paving: { fill: "#d5d9de", stroke: "#8f99a3", label: "Paving / Drive", weight: 1.25 },
  parking: { fill: "#d6e5f2", stroke: "#7f9fbb", label: "Car Parking", weight: 1.25 },
  // B2671422 (owner 2026-12-18, constraint #73): trailer parking IS truck-court paving: the paving grey, no diagonal hatch,
  // on screen, on the Map and in print ("I actually want it to always be gray"). Was tan #e3d4b2 / #b09a6c + pattern "trailer".
  trailer: { fill: "#d5d9de", stroke: "#8f99a3", label: "Trailer Parking", weight: 1.25 },
  // B231 — cartographic water-body token (no wavy hatch). The fill is the EDGE tone of a
  // radial steel-teal gradient that deepens toward the center (`#2F6675`) in the renderer;
  // the outline is a constant-screen-pixel teal. `cartoWater` is the reusable style token so
  // future water/basin features inherit the same treatment. No orange — that's the Markup accent.
  pond: { fill: "#5B97A5", stroke: "#2C5D6B", label: "Detention Pond", weight: 2, cartoWater: true },
  sidewalk: { fill: "#f7f6f2", stroke: "#b4b1a6", label: "Sidewalk", weight: 1, pattern: "sidewalk" },
  landscape: { fill: "#bcd3a6", stroke: "#7f9a63", label: "Landscape", weight: 1, hatch: true },
  road: { fill: "#9eabb7", stroke: "#66737f", label: "Road", weight: 1.25 },
  /* Owner, 2026-11-24 — a road's RIGHT-OF-WAY: not an element you draw, but the ground band from the pavement edge out to the ROW line
   * (lib/roadRowBand.js), painted SOLID under every element so the street edge reads against the aerial, plus its dashed boundary line.
   * A row here so its colours are a standard like every other fill (Standards → Colors: Fill = the band, Line = the dashed boundary).
   * A pale grass-verge tone: clearly lighter than the road grey so the curb edge reads, cooler and paler than Landscape's sage (which
   * keeps its hatch), and not the near-white of Sidewalk. `notDrawn` — no element ever carries this type. */
  rightOfWay: { fill: "#e2e7d9", stroke: "#5d6a5f", label: "Right-of-way", weight: 1, notDrawn: true },
  // NEW-1 (2026-10-30) — a drive-in ramp is poured concrete: a plain concrete grey, lighter than paving so the wing walls (drawn in ink) read on it.
  driveInRamp: { fill: "#c8c9c6", stroke: "#6c7075", label: "Drive-in Ramp", weight: 1 },
};

/* Building panel v3 (NEW-4) — the "Docks & walls" strip. A piece is filled with its layer's PLAN colour (read from
 * `elStyle`, so the strip and the canvas always match — including a colour the user set), so the only literals the
 * strip owns are the ink each kind's icon is drawn in and the text/edge colours that stay legible on any of those
 * fills in BOTH themes (the fills are pale in light and dark alike, so the text is always dark). Declared once here
 * (this file is on the design-drift audit's drawing-surface list) so no component carries a raw hex. */
export const WALL_KIND_INK = { court: "#4f5964", trailer: "#76643c", buffer: "#4f6b38", sidewalk: "#77746b", parking: "#3f6a8c", road: "#2f3a45" };
/* Parking islands (owner, 2026-12-18: "edge of the island should be a grey curb") — the island's edge is a concrete curb, drawn in this
 * grey at true scale (a 6-inch curb), never in the landscape green. */
export const ISLAND_CURB = "#8e949a";
export const ISLAND_CURB_FT = 0.5;
/* Island trees (owner, 2026-12-18: "make the trees look more like trees") — the plan-view tree inks: canopy, its shade, its sunlit side, trunk. */
export const TREE_INK = { canopy: "#6e9a4c", shade: "#3f6229", trunk: "#5e4b32" };
export const WALL_PIECE_TEXT = "#1B1E26";
export const WALL_PIECE_EDGE = "#d9d7cf";      // the 1-px inset edge a near-white sidewalk piece needs to read as a piece

/* NEW-3 — ACCOUNT-level style defaults ("default for ALL projects").
 *
 * The precedence ladder, lowest to highest:
 *   built-in TYPE  <  account default (this user, every project)  <  project setting  <  per-object override
 *
 * It lives here as a module-level register rather than as an extra argument threaded through 14+
 * call sites, so EVERY consumer resolves style the same way — the canvas, the site-list thumbnail
 * (MapFinder), the KMZ export, the print sheet and the multi-select panel — and none of them can
 * drift from the others. It is a read-only fallback layer: it is never written into a site's
 * settings, so a project that hasn't overridden a value keeps following the account default when
 * that default later changes. `userPrefs.js` sets it once the signed-in profile loads.
 */
let ACCOUNT_STD = { parcelStyle: {}, typeStyles: {} };

export const setAccountStyleDefaults = (v) => {
  ACCOUNT_STD = { parcelStyle: { ...(v?.parcelStyle || {}) }, typeStyles: { ...(v?.typeStyles || {}) } };
};
export const getAccountStyleDefaults = () => ACCOUNT_STD;

/* NEW-2 — the PREVIEW layer: the Standards panel's uncommitted DRAFT.
 *
 * Standards edits are now a pending draft (nothing is stored until one of the three footer
 * buttons commits it), but a colour you are picking still has to be visible while you pick it.
 * So the draft rides here, ABOVE the project setting and BELOW a per-object override.
 *
 * The rule that keeps this honest: a draft changes what you SEE, never what gets STORED. Only
 * `typeStyle` reads it, because element type styles resolve at RENDER. `parcelDefaultStyle`
 * deliberately does NOT — it STAMPS a value into a new parcel, and an uncommitted value must
 * never be written into geometry.
 *
 * A `null` in the draft means "clear this override", so it deletes rather than overwrites — a
 * plain spread would have written `fill: null` and painted the element with nothing.
 */
let PREVIEW_STD = { typeStyles: {} };
export const setPreviewStyleDefaults = (v) => { PREVIEW_STD = { typeStyles: { ...(v?.typeStyles || {}) } }; };

/**
 * Where a given standard's current value comes from — what the Standards scope chips read.
 * @returns "project" (this plan overrides it) · "all" (an account default, every project) · "builtin"
 */
export const standardScope = (projectVal, accountVal) => {
  if (projectVal !== undefined && projectVal !== null) return "project";
  if (accountVal !== undefined && accountVal !== null) return "all";
  return "builtin";
};

// Resolved style for a type = built-in default, under the account default (NEW-3), under any
// project-level default (settings.typeStyles). An individual element may further override
// fill/stroke/fillOpacity on itself (the Bluebeam-style per-element Properties).
export const typeStyle = (type, settings) => {
  const over = {
    ...((ACCOUNT_STD.typeStyles || {})[type] || {}),
    ...((settings && settings.typeStyles && settings.typeStyles[type]) || {}),
  };
  // The uncommitted Standards draft sits on top; a null there CLEARS back to the built-in.
  const draft = (PREVIEW_STD.typeStyles || {})[type];
  if (draft) Object.entries(draft).forEach(([k, v]) => { if (v === null || v === undefined) delete over[k]; else over[k] = v; });
  return { ...TYPE[type], ...over };
};

/* A fill the person CHOSE (on the element, a project/account default, or an eyedropper match) must paint as exactly
 * that colour. The built-in textures (landscape hatch lines, trailer diagonals, sidewalk dots, the pond's radial
 * water gradient) are inked over / instead of the fill in fixed colours, so over a chosen fill they darken or replace
 * it and a colour matched to something else visibly stops matching (Michael, 2026-12-17, Goose Creek overlay match).
 * So a chosen fill is flat; the textures stay on the unchanged built-in colour. */
export const fillIsChosen = (type, fill) => {
  const d = TYPE[type] && TYPE[type].fill;
  return !!fill && !!d && String(fill).trim().toLowerCase() !== d.toLowerCase();
};

export const elStyle = (el, settings) => {
  const type = isParkAisle(el) ? "parking" : el.type;   // the drive aisle of a split parking field is parking-lot pavement
  const base = typeStyle(type, settings);
  const flat = fillIsChosen(type, el.fill ?? base.fill);
  return {
    label: base.label,
    fill: el.fill ?? base.fill,
    stroke: el.stroke ?? base.stroke,
    fillOpacity: el.fillOpacity ?? base.fillOpacity ?? 1,
    // NEW-8 — outline OPACITY and outline WIDTH (px) are real, per-element, standard-able props like
    // fillOpacity. `weight` (the width every outline draw already reads) now honours the element's own
    // `strokeWidth`, then the type default's, then the type's built-in weight, so every existing draw
    // site picks the override up without being touched. `strokeWidthSet` is the EXPLICIT value or null,
    // for the draws (a road's curb stroke) whose automatic width is zoom-derived and must stay so
    // until a width is actually set.
    strokeOpacity: el.strokeOpacity ?? base.strokeOpacity ?? 1,
    strokeWidth: el.strokeWidth ?? base.strokeWidth ?? base.weight ?? 1,
    strokeWidthSet: el.strokeWidth ?? base.strokeWidth ?? null,
    weight: el.strokeWidth ?? base.strokeWidth ?? base.weight ?? 1,
    shadow: !!base.shadow,
    hatch: !!base.hatch && !flat,
    cartoWater: !!base.cartoWater && !flat,
    pattern: flat ? null : (base.pattern || null),
  };
};

// Style keys stamped onto a freshly DRAWN / ADDED parcel from the user's Standards
// defaults (settings.parcelStyle). Only keys the user actually customized are returned,
// so an untouched default leaves the new parcel to the theme-aware built-in render
// fallbacks (no stroke → the theme's parcel color; no weight → 2; no dash → solid; no
// fill → unfilled). Fill is deliberately opt-in: fillOpacity rides along only when a fill
// color is set. A duplicated / merged / split parcel copies its SOURCE style and never
// calls this. Because these are stamped at creation (not resolved at render), changing a
// default only affects PARCELS DRAWN AFTERWARD — matching "Defaults for new elements".
export const parcelDefaultStyle = (settings) => {
  // NEW-3 — account default under the project's own default (see setAccountStyleDefaults).
  const ps = { ...(ACCOUNT_STD.parcelStyle || {}), ...((settings && settings.parcelStyle) || {}) };
  const out = {};
  if (ps.stroke) out.stroke = ps.stroke;
  if (ps.weight != null) out.weight = ps.weight;
  if (ps.dash && ps.dash !== "solid") out.dash = ps.dash;
  if (ps.fill) {
    out.fill = ps.fill;
    if (ps.fillOpacity != null) out.fillOpacity = ps.fillOpacity;
  }
  // NEW-1 — the SETBACK line's own colour / weight / style, stamped exactly like the boundary's.
  // A value equal to the render default is deliberately NOT stamped, so a parcel drawn with
  // untouched standards carries no setback keys at all and renders exactly as it always has.
  if (ps.sbStroke) out.sbStroke = ps.sbStroke;
  if (ps.sbWeight != null && ps.sbWeight !== SETBACK_LINE.weight) out.sbWeight = ps.sbWeight;
  if (ps.sbDash && ps.sbDash !== SETBACK_LINE.dash) out.sbDash = ps.sbDash;
  return out;
};

/* ---------------------------------------------------------------- the SETBACK line (NEW-1)
 *
 * The setback ring used to be hardcoded at the one place it was drawn — a fixed colour, a fixed
 * weight and a fixed "7 6" dash — while the parcel BOUNDARY beside it carried a full set of
 * standards. This is the one derivation both the ring and its dimension chip read, so the two
 * can never drift, and it is pure so the "existing plan renders byte-identically" guard is a
 * unit test rather than a screenshot.
 *
 * `dashed` is a fixed long dash in screen pixels (see `setbackDashArray`), the same at every ordinary weight.
 */
// 2026-12-17 thinner default (owner): 1.25 → 1, kept equal to LOOK_BUILTIN.setback.weightPx in parcelLook.js.
export const SETBACK_LINE = { weight: 1, dash: "dashed" };

const round3 = (n) => +n.toFixed(3);
/**
 * Line style name → SVG dash pattern, in SCREEN PIXELS.
 *
 * B2671417 (owner, 2026-12-17: "it ends up being short and thick instead of long and thin … different size
 * dashes with two parcels that are next to each other"): the dash LENGTH no longer shrinks with the line
 * weight. It used to be weight × 5.6, so a thinner line got shorter dashes and two neighbouring lots at
 * different weights dashed differently. Now a dash is a fixed long-and-thin length that only GROWS for a
 * heavy line (so a thick line never turns into a row of squares); every weight up to 2.4 px
 * draws the identical pattern.
 */
export const SETBACK_DASH = { dash: 12, gap: 6 };
const grow = (min, w, k) => round3(Math.max(min, w * k));
export const setbackDashArray = (dash, weight) => {
  const w = weight != null ? weight : SETBACK_LINE.weight;
  if (dash === "solid") return undefined;
  if (dash === "dotted") return `${round3(w)} ${grow(3, w, 2.4)}`;
  if (dash === "dashdot") return `${grow(10, w, 5.6)} ${grow(4, w, 3.2)} ${grow(1.5, w, 1)} ${grow(4, w, 3.2)}`;
  if (dash === "longdash") return `${grow(20, w, 11)} ${grow(7, w, 5)}`;
  return `${grow(SETBACK_DASH.dash, w, 5)} ${grow(SETBACK_DASH.gap, w, 2.5)}`; // "dashed" — the setback ring
};

/**
 * Resolved setback-line style for one parcel. `fallbackStroke` is the theme's setback colour
 * (PAL.setback), passed in because SVG attributes can't read a CSS var.
 * @returns { stroke, weight, dash, opacity } — `dash` is the ready-to-use strokeDasharray (undefined = solid)
 */
export const setbackLineStyle = (pc, fallbackStroke) => {
  const weight = pc && pc.sbWeight != null ? pc.sbWeight : SETBACK_LINE.weight;
  const dash = (pc && pc.sbDash) || SETBACK_LINE.dash;
  return { stroke: (pc && pc.sbStroke) || fallbackStroke, weight, dash: setbackDashArray(dash, weight), opacity: pc && pc.sbOpacity != null ? pc.sbOpacity : 1 };
};

/* ------------------------------------------------------------ the setback CHIP's ink (NEW-1)
 *
 * The dimension chip on the map is a WHITE PLATE with a border and numerals, and those two read
 * a FIXED INK that tracks NOTHING on the parcel — not the setback line's colour, not the
 * boundary's. That decoupling IS the feature (owner, 2026-07-30, on the amber parcel: "the
 * setback is orange, and then the chip showing that setback, the outline of the chip is orange,
 * and then the text is orange. I'd like that to all be … black.").
 *
 * It was re-coupled once already: the chip resolved `pc.sbStroke || ink`, which reads as black
 * only for as long as nobody has set a setback colour. The moment the line default moved
 * indigo → green (B1192) — or a user picks any colour of their own — the chip inherited it
 * again and the ink default was dead code on that parcel.
 *
 * So this takes **NO parcel**. The independence is structural, not a convention that survives
 * only while each future edit remembers it: there is no per-parcel value in scope here to
 * couple to. `ink` is the theme's chip-ink token (`PAL.chipInk`), passed in because an SVG
 * attribute cannot read a CSS var.
 *
 * @returns { plate, stroke, text } — plate fill, border colour, numeral colour
 */
export const setbackChipStyle = (ink) => ({ plate: "#fff", stroke: ink, text: ink });

// Coerce any CSS color we store into the #rrggbb form an <input type=color> needs.
export const toHex6 = (c) => {
  if (!c) return "#000000";
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  if (/^#[0-9a-f]{3}$/i.test(c)) return "#" + c.slice(1).split("").map((h) => h + h).join("");
  return c;
};

/* ⛔ SUPERSEDED 2026-09-19 (B1788912) — kept as HISTORY so a future session does not conclude the
 * type-band rule below is still live. It is not: read past this block for the current rule.
 *
 * Paint order used to be: ground surfaces first, structures last, so paving/road never covered a
 * building (a dock dog-ear is a building bump-out that sits ON the court).
 *   const Z_LAYER = { road: 0, paving: 1, sidewalk: 1, landscape: 1, pond: 2, parking: 3, trailer: 3, building: 5 };
 *
 * ⛔ THE TYPE-LAYER RULE WAS THE DEFAULT AND THE DEFAULT DID NOT MOVE. `bandForce` WAS THE
 * ONE EXPLICIT ESCAPE HATCH, AND IT WAS OPT-IN PER ELEMENT.
 *
 * Owner decision (2026-08-09), verbatim, answering the six `{ open: … }` cells B293072 parked:
 *   "for item one, paving over a building. I mean, I don't think that should be the default.
 *    But, like, if I try and force it and then I don't see why I shouldn't be able to do that."
 *
 * BOTH halves, and shipping either one alone was a wrong answer:
 *   (a) DEFAULT UNCHANGED. An element with no `bandForce` resolved to exactly the Z_LAYER value it
 *       always did, so a plan nobody had touched sorted byte-for-byte as before. Ordinary Arrange
 *       (arrange.js) reordered only WITHIN a band, so Bring to Front stopped at the band
 *       edge — crossing was never something an ordinary ordering command could do by accident.
 *   (b) FORCING WORKED. `bandForce: "front"` lifted THAT ONE element out of its type band into a
 *       band above every type band, where it drew over everything — including a building.
 *
 * ⛔ B548822 — AND THE MISSING MIRROR: `bandForce: "back"`, a band BELOW every type band
 * (including "road", the lowest). The owner's stack-picker report (Richfield, `smsdrvzr9gzx`) was the
 * case this closed: road `e1454053brxkkr` (z=65,536) sat geometrically inside pond `e1454052brxkkr`
 * (z=-1024) and could not be grabbed, because the TYPE-BAND rule — not the raw z — decided who won
 * the hit test, and `road → paving → pond → parking → building` put the pond over the road no
 * matter what either element's `z` said. Sending the pond to back did nothing, because ordinary
 * Arrange only reordered within a band and both were already as low in their OWN bands as they could
 * go. Before this there was a way to lift a buried element UP ("Force on top of everything") but no
 * way to push the element COVERING it back DOWN — the owner's exact words: *"a 'force on top'
 * affordance exists; there is no 'force underneath'."* `back` was that mirror, resolved by the same
 * `zOrder` function and reversible the same way.
 *
 * ⛔ THE MECHANISM WAS DELIBERATELY BORROWED, NOT INVENTED. It was `overlayOrder.js`'s reference-band
 * model (`aboveParcel`) and the markup / callout / measurement `behindEls` flag, in the one shape
 * all three already shared: a DEFAULT band, ONE (then two, symmetric) explicitly-chosen band on the
 * far side of the plan, and ordinary front/back ordering INSIDE whichever band the object was in.
 *
 * ⛔ WHY IT IS GONE, 2026-09-19 — owner decision reversing the quote above, in `## Owner product
 * constraints` entry 10 of the root `/CLAUDE.md`, verbatim: *"I mean I feel like whatever I draw
 * should be at the top so I can never lose anything when I draw it, I'm assuming that's how
 * bluebeam works"* — told plainly the consequence (a parking field drawn after a building paints
 * over the building; a road drawn last puts pavement over everything) and, verbatim: *"Selection
 * should lift and I'm good with bluebeams order with new items on top, you can disregard my
 * previous rule."* Elements now stack in CREATION ORDER (their own `z`, B671's per-element field,
 * now the PRIMARY key rather than a within-band tiebreak) — see `zOrder`/`byZ` below, current as of
 * B1788912. `bandForce` / `EL_BANDS` are retired: with no type bands, "force on top of everything"
 * IS ordinary Bring-to-Front over the whole drawing, and "force underneath" IS ordinary Send-to-Back
 * — both already reachable through `arrange.js` with no separate mechanism needed. Existing plans
 * RE-STACK the first time they open under the new rule (accepted consequence, stated to the owner):
 * an element's position is no longer decided by its type, so a plan's on-screen layering can change
 * on next open even though nothing on it was edited. A `bandForce` value a legacy plan still carries
 * is migrated on load (see `siteModel.js`) rather than read here — `zOrder` no longer looks at it.
 */

/* ⛔ NEW-1 (2026-11-05) — ONE OWNER-ORDERED EXCEPTION TO CREATION ORDER: TRAILER PARKING ALWAYS DRAWS ABOVE ROADS
 * (root /CLAUDE.md constraint 10, "EXCEPTION"). `zOrder`/`byZ` below are UNCHANGED and still return the stored z — the exception is
 * applied AFTER the sort, by `lib/trailerOverRoads.js` (`liftTrailersOverRoads` / `sortElsForPaint`), in the canvas's `elPaintItems`,
 * the thumbnail and the KMZ. Never write a changed z onto a saved element for it, and never widen it to another type pair. */
// Paint order = the element's own `z` (B671 — a monotonic creation-order key; Arrange/NEW-2's
// selection-lift adjust it, never anything else), with id as the final deterministic tiebreak for
// the rare exact tie (two elements sharing a z — legacy data, or a batch stamped in one commit that
// somehow collided). `zOrder` stays the one seam every band question in the planner already asks
// (the `byZ` render sort, `arrangeSel`'s peer set, `arrangePeers`, the element right-click menu) —
// there is no longer a band to resolve, but keeping the indirection means a future rule (if one is
// ever needed again) has exactly one place to land, not a rewrite of every call site.
export const zOrder = (el) => (el && Number.isFinite(el.z) ? el.z : 0);
export const byZ = (a, b) =>
  zOrder(a) - zOrder(b) ||
  (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0);

// Outline of an element in planner feet: polygon points, or the rect's four
// rotated corners.
export const elRingFeet = (el) => {
  const shaped = el && el.cfg && el.cfg.shape ? groundRing(el) : null;   // a car lot shaped by its points (lib/lotShape.js)
  if (shaped) return shaped;
  if (el.points) return el.points;
  if (el.w == null || el.h == null) return null;
  const r = ((el.rot || 0) * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const hw = el.w / 2, hh = el.h / 2;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([lx, ly]) => ({
    x: el.cx + lx * c - ly * s,
    y: el.cy + lx * s + ly * c,
  }));
};

/* ⛔ B834581 — A CENTRELINE ROAD'S TRUE OUTLINE IS ITS PAVEMENT STRIP, NOT ITS w/h BOUNDING BOX.
 * `elRingFeet` above has no notion of a road at all: a road stores its shape as `pts` (centreline
 * vertices) + `travelW` (pavement width), never `points`, so it falls to the w/h/rot branch — and
 * `w`/`h`/`cx`/`cy` on a road happen to be the BOUNDING BOX its vertices span, not a shape. Measured
 * against production (257 real road elements, read-only SELECT): a ~40 ft-wide, ~2,000 ft road was
 * being drawn as an 817x606 ft rectangle on average (worst case 4,974 ft long) — ~15x its true area.
 * The planner canvas itself never hits this: it has its own `roadStripRing` (SitePlanner.jsx,
 * `bufferPolyline(roadDenseCenterline(...), travelW + 2*curb)`), which is why roads look right
 * there and wrong everywhere that resolves an element's outline through this file instead. This
 * mirrors that exact formula (buffered centreline, curb defaulting to 0 when absent — matching the
 * KMZ export path this consolidates, B596) rather than SitePlanner's own junction-aware version
 * (`sharpAt`/`trim`), because every caller here (the map overview, KMZ) draws ONE element in
 * isolation with no junction graph to hand it — a road with no `pts` (2 of 257 in production, all
 * legacy straight roads) is untouched, since `elRingFeet`'s w/h/rot box IS its correct outline.
 * Every OTHER element type is byte-identical to `elRingFeet` — this only ever changes a road. */
export const elToRingFeet = (el) => {
  if (el && el.type === "road" && Array.isArray(el.pts) && el.pts.length >= 2) {
    const dense = roadCenterline(el.pts, el.vtx || [], {});
    if (dense && dense.length >= 2) {
      const width = Math.max(1, (+el.travelW || 0) + 2 * (+el.curb || 0));
      const ring = bufferPolyline(dense, width);
      if (ring && ring.length >= 3) return ring;
    }
  }
  return elRingFeet(el);
};
