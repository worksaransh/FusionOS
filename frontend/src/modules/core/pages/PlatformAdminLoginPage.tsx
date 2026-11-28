import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate, Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { apiClient, ApiError } from '../../../shared/api/client';
import { Button } from '../../../shared/ui/Button';
import { useAuthStore, type AuthSession } from '../../../shared/auth/authStore';
import { ShieldCheck, Sparkles, Server, CheckCircle2, Lock, ArrowRight, Building2 } from 'lucide-react';

const schema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

type FormValues = z.infer<typeof schema>;

export function PlatformAdminLoginPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const [nonAdminNotice, setNonAdminNotice] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      email: 'admin@fusionos.com',
      password: 'Password123!',
    },
  });

  const loginMutation = useMutation({
    mutationFn: (values: FormValues) =>
      apiClient.post<AuthSession>('/core/auth/login', {
        email: values.email.trim().toLowerCase(),
        password: values.password.trim(),
      }),
    onSuccess: (result) => {
      setSession(result);

      // Validate @fusionos.com domain status
      const email = (result.email || '').toLowerCase();
      const isOwner =
        email.endsWith('@fusionos.com') ||
        email.endsWith('@fusionos-test.local') ||
        (result.permissions && result.permissions.includes('core.tenant.manage'));

      if (isOwner) {
        navigate('/admin/platform');
      } else {
        setNonAdminNotice(
          `Account ${email} is an Enterprise Client account. Redirecting you to the Client Tenant Dashboard…`
        );
        setTimeout(() => navigate('/dashboard'), 2000);
      }
    },
    onError: (err) => {
      const apiErr = err as { problem?: { title?: string; errors?: Record<string, string[]>; detail?: string } };
      const firstErr = apiErr.problem?.errors
        ? Object.values(apiErr.problem.errors).flat()[0]
        : null;
      const msg = firstErr || apiErr.problem?.title || apiErr.problem?.detail || (err as Error)?.message || 'Invalid SaaS Owner credentials.';
      setNonAdminNotice(msg);
    },
  });

  const onSubmit = (values: FormValues) => {
    setNonAdminNotice(null);
    loginMutation.mutate(values);
  };

  const handleFillOwnerCredentials = () => {
    setValue('email', 'admin@fusionos.com');
    setValue('password', 'Password123!');
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-center py-12 sm:px-6 lg:px-8 relative overflow-hidden">
      {/* High-tech Background Ambient Glow */}
      <div className="absolute -top-40 -left-40 h-96 w-96 rounded-full bg-purple-600/20 blur-3xl" />
      <div className="absolute -bottom-40 -right-40 h-96 w-96 rounded-full bg-cyan-600/20 blur-3xl" />

      <div className="sm:mx-auto sm:w-full sm:max-w-md relative z-10 space-y-3 text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-purple-500/30 bg-purple-500/10 px-3 sm:px-4 py-1 text-xs font-semibold text-purple-400">
          <ShieldCheck className="h-4 w-4 shrink-0 text-purple-400" />
          <span>FusionOS Developer & SaaS Owner Portal</span>
        </div>

        <h1 className="text-3xl font-extrabold tracking-tight text-white">
          SaaS Owner Developer Portal
        </h1>
        <p className="text-xs text-slate-400">
          Central Multi-Tenant Infrastructure, Platform Analytics & Executive Onboarding Workbench.
        </p>

        {/* System Health Indicators */}
        <div className="flex items-center justify-center gap-4 pt-1 text-[11px] font-mono text-slate-400">
          <span className="flex items-center gap-1">
            <Server className="h-3.5 w-3.5 text-emerald-400" /> PostgreSQL 18 Online
          </span>
          <span className="flex items-center gap-1">
            <Sparkles className="h-3.5 w-3.5 text-cyan-400" /> API Host :5000 Active
          </span>
        </div>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md relative z-10">
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl py-8 px-4 shadow-2xl backdrop-blur-xl sm:px-10 space-y-6">
          {nonAdminNotice && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl bg-amber-500/10 border border-amber-500/20 p-3.5 text-xs text-amber-300 font-medium"
            >
              <Lock className="h-4 w-4 shrink-0" />
              <span>{nonAdminNotice}</span>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
                SaaS Owner Email (@fusionos.com)
              </label>
              <input
                {...register('email')}
                type="email"
                placeholder="admin@fusionos.com"
                className="mt-1.5 block w-full rounded-xl border border-slate-700 bg-slate-850 px-3.5 py-2.5 text-sm font-mono text-white focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
              />
              <p className="mt-1 text-[11px] text-purple-400">Official SaaS Owner Email: <strong className="text-white">admin@fusionos.com</strong></p>
              {errors.email && (
                <p className="mt-1 text-xs text-rose-400">{errors.email.message}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Security Password
              </label>
              <input
                {...register('password')}
                type="password"
                placeholder="••••••••••••"
                className="mt-1.5 block w-full rounded-xl border border-slate-700 bg-slate-850 px-3.5 py-2.5 text-sm text-white focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-500/20"
              />
              {errors.password && (
                <p className="mt-1 text-xs text-rose-400">{errors.password.message}</p>
              )}
            </div>

            <div className="pt-2">
              <Button
                type="submit"
                disabled={loginMutation.isPending}
                className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white font-semibold py-2.5 rounded-xl shadow-lg transition-all"
              >
                {loginMutation.isPending ? 'Authenticating Owner…' : 'Sign In as SaaS Owner'}
                <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
            </div>
          </form>

          {/* Quick Demo Fill Credentials Button */}
          <div className="pt-4 border-t border-slate-800 flex items-center justify-between">
            <button
              type="button"
              onClick={handleFillOwnerCredentials}
              className="text-xs font-semibold text-purple-400 hover:text-purple-300 flex items-center gap-1"
            >
              <Sparkles className="h-3.5 w-3.5" /> Fill Owner Credentials (admin@fusionos.com)
            </button>
          </div>

          <div className="pt-2 text-center border-t border-slate-800">
            <Link
              to="/login"
              className="text-xs font-medium text-slate-400 hover:text-white flex items-center justify-center gap-1"
            >
              <Building2 className="h-3.5 w-3.5 text-blue-400" />
              Are you an Enterprise Client Tenant? Go to Client Login →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
