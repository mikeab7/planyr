# Constraint 89: the project dropdown is one flat list and the company is a one-line row (2026-12-29)

Owner (2026-12-23): **"I don't know that we should have Hillwood shown the way it is … it shouldn't be so much vertically, you know?
And then like where it just introduces margins below … it's just not an efficient use of space."** He picked option A of three
(options page "Project dropdown options").

What is built (`src/shared/ui/ProjectBreadcrumb.jsx`):

- One raised surface with hairlines between rows. No gray gutter, no separate search / company / list / New project cards.
- The company (Hillwood) is the first row of the list, the same height as a project: small icon, name, a "Company" tag (or "Current").
  It scrolls with the list, hides when a search does not match it, and still opens the company side (`onSelectOrg`).
- New project and Recently deleted share one footer line that is always in view.
- Rows are tighter for a mouse only; on touch they keep their old height.
- In a short window like his, 8 projects show before scrolling instead of 4.

NOT chosen: B (company, search and New together on the top line), C (company in the bottom line).

Tests: `test/projectSwitcherChrome.test.js`, `test/projectSwitcherModel.test.js`, `ui-audit/verify-project-switcher-cards.mjs`.
