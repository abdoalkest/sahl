# The demo catalog

Before real providers join, the site cannot be empty. A visitor who opens the
offers page and finds nothing does not come back, and a reviewer cannot tell a
broken page from an unpopulated one. So the production database carries a demo
catalog: shops, rides, flats and study spots that are content, not fixtures.

## What is in it

- **8 shops** in Tanta — three kitchens (koshary, grills, feteer) and five
  cafes (two coffee places, a juice bar, a sweets shop, a book cafe), each with
  a verified badge, opening hours, tables, and 13 approved offers between them.
  Seven of the offers carry a discount code, so the cafe-code flow has
  something real to show.
- **8 rides** over the next ten days from three verified drivers with verified
  cars, priced 25–95 EGP.
- **5 flats** around the university from three property owners, 1,400–3,800
  EGP a month, furnished and unfurnished.
- **6 study spots**: two libraries, two quiet cafes, a coworking room and a
  study hall, with the student discount shown.

Every row hangs off an account that exists for real (`@sahl.eg` owners, the
admin, and two demo drivers), never off a throwaway `@example` account. The
pictures are the WebP files that already ship with the web app under
`apps/web/public/img/`, so nothing is fetched from anywhere.

## How to put it back

The seeder is idempotent: every row is an upsert on a stable slug or id, so a
second run changes nothing.

```bash
DATABASE_URL="<the database you mean>" node scripts/seed-demo-catalog.mjs
```

Run it against the `test` branch when you want the catalog in a test
environment, and against production only when production is genuinely empty.
It never deletes anything.

## How it comes down

When real providers sign up, this catalog is removed, not hidden:

1. Delete the offers, rides, flats and study spots whose ids start with `demo-`
   (or whose slug is one of the ones listed above).
2. Delete the two demo driver accounts (`driver.tanta@sahl.eg`,
   `driver.gharbia@sahl.eg`) once no ride references them.
3. Leave the real accounts and anything a real provider has created alone.

The rows are marked so this is a mechanical job: `demo-` on every id the seeder
writes, and a fixed slug for every shop and study spot.
