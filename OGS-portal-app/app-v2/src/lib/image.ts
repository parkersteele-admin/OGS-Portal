/**
 * Shrinks a phone photo before upload: longest side ≤ maxDim, re-encoded as
 * JPEG. A 12 MP camera photo (4–6 MB) becomes ~200–400 KB, which keeps the
 * recordDelivery call small on a weak signal. EXIF orientation is applied by
 * createImageBitmap, and EXIF location data is dropped by re-encoding.
 */
export async function resizePhoto(file: File, maxDim = 1600, quality = 0.8): Promise<{ contentType: 'image/jpeg'; base64: string; previewUrl: string }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('This browser cannot process photos.')
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const previewUrl = canvas.toDataURL('image/jpeg', quality)
  return { contentType: 'image/jpeg', base64: previewUrl.split(',')[1] ?? '', previewUrl }
}

/** base64 + content type → an object URL for <img>. Revoke it when done. */
export function base64ToObjectUrl(base64: string, contentType: string): string {
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return URL.createObjectURL(new Blob([bytes], { type: contentType }))
}
