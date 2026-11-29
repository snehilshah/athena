# Brief: an original "sculpted figurine" chess piece set for Athena

You are drawing the chess pieces for **Athena**, a local chess-learning web app in this repo, as SVG files.
The attached image is a **style reference only** (a chess.com themed set). Read all of this before drawing.

## 1. What we want

A **sculpted, painted figurine** look, like small resin or clay miniatures:
- rounded, chunky shapes with real volume
- soft light from the **top-left**, a gentle highlight on the curved parts, darker underneath
- a slightly darker base ring where each piece stands
- **no black ink outlines and no hatching or sketch lines**: the edges come from shading and from the darkest
  tone of the piece's own colour
- calm and premium, not cartoonish or noisy

What we take from the reference: the soft sculpted shading, the chunky proportions (pieces fill most of the
square), the two clear side colours, and how readable the pieces are on both light and dark squares.

## 2. What we do NOT want (important)

- **Don't copy the reference's characters or designs.** No flamingo or dolphin knights, race-car rooks,
  gas-mask kings, plant queens, etc. That artwork belongs to chess.com, and this project is GPL-3.0
  open source, so **everything must be your own original drawing**.
- Don't trace or auto-vectorise a raster image. A previous attempt did this, giving flat colour patches,
  thin pieces and ink lines. You can see it in `gruvbox-chess-batch-1-svg.zip` in the repo root, as an
  example of what **not** to do.
- No pink or purple palette: use the colours in section 4.

## 3. Shapes

- Use the **classic Staunton silhouettes** so every piece is recognisable at a glance, even at 40 px:
  - king: cross on top
  - queen: pointed crown
  - rook: battlements
  - bishop: mitre with a slit
  - knight: horse head **facing left**
  - pawn: round head on a collar
- Pieces must be told apart **by their outline alone**.
- Chunky proportions: wide bases (about 75–80% of the square width), solid bodies. The queen and king should
  look as heavy as the rook.
- A small original "character" touch is welcome (e.g. a carved mane on the knight, a gem on the crown),
  as long as the outline stays classic.

## 4. Colours (Gruvbox, to match the app)

White side (warm cream, carved ivory):
- body `#FBF1C7`
- mid shade `#EBDBB2`
- deep shade `#BDAE93`
- darkest edge tone `#7C6F64`
- highlight `#FFFFFF` (small and soft)

Black side (warm charcoal, carved ebony):
- body `#504945`
- mid shade `#3C3836`
- deep shade `#282828`
- darkest edge tone `#1D2021`
- **rim light** `#A89984` on the lit (top-left) edges, so black pieces stay visible on dark squares

Both sides must read clearly on every board the app offers. Light / dark squares:

| Board | Light theme | Dark theme |
|---|---|---|
| Wood | `#EBDBB2` / `#B5936A` | `#D4BE98` / `#8F7458` |
| Aqua | `#F2E5BC` / `#6F9A92` | `#D9C9A3` / `#5B8079` |
| Olive | `#EBDBB2` / `#8F9A5B` | `#D4BE98` / `#75804A` |
| Slate | `#E5DDCB` / `#7C8A99` | `#CFC6B2` / `#66727F` |

The dark squares also have a soft, darker brushed texture.

## 5. Files and technical rules

- 12 files, exactly these names:
  `wK.svg wQ.svg wR.svg wB.svg wN.svg wP.svg bK.svg bQ.svg bR.svg bB.svg bN.svg bP.svg`
  (w = white, b = black; K Q R B N P = king, queen, rook, bishop, knight, pawn)
- Put them in **`frontend/src/assets/pieces/figurine/`**. The app picks up a set automatically once all
  12 files are there. In the app: sidebar → **Board** → Pieces → "figurine".
- Each file: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">`, transparent background.
- Vector paths with `linearGradient` / `radialGradient` only:
  - no embedded images, no `<text>`, no `<script>`, no external references
  - no `filter` blur or drop shadows (the app adds its own)
  - gradient `id`s must be **unique per file** (prefix them, e.g. `wK-body`), because pieces sit on the
    same page
- Same baseline for all pieces: the base sits about 10% above the bottom edge (6% looked too low), centred horizontally.
- Heights (share of the 100-unit square):

  | Piece | Height |
  |---|---|
  | Pawn | ~58% |
  | Knight / Bishop | ~78% |
  | Rook | ~74% |
  | Queen | ~88% |
  | King | ~92% |

- Under ~20 KB per file. Must look sharp at 40 px **and** at 100 px.
- The white and black versions of a piece share the same shape; only the colours change.

## 6. How to check your work

1. Make `docs/pieces-preview.html`: an 8×8 board using the square colours above (try at least Wood and
   Aqua, light and dark theme), with the starting position drawn from your SVGs at 96 px squares. Add one
   row of all 12 pieces at 40 px.
2. Open it in a browser and check:
   - every piece is recognisable at 40 px
   - black pieces are visible on dark squares
   - white pieces are visible on light squares
   - all pieces stand on the same line
3. Then try them in the app: run `./athena serve` and open http://127.0.0.1:8765, then sidebar → Board →
   Pieces.

## 7. Ground rules for working in this repo

- Only add files under `frontend/src/assets/pieces/figurine/` and `docs/`. Don't change app code.
- **Don't commit or push.** The owner's other assistant manages git.
- Add `frontend/src/assets/pieces/figurine/LICENSE.md` with one line: the artwork is original and released
  under GPL-3.0-or-later as part of Athena.
- If anything here is unclear, or you want to propose a different theme or character touch, **ask the
  user before drawing all 12**. Showing one piece (e.g. the white and black knight) first is welcome.
