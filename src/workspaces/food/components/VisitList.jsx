/* VisitList — everywhere he's been. Sortable by rating, cost and date; filterable by name.
 * Pure presentational component: FoodApp resolves each visit's display name (from the
 * snapshot, from a manual pin, or "Unknown place") before handing rows in here.
 *
 * `query` is a CONTROLLED prop, not local state (owner, 2026-08-18: "ONE CONTROL. A search
 * box" — the same header SearchBox that searches the whole 34,000-place snapshot in Map view
 * doubles as this list's filter in List view; this component owns no text input of its own).
 *
 * ⛔ AMBIANCE (B634978, owner, 2026-08-19: "add an ambiance rating too... sortable by either, and both
 * visible on a row"). A second, independent column + sort, same shape as Rating's own. THE MAP
 * PIN STAYS KEYED TO FOOD ONLY — this file's Ambiance handling never touches pin colour, which
 * lives entirely in foodStore.js and never reads rating_ambiance.
 *
 * ⛔ ROW HIGHLIGHT (B634976, owner, 2026-08-19: "the selected row highlights too, and stays highlighted
 * while its panel is open"). `selectedKey` is the exact same string FoodMap.jsx uses to pick the
 * highlighted PIN and VisitPanel uses as its own key — computed once in FoodApp so all three
 * agree without re-deriving the identity logic three times.
 *
 * (RETIRED 2026-12-14: the "What was good" column — the field left the form 2026-10-11 and the column was "—" on every row; an old visit's saved text still shows in its own edit view.)
 * "What was good" (B634979) USED to get its own column here — each row showed THAT visit's own
 * value (never an aggregate; the panel's own accumulated summary is a separate concern, see
 * VisitPanel.jsx's LikedDishes) — same shape as the "Had" column beside it (NEW-1: that column used to be "What I had"; it now lists the dishes
 * rated at the visit and falls back to the old saved free text for visits logged before dishes were captured).
 *
 * ⛔ "WANT TO TRY" SHORTLIST (B669312, owner chat block, 2026-08-22). Flagged-but-unvisited places
 * appear as rows here too (FoodApp's `listRows` folds them in, `isWishlist: true`, every visit
 * field null) — a "Want to try" chip, same visual language as the sort row above, FILTERS to just
 * those rather than sorting (owner: "follow the existing chip pattern... do not invent a new
 * control style"). A per-row outlined pill next to the place name marks which rows are flagged,
 * same visual as the SearchBox badge for the identical reason (an outline reads as "not yet
 * visited," never competing with the rating pills' own fill colours).
 */
import { useMemo, useState } from "react";
import { manualPinKey } from "../lib/foodStore.js";
import { colorForRating, textColorForRating } from "../lib/ratingColor.js";
import { chipBox } from "../lib/chipStyle.js";
import { ToggleChip } from "../../../shared/ui/controls.jsx";
import { RADIUS } from "../../../shared/ui/radius.js";
import { FONT_SIZE } from "../../../shared/ui/designTokens.js";
import { FOOD_TYPE } from "../lib/foodType.js";
import { experienceKey, experienceMatches, factsLine, listOrder, statusOf, subline } from "../lib/experiences.js";
import { KindBadge } from "./ExperiencePanel.jsx";

const SORTS = {
  // A dateless visit's key is "" — the empty string, which string-compares BELOW every real
  // "YYYY-MM-DD" value, so with dir:-1 (most-recent-first) it sorts to the end rather than
  // landing at some arbitrary point or throwing on `new Date(null)` (owner, 2026-08-18: a
  // dateless visit "must render and sort sensibly ... rather than falling to [an unsorted mess]
  // or showing 'Invalid Date'" — this file never parses visited_on as a Date at all).
  date: { label: "Date", get: (v) => v.visited_on || "", dir: -1 },
  // rating/cost are Postgres `numeric` columns, which PostgREST returns as JSON STRINGS
  // ("7.5") — comparing those as strings breaks as soon as a two-digit value like "10.0"
  // exists ("10.0" < "9.5" lexically), so both are coerced through Number() here.
  rating: { label: "Rating", get: (v) => (v.rating == null ? -1 : Number(v.rating)), dir: -1 },
  ambiance: { label: "Ambiance", get: (v) => (v.rating_ambiance == null ? -1 : Number(v.rating_ambiance)), dir: -1 },
  name: { label: "Name", get: (v) => (v.placeName || "").toLowerCase(), dir: 1 },
};

// Same identity FoodApp/FoodMap/VisitPanel already use — a row's OWN key, for comparing against
// the shared `selectedKey` prop.
function rowKey(v) {
  return v.place_id ? `place:${v.place_id}` : manualPinKey(v.custom_name, v.custom_lat, v.custom_lon);
}

