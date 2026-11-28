/**
 * Server-side PDF generation (pdfkit, no headless browser required) for RABS Quotations and Invoices.
 * Uses editable letterhead settings and respects print options (hideMeasurements, hideCustomerDetails).
 */
import fs from 'fs/promises';
import path from 'path';
import PDFDocument from 'pdfkit';
import { AppDataSource } from '@config/data-source.js';
import { env } from '@config/env.js';
import {
  RabsSettings,
  RabsJob,
  RabsCustomer,
  RabsQuote,
  RabsQuoteLine,
  RabsMeasurement,
  RabsRoom,
  RabsInvoice,
  RabsPayment,
  RabsVariation,
  type RabsLetterhead,
  type PrintDefaults
} from '@entities/rabs/RabsEntities.js';
import { DEFAULT_LETTERHEAD, DEFAULT_PRINT_DEFAULTS } from './rabsWorkflow.js';
import { getSettings, notFound, UPLOADS_ROOT } from './rabsCore.js';
import { round2, m2ToSqyd, balanceDue } from './rabsCalc.js';

export interface PrintOptions {
  hideMeasurements?: boolean;
  hideCustomerDetails?: boolean;
}

export function resolveLetterhead(settings: RabsSettings): RabsLetterhead {
  const company = (settings.companyDetails || {}) as Record<string, string>;
  const lh = (settings.letterhead || {}) as Partial<RabsLetterhead>;
  const address = lh.address ?? company.address ?? DEFAULT_LETTERHEAD.address;
  return {
    logoUrl: lh.logoUrl ?? DEFAULT_LETTERHEAD.logoUrl,
    businessName: lh.businessName ?? company.name ?? DEFAULT_LETTERHEAD.businessName,
    address,
    addressLines: lh.addressLines?.length
      ? lh.addressLines
      : String(address || '')
          .split(/\r?\n|·|, (?=[A-Z0-9]{2,})/)
          .map((s) => s.trim())
          .filter(Boolean),
    phone: lh.phone ?? company.phone ?? DEFAULT_LETTERHEAD.phone,
    email: lh.email ?? company.email ?? DEFAULT_LETTERHEAD.email,
    website: lh.website ?? DEFAULT_LETTERHEAD.website,
    vatNo: lh.vatNo ?? company.vatNumber ?? DEFAULT_LETTERHEAD.vatNo,
    companyNo: lh.companyNo ?? company.companyNumber ?? DEFAULT_LETTERHEAD.companyNo,
    footer: lh.footer ?? settings.documentFooter ?? DEFAULT_LETTERHEAD.footer,
    terms: lh.terms ?? settings.quoteTerms ?? DEFAULT_LETTERHEAD.terms,
    primaryColor: lh.primaryColor || DEFAULT_LETTERHEAD.primaryColor,
    accentColor: lh.accentColor || DEFAULT_LETTERHEAD.accentColor,
    textColor: lh.textColor || DEFAULT_LETTERHEAD.textColor
  };
}

export function resolvePrintOptions(settings: RabsSettings, overrides?: PrintOptions): Required<PrintOptions> {
  const defaults: PrintDefaults = {
    ...DEFAULT_PRINT_DEFAULTS,
    ...(settings.printDefaults || {})
  };
  return {
    hideMeasurements: overrides?.hideMeasurements ?? Boolean(defaults.hideMeasurements),
    hideCustomerDetails: overrides?.hideCustomerDetails ?? Boolean(defaults.hideCustomerDetails)
  };
}

function isSupportedImageBuffer(buf: Buffer): boolean {
  if (buf.length < 4) return false;
  // JPEG or PNG only for PDFKit .image()
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true;
  return false;
}

