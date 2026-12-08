import type { Metadata } from 'next'
import { PhoneDownload } from '@/components/display/phone'

export const metadata: Metadata = {
  title: 'Odbierz dokument · WallDecor',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
}

export default function PhonePage() {
  return <PhoneDownload />
}
