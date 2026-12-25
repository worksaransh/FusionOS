import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { apiClient } from '../../../shared/api/client';
import { useAuthStore, lastSignedInUserId, type AuthSession } from '../../../shared/auth/authStore';
import { queryClient } from '../../../shared/api/queryClient';
import { useActiveCompany } from '../../../shared/company/useActiveCompany';
import { Button } from '../../../shared/ui/Button';
import { Building2, ShieldCheck, ArrowRight } from 'lucide-react';

const schema = z.object({
  email: z.string().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});
type FormValues = z.infer<typeof schema>;

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const setSession = useAuthStore((s) => s.setSession);
  const setCompanyId = useActiveCompany((s) => s.setCompanyId);
  const [serverError, setServerError] = useState<string | null>(null);

  const registered = Boolean((location.state as { registered?: boolean } | null)?.registered);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
  });

  const login = useMutation({
    mutationFn: (values: FormValues) =>
      apiClient.post<AuthSession>('/core/auth/login', {
        email: values.email.trim().toLowerCase(),
        password: values.password.trim(),
      }),
    onSuccess: (session) => {
      // Return to the page a timed-out user was on only if it is the same person
      // signing back in; anyone else starts on their own dashboard.
      const sameUser = lastSignedInUserId() === session.userId;
      if (!sameUser) queryClient.clear();
      setSession(session);
      if (session.companyId) setCompanyId(session.companyId);
      const from = (location.state as { from?: string } | null)?.from;
      const redirectTo = sameUser && from ? from : '/dashboard';
      navigate(redirectTo, { replace: true });
    },
    onError: (error) => {
      const apiErr = error as { problem?: { title?: string; errors?: Record<string, string[]>; detail?: string } };
      const firstErr = apiErr.problem?.errors
        ? Object.values(apiErr.problem.errors).flat()[0]
        : null;
      const msg = firstErr || apiErr.problem?.title || apiErr.problem?.detail || (error as Error)?.message || 'Invalid email or password.';
      setServerError(msg);
    },
  });

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-surface-muted px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))]">
      <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-primary/25 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-32 -right-20 h-96 w-96 rounded-full bg-accent/20 blur-3xl" />
      <div className="relative w-full max-w-md animate-rise-in space-y-6">
        <div className="space-y-3 text-center">
          <img src="/favicon.svg" alt="" className="mx-auto h-14 w-14 rounded-2xl shadow-raised" />
          <h1 className="text-2xl font-bold tracking-tight text-text sm:text-3xl">Sign in to FusionOS</h1>
          <p className="flex items-center justify-center gap-1.5 text-sm text-text-muted">
            <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" /> Use the work email your company gave you.
          </p>
        </div>

        <div className="space-y-6 rounded-sheet border border-border bg-surface/90 p-6 shadow-raised backdrop-blur sm:p-8">
          {registered && (
            <p role="status" className="rounded-xl bg-emerald-500/10 p-3 text-center text-xs font-medium text-emerald-600 dark:text-emerald-400">
              Company registered successfully — sign in with your owner account below.
            </p>
          )}

          <form noValidate onSubmit={handleSubmit((values) => login.mutate(values))} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
              Work email
              <input
                type="email"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                placeholder="you@company.com"
                aria-invalid={Boolean(errors.email)}
                className="h-11 rounded-control border border-border bg-surface px-3 text-base focus:border-primary focus:ring-4 focus:ring-primary/15 sm:text-sm"
                {...register('email')}
              />
              {errors.email && (
                <span role="alert" className="text-xs text-rose-500 font-medium">
                  {errors.email.message}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-text">
              Password
              <input
                type="password"
                autoComplete="current-password"
                placeholder="••••••••••••"
                aria-invalid={Boolean(errors.password)}
                className="h-11 rounded-control border border-border bg-surface px-3 text-base focus:border-primary focus:ring-4 focus:ring-primary/15 sm:text-sm"
                {...register('password')}
              />
              {errors.password && (
                <span role="alert" className="text-xs text-rose-500 font-medium">
                  {errors.password.message}
                </span>
              )}
            </label>

            {serverError && (
              <p role="alert" className="rounded-control bg-danger/10 p-3 text-sm font-medium text-danger">
                {serverError}
              </p>
            )}

            <Button type="submit" size="lg" loading={isSubmitting || login.isPending} className="w-full font-semibold">
              {isSubmitting || login.isPending ? 'Signing in…' : 'Sign in'}
              {!(isSubmitting || login.isPending) && <ArrowRight className="h-4 w-4" />}
            </Button>
          </form>

          <div className="pt-4 border-t border-border flex items-center justify-between text-xs text-text-muted">
            <span>New to FusionOS?</span>
            <Link to="/register" className="font-semibold text-primary hover:underline">
              Register your company →
            </Link>
          </div>

        </div>
        <div className="text-center">
          <Link to="/admin/login" className="inline-flex items-center gap-1 text-xs text-text-muted hover:text-text hover:underline">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Platform admin sign-in
          </Link>
        </div>
      </div>
    </div>
  );
}
