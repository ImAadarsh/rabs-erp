'use client';

import { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { StorefrontApi } from '@/lib/api';
import { useAuth } from '@/components/auth-context';
import GoogleLoginButton from '@/components/GoogleLoginButton';

function RegisterForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get('next') || '/account';
  const { signIn } = useAuth();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!email && !phone) {
      setError('Please provide an email or phone number.');
      return;
    }
    setBusy(true);
    try {
      const res = await StorefrontApi.register({
        firstName,
        lastName: lastName || undefined,
        email: email || null,
        phone: phone || null,
        password,
        marketingOptIn: true
      });
      await signIn(res.accessToken, res.user);
      router.push(next);
    } catch (err: any) {
      setError(err?.message || 'Could not create your account');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-6 py-16">
      <div className="rounded-3xl border border-neutral-200 bg-white p-8 card-shadow">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/rabs-logo.png" alt="RABS Carpets & Furniture" className="mx-auto h-12 w-auto rounded-lg" />
        <h1 className="mt-6 font-serif text-3xl font-semibold text-neutral-900">Create an account</h1>
        <p className="mt-2 text-sm text-neutral-500">Track orders, save addresses and checkout faster.</p>

        <form onSubmit={submit} className="mt-8 space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="label">First name</label>
              <input className="input" value={firstName} onChange={(e) => setFirstName(e.target.value)} required />
            </div>
            <div>
              <label className="label">Last name</label>
              <input className="input" value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="label">Email</label>
            <input type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label className="label">Phone (optional)</label>
            <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div>
            <label className="label">Password (8+ characters)</label>
            <input type="password" className="input" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
          </div>
          {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={busy} className="btn-brand w-full">{busy ? 'Creating account…' : 'Create account'}</button>
        </form>

        <div className="my-6 flex items-center gap-3 text-xs text-neutral-400">
          <span className="h-px flex-1 bg-neutral-200" />or<span className="h-px flex-1 bg-neutral-200" />
        </div>

        <GoogleLoginButton onDone={() => router.push(next)} />

        <p className="mt-6 text-center text-sm text-neutral-500">
          Already have an account? <Link href={`/auth/login?next=${encodeURIComponent(next)}`} className="font-medium text-neutral-900 underline-offset-4 hover:underline">Sign in</Link>
        </p>
      </div>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-md px-6 py-16 text-neutral-500">Loading…</div>}>
      <RegisterForm />
    </Suspense>
  );
}
