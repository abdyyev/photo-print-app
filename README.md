# Photo Print for Shopify

This custom Shopify app lets a customer choose a product variant, place a photo
behind that variant's mask, and add the item to the cart. The app keeps the
original file unchanged and stores a separate JPEG placement preview. The order
line item contains a **Print reference** that store staff can use in the app's
**Photos** page to download both.

The app is not installed or deployed automatically. Test it on a development
store before using it for real orders.

## What you need

- A Shopify app in the Developer Dashboard using **custom distribution**, and a
  development store with an Online Store 2.0 theme that supports app blocks.
- Node.js 22.12 or newer, npm, and Shopify CLI.
- PostgreSQL with persistent storage.
- A Cloudinary account with an image upload limit of at least **50 MB** and
  sufficient megapixel capacity. Lower plan limits still apply.
- For production, a Render web service, PostgreSQL, and a scheduled cron job.
  These services and Cloudinary usage may incur charges.

Do not put API secrets or database passwords in source control or chat.

## Connect Shopify and run locally

1. In this directory, run `npm ci`.
2. Link this code to your Shopify app using `shopify app config link`. Shopify
   CLI may create a separate configuration file. Make sure the selected config
   includes the `read_products`, `write_app_proxy`, `read_customers`, and `read_orders` scopes and the `[app_proxy]` settings from
   `shopify.app.toml`: prefix `apps`, subpath `photo-print`, URL `/proxy`.
3. Configure `DATABASE_URL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and
   `CLOUDINARY_API_SECRET` in your local environment. Shopify CLI supplies
   the Shopify app credentials and development URL. Keep local secrets private.
4. Run `npm run dev -- --store YOUR-STORE.myshopify.com`, then follow Shopify
   CLI's prompts to install the app on your development store.

`shopify.app.toml` contains the Render app URL and its `/auth/callback`
redirect URL. Update them if the service's public URL changes before releasing
an app version.
The customer account extension also uses this URL in
`extensions/print-order-preview/src/OrderStatusBlock.jsx`; update it there if
the Render host changes.

## Deploy on Render

`render.yaml` describes a paid web service, a persistent PostgreSQL database,
and an hourly cleanup job. Before provisioning, review Render's current prices.
Deploy the app from a private repository you control using a Render Blueprint.
The Blueprint asks for Shopify and Cloudinary credentials as environment
variables and generates a shared cleanup secret.

After Render assigns the web service URL:

1. Set the cron job's `CLEANUP_URL` to that HTTPS web service URL.
2. In the linked Shopify app configuration, set `application_url` to the Render
   URL and `redirect_urls` to include `https://YOUR-RENDER-HOST/auth/callback`.
3. Release the app configuration and theme extension with `npm run deploy`.
4. Install the app using the custom-distribution install link from Shopify.
5. Confirm the cron job runs successfully. Configure Render alerts and monitor
   failures; a stopped or failing job cannot delete expired Cloudinary assets.

The web service runs database migrations before deployment. `RENDER_EXTERNAL_URL`
is used as the app URL on Render; locally Shopify CLI supplies `SHOPIFY_APP_URL`.
If Shopify's app proxy path is customized, update the app block's **App proxy
path** setting to match.

## Set up a product

1. Create a product with Shopify variants for each size and orientation.
2. Open the installed app's **Masks** page. Select each variant and upload its
   corresponding PNG mask. The app detects one fully transparent rectangular
   opening, at least 16 × 16 pixels; any other fully transparent area makes the
   mask invalid. Each PNG must be at most 6 MB and 16 megapixels.
3. In Shopify's theme editor, add the **Photo print** app block to that product's
   template. Keep the theme's product images, but remove its separate variant
   picker, price, buy buttons, and accelerated checkout from this template. The
   app block supplies its own variant choices, price, quantity, and cart button.
4. Disable quick-add and other alternate purchase paths for personalized
   products. The block cannot enforce personalization on direct cart links,
   other templates, or checkout; a separate checkout validation solution is
   required if unpersonalized orders must be blocked everywhere.