async function fetchLogoBuffer(logoUrl: string | null | undefined): Promise<Buffer | null> {
  if (!logoUrl) return null;
  try {
    const publicPrefix = `${env.PUBLIC_API_URL.replace(/\/$/, '')}/uploads/`;
    let relPath: string | null = null;
    if (logoUrl.startsWith(publicPrefix)) {
      relPath = logoUrl.slice(publicPrefix.length);
    } else if (logoUrl.startsWith('/uploads/')) {
      relPath = logoUrl.slice('/uploads/'.length);
    } else {
      const idx = logoUrl.indexOf('/uploads/');
      if (idx !== -1 && (logoUrl.includes('localhost') || logoUrl.includes('rabsinteriors'))) {
        relPath = logoUrl.slice(idx + '/uploads/'.length);
      }
    }
    if (relPath) {
      const safe = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
      const full = path.join(UPLOADS_ROOT, safe);
      if (full.startsWith(UPLOADS_ROOT)) {
        const buf = await fs.readFile(full);
        return isSupportedImageBuffer(buf) ? buf : null;
      }
    }
    if (/^https?:\/\//i.test(logoUrl)) {
      const res = await fetch(logoUrl, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      const buf = Buffer.from(arr);
      return isSupportedImageBuffer(buf) ? buf : null;
    }
  } catch {
    return null;
  }
  return null;
}

const gbp = (n: number | null | undefined) => `£${Number(n || 0).toFixed(2)}`;
const fmtDate = (d: Date | string | null | undefined) => {
  if (!d) return '—';
  const s = typeof d === 'string' ? d : d.toISOString();
  return s.slice(0, 10);
};

async function renderPdfToBuffer(build: (doc: PDFKit.PDFDocument) => void | Promise<void>): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  await build(doc);
  doc.end();
  return done;
}

function drawHeader(
  doc: PDFKit.PDFDocument,
  lh: RabsLetterhead,
  logoBuf: Buffer | null,
  docType: string,
  docNum: string,
  metaRows: Array<[string, string]>
) {
  const primary = lh.primaryColor || '#1E293B';
  const accent = lh.accentColor || '#0F766E';
  const textCol = lh.textColor || '#111827';
  const pageW = doc.page.width;

  // Top accent bar
  doc.rect(0, 0, pageW, 8).fill(accent);

  let leftY = 36;
  if (logoBuf) {
    try {
      doc.image(logoBuf, 40, leftY, { fit: [130, 54] });
      leftY += 60;
    } catch {
      // Fallback if buffer corrupt
    }
  }

  doc.fillColor(primary).font('Helvetica-Bold').fontSize(15).text(lh.businessName || 'RABS Carpets & Furniture', 40, leftY, { width: 290 });
  leftY = doc.y + 3;
  doc.fillColor('#4B5563').font('Helvetica').fontSize(8.5);
  if (lh.address) {
    doc.text(lh.address, 40, leftY, { width: 280 });
    leftY = doc.y + 2;
  }
  const contactParts = [lh.phone, lh.email, lh.website].filter(Boolean).join('  ·  ');
  if (contactParts) {
    doc.text(contactParts, 40, leftY, { width: 290 });
    leftY = doc.y + 2;
  }
  const regParts = [lh.vatNo ? `VAT: ${lh.vatNo}` : '', lh.companyNo ? `Co Reg: ${lh.companyNo}` : ''].filter(Boolean).join('  ·  ');
  if (regParts) {
    doc.text(regParts, 40, leftY, { width: 290 });
    leftY = doc.y + 2;
  }

  // Right-hand document badge
  const rightX = 350;
  doc.fillColor(accent).font('Helvetica-Bold').fontSize(19).text(docType, rightX, 36, { width: 205, align: 'right' });
  doc.fillColor(textCol).font('Helvetica-Bold').fontSize(12).text(docNum, rightX, 60, { width: 205, align: 'right' });

  let metaY = 82;
  doc.fontSize(8.5);
  for (const [k, v] of metaRows) {
    doc.fillColor('#6B7280').font('Helvetica').text(`${k}:`, rightX, metaY, { width: 95, align: 'right' });
    doc.fillColor(textCol).font('Helvetica-Bold').text(v, rightX + 100, metaY, { width: 105, align: 'right' });
    metaY += 13;
  }

  const bottomHeader = Math.max(leftY, metaY) + 10;
  doc.moveTo(40, bottomHeader).lineTo(pageW - 40, bottomHeader).strokeColor('#E5E7EB').lineWidth(1).stroke();
  doc.y = bottomHeader + 14;
}

