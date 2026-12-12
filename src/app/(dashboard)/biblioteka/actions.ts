'use server'
import { setShelf } from '@/lib/library/shelf'
import { confirmCopies } from '@/lib/library/confirm'
import { countStock } from '@/lib/library/count'
import { getServerSession } from 'next-auth'
import { revalidatePath } from 'next/cache'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { LoanError } from '@/lib/loans/service'
import { change } from '@/lib/library/service'
export async function save(form: FormData) {
  const session = await getServerSession(authOptions)
  const data: Record<string, unknown> = Object.fromEntries(form)
  if (data.kind === 'activate')
    data.links = Object.fromEntries(
      [...form].filter(([k]) => k.startsWith('item-')).map(([k, v]) => [k.slice(5), v]),
    )
  if (data.kind === 'source' && !data.target) data.target = null
  try {
    const selected = await change(prisma, session?.user.id, data)
    revalidatePath('/biblioteka')
    revalidatePath('/wyp')
    return { selected }
  } catch (e) {
    return {
      error:
        e instanceof LoanError
          ? e.message
          : (e as { code?: string }).code === 'P2002'
            ? 'Kod lub przypisanie już istnieje.'
            : 'Zapis się nie powiódł. Odśwież dane i spróbuj ponownie.',
    }
  }
}

export async function saveCount(input: unknown) {
  const session = await getServerSession(authOptions)
  try {
    await countStock(prisma, session?.user.id, input)
    revalidatePath('/biblioteka')
    revalidatePath('/wyp')
    return { error: '' }
  } catch (e) {
    return {
      error:
        e instanceof LoanError ? e.message : 'Nie udało się zapisać partii. Odśwież dane i spróbuj ponownie.',
    }
  }
}

export async function approveBatch(input: unknown) {
  const session = await getServerSession(authOptions)
  try {
    const count = await confirmCopies(prisma, session?.user.id, input)
    revalidatePath('/biblioteka')
    revalidatePath('/wyp')
    return { count }
  } catch (e) {
    return { error: e instanceof LoanError ? e.message : 'Nie udało się potwierdzić zapisu. Odśwież listę.' }
  }
}

export async function saveShelf(input: unknown) {
  const session = await getServerSession(authOptions)
  try {
    const count = await setShelf(prisma, session?.user.id, input)
    revalidatePath('/biblioteka')
    revalidatePath('/wyp')
    return { count }
  } catch (e) {
    return {
      error: e instanceof LoanError ? e.message : 'Nie udało się potwierdzić lokalizacji. Odśwież listę.',
    }
  }
}
