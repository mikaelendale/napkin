# Hero samples

The three doodles behind "Try a sample": `cat`, `robot`, `heart`.

To use a real photo, drop it in here with the same name (`cat.jpg`, `robot.png`, `heart.jpeg`; png, jpg, jpeg or webp) and delete the old file. Then save a fresh run for it, so the sample still works if Gemini fails on stage:

```sh
pnpm exec tsx --env-file=.env.local samples/hero/make-runs.ts cat   # or: robot heart, or nothing for all three
```

A saved run is only used when its photo matches the file on disk, so a stale run is ignored instead of putting boxes in the wrong places.
