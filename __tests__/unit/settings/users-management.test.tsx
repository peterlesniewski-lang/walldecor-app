import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/components/hr/employees/employee-select', () => ({
  EmployeeSelect: () => <select aria-label="Powiąż z pracownikiem"><option>Pracownik</option></select>,
}))
vi.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children, open }: { children: React.ReactNode; open: boolean }) => open ? <div>{children}</div> : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
}))

import { UsersManagement } from '@/components/settings/users-management'

describe('installer account management UI', () => {
  it('labels an installer badge and exposes INSTALATOR in the account-creation role select', () => {
    render(<UsersManagement users={[{
      id: 'installer-user', username: 'installer', email: 'installer@example.com', name: 'Jan Instalator', role: 'INSTALLER', isActive: true,
      mustChangePassword: false, passwordChangedAt: null, createdAt: new Date(), employeeId: 'employee-1',
      employee: { firstName: 'Jan', lastName: 'Instalator', position: 'Monter', divisionId: null, costCenterId: 'GLOBAL', active: true },
    }]} />)

    expect(screen.getAllByText('INSTALATOR').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj użytkownika' }))
    expect(screen.getByRole('option', { name: 'INSTALATOR' })).toBeTruthy()
  })
})

it('offers a new salon card when adding an account and uses the matching card on request', async () => {
  const lookup = vi.fn().mockResolvedValue({ ok: true, json: async () => [
    { id: 'found', firstName: 'Anna', lastName: 'Nowak', active: true, costCenterId: 'JAG' },
  ] })
  vi.stubGlobal('fetch', lookup)
  try {
    render(<UsersManagement users={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj użytkownika' }))
    fireEvent.change(screen.getByLabelText('Imię i nazwisko'), { target: { value: 'Anna Nowak' } })
    fireEvent.click(screen.getByLabelText('Dodaj pracownika do HR'))
    expect(screen.getByDisplayValue('Anna')).toBeTruthy()
    expect(screen.getByDisplayValue('Nowak')).toBeTruthy()
    expect((screen.getByLabelText('Salon') as HTMLSelectElement).value).toBe('')
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'anna@example.test' } })
    fireEvent.click(await screen.findByText('Użyj tej karty'))
    expect(screen.getByText('Wybrano tę kartę.')).toBeTruthy()
    expect(screen.queryByLabelText('Salon')).toBeNull()
  } finally { vi.unstubAllGlobals() }
})
