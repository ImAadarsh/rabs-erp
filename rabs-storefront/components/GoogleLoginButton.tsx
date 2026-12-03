'use client';

import { useEffect, useRef, useState } from 'react';
import { StorefrontApi } from '@/lib/api';
import { useAuth } from './auth-context';

declare global {
  interface Window {
    google?: any;
  }
}

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '';

export default function GoogleLoginButton({ onDone }: { onDone?: () => void }) {
  const { signIn } = useAuth();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const btnRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!CLIENT_ID) return;
    if (window.google) {
      init();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = init;
    document.head.appendChild(script);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function init() {
    if (!window.google || !btnRef.current) return;
    window.google.accounts.id.initialize({
      client_id: CLIENT_ID,
      callback: handleCredential
    });
    window.google.accounts.id.renderButton(btnRef.current, {
      theme: 'outline',
      size: 'large',
      width: btnRef.current.offsetWidth || 320,
      text: 'continue_with'
    });
    setReady(true);
  }

  async function handleCredential(response: any) {
    try {
      const res = await StorefrontApi.googleLogin(response.credential);
      await signIn(res.accessToken, res.user);
      onDone?.();
    } catch (e: any) {
      setError(e?.message || 'Google sign-in failed');
    }
  }

  if (!CLIENT_ID) return null;

  return (
    <div>
      <div ref={btnRef} className="flex justify-center" />
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}
