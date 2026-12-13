import { describe, expect, it } from 'vitest'
import { requiresProxySession } from '@/proxy'

describe('public wallpaper preparation guide', () => {
  it('only exempts the exact guide path from login', () => {
    for (const path of ['/przygotowanie-sciany', '/przygotowanie-sciany/']) {
      expect(requiresProxySession(path), path).toBe(false)
    }
    for (const path of ['/przygotowanie-sciany/klient', '/przygotowanie-sciany-test', '/api/przygotowanie-sciany', '/installations', '/api/installations']) {
      expect(requiresProxySession(path), path).toBe(true)
    }
  })
})
