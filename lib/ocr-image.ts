import sharp from 'sharp'

const maxBytes = 8 * 1024 * 1024
export const maxOcrRequest = 12 * 1024 * 1024

// Re-encode in memory so EXIF, GPS, thumbnails and trailing data stay local.
export async function cleanOcrImage(raw: unknown): Promise<string | null> {
  if (typeof raw !== 'string' || raw.length > maxOcrRequest) return null
  const prefix = /^data:image\/(jpeg|png|webp);base64,/i.exec(raw)
  const encoded = raw.slice(prefix?.[0].length ?? 0).replace(/\s/g, '')
  if (!encoded || !/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded)) return null
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length > maxBytes) return null
  const magic = bytes.subarray(0, 12).toString('hex')
  if (!/^(ffd8ff|89504e470d0a1a0a|52494646........57454250)/.test(magic)) return null
  try {
    const image = sharp(bytes, { limitInputPixels: 24_000_000, failOn: 'warning' })
    const { format, width, height, pages } = await image.metadata()
    if (prefix && prefix[1].toLowerCase() !== format) return null
    if (!width || !height || Math.max(width, height) > 12000 || (pages ?? 1) !== 1) return null
    const output = await image.rotate().resize(3000, 3000, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: 'white' }).jpeg({ quality: 90 }).timeout({ seconds: 6 }).toBuffer()
    return output.length <= maxBytes ? `data:image/jpeg;base64,${output.toString('base64')}` : null
  } catch {
    return null
  }
}
