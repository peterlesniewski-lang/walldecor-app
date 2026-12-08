import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ChevronRight } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { requireKnowledgeViewer } from '@/lib/knowledge/session'
import { topicLabel } from '@/lib/knowledge/topics'
import { parseStringArray } from '@/lib/knowledge/rules'
import { cardClass, dateTime, MONO } from '@/components/knowledge/ui'
import { QuizRunner } from '@/components/training/QuizRunner'
import { buildPlanState } from '@/lib/training/plan'
import { getPassedQuizKeys, getQuizAvailability, warsawDay } from '@/lib/training/quiz'

export default async function QuizPage({ params }: { params: Promise<{ key: string }> }) {
  const viewer = await requireKnowledgeViewer()
  const { key } = await params
  const quiz = await prisma.quiz.findUnique({ where: { key } })
  if (!quiz || !quiz.active) notFound()

  const now = new Date()
  const [availability, attempts, enrollment, openAttempt] = await Promise.all([
    getQuizAvailability(prisma, viewer.id, quiz, now),
    prisma.quizAttempt.findMany({ where: { quizId: quiz.id, userId: viewer.id, submittedAt: { not: null } }, orderBy: { submittedAt: 'desc' }, take: 30 }),
    prisma.trainingEnrollment.findFirst({ where: { userId: viewer.id }, include: { plan: { include: { steps: true } }, progress: true } }),
    prisma.quizAttempt.findFirst({ where: { quizId: quiz.id, userId: viewer.id, source: 'app', submittedAt: null, attemptDay: warsawDay(now) }, select: { id: true } }),
  ])

  let lockedReason: string | null = null
  if (enrollment) {
    const state = buildPlanState(enrollment.plan.steps, enrollment.progress, await getPassedQuizKeys(prisma, viewer.id))
    const quizDay = state.days.find((day) => day.steps.some(({ step }) => step.quizKey === quiz.key))
    if (quizDay?.locked) lockedReason = `Ten quiz otworzy się po zaliczeniu: ${quizDay.missingQuizKeys.join(', ')}.`
  }
  if (!lockedReason && availability.activeQuestions === 0) lockedReason = 'Ten quiz nie ma jeszcze zatwierdzonych pytań. Pytania zatwierdza właściciel.'
  const questionCount = Math.min(quiz.questionCount, availability.activeQuestions || quiz.questionCount)

  return (
    <div className="mx-auto max-w-3xl p-6">
      <nav className="mb-5 flex items-center gap-1.5 text-sm text-gray-500">
        <Link href="/training" className="hover:text-gray-900">Szkolenie</Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="font-medium text-gray-900">{quiz.title}</span>
      </nav>

      <header className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">
          {quiz.title}
          {availability.passed && <span className="ml-3 rounded-full bg-emerald-600 px-2.5 py-1 align-middle text-xs font-bold text-white">zaliczony</span>}
        </h1>
        {quiz.description && <p className="mt-1 text-sm text-gray-600">{quiz.description}</p>}
        <p className="mt-1.5 text-xs text-[var(--wd-text-muted)]">Zakres: {parseStringArray(quiz.topics).map(topicLabel).join(', ')}</p>
        {availability.activeQuestions > 0 && availability.activeQuestions < quiz.questionCount && (
          <p className="mt-2 text-xs text-amber-800">
            W puli jest na razie {availability.activeQuestions} zatwierdzonych pytań z {quiz.questionCount} planowanych, więc podejście ma {availability.activeQuestions} pytań.
          </p>
        )}
      </header>

      <QuizRunner
        quizKey={quiz.key}
        title={quiz.title}
        questionCount={questionCount}
        passPercent={quiz.passPercent}
        attemptsLeft={availability.attemptsLeftToday}
        maxAttemptsPerDay={quiz.maxAttemptsPerDay}
        lockedReason={lockedReason}
        hasOpenAttempt={!!openAttempt}
        backHref="/training"
      />

      {attempts.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-[var(--wd-text-muted)]">Historia podejść</h2>
          <ul className={`${cardClass} divide-y divide-[var(--wd-border)]`}>
            {attempts.map((attempt) => (
              <li key={attempt.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="text-gray-700">
                  {attempt.submittedAt ? dateTime(attempt.submittedAt) : ''}
                  {attempt.source === 'manual' && <span className="ml-2 rounded bg-[var(--wd-sand)] px-1.5 py-0.5 text-xs font-semibold text-gray-900">poza aplikacją · {attempt.recordedByName}</span>}
                </span>
                <span className={`${MONO} font-medium ${attempt.passed ? 'text-emerald-700' : 'text-red-700'}`}>
                  {attempt.scorePercent !== null ? `${attempt.scorePercent}%` : '—'}
                  {attempt.source === 'app' && <span className="ml-2 text-xs text-[var(--wd-text-muted)]">{attempt.correctCount}/{attempt.total}</span>}
                  <span className="ml-2 text-xs">{attempt.passed ? 'zaliczony' : 'niezaliczony'}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