5. Test both orientations, each size, mobile layout, and cart checkout in the
   actual theme. The selector supports up to 250 variants per product and does
   not support Shopify combined listings.

   ### Optional: shared Horizon product template

   The Photo print block also has an opt-in **Theme controls (Horizon)** mode.
   Add it once to a shared product template and select this mode in the theme
   editor. The editor appears only on products marked with the
   `photo_print.custom` product metafield (a True/False value). Products without
   that metafield keep their ordinary purchase flow, even if a mask exists for
   their size and material. An option without a resolvable mask on a
   personalized product cannot be added through this form. The theme's
   Add to cart button appears unavailable until a photo and mask are ready; it
   remains focusable so customers can read why it is unavailable.

   Test on an unpublished theme before switching your store. Remove the old
   standalone Photo print block from the template being tested to avoid duplicate
   editors. The mode temporarily hides accelerated checkout for personalized
   products; disable sticky buy buttons and quick-add for personalized products.
   It does not enforce personalization on direct cart links or other templates.
   The existing standalone mode remains the default. Combined listings and more
   than 250 variants are not supported.

   ### Format masks (bulk)

   Instead of assigning one mask per variant, upload masks by **format** on the
   app's **Formats** page. Each file name defines the format key:

   ```
   <material>-<width>x<height>[-<style>]-<orientation>-mask.png
   ```

   - **Material**: lowercase, with spaces replaced by hyphens, e.g. `luster`,
     `satin`, `glossy`, `vinyl-sticker`.
   - **Size**: width × height with a lowercase `x`, no quotes or spaces, e.g.
     `10x13`, `13x19`.
   - **Style** (optional): distinguishes masks that share material, size, and
     orientation but have different borders or grids, e.g. `borders`,
     `dashed-grid`. `Standard` is represented by omitting this segment.
   - **Orientation**: `P` for portrait/vertical, `L` for landscape/horizontal.
     Omit it for square sizes.
   - End with `-mask.png`.

   Examples:

   | File name | Format key |
   | --- | --- |
   | `satin-10x13-P-mask.png` | `satin-10x13-P` |
   | `luster-13x19-L-mask.png` | `luster-13x19-L` |
   | `vinyl-sticker-10x13-P-mask.png` | `vinyl-sticker-10x13-P` |
   | `13x13-mask.png` (default paper `luster`) | `luster-13x13` |

   Files without a material prefix use the page's optional **default paper**.
   This is useful when a whole folder is one paper type, such as the
   `13-Luster` folder.

   The app derives the same key from each variant's option values, so a variant
   with `Size: 13" x 19"`, `Material: Luster`, `Orientation: Horizontal`
   resolves to `luster-13x19-L`. Option values are normalized to match file
   names: spaces become hyphens, quotes and `×` become a plain `x`, and
   `Horizontal`/`Vertical` (or `Landscape`/`Portrait`) map to `L`/`P`.

   To combine paper type and weight, put both in the Material option value and
   use the same string (no spaces) in the file name. For example, a Material
   value of `Luster 260gsm` normalizes to `luster-260gsm`, matching
   `luster-260gsm-13x19-L-mask.png`. This keeps `luster-260gsm`,
   `luster-200gsm`, and `glossy-260gsm` as separate formats automatically.

   If thickness does **not** change the print area, keep it out of the Material
   value so one mask covers every thickness. Put GSM in a separate option (the
   app ignores options other than Size, Material, and Orientation), leaving
   `Material: Luster` and one mask `luster-13x19-L-mask.png`. If the Material
   value already contains the GSM, the weights are separate formats and the same
   image must be uploaded once per weight.

   See [FORMAT-MASK-GUIDE.md](FORMAT-MASK-GUIDE.md) for worked examples.

   Any option besides Size, Material, and Orientation is detected automatically
   and inserted between size and orientation (in option order), so new
   dimensions such as `Border style`, `Watermark`, or `Mask shape` work without
   configuration. The **Formats** page lists the exact file name each custom
   product still needs in its **Missing masks** section. The transparent print
   area can be any single shape (rectangle, circle, heart, etc.).

   A variant resolves its mask in this order: manual per-variant override
   (Masks page), then its shared format mask, then the same size without
   orientation (so a single `10x17-mask.png` covers both orientations). This
   lets one mask cover every product that uses that size, material, and
   orientation. The **Formats** page shows each key, its thumbnail, and the
   products that use it; the **Masks** page marks variants as "mask saved"
   when a format mask covers them.

