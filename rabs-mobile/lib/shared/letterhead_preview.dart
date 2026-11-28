import 'package:flutter/material.dart';

import '../core/rabs_repo.dart';
import '../core/units.dart';
import '../core/theme.dart';
import 'forms.dart';
import 'widgets.dart';

Color _hexColor(String hex, Color fallback) {
  final h = hex.replaceFirst('#', '').trim();
  if (h.length != 6) return fallback;
  final v = int.tryParse(h, radix: 16);
  return v == null ? fallback : Color(0xFF000000 | v);
}

/// On-screen preview of a quote / invoice with the admin-configured letterhead.
class LetterheadPreview extends StatelessWidget {
  const LetterheadPreview({
    super.key,
    required this.letterhead,
    required this.title,
    this.number,
    this.date,
    this.customer,
    this.lines = const [],
    this.rooms = const [],
    this.totals = const {},
    this.hideMeasurements = false,
    this.hideCustomerDetails = false,
    this.showPrices = true,
    this.statusLabel,
  });

  final Letterhead letterhead;
  final String title; // QUOTATION / INVOICE
  final String? number;
  final String? date;
  final Map? customer;
  final List lines;
  final List rooms;
  final Map<String, num?> totals;
  final bool hideMeasurements;
  final bool hideCustomerDetails;
  final bool showPrices;
  final String? statusLabel;

