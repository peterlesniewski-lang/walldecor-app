'use server'
import { getServerSession } from 'next-auth'
import { revalidatePath } from 'next/cache'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { addContact, LoanError, record } from '@/lib/loans/service'

export async function saveLoan(input: unknown, center?: string) {
  const session = await getServerSession(authOptions)
  try {
    const loan = await record(prisma, session?.user.id, input, center)
    revalidatePath('/wyp')
    revalidatePath('/biblioteka')
    return { loan }
  } catch (error) {
    return {
      fields: error instanceof LoanError ? error.fields : undefined,
      error:
        error instanceof LoanError
          ? error.message
          : 'Nie udało się potwierdzić zapisu. Odśwież rejestr przed ponowną próbą.',
    }
  }
}

export async function saveContact(input: unknown, center: string) {
  const session = await getServerSession(authOptions)
  try {
    await addContact(prisma, session?.user.id, input, center)
    revalidatePath('/wyp')
    return { error: '' }
  } catch (e) {
    return {
      error:
        e instanceof LoanError ? e.message : 'Nie udało się potwierdzić zapisu. Sprawdź historię kontaktu.',
    }
  }
}
