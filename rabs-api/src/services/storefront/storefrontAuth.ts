/** Storefront customer auth: email/password, phone/email OTP, Google, JWT, profile + addresses. */
import jwt from 'jsonwebtoken';
import { AppDataSource } from '@config/data-source.js';
import { env } from '@config/env.js';
import { StorefrontUser } from '@entities/storefront/StorefrontUser.js';
import { StorefrontOtp } from '@entities/storefront/StorefrontOtp.js';
import { StorefrontAddress } from '@entities/storefront/StorefrontAddress.js';
import { hashPassword, verifyPassword } from '@utils/password.js';
import { notifyEmail, notifySms } from '@services/rabs/rabsNotify.js';
import {
  bad, conflict, notFound, unauthorized, storefrontOrgId, normalizeEmail, normalizePhone
} from './storefrontCore.js';

export type StorefrontAuth = { userId: string; orgId: string; typ: 'storefront' };

const secret = () => env.STOREFRONT_JWT_SECRET || env.JWT_ACCESS_SECRET;
const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

function publicUser(u: StorefrontUser) {
  return {
    id: String(u.id),
    email: u.email,
    phone: u.phone,
    firstName: u.firstName,
    lastName: u.lastName,
    avatarUrl: u.avatarUrl,
    marketingOptIn: u.marketingOptIn,
    createdAt: u.createdAt
  };
}

function signToken(userId: string, orgId: string): string {
  return jwt.sign({ sub: String(userId), orgId: String(orgId), typ: 'storefront' } as StorefrontAuth & { sub: string }, secret(), {
    expiresIn: env.STOREFRONT_JWT_TTL
  });
}

export function parseAuth(header: string | undefined): StorefrontAuth {
  if (!header?.startsWith('Bearer ')) throw unauthorized();
  try {
    const payload = jwt.verify(header.substring(7), secret()) as any;
    if (payload.typ !== 'storefront' || !payload.sub || !payload.orgId) throw new Error('bad');
    return { userId: String(payload.sub), orgId: String(payload.orgId), typ: 'storefront' };
  } catch {
    throw unauthorized();
  }
}

function normalizeIdentifier(raw: string): { email?: string; phone?: string; key: string } {
  const s = raw.trim();
  if (s.includes('@')) {
    const email = normalizeEmail(s);
    return { email, key: `e:${email}` };
  }
  const phone = normalizePhone(s);
  return { phone, key: `p:${phone}` };
}

async function deliverOtp(identifier: string, code: string, purpose: string, emailTo?: string, phoneTo?: string) {
  const label = purpose === 'password_reset' ? 'password reset code' : 'verification code';
  let sentEmail = false;
  let sentSms = false;

  if (emailTo) {
    const r = await notifyEmail({
      to: emailTo,
      subject: `Your RABS Interiors ${label}`,
      html: `<p>Your ${label} is:</p><p style="font-size:28px;font-weight:700;letter-spacing:4px">${code}</p><p>It expires in 10 minutes. If you did not request this, you can ignore this email.</p>`,
      text: `Your ${label} is ${code}. It expires in 10 minutes.`
    });
    sentEmail = r.sent;
  }
  if (phoneTo) {
    const r = await notifySms({ to: phoneTo, body: `RABS Interiors ${label}: ${code}. Expires in 10 minutes.` });
    sentSms = r.sent;
  }

  return { sentEmail, sentSms };
}

