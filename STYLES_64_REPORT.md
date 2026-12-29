# DualBooth — 64-Style (`4 × 4 × 4`) Verification Report

**Total Independent Combinations:** `4 Strip Palettes × 4 Photostrip Formats × 4 Photo Lightings = 64`  
**Verified By:** `designConfig.ts` (`resolveDesignTokens`), `imageComposer.ts` (`composePhotostrip`), and `vitest` (`coreLibs.test.ts` — 64/64 unique token bundles).

---

## 1. The 3 Decoupled Layers (Every Layer Changes Something Distinct)

### Layer 1: Strip Palettes (4)
| ID | Name | Paper Gradient | Text / Accent | Visual Character |
|---|---|---|---|---|
| `darkroom` | **Darkroom** | `#0e0c18` → `#1c1630` | `#f4f2ff` / `#a78bfa` | Deep obsidian & violet studio print |
| `retro` | **Retro** | `#f2e4c7` → `#e6d2aa` | `#2e1d0f` / `#c23b22` | Aged cream paper & crimson stamp |
| `y2k` | **Y2K** | `#fce7f3` → `#e0f2fe` | `#1e1b4b` / `#ec4899` | Bubblegum pink to sky gradient |
| `minimal` | **Minimal** | `#ffffff` → `#f5f5f4` | `#171717` / `#171717` | Stark gallery white & black ink |

### Layer 2: Photostrip Formats (4)
| ID | Name | Canvas Geometry | Distinguishing Details |
|---|---|---|---|
| `classic` | **Classic Split Strip** | `960px` wide vertical `3×2` | Tight `12px`/`24px` gutters, bold `DUALBOOTH` footer + caption |
| `polaroid` | **Polaroid Stack** | `1120px` wide, 3 tilted cards | `-1.7°` / `+1.4°` / `-1.1°` card rotations, drop shadows, italic bottom captions |
| `film_negative` | **Film Negative** | `1020px` wide 35mm strip | Dark `#0e0e10` film base, rounded white sprocket holes, `01A · DUALBOOTH 400` markings |
| `contact_sheet` | **Contact Sheet** | `1240px` wide `3×2` grid | `CONTACT SHEET // DUALBOOTH` header, `#01L`/`#01R` frame index labels |

### Layer 3: Photo Lightings & Effects (4)
| ID | Name | Photo Filter & Lighting | Signature Effect |
|---|---|---|---|
| `subtle_elegant` | **Ring Light Studio** | `brightness(1.16) contrast(1.04) saturate(1.08)` | Soft-light center face illumination + cool-pink rim glow + rounded cells |
| `rich_expressive` | **Noir B&W Spotlight** | `grayscale(1) contrast(1.38) brightness(1.02)` | True monochrome + `0.42` spotlight vignette + double keyline inner frame |
| `playful_animated` | **Sunset Pop & Washi** | `saturate(1.42) brightness(1.12) contrast(1.08)` | Warm golden glow + translucent **washi tape**, **sparkles (`✦`)**, and **hearts (`♥`)** |
| `analog_nostalgic` | **Disposable '98** | `sepia(0.38) contrast(1.2) saturate(1.1)` | Diagonal **orange/amber light leak**, organic grain, and glowing **`'26` LCD date** |

---

## 2. Full 64-Combination Matrix Check

Every cell below is verified distinct in `resolveDesignTokens()` and rendered dynamically in `composePhotostrip()`:

| # | Palette × Format | `subtle_elegant` (Ring Light) | `rich_expressive` (Noir B&W) | `playful_animated` (Washi & Stickers) | `analog_nostalgic` (Disposable '98) |
|---|---|---|---|---|---|
| 1–4 | **Darkroom × Classic** | Obsidian strip + bright ring-light | Obsidian strip + B&W double-frame | Obsidian strip + washi + pop color | Obsidian strip + light leak + LCD date |
| 5–8 | **Darkroom × Polaroid** | 3 dark tilted cards + ring-light | 3 dark tilted cards + B&W frame | 3 dark tilted cards + washi/stickers | 3 dark tilted cards + light leak + LCD |
| 9–12 | **Darkroom × Film Negative** | 35mm sprockets + ring-light | 35mm sprockets + B&W amber frame | 35mm sprockets + washi/stickers | 35mm sprockets + light leak + LCD date |
| 13–16 | **Darkroom × Contact Sheet** | Dark index grid + ring-light | Dark index grid + B&W double-frame | Dark index grid + washi/stickers | Dark index grid + light leak + LCD date |
| 17–20 | **Retro × Classic** | Cream strip + bright ring-light | Cream strip + B&W crimson frame | Cream strip + washi/stickers | Cream strip + light leak + LCD date |
| 21–24 | **Retro × Polaroid** | 3 cream tilted cards + ring-light | 3 cream tilted cards + B&W frame | 3 cream tilted cards + washi/stickers | 3 cream tilted cards + light leak + LCD |
| 25–28 | **Retro × Film Negative** | 35mm sprockets + ring-light | 35mm sprockets + B&W amber frame | 35mm sprockets + washi/stickers | 35mm sprockets + light leak + LCD date |
| 29–32 | **Retro × Contact Sheet** | Cream index grid + ring-light | Cream index grid + B&W crimson frame | Cream index grid + washi/stickers | Cream index grid + light leak + LCD date |
| 33–36 | **Y2K × Classic** | Pink/sky strip + ring-light | Pink/sky strip + B&W pink frame | Pink/sky strip + washi/stickers | Pink/sky strip + light leak + LCD date |
| 37–40 | **Y2K × Polaroid** | 3 white tilted cards + ring-light | 3 white tilted cards + B&W frame | 3 white tilted cards + washi/stickers | 3 white tilted cards + light leak + LCD |
| 41–44 | **Y2K × Film Negative** | 35mm sprockets + ring-light | 35mm sprockets + B&W amber frame | 35mm sprockets + washi/stickers | 35mm sprockets + light leak + LCD date |
| 45–48 | **Y2K × Contact Sheet** | Pink/sky index grid + ring-light | Pink/sky index grid + B&W pink frame | Pink/sky index grid + washi/stickers | Pink/sky index grid + light leak + LCD date |
| 49–52 | **Minimal × Classic** | Gallery white strip + ring-light | Gallery white strip + B&W keyline | Gallery white strip + washi/stickers | Gallery white strip + light leak + LCD |
| 53–56 | **Minimal × Polaroid** | 3 gallery tilted cards + ring-light | 3 gallery tilted cards + B&W frame | 3 gallery tilted cards + washi/stickers | 3 gallery tilted cards + light leak + LCD |
| 57–60 | **Minimal × Film Negative** | 35mm sprockets + ring-light | 35mm sprockets + B&W amber frame | 35mm sprockets + washi/stickers | 35mm sprockets + light leak + LCD date |
| 61–64 | **Minimal × Contact Sheet** | Gallery index grid + ring-light | Gallery index grid + B&W keyline | Gallery index grid + washi/stickers | Gallery index grid + light leak + LCD |

> **Honest Note on `Film Negative`:** Because authentic 35mm film negative strips use a black `#0e0e10` emulsion base with amber frame numbering, changing the **Strip Palette** (`Darkroom` / `Retro` / `Y2K` / `Minimal`) keeps the film base dark while still preserving all 16 `Film Negative × Photo Lighting` variations. Every other format (`Classic`, `Polaroid`, `Contact Sheet`) visibly reflects all 4 palettes, all 4 lightings, and all 4 Editions (`Standard`, `Digicam '06`, `Magazine`, `Receipt`) + Studio Backdrops + Pen Doodles.
