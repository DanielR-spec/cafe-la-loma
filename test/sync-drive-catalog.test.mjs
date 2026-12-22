import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildCatalog, createProductId, matchImage, validateRows } from '../scripts/sync-drive-catalog.mjs'

const headers = ['SKU', 'Name', 'Category', 'Price Current', 'Status', 'Image Filename']

describe('Drive catalog validation', () => {
  it('uses deterministic IDs from SKU, falling back to normalized name', () => {
    assert.equal(createProductId('CAF-001', 'Café de la Loma'), createProductId('caf-001', 'Changed title'))
    assert.equal(createProductId('', 'Café de la Loma'), createProductId('', 'Cafe de la Loma'))
    assert.notEqual(createProductId('CAF-001', 'One'), createProductId('CAF-002', 'One'))
  })

  it('reports missing columns, required fields, invalid prices, and duplicate products', () => {
    const missingColumn = validateRows([['Name', 'Category', 'Status']])
    assert(missingColumn.issues.some((issue) => issue.code === 'missing-column'))

    const result = validateRows([
      headers,
      ['one', 'Café', 'Coffee', 50000, 'ACTIVE', 'one.jpg'],
      ['ONE', 'Renamed', 'Coffee', 51000, 'ACTIVE', 'one.jpg'],
      ['', '', '', 'not a price', 'ACTIVE', ''],
      ['fractional', 'Fractional', 'Coffee', '12.5', 'ACTIVE', 'fractional.jpg'],
    ])
    assert(result.issues.some((issue) => issue.code === 'duplicate-sku'))
    assert(result.issues.some((issue) => issue.code === 'missing-name'))
    assert(result.issues.some((issue) => issue.code === 'invalid-current-price'))
    assert(result.issues.some((issue) => issue.code === 'invalid-current-price' && issue.row === 5))
  })

  it('matches exact normalized filenames and flags ambiguous matches', () => {
    const product = { imageFilename: 'Cafe-Loma.JPG', sku: 'CAF-001', nombre: 'Café de la Loma' }
    const match = matchImage(product, [{ id: '1', name: 'cafe loma.png', mimeType: 'image/png' }])
    assert.equal(match.file.id, '1')

    const ambiguous = matchImage(product, [
      { id: '1', name: 'cafe-loma.jpg', mimeType: 'image/jpeg' },
      { id: '2', name: 'Cafe Loma.png', mimeType: 'image/png' },
    ])
    assert.match(ambiguous.error, /multiple Drive files/)
  })

  it('requires images for active products and archives removed products without deleting them', () => {
    const validated = validateRows([headers, ['sku-1', 'Café', 'Coffee', 50000, 'ACTIVE', 'cafe.jpg']])
    const previous = {
      products: [{ id: 'sku-old', sku: 'old', nombre: 'Old coffee' }],
      archivedProducts: [],
    }
    const result = buildCatalog(validated, [], previous)
    assert(result.issues.some((issue) => issue.code === 'missing-or-ambiguous-image'))
    assert.equal(result.catalog.products.length, 0)
    assert.equal(result.catalog.archivedProducts[0].reason, 'missing-from-source')
  })

  it('omits explicitly archived rows from active products', () => {
    const result = validateRows([headers, ['sku-1', 'Café', 'Coffee', 50000, 'ARCHIVED', '']])
    assert.equal(result.products.length, 0)
    assert.equal(result.archived[0].reason, 'archived-in-source')
  })
})