/* His experiences in the List view: every one, INCLUDING the ones he passed on (those are off the map, so this is where they are found). */
function ExperienceRows({ experiences, query, onSelect, selectedKey, hiddenIds = null, planName = null }) {
  const rows = listOrder(experiences.filter((e) => experienceMatches(query, e)));
  if (!rows.length) return <div style={{ color: "var(--text-tertiary)", ...FOOD_TYPE.body, padding: "24px 4px" }}>{experiences.length ? "No experiences match that search." : "No experiences yet. On the map, press Pin, tap the spot, and choose Experience."}</div>;
  return (
    <div data-testid="food-experience-list" style={{ overflowY: "auto", flex: 1, minHeight: 0 }}>
      {rows.map((e) => {
        const on = selectedKey === experienceKey(e.id);
        return (
          <button key={e.id} type="button" data-testid="food-experience-row" aria-pressed={on} onClick={() => onSelect?.(e)} style={{
            display: "flex", alignItems: "center", gap: 10, width: "100%", minHeight: 48, padding: "6px 8px", textAlign: "left", font: "inherit", cursor: "pointer",
            border: "none", borderTop: "1px solid var(--border-default)", color: "var(--text-primary)",
            background: on ? "color-mix(in srgb, var(--accent-experience) 12%, transparent)" : "transparent", boxShadow: on ? "inset 3px 0 0 var(--accent-experience)" : "none",
          }}>
            <KindBadge kind={e.kind} status={e.status} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: "block", ...FOOD_TYPE.body, fontWeight: 600, overflowWrap: "anywhere" }}>{e.name}</span>
              <span style={{ display: "block", ...FOOD_TYPE.caption, color: "var(--text-secondary)" }}>{[subline(e), factsLine(e)].filter(Boolean).join(" · ")}</span>
              {hiddenIds?.has(e.id) && <span data-testid="food-experience-row-hidden" style={{ display: "block", ...FOOD_TYPE.caption, color: "var(--text-secondary)", fontStyle: "italic" }}>Hidden on the map while you plan {planName}</span>}
            </span>
            <span style={{ flex: "none", ...FOOD_TYPE.caption, fontWeight: 700, color: e.status === "pass" ? "var(--text-secondary)" : "var(--accent-experience-text)" }}>{statusOf(e.status).label}</span>
          </button>
        );
      })}
    </div>
  );
}