  @override
  Widget build(BuildContext context) {
    final primary = _hexColor(letterhead.primaryColor, RabsTheme.brand);
    final accent = _hexColor(letterhead.accentColor, RabsTheme.gold);
    final small = TextStyle(fontSize: 12, color: Colors.grey.shade800, height: 1.35);
    final custName = nz(customer?['name'], '');
    final custAddr = nz(customer?['address'] ?? joinClean([customer?['addressLine1'], customer?['city'], customer?['postcode']], sep: ', '), '');

    Widget logo() {
      final url = letterhead.logoUrl;
      if (url.isNotEmpty) {
        return Image.network(url, height: 52, width: 52, fit: BoxFit.contain, errorBuilder: (_, _, _) => const BrandLogo(height: 52));
      }
      return const BrandLogo(height: 52);
    }

    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: Colors.grey.shade300),
        boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.06), blurRadius: 12, offset: const Offset(0, 4))],
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(height: 6, color: primary),
          Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    logo(),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(letterhead.businessName, style: TextStyle(fontWeight: FontWeight.w900, fontSize: 16, color: primary)),
                          if (letterhead.tagline.isNotEmpty) Text(letterhead.tagline, style: TextStyle(fontSize: 11.5, color: accent, fontWeight: FontWeight.w700)),
                          const SizedBox(height: 4),
                          if (letterhead.address.isNotEmpty) Text(letterhead.address, style: small),
                          if (letterhead.phone.isNotEmpty || letterhead.email.isNotEmpty) Text(joinClean([letterhead.phone, letterhead.email]), style: small),
                          if (letterhead.website.isNotEmpty) Text(letterhead.website, style: small),
                          if (letterhead.vatNumber.isNotEmpty || letterhead.companyNumber.isNotEmpty)
                            Text(
                              joinClean([
                                letterhead.vatNumber.isNotEmpty ? 'VAT ${letterhead.vatNumber}' : null,
                                letterhead.companyNumber.isNotEmpty ? 'Co. ${letterhead.companyNumber}' : null,
                              ]),
                              style: small,
                            ),
                        ],
                      ),
                    ),
                  ],
                ),
                Container(height: 2, margin: const EdgeInsets.symmetric(vertical: 12), color: accent),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(title, style: TextStyle(fontWeight: FontWeight.w900, fontSize: 20, color: primary, letterSpacing: 1)),
                          if (statusLabel != null) Text(humanStatus(statusLabel), style: small),
                        ],
                      ),
                    ),
                    Column(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        if (number != null) Text(number!, style: const TextStyle(fontWeight: FontWeight.w800)),
                        if (date != null) Text(date!, style: small),
                      ],
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                if (!hideCustomerDetails && (custName.isNotEmpty || custAddr.isNotEmpty))
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(color: Colors.grey.shade100, borderRadius: BorderRadius.circular(8)),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('PREPARED FOR', style: TextStyle(fontSize: 10, letterSpacing: 1, fontWeight: FontWeight.w800, color: Colors.grey.shade600)),
                        if (custName.isNotEmpty) Text(custName, style: const TextStyle(fontWeight: FontWeight.w700)),
                        if (custAddr.isNotEmpty) Text(custAddr, style: small),
                      ],
                    ),
                  )
                else if (hideCustomerDetails)
                  Text('Customer details hidden', style: TextStyle(fontStyle: FontStyle.italic, color: Colors.grey.shade600, fontSize: 12)),
                if (!hideMeasurements && rooms.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  Text('MEASUREMENTS', style: TextStyle(fontSize: 10, letterSpacing: 1, fontWeight: FontWeight.w800, color: Colors.grey.shade600)),
                  const SizedBox(height: 4),
                  for (final r in rooms.whereType<Map>())
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 2),
                      child: Row(
                        children: [
                          Expanded(child: Text(nz(r['name'], 'Room'), style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13))),
                          Text(fmtBothAreas(sqm: areasOf(r).sqm, sqyd: areasOf(r).sqyd), style: small),
                        ],
                      ),
                    ),
                ] else if (hideMeasurements)
                  Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Text('Measurements hidden', style: TextStyle(fontStyle: FontStyle.italic, color: Colors.grey.shade600, fontSize: 12)),
                  ),
                const SizedBox(height: 12),
                Container(
                  padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 8),
                  color: primary,
                  child: Row(
                    children: [
                      const Expanded(flex: 5, child: Text('Description', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 12))),
                      const Expanded(flex: 2, child: Text('Qty', textAlign: TextAlign.right, style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 12))),
                      if (showPrices) const Expanded(flex: 3, child: Text('Total', textAlign: TextAlign.right, style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 12))),
                    ],
                  ),
                ),
                if (lines.isEmpty)
                  Padding(padding: const EdgeInsets.all(12), child: Text('No lines yet.', style: small))
                else
                  for (final l in lines.whereType<Map>())
                    Container(
                      padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 8),
                      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: Colors.grey.shade200))),
                      child: Row(
                        children: [
                          Expanded(flex: 5, child: Text(nz(l['description'], 'Item'), style: const TextStyle(fontSize: 12.5))),
                          Expanded(flex: 2, child: Text(fmtNum(parseNum(l['qty']), dp: 2), textAlign: TextAlign.right, style: const TextStyle(fontSize: 12.5))),
                          if (showPrices)
                            Expanded(flex: 3, child: Text(gbp.format(parseNum(l['lineTotal']) ?? 0), textAlign: TextAlign.right, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700))),
                        ],
                      ),
                    ),
                if (showPrices) ...[
                  const SizedBox(height: 8),
                  _tot('Subtotal', totals['subtotal']),
                  _tot('Discount', totals['discountAmount'], negative: true),
                  _tot('Delivery / shipping', totals['deliveryCharge']),
                  _tot('VAT', totals['vatAmount']),
                  Container(
                    margin: const EdgeInsets.only(top: 4),
                    padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 8),
                    color: accent.withValues(alpha: 0.2),
                    child: Row(children: [
                      const Expanded(child: Text('TOTAL', style: TextStyle(fontWeight: FontWeight.w900))),
                      Text(gbp.format(totals['total'] ?? 0), style: TextStyle(fontWeight: FontWeight.w900, fontSize: 16, color: primary)),
                    ]),
                  ),
                  if ((totals['depositRequired'] ?? 0) > 0) ...[
                    _tot('Deposit due', totals['depositRequired']),
                    if (totals['balanceAfterDeposit'] != null) _tot('Balance after deposit', totals['balanceAfterDeposit']),
                  ],
                ],
                if (letterhead.bankDetails.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  Text('PAYMENT DETAILS', style: TextStyle(fontSize: 10, letterSpacing: 1, fontWeight: FontWeight.w800, color: Colors.grey.shade600)),
                  Text(letterhead.bankDetails, style: small),
                ],
                if (letterhead.terms.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Text('TERMS', style: TextStyle(fontSize: 10, letterSpacing: 1, fontWeight: FontWeight.w800, color: Colors.grey.shade600)),
                  Text(letterhead.terms, style: small, maxLines: 6, overflow: TextOverflow.ellipsis),
                ],
              ],
            ),
          ),
          Container(
            padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 16),
            color: Colors.grey.shade100,
            child: Text(
              letterhead.footer.isNotEmpty ? letterhead.footer : '${letterhead.businessName} · ${letterhead.phone}',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 11, color: Colors.grey.shade700),
            ),
          ),
        ],
      ),
    );
  }

  Widget _tot(String k, num? v, {bool negative = false}) {
    if (v == null || (v == 0 && k != 'Subtotal')) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2, horizontal: 8),
      child: Row(children: [
        Expanded(child: Text(k, style: const TextStyle(fontSize: 12.5))),
        Text('${negative ? '−' : ''}${gbp.format(v)}', style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
      ]),
    );
  }
}

/// Opens the letterhead preview in a sheet.
Future<void> showLetterheadPreview(BuildContext context, {required Widget Function(bool hideMeasurements, bool hideCustomer) build, bool hideMeasurements = false, bool hideCustomer = false}) {
  var hm = hideMeasurements;
  var hc = hideCustomer;
  return showRabsSheet<void>(
    context,
    title: 'Preview',
    subtitle: 'This is how the document looks with your letterhead.',
    maxWidth: 760,
    builder: (ctx, setLocal) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 6),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Hide measurements'),
          value: hm,
          onChanged: (v) => setLocal(() => hm = v),
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Hide customer details'),
          value: hc,
          onChanged: (v) => setLocal(() => hc = v),
        ),
        const SizedBox(height: 8),
        build(hm, hc),
      ],
    ),
  );
}
