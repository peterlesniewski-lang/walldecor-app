import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { salons } from '@/lib/loans/model'

export function SalonPicker({
  module,
  copy,
  combined,
}: {
  module: 'cashier' | 'wyp'
  copy?: number
  combined?: boolean
}) {
  const title = module === 'cashier' ? 'Kasa salonu' : 'Wypożyczenia wzorników'
  return (
    <section className="mx-auto mt-8 max-w-2xl border-l-4 border-[#213c34] bg-[#f7f5ef] p-6 sm:mt-16 sm:p-10">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#93431d]">{title}</p>
      <h1 className="my-5 font-serif text-3xl tracking-tight text-[#213c34] sm:text-4xl">
        W którym salonie dzisiaj pracujesz?
      </h1>
      <div className="grid gap-3 sm:grid-cols-2">
        {Object.entries(salons).map(([id, name]) => (
          <Link
            key={id}
            href={`/${module}?salon=${id}${copy ? '&copy=' + copy : ''}`}
            className="group flex items-center justify-between border border-[#cbc7ba] bg-white px-5 py-6 text-lg font-semibold text-[#213c34] transition-colors hover:bg-[#213c34] hover:text-white focus-visible:outline-2"
          >
            {name}
            <ArrowUpRight aria-hidden size={19} />
          </Link>
        ))}
      </div>
      {combined && (
        <Link className="mt-5 inline-block text-sm underline" href="/wyp?salon=ALL">
          Rejestr obu salonów
        </Link>
      )}
    </section>
  )
}
