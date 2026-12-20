# Format Mask Guide

A mask is matched by **Material + Size + Style + Orientation**, not by product.
Upload once per format; every product with that combination shares it.

---

## 1. Product options (in Shopify)

Use these option names (the app reads them by name):

| Option name | Example values |
| --- | --- |
| `Size` | `13" x 19"`, `10x13` |
| `Material` | `Luster`, `Satin`, `Glossy`, `Luster 260gsm` |
| `Orientation` | `Horizontal`, `Vertical` |
| `Border style` | `Standard`, `Borders`, `Dashed grid` |

The **Material** value may combine paper + weight, e.g. `Luster 260gsm`.
The **Border style** value adds an optional style segment to the key; `Standard`
adds no suffix.

---

## 2. Mask filename

```
<material>-<size>[-<style>]-<orientation>-mask.png
```

| Part | Rules | Example |
| --- | --- | --- |
| material | lowercase, spaces → hyphens | `luster`, `vinyl-sticker`, `luster-260gsm` |
| size | width × height, lowercase `x` | `13x19` |
| style | optional; omitted for `Standard` | `borders`, `dashed-grid` |
| orientation | `P` = Portrait/Vertical, `L` = Landscape/Horizontal | `L` |
| suffix | must end in `-mask.png` | `-mask.png` |

The **style** sits between size and orientation. `Standard` is represented by
leaving it out.

---

## 3. Scenarios

### A) Full — material + size + orientation
Product: `Luster`, `13" x 19"`, `Vertical`

```
luster-13x19-P-mask.png
```

### B) No orientation (square or single mask for both)
Product: `Satin`, `10x17` (no Orientation option)

```
satin-10x17-mask.png
```

### C) Folder has no material prefix (use "Default paper")
File in folder, Default paper = `luster`

```
10x13-P-mask.png   →   luster-10x13-P
```

### D) Multi-word material
Product Material value: `Vinyl Sticker`

```
vinyl-sticker-10x13-P-mask.png
```

### E) Material + weight (GSM)
Product Material value: `Luster 260gsm`

```
luster-260gsm-13x19-L-mask.png
```

`Luster 200gsm` and `Glossy 260gsm` are **separate** formats:
- `luster-200gsm-13x19-L-mask.png`
- `glossy-260gsm-13x19-L-mask.png`

### F) Thickness does NOT change the print area

If `Luster 260gsm` and `Luster 240gsm` use the **same mask image**, keep
thickness out of the Material value so one mask covers both:

- **Material** = `Luster` (paper type only)
- **Thickness / GSM** = a separate option (the app ignores it)

```
luster-13x19-L-mask.png   (one mask for both thicknesses)
```

If GSM is already part of the Material value, the two are different formats and
you must upload the **same image twice**:

```
luster-260gsm-13x19-L-mask.png
luster-240gsm-13x19-L-mask.png
```

No code change is needed either way — this is just how you set up the options.

### G) Same size/material but different borders or grid

If the same `Luster 260gsm`, `13" x 19"`, `Landscape` product comes in several
mask styles, add a **Border style** option and put the style in the filename:

| Border style value | Filename | Key |
| --- | --- | --- |
| `Standard` | `luster-260gsm-13x19-L-mask.png` | `luster-260gsm-13x19-L` |
| `Borders` | `luster-260gsm-13x19-borders-L-mask.png` | `luster-260gsm-13x19-borders-L` |
| `Dashed grid` | `luster-260gsm-13x19-dashed-grid-L-mask.png` | `luster-260gsm-13x19-dashed-grid-L` |

The three are separate formats and each needs its own upload.

---

## 4. How matching works

| Option value | Normalized | Used in key |
| --- | --- | --- |
| `13" x 19"` | `13x19` | size |
| `Luster` | `luster` | material |
| `Vinyl Sticker` | `vinyl-sticker` | material |
| `Luster 260gsm` | `luster-260gsm` | material |
| `Horizontal` / `Landscape` | `L` | orientation |
| `Vertical` / `Portrait` | `P` | orientation |
| `Standard` | (omitted) | style |
| `Borders` | `borders` | style |
| `Dashed grid` | `dashed-grid` | style |

**No matching mask → product is not customizable.**

---

## 5. Where to upload

**Photo Print app → Masks** page (single page):

1. **Upload masks in bulk** — choose one or more `-mask.png` files (can select a
   whole folder) and upload them all at once.
2. **Missing masks** — shows every file name still needed, with a Copy button.
3. **Assign a mask to one variant (override)** — upload for a specific variant;
   tick "Save as shared format mask" to store it under the auto-generated name
   so it covers every matching product.
4. **Saved format masks** — the shared masks, with thumbnails and Unassign.

There is no separate "Default paper" field; the file name must already contain
any material you want in the key.

---

## 6. Extra dimensions are auto-detected

The key is built from whatever options the product has. The built-in slots are
`Material`, `Size`, and `Orientation`; any **other** option is added as a
segment between size and orientation, in option order. Nothing needs to be
configured.

Only options the product actually has are used, so these all work:

| Product options | Key |
| --- | --- |
| Size only (`6" x 13"`) | `6x13` |
| Size + Orientation | `6x13-L` |
| Material + Size | `luster-6x13` |
| Material + Size + Orientation | `luster-6x13-L` |
| Material + Size + Border style + Orientation | `luster-6x13-border-5mm-L` |

The file name is the key plus `-mask.png`, e.g. `6x13-mask.png` for a size-only
product.

> **Note:** the Size segment must always be present in the file name (it is how
> the app recognizes the file). Two products that differ only in Material but
> that don't expose Material as an option would both resolve to the size-only
> key, so add a Material option when you have more than one paper type at the
> same size.

Example product options:

| Option | Value |
| --- | --- |
| Size | `13" x 19"` |
| Material | `Luster 260gsm` |
| Border style | `border-5mm` |
| Watermark | `Yes` |
| Mask shape | `Rounded` |
| Orientation | `Landscape` |

Key becomes:

```
luster-260gsm-13x19-border-5mm-yes-rounded-L
```

File name:

```
luster-260gsm-13x19-border-5mm-yes-rounded-L-mask.png
```

Each option value is lowercased and spaces become hyphens. `Standard`, `None`,
or blank values are omitted. The **Masks** page shows the exact file name each
product needs in the **Missing masks** section.

## 7. Mask shapes

The transparent print area can be any single shape — rectangle, circle, heart,
rounded rectangle, etc. The app crops the photo to the shape's bounding box and
the mask hides everything outside the shape. A mask with multiple separate
transparent areas is rejected.
