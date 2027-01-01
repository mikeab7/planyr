# Constraint 92: experiences on the Food map are square symbol pins with a wide photo card (2027-01-01)

(Number 91 is taken by the road-entrance rule held in PR 3329.)

Owner, 2027-01-01, shown four options for adding trips, Jeep trails, hikes and bike rides to the Food map: **"Okay, maybe C, but for the photo card at the bottom, it
should maybe be like a bigger photo that takes up the whole phone screen, like width-wise. So not all vertically, because I don't want it to like become too massive, but
where I can like scroll through the photos."** Then: **"go ahead and ship it, but really think through it."** Option C was symbol pins beside the round food dots, with
a photo card. No further mockup round was asked for.

What is built (these are the binding parts):

- **Pins.** A restaurant is a round dot; an experience is a violet rounded SQUARE with a symbol for its kind (trip, hike, Jeep, bike, water, sight, other). White with a
  violet symbol = an idea; filled violet = going; filled with a green tick = been. "Pass" takes it off the map; it stays in the List view. Never a round experience pin,
  never the food red.
- **The card.** On an upright phone it is the bottom sheet opened at its LOW stop: one picture as wide as the screen and about half as tall as it is wide (capped at a
  share of the screen height, `experiences.photoHeight`), with the name under it. The map keeps about half the screen. Pull up for the rest; pull down or the X puts it away.
  Sideways it docks right (constraint #17); on a computer it is the restaurant card's right-hand rail.
- **"Scroll through the photos" is BOTH, kept apart.** A sideways swipe on the picture = that place's own pictures (dots, a counter, caption and credit on the picture;
  arrows for a mouse). The two arrows beside the name = the previous / next PLACE, nearest first from the one opened, and the map follows. The owner's words could mean
  either; this split was Claude's call and is the first thing to revisit if he says it reads wrong.
- **Photo upload exists for experiences only.** It reverses the Food module's old "no photo upload" scope for this one feature (he was told every option did). Pictures
  are shrunk in the browser, stored in the PRIVATE bucket `food-experience-photos` under the person's own folder and shown through short-lived signed links. A photo's
  credit is shown on the picture and is never dropped (the imported trip pictures are Wikimedia Commons files whose licences require it).
- **Owner-only.** `food_experiences` and `food_experience_photos` carry the same own-row RLS as `food_visits`; no sharing of any kind.
- **Show / hide lives in the Lists menu** ("Show on the map": Restaurants, Experiences), never a second button on the map. Search filters both kinds; the card steps
  aside for the search bar exactly like the restaurant card.

Not built, said plainly to the owner: experiences as members of the named restaurant lists.

Code: `src/workspaces/food/lib/experiences.js` (rules), `experienceStore.js`, `experiencePins.js`, `useExperiences.js`, `components/ExperiencePanel.jsx`,
`db/food_experiences.sql`. Guards: `test/foodExperiences.test.js`, `ui-audit/verify-food-experiences.mjs`.
