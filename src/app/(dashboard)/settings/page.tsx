import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { CsvCostsPanel } from '@/components/shared/csv-costs-panel'
import { CsvRevenuePanel } from '@/components/shared/csv-revenue-panel'
import { CsvColumnMapper } from '@/components/shared/csv-column-mapper'
import { CashThresholdsForm } from '@/components/shared/cash-thresholds-form'
import { KsefSettingsForm } from '@/components/shared/ksef-settings-form'
import { KsefCutoverMaintenance } from '@/components/shared/ksef-cutover-maintenance'
import { VisitFeeSettingsPanel } from '@/components/installations/visit-fee-settings-panel'
import { CalendarSettingsPanel } from '@/components/installations/calendar-settings-panel'
import { canManageInstallationCatalog, isInstallationViewerAuthorized } from '@/lib/installations/access'
import { installationViewerFromSession } from '@/lib/installations/http-access'

export default async function SettingsPage() {
  const session = await getServerSession(authOptions)
  if (!session) redirect('/login')
  const viewer = await installationViewerFromSession(session)
  if (!isInstallationViewerAuthorized(viewer)) redirect('/dashboard')
  const userRole = viewer.role

  return (
    <div className="space-y-10 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold mb-1" style={{ color: 'var(--wd-dark)' }}>
          Ustawienia
        </h1>
        <p className="text-sm" style={{ color: 'var(--muted-foreground)' }}>
          Import i eksport danych finansowych w formacie CSV.
        </p>
      </div>

      <section className="space-y-4">
        <div className="border-b border-[var(--wd-border)] pb-3">
          <h2 className="text-base font-semibold" style={{ color: 'var(--wd-dark)' }}>
            Import / Eksport — Koszty
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">Plan budżetowy i wykonanie kosztów</p>
        </div>
        <CsvCostsPanel userRole={userRole} />
      </section>

      <section className="space-y-4">
        <div className="border-b border-[var(--wd-border)] pb-3">
          <h2 className="text-base font-semibold" style={{ color: 'var(--wd-dark)' }}>
            Import / Eksport — Przychody
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">Rzeczywiste miesięczne obroty brutto po korektach</p>
        </div>
        <CsvRevenuePanel userRole={userRole} />
      </section>

      <section className="space-y-4">
        <div className="border-b border-[var(--wd-border)] pb-3">
          <h2 className="text-base font-semibold" style={{ color: 'var(--wd-dark)' }}>
            Import z mapowaniem kolumn
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            Wgraj dowolny plik CSV i przypisz jego kolumny do pól systemu
          </p>
        </div>
        <CsvColumnMapper userRole={userRole} />
      </section>

      {canManageInstallationCatalog(viewer) && (
        <section className="space-y-4">
          <div className="border-b border-[var(--wd-border)] pb-3">
            <h2 className="text-base font-semibold" style={{ color: 'var(--wd-dark)' }}>
              Montaże — klauzula podjazdu
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">Wersjonowana kwota i tekst wymagające zapisu zatwierdzenia prawnego</p>
          </div>
          <VisitFeeSettingsPanel />
        </section>
      )}

      {userRole === 'ADMIN' && (
        <section className="space-y-4">
          <div className="border-b border-[var(--wd-border)] pb-3">
            <h2 className="text-base font-semibold" style={{ color: 'var(--wd-dark)' }}>
              Montaże — Google Calendar
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Bezpieczny odczyt gotowości synchronizacji wizyt z firmowym kalendarzem
            </p>
          </div>
          <CalendarSettingsPanel />
        </section>
      )}

      {userRole === 'ADMIN' && (
        <section className="space-y-4">
          <div className="border-b border-[var(--wd-border)] pb-3">
            <h2 className="text-base font-semibold" style={{ color: 'var(--wd-dark)' }}>
              KSeF — połączenie
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Token, NIP i zakres synchronizacji faktur kosztowych
            </p>
          </div>
          <KsefSettingsForm />
          <KsefCutoverMaintenance />
        </section>
      )}

      {userRole === 'ADMIN' && (
        <section className="space-y-4">
          <div className="border-b border-[var(--wd-border)] pb-3">
            <h2 className="text-base font-semibold" style={{ color: 'var(--wd-dark)' }}>
              Cash Flow — progi stanu finansów
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Kwoty netto (saldo rachunków − niezapłacone faktury dostawców z KSeF) definiujące ocenę stanu finansów firmy
            </p>
          </div>
          <CashThresholdsForm />
        </section>
      )}

      {userRole === 'ADMIN' && (
        <section className="space-y-4">
          <div className="border-b border-[var(--wd-border)] pb-3">
            <h2 className="text-base font-semibold" style={{ color: 'var(--wd-dark)' }}>
              Moduł HR
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Godziny pracy, soboty, próg nadgodzin
            </p>
          </div>
          <Link
            href="/settings/hr"
            className="inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-80"
            style={{ background: 'var(--wd-dark)', color: '#fff' }}
          >
            Konfiguruj ustawienia HR →
          </Link>
        </section>
      )}

      {userRole === 'ADMIN' && (
        <section className="space-y-4">
          <div className="border-b border-[var(--wd-border)] pb-3">
            <h2 className="text-base font-semibold" style={{ color: 'var(--wd-dark)' }}>
              Użytkownicy i dostęp
            </h2>
            <p className="text-xs text-gray-400 mt-0.5">
              Zarządzaj kontami użytkowników, rolami i blokadami dostępu
            </p>
          </div>
          <Link
            href="/settings/users"
            className="inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-80"
            style={{ background: 'var(--wd-dark)', color: '#fff' }}
          >
            Zarządzaj użytkownikami →
          </Link>
          <Link
            href="/settings/visibility"
            className="ml-3 inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-80"
            style={{ background: '#fff', color: 'var(--wd-dark)', border: '1px solid var(--wd-border)' }}
          >
            Widoczność operacyjna →
          </Link>
        </section>
      )}
    </div>
  )
}