function drawCustomerBlock(
  doc: PDFKit.PDFDocument,
  customer: RabsCustomer,
  job: RabsJob,
  hideCustomerDetails: boolean,
  lh: RabsLetterhead
) {
  const startY = doc.y;
  const primary = lh.primaryColor || '#1E293B';
  doc.roundedRect(40, startY, doc.page.width - 80, hideCustomerDetails ? 38 : 66, 4).fillAndStroke('#F8FAFC', '#E2E8F0');

  if (hideCustomerDetails) {
    doc.fillColor('#475569').font('Helvetica-Bold').fontSize(9).text(`JOB REFERENCE: ${job.jobNumber}`, 52, startY + 8);
    doc.fillColor('#64748B').font('Helvetica').fontSize(8.5).text('Customer details hidden per print options.', 52, startY + 21);
    doc.y = startY + 48;
    return;
  }

  doc.fillColor(primary).font('Helvetica-Bold').fontSize(8.5).text('PREPARED FOR', 52, startY + 9);
  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(10).text(customer.name || 'Customer', 52, startY + 21, { width: 240 });
  const cLines = [customer.phone, customer.email].filter(Boolean).join('  ·  ');
  if (cLines) {
    doc.fillColor('#4B5563').font('Helvetica').fontSize(8.5).text(cLines, 52, startY + 35, { width: 240 });
  }
  const custAddr = [customer.addressLine1, customer.addressLine2, customer.city, customer.postcode].filter(Boolean).join(', ');
  if (custAddr) {
    doc.fillColor('#4B5563').font('Helvetica').fontSize(8.5).text(custAddr, 52, startY + 47, { width: 240 });
  }

  // Right column: site / delivery address & job
  doc.fillColor(primary).font('Helvetica-Bold').fontSize(8.5).text('SITE / DELIVERY ADDRESS', 310, startY + 9);
  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(9.5).text(`Job ${job.jobNumber}${job.title ? ` — ${job.title}` : ''}`, 310, startY + 21, { width: 235 });
  const siteAddr = job.shippingAddress || job.siteAddress || custAddr || '—';
  doc.fillColor('#4B5563').font('Helvetica').fontSize(8.5).text(siteAddr, 310, startY + 35, { width: 235 });

  doc.y = startY + 78;
}

function drawFooterAndTerms(doc: PDFKit.PDFDocument, lh: RabsLetterhead) {
  if (doc.y > doc.page.height - 130) doc.addPage();
  const y = doc.y + 10;
  if (lh.terms) {
    doc.fillColor(lh.primaryColor || '#1E293B').font('Helvetica-Bold').fontSize(8.5).text('TERMS & CONDITIONS', 40, y);
    doc.fillColor('#4B5563').font('Helvetica').fontSize(8).text(lh.terms, 40, doc.y + 3, { width: doc.page.width - 80 });
  }
  if (lh.footer) {
    const pages = doc.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) {
      doc.switchToPage(i);
      const fy = doc.page.height - 32;
      doc.moveTo(40, fy - 6).lineTo(doc.page.width - 40, fy - 6).strokeColor('#E5E7EB').lineWidth(0.5).stroke();
      doc.fillColor('#6B7280').font('Helvetica').fontSize(7.5).text(lh.footer, 40, fy, {
        width: doc.page.width - 130,
        align: 'left'
      });
      doc.text(`Page ${i + 1} of ${pages.count}`, doc.page.width - 130, fy, { width: 90, align: 'right' });
    }
  }
}

function drawTableHeader(doc: PDFKit.PDFDocument, y: number, cols: Array<{ label: string; x: number; w: number; align?: 'left' | 'right' }>, bg: string) {
  doc.rect(40, y, doc.page.width - 80, 20).fill(bg);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
  for (const c of cols) {
    doc.text(c.label, c.x, y + 6, { width: c.w, align: c.align || 'left' });
  }
  return y + 24;
}

function ensureSpace(doc: PDFKit.PDFDocument, needed: number, onNewPage?: () => void) {
  if (doc.y + needed > doc.page.height - 65) {
    doc.addPage();
    doc.y = 40;
    onNewPage?.();
  }
}

