'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Asset } from '@/lib/display/contract'

export const centerNames = { PUL: 'Puławska', JAG: 'Jagiellońska' } as const
const stamp = new Intl.DateTimeFormat('pl-PL', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Europe/Warsaw',
})

export function formatStamp(s: string) {
  return stamp.format(new Date(s))
}

export class DisplayRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message)
  }
}

export async function callDisplay<R>(
  scope: 'staff' | 'tablet' | 'phone',
  command: object | FormData,
  signal?: AbortSignal,
): Promise<R> {
  const multipart = command instanceof FormData
  const response = await fetch('/api/display/' + scope, {
    method: 'POST',
    headers: { 'X-Display': '1', ...(multipart ? {} : { 'Content-Type': 'application/json' }) },
    body: multipart ? command : JSON.stringify(command),
    cache: 'no-store',
    credentials: 'same-origin',
    signal,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    throw new DisplayRequestError(
      data && typeof data.error === 'string' ? data.error : 'Nie udało się połączyć. Spróbuj ponownie.',
      response.status,
    )
  }
  return data as R
}

export function displayFile(scope: 'staff' | 'tablet', asset: Asset, revision?: string) {
  const query = new URLSearchParams({ doc: asset.doc, kind: asset.kind })
  if (asset.page !== undefined) query.set('page', String(asset.page))
  if (revision !== undefined) query.set('ref', revision)
  return '/api/display/' + scope + '/file?' + query
}

/** One request at a time. Cancel polling when scope changes or the page loses visibility. */
export function useDisplayPoll<T>(
  read: (signal: AbortSignal) => Promise<T>,
  wait: (data: T | null) => number,
  onData: (data: T) => void,
  onError: (error: unknown) => void,
  mount = true,
) {
  const callbacks = useRef({ read, wait, onData, onError })
  const refresh = useRef<() => void>(() => {})
  useEffect(() => {
    callbacks.current = { read, wait, onData, onError }
  }, [read, wait, onData, onError])
  useEffect(() => {
    if (!mount) return
    let disposed = false
    let current: AbortController | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    async function check() {
      if (disposed || document.visibilityState === 'hidden') return
      clearTimeout(timeout)
      current?.abort()
      const request = new AbortController()
      current = request
      let value: T | null = null
      let timedOut = false
      const requestDeadline = setTimeout(() => {
        timedOut = true
        request.abort()
      }, 12_000)
      try {
        value = await callbacks.current.read(request.signal)
        if (!request.signal.aborted && !disposed) callbacks.current.onData(value)
      } catch (error) {
        if ((!request.signal.aborted || timedOut) && !disposed && current === request)
          callbacks.current.onError(error)
      } finally {
        clearTimeout(requestDeadline)
      }
      if ((!request.signal.aborted || timedOut) && !disposed && current === request) {
        timeout = setTimeout(check, callbacks.current.wait(value))
      }
    }
    function visibility() {
      if (document.visibilityState === 'hidden') {
        current?.abort()
        clearTimeout(timeout)
      } else void check()
    }
    refresh.current = () => {
      void check()
    }
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pageshow', visibility)
    window.addEventListener('online', visibility)
    void check()
    return () => {
      disposed = true
      current?.abort()
      clearTimeout(timeout)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pageshow', visibility)
      window.removeEventListener('online', visibility)
    }
  }, [mount])
  return useCallback(() => refresh.current(), [])
}

export function useRemaining(expiresAt: string | undefined) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!expiresAt) return
    const update = () => setNow(Date.now())
    const timer = setInterval(update, 500)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [expiresAt])
  return expiresAt ? Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000)) : 0
}

export function readMessage(error: unknown) {
  return error instanceof DisplayRequestError ? error.message : 'Brak połączenia. Spróbuj ponownie.'
}
