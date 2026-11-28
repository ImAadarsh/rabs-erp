/**
 * Customer/staff notifications — SMTP email (with attachments), env-gated WhatsApp (Meta Cloud API or Twilio),
 * SMS stub, and channel capability status.
 */
import { env } from '@config/env.js';
import { isSmtpConfigured, sendSmtpMail } from '@services/marketing/email/SmtpGmailProvider.js';
import type { EmailAttachment } from '@services/marketing/email/EmailProvider.js';

export type WhatsAppProviderKind = 'meta' | 'twilio' | null;

export function activeWhatsAppProvider(): WhatsAppProviderKind {
  const pref = (env.WHATSAPP_PROVIDER || 'auto').toLowerCase();
  const hasMeta = Boolean(env.WHATSAPP_TOKEN && env.WHATSAPP_PHONE_NUMBER_ID);
  const hasTwilio = Boolean(env.WHATSAPP_TWILIO_ACCOUNT_SID && env.WHATSAPP_TWILIO_AUTH_TOKEN && env.WHATSAPP_TWILIO_FROM);
  if (pref === 'meta') return hasMeta ? 'meta' : null;
  if (pref === 'twilio') return hasTwilio ? 'twilio' : null;
  if (hasMeta) return 'meta';
  if (hasTwilio) return 'twilio';
  return null;
}

export function isWhatsAppConfigured(): boolean {
  return activeWhatsAppProvider() !== null;
}

export function notifyChannelsStatus() {
  const waProvider = activeWhatsAppProvider();
  return {
    email: isSmtpConfigured(),
    whatsapp: waProvider !== null,
    whatsappProvider: waProvider,
    sms: Boolean(env.SMS_PROVIDER_API_KEY && env.SMS_PROVIDER_FROM && env.SMS_PROVIDER_URL),
    push: Boolean(env.FCM_SERVER_KEY),
    calendar: Boolean(env.GOOGLE_CALENDAR_REFRESH_TOKEN && env.GOOGLE_CLIENT_ID)
  };
}

export async function notifyEmail(opts: {
  to: string | null | undefined;
  subject: string;
  html: string;
  text?: string;
  attachments?: EmailAttachment[];
}): Promise<{ sent: boolean; reason?: string; messageId?: string }> {
  if (!opts.to?.includes('@')) return { sent: false, reason: 'No email address' };
  if (!isSmtpConfigured()) return { sent: false, reason: 'SMTP not configured (SMTP_HOST/USER/PASS)' };
  try {
    const r = await sendSmtpMail({
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      attachments: opts.attachments
    });
    return { sent: true, messageId: r.messageId };
  } catch (e: any) {
    console.warn('[rabsNotify] email', e?.message || e);
    return { sent: false, reason: String(e?.message || e) };
  }
}

/** Normalize UK/international phone numbers into digits-only E.164 (without leading +). */
export function normalizeWhatsAppPhone(raw: string | null | undefined, defaultCc = env.WHATSAPP_DEFAULT_COUNTRY_CODE || '44'): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let digits = trimmed.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) {
    digits = digits.slice(1).replace(/\D/g, '');
  } else {
    digits = digits.replace(/\D/g, '');
    if (digits.startsWith('00')) {
      digits = digits.slice(2);
    } else if (digits.startsWith('0')) {
      digits = `${defaultCc.replace(/\D/g, '')}${digits.slice(1)}`;
    }
  }
  return digits.length >= 9 && digits.length <= 15 ? digits : '';
}

export interface WhatsAppResult {
  sent: boolean;
  configured: boolean;
  provider?: WhatsAppProviderKind;
  messageId?: string;
  reason?: string;
}

