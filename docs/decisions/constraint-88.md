# Constraint 88: the site boundary in a Google Earth file is always bright yellow and thick (2026-12-22)

Owner: **"when we export to KMZ, we should like the boundary should be like default to like a bright color, like either a green or a
yellow, whichever one makes sense, and thicker so that it's visible when you're looking at, you know, a lot of acreage. Because like
we're normally looking at a site that's anywhere between 50 to 300 acres."** It was a near-black thin line.

What is built (`src/shared/kml/siteBoundaryStyle.js`, `site-planner/lib/siteOutline.js`):

- **Yellow, not green** (he left the pick to us). Exported files were drawn over real aerials of forest, pasture and built-up Houston at
  50, 100 and 300 acres. Both show; yellow has the stronger light-dark contrast in every one of them, and green is the colour of trees,
  fields and our own landscape areas.
- The outside of the whole site is ONE heavy line. The lines between lots are the same yellow but light. Lots across a road get an
  outline each; an out-parcel in the middle is outlined too.
- **A boundary colour or weight picked on the plan is NOT carried into the file** (it never was). Nearly every one in use is navy or
  black, picked for the plan and the printed sheet, and those vanish on satellite imagery. Our call, told to him with the result.
- Both exports: the Site Planner's File menu (flat and 3D) and the Map's right-click "Export KMZ" on a record. A record's own colour
  stays in its light tint and its pin.
- The heavy line is a KML line, not the polygon's edge: lines draw over filled shapes, and some viewers ignore a polygon edge's width.
  The lot polygons stay, so Google Earth can still measure them. Importing our own file back skips the line.
- The plan on screen and the PDF are unchanged (`parcelLook.js`).

Tests: `test/kmzSiteBoundary.test.js`, e2e **file-menu-kmz**.