export async function requestOtp(input: { identifier: string; purpose?: 'login' | 'register' | 'password_reset' }) {
  const purpose = input.purpose || 'login';
  const id = normalizeIdentifier(input.identifier);
  if (!id.email && !id.phone) throw bad('Enter a valid email or phone number');
  const orgId = storefrontOrgId();

  // For login/password_reset the account must already exist.
  if (purpose !== 'register') {
    const existing = await AppDataSource.getRepository(StorefrontUser).findOne({
      where: id.email
        ? { organizationId: orgId, email: id.email }
        : { organizationId: orgId, phone: id.phone }
    });
    if (!existing) {
      if (purpose === 'password_reset') throw notFound('Account');
      throw bad('No account found with that email or phone. Please sign up first.');
    }
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  const repo = AppDataSource.getRepository(StorefrontOtp);
  // Invalidate previous unconsumed codes for this identifier+purpose.
  await repo.update({ organizationId: orgId, identifier: id.key, purpose, consumed: false }, { consumed: true });

  await repo.save(
    repo.create({
      organizationId: orgId,
      identifier: id.key,
      code,
      purpose,
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
      attempts: 0,
      consumed: false
    })
  );

  const delivery = await deliverOtp(id.key, code, purpose, id.email, id.phone);
  const sent = delivery.sentEmail || delivery.sentSms;
  const payload: Record<string, unknown> = {
    ok: true,
    message: sent ? `A code has been sent to ${id.email || id.phone}.` : undefined
  };
  if (!sent && env.NODE_ENV !== 'production') {
    payload.devCode = code;
    payload.message = 'No email/SMS provider is configured, so the code is returned for development only.';
  }
  if (!sent && env.NODE_ENV === 'production') {
    throw bad('Unable to send a verification code right now. Please try again shortly.');
  }
  return payload;
}

export async function verifyOtp(input: { identifier: string; code: string; purpose?: 'login' | 'register' | 'password_reset' }) {
  const purpose = input.purpose || 'login';
  const id = normalizeIdentifier(input.identifier);
  const orgId = storefrontOrgId();
  const repo = AppDataSource.getRepository(StorefrontOtp);

  const otp = await repo.findOne({
    where: { organizationId: orgId, identifier: id.key, purpose, consumed: false },
    order: { id: 'DESC' }
  });
  if (!otp || otp.expiresAt.getTime() < Date.now()) throw bad('Code expired. Request a new one.');
  if (otp.attempts >= MAX_OTP_ATTEMPTS) {
    await repo.update({ id: otp.id }, { consumed: true });
    throw bad('Too many attempts. Request a new code.');
  }
  if (otp.code !== input.code.trim()) {
    await repo.increment({ id: otp.id }, 'attempts', 1);
    throw bad('That code is not correct.');
  }
  await repo.update({ id: otp.id }, { consumed: true });

  let user = await AppDataSource.getRepository(StorefrontUser).findOne({
    where: id.email
      ? { organizationId: orgId, email: id.email }
      : { organizationId: orgId, phone: id.phone }
  });

  // Auto-register on 'register' purpose.
  if (!user && purpose === 'register') {
    const users = AppDataSource.getRepository(StorefrontUser);
    user = await users.save(
      users.create({
        organizationId: orgId,
        email: id.email || null,
        phone: id.phone || null,
        firstName: id.email ? id.email.split('@')[0] : 'Customer',
        lastName: null
      })
    );
  }
  if (!user) throw notFound('Account');
  if (user.status === 'suspended') throw bad('This account has been suspended. Please contact support.');

  return { accessToken: signToken(user.id, orgId), user: publicUser(user) };
}

export async function register(input: {
  firstName: string;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  password: string;
  marketingOptIn?: boolean;
}) {
  const orgId = storefrontOrgId();
  const email = input.email ? normalizeEmail(input.email) : null;
  const phone = input.phone ? normalizePhone(input.phone) : null;
  if (!email && !phone) throw bad('Provide an email or phone number');
  if (!input.password || input.password.length < 8) throw bad('Password must be at least 8 characters');
  if (!input.firstName?.trim()) throw bad('First name is required');

  const users = AppDataSource.getRepository(StorefrontUser);
  const clash = await users.findOne({
    where: [
      ...(email ? [{ organizationId: orgId, email }] : []),
      ...(phone ? [{ organizationId: orgId, phone }] : [])
    ]
  });
  if (clash) throw conflict('An account with that email or phone already exists');

  const user = await users.save(
    users.create({
      organizationId: orgId,
      email,
      phone,
      passwordHash: await hashPassword(input.password),
      firstName: input.firstName.trim(),
      lastName: input.lastName?.trim() || null,
      marketingOptIn: !!input.marketingOptIn
    })
  );
  return { accessToken: signToken(user.id, orgId), user: publicUser(user) };
}

export async function login(input: { identifier: string; password: string }) {
  const id = normalizeIdentifier(input.identifier);
  const orgId = storefrontOrgId();
  const user = await AppDataSource.getRepository(StorefrontUser).findOne({
    where: id.email
      ? { organizationId: orgId, email: id.email }
      : { organizationId: orgId, phone: id.phone }
  });
  if (!user || !user.passwordHash) throw unauthorized('Invalid credentials');
  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) throw unauthorized('Invalid credentials');
  if (user.status === 'suspended') throw bad('This account has been suspended. Please contact support.');
  return { accessToken: signToken(user.id, orgId), user: publicUser(user) };
}

