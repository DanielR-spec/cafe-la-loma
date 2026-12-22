# Google Drive catalog synchronization

The synchronization command is a **read-only source importer**. It reads one Google Sheet and image metadata from one Drive folder, validates and previews a catalog, and writes a local JSON snapshot only when `--apply` is specified. It does not upload, edit, move, publish, or change sharing permissions on Google Drive files. The generated catalog is not yet wired into the storefront; `src/pages/Home.jsx` remains the current app catalog.

## Setup and authentication

Requires Node.js 22 and npm dependencies installed with `npm ci`. Configure local values in the ignored root `.env` file, or export them in the shell. Never commit `.env` or credential files. Do not put credentials in source code, the browser, or any `VITE_*` variable; Vite variables are public.

Required source settings:

```dotenv
DRIVE_CATALOG_SPREADSHEET_ID=your_spreadsheet_id
DRIVE_CATALOG_SHEET_RANGE=Products!A:Z
DRIVE_CATALOG_IMAGE_FOLDER_ID=your_drive_folder_id
# Optional; default is data/catalog.json (kept outside public/ and dist/).
# DRIVE_CATALOG_OUTPUT=data/catalog.json
```

Use exactly one credential method:

### OAuth user credentials

In Google Cloud Console, enable the Google Sheets API and Google Drive API, configure an OAuth consent screen, and create an OAuth client for a trusted local/desktop workflow. Obtain a refresh token with these least-privilege scopes:

- `https://www.googleapis.com/auth/spreadsheets.readonly`
- `https://www.googleapis.com/auth/drive.metadata.readonly`

Store the OAuth client ID, client secret, and refresh token in the local `.env`:

```dotenv
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
GOOGLE_OAUTH_REFRESH_TOKEN=...
```

The Google user represented by the refresh token must have Viewer access to the spreadsheet and image folder.

### Service account credentials

Create a service account, enable both APIs, and store its downloaded JSON key in a protected local location outside the repository. Set `GOOGLE_APPLICATION_CREDENTIALS` to that file path. Share the spreadsheet and image folder with the service account's email address as Viewer. The script requests read-only Sheets and Drive metadata scopes and never needs a service-account key in the project.

## Run

```bash
npm run sync:drive-catalog                 # default dry run; prints issues and proposed JSON
npm run sync:drive-catalog -- --dry-run    # explicit no-write preview
npm run sync:drive-catalog -- --apply      # write data/catalog.json if validation passes
```

`--output <path>` can select another project-local output path, but output under `public/` or `dist/` is rejected. `--allow-empty` is a deliberate override for the guard that blocks an empty export when a previous snapshot contained active products. A run with any schema, data, or image error never writes output. Warnings (for example, one image reused by multiple products) are printed but do not by themselves block a write.

## Spreadsheet schema and mapping

Use a header row with these exact names (case-sensitive):

| Column | Requirement | Catalog mapping / rule |
| --- | --- | --- |
| `Name` | Required | Product display name (`nombre`); also the ID fallback when `SKU` is blank. |
| `SKU` | Optional, recommended | Stable source key. Case/spacing-normalized duplicate SKUs are rejected. |
| `Category` | Required | Product category (`categoria`). |
| `Price Current` | Required | Positive whole-number COP price (`pCombo`). Numeric cells are preferred; formatted currency text is also accepted. |
| `Status` | Required | Exactly `ACTIVE` or `ARCHIVED`. Only active rows are exported as products. |
| `Price Before` | Optional | Positive whole-number prior price (`pAntes`) when provided. |
| `Description` | Optional | Product description. |
| `Notes` | Optional | Flavor/product notes. |
| `Weight` | Optional | Weight or package size. |
| `Roast` | Optional | Roast or product descriptor. |
| `Image Filename` | Optional | Preferred exact filename (extension/case-insensitive); if blank, match by SKU then Name. |
| `Badge` | Optional | Catalog badge text. |

Unknown columns are ignored with a warning. Names and categories, a valid price, and a valid status are required for every populated row. Product IDs are deterministic: normalized SKU when present, otherwise normalized Name, with a stable hash suffix. Keep SKUs stable to retain IDs across product renames. Duplicate IDs/SKUs block export.

Images must be image files directly inside the configured folder. Matching compares normalized filename stems, so extensions and case do not matter. Explicit `Image Filename` takes priority, then SKU, then Name. No match or multiple matching files is an error; no URL or permission change is generated. The output contains Drive image IDs, not browser-ready public image URLs.

## Source of truth, conflicts, and deletion policy

- The spreadsheet is authoritative for product fields and the explicit `ACTIVE`/`ARCHIVED` state. It does not overwrite the app's current sample catalog.
- Stable SKU is the identity key; a name-derived ID is used only when SKU is absent. Duplicate or invalid source rows stop apply rather than silently choosing a winner.
- Image filenames in the designated folder are authoritative for the image association. Ambiguous matches stop apply. Reusing one Drive image for multiple products is allowed but warned.
- `ARCHIVED` rows are removed from the active `products` array and recorded in `archivedProducts`. A product missing from a later sheet snapshot is archived in the generated snapshot as `missing-from-source`; it is not physically deleted. A reactivated ID is removed from the archive.
- The importer never deletes Drive files or applies Drive permissions. Keep the generated snapshot and its archive history under version control/backups as appropriate. If the output is deleted, the importer cannot recover prior archive history.
- If the resulting active catalog is empty while the previous snapshot had active products, apply is blocked unless `--allow-empty` is explicitly provided.

## Permissions and private files

Grant the selected OAuth user or service account only Viewer access to the spreadsheet and image folder. The script does not request Drive file-content access, download image bytes, call `permissions.create`, or make files public. It never returns `webViewLink`/download URLs and rejects output inside the static site's public directories. A Drive file ID is metadata, **not** a public image URL.

Do not set “Anyone with the link” access to make private Drive images work in the storefront. Private files remain private and are not browser-accessible through this catalog. If the website later needs image hosting, use a separate reviewed publication pipeline that explicitly approves public-safe assets; never expose private Drive files or credentials through the static site.
