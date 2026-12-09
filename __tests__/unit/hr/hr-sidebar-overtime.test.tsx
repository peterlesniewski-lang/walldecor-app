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

describe('HR navigation overtime link', () => {
  it('should hide the overtime link in the sidebar when the viewer has no overtime', () => {
    render(<HrSidebar userRole="EMPLOYEE" showOvertime={false} />)

    expect(desktopNav().queryByRole('link', { name: 'Nadgodziny' })).toBeNull()
  })

  it('should keep the other time-tracking links when the overtime link is hidden', () => {
    render(<HrSidebar userRole="EMPLOYEE" showOvertime={false} />)

    expect(desktopNav().getByRole('link', { name: 'Rejestracja' })).toBeTruthy()
  })

  it('should show the overtime link in the sidebar when the viewer has overtime', () => {
    render(<HrSidebar userRole="EMPLOYEE" showOvertime />)

    expect(desktopNav().getByRole('link', { name: 'Nadgodziny' }).getAttribute('href')).toBe(
      '/hr/time-tracking/overtime'
    )
  })

  it('should show the overtime link by default', () => {
    render(<HrSidebar userRole="MANAGER" />)

    expect(desktopNav().getByRole('link', { name: 'Nadgodziny' })).toBeTruthy()
  })

  it('should hide the overtime link in the mobile menu when the viewer has no overtime', async () => {
    const user = userEvent.setup()
    render(<HrMobileNavigation userRole="EMPLOYEE" showOvertime={false} />)

    await user.click(screen.getByRole('button', { name: 'Otwórz menu HR' }))
    const dialog = screen.getByRole('dialog', { name: 'Menu HR' })

    expect(within(dialog).queryByRole('link', { name: 'Nadgodziny' })).toBeNull()
  })
})
