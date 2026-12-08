import Link from 'next/link'
import { GraduationCap } from 'lucide-react'
import { prisma } from '@/lib/prisma'
import { formatRuleValue } from '@/lib/knowledge/expr'
import { isKnowledgeManager } from '@/lib/knowledge/rules'
import { requireKnowledgeViewer } from '@/lib/knowledge/session'
import { cardClass, dateOnly, MONO, PageHeader } from '@/components/knowledge/ui'
import { EnrollmentView } from '@/components/training/EnrollmentView'
import { EnrollForm } from '@/components/training/MentorPanel'
import { NoticeCard, type NoticeView } from '@/components/training/NoticeCard'
import { buildPlanState, workingDayNumber } from '@/lib/training/plan'
import { getPassedQuizKeys, serveQuestion, toPublicQuestion, warsawDay } from '@/lib/training/quiz'
import { listPendingNotices } from '@/lib/training/service'

async function loadNotices(userId: string): Promise<NoticeView[]> {
  const notices = await listPendingNotices(prisma, userId)
  const waiting = await prisma.quizQuestion.groupBy({
    by: ['ruleId'],
    where: { status: 'review', ruleId: { in: notices.map((notice) => notice.ruleId) } },
    _count: { _all: true },
  })
  return notices.map((notice) => {
    const current = notice.rule.versions.find((version) => version.version === notice.ruleVersion)
    const previous = notice.rule.versions.find((version) => version.version === notice.ruleVersion - 1)
    const served = notice.question?.status === 'active' ? serveQuestion({ ...notice.question, article: null }) : null
    return {
      id: notice.id,
      ruleId: notice.ruleId,
      ruleTitle: notice.rule.title,
      ruleBody: notice.rule.body,
      was: previous ? formatRuleValue(previous) : '',
      now: formatRuleValue(notice.rule),
      changeNote: current?.changeNote ?? null,
      changedAt: dateOnly(notice.createdAt),
      question: served ? toPublicQuestion(served) : null,
      awaitingQuestion: !served && waiting.some((row) => row.ruleId === notice.ruleId),
    }
  })
}

