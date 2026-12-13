'use client'

import Link from 'next/link'
import { useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, Info, MapPin, Navigation, Ruler } from 'lucide-react'
import type { InstallerInstallationOrderView } from '@/lib/installations/order-presenter'
import type { InstallerTechnicalAnswer } from '@/lib/installations/installer-technical'
import type { VisitIssue } from '@/lib/installations/installer-visit-issues'
import { formatWarsawDateTime } from '@/lib/installations/visit-time'
import type { InstallationVisitValue } from './installation-visits-panel'
import type { RoomScopeEditor } from './room-scope-editor'
import { InstallerProtocolPanel, type AcceptanceCandidate } from './installer-protocol-panel'
import { InstallerVisitIssues } from './installer-visit-issues'
import css from './installer-work.module.css'

type Rooms = NonNullable<Parameters<typeof RoomScopeEditor>[0]['initialRooms']>
type Measurement = Rooms[number]['scopes'][number]['measurements'][number]
const statuses: Record<string, string> = {
  DRAFT: 'Wizyta w przygotowaniu',
  CONFIRMED: 'Wizyta potwierdzona',
  CANCELLED: 'Wizyta odwołana',
  COMPLETED: 'Wizyta zakończona',
}
const factors: Record<string, number> = { MM: 1000, CM: 100, M: 1 }
const units: Record<string, string> = { MM: 'mm', CM: 'cm', M: 'm', M2: 'm²', MB: 'mb', SZT: 'szt.' }
function area(m: Measurement) {
  const amount = Number(m.value.toString().replace(',', '.'))
  if (m.unit === 'M2') return amount
  if (m.kind !== 'RECTANGLE' || !m.secondaryValue || !factors[m.unit]) return null
  return (amount * Number(m.secondaryValue.toString().replace(',', '.'))) / factors[m.unit] ** 2
}
function dimensions(m: Measurement) {
  const second = m.secondaryValue?.toString()
  return (
    [m.value.toString(), second].filter(Boolean).join(' × ').replaceAll('.', ',') +
    ' ' +
    (units[m.unit] ?? m.unit)
  )
}
function visitTime(visit: InstallationVisitValue) {
  if (!visit.startsAt) return 'Termin nieustalony'
  const start = formatWarsawDateTime(visit.startsAt)
  if (!visit.endsAt) return start
  const end = formatWarsawDateTime(visit.endsAt)
  return start + ' – ' + (start.slice(0, 10) === end.slice(0, 10) ? end.slice(-5) : end)
}