export default function VisitList({ visits, query, onSelect, selectedKey, experiences = null, onSelectExperience, hiddenExperienceIds = null, planName = null }) {
  const [showing, setShowing] = useState("food"); // "food" | "experiences"
  const [sortKey, setSortKey] = useState("date");
  // "Want to try" shortlist filter (B669312) — same chip visual as the sort row, but a FILTER
  // toggle, not a sort: narrows the rows down to flagged-but-unvisited places rather than
  // reordering them. Rows carry `isWishlist` (set by FoodApp's listRows).
  const [shortlistOnly, setShortlistOnly] = useState(false);

  const rows = useMemo(() => {
    const q = (query || "").trim().toLowerCase();
    let filtered = q ? visits.filter((v) => (v.placeName || "").toLowerCase().includes(q)) : visits;
    if (shortlistOnly) filtered = filtered.filter((v) => v.isWishlist);
    const { get, dir } = SORTS[sortKey];
    return [...filtered].sort((a, b) => (get(a) < get(b) ? -1 : get(a) > get(b) ? 1 : 0) * dir);
  }, [visits, query, sortKey, shortlistOnly]);

  return (
    <div data-testid="food-visit-list" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", padding: "12px 16px", overflow: "hidden" }}>
      {experiences?.length > 0 && (
        <div style={{ display: "flex", gap: 4, marginBottom: 10 }}>
          <ToggleChip type="button" onClick={() => setShowing("food")} aria-pressed={showing === "food"} active={showing === "food"} accent="var(--accent-food)" onAccent="var(--on-accent-food)" data-testid="food-list-show-food">Restaurants</ToggleChip>
          <ToggleChip type="button" onClick={() => setShowing("experiences")} aria-pressed={showing === "experiences"} active={showing === "experiences"} accent="var(--accent-experience)" onAccent="var(--on-accent-experience)" data-testid="food-list-show-experiences">Experiences · {experiences.length}</ToggleChip>
        </div>
      )}
      {showing === "experiences" && experiences?.length > 0 ? (
        <ExperienceRows experiences={experiences} query={query} onSelect={onSelectExperience} selectedKey={selectedKey} hiddenIds={hiddenExperienceIds} planName={planName} />
      ) : (<>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 10 }}>
        <div style={{ display: "flex", gap: 4 }}>
          {Object.entries(SORTS).map(([key, s]) => (
            <ToggleChip
              key={key} type="button" onClick={() => setSortKey(key)}
              aria-pressed={sortKey === key} active={sortKey === key}
              accent="var(--accent-food)" onAccent="var(--on-accent-food)"
            >
              {s.label}
            </ToggleChip>
          ))}
        </div>
        <ToggleChip
          type="button" onClick={() => setShortlistOnly((s) => !s)} aria-pressed={shortlistOnly} active={shortlistOnly}
          accent="var(--accent-food)" onAccent="var(--on-accent-food)"
          data-testid="food-list-shortlist-filter"
        >
          Want to try
        </ToggleChip>
      </div>

      {rows.length === 0 ? (
        <div style={{ color: "var(--text-tertiary)", fontSize: 13, padding: "24px 4px" }}>
          {shortlistOnly ? "Nothing on your want-to-try list yet."
            : visits.length === 0 ? "Nothing logged yet — click a pin on the map to get started."
            : "No visits match that search."}
        </div>
      ) : (
        <div style={{ overflowY: "auto", flex: 1, minHeight: 0 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", ...FOOD_TYPE.label }}>{/* NEW-1 (2026-10-27): the ONE caps label (lib/foodType.js) */}
                <th style={{ padding: "4px 8px", fontWeight: 700 }}>Place</th>
                <th style={{ padding: "4px 8px", fontWeight: 700 }}>Rating</th>
                <th style={{ padding: "4px 8px", fontWeight: 700 }}>Ambiance</th>
                <th style={{ padding: "4px 8px", fontWeight: 700 }}>Date</th>
                <th style={{ padding: "4px 8px", fontWeight: 700 }}>Had</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((v) => {
                const isSelected = selectedKey != null && rowKey(v) === selectedKey;
                return (
                  <tr
                    key={v.id} onClick={() => onSelect?.(v)} data-testid="food-visit-row"
                    aria-selected={isSelected}
                    style={{
                      cursor: onSelect ? "pointer" : "default", borderTop: "1px solid var(--border-default)",
                      // A light tint + left accent stripe, never a solid fill — the rating/ambiance
                      // pills carry their OWN ramp colours (cream through deep red-brown) and a
                      // solid accent-food row background would fight them for legibility.
                      background: isSelected ? "color-mix(in srgb, var(--accent-food) 12%, transparent)" : "transparent",
                      boxShadow: isSelected ? "inset 3px 0 0 var(--accent-food)" : "none",
                    }}
                  >
                    <td style={{ padding: "7px 8px", color: "var(--text-primary)", fontWeight: 600 }}>
                      {v.placeName}
                      {v.isWishlist && (
                        <span data-chip="" style={{
                          ...chipBox(16, 5), marginLeft: 6, fontSize: FONT_SIZE.micro, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.03em",
                          color: "var(--accent-food)", background: "transparent", border: "1px solid var(--accent-food)",
                          borderRadius: RADIUS.pill,
                        }}>
                          Want to try
                        </span>
                      )}
                    </td>
                    <td style={{ padding: "7px 8px" }}>
                      {v.rating ? (
                        <span data-chip="" style={{
                          ...chipBox(20, 6), borderRadius: RADIUS.sm, fontWeight: 700,
                          background: colorForRating(v.rating), color: textColorForRating(v.rating),
                        }}>
                          {/* Number(): rating is a Postgres numeric(4,2) column, so PostgREST's raw
                           * string is always 2-decimal-padded ("9.00", "8.50") — the numeric cast
                           * strips that padding back to natural precision ("9", "8.5"), same as
                           * VisitPanel.jsx's Chip does for this exact reason. */}
                          {Number(v.rating)}/10
                        </span>
                      ) : (
                        <span style={{ color: "var(--text-tertiary)" }}>—</span>
                      )}
                    </td>
                    <td style={{ padding: "7px 8px" }}>
                      {v.rating_ambiance ? (
                        <span data-chip="" style={{
                          ...chipBox(20, 6), borderRadius: RADIUS.sm, fontWeight: 700,
                          background: colorForRating(v.rating_ambiance), color: textColorForRating(v.rating_ambiance),
                        }}>
                          {Number(v.rating_ambiance)}/10
                        </span>
                      ) : (
                        <span style={{ color: "var(--text-tertiary)" }}>—</span>
                      )}
                    </td>
                    <td style={{ padding: "7px 8px", color: "var(--text-secondary)" }}>{v.visited_on || "—"}</td>
                    <td style={{ padding: "7px 8px", color: "var(--text-secondary)" }}>{v.dishNames || v.what_i_had || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      </>)}
    </div>
  );
}
