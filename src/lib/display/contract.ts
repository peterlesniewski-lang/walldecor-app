// Shared transport. All dates ISO strings. IDs opaque strings except numeric loan IDs and versions.
export type Center = 'PUL' | 'JAG'
export type Purpose = 'preview' | 'receipt' | 'order'
export type Mode = 'show' | 'sign'
export type Phase =
  | 'sent'
  | 'shown'
  | 'sign'
  | 'saving'
  | 'signed'
  | 'correction'
  | 'refused'
  | 'cancelled'
  | 'expired'
  | 'closed'
export type Doc = {
  id: string
  title: string
  center: Center
  purpose: Purpose
  statement: string
  pages: number
  hash: string
  createdAt: string
  author: string
  loan?: number
  version?: number
  signer?: string
  signedAt?: string
  status: string
}
export type Active = {
  id: string
  revision: number
  phase: Phase
  doc: Doc
  expiresAt: string
  grant?: { token: string; expiresAt: string }
  shownAt?: string
}
export type Station = {
  id: string
  name: string
  online: boolean
  paired: boolean
  busy: boolean
  active?: Active
}
export type Panel = {
  centers: Center[]
  center: Center
  enabled: boolean
  admin: boolean
  manage: boolean
  stations: Station[]
  docs: Doc[]
  more: boolean
}
export type StaffCommand =
  | { op: 'panel'; center?: Center; search?: string; offset?: number }
  | { op: 'enable'; center: Center; enabled: boolean }
  | { op: 'create'; center: Center; name: string }
  | { op: 'pair'; center: Center; station: string; code: string }
  | { op: 'disconnect' | 'clear'; center: Center; station: string }
  | { op: 'loan'; center: Center; loan: number; version: number }
  | { op: 'upload'; center: Center; title: string; purpose: Purpose; loan?: number }
  | { op: 'send'; center: Center; station: string; doc: string; mode: Mode }
  | { op: 'request' | 'retry'; center: Center; station: string; session: string; revision: number }
  | { op: 'qr'; center: Center; station: string; doc: string }
  | { op: 'revoke'; center: Center; doc: string }
export type TabletCommand =
  | { op: 'pairStart' | 'poll' }
  | { op: 'shown' | 'extend' | 'close' | 'correct' | 'refuse' | 'retry'; session: string; revision: number }
  | { op: 'sign'; session: string; revision: number; signer: string; signature: string }
export type Tablet = {
  paired: boolean
  code?: string
  expiresAt?: string
  station?: string
  center?: Center
  active?: Active
}
export type PhoneCommand = { op: 'redeem'; token: string } | { op: 'status' }
export type Phone = { ready: boolean; expiresAt?: string }
export type Download = { bytes: Uint8Array; mime: 'application/pdf' | 'image/png'; name: string }
export type Asset = { doc: string; kind: 'page' | 'pdf' | 'original'; page?: number } // pages 1-based
// POST /api/display/staff JSON or multipart FormData fields command (JSON upload) and file.
// panel returns Panel, loan/upload return Doc, other staff ops return {ok:true}. Poll panel for changes.
// POST /api/display/tablet JSON returns Tablet, /api/display/phone JSON returns Phone.
// GET /api/display/{staff|tablet|phone}/file?doc=...&kind=page&page=1 (or kind=pdf/original). Phone no query.
// Failures non-2xx {error:string}. QR URL location.origin+'/odbior#'+token. Signature PNG data URL.
// Same-origin credentials. Every POST requires header X-Display: 1. No service worker caching.
