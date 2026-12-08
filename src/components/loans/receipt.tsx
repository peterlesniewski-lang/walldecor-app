import type { Loan } from '@/lib/loans/model'
import { receiptModel } from '@/lib/loans/receipt-model'
import css from './loans.module.css'

export function Receipt({ loan, version }: { loan: Loan; version: number }) {
  const r = receiptModel(loan, version)
  return (
    <article className={css.paper}>
      <div className={css.line}>
        <strong>WallDecor · {r.salon}</strong>
        <span>{r.number}</span>
      </div>
      <h1>{r.title}</h1>
      {r.office && (
        <p>
          Biuro　<b>{r.office}</b>
        </p>
      )}
      <p>
        Klient　<b>{r.customer}</b>　 ·　 tel. {r.phone}
      </p>
      <p>
        Wydano {r.issued}　 ·　 Termin zwrotu <b>{r.due}</b>
      </p>
      {r.confirmed && <p>Data potwierdzenia　{r.confirmed}</p>}
      {r.previousDue && <p>Poprzedni termin　{r.previousDue}</p>}
      {!!r.items.length && (
        <table>
          <thead>
            <tr>
              <th>Lp.</th>
              <th>{r.itemHeading}</th>
            </tr>
          </thead>
          <tbody>
            {r.items.map((item, i) => (
              <tr key={item.id}>
                <td>{i + 1}</td>
                <td>{item.label}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {r.remaining && <p>U klienta po zwrocie　{r.remaining}</p>}
      <p>
        {r.depositLabel}　<b>{r.deposit}</b> · {r.method}
      </p>
      {r.refund && <p>Zwrócono tym razem　{r.refund}</p>}
      {r.balance && (
        <p>
          Pozostało do rozliczenia　<b>{r.balance}</b>
        </p>
      )}
      <p>Pracownik　{r.staff}</p>
      <div className={css.sign}>
        <span>Podpis pracownika</span>
        <span>Podpis klienta</span>
      </div>
    </article>
  )
}
