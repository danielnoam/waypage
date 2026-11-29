---
name: preview
description: Show a Waypage change as pictures or a short video (Preview = images, not a build) with tools/preview.js - the demo library at phone width in Paper and Night, Hebrew, desktop or MP4 when asked. Use when asked for a Preview, a mockup, screenshots or a recording of a screen.
---

# Preview

A Preview is pictures (or an MP4) of the change, never a test build: no
label, no PR needed. `tools/preview.js` starts `server.js`, fills a
library with the README's demo clips (tools/shots.js) and shoots.

1. **Write the scene**, a small file in your scratch folder (never in
   the repo), that gets from the library to the screen:

   ```js
   module.exports = async (p, { phone, theme, lang, home, openClip, until, pick }) => {
     await home(p);                              // the library, in this theme
     await openClip(p, "lighthouses");           // a demo clip, reader bar shown
     await p.evaluate(() => toggleSheet("reading"));
     await p.locator("#readingSheet:not([hidden])").waitFor();
     // return { x, y, width, height } to crop; nothing for the whole screen
   };
   ```

   A README section's own setup works as a scene by name: `library`,
   `sidebar`, `collections`, `saving`, `reader`, `look`, `skim`,
   `narrate`, `night`, `highlights`, `feeds`, `newsletters`, `discover`,
   `stats`, `sync`, `settings`, `notes`, `pdf`. Demo clips:
   oceanic-tracks, lighthouses, bread, bookbinding, night-trains, tides,
   urban-foxes, maps, and the collection "The Cartographer's Daughter"
   (daughter-1..4).
2. **Shoot**: `node tools/preview.js <topic> <scene.js>`, Paper and
   Night at phone width by default. Add `--he` (Hebrew, right to left),
   `--desktop` (1280 px), `--side` (a phone on its side), `--themes
   paper,sepia,night`, `--video` (MP4 of the scene, needs ffmpeg). In a
   Claude project they land in
   `/mnt/project-files/waypage/mockups/<topic>/`, else `previews/<topic>/`
   (`--out` to choose).
3. **Look at every picture before sending it.** A page error fails the
   run; fix it, don't send it. Compare against DESIGN.md (the
   `waypage-design` skill).
4. **Send** the files attached, with a line each on what it shows. A
   before/after pair: shoot `main` first into `<topic>/before`
   (`--out`), then the branch.
