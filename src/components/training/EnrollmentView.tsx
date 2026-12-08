import Link from 'next/link'
import { prisma } from '@/lib/prisma'
import { isKnowledgeManager, type KnowledgeActor } from '@/lib/knowledge/rules'
import { cardClass, dateOnly, MONO } from '@/components/knowledge/ui'
import { isAppOnlyStep, plannedDate } from '@/lib/training/plan'
import { warsawDay } from '@/lib/training/quiz'
import { getEnrollmentView } from '@/lib/training/service'
import { AssessmentList, BackfillForm, GoalList, ReadinessButton, SimulationForm, type AssessmentView } from './MentorPanel'
import { PlanView, type PlanDayView, type QuizInfo } from './PlanView'

const SALONS: Record<string, string> = { JAG: 'Jagiellońska', PUL: 'Puławska' }
const dayLabel = (date: Date) => new Intl.DateTimeFormat('pl-PL', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' }).format(date)

/** The whole training of one person: plan, quiz results, mentor assessments, goals. */
export async function EnrollmentView({ enrollmentId, viewer }: { enrollmentId: string; viewer: KnowledgeActor }) {
  const now = new Date()
  const view = await getEnrollmentView(prisma, enrollmentId, viewer, now)
  if (!view) return null
  const { enrollment, state, workingDay } = view
  const isMentor = isKnowledgeManager(viewer)
  const isOwner = enrollment.userId === viewer.id

  const [person, mentor, quizzes, attempts] = await Promise.all([
    prisma.user.findUnique({ where: { id: enrollment.userId }, select: { name: true } }),
    enrollment.mentorId ? prisma.user.findUnique({ where: { id: enrollment.mentorId }, select: { name: true } }) : null,
    prisma.quiz.findMany({ where: { active: true }, orderBy: { order: 'asc' } }),
    prisma.quizAttempt.findMany({
      where: { userId: enrollment.userId, submittedAt: { not: null } },
      orderBy: { submittedAt: 'desc' },
      include: { quiz: { select: { key: true, title: true } } },
    }),
  ])

  const quizInfo: Record<string, QuizInfo> = {}
  for (const quiz of quizzes) {
    const own = attempts.filter((attempt) => attempt.quiz.key === quiz.key)
    const passed = own.filter((attempt) => attempt.passed)
    const scores = own.map((attempt) => attempt.scorePercent).filter((score): score is number => score !== null)
    quizInfo[quiz.key] = {
      key: quiz.key,
      title: quiz.title,
      passed: passed.length > 0,
      passedOutsideApp: passed.length > 0 && passed.every((attempt) => attempt.source === 'manual'),
      bestScore: scores.length ? Math.max(...scores) : null,
      questionCount: quiz.questionCount,
      passPercent: quiz.passPercent,
    }
  }

  const days: PlanDayView[] = state.days.map((day) => {
    const planned = plannedDate(enrollment.startDate, day.day)
    return {
      day: day.day,
      week: day.week,
      dateLabel: dayLabel(planned),
      plannedIso: planned.toISOString().slice(0, 10),
      locked: day.locked,
      missing: day.missingQuizKeys,
      done: day.done,
      total: day.total,
      steps: day.steps.map(({ step, links, progress, done, waived }) => ({
        id: step.id,
        kind: step.kind,
        title: step.title,
        description: step.description,
        links,
        quizKey: step.quizKey,
        appOnly: isAppOnlyStep(step),
        done,
        waived,
        progress: progress
          ? { completedAt: dateOnly(progress.completedAt), outsideApp: progress.outsideApp, note: progress.note, recordedByName: progress.recordedByName }
          : null,
      })),
    }
  })

  const toView = (assessment: (typeof enrollment.assessments)[number]): AssessmentView => {
    let checklist: AssessmentView['checklist'] = []
    try {
      checklist = assessment.checklistJson ? (JSON.parse(assessment.checklistJson) as AssessmentView['checklist']) : []
    } catch {
      checklist = []
    }
    return {
      id: assessment.id,
      kind: assessment.kind,
      title: assessment.title,
      week: assessment.week,
      performedAt: dateOnly(assessment.performedAt),
      result: assessment.result,
      score: assessment.score,
      maxScore: assessment.maxScore,
      comment: assessment.comment,
      assessorName: assessment.assessorName,
      checklist,
    }
  }
  const assessments = enrollment.assessments.map(toView)
  const lastDay = days.at(-1)?.day ?? 1
  const todayIso = warsawDay(now)
  const planDay = Math.min(workingDay, lastDay)
  const quizzesToCatchUp = state.days.reduce((sum, day) => sum + day.steps.filter((step) => step.waived).length, 0)
  const behind = state.currentDay !== null && workingDay > 0 ? planDay - state.currentDay : 0
  const section = 'mb-3 text-sm font-extrabold uppercase tracking-[0.08em] text-gray-900'

  return (
    <div>
      <header className={`${cardClass} mb-8 overflow-hidden`}>
        <div className="flex flex-wrap items-end justify-between gap-6 px-6 py-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-[var(--wd-text-muted)]">{enrollment.plan.name}</p>
            <h2 className="mt-0.5 text-2xl font-bold text-gray-900">{person?.name ?? 'Pracownik'}</h2>
            <p className="mt-1 text-sm text-gray-600">
              Salon {SALONS[enrollment.salon] ?? enrollment.salon} · start {dateOnly(enrollment.startDate)}
              {mentor && <> · opiekun {mentor.name}</>}
            </p>
          </div>
          <div className="flex items-end gap-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--wd-text-muted)]">Dzień roboczy</p>
              <p className={`${MONO} text-3xl font-medium text-gray-900`}>{workingDay > 0 ? workingDay : '–'}<span className="text-base text-[var(--wd-text-muted)]">/{lastDay}</span></p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--wd-text-muted)]">Postęp</p>
              <p className={`${MONO} text-3xl font-medium text-gray-900`}>{state.percent}%</p>
            </div>
          </div>
        </div>
        <div className="h-1.5 bg-[var(--wd-surface-2)]">
          <div className="h-full bg-gray-900 transition-all" style={{ width: `${state.percent}%` }} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 text-sm">
          <p className="text-gray-700">
            Zrobione kroki: <span className={MONO}>{state.done}/{state.total}</span>
            {state.currentDay === null ? ' · plan ukończony' : <> · teraz dzień <span className={MONO}>{state.currentDay}</span></>}
            {behind >= 2 && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">{behind} dni za planem</span>}
            {quizzesToCatchUp > 0 && <> · quizy do nadrobienia w aplikacji: <span className={MONO}>{quizzesToCatchUp}</span></>}
          </p>
          {enrollment.status === 'ready' ? (
            <p className="rounded-full bg-emerald-600 px-3 py-1 text-xs font-bold text-white">
              Gotowość do samodzielnej obsługi klienta{enrollment.readyAt ? ` · ${dateOnly(enrollment.readyAt)}` : ''}{enrollment.readyByName ? ` · ${enrollment.readyByName}` : ''}
            </p>
          ) : (
            <p className="text-xs text-[var(--wd-text-muted)]">Status gotowości nadaje właściciel po quizie końcowym i symulacji.</p>
          )}
        </div>
      </header>

      <div className="grid gap-10 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">
          <h2 className={section}>Plan dzień po dniu</h2>
          <PlanView enrollmentId={enrollment.id} days={days} quizzes={quizInfo} currentDay={state.currentDay} todayIso={todayIso} isMentor={isMentor} isOwner={isOwner} />
        </div>

        <aside className="min-w-0 space-y-8">
          <section>
            <h2 className={section}>Quizy</h2>
            <ul className={`${cardClass} divide-y divide-[var(--wd-border)]`}>
              {quizzes.map((quiz) => {
                const info = quizInfo[quiz.key]
                const own = attempts.filter((attempt) => attempt.quiz.key === quiz.key)
                return (
                  <li key={quiz.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                    <Link href={`/training/quiz/${quiz.key}`} className="min-w-0 truncate font-semibold text-gray-900 underline-offset-2 hover:underline">{quiz.title}</Link>
                    <span className="shrink-0 text-right text-xs">
                      {info.passed ? (
                        <span className="font-semibold text-emerald-700">{info.bestScore !== null ? `${info.bestScore}%` : 'zaliczony'}{info.passedOutsideApp ? ' · poza aplikacją' : ''}</span>
                      ) : own.length > 0 ? (
                        <span className="text-amber-800">{info.bestScore}% · podejść {own.length}</span>
                      ) : (
                        <span className="text-[var(--wd-text-muted)]">próg {quiz.passPercent}%</span>
                      )}
                    </span>
                  </li>
                )
              })}
            </ul>
            {attempts.length > 0 && (
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer text-[var(--wd-text-muted)] hover:text-gray-900">Historia podejść ({attempts.length})</summary>
                <ul className="mt-2 space-y-1 text-[13px] text-gray-700">
                  {attempts.slice(0, 40).map((attempt) => (
                    <li key={attempt.id} className="flex justify-between gap-3">
                      <span className="truncate">{attempt.quiz.title}</span>
                      <span className={`${MONO} shrink-0 ${attempt.passed ? 'text-emerald-700' : 'text-red-700'}`}>
                        {attempt.source === 'manual' ? 'poza aplikacją' : `${attempt.scorePercent}%`} · {attempt.submittedAt ? dateOnly(attempt.submittedAt) : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>

          <section>
            <h2 className={section}>Symulacja rozmowy</h2>
            <SimulationForm enrollmentId={enrollment.id} todayIso={todayIso} attempts={assessments.filter((item) => item.kind === 'simulation')} canEdit={isMentor} />
          </section>

          <section>
            <h2 className={section}>Oceny opiekuna, tygodnie 3–5</h2>
            <div className="space-y-6">
              <AssessmentList kind="email_reply" items={assessments.filter((item) => item.kind === 'email_reply')} enrollmentId={enrollment.id} todayIso={todayIso} canEdit={isMentor} />
              <AssessmentList kind="offer" items={assessments.filter((item) => item.kind === 'offer')} enrollmentId={enrollment.id} todayIso={todayIso} canEdit={isMentor} />
            </div>
          </section>
        </aside>
      </div>

      <section className="mt-10">
        <h2 className={section}>Cele po 30, 40, 60 i 90 dniach</h2>
        <GoalList
          canEdit={isMentor}
          goals={enrollment.goals.map((goal) => ({
            id: goal.id,
            milestoneDay: goal.milestoneDay,
            title: goal.title,
            status: goal.status,
            note: goal.note,
            decided: goal.decidedAt ? `${goal.decidedByName ?? ''}, ${dateOnly(goal.decidedAt)}` : null,
          }))}
        />
      </section>

      {isMentor && (
        <section className="mt-10 grid gap-6 lg:grid-cols-2">
          <div className={`${cardClass} p-5`}>
            <h2 className={section}>Etapy zrobione przed aplikacją</h2>
            <BackfillForm enrollmentId={enrollment.id} lastDay={lastDay} suggestedTo={Math.max(1, planDay - 1)} />
          </div>
          <div className={`${cardClass} p-5`}>
            <h2 className={section}>Gotowość do samodzielnej obsługi</h2>
            <p className="mb-3 text-sm leading-relaxed text-gray-600">
              Warunki z planu: quiz końcowy na 85% i symulacja rozmowy 7 z 8 z oboma punktami obowiązkowymi. Decyzję podejmuje właściciel; aplikacja jej nie nadaje sama.
            </p>
            <ul className="mb-4 space-y-1 text-sm">
              <li className={quizInfo.FINAL?.passed ? 'text-emerald-700' : 'text-gray-600'}>{quizInfo.FINAL?.passed ? '✓' : '○'} Quiz końcowy{quizInfo.FINAL?.bestScore != null ? ` · ${quizInfo.FINAL.bestScore}%` : ''}</li>
              <li className={assessments.some((item) => item.kind === 'simulation' && item.result === 'pass') ? 'text-emerald-700' : 'text-gray-600'}>
                {assessments.some((item) => item.kind === 'simulation' && item.result === 'pass') ? '✓' : '○'} Symulacja rozmowy
              </li>
            </ul>
            {viewer.role === 'ADMIN' ? <ReadinessButton enrollmentId={enrollment.id} ready={enrollment.status === 'ready'} /> : <p className="text-sm text-[var(--wd-text-muted)]">Status nadaje właściciel.</p>}
          </div>
        </section>
      )}
    </div>
  )
}