export async function notifyWhatsApp(opts: {
  to: string | null | undefined;
  body: string;
  templateName?: string;
  templateParams?: string[];
  languageCode?: string;
}): Promise<WhatsAppResult> {
  const provider = activeWhatsAppProvider();
  if (!provider) {
    return {
      sent: false,
      configured: false,
      provider: null,
      reason: 'WhatsApp not configured (set WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID or WHATSAPP_TWILIO_*)'
    };
  }
  const phone = normalizeWhatsAppPhone(opts.to);
  if (!phone) {
    return { sent: false, configured: true, provider, reason: 'No valid customer WhatsApp phone number' };
  }

  try {
    if (provider === 'meta') {
      const apiVer = env.WHATSAPP_API_VERSION || 'v21.0';
      const url = `https://graph.facebook.com/${apiVer}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
      const useTemplate = process.env.WHATSAPP_USE_TEMPLATES === 'true' && Boolean(opts.templateName);
      const payload = useTemplate
        ? {
            messaging_product: 'whatsapp',
            to: phone,
            type: 'template',
            template: {
              name: opts.templateName,
              language: { code: opts.languageCode || 'en_GB' },
              ...(opts.templateParams?.length
                ? {
                    components: [
                      {
                        type: 'body',
                        parameters: opts.templateParams.map((text) => ({ type: 'text', text }))
                      }
                    ]
                  }
                : {})
            }
          }
        : {
            messaging_product: 'whatsapp',
            recipient_type: 'individual',
            to: phone,
            type: 'text',
            text: { preview_url: false, body: opts.body }
          };

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.WHATSAPP_TOKEN}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const json: any = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = json?.error?.message || `WhatsApp Cloud API ${res.status}`;
        return { sent: false, configured: true, provider, reason: msg };
      }
      return {
        sent: true,
        configured: true,
        provider,
        messageId: json?.messages?.[0]?.id
      };
    }

    // Twilio WhatsApp
    const sid = env.WHATSAPP_TWILIO_ACCOUNT_SID;
    const auth = Buffer.from(`${sid}:${env.WHATSAPP_TWILIO_AUTH_TOKEN}`).toString('base64');
    const fromRaw = env.WHATSAPP_TWILIO_FROM.startsWith('whatsapp:')
      ? env.WHATSAPP_TWILIO_FROM
      : `whatsapp:+${env.WHATSAPP_TWILIO_FROM.replace(/^\+/, '')}`;
    const form = new URLSearchParams({
      From: fromRaw,
      To: `whatsapp:+${phone}`,
      Body: opts.body
    });
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: form.toString()
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { sent: false, configured: true, provider, reason: json?.message || `Twilio API ${res.status}` };
    }
    return { sent: true, configured: true, provider, messageId: json?.sid };
  } catch (e: any) {
    console.warn('[rabsNotify] whatsapp', e?.message || e);
    return { sent: false, configured: true, provider, reason: String(e?.message || e) };
  }
}

export const whatsappTemplates = {
  appointmentBooked(p: { customerName: string; jobNumber: string; date: string; slot?: string | null; address?: string | null; businessName?: string }) {
    const biz = p.businessName || 'RABS Carpets & Furniture';
    const slotTxt = p.slot ? ` (${p.slot})` : '';
    const addrTxt = p.address ? `\nAddress: ${p.address}` : '';
    return {
      templateName: 'rabs_appointment_booked',
      templateParams: [p.customerName, p.jobNumber, `${p.date}${slotTxt}`],
      body: `Hi ${p.customerName}, your appointment with ${biz} for job ${p.jobNumber} is booked for ${p.date}${slotTxt}.${addrTxt}\nThank you!`
    };
  },
  quoteSent(p: { customerName: string; quoteNumber: string; total: number; validUntil?: string | null; portalUrl?: string | null; businessName?: string }) {
    const biz = p.businessName || 'RABS Carpets & Furniture';
    const valid = p.validUntil ? ` Valid until ${p.validUntil}.` : '';
    const link = p.portalUrl ? `\nView online: ${p.portalUrl}` : '';
    return {
      templateName: 'rabs_quote_sent',
      templateParams: [p.customerName, p.quoteNumber, `£${p.total.toFixed(2)}`],
      body: `Hi ${p.customerName}, your quotation ${p.quoteNumber} from ${biz} for £${p.total.toFixed(2)} is ready.${valid}${link}`
    };
  },
  quoteAccepted(p: { customerName: string; quoteNumber: string; jobNumber: string; depositRequired: number; businessName?: string }) {
    const biz = p.businessName || 'RABS Carpets & Furniture';
    const dep = p.depositRequired > 0 ? ` Deposit required: £${p.depositRequired.toFixed(2)}.` : '';
    return {
      templateName: 'rabs_quote_accepted',
      templateParams: [p.customerName, p.quoteNumber, p.jobNumber, `£${p.depositRequired.toFixed(2)}`],
      body: `Hi ${p.customerName}, thank you for accepting quotation ${p.quoteNumber} (${p.jobNumber}) with ${biz}.${dep}`
    };
  },
  depositDue(p: { customerName: string; jobNumber: string; depositRequired: number; outstanding: number; dueDate?: string | null; businessName?: string }) {
    const biz = p.businessName || 'RABS Carpets & Furniture';
    const due = p.dueDate ? ` by ${p.dueDate}` : '';
    return {
      templateName: 'rabs_deposit_due',
      templateParams: [p.customerName, p.jobNumber, `£${p.outstanding.toFixed(2)}`],
      body: `Hi ${p.customerName}, reminder from ${biz}: deposit / balance of £${p.outstanding.toFixed(2)} is due${due} for job ${p.jobNumber}.`
    };
  },
  fittingScheduled(p: { customerName: string; jobNumber: string; type: 'fitting' | 'delivery'; date: string; timeWindow: string; durationHours?: number; address?: string | null; businessName?: string }) {
    const biz = p.businessName || 'RABS Carpets & Furniture';
    const kind = p.type === 'delivery' ? 'delivery' : 'fitting';
    const dur = p.durationHours ? ` (est. ${p.durationHours}h)` : '';
    const addr = p.address ? `\nAddress: ${p.address}` : '';
    return {
      templateName: 'rabs_fitting_scheduled',
      templateParams: [p.customerName, kind, p.jobNumber, `${p.date} ${p.timeWindow}`],
      body: `Hi ${p.customerName}, your ${kind} for job ${p.jobNumber} with ${biz} is scheduled for ${p.date} (${p.timeWindow})${dur}.${addr}`
    };
  },
  invoiceSent(p: { customerName: string; invoiceNumber: string; jobNumber: string; total: number; balance: number; dueDate?: string | null; businessName?: string }) {
    const biz = p.businessName || 'RABS Carpets & Furniture';
    const due = p.dueDate ? ` Due date: ${p.dueDate}.` : '';
    return {
      templateName: 'rabs_invoice_sent',
      templateParams: [p.customerName, p.invoiceNumber, p.jobNumber, `£${p.total.toFixed(2)}`, `£${p.balance.toFixed(2)}`],
      body: `Hi ${p.customerName}, your invoice ${p.invoiceNumber} for job ${p.jobNumber} from ${biz} is ready.\nTotal: £${p.total.toFixed(2)} · Balance due: £${p.balance.toFixed(2)}.${due}`
    };
  },
  reminder(p: { recipientName: string; title: string; jobNumber: string; whenLabel: string; details?: string }) {
    return {
      templateName: 'rabs_reminder',
      templateParams: [p.recipientName, p.title, p.jobNumber, p.whenLabel],
      body: `Reminder for ${p.recipientName}: ${p.title} (${p.jobNumber}) — ${p.whenLabel}.${p.details ? `\n${p.details}` : ''}`
    };
  }
};

/** SMS — no-op until SMS_PROVIDER_* keys are set. Never throws. */
export async function notifySms(opts: {
  to: string | null | undefined;
  body: string;
}): Promise<{ sent: boolean; reason?: string }> {
  const phone = opts.to?.replace(/\s+/g, '');
  if (!phone) return { sent: false, reason: 'No phone' };
  if (!env.SMS_PROVIDER_API_KEY || !env.SMS_PROVIDER_FROM) {
    return { sent: false, reason: 'SMS not configured (SMS_PROVIDER_API_KEY / SMS_PROVIDER_FROM)' };
  }
  const url = env.SMS_PROVIDER_URL;
  if (!url) return { sent: false, reason: 'SMS_PROVIDER_URL not set' };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.SMS_PROVIDER_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ to: phone, from: env.SMS_PROVIDER_FROM, body: opts.body })
    });
    if (!res.ok) return { sent: false, reason: `SMS API ${res.status}` };
    return { sent: true };
  } catch (e: any) {
    return { sent: false, reason: String(e?.message || e) };
  }
}