export async function buildQuotePdfBuffer(
  orgId: string,
  quoteId: string,
  options?: PrintOptions
): Promise<{ buffer: Buffer; filename: string; quote: RabsQuote; job: RabsJob; customer: RabsCustomer; printOptions: Required<PrintOptions> }> {
  const ds = AppDataSource;
  const quote = await ds.getRepository(RabsQuote).findOne({ where: { id: quoteId, organizationId: orgId } });
  if (!quote) throw notFound('Quote');
  const job = await ds.getRepository(RabsJob).findOne({ where: { id: quote.jobId, organizationId: orgId } });
  if (!job) throw notFound('Job');
  const customer = await ds.getRepository(RabsCustomer).findOne({ where: { id: job.rabsCustomerId, organizationId: orgId } });
  if (!customer) throw notFound('Customer');

  const lines = await ds.getRepository(RabsQuoteLine).find({ where: { quoteId: quote.id }, order: { sortOrder: 'ASC', id: 'ASC' } });
  let rooms: RabsRoom[] = [];
  if (quote.measurementId) {
    rooms = await ds.getRepository(RabsRoom).find({ where: { measurementId: quote.measurementId }, order: { sortOrder: 'ASC', id: 'ASC' } });
  }

  const settings = await getSettings(orgId);
  const lh = resolveLetterhead(settings);
  const printOptions = resolvePrintOptions(settings, options);
  const logoBuf = await fetchLogoBuffer(lh.logoUrl);

  const buffer = await renderPdfToBuffer((doc) => {
    const primary = lh.primaryColor || '#1E293B';
    const accent = lh.accentColor || '#0F766E';
    const textCol = lh.textColor || '#111827';

    drawHeader(doc, lh, logoBuf, 'QUOTATION', quote.quoteNumber, [
      ['Date', fmtDate(quote.createdAt)],
      ['Valid Until', fmtDate(quote.validUntil)],
      ['Version', `v${quote.version}`],
      ['Status', quote.status.toUpperCase()]
    ]);

    drawCustomerBlock(doc, customer, job, printOptions.hideCustomerDetails, lh);

    // Rooms & Measurements (unless hideMeasurements)
    if (!printOptions.hideMeasurements && rooms.length > 0) {
      const prefUnit = job.areaUnit || settings.defaultAreaUnit || 'm2';
      doc.fillColor(primary).font('Helvetica-Bold').fontSize(9.5).text(`ROOMS & MEASUREMENTS (Preferred unit: ${prefUnit === 'sqyd' ? 'sq yd' : 'm²'})`, 40, doc.y);
      doc.y += 4;
      const rCols = [
        { label: 'ROOM', x: 46, w: 145 },
        { label: 'DIMENSIONS', x: 195, w: 135 },
        { label: 'AREA (m²)', x: 335, w: 65, align: 'right' as const },
        { label: 'AREA (sq yd)', x: 405, w: 70, align: 'right' as const },
        { label: 'DOORS / STAIRS', x: 480, w: 70, align: 'right' as const }
      ];
      doc.y = drawTableHeader(doc, doc.y, rCols, primary);
      let totalM2 = 0;
      let totalSqyd = 0;
      rooms.forEach((r, idx) => {
        ensureSpace(doc, 22, () => {
          doc.y = drawTableHeader(doc, doc.y, rCols, primary);
        });
        const y = doc.y;
        if (idx % 2 === 1) doc.rect(40, y - 3, doc.page.width - 80, 17).fill('#F8FAFC');
        const dims = `${Number(r.lengthM).toFixed(2)} m × ${Number(r.widthM).toFixed(2)} m`;
        const sqyd = r.areaSqyd ?? m2ToSqyd(r.areaM2);
        totalM2 += Number(r.areaM2 || 0);
        totalSqyd += Number(sqyd || 0);
        doc.fillColor(textCol).font('Helvetica').fontSize(8.5);
        doc.text(r.name, 46, y, { width: 145 });
        doc.text(dims, 195, y, { width: 135 });
        doc.text(`${Number(r.areaM2).toFixed(2)} m²`, 335, y, { width: 65, align: 'right' });
        doc.text(`${Number(sqyd).toFixed(2)} yd²`, 405, y, { width: 70, align: 'right' });
        doc.text(`${r.doors || 0} / ${r.stairs || 0}`, 480, y, { width: 70, align: 'right' });
        doc.y = y + 17;
      });
      doc.fillColor(accent).font('Helvetica-Bold').fontSize(8.5).text(
        `Total Measured Area: ${round2(totalM2).toFixed(2)} m²  /  ${round2(totalSqyd).toFixed(2)} sq yd`,
        40,
        doc.y + 3,
        { width: doc.page.width - 80, align: 'right' }
      );
      doc.y += 12;
    }

    // Quote Lines Table
    doc.fillColor(primary).font('Helvetica-Bold').fontSize(9.5).text('QUOTATION ITEMS', 40, doc.y);
    doc.y += 4;
    const cols = printOptions.hideMeasurements
      ? [
          { label: 'DESCRIPTION', x: 46, w: 300 },
          { label: 'UNIT PRICE', x: 355, w: 90, align: 'right' as const },
          { label: 'TOTAL', x: 455, w: 95, align: 'right' as const }
        ]
      : [
          { label: 'ROOM', x: 46, w: 95 },
          { label: 'DESCRIPTION', x: 145, w: 195 },
          { label: 'QTY', x: 345, w: 65, align: 'right' as const },
          { label: 'UNIT PRICE', x: 415, w: 65, align: 'right' as const },
          { label: 'TOTAL', x: 485, w: 65, align: 'right' as const }
        ];
    doc.y = drawTableHeader(doc, doc.y, cols, accent);

    lines.forEach((l, idx) => {
      ensureSpace(doc, 26, () => {
        doc.y = drawTableHeader(doc, doc.y, cols, accent);
      });
      const y = doc.y;
      if (idx % 2 === 1) doc.rect(40, y - 3, doc.page.width - 80, 18).fill('#F8FAFC');
      doc.fillColor(textCol).font('Helvetica').fontSize(8.5);
      if (printOptions.hideMeasurements) {
        const desc = l.roomName ? `${l.roomName} — ${l.description}` : l.description;
        doc.text(desc, 46, y, { width: 300 });
        doc.text(gbp(l.unitPrice), 355, y, { width: 90, align: 'right' });
        doc.font('Helvetica-Bold').text(gbp(l.lineTotal), 455, y, { width: 95, align: 'right' });
      } else {
        doc.text(l.roomName || 'General', 46, y, { width: 95 });
        doc.text(l.description, 145, y, { width: 195 });
        doc.text(`${Number(l.qty).toFixed(2)} ${l.unit}`, 345, y, { width: 65, align: 'right' });
        doc.text(gbp(l.unitPrice), 415, y, { width: 65, align: 'right' });
        doc.font('Helvetica-Bold').text(gbp(l.lineTotal), 485, y, { width: 65, align: 'right' });
      }
      doc.y = Math.max(doc.y + 5, y + 18);
    });

    // Totals Box
    ensureSpace(doc, 120);
    const tY = doc.y + 10;
    const boxX = 330;
    const boxW = doc.page.width - 40 - boxX;
    const rows: Array<[string, string, boolean?]> = [
      ['Subtotal', gbp(quote.subtotal)],
      ...(quote.discountAmount > 0 ? [['Discount', `-${gbp(quote.discountAmount)}`] as [string, string]] : []),
      ...(quote.deliveryCharge > 0 ? [['Delivery / Shipping', gbp(quote.deliveryCharge)] as [string, string]] : []),
      ['Net Total', gbp(quote.netTotal)],
      [`VAT (${(Number(quote.vatRate) * 100).toFixed(0)}%)`, gbp(quote.vatAmount)],
      ['TOTAL', gbp(quote.total), true],
      ...(quote.depositRequired > 0 ? [['Deposit Required', gbp(quote.depositRequired)] as [string, string]] : [])
    ];
    let curY = tY;
    for (const [label, val, bold] of rows) {
      if (bold) {
        doc.rect(boxX, curY - 3, boxW, 20).fill(primary);
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5);
      } else {
        doc.fillColor(textCol).font('Helvetica').fontSize(8.5);
      }
      doc.text(label, boxX + 8, curY + (bold ? 2 : 0), { width: 110 });
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica-Bold').text(val, boxX + 120, curY + (bold ? 2 : 0), { width: boxW - 128, align: 'right' });
      curY += bold ? 23 : 15;
    }
    doc.y = curY + 8;

    if (quote.notes) {
      ensureSpace(doc, 45);
      doc.fillColor(primary).font('Helvetica-Bold').fontSize(8.5).text('NOTES', 40, doc.y);
      doc.fillColor('#4B5563').font('Helvetica').fontSize(8.5).text(quote.notes, 40, doc.y + 3, { width: doc.page.width - 80 });
      doc.y += 10;
    }

    drawFooterAndTerms(doc, lh);
  });

  return {
    buffer,
    filename: `${quote.quoteNumber}.pdf`,
    quote,
    job,
    customer,
    printOptions
  };
}

