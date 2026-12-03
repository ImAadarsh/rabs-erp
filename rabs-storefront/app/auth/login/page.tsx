'use client';

import { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { StorefrontApi } from '@/lib/api';
import { useAuth } from '@/components/auth-context';
import GoogleLoginButton from '@/components/GoogleLoginButton';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get('next') || '/account';
  const { signIn } = useAuth();

  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await StorefrontApi.login(identifier, password);
      await signIn(res.accessToken, res.user);
      router.push(next);
    } catch (err: any) {
      setError(err?.message || 'Sign in failed');
    } finally {
      setBusy(false);
    }
  }

  async function requestCode() {
    setError(null);
    setBusy(true);
    try {
      await StorefrontApi.requestOtp(identifier, 'login');
      setCodeSent(true);
    } catch (err: any) {
      setError(err?.message || 'Could not send code');
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await StorefrontApi.verifyOtp(identifier, code, 'login');
      await signIn(res.accessToken, res.user);
      router.push(next);
    } catch (err: any) {
      setError(err?.message || 'Verification failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-6 py-16">
      <div className="rounded-3xl border border-neutral-200 bg-white p-8 card-shadow">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/rabs-logo.png" alt="RABS Carpets & Furniture" className="mx-auto h-12 w-auto rounded-lg" />
        <h1 className="mt-6 font-serif text-3xl font-semibold text-neutral-900">Welcome back</h1>
        <p className="mt-2 text-sm text-neutral-500">Sign in to your account.</p>

        {mode === 'password' ? (
          <form onSubmit={submitPassword} className="mt-8 space-y-4">
            <div>
              <label className="label">Email or phone</label>
              <input className="input" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
            </div>
            <div>
              <label className="label">Password</label>
              <input type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={busy} className="btn-brand w-full">{busy ? 'Signing in…' : 'Sign in'}</button>
            <button type="button" onClick={() => { setMode('otp'); setError(null); }} className="w-full text-center text-sm text-neutral-500 underline-offset-4 hover:underline">
              Use a one-time code instead
            </button>
          </form>
        ) : (
          <form onSubmit={verifyCode} className="mt-8 space-y-4">
            <div>
              <label className="label">Email or phone</label>
              <div className="flex gap-2">
                <input className="input" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
                <button type="button" onClick={requestCode} disabled={busy} className="btn-outline shrink-0">{codeSent ? 'Resend' : 'Send code'}</button>
              </div>
            </div>
            {codeSent && (
              <div>
                <label className="label">Enter code</label>
                <input className="input text-center text-lg tracking-[0.4em]" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} required />
              </div>
            )}
            {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={busy || !codeSent} className="btn-brand w-full">{busy ? 'Verifying…' : 'Verify & sign in'}</button>
            <button type="button" onClick={() => { setMode('password'); setError(null); }} className="w-full text-center text-sm text-neutral-500 underline-offset-4 hover:underline">
              Use password instead
            </button>
          </form>
        )}

        <div className="my-6 flex items-center gap-3 text-xs text-neutral-400">
          <span className="h-px flex-1 bg-neutral-200" />or<span className="h-px flex-1 bg-neutral-200" />
        </div>

        <GoogleLoginButton onDone={() => router.push(next)} />

        <p className="mt-6 text-center text-sm text-neutral-500">
          Don&apos;t have an account? <Link href={`/auth/register?next=${encodeURIComponent(next)}`} className="font-medium text-neutral-900 underline-offset-4 hover:underline">Create one</Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-md px-6 py-16 text-neutral-500">Loading…</div>}>
      <LoginForm />
    </Suspense>
  );
}
