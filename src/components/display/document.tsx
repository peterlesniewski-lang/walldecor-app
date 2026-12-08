'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react'
import type { Doc } from '@/lib/display/contract'
import { displayFile } from './client'
import css from './display.module.css'

export function DocumentPages({
  doc,
  scope,
  assetVersion,
  onFailure,
  onReady,
}: {
  doc: Doc
  scope: 'staff' | 'tablet'
  assetVersion?: string
  onFailure?: () => void
  onReady?: () => void
}) {
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const [error, setError] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const canNavigate = doc.pages > 1

  function move(delta: number) {
    setLoaded(false)
    setError(false)
    setPage((current) => current + delta)
  }

  return (
    <section className={css.viewer} aria-label="Podgląd dokumentu">
      <div className={css.viewerControls}>
        <div className={css.inline}>
          {canNavigate && (
            <button
              type="button"
              className={css.icon}
              onClick={() => move(-1)}
              disabled={page === 1}
              aria-label="Poprzednia strona"
            >
              <ChevronLeft size={18} />
            </button>
          )}
          <span aria-live="polite">
            Strona {page} / {doc.pages}
          </span>
          {canNavigate && (
            <button
              type="button"
              className={css.icon}
              onClick={() => move(1)}
              disabled={page >= doc.pages}
              aria-label="Następna strona"
            >
              <ChevronRight size={18} />
            </button>
          )}
        </div>
        <div className={css.inline}>
          <button
            type="button"
            className={css.icon}
            onClick={() => setZoom((z) => z - 25)}
            disabled={zoom <= 100}
            aria-label="Pomniejsz"
          >
            <Minus size={17} />
          </button>
          <span>{zoom}%</span>
          <button
            type="button"
            className={css.icon}
            onClick={() => setZoom((z) => z + 25)}
            disabled={zoom >= 250}
            aria-label="Powiększ"
          >
            <Plus size={17} />
          </button>
        </div>
      </div>
      <div className={css.previewPort} tabIndex={0} aria-label="Przewijanie dokumentu">
        {!loaded && !error && (
          <p className={css.viewerMessage} role="status">
            Wczytywanie strony…
          </p>
        )}
        {error && (
          <div className={css.viewerMessage} role="alert">
            <p>Nie można wczytać strony dokumentu.</p>
            <button
              type="button"
              onClick={() => {
                setError(false)
                setRefresh((n) => n + 1)
              }}
            >
              Spróbuj ponownie
            </button>
          </div>
        )}
        {/* The authenticated image endpoint renders static document pages and sets no-store. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={page + ':' + refresh}
          hidden={error}
          src={displayFile(scope, { doc: doc.id, kind: 'page', page }, (assetVersion ?? '') + ':' + refresh)}
          alt={'Strona ' + page + ' dokumentu „' + doc.title + '”'}
          draggable={false}
          style={{ width: zoom + '%', minWidth: zoom + '%' }}
          onLoad={() => {
            setLoaded(true)
            setError(false)
            onReady?.()
          }}
          onError={() => {
            setError(true)
            onFailure?.()
          }}
        />
      </div>
    </section>
  )
}
