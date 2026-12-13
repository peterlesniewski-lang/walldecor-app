import type { Metadata } from 'next'
import { StandaloneGuide } from '@/components/installations/preparation-guide/standalone-guide'

export const metadata: Metadata = {
  title: 'Jak przygotować ścianę przed tapetowaniem? | WallDecor',
  description: 'Siedem punktów przed montażem tapety, instrukcja gruntowania i lista do wydrukowania.',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default function PreparationPage() {
  return <StandaloneGuide />
}
