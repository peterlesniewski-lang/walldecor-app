import type { AnchorHTMLAttributes } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { HrMobileNavigation, HrSidebar } from '@/components/hr/hr-sidebar'

vi.mock('next/navigation', () => ({
  usePathname: () => '/hr/time-tracking',
}))

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}))

function desktopNav() {
  return within(screen.getByRole('complementary', { name: 'Nawigacja HR' }))
}

describe('HR navigation for a person who types their own hours', () => {
  it('should hide the clock link in the sidebar', () => {
    render(<HrSidebar userRole="EMPLOYEE" showOvertime={false} ownHours />)

    expect(desktopNav().queryByRole('link', { name: 'Rejestracja' })).toBeNull()
  })

  it('should name the time-tracking home "Moje godziny"', () => {
    render(<HrSidebar userRole="EMPLOYEE" showOvertime={false} ownHours />)

    expect(desktopNav().getByRole('link', { name: 'Moje godziny' }).getAttribute('href')).toBe('/hr/time-tracking')
  })

  it('should keep the schedule link', () => {
    render(<HrSidebar userRole="EMPLOYEE" showOvertime={false} ownHours />)

    expect(desktopNav().getByRole('link', { name: 'Grafik' })).toBeTruthy()
  })

  it('should keep the clock link and the "Dashboard" name by default', () => {
    render(<HrSidebar userRole="EMPLOYEE" />)

    expect([
      desktopNav().getByRole('link', { name: 'Rejestracja' }).getAttribute('href'),
      desktopNav().getByRole('link', { name: 'Dashboard' }).getAttribute('href'),
    ]).toEqual(['/hr/time-tracking/clock', '/hr/time-tracking'])
  })

  it('should hide the clock link in the mobile menu', async () => {
    const user = userEvent.setup()
    render(<HrMobileNavigation userRole="EMPLOYEE" showOvertime={false} ownHours />)

    await user.click(screen.getByRole('button', { name: 'Otwórz menu HR' }))
    const dialog = screen.getByRole('dialog', { name: 'Menu HR' })

    expect(within(dialog).queryByRole('link', { name: 'Rejestracja' })).toBeNull()
  })
})
