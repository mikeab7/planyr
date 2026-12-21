# Owner product constraint #66

66. **(2026-12-14) There is ONE project menu, identical on every door.**

Michael, 2026-12-14, after being shown two different menus for the same project (the Map's right-click had Status, Deal dates and Share with team; the header's project switcher menu in every other module had only Pin, Rename and Delete, and Delete there carried a notes warning): "Let's implement make them one full menu identical everywhere, and then share with team. HIP Houston doesn't need a -- share, right? And then I don't know why rename has 3 dots after it. And then delete project, warns about notes filed here. I don't know why the warns about notes was filed there thing is even there."

Chosen: option A (board 1 of the comparison page). One row list, one renderer:
- Rows, in order: Status (5) · Deal dates · Share with team (owner only) · Pin to top / Unpin · Rename · Duplicate (only where a real PROJECT duplicate exists) · Delete project.
- **Correction 2026-12-15 (live check V2671322, build 19b02b1):** the original text said "today Schedule's". That was wrong: the Schedule header's project switcher is an uncontrolled SITE project switcher (Scheduler.jsx passes no `projects=`), nobody passes `onDuplicateProject` to AppHeader, so `canDuplicate` is false on every door and Duplicate shows nowhere. A schedule's own Duplicate (`planar:nav-duplicate`) lives in the Schedule's schedules list, which is a different list. Building a real project-level Duplicate is a new feature, not a fix.
- No "..." after Rename, Deal dates or Delete project. A team row shows just the team's name, a check when the project is shared with it; no "Share" tag.
- Both doors (Map Sites list and marker/boundary right-click; header project switcher in Site, Schedule, Notes, Review, Library, Spreadsheet) mount `src/shared/ui/ProjectMenu.jsx`; the rows come from `projectMenuModel.js`. Status and deal dates are written by `projectMetaWrite.js` (the same writer the Site workspace uses), sharing is worded by `shareResultText.js`, and a pin is one list written by `togglePinnedIds` (a pin stored under a plan id and one under the project's group id are the same pin).
- Delete is one confirmation everywhere (the shared Dialog, focus on Cancel). The "N notes are filed here" line stays, only when the project has notes, behind `DELETE_CONFIRM_SHOWS_NOTES_LINE`; the owner's answer to that open question flips one constant.
- The plan menu (constraint #52) is a different menu and is untouched.

Guard: `test/projectMenuModel.test.js`.
