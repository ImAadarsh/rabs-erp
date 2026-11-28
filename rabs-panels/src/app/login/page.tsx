'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { login, getGoogleAuthUrl } from '@/lib/api';
import { setSession } from '@/lib/auth';
import { BRAND } from '@/lib/brand';
import { BrandTile } from '@/components/shell-parts';
import { BrandWordmark } from '@/components/brand-wordmark';

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  useEffect(() => {
    const error = searchParams.get('error');
    const message = searchParams.get('message');
    const reason = searchParams.get('reason');
    if (error && message) {
      toast.error(message);
      router.replace('/login');
      return;
    }
    if (reason === 'expired') {
      toast.message('Your session ended. Please sign in again.');
      router.replace('/login');
    }
  }, [searchParams, router]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await login({ email, password });
      setSession(res.accessToken, res.refreshToken, res.user);
      const next = searchParams.get('next');
      const target = next && next.startsWith('/') && !next.startsWith('//') ? next : '/rabs';
      router.replace(target);
    } catch (e: any) {
      const err = e?.response?.data?.error;
      const details = Array.isArray(err?.details) ? err.details : [];
      const fieldHint = details
        .map((d: any) => {
          const path = Array.isArray(d?.path) ? d.path.join('.') : '';
          if (path === 'password' && d?.code === 'too_small') return 'Password must be at least 6 characters';
          if (path === 'email') return 'Enter a valid email address';
          return d?.message;
        })
        .filter(Boolean)
        .join('. ');
      const message = fieldHint || err?.message || e?.response?.data?.message || e?.message || 'Login failed';
      toast.error(message === 'Invalid payload' ? 'Check your email and password and try again.' : message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setGoogleLoading(true);
    try {
      const { authUrl } = await getGoogleAuthUrl();
      window.location.href = authUrl;
    } catch (e: any) {
      const message = e?.response?.data?.error?.message ?? e?.response?.data?.message ?? e?.message ?? 'Google login failed';
      toast.error(message);
      setGoogleLoading(false);
    }
  };

  return (
    <div className="relative grid min-h-screen grid-cols-1 bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]">
      {/* Auth column */}
      <div className="relative flex flex-col px-6 py-8 sm:px-10 lg:px-16">
        <div className="flex items-center gap-2.5">
          <BrandTile size={34} />
          <BrandWordmark tone="auto" size="sm" />
        </div>

        <div className="flex flex-1 items-center">
          <div className="mx-auto w-full max-w-[380px] animate-fade-in py-12">
            <h1 className="text-[30px] font-semibold leading-tight tracking-tight">Welcome back</h1>
            <p className="mt-2 text-[15px] text-muted-foreground">Sign in to run showroom jobs, CRM, HR and operations from one place.</p>

            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={googleLoading}
              className="mt-8 flex h-10 w-full items-center justify-center gap-2.5 rounded-[10px] border border-input bg-card text-sm font-medium shadow-xs transition hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              {googleLoading ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-foreground/20 border-t-foreground" />
                  <span>Connecting…</span>
                </>
              ) : (
                <>
                  <svg className="h-[18px] w-[18px]" viewBox="0 0 24 24" aria-hidden>
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                  </svg>
                  <span>Continue with Google</span>
                </>
              )}
            </button>

            <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
              <div className="h-px flex-1 bg-border" />
              or sign in with email
              <div className="h-px flex-1 bg-border" />
            </div>

            <form onSubmit={onSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="email" className="block text-[13px] font-medium">Work email</label>
                <input
                  id="email"
                  className="input h-10"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@rabsinteriors.app"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="password" className="block text-[13px] font-medium">Password</label>
                <div className="relative">
                  <input
                    id="password"
                    className="input h-10 pr-10"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground transition hover:text-foreground"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              <button className="btn btn-primary mt-2 h-10 w-full text-[14px]" disabled={loading}>
                {loading ? (
                  'Signing in…'
                ) : (
                  <>
                    Sign in <ArrowRight size={15} />
                  </>
                )}
              </button>
            </form>
          </div>
        </div>

        <p className="text-xs text-muted-foreground">© {new Date().getFullYear()} {BRAND.name} · {BRAND.address}</p>
      </div>

      {/* Brand panel */}
      <div className="relative m-3 ml-0 hidden overflow-hidden rounded-[20px] bg-[#0B0D14] text-white lg:block">
        <div
          aria-hidden
          className="absolute inset-0 opacity-[0.35]"
          style={{
            backgroundImage:
              'linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
            maskImage: 'radial-gradient(ellipse 80% 70% at 60% 40%, black 30%, transparent 75%)',
            WebkitMaskImage: 'radial-gradient(ellipse 80% 70% at 60% 40%, black 30%, transparent 75%)'
          }}
        />
        <div aria-hidden className="absolute -right-24 -top-32 h-[520px] w-[520px] rounded-full bg-[#A31F24]/45 blur-[120px]" />
        <div aria-hidden className="absolute -bottom-40 left-10 h-[380px] w-[380px] rounded-full bg-[#D4AF37]/20 blur-[120px]" />

        <div className="relative flex h-full flex-col justify-between p-12 xl:p-14">
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-white/70 backdrop-blur">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            All systems operational
          </div>

          <div className="relative mx-auto flex w-full max-w-[460px] flex-col items-center text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={BRAND.badge}
              alt={`${BRAND.name} — ${BRAND.tagline}`}
              className="h-60 w-60 rounded-full object-contain ring-2 ring-[#D4AF37]/60 drop-shadow-[0_18px_40px_rgba(212,175,55,0.28)]"
            />
            <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.04] px-5 py-4 backdrop-blur-md">
              <div className="text-xs font-semibold uppercase tracking-[0.2em] text-[#D4AF37]">
                {BRAND.products.join(' · ')}
              </div>
              <p className="mt-1.5 text-sm text-white/70">{BRAND.tagline}</p>
            </div>
          </div>

          <div>
            <h2 className="max-w-md font-display text-[34px] font-semibold leading-[1.1] tracking-tight">
              One workspace for every showroom, survey and team.
            </h2>
            <p className="mt-3 max-w-md text-[15px] leading-relaxed text-white/60">
              Enquiries, room measuring, quotes, CRM leads, HR, payroll and settings — connected, live and a single click apart.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-background">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
