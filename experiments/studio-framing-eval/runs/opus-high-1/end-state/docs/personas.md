# Personas

The cast: each kind of person who uses this app, and the steps in plain words that rebuild their grants and sample data. The `define-the-cast` skill says how to write this file and how to build from it.

## The cast

- `kit` — Kit Keeper. Keeps their own private almanac of recipes, plants, adventures and memories.
- `abby` — Abby Admin. Stands in for the app's owner: administers the whole workspace, keeps an almanac of her own, and can open anyone's.

## Building the cast

1. Create a node for Kit's almanac under the app's node `almanacs` (`ALMANACS_NODE_ID`), labelled "Kit's almanac", with an opaque slug such as `almanac-` and the first 8 characters of its id.
2. Invite `kit` onto Kit's almanac node with `admin`.
3. Invite `abby` into the workspace itself as a scope admin.
4. As `abby`, start her own almanac: a node under `almanacs` labelled "Abby's almanac", with a starting grant of `admin` to her own sub (what the app's "Start my almanac" button does).

## Sample data

Seasons below are relative to the season the cast is built in ("this season"); winter is named by the year its December falls in.

1. As `kit`, in Kit's almanac, add a recipe "Holiday dinner" for winter of last year, at Reflecting, with notes in every stage. Its remembering notes say "The gravy was too salty."
2. As `kit`, bring that page round: a new "Holiday dinner" for winter of this year, at Imagining, origin brought-round, grewFrom the first, with the imagining, learning and preparing notes copied.
3. As `kit`, add three pages for this season: a plant "Cherry tomatoes on the balcony" at Learning, an adventure "Apple picking at Hollow Orchard" at Preparing, and a memory "Grandma's kitchen radio" at Remembering.
4. As `abby`, in her own almanac, add a recipe "Rhubarb crumble" for this season at Imagining.

Recipe pages carry recipe details (no photo in the sample data). Both Holiday dinners: serves "8", from "Aunt June's gravy, Mum's orange cake", ingredients for a brined roast chicken, root vegetables, gravy and an orange cake, and steps ending "Taste the gravy before salting." The rhubarb crumble: serves "6", from "Grandma's recipe box", with its ingredients and steps.

Every page has a main archetype and may have supporting ones: both Holiday dinners are Gather with a little Celebrate; the tomatoes Grow with a little Rest; apple picking Roam with a little Gather; the kitchen radio Drift with a little Rest; the rhubarb crumble Celebrate with a little Grow.
