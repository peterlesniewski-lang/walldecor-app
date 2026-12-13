// @vitest-environment node
import { expect, it } from 'vitest'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { encryptedPhotoStore } from '@/lib/installation-media/photo-store'
import sharp from 'sharp'

it('re-encodes and encrypts real photos, authenticates reads and rejects malformed images', async () => {
  const dir = await realpath(await mkdtemp('/tmp/wd-installation-photo-test-'))
  try {
    const key = randomBytes(32).toString('base64')
    const store = encryptedPhotoStore(dir, key)
    const bytes = await readFile('public/przygotowanie-sciany/poradnik/3.webp')
    const input = { fileId: randomUUID(), jobId: 'test', contentType: 'image/webp', bytes }
    const result = await store.upload(input)
    const fresh = encryptedPhotoStore(dir, key)
    const response = await fresh.download(input.fileId, result)
    const decoded = Buffer.from(await response.arrayBuffer())
    expect((await sharp(decoded).metadata()).format).toBe('webp')
    const encrypted = await readFile(dir + '/' + input.fileId + '.wdp')
    expect(encrypted.includes(decoded)).toBe(false)
    await expect(fresh.upload(input)).rejects.toThrow()
    await expect(fresh.download(input.fileId, { sha256: 'wrong' })).rejects.toThrow()
    await expect(fresh.download('../foo')).rejects.toThrow()
    await expect(fresh.upload({ ...input, bytes: Buffer.from('not an image') })).rejects.toThrow()
    await expect(fresh.upload({ ...input, contentType: 'application/pdf' })).rejects.toThrow()
    encrypted[32] ^= 1
    await writeFile(dir + '/' + input.fileId + '.wdp', encrypted)
    await expect(fresh.download(input.fileId, result)).rejects.toThrow()
    await fresh.remove(input.fileId)
    await expect(fresh.download(input.fileId, result)).rejects.toThrow()
  } finally { await rm(dir, { recursive: true, force: true }) }
})
