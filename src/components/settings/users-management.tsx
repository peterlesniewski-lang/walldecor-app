'use client'

import { useState } from 'react'
import Link from 'next/link'
import { salons } from '@/lib/loans/model'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AccountHR, SalonAccessField, useAccountHR } from './account-hr'
import {
  MoreHorizontal,
  Plus,
  KeyRound,
  Ban,
  CheckCircle2,
  Trash2,
  UserCog,
} from 'lucide-react'

// ─── Types ────────────────────────────────────────────────────────────────────

type Role = 'ADMIN' | 'MANAGER' | 'EMPLOYEE' | 'INSTALLER'

interface UserEmployee {
  firstName: string
  lastName: string
  position: string
  divisionId: string | null
  costCenterId: string
  active: boolean
}

interface UserRecord {
  id: string
  username: string | null
  email: string
  name: string
  role: string
  isActive: boolean
  mustChangePassword: boolean
  passwordChangedAt: string | Date | null
  createdAt: string | Date
  salonAccess?: string | null
  employeeId: string | null
  employee: UserEmployee | null
}

interface UsersManagementProps {
  users: UserRecord[]
}

// ─── Role Badge ───────────────────────────────────────────────────────────────

function RoleBadge({ role }: { role: string }) {
  if (role === 'ADMIN') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold tracking-wide bg-[#1E1E1E] text-white">
        ADMIN
      </span>
    )
  }
  if (role === 'MANAGER') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold tracking-wide bg-amber-100 text-amber-800">
        MANAGER
      </span>
    )
  }
  if (role === 'INSTALLER') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold tracking-wide bg-sky-100 text-sky-800">
        INSTALATOR
      </span>
    )
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold tracking-wide bg-stone-100 text-stone-700">
      EMPLOYEE
    </span>
  )
}

// ─── Status dot ───────────────────────────────────────────────────────────────

function StatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${isActive ? 'text-emerald-700' : 'text-red-600'}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-emerald-500' : 'bg-red-500'}`} />
      {isActive ? 'Aktywny' : 'Zablokowany'}
    </span>
  )
}

function PasswordStatusBadge({ mustChangePassword }: { mustChangePassword: boolean }) {
  if (!mustChangePassword) return null

  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-800">
      Zmiana hasła
    </span>
  )
}

// ─── Temp Password Dialog ─────────────────────────────────────────────────────

