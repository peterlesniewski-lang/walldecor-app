// Local/one-off run of the customer-service knowledge import (the same code as the ADMIN button
// in /knowledge/rules). Create-only, so it is safe to repeat.
//   node --no-warnings --preserve-symlinks --import tsx scripts/import-customer-service-knowledge.ts
import { PrismaClient } from '../src/generated/prisma'
import { importCustomerServiceKnowledge } from '../src/lib/knowledge/import'

async function main() {
  const db = new PrismaClient()
  try {
    const admin = await db.user.findFirst({ where: { role: 'ADMIN', isActive: true }, orderBy: { createdAt: 'asc' } })
    if (!admin) throw new Error('Brak aktywnego konta ADMIN: import zapisuje autora każdej zasady.')
    const report = await importCustomerServiceKnowledge(db, { id: admin.id, name: admin.name ?? admin.email, role: 'ADMIN' })
    console.log(JSON.stringify(report, null, 2))
  } finally {
    await db.$disconnect()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