export async function googleLogin(input: { googleId: string; email: string; name?: string | null; avatarUrl?: string | null }) {
  const orgId = storefrontOrgId();
  const email = normalizeEmail(input.email);
  const users = AppDataSource.getRepository(StorefrontUser);

  let user = await users.findOne({ where: { organizationId: orgId, googleId: input.googleId } });
  if (!user) user = await users.findOne({ where: { organizationId: orgId, email } });

  if (!user) {
    const [first, ...rest] = (input.name || email.split('@')[0]).split(' ');
    user = await users.save(
      users.create({
        organizationId: orgId,
        email,
        googleId: input.googleId,
        firstName: first || 'Customer',
        lastName: rest.join(' ') || null,
        avatarUrl: input.avatarUrl || null
      })
    );
  } else if (!user.googleId) {
    await users.update({ id: user.id }, { googleId: input.googleId, ...(input.avatarUrl ? { avatarUrl: input.avatarUrl } : {}) });
    user = (await users.findOne({ where: { id: user.id } }))!;
  }

  if (user.status === 'suspended') throw bad('This account has been suspended. Please contact support.');
  return { accessToken: signToken(user.id, orgId), user: publicUser(user) };
}

export async function me(auth: StorefrontAuth) {
  const user = await AppDataSource.getRepository(StorefrontUser).findOne({ where: { id: auth.userId as any } });
  if (!user || String(user.organizationId) !== auth.orgId) throw notFound('Account');
  return publicUser(user);
}

export async function updateMe(auth: StorefrontAuth, input: {
  firstName?: string;
  lastName?: string | null;
  phone?: string | null;
  marketingOptIn?: boolean;
  avatarUrl?: string | null;
}) {
  const users = AppDataSource.getRepository(StorefrontUser);
  const user = await users.findOne({ where: { id: auth.userId as any } });
  if (!user || String(user.organizationId) !== auth.orgId) throw notFound('Account');

  const patch: Partial<StorefrontUser> = {};
  if (input.firstName !== undefined && input.firstName.trim()) patch.firstName = input.firstName.trim();
  if (input.lastName !== undefined) patch.lastName = input.lastName?.trim() || null;
  if (input.phone !== undefined) patch.phone = input.phone ? normalizePhone(input.phone) : null;
  if (input.marketingOptIn !== undefined) patch.marketingOptIn = input.marketingOptIn;
  if (input.avatarUrl !== undefined) patch.avatarUrl = input.avatarUrl || null;
  await users.update({ id: user.id }, patch);
  return me(auth);
}

// ---- Addresses -----------------------------------------------------------------

function addressPayload(a: StorefrontAddress) {
  return {
    id: String(a.id),
    addressType: a.addressType,
    firstName: a.firstName,
    lastName: a.lastName,
    company: a.company,
    addressLine1: a.addressLine1,
    addressLine2: a.addressLine2,
    city: a.city,
    stateProvince: a.stateProvince,
    postalCode: a.postalCode,
    countryCode: a.countryCode,
    phone: a.phone,
    email: a.email,
    isDefault: a.isDefault
  };
}

export async function listAddresses(auth: StorefrontAuth) {
  const rows = await AppDataSource.getRepository(StorefrontAddress).find({
    where: { organizationId: auth.orgId, userId: auth.userId as any },
    order: { isDefault: 'DESC', id: 'ASC' }
  });
  return rows.map(addressPayload);
}