export async function buildInvoicePdfBuffer(
  orgId: string,
  jobId: string,
  options?: PrintOptions
): Promise<{ buffer: Buffer; filename: string; invoice: RabsInvoice | null; job: RabsJob; customer: RabsCustomer; printOptions: Required<PrintOptions> }> {
  const ds = AppDataSource;
  const job = await ds.getRepository(RabsJob).findOne({ where: { id: jobId, organizationId: orgId } });
  if (!job) throw notFound('Job');
  const customer = await ds.getRepository(RabsCustomer).findOne({ where: { id: job.rabsCustomerId, organizationId: orgId } });
  if (!customer) throw notFound('Customer');

  const invoice = await ds.getRepository(RabsInvoice).findOne({ where: { jobId: job.id, organizationId: orgId } });
  const quote = job.acceptedQuoteId
    ? await ds.getRepository(RabsQuote).findOne({ where: { id: job.acceptedQuoteId } })
    : (await ds.getRepository(RabsQuote).find({ where: { jobId: job.id }, order: { id: 'DESC' }, take: 1 }))[0] ?? null;
  const lines = quote
    ? await ds.getRepository(RabsQuoteLine).find({ where: { quoteId: quote.id }, order: { sortOrder: 'ASC', id: 'ASC' } })
    : [];
  const variations = await ds.getRepository(RabsVariation).find({ where: { jobId: job.id, status: 'approved' } });
  const payments = await ds.getRepository(RabsPayment).find({ where: { jobId: job.id }, order: { paidAt: 'ASC' } });

  const settings = await getSettings(orgId);
  const lh = resolveLetterhead(settings);
  const printOptions = resolvePrintOptions(settings, options);
  const logoBuf = await fetchLogoBuffer(lh.logoUrl);

  const paid = round2(payments.reduce((s, p) => s + (p.kind === 'refund' ? -p.amount : p.amount), 0));
  const total = invoice ? invoice.total : job.totalAmount || quote?.total || 0;
  const balance = balanceDue(total, paid);
  const netTotal = invoice ? invoice.netTotal : quote?.netTotal || 0;
  const vatAmount = invoice ? invoice.vatAmount : quote?.vatAmount || 0;
  const invNum = invoice?.invoiceNumber || `INV-${job.jobNumber}`;

  const buffer = await renderPdfToBuffer((doc) => {
    const primary = lh.primaryColor || '#1E293B';
    const accent = lh.accentColor || '#0F766E';
    const textCol = lh.textColor || '#111827';

    drawHeader(doc, lh, logoBuf, 'INVOICE', invNum, [
      ['Issued', fmtDate(invoice?.issuedAt || new Date())],
      ['Due Date', fmtDate(invoice?.dueDate || job.paymentDueDate)],
      ['Job Number', job.jobNumber],
      ['Status', (invoice?.status || (balance <= 0 ? 'paid' : paid > 0 ? 'part_paid' : 'issued')).toUpperCase()]
    ]);

    drawCustomerBlock(doc, customer, job, printOptions.hideCustomerDetails, lh);

    // Line items
    doc.fillColor(primary).font('Helvetica-Bold').fontSize(9.5).text('INVOICE BREAKDOWN', 40, doc.y);
    doc.y += 4;
    const cols = printOptions.hideMeasurements
      ? [
          { label: 'DESCRIPTION', x: 46, w: 300 },
          { label: 'UNIT PRICE', x: 355, w: 90, align: 'right' as const },
          { label: 'TOTAL', x: 455, w: 95, align: 'right' as const }
        ]
      : [
          { label: 'ROOM / CATEGORY', x: 46, w: 95 },
          { label: 'DESCRIPTION', x: 145, w: 195 },
          { label: 'QTY', x: 345, w: 65, align: 'right' as const },
          { label: 'UNIT PRICE', x: 415, w: 65, align: 'right' as const },
          { label: 'TOTAL', x: 485, w: 65, align: 'right' as const }
        ];
    doc.y = drawTableHeader(doc, doc.y, cols, accent);

    const displayItems: Array<{ room: string; desc: string; qty: string; unitPrice: number; total: number }> = [
      ...lines.map((l) => ({
        room: l.roomName || 'General',
        desc: l.description,
        qty: `${Number(l.qty).toFixed(2)} ${l.unit}`,
        unitPrice: Number(l.unitPrice),
        total: Number(l.lineTotal)
      })),
      ...variations.map((v) => ({
        room: 'Variation',
        desc: v.description,
        qty: '1.00 item',
        unitPrice: Number(v.netAmount),
        total: Number(v.netAmount)
      }))
    ];

    const shippingCharge = Number(job.shippingCost || quote?.deliveryCharge || 0);
    if (shippingCharge > 0) {
      displayItems.push({
        room: 'Delivery',
        desc: `Delivery / Shipping (${job.shippingMethod || 'Standard'})`,
        qty: '1.00 item',
        unitPrice: shippingCharge,
        total: shippingCharge
      });
    }

    displayItems.forEach((it, idx) => {
      ensureSpace(doc, 26, () => {
        doc.y = drawTableHeader(doc, doc.y, cols, accent);
      });
      const y = doc.y;
      if (idx % 2 === 1) doc.rect(40, y - 3, doc.page.width - 80, 18).fill('#F8FAFC');
      doc.fillColor(textCol).font('Helvetica').fontSize(8.5);
      if (printOptions.hideMeasurements) {
        doc.text(`${it.room} — ${it.desc}`, 46, y, { width: 300 });
        doc.text(gbp(it.unitPrice), 355, y, { width: 90, align: 'right' });
        doc.font('Helvetica-Bold').text(gbp(it.total), 455, y, { width: 95, align: 'right' });
      } else {
        doc.text(it.room, 46, y, { width: 95 });
        doc.text(it.desc, 145, y, { width: 195 });
        doc.text(it.qty, 345, y, { width: 65, align: 'right' });
        doc.text(gbp(it.unitPrice), 415, y, { width: 65, align: 'right' });
        doc.font('Helvetica-Bold').text(gbp(it.total), 485, y, { width: 65, align: 'right' });
      }
      doc.y = Math.max(doc.y + 5, y + 18);
    });

    // Totals & payments
    ensureSpace(doc, 130);
    const tY = doc.y + 10;
    const boxX = 330;
    const boxW = doc.page.width - 40 - boxX;
    const rows: Array<[string, string, boolean?]> = [
      ['Net Total', gbp(netTotal)],
      ['VAT', gbp(vatAmount)],
      ['Invoice Total', gbp(total), true],
      ['Paid to Date', gbp(paid)],
      ['Balance Due', gbp(balance), balance > 0]
    ];
    let curY = tY;
    for (const [label, val, bold] of rows) {
      if (bold) {
        doc.rect(boxX, curY - 3, boxW, 20).fill(label === 'Balance Due' ? accent : primary);
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5);
      } else {
        doc.fillColor(textCol).font('Helvetica').fontSize(8.5);
      }
      doc.text(label, boxX + 8, curY + (bold ? 2 : 0), { width: 110 });
      doc.font('Helvetica-Bold').text(val, boxX + 120, curY + (bold ? 2 : 0), { width: boxW - 128, align: 'right' });
      curY += bold ? 23 : 15;
    }

    if (payments.length > 0) {
      doc.y = Math.max(doc.y, curY + 12);
      ensureSpace(doc, 60);
      doc.fillColor(primary).font('Helvetica-Bold').fontSize(9).text('PAYMENTS RECEIVED', 40, doc.y);
      doc.y += 4;
      for (const p of payments) {
        ensureSpace(doc, 16);
        doc.fillColor('#4B5563').font('Helvetica').fontSize(8.5).text(
          `${fmtDate(p.paidAt)} · ${p.kind.toUpperCase()} (${p.method}) ${p.reference ? `· Ref: ${p.reference}` : ''}`,
          44,
          doc.y,
          { width: 340 }
        );
        doc.fillColor(textCol).font('Helvetica-Bold').text(
          p.kind === 'refund' ? `-${gbp(p.amount)}` : gbp(p.amount),
          390,
          doc.y - 10,
          { width: 160, align: 'right' }
        );
        doc.y += 4;
      }
    } else {
      doc.y = curY + 10;
    }

    drawFooterAndTerms(doc, lh);
  });

  return {
    buffer,
    filename: `${invNum}.pdf`,
    invoice,
    job,
    customer,
    printOptions
  };
}
