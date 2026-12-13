import { getServerSession } from 'next-auth'
import { redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { canManageInstallationCatalog } from '@/lib/installations/access'
import { installationViewerFromSession } from '@/lib/installations/http-access'
import { listInstallationCatalog, listInstallationFormTemplates } from '@/lib/installations/catalog-service'
import { CatalogManager } from '@/components/installations/catalog-manager'
import { TemplateBuilder } from '@/components/installations/template-builder'

export default async function InstallationCatalogPage() {
  const session = await getServerSession(authOptions)
  if (!session) redirect('/login')
  if (!canManageInstallationCatalog(await installationViewerFromSession(session))) redirect('/installations')
  const [catalog, templates] = await Promise.all([
    listInstallationCatalog(prisma),
    listInstallationFormTemplates(prisma),
  ])
  return (
    <div className="mx-auto max-w-[1440px] space-y-8">
      <div>
        <p className="data-label">Konfiguracja montaży</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight" style={{ color: 'var(--wd-dark)' }}>Katalog i formularze</h1>
        <p className="mt-2 max-w-2xl text-sm" style={{ color: 'var(--wd-text-muted)' }}>Zarządzaj rodzajami prac i produktami oraz przygotuj formularze dla klientów. Archiwizacja wpisu zachowuje dane już przypisane do zleceń.</p>
      </div>
      <nav aria-label="Sekcje katalogu" className="flex flex-wrap gap-2 text-sm font-bold">
        <a href="#katalog" className="rounded-lg border px-4 py-3 hover:underline">Katalog prac i produktów</a>
        <a href="#kreator" className="rounded-lg border px-4 py-3 hover:underline">Kreator formularzy</a>
      </nav>
      <div id="katalog" className="scroll-mt-24"><CatalogManager initialCatalog={catalog} /></div>
      <TemplateBuilder initialTemplates={templates} userId={session.user.id} />
    </div>
  )
}