Customers can move, rotate, scale, replace, and remove their photo. Uncovered
parts of the print area remain blank. Placements are remembered separately for
each variant while the page is open. Replacing the photo resets them. An
optional **Special wishes** field (up to 500 characters) is stored as a line
item property, so it appears in the cart, the Shopify order, order emails, and
packing slips alongside the item.
In Horizon's product media gallery, customers can switch between product images
and the print preview; uploading a photo automatically opens the preview. If no
compatible gallery is present, the preview stays inside the app block.

To show customer previews in Horizon's cart page and drawer, enable the
**Photo print cart previews** app embed in the theme editor. Personalized cart
items also show a notice that each quantity uses the same photo and placement.
Enable the
**print-order-preview** customer account extension for the order status page.
Shopify network access, protected customer data access, and `read_customers`
are required for the account extension. Reauthorize the app after changing
scopes, and set Render's `SCOPES` to match `shopify.app.toml`.

Only photos uploaded while signed in are associated with that customer. Guest
uploads and uploads made before this feature use the normal product image.
Previews are available until the upload expires; the account preview is shown
beneath the order item, not in place of Shopify's product image. Checkout may
still show the product image. Account previews use a Cloudinary link valid for
60 seconds, issued only after checking the signed-in customer. Anyone with
that link can view the preview until it expires. Originals are never exposed
through these customer endpoints.

## Download photos from an order

Open an order in Shopify, then choose **More actions → Photo downloads**.
The app checks the order's references against the shop's uploads and offers
one ZIP per item containing the unchanged original and placement preview.
The download requires authenticated staff access. Customer or variant
mismatches are blocked. Guest, old, or otherwise unverifiable uploads require
confirmation and manual review. A customer and variant match is not proof of
ownership: references can be copied, so always review before printing.
Missing, unfinished, and expired uploads cannot be downloaded. Shopify normally
allows `read_orders` access to the most recent 60 days; photo uploads expire
after 30 days. Release the app extension and approve the new `read_orders`
permission, and update Render's `SCOPES` to match the app configuration.

## Photo storage and limits

- Supported originals: JPEG, PNG, and WebP, up to 50 MB. The browser uploads the
  original bytes without editing them. The server verifies Cloudinary's
  returned MD5 checksum before accepting the upload.
- Both the original and the separate placement preview are uploaded to
  Cloudinary as **authenticated** assets. The app checks Shopify staff access
  before retrieving them; the order contains a random reference, not a photo
  URL.
- Uploads, including abandoned uploads, expire 30 days after upload. The
  hourly job deletes expired assets and retries failures. Deletion normally
  occurs shortly after expiry, but outages or failed jobs can delay it.
- Uninstalling the app queues completed uploads for deletion by the same job.
  An upload still in progress at uninstall remains subject to its 30-day expiry.
- The store is limited to 20 accepted upload attempts per minute and 500 per
  rolling 24 hours. An app instance processes one photo at a time to bound
  memory use; customers receive a retry message when it is busy.
- Ensure your privacy policy and customer data-handling practices cover uploaded
  photos, including any metadata in the original file.

## Checks

```sh
npm test
npm run typecheck
npm run lint
npm run build
CI=1 shopify app build --skip-dependencies-installation
npm audit --omit=dev
```

The app uses Shopify's current React Router starter dependencies. At build
time, npm reported advisories in transitive Prisma tooling and a moderate
`minimatch` advisory; npm did not offer a non-breaking fix for all of them.
Review the current audit report before a production launch. Do not run
`npm audit fix --force` without checking compatibility.
