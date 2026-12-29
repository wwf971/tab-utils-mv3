// The bytes of a page, as the destinations need them: its gzip, its sha-256, its base64.

export async function gzipOf(page: Blob) {
  const stream = page.stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function sha256Hex(page: Blob) {
  const digest = await crypto.subtle.digest('SHA-256', await page.arrayBuffer())
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function base64Of(bytes: Uint8Array) {
  let binary = ''
  const step = 0x8000
  for (let index = 0; index < bytes.length; index += step) {
    binary += String.fromCharCode(...bytes.subarray(index, index + step))
  }
  return btoa(binary)
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
