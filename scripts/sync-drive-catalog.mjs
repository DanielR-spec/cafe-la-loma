import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import dotenv from 'dotenv'
import { google } from 'googleapis'

dotenv.config()

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_OUTPUT = path.join(PROJECT_ROOT, 'data', 'catalog.json')
const REQUIRED_HEADERS = ['Name', 'Category', 'Price Current', 'Status']
const OPTIONAL_HEADERS = ['SKU', 'Price Before', 'Description', 'Notes', 'Weight', 'Roast', 'Image Filename', 'Badge']
const ALLOWED_HEADERS = new Set([...REQUIRED_HEADERS, ...OPTIONAL_HEADERS])

const cell = (value) => (value === null || value === undefined ? '' : String(value).trim())

function normalizeKey(value) {
  return cell(value)
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('en')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function slug(value) {
  return normalizeKey(value).replace(/\s+/g, '-')
}

export function createProductId(sku, name) {
  const source = cell(sku) ? `sku:${normalizeKey(sku)}` : `name:${normalizeKey(name)}`
  const prefix = cell(sku) ? 'sku' : 'product'
  const readable = slug(cell(sku) || name).slice(0, 48) || 'item'
  const digest = createHash('sha256').update(source).digest('hex').slice(0, 10)
  return `${prefix}-${readable}-${digest}`
}

function parsePrice(value) {
  if (typeof value === 'number') return Number.isFinite(value) && Number.isSafeInteger(value) && value > 0 ? value : null
  const normalized = cell(value).replace(/[^\d.,-]/g, '')
  if (!normalized || normalized.startsWith('-')) return null
  const digits = /^\d+$/.test(normalized)
    ? normalized
    : /^\d{1,3}([.,])\d{3}(?:\1\d{3})*$/.test(normalized)
      ? normalized.replace(/[.,]/g, '')
      : ''
  const price = Number(digits)
  return Number.isSafeInteger(price) && price > 0 ? price : null
}

function makeIssue(severity, row, code, message) {
  return { severity, ...(row ? { row } : {}), code, message }
}

export function validateRows(values = []) {
  const issues = []
  if (!Array.isArray(values) || values.length === 0) {
    return { products: [], archived: [], issues: [makeIssue('error', null, 'missing-header', 'The sheet must include a header row.')] }
  }

  const headers = values[0].map(cell)
  const headerIndex = new Map()
  headers.forEach((header, index) => {
    if (!header) return
    if (headerIndex.has(header)) {
      issues.push(makeIssue('error', 1, 'duplicate-column', `Duplicate column header "${header}".`))
    } else {
      headerIndex.set(header, index)
    }
    if (!ALLOWED_HEADERS.has(header)) {
      issues.push(makeIssue('warning', 1, 'unknown-column', `Unknown column "${header}" will be ignored.`))
    }
  })

  for (const header of REQUIRED_HEADERS) {
    if (!headerIndex.has(header)) {
      issues.push(makeIssue('error', 1, 'missing-column', `Required column "${header}" is missing.`))
    }
  }
  if (issues.some((issue) => issue.code === 'missing-column' || issue.code === 'duplicate-column')) {
    return { products: [], archived: [], issues }
  }

  const read = (row, header) => (headerIndex.has(header) ? cell(row[headerIndex.get(header)]) : '')
  const products = []
  const archived = []
  const idRows = new Map()
  const skuRows = new Map()
  const activeRows = []

  values.slice(1).forEach((row, index) => {
    const rowNumber = index + 2
    if (!row.some((value) => cell(value))) return

    const sku = read(row, 'SKU')
    const name = read(row, 'Name')
    const category = read(row, 'Category')
    const status = read(row, 'Status').toLocaleUpperCase('en')
    const price = parsePrice(row[headerIndex.get('Price Current')])
    const beforePriceValue = read(row, 'Price Before')
    const archivedStatus = status === 'ARCHIVED'

    if (!name) issues.push(makeIssue('error', rowNumber, 'missing-name', 'Name is required.'))
    if (!category) issues.push(makeIssue('error', rowNumber, 'missing-category', 'Category is required.'))
    if (!price) issues.push(makeIssue('error', rowNumber, 'invalid-current-price', 'Price Current must be a positive whole-number price.'))
    if (beforePriceValue && !parsePrice(beforePriceValue)) {
      issues.push(makeIssue('error', rowNumber, 'invalid-before-price', 'Price Before must be a positive whole-number price when provided.'))
    }
    if (status !== 'ACTIVE' && status !== 'ARCHIVED') {
      issues.push(makeIssue('error', rowNumber, 'invalid-status', 'Status must be ACTIVE or ARCHIVED.'))
    }

    const id = createProductId(sku, name)
    if (idRows.has(id)) {
      issues.push(makeIssue('error', rowNumber, 'duplicate-product', `This row duplicates the product in row ${idRows.get(id)} (ID ${id}).`))
    } else {
      idRows.set(id, rowNumber)
    }
    if (sku) {
      const normalizedSku = normalizeKey(sku)
      if (skuRows.has(normalizedSku)) {
        issues.push(makeIssue('error', rowNumber, 'duplicate-sku', `SKU duplicates the value in row ${skuRows.get(normalizedSku)}.`))
      } else {
        skuRows.set(normalizedSku, rowNumber)
      }
    }

    const product = {
      id,
      ...(sku ? { sku } : {}),
      nombre: name,
      categoria: category,
      pCombo: price,
      ...(beforePriceValue ? { pAntes: parsePrice(beforePriceValue) } : {}),
      ...(read(row, 'Description') ? { description: read(row, 'Description') } : {}),
      ...(read(row, 'Notes') ? { notes: read(row, 'Notes') } : {}),
      ...(read(row, 'Weight') ? { weight: read(row, 'Weight') } : {}),
      ...(read(row, 'Roast') ? { roast: read(row, 'Roast') } : {}),
      ...(read(row, 'Image Filename') ? { imageFilename: path.basename(read(row, 'Image Filename')) } : {}),
      ...(read(row, 'Badge') ? { badge: read(row, 'Badge') } : {}),
    }

    if (!archivedStatus) activeRows.push({ rowNumber, product })
    else archived.push({ id, ...(sku ? { sku } : {}), name, reason: 'archived-in-source' })
  })

  return { products: activeRows, archived, issues }
}

function imageStem(filename) {
  return normalizeKey(path.basename(filename, path.extname(filename)))
}

export function matchImage(product, imageFiles) {
  const candidates = []
  if (product.imageFilename) candidates.push(product.imageFilename)
  if (product.sku) candidates.push(product.sku)
  candidates.push(product.nombre)

  for (const candidate of candidates) {
    const key = imageStem(candidate)
    const matches = imageFiles.filter((file) => file.mimeType?.startsWith('image/') && imageStem(file.name) === key)
    if (matches.length > 1) {
      return { error: `Image filename "${candidate}" matches multiple Drive files: ${matches.map((file) => file.name).join(', ')}.` }
    }
    if (matches.length === 1) return { file: matches[0] }
  }
  return { error: `No image matched filename, SKU, or name for "${product.nombre}".` }
}

export function buildCatalog(rowsResult, imageFiles, previousCatalog = {}) {
  const issues = [...rowsResult.issues]
  const products = []
  const usedImages = new Map()

  for (const { rowNumber, product } of rowsResult.products) {
    const match = matchImage(product, imageFiles)
    if (!match.file) {
      issues.push(makeIssue('error', rowNumber, 'missing-or-ambiguous-image', match.error))
      continue
    }
    if (usedImages.has(match.file.id)) {
      issues.push(makeIssue('warning', rowNumber, 'reused-image', `Drive image "${match.file.name}" is also used by row ${usedImages.get(match.file.id)}.`))
    } else {
      usedImages.set(match.file.id, rowNumber)
    }

    products.push({
      ...product,
      imageFileId: match.file.id,
      imageFilename: match.file.name,
    })
  }

  const activeIds = new Set(products.map((product) => product.id))
  const archivedById = new Map()
  for (const entry of previousCatalog.archivedProducts ?? []) {
    if (!activeIds.has(entry.id)) archivedById.set(entry.id, entry)
  }
  for (const entry of rowsResult.archived) {
    archivedById.set(entry.id, entry)
  }
  for (const oldProduct of previousCatalog.products ?? []) {
    if (!activeIds.has(oldProduct.id) && !archivedById.has(oldProduct.id)) {
      archivedById.set(oldProduct.id, {
        id: oldProduct.id,
        ...(oldProduct.sku ? { sku: oldProduct.sku } : {}),
        name: oldProduct.nombre,
        reason: 'missing-from-source',
        previousProduct: oldProduct,
      })
    }
  }

  return {
    catalog: {
      schemaVersion: 1,
      products,
      archivedProducts: [...archivedById.values()],
    },
    issues,
  }
}

function extractId(value, label) {
  const input = cell(value)
  const match = input.match(/[-\w]{20,}/)
  if (!match) throw new Error(`Set ${label} to a Google Drive/Sheets ID or URL.`)
  return match[0]
}

function createAuth() {
  const serviceAccountFile = process.env.GOOGLE_APPLICATION_CREDENTIALS
  const oauthValues = [
    process.env.GOOGLE_OAUTH_CLIENT_ID,
    process.env.GOOGLE_OAUTH_CLIENT_SECRET,
    process.env.GOOGLE_OAUTH_REFRESH_TOKEN,
  ]
  const hasOauth = oauthValues.some(Boolean)

  if (serviceAccountFile && hasOauth) {
    throw new Error('Configure either service-account credentials or OAuth user credentials, not both.')
  }
  if (serviceAccountFile) {
    return new google.auth.GoogleAuth({
      keyFile: serviceAccountFile,
      scopes: [
        'https://www.googleapis.com/auth/spreadsheets.readonly',
        'https://www.googleapis.com/auth/drive.metadata.readonly',
      ],
    })
  }
  if (oauthValues.every(Boolean)) {
    const auth = new google.auth.OAuth2(oauthValues[0], oauthValues[1])
    auth.setCredentials({ refresh_token: oauthValues[2] })
    return auth
  }
  throw new Error('Configure GOOGLE_APPLICATION_CREDENTIALS or all three GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REFRESH_TOKEN values.')
}

async function listFolderImages(drive, folderId) {
  const files = []
  let pageToken
  do {
    const response = await drive.files.list({
      q: `'${folderId.replaceAll("'", "\\'")}' in parents and trashed = false`,
      fields: 'nextPageToken, files(id, name, mimeType)',
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    })
    files.push(...(response.data.files ?? []))
    pageToken = response.data.nextPageToken
  } while (pageToken)
  return files
}

async function readPreviousCatalog(outputPath) {
  try {
    return JSON.parse(await readFile(outputPath, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw new Error(`Could not read previous catalog at ${outputPath}: ${error.message}`)
  }
}

async function ensureSafeOutputPath(outputPath) {
  const resolved = path.resolve(PROJECT_ROOT, outputPath)
  const relative = path.relative(PROJECT_ROOT, resolved)
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('Output path must be inside the project and must not be the project root.')
  }
  const firstSegment = relative.split(path.sep)[0]
  if (firstSegment === 'public' || firstSegment === 'dist') {
    throw new Error('Catalog output must stay outside public/ and dist/.')
  }

  let currentPath = PROJECT_ROOT
  for (const segment of relative.split(path.sep)) {
    currentPath = path.join(currentPath, segment)
    try {
      const details = await lstat(currentPath)
      if (details.isSymbolicLink()) throw new Error('Output path cannot traverse a symbolic link.')
      if (currentPath === resolved && details.nlink > 1) {
        throw new Error('Output file cannot be a hard link.')
      }
    } catch (error) {
      if (error.code === 'ENOENT') break
      throw error
    }
  }
  return resolved
}

function parseArgs(args) {
  const options = { apply: false, help: false, output: process.env.DRIVE_CATALOG_OUTPUT || DEFAULT_OUTPUT }
  let modeFlag
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--apply' || arg === '--dry-run') {
      if (modeFlag && modeFlag !== arg) throw new Error('--apply and --dry-run cannot be used together.')
      modeFlag = arg
      options.apply = arg === '--apply'
    }
    else if (arg === '--allow-empty') options.allowEmpty = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--output') {
      options.output = args[index + 1]
      if (!options.output) throw new Error('--output requires a file path.')
      index += 1
    } else throw new Error(`Unknown option "${arg}". Use --help for usage.`)
  }
  return options
}

