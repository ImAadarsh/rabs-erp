export function formatPrice(value: number, currency = 'GBP'): string {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency.toUpperCase() }).format(Number(value || 0));
}

export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value));
}

export function formatDateTime(value: string | Date | null | undefined): string {
  if (!value) return '';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

export function formatDimensions(p: {
  length: number | null;
  width: number | null;
  height: number | null;
  unit: string | null;
  weight: number | null;
  weightUnit: string | null;
}): string | null {
  const dims = [p.length, p.width, p.height].filter((v): v is number => v !== null && v !== undefined);
  const unit = p.unit || '';
  let out = '';
  if (dims.length) out += dims.map((d) => `${d}${unit}`).join(' × ');
  if (p.weight != null) out += (out ? ' · ' : '') + `${p.weight}${p.weightUnit || ''}`;
  return out || null;
}

export function statusLabel(status: string): string {
  return status
    .split('_')
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(' ');
}
