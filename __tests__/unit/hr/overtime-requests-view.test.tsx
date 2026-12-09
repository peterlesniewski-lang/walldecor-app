import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSession } from 'next-auth/react'
import { OvertimeRequestsView } from '@/components/hr/time-tracking/overtime-requests-view'

vi.mock('next-auth/react', () => ({
  useSession: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))

const mockUseSession = vi.mocked(useSession)
const NOTICE = /Przy umowie zlecenie nie ma nadgodzin/

function signIn(role: 'ADMIN' | 'MANAGER' | 'EMPLOYEE') {
  mockUseSession.mockReturnValue({
    data: {
      user: { id: 'user-1', name: 'Test', email: 'test@test.pl', role, employeeId: 'employee-1' },
      expires: '',
    },
    status: 'authenticated',
    update: vi.fn(),
  } as never)
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('OvertimeRequestsView', () => {
  it('should show the no-overtime notice to a contract-of-mandate employee', async () => {
    signIn('EMPLOYEE')
    render(<OvertimeRequestsView canRequestOvertime={false} />)

    expect(await screen.findByText(NOTICE)).toBeTruthy()
  })

  it('should not offer the request form to a contract-of-mandate employee', async () => {
    signIn('EMPLOYEE')
    render(<OvertimeRequestsView canRequestOvertime={false} />)

    await screen.findByText('Brak wniosków nadgodzinowych')
    expect(screen.queryByRole('button', { name: 'Złóż wniosek' })).toBeNull()
  })

  it('should offer the request form to an employee who has overtime', async () => {
    signIn('EMPLOYEE')
    render(<OvertimeRequestsView canRequestOvertime />)

    expect(await screen.findByRole('button', { name: 'Złóż wniosek' })).toBeTruthy()
  })

  it('should not show the notice to an employee who has overtime', async () => {
    signIn('EMPLOYEE')
    render(<OvertimeRequestsView canRequestOvertime />)

    await screen.findByText('Brak wniosków nadgodzinowych')
    expect(screen.queryByText(NOTICE)).toBeNull()
  })

  it('should not offer a new request to a manager whose own card has no overtime', async () => {
    signIn('MANAGER')
    render(<OvertimeRequestsView canRequestOvertime={false} />)

    await screen.findByText('Brak wniosków nadgodzinowych')
    expect(screen.queryByRole('button', { name: 'Nowy wniosek' })).toBeNull()
  })
})
