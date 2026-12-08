import { date, itemLabel, money, numberOf, salons, snapshot, type Loan } from '@/lib/loans/model'
import css from './loans.module.css'

export function Receipt({ loan: r, version }: { loan: Loan; version: number }) {
  const { event: e, due, remaining, returned, balance } = snapshot(r, version)
  const items = !e ? r.items : e.newDue ? remaining : returned
  return (
    <article className={css.paper}>
      <div className={css.line}>
        <strong>WallDecor · {salons[r.centerId]}</strong>
        <span>
          {numberOf(r)}
          {e && ' / ' + version}
        </span>
      </div>
      <h1>
        {!e
          ? 'Wypożyczenie wzorników i katalogów'
          : e.newDue
            ? 'Zmiana terminu zwrotu'
            : returned.length
              ? 'Potwierdzenie zwrotu'
              : 'Rozliczenie kaucji'}
      </h1>
      {r.office && (
        <p>
          Biuro　<b>{r.office}</b>
        </p>
      )}
      <p>
        Klient　<b>{r.customer}</b>　 ·　 tel. {r.phone}
      </p>
      <p>
        Wydano {date(r.issued)}　 ·　 Termin zwrotu <b>{date(due)}</b>
      </p>
      {e && <p>Data potwierdzenia　{date(e.day)}</p>}
      {e?.newDue && <p>Poprzedni termin　{date(snapshot(r, version - 1).due)}</p>}
      {!!items.length && (
        <table>
          <thead>
            <tr>
              <th>Lp.</th>
              <th>
                {!e ? 'Wydane wzorniki i katalogi' : e.newDue ? 'U klienta' : 'Oddane wzorniki i katalogi'}
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, i) => (
              <tr key={item.id}>
                <td>{i + 1}</td>
                <td>{itemLabel(item)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {e && !e.newDue && (
        <p>U klienta po zwrocie　{remaining.map(itemLabel).join(', ') || 'brak wzorników'}</p>
      )}
      <p>
        {r.deposit === 0 ? 'Bez kaucji' : 'Kaucja zwrotna przy wydaniu'}　<b>{money(r.deposit)}</b> ·{' '}
        {r.method}
      </p>
      {r.deposit > 0 && e && !e.newDue && (
        <p>
          Zwrócono tym razem　{money(e.refund)} {e.method}
        </p>
      )}
      {r.deposit > 0 && e && (
        <p>
          Pozostało do rozliczenia　<b>{money(balance)}</b>
        </p>
      )}
      <p>Pracownik　{e?.staff ?? r.staff}</p>
      <div className={css.sign}>
        <span>Podpis pracownika</span>
        <span>Podpis klienta</span>
      </div>
    </article>
  )
}
