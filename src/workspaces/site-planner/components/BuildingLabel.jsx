import { NUM_FONT, TABULAR_NUMS } from "../../../shared/theme/typography.js";
import { haloEm } from "../lib/labelHalo.js";
import { LINE_GAP, NAME_WEIGHT, FACT_WEIGHT, LETTER_SPACING, rowsHeight, leaderEnd } from "../lib/buildingLabel.js";

/** One building's label: the capitals name over its smaller facts, centred on (x, y), each line edged by `paint`
 * (lib/buildingLabel.js). `lines` is what the shared layout engine kept; `leader` is the building's centre when the label
 * sits outside it. Drawn the same on screen and on the PDF/PNG sheet. */
export default function BuildingLabel({ rows, lines, x, y, rot, leader, paint, k, lock }) {
  const shown = rows.filter((r) => lines.includes(r.t));
  const h = rowsHeight(shown);
  const end = leader && leaderEnd({ x, y, w: Math.max(...shown.map((r) => r.w)), h, leader, gap: 3 * k });
  let top = y - h / 2;
  return (
    <>
      {leader && (
        <line x1={leader.x} y1={leader.y} x2={end.x} y2={end.y}
          stroke={paint.ink} strokeWidth={k} opacity={0.9} />
      )}
      {lock && lock(x, y - h / 2)}
      <g transform={rot ? `rotate(${rot} ${x} ${y})` : undefined}>
        {shown.map((r) => {
          const base = top + r.fs;
          top += r.fs * LINE_GAP;
          const haloW = r.fs * paint.haloK;
          return (
            <text key={r.t} x={x} y={base} textAnchor="middle" fontFamily={NUM_FONT} fontSize={r.fs} fontVariantNumeric={TABULAR_NUMS}
              fill={paint.ink} stroke={paint.halo} strokeOpacity={paint.haloOpacity} strokeWidth={haloW} strokeLinejoin="round" paintOrder="stroke"
              data-label-line={r.kind} data-halo-em={haloEm(true, haloW, r.fs)}
              style={{ fontWeight: r.kind === "name" ? NAME_WEIGHT : FACT_WEIGHT, letterSpacing: `${LETTER_SPACING}em` }}>{r.t}</text>
          );
        })}
      </g>
    </>
  );
}
