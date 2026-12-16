# Owner product constraint #70

70. **(2026-12-16) Parking islands are MANUAL ONLY: a dropdown in the car-parking Properties panel, None by default, and nothing is ever placed automatically from a city's rule.**

Michael, 2026-12-16, after asking for Baytown's light-industrial standard for the Goose Creek field: "I don't want you to do anything automatically based on the city's rule. I want you to just develop the tool that's in the properties tab. Like literally, it just needs to be … an input box or two, different types, whatever it may be. And it should be a drop down, right? Because we're not always going to need parking islands. So I don't want anything automatically happening. I want to be able to give the input, and then I want within the chat you just to tell me what the criteria is for Baytown."

- One setting per field, `el.cfg.islands = { kind, value, ends, width? }`; absent = no islands. No plan-wide default, no Standards value, no jurisdiction lookup; "Set as standard" never copies it (`lib/parkingIslands.js`).
- Panel (layout B, "Pick the kind"): Islands ▾ None · Stalls between islands · Islands per row · % of lot as islands; ONE box whose label and unit follow the kind; "Island at each row end"; a readout (islands · SF · % of lot) so the owner checks a code himself.
- Islands are part of the stall layout (`carStalls`), so the drawing, the Stalls count, Yield, the paved area, the PDF and road trims (constraint #63) read one answer. Every row gets islands in the same columns.

Guards: `test/parkingIslands.test.js`, `e2e/parking-islands.spec.js`.