export async function syncCatalog(options = {}) {
  const spreadsheetId = extractId(process.env.DRIVE_CATALOG_SPREADSHEET_ID, 'DRIVE_CATALOG_SPREADSHEET_ID')
  const imageFolderId = extractId(process.env.DRIVE_CATALOG_IMAGE_FOLDER_ID, 'DRIVE_CATALOG_IMAGE_FOLDER_ID')
  const range = cell(process.env.DRIVE_CATALOG_SHEET_RANGE) || 'Products!A:Z'
  const outputPath = await ensureSafeOutputPath(options.output || DEFAULT_OUTPUT)
  const auth = createAuth()
  const sheets = google.sheets({ version: 'v4', auth })
  const drive = google.drive({ version: 'v3', auth })
  const [sheetResponse, imageFiles, previousCatalog] = await Promise.all([
    sheets.spreadsheets.values.get({
      spreadsheetId,
      range,
      valueRenderOption: 'UNFORMATTED_VALUE',
    }),
    listFolderImages(drive, imageFolderId),
    readPreviousCatalog(outputPath),
  ])
  const rowsResult = validateRows(sheetResponse.data.values ?? [])
  const { catalog, issues } = buildCatalog(rowsResult, imageFiles, previousCatalog)

  if (catalog.products.length === 0 && (previousCatalog.products ?? []).length > 0 && !options.allowEmpty) {
    issues.push(makeIssue('error', null, 'empty-catalog-protection', 'The source produced no active products while the previous catalog had products. Use --allow-empty only when this is intentional.'))
  }

  const hasErrors = issues.some((issue) => issue.severity === 'error')
  if (options.apply && !hasErrors) {
    await mkdir(path.dirname(outputPath), { recursive: true })
    await writeFile(outputPath, `${JSON.stringify(catalog, null, 2)}\n`, { mode: 0o600 })
  }

  return {
    mode: options.apply ? 'apply' : 'dry-run',
    written: options.apply && !hasErrors ? outputPath : null,
    summary: {
      activeProducts: catalog.products.length,
      archivedProducts: catalog.archivedProducts.length,
      imageFiles: imageFiles.filter((file) => file.mimeType?.startsWith('image/')).length,
      errors: issues.filter((issue) => issue.severity === 'error').length,
      warnings: issues.filter((issue) => issue.severity === 'warning').length,
    },
    issues,
    catalog,
  }
}

const HELP = `Usage: npm run sync:drive-catalog [-- --dry-run|--apply] [--output <path>] [--allow-empty]

Dry-run is the default and never writes files. --apply writes the generated catalog locally.
Output paths must remain outside public/ and dist/. See docs/DRIVE_SYNC.md.
`

async function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(HELP)
    return
  }
  const result = await syncCatalog(options)
  console.log(JSON.stringify(result, null, 2))
  if (result.summary.errors) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`Drive catalog sync failed: ${error.message}`)
    process.exitCode = 1
  })
}