export default async function TrainingPage() {
  const viewer = await requireKnowledgeViewer()
  const isMentor = isKnowledgeManager(viewer)
  const now = new Date()
  const [own, notices] = await Promise.all([
    prisma.trainingEnrollment.findFirst({ where: { userId: viewer.id }, select: { id: true } }),
    loadNotices(viewer.id),
  ])

  const noticeBlock = notices.length > 0 && (
    <section className="mb-8 space-y-4">
      {notices.map((notice) => <NoticeCard key={notice.id} notice={notice} />)}
    </section>
  )

  if (!isMentor) {
    return (
      <div className="mx-auto max-w-7xl p-6">
        <PageHeader icon={<GraduationCap />} title="Szkolenie" subtitle="Twój plan wdrożenia dzień po dniu, quizy i oceny opiekuna." />
        {noticeBlock}
        {own ? (
          <EnrollmentView enrollmentId={own.id} viewer={viewer} />
        ) : (
          <p className={`${cardClass} px-4 py-10 text-center text-sm text-gray-500`}>Nie masz jeszcze przypisanego szkolenia. Zapisuje na nie opiekun albo właściciel.</p>
        )}
      </div>
    )
  }

  const [enrollments, plan, users] = await Promise.all([
    prisma.trainingEnrollment.findMany({
      orderBy: { startDate: 'desc' },
      include: { plan: { include: { steps: true } }, progress: true, assessments: { select: { kind: true, result: true } } },
    }),
    prisma.trainingPlan.findFirst({ where: { active: true }, select: { id: true } }),
    prisma.user.findMany({ where: { isActive: true, role: { in: ['EMPLOYEE', 'MANAGER'] } }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ])
  const names = new Map((await prisma.user.findMany({ where: { id: { in: enrollments.map((row) => row.userId) } }, select: { id: true, name: true } })).map((user) => [user.id, user.name]))
  const rows = await Promise.all(
    enrollments.map(async (enrollment) => {
      const passed = await getPassedQuizKeys(prisma, enrollment.userId)
      const state = buildPlanState(enrollment.plan.steps, enrollment.progress, passed)
      return { enrollment, state, passed, workingDay: workingDayNumber(enrollment.startDate, now) }
    }),
  )
  const enrolled = new Set(enrollments.map((row) => row.userId))

  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader icon={<GraduationCap />} title="Szkolenie" subtitle="Wdrożenie nowych osób: plan, quizy, oceny opiekuna i cele." />
      {noticeBlock}

      {!plan ? (
        <p className={`${cardClass} px-4 py-10 text-center text-sm text-gray-500`}>
          Plan szkolenia nie został jeszcze wczytany. Właściciel uruchamia import w zakładce{' '}
          <Link href="/knowledge/rules" className="font-semibold text-gray-900 underline underline-offset-2">Wiedza → Zasady</Link>.
        </p>
      ) : (
        <>
          <section className="mb-8">
            <h2 className="mb-3 text-sm font-extrabold uppercase tracking-[0.08em] text-gray-900">Osoby w szkoleniu</h2>
            {rows.length === 0 ? (
              <p className={`${cardClass} px-4 py-8 text-center text-sm text-gray-500`}>Nikt nie jest jeszcze zapisany.</p>
            ) : (
              <ul className="grid gap-3 md:grid-cols-2">
                {rows.map(({ enrollment, state, passed, workingDay }) => {
                  const emails = enrollment.assessments.filter((item) => item.kind === 'email_reply').length
                  const offers = enrollment.assessments.filter((item) => item.kind === 'offer').length
                  return (
                    <li key={enrollment.id}>
                      <Link href={`/training/${enrollment.id}`} className={`${cardClass} block p-4 transition-colors hover:border-gray-900`}>
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-base font-bold text-gray-900">
                              {names.get(enrollment.userId) ?? 'Pracownik'}
                              {enrollment.userId === viewer.id && <span className="ml-2 text-xs font-normal text-[var(--wd-text-muted)]">(to Ty)</span>}
                            </p>
                            <p className="text-xs text-[var(--wd-text-muted)]">
                              start {dateOnly(enrollment.startDate)} · dzień roboczy {workingDay} · {state.currentDay === null ? 'plan ukończony' : `w planie dzień ${state.currentDay}`}
                            </p>
                          </div>
                          <p className={`${MONO} text-2xl font-medium text-gray-900`}>{state.percent}%</p>
                        </div>
                        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--wd-surface-2)]">
                          <div className="h-full rounded-full bg-gray-900" style={{ width: `${state.percent}%` }} />
                        </div>
                        <p className="mt-2.5 text-xs text-gray-600">
                          Quizy zaliczone: <span className={MONO}>{passed.size}</span> · maile ocenione: <span className={MONO}>{emails}/10</span> · oferty: <span className={MONO}>{offers}/3</span>
                          {enrollment.status === 'ready' && <span className="ml-2 rounded-full bg-emerald-600 px-2 py-0.5 font-bold text-white">gotowość</span>}
                        </p>
                      </Link>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section className={`${cardClass} p-5`}>
            <h2 className="mb-1 text-sm font-extrabold uppercase tracking-[0.08em] text-gray-900">Zapisz osobę na szkolenie</h2>
            <p className="mb-4 text-sm text-gray-600">
              Jeśli ktoś zaczął wcześniej, wpisz faktyczny pierwszy dzień. Etapy przerobione przed aplikacją odhaczysz potem jednym ruchem, z datami z planu.
            </p>
            <EnrollForm people={users.filter((user) => !enrolled.has(user.id))} todayIso={warsawDay(now)} />
          </section>
        </>
      )}
    </div>
  )
}
