import { getServerSession } from 'next-auth'
import { notFound, redirect } from 'next/navigation'
import { authOptions } from '@/lib/auth'
import type { KnowledgeActor } from '@/lib/knowledge/rules'

/** The signed-in person as the knowledge/training actor; null for installers and guests. */
export async function getKnowledgeActor(): Promise<KnowledgeActor | null> {
  const session = await getServerSession(authOptions)
  if (!session || session.user.role === 'INSTALLER') return null
  return { id: session.user.id, name: session.user.name ?? session.user.username ?? 'Użytkownik', role: session.user.role }
}

/** For pages: guests go to login, installers get 404 (same boundary as the Business Wiki). */
export async function requireKnowledgeViewer(): Promise<KnowledgeActor> {
  const session = await getServerSession(authOptions)
  if (!session) redirect('/login')
  if (session.user.role === 'INSTALLER') notFound()
  return { id: session.user.id, name: session.user.name ?? session.user.username ?? 'Użytkownik', role: session.user.role }
}