type AddressInput = {
  addressType?: 'shipping' | 'billing';
  firstName: string;
  lastName?: string | null;
  company?: string | null;
  addressLine1: string;
  addressLine2?: string | null;
  city: string;
  stateProvince?: string | null;
  postalCode: string;
  countryCode?: string;
  phone?: string | null;
  email?: string | null;
  isDefault?: boolean;
};

function validateAddress(input: AddressInput) {
  if (!input.firstName?.trim()) throw bad('First name is required');
  if (!input.addressLine1?.trim()) throw bad('Address line 1 is required');
  if (!input.city?.trim()) throw bad('City is required');
  if (!input.postalCode?.trim()) throw bad('Postcode is required');
}

export async function createAddress(auth: StorefrontAuth, input: AddressInput) {
  validateAddress(input);
  const repo = AppDataSource.getRepository(StorefrontAddress);
  if (input.isDefault) await repo.update({ organizationId: auth.orgId, userId: auth.userId as any }, { isDefault: false });
  const a = await repo.save(
    repo.create({
      organizationId: auth.orgId,
      userId: auth.userId,
      addressType: input.addressType || 'shipping',
      firstName: input.firstName.trim(),
      lastName: input.lastName?.trim() || null,
      company: input.company?.trim() || null,
      addressLine1: input.addressLine1.trim(),
      addressLine2: input.addressLine2?.trim() || null,
      city: input.city.trim(),
      stateProvince: input.stateProvince?.trim() || null,
      postalCode: input.postalCode.trim(),
      countryCode: (input.countryCode || 'GB').toUpperCase(),
      phone: input.phone || null,
      email: input.email || null,
      isDefault: !!input.isDefault
    })
  );
  return addressPayload(a);
}

export async function updateAddress(auth: StorefrontAuth, addressId: string, input: Partial<AddressInput>) {
  const repo = AppDataSource.getRepository(StorefrontAddress);
  const existing = await repo.findOne({ where: { id: addressId as any, organizationId: auth.orgId, userId: auth.userId as any } });
  if (!existing) throw notFound('Address');
  if (input.isDefault) await repo.update({ organizationId: auth.orgId, userId: auth.userId as any }, { isDefault: false });

  const merged: AddressInput = {
    addressType: input.addressType || existing.addressType,
    firstName: input.firstName?.trim() || existing.firstName,
    lastName: input.lastName !== undefined ? input.lastName?.trim() || null : existing.lastName,
    company: input.company !== undefined ? input.company?.trim() || null : existing.company,
    addressLine1: input.addressLine1?.trim() || existing.addressLine1,
    addressLine2: input.addressLine2 !== undefined ? input.addressLine2?.trim() || null : existing.addressLine2,
    city: input.city?.trim() || existing.city,
    stateProvince: input.stateProvince !== undefined ? input.stateProvince?.trim() || null : existing.stateProvince,
    postalCode: input.postalCode?.trim() || existing.postalCode,
    countryCode: (input.countryCode || existing.countryCode).toUpperCase(),
    phone: input.phone !== undefined ? input.phone || null : existing.phone,
    email: input.email !== undefined ? input.email || null : existing.email,
    isDefault: input.isDefault !== undefined ? input.isDefault : existing.isDefault
  };
  validateAddress(merged);

  await repo.update({ id: existing.id }, {
    addressType: merged.addressType,
    firstName: merged.firstName,
    lastName: merged.lastName,
    company: merged.company,
    addressLine1: merged.addressLine1,
    addressLine2: merged.addressLine2,
    city: merged.city,
    stateProvince: merged.stateProvince,
    postalCode: merged.postalCode,
    countryCode: merged.countryCode,
    phone: merged.phone,
    email: merged.email,
    isDefault: merged.isDefault
  });
  return addressPayload((await repo.findOne({ where: { id: existing.id } }))!);
}

export async function deleteAddress(auth: StorefrontAuth, addressId: string) {
  const repo = AppDataSource.getRepository(StorefrontAddress);
  const existing = await repo.findOne({ where: { id: addressId as any, organizationId: auth.orgId, userId: auth.userId as any } });
  if (!existing) throw notFound('Address');
  await repo.remove(existing);
  return { ok: true };
}
