import type { Metadata } from 'next'
import { TabletScreen } from '@/components/display/tablet'

export const metadata: Metadata = {
  title: 'Ekran klienta · WallDecor',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default function TabletPage() {
  return <TabletScreen />
}