function TempPasswordDialog({
  open,
  onClose,
  password,
  title,
}: {
  open: boolean
  onClose: () => void
  password: string
  title: string
}) {
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    navigator.clipboard.writeText(password)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <p className="text-sm text-[var(--wd-text-muted)]">
            Hasło tymczasowe. Użytkownik będzie musiał zmienić je po zalogowaniu.
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 px-3 py-2.5 bg-[var(--wd-surface-2)] rounded-lg font-mono text-base tracking-widest text-[var(--wd-dark)] border border-[var(--wd-border)]">
              {password}
            </code>
            <button
              onClick={handleCopy}
              className="shrink-0 px-3 py-2.5 text-xs font-semibold rounded-lg border border-[var(--wd-border)] bg-white hover:bg-[var(--wd-surface-2)] transition-colors"
            >
              {copied ? 'Skopiowano!' : 'Kopiuj'}
            </button>
          </div>
          <Button className="w-full" onClick={onClose}>
            Gotowe
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ─── Change Role Dialog ───────────────────────────────────────────────────────

function ChangeRoleDialog({
  open,
  onClose,
  user,
  onSuccess,
}: {
  open: boolean
  onClose: () => void
  user: UserRecord
  onSuccess: (updated: UserRecord) => void
}) {
  const [role, setRole] = useState<Role>(user.role as Role)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const handleSave = async () => {
    setSaving(true)
    setError('')
    try {
      const res = await fetch(`/api/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      })
      if (!res.ok) {
        const data = await res.json()
        setError(data.error ?? 'Błąd zapisu')
        return
      }
      const updated = await res.json()
      onSuccess(updated)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Zmień rolę — {user.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div className="space-y-2">
            <Label>Rola</Label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--wd-border)] bg-white focus:outline-none focus:ring-2 focus:ring-[var(--wd-dark)]/20 focus:border-[var(--wd-dark)]"
            >
              <option value="ADMIN">ADMIN</option>
              <option value="MANAGER">MANAGER</option>
              <option value="EMPLOYEE">EMPLOYEE</option>
              <option value="INSTALLER">INSTALATOR</option>
            </select>
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1" onClick={onClose}>
              Anuluj
            </Button>
            <Button className="flex-1" onClick={handleSave} disabled={saving}>
              {saving ? 'Zapisuję…' : 'Zapisz'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function salonLabel(user: UserRecord) {
  if (user.role === 'ADMIN') return 'Oba salony'
  if (!user.employee) return 'Brak przypisania'
  if (!user.employee.active) return 'Nieaktywna karta HR'
  if (user.role === 'INSTALLER') return 'Bez dostępu'
  if (user.salonAccess === 'BOTH') return 'Oba salony'
  return salons[user.salonAccess ?? user.employee.costCenterId] ?? 'Poza salonami'
}

function AssignEmployeeDialog({ user, taken, onClose, onSuccess }: {
  user: UserRecord
  taken: string[]
  onClose: () => void
  onSuccess: (updated: UserRecord) => void
}) {
  const [scope, setScope] = useState(user.salonAccess ?? '')
  const hr = useAccountHR(user.email, user.name, user.role === 'INSTALLER', user.employeeId)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const showScope = ['EMPLOYEE', 'MANAGER'].includes(user.role) && hr.mode !== 'none'
  // Changing the linked person defaults back to HR, without inheriting a wider grant.
  const [replacementScope, setReplacementScope] = useState('')
  const selectedScope = hr.mode === 'keep' ? scope : replacementScope
  async function save() {
    if (!hr.valid || saving) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch(`/api/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...hr.payload, previousEmployeeId: user.employeeId, previousSalonAccess: user.salonAccess ?? null, salonAccess: showScope ? selectedScope || null : null }),
      })
      const data = await response.json()
      if (!response.ok) {
        setError(data.error ?? 'Nie udało się przypisać pracownika.')
        return
      }
      onSuccess(data)
      onClose()
    } catch {
      setError('Odśwież listę i sprawdź, czy przypisanie zostało zapisane.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}>
      <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{user.employee ? 'Pracownik i salony' : 'Przypisz pracownika'}</DialogTitle>
        </DialogHeader>
        <p className="text-sm">{user.name} · {user.email}</p>
        {user.employee && (
          <p className="text-sm">
            Obecna karta HR · <Link className="underline" href={`/hr/employees/${user.employeeId}/edit`}>
              {user.employee.firstName} {user.employee.lastName}
            </Link> · {salons[user.employee.costCenterId] ?? user.employee.costCenterId}
          </p>
        )}
        <form className="space-y-4" onSubmit={e => { e.preventDefault(); void save() }}>
          <AccountHR hr={hr} taken={taken} />
          {showScope && <SalonAccessField value={selectedScope} change={hr.mode === 'keep' ? setScope : setReplacementScope} />}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Anuluj</Button>
            <Button type="submit" disabled={!hr.valid || saving}>{saving ? 'Zapisuję…' : 'Zapisz przypisanie'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ─── Add User Dialog ──────────────────────────────────────────────────────────

function AddUserDialog({
  taken,
  open,
  onClose,
  onSuccess,
}: {
  open: boolean
  onClose: () => void
  taken: string[]
  onSuccess: (user: UserRecord) => void
}) {
  const [form, setForm] = useState({ name: '', username: '', email: '', role: 'EMPLOYEE' as Role })
  const [scope, setScope] = useState('')
  const hr = useAccountHR(form.email, form.name, form.role === 'INSTALLER')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [tempPassword, setTempPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  const showScope = ['EMPLOYEE', 'MANAGER'].includes(form.role) && hr.mode !== 'none'
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!hr.valid || saving) return
    setSaving(true)
    setError('')
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, name: hr.mode === 'new' ? hr.fullName : form.name, ...hr.payload, salonAccess: showScope ? scope || null : null }),
      })
      const data = await res.json()
      if (!res.ok) {
        setError(data.error ?? 'Błąd tworzenia konta')
        return
      }
      const { temporaryPassword, ...account } = data
      setTempPassword(temporaryPassword)
      setShowPassword(true)
      onSuccess(account)
    } catch {
      setError('Nie udało się potwierdzić zapisu. Sprawdź listę kont przed ponowną próbą.')
    } finally {
      setSaving(false)
    }
  }

  const handleClose = () => {
    setForm({ name: '', username: '', email: '', role: 'EMPLOYEE' })
    setError('')
    setTempPassword('')
    setShowPassword(false)
    onClose()
  }

  if (showPassword) {
    return (
      <TempPasswordDialog
        open={open}
        onClose={handleClose}
        password={tempPassword}
        title="Konto utworzone"
      />
    )
  }

  return (
    <Dialog open={open} onOpenChange={next => { if (!next && !saving) handleClose() }}>
      <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Dodaj użytkownika</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {hr.mode !== 'new' && <div className="space-y-2">
            <Label htmlFor="u-name">Imię i nazwisko</Label>
            <Input
              id="u-name"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Jan Kowalski"
              required
            />
          </div>}
          <div className="space-y-2">
            <Label htmlFor="u-username">Login</Label>
            <Input
              id="u-username"
              value={form.username}
              onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
              placeholder="jkowalski"
              autoComplete="username"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="u-email">Email</Label>
            <Input
              id="u-email"
              type="email"
              value={form.email}
              onChange={(e) => {
                if (hr.matches?.some(m => m.id === hr.employeeId)) hr.setEmployeeId(undefined)
                setForm((f) => ({ ...f, email: e.target.value }))
              }}
              placeholder="jan@walldecor.pl"
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="u-role">Rola</Label>
            <select
              id="u-role"
              value={form.role}
              onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as Role }))}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[var(--wd-border)] bg-white focus:outline-none focus:ring-2 focus:ring-[var(--wd-dark)]/20 focus:border-[var(--wd-dark)]"
            >
              <option value="EMPLOYEE">EMPLOYEE</option>
              <option value="INSTALLER">INSTALATOR</option>
              <option value="MANAGER">MANAGER</option>
              <option value="ADMIN">ADMIN</option>
            </select>
          </div>
          <AccountHR hr={hr} taken={taken} onName={name => setForm(f => ({ ...f, name }))} />
          {showScope && <SalonAccessField value={scope} change={setScope} />}
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row">
            <Button type="button" variant="outline" className="flex-1" disabled={saving} onClick={handleClose}>
              Anuluj
            </Button>
            <Button type="submit" className="flex-1" disabled={saving || !hr.valid}>
              {saving ? 'Tworzę…' : hr.mode === 'new' ? 'Utwórz konto i kartę HR' : 'Utwórz konto'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ─── User Row Actions ─────────────────────────────────────────────────────────

function UserRowActions({
  user,
  onAssign,
  onUpdate,
  onDelete,
}: {
  user: UserRecord
  onUpdate: (updated: UserRecord) => void
  onAssign: () => void
  onDelete: (id: string) => void
}) {
  const [showChangeRole, setShowChangeRole] = useState(false)
  const [showTempPassword, setShowTempPassword] = useState(false)
  const [tempPassword, setTempPassword] = useState('')
  const [busy, setBusy] = useState(false)

  const handleToggleActive = async () => {
    setBusy(true)
    try {
      const res = await fetch(`/api/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !user.isActive }),
      })
      if (res.ok) {
        const updated = await res.json()
        onUpdate(updated)
      }
    } finally {
      setBusy(false)
    }
  }

  const handleResetPassword = async () => {
    setBusy(true)
    try {
      const res = await fetch(`/api/users/${user.id}/reset-password`, { method: 'POST' })
      if (res.ok) {
        const data = await res.json()
        setTempPassword(data.temporaryPassword)
        setShowTempPassword(true)
        onUpdate({ ...user, mustChangePassword: true, passwordChangedAt: null })
      }
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!confirm(`Usunąć konto użytkownika ${user.name}? Tej operacji nie można cofnąć.`)) return
    setBusy(true)
    try {
      const res = await fetch(`/api/users/${user.id}`, { method: 'DELETE' })
      if (res.ok) {
        onDelete(user.id)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            className="p-1.5 rounded-lg text-[var(--wd-text-muted)] hover:text-[var(--wd-text-primary)] hover:bg-[var(--wd-surface-2)] transition-colors disabled:opacity-40"
            disabled={busy}
            aria-label="Akcje"
          >
            <MoreHorizontal size={16} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onClick={onAssign}>
            <UserCog size={14} className="mr-2 shrink-0" />
            {user.employee ? 'Pracownik i salony' : 'Przypisz pracownika'}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setShowChangeRole(true)}>
            <UserCog size={14} className="mr-2 shrink-0" />
            Zmień rolę
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleToggleActive}>
            {user.isActive ? (
              <>
                <Ban size={14} className="mr-2 shrink-0 text-red-500" />
                <span className="text-red-600">Zablokuj konto</span>
              </>
            ) : (
              <>
                <CheckCircle2 size={14} className="mr-2 shrink-0 text-emerald-600" />
                <span className="text-emerald-700">Odblokuj konto</span>
              </>
            )}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleResetPassword}>
            <KeyRound size={14} className="mr-2 shrink-0" />
            Resetuj hasło
          </DropdownMenuItem>
          {!user.employeeId && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleDelete} className="text-red-600 focus:text-red-600 focus:bg-red-50">
                <Trash2 size={14} className="mr-2 shrink-0" />
                Usuń użytkownika
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {showChangeRole && (
        <ChangeRoleDialog
          open={showChangeRole}
          onClose={() => setShowChangeRole(false)}
          user={user}
          onSuccess={onUpdate}
        />
      )}

      {showTempPassword && (
        <TempPasswordDialog
          open={showTempPassword}
          onClose={() => setShowTempPassword(false)}
          password={tempPassword}
          title="Hasło zresetowane"
        />
      )}
    </>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function UsersManagement({ users: initialUsers }: UsersManagementProps) {
  const [users, setUsers] = useState<UserRecord[]>(initialUsers)
  const [assigning, setAssigning] = useState<UserRecord | null>(null)
  const taken = users.flatMap(user => user.employeeId ? [user.employeeId] : [])
  const [showAdd, setShowAdd] = useState(false)

  const handleUpdate = (updated: UserRecord) => {
    setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)))
  }

  const handleDelete = (id: string) => {
    setUsers((prev) => prev.filter((u) => u.id !== id))
  }

  const handleAddSuccess = (newUser: UserRecord) => {
    setUsers((prev) => [...prev, newUser].sort((a, b) => a.name.localeCompare(b.name, 'pl')))
  }

  return (
    <>
      {/* Header with action button */}
      <div className="flex items-center justify-between mb-4">
        <p className="text-sm text-[var(--wd-text-muted)]">
          {users.length} {users.length === 1 ? 'użytkownik' : users.length < 5 ? 'użytkownicy' : 'użytkowników'}
        </p>
        <button
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg transition-opacity hover:opacity-80"
          style={{ background: 'var(--wd-dark)', color: '#fff' }}
        >
          <Plus size={15} />
          Dodaj użytkownika
        </button>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-[var(--wd-border)] overflow-x-auto shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--wd-border)] bg-[var(--wd-surface-2)]">
              <th className="px-4 py-3 text-left text-[11px] font-semibold tracking-wide uppercase text-[var(--wd-text-muted)]">
                Użytkownik
              </th>
              <th className="px-4 py-3 text-left text-[11px] font-semibold tracking-wide uppercase text-[var(--wd-text-muted)] hidden md:table-cell">
                Rola
              </th>
              <th className="px-4 py-3 text-left text-[11px] font-semibold tracking-wide uppercase text-[var(--wd-text-muted)] hidden md:table-cell">
                Pracownik
              </th>
              <th className="px-4 py-3 text-left text-[11px] font-semibold tracking-wide uppercase text-[var(--wd-text-muted)]">
                Salon
              </th>
              <th className="px-4 py-3 text-left text-[11px] font-semibold tracking-wide uppercase text-[var(--wd-text-muted)] hidden md:table-cell">
                Status
              </th>
              <th className="px-4 py-3 w-10" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--wd-border)]">
            {users.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-sm text-[var(--wd-text-muted)]">
                  Brak użytkowników
                </td>
              </tr>
            )}
            {users.map((user) => (
              <tr key={user.id} className="hover:bg-[var(--wd-surface-2)]/50 transition-colors">
                {/* User info */}
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
                      style={{ background: 'var(--wd-dark)' }}
                      aria-hidden="true"
                    >
                      {user.name
                        .split(' ')
                        .slice(0, 2)
                        .map((p) => p[0])
                        .join('')
                        .toUpperCase()}
                    </div>
                    <div className="min-w-0 max-md:max-w-[37vw]">
                      <div className="font-medium text-[var(--wd-text-primary)] truncate">{user.name}</div>
                      <div className="text-xs text-[var(--wd-text-muted)] truncate">
                        @{user.username ?? 'brak-loginu'} · {user.email}
                      </div>
                      <div className="mt-1 flex flex-col items-start gap-1 md:hidden">
                        <RoleBadge role={user.role} />
                        <StatusBadge isActive={user.isActive} />
                        <PasswordStatusBadge mustChangePassword={user.mustChangePassword} />
                      </div>
                    </div>
                  </div>
                </td>
                {/* Role */}
                <td className="hidden md:table-cell px-4 py-3">
                  <RoleBadge role={user.role} />
                </td>
                {/* Employee link */}
                <td className="px-4 py-3 hidden md:table-cell">
                  {user.employee ? (
                    <div>
                      <div className="font-medium text-[var(--wd-text-primary)] text-xs">
                        {user.employee.firstName} {user.employee.lastName}
                      </div>
                      <div className="text-[11px] text-[var(--wd-text-muted)] flex items-center gap-1">
                        {user.employee.position}
                        {user.employee.divisionId && (
                          <span className="px-1 py-0.5 rounded text-[10px] font-semibold bg-[var(--wd-sand)] text-[var(--wd-dark)]">
                            {user.employee.divisionId}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <span className="text-xs text-[var(--wd-text-muted)] italic">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-xs">
                  <div>{salonLabel(user)}</div>
                  {user.employee && <div className="md:hidden">{user.employee.firstName} {user.employee.lastName}</div>}
                  <button type="button" className="mt-1 underline underline-offset-2" onClick={() => setAssigning(user)}>
                    {user.employee ? 'Pracownik i salony' : 'Przypisz pracownika'}
                  </button>
                </td>
                {/* Status */}
                <td className="hidden md:table-cell px-4 py-3">
                  <div className="flex flex-col gap-1">
                    <StatusBadge isActive={user.isActive} />
                    <PasswordStatusBadge mustChangePassword={user.mustChangePassword} />
                  </div>
                </td>
                {/* Actions */}
                <td className="px-4 py-3 text-right">
                  <UserRowActions user={user} onAssign={() => setAssigning(user)} onUpdate={handleUpdate} onDelete={handleDelete} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {assigning && (
        <AssignEmployeeDialog user={assigning} taken={taken} onClose={() => setAssigning(null)} onSuccess={handleUpdate} />
      )}
      <AddUserDialog key={String(showAdd)}
        taken={taken}
        open={showAdd}
        onClose={() => setShowAdd(false)}
        onSuccess={handleAddSuccess}
      />
    </>
  )
}
