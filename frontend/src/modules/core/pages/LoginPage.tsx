import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { apiClient, ApiError } from '../../../shared/api/client';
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
    <div className="flex min-h-screen flex-col justify-center items-center bg-surface-muted p-4">
      <div className="w-full max-w-md space-y-4">
        {/* Client Portal Header Badge */}
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
            <Building2 className="h-4 w-4 shrink-0" />
            <span>Enterprise Client Tenant Portal</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-text">Sign In to Your Enterprise Workspace</h1>
          <p className="text-xs text-text-muted">Enter your company staff credentials to access your modules & team workspace.</p>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-md space-y-6">
          {registered && (
            <p role="status" className="rounded-xl bg-emerald-500/10 p-3 text-center text-xs font-medium text-emerald-600 dark:text-emerald-400">
              Company registered successfully — sign in with your owner account below.
            </p>
          )}

          <form noValidate onSubmit={handleSubmit((values) => login.mutate(values))} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1 text-xs font-medium text-text">
              Work Email ID *
              <input
                type="email"
                autoComplete="username"
                placeholder="e.g. owner@clientdomain.com"
                aria-invalid={Boolean(errors.email)}
                className="rounded-xl border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                {...register('email')}
              />
              {errors.email && (
                <span role="alert" className="text-xs text-rose-500 font-medium">
                  {errors.email.message}
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-text">
              Password *
              <input
                type="password"
                autoComplete="current-password"
                placeholder="••••••••••••"
                aria-invalid={Boolean(errors.password)}
                className="rounded-xl border border-border bg-surface px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                {...register('password')}
              />
              {errors.password && (
                <span role="alert" className="text-xs text-rose-500 font-medium">
                  {errors.password.message}
                </span>
              )}
            </label>

            {serverError && (
              <p role="alert" className="rounded-lg bg-rose-500/10 p-2.5 text-xs text-rose-600 font-medium">
                {serverError}
              </p>
            )}

            <Button type="submit" disabled={isSubmitting || login.isPending} className="w-full py-2.5 rounded-xl font-semibold">
              {isSubmitting || login.isPending ? 'Signing in…' : 'Sign in to Workspace'}
              <ArrowRight className="h-4 w-4 ml-1.5" />
            </Button>
          </form>

          <div className="pt-4 border-t border-border flex items-center justify-between text-xs text-text-muted">
            <span>New Company?</span>
            <Link to="/register" className="font-semibold text-primary hover:underline">
              Create Enterprise Company Account →
            </Link>
          </div>

          <div className="pt-3 text-center border-t border-border">
            <Link to="/admin/login" className="text-xs font-semibold text-purple-600 dark:text-purple-400 hover:underline flex items-center justify-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5" />
              SaaS Owner / Platform Developer? Login to Admin Portal →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
