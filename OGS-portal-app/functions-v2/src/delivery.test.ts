import { describe, expect, it } from 'vitest'
import { deliveryFilePath, parseUpload } from './delivery'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString('base64')
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')

describe('parseUpload', () => {
  it('accepts a real image of an allowed type', () => {
    expect(parseUpload({ contentType: 'image/png', base64: PNG }, 'signature', 1024, ['image/png'])).toMatchObject({ contentType: 'image/png', ext: 'png' })
    expect(parseUpload({ contentType: 'image/jpeg', base64: JPEG }, 'bolPhoto', 1024, ['image/jpeg', 'image/png'])).toMatchObject({ ext: 'jpg' })
  })
  it('is optional', () => {
    expect(parseUpload(undefined, 'bolPhoto', 1024, ['image/jpeg'])).toBeNull()
    expect(parseUpload(null, 'bolPhoto', 1024, ['image/jpeg'])).toBeNull()
  })
  it('rejects other types, mislabelled bytes and oversize files', () => {
    expect(() => parseUpload({ contentType: 'application/pdf', base64: PNG }, 'f', 1024, ['image/png'])).toThrow(/must be one of/)
    expect(() => parseUpload({ contentType: 'image/png', base64: JPEG }, 'f', 1024, ['image/png'])).toThrow(/not a valid image/)
    expect(() => parseUpload({ contentType: 'image/png', base64: PNG }, 'f', 4, ['image/png'])).toThrow(/too large|not a valid/)
  })
})

describe('deliveryFilePath', () => {
  it('lives under the function-only v2/orders/{orderId}/ prefix', () => {
    expect(deliveryFilePath('o1', 'req1', 'bol', 'jpg')).toBe('v2/orders/o1/delivery/req1-bol.jpg')
  })
})
