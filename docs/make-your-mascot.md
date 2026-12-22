# Make your own interviewer mascot

The interviewer is a cartoon face in three 3×3 sprite sheets, cut and animated by CSS: it turns its head, reacts, lip-syncs and "thinks". The Khutwa101 mascot (mini Hisham) is the owner's likeness and is **not** covered by the open licences (see `TRADEMARKS.md`). Make your own and drop it in.

## The three sheets

Each is a 3×3 grid of square cells (360 px or larger), with the same head size and position in every cell, saved as WebP with a transparent background.

| File (in `interview-prep/mascot/`) | Cells, left to right and top to bottom |
|---|---|
| `hisham-directions.webp` | looking up-left, up, up-right; left, **neutral (centre)**, right; down-left, down, down-right |
| `hisham-reactions.webp` | blink, heart, sparkle; surprised, wink, bashful; sleepy, dizzy, delighted (see `RE` in `app.js`) |
| `hisham-interview.webp` | talk-a, talk-b, listen; think, impressed, hmm; encourage, concern, proud (see `EX` in `app.js`) |

Keep the file names (or change them in `app.js`). If the interview sheet is missing, the app falls back to the reactions sheet.

## Draw them with a local image model

1. **Draw one neutral face first:** facing the viewer, on a plain bright green background, with simple flat colours and thick outlines. Thick outlines survive being shrunk to an 80 px circle.
2. **Edit, don't regenerate:** use an image-edit model (for example Qwen-Image-Edit in Draw Things or ComfyUI) to make every other cell from that neutral face. A good prompt:
   > Edit this cartoon avatar. Keep exactly the same person and drawing: same art style, outlines, colours, hair, clothes, same size and position, facing the viewer, plain bright green background. Change only the facial expression: *(the expression)*.
3. **Clean up:** key out the green, line the heads up with the neutral face (same eye line and scale), and pack the nine cells into a 3×3 grid. `tools/mascot_sheet.py` does this whole pipeline for one sheet. Read its header, and point it at your neutral face and your model.
4. **Check it:** check it small. Each cell is shown at about 80–140 px, so an expression that only reads at full size will not work.

Run one image model at a time, and close it before you record a voice.

## Or draw them by hand

Any drawing app works: nine cells on one canvas, on a transparent background, exported as WebP.
