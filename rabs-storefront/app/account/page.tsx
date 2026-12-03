'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Pencil, Trash2, Plus, LogOut } from 'lucide-react';
import { useAuth } from '@/components/auth-context';
import { StorefrontApi } from '@/lib/api';
import type { Address, StorefrontUser } from '@/lib/types';

const EMPTY = {
  firstName: '', lastName: '', company: '', addressLine1: '', addressLine2: '',
  city: '', stateProvince: '', postalCode: '', countryCode: 'GB', phone: '', email: '', isDefault: false
};

export default function AccountPage() {
  const { user, loading, signOut } = useAuth();
  const router = useRouter();

  const [profile, setProfile] = useState<StorefrontUser | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.push('/auth/login?next=/account');
      return;
    }
    StorefrontApi.me().then((u) => {
      setProfile(u);
      setFirstName(u.firstName);
      setLastName(u.lastName || '');
      setPhone(u.phone || '');
    }).catch(() => {});
    StorefrontApi.addresses().then(setAddresses).catch(() => {});
  }, [user, loading, router]);

  async function saveProfile() {
    setSavingProfile(true);
    setMessage(null);
    try {
      await StorefrontApi.updateMe({ firstName, lastName, phone });
      setMessage('Profile updated.');
    } catch (e: any) {
      setMessage(e?.message || 'Could not save.');
    } finally {
      setSavingProfile(false);
    }
  }

  function startEdit(a?: Address) {
    setEditing(a ? a.id : 'new');
    setForm(a ? {
      firstName: a.firstName, lastName: a.lastName || '', company: a.company || '', addressLine1: a.addressLine1,
      addressLine2: a.addressLine2 || '', city: a.city, stateProvince: a.stateProvince || '', postalCode: a.postalCode,
      countryCode: a.countryCode, phone: a.phone || '', email: a.email || '', isDefault: a.isDefault
    } : EMPTY);
  }

  async function saveAddress() {
    setBusy(true);
    setMessage(null);
    try {
      if (editing === 'new') {
        await StorefrontApi.createAddress(form);
      } else {
        await StorefrontApi.updateAddress(editing!, form);
      }
      setEditing(null);
      setAddresses(await StorefrontApi.addresses());
    } catch (e: any) {
      setMessage(e?.message || 'Could not save address.');
    } finally {
      setBusy(false);
    }
  }

  async function removeAddress(id: string) {
    await StorefrontApi.deleteAddress(id);
    setAddresses(await StorefrontApi.addresses());
  }

  if (loading) return <div className="mx-auto max-w-4xl px-6 py-20 text-neutral-500">Loading…</div>;

  return (
    <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="flex items-center justify-between">
        <h1 className="font-serif text-4xl font-semibold tracking-tight text-neutral-900">Your account</h1>
        <button onClick={() => { signOut(); router.push('/'); }} className="btn-outline h-10 px-4 text-sm"><LogOut size={16} /> Sign out</button>
      </div>

      {profile && (
        <div className="mt-8 rounded-2xl border border-neutral-200 bg-white p-6">
          <h2 className="font-serif text-xl font-semibold text-neutral-900">Profile</h2>
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="label">First name</label>
              <input className="input" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
            </div>
            <div>
              <label className="label">Last name</label>
              <input className="input" value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </div>
            <div>
              <label className="label">Phone</label>
              <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>
          <div className="mt-2 text-sm text-neutral-500">Email: {profile.email || '—'}</div>
          <button onClick={saveProfile} disabled={savingProfile} className="btn-brand mt-5">{savingProfile ? 'Saving…' : 'Save profile'}</button>
        </div>
      )}

      {message && <p className="mt-4 rounded-lg bg-neutral-100 p-3 text-sm text-neutral-700">{message}</p>}

      {/* Addresses */}
      <div className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="font-serif text-xl font-semibold text-neutral-900">Addresses</h2>
          <button onClick={() => startEdit()} className="btn-outline h-10 px-4 text-sm"><Plus size={16} /> Add address</button>
        </div>

        {editing && (
          <div className="mt-4 rounded-2xl border border-neutral-200 bg-white p-6">
            <h3 className="font-medium text-neutral-900">{editing === 'new' ? 'New address' : 'Edit address'}</h3>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {(
                [
                  ['firstName', 'First name'], ['lastName', 'Last name'], ['company', 'Company'],
                  ['addressLine1', 'Address line 1'], ['addressLine2', 'Address line 2'], ['city', 'City'],
                  ['stateProvince', 'County'], ['postalCode', 'Postcode'], ['countryCode', 'Country code'],
                  ['phone', 'Phone'], ['email', 'Email']
                ] as [keyof typeof EMPTY, string][]
              ).map(([key, label]) => (
                <div key={key} className={key === 'addressLine1' || key === 'addressLine2' || key === 'company' ? 'sm:col-span-2' : ''}>
                  <label className="label">{label}</label>
                  <input className="input" value={form[key] as string} onChange={(e) => setForm((s) => ({ ...s, [key]: e.target.value }))} />
                </div>
              ))}
              <label className="flex items-center gap-2 text-sm text-neutral-600 sm:col-span-2">
                <input type="checkbox" checked={form.isDefault} onChange={(e) => setForm((s) => ({ ...s, isDefault: e.target.checked }))} />
                Set as default
              </label>
            </div>
            <div className="mt-4 flex gap-3">
              <button onClick={saveAddress} disabled={busy} className="btn-brand">{busy ? 'Saving…' : 'Save'}</button>
              <button onClick={() => setEditing(null)} className="btn-ghost">Cancel</button>
            </div>
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {addresses.map((a) => (
            <div key={a.id} className="rounded-2xl border border-neutral-200 bg-white p-5">
              <div className="flex items-start justify-between">
                <div className="text-sm text-neutral-600">
                  <p className="font-medium text-neutral-900">{a.firstName} {a.lastName}</p>
                  <p>{a.addressLine1}{a.addressLine2 ? `, ${a.addressLine2}` : ''}</p>
                  <p>{a.city} {a.postalCode}</p>
                  {a.phone && <p>{a.phone}</p>}
                  {a.isDefault && <span className="mt-2 inline-block rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-600">Default</span>}
                </div>
                <div className="flex gap-1">
                  <button onClick={() => startEdit(a)} className="p-1.5 text-neutral-400 hover:text-neutral-900" aria-label="Edit"><Pencil size={16} /></button>
                  <button onClick={() => removeAddress(a.id)} className="p-1.5 text-neutral-400 hover:text-red-600" aria-label="Delete"><Trash2 size={16} /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-8">
        <Link href="/account/orders" className="text-sm font-medium text-neutral-900 underline-offset-4 hover:underline">View your orders →</Link>
      </div>
    </div>
  );
}
