# Owner product constraint #67

67. **(2026-12-15) A meeting-calendar task lands on the next meeting on or after its predecessor finishes; the agenda FILING DEADLINE never moves it.**

Michael, 2026-12-15, after shortening a task on his real schedule (SPH drafting easements, 23 days down to 15 and 10) and the CCID3 board meeting would not come back to the earlier meeting: "the meeting is equating its predecessor to the agenda getting set, and that's not necessarily true. So I think we need to remove that link."

- `nextEligibleMeeting` (`engine/meetings.js`) returns the first meeting of the calendar on or after the predecessor-derived ready date (strictly after `afterDate` for a second reading). The deadline is returned for DISPLAY only (the row's hover note, the float/yellow warning).
- A pinned meeting date is flagged infeasible only when it is off the calendar or the predecessor finishes AFTER it; a closed filing agenda is never a conflict. Notice wording no longer says "agenda closed".
- `sameDayFilingAllowed`, `agendaLead` and the deadline rows (`deadlineForTaskId`) stay as data; the deadline row still sits on the meeting's deadline date.
- The "double-counted wait" warning (`meetingDoubleLagFlag`) is no longer shown: a link lag no longer stacks on the filing lead, so it has no premise. The pure helper remains.
- Lengthen AND shorten both move the meeting (no ratchet); stored dates are still never revisited on load.

Guard: `test/schedulerEngine.test.js` (B815/B816 blocks, "shorten ↔ lengthen").
