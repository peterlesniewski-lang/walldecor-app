'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { signIn } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { LoginSchema, type LoginInput } from '@/lib/validations/auth'

function loginDestination() {
  const callback = new URLSearchParams(window.location.search).get('callbackUrl')
  if (callback) {
    try {
      const url = new URL(callback, window.location.origin)
      if (url.origin === window.location.origin && url.pathname === '/biblioteka' && /^\?scan=[1-9]\d*$/.test(url.search))
        return url.pathname + url.search
    } catch { /* Invalid callback uses the default destination. */ }
  }
  const loans = ['/wyp', '/loans'].some(
    (path) => callback === path || callback === window.location.origin + path
  )
  return loans ? '/wyp' : '/dashboard'
}

export function LoginForm({ googleEnabled = false }: { googleEnabled?: boolean }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(LoginSchema),
  })

  async function onSubmit(data: LoginInput) {
    setError(null)

    const result = await signIn('credentials', {
      username: data.username,
      password: data.password,
      redirect: false,
    })

    if (result?.error) {
      setError('Nieprawidłowy login lub hasło')
      return
    }


    router.push(loginDestination())
    router.refresh()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">Zaloguj się</CardTitle>
      </CardHeader>
      <CardContent>
        {googleEnabled && (
          <div className="mb-5 space-y-3">
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => signIn('google', { callbackUrl: loginDestination() })}
            >
              Zaloguj się przez Google
            </Button>
            <p className="text-center text-sm text-muted-foreground">Lub zaloguj się hasłem</p>
          </div>
        )}
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="username">Login</Label>
            <Input
              id="username"
              type="text"
              placeholder="abodeka"
              autoComplete="username"
              {...register('username')}
            />
            {errors.username && (
              <p className="text-xs text-red-600">{errors.username.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password">Hasło</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              {...register('password')}
            />
            {errors.password && (
              <p className="text-xs text-red-600">{errors.password.message}</p>
            )}
          </div>

          <Button
            type="submit"
            className="w-full"
            disabled={isSubmitting}
            style={{ background: 'var(--wd-dark)', color: 'var(--wd-sand)' }}
          >
            {isSubmitting ? 'Logowanie...' : 'Zaloguj się'}
          </Button>

          <div className="text-center text-sm">
            <Link href="/forgot-password" className="underline-offset-4 hover:underline">
              Nie pamiętasz hasła?
            </Link>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