function ScopeList({ rooms }: { rooms: Rooms }) {
  const scopes = rooms.flatMap((room) => room.scopes)
  const values = scopes.flatMap((scope) => scope.measurements.map(area))
  const complete =
    scopes.length > 0 &&
    scopes.every((scope) => scope.measurements.length > 0) &&
    values.every((value) => value !== null && Number.isFinite(value))
  const total = complete ? values.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null
  return (
    <section id="scope" aria-label="Zakres prac">
      <div className={css.heading}>
        <h2>Zakres prac</h2>
        {total !== null && <span>{total.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} m²</span>}
      </div>
      {!scopes.length && <p>Salon nie przypisał jeszcze żadnych prac.</p>}
      {rooms
        .filter((room) => room.scopes.length)
        .map((room) => (
          <div key={room.id} className={css.room}>
            <h3>{room.name}</h3>
            {room.scopes.map((scope) => (
              <div key={scope.id} className={css.scope}>
                <strong>{scope.name}</strong>
                {scope.scopeProducts.map((product) => (
                  <p key={product.id}>
                    {[
                      product.manufacturerSnapshot,
                      product.collectionSnapshot,
                      product.productNameSnapshot,
                      product.productCodeSnapshot,
                      product.batchSnapshot && 'Partia ' + product.batchSnapshot,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                ))}
                {scope.measurements.map((m) => (
                  <div className={css.measure} key={m.id}>
                    <Ruler />
                    {m.elementName}
                    <b>{dimensions(m)}</b>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ))}
    </section>
  )
}

export function InstallerWorkCard({
  order,
  rooms,
  visits,
  candidates,
  technical,
  issues,
}: {
  order: InstallerInstallationOrderView
  rooms: Rooms
  visits: InstallationVisitValue[]
  candidates: AcceptanceCandidate[]
  technical: InstallerTechnicalAnswer[]
  issues: VisitIssue[]
}) {
  const [openedAt] = useState(() => Date.now())
  const archived = Boolean(order.archivedAt) || order.status === 'ARCHIVED'
  const active = visits.filter((visit) => visit.status === 'CONFIRMED')
  const held = new Set(issues.filter((issue) => !issue.resolution).map((issue) => issue.visitId))
  const current =
    active.find((visit) => held.has(visit.id)) ??
    active.find((visit) => !visit.endsAt || new Date(visit.endsAt).getTime() >= openedAt) ??
    active.at(-1) ??
    visits.at(-1)
  const address =
    [order.addressStreet, order.addressBuildingNumber].filter(Boolean).join(' ') +
    (order.addressApartmentNumber ? '/' + order.addressApartmentNumber : '') +
    ', ' +
    order.addressPostalCode +
    ' ' +
    order.addressCity
  const ownScopes = rooms.flatMap((room) => room.scopes.map((scope) => ({ room, scope })))
  const work = [
    ...new Set(
      ownScopes
        .filter(({ scope }) => !current || current.scopeIds.includes(scope.id))
        .map(({ scope }) => scope.name),
    ),
  ]
  const stopped = current && held.has(current.id)
  return (
    <div className={`${css.theme} ${css.page}`}>
      <nav className={css.nav} aria-label="Nawigacja montażysty">
        <Link href="/installations">
          <ArrowLeft /> Wróć do kart
        </Link>
        <Link href="/installations/instrukcje">
          <BookOpen /> Instrukcje montaży
        </Link>
      </nav>
      <header className={css.hero}>
        <div>
          <div className={css.kicker}>
            Wizyta / {current?.participants[0]?.name || 'Ekipa'} · {order.number}
          </div>
          <h1>{work.length === 1 ? work[0] : 'Karta montażu'}</h1>
          {current && <p>{visitTime(current)}</p>}
        </div>
        <span className={stopped ? css.warning : css.status}>
          {archived
            ? 'Karta zarchiwizowana'
            : stopped
              ? 'Wstrzymano'
              : current
                ? (statuses[current.status] ?? 'Sprawdź termin')
                : 'Brak przypisanej wizyty'}
        </span>
      </header>
      <div className={css.grid}>
        <div className={css.stack}>
          <section className={css.panel}>
            <h2>
              <MapPin />
              {address}
            </h2>
            <h3 className={css.client}>{order.client.name}</h3>
            <div className={css.actions}>
              <a
                className={css.secondary}
                target="_blank"
                rel="noreferrer"
                href={'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(address)}
              >
                <Navigation /> Nawiguj
              </a>
              <a className={css.secondary} href="#acceptance">
                Protokoły odbioru <ArrowRight />
              </a>
            </div>
            <hr />
            <ScopeList rooms={rooms} />
          </section>
        </div>
        <div className={css.stack}>
          <section className={css.panel}>
            <h2>
              <Info /> Ważne dla ekipy
            </h2>
            {rooms.map((room) => {
              const details = technical.filter((answer) => answer.roomId === room.id)
              return (
                details.length > 0 && (
                  <div className={css.technical} key={room.id}>
                    <h3>{room.name}</h3>
                    <dl>
                      {details.map((answer) => (
                        <div key={answer.key}>
                          <dt>{answer.label}</dt>
                          <dd className={answer.highlight ? css.highlight : undefined}>{answer.value}</dd>
                        </div>
                      ))}
                    </dl>
                    {details.filter(answer => answer.decision).map(answer => (
                      <div key={answer.key} className={css.salonDecision}>
                        <span>Ustalenie salonu</span>
                        <strong>{answer.decision}</strong>
                      </div>
                    ))}
                  </div>
                )
              )
            })}
            {technical.length > 0 && <small>Odpowiedzi klienta pochodzą z ostatniego wysłanego formularza.</small>}
            <p>
              Opiekun · {order.primaryEmployee.firstName} {order.primaryEmployee.lastName}
              <br />
              Zastępca · {order.backupEmployee.firstName} {order.backupEmployee.lastName}
            </p>
          </section>
          <section className={css.panel} id="visits">
            <h2>
              <CalendarDays /> Wizyty i terminy
            </h2>
            {!visits.length && <p>Gdy salon przypisze Ci wizytę, zobaczysz tu jej termin i zakres.</p>}
            {visits.map((visit) => (
              <article key={visit.id} className={css.visit}>
                <strong>{visitTime(visit)}</strong>
                <small>
                  {held.has(visit.id) ? 'Wstrzymano' : statuses[visit.status]}
                  {visit.syncState.status === 'SYNCED'
                    ? ' · W Google Calendar'
                    : visit.syncState.status === 'ATTENTION'
                      ? ' · Kalendarz wymaga uwagi'
                      : visit.syncState.status === 'PENDING'
                        ? ' · Oczekuje na synchronizację'
                        : ''}
                </small>
                <p>
                  {ownScopes
                    .filter(({ scope }) => visit.scopeIds.includes(scope.id))
                    .map(({ scope, room }) => room.name + ' — ' + scope.name)
                    .join(' · ')}
                </p>
                <InstallerVisitIssues
                  orderId={order.id}
                  visits={[visit]}
                  issues={issues}
                  canReport={!archived}
                />
              </article>
            ))}
          </section>
        </div>
      </div>
      <InstallerProtocolPanel
        orderId={order.id}
        candidates={candidates.map((candidate) =>
          held.has(candidate.visitId) && (!candidate.status || candidate.status === 'DRAFT')
            ? { ...candidate, blockedReason: 'Wstrzymano do czasu decyzji salonu.' }
            : candidate,
        )}
      />
    </div>
  )
}
