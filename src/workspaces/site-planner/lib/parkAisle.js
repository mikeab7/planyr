/* Is this `paving` rect the DRIVE AISLE of a split car parking field? ("Split rows/aisles" and the "+" row ladder stamp `sideParkPiece` on every piece.)
 * An aisle is parking-lot pavement, so everything that colours an element (planStyle.elStyle: the canvas, the Map, thumbnails, KMZ, the panel) gives it the car
 * parking colours, like the aisle of a field that was never split (owner 2026-12-22). A leaf with no imports so planStyle can read it. */
const OTHER_ROLE = ["truckCourt", "forCourt", "forTrailer", "wallCourt", "dogEar", "oppSide", "sidewalkSide"];
export const isParkAisle = (el) => !!el && el.type === "paving" && !el.points && Number.isFinite(el.sideParkPiece) && !OTHER_ROLE.some((k) => el[k]);
