import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/rabs_repo.dart';
import '../../core/theme.dart';
import '../../core/units.dart';
import '../../shared/forms.dart';
import '../../shared/responsive.dart';
import '../../shared/widgets.dart';

/// Distinct colour per shipping state (each different from the others).
({String bg, String fg}) shippingColors(String? s) => switch (s) {
      'not_required' => (bg: '#9CA3AF', fg: '#111827'),
      'pending' => (bg: '#F59E0B', fg: '#111827'),
      'packed' => (bg: '#0EA5E9', fg: '#FFFFFF'),
      'dispatched' => (bg: '#4F46E5', fg: '#FFFFFF'),
      'in_transit' => (bg: '#7C3AED', fg: '#FFFFFF'),
      'out_for_delivery' => (bg: '#EA580C', fg: '#FFFFFF'),
      'delivered' => (bg: '#16A34A', fg: '#FFFFFF'),
      'failed' => (bg: '#DC2626', fg: '#FFFFFF'),
      _ => (bg: '#6B7280', fg: '#FFFFFF'),
    };

const _shipSteps = ['pending', 'packed', 'dispatched', 'in_transit', 'out_for_delivery', 'delivered'];

/// Reads a shipping field from an order/job map, tolerating a nested `shipping`/`job` object.
dynamic shipField(Map order, String key) {
  final shipping = asMap(order['shipping']);
  final job = asMap(order['job']);
  final short = key.replaceFirst('shipping', '');
  final lower = short.isEmpty ? short : short[0].toLowerCase() + short.substring(1);
  dynamic scalar(Object? v) => (v == null || v is Map || v is List || '$v'.trim().isEmpty || '$v' == 'null') ? null : v;
  // Full keys (shippingStatus) are valid anywhere; short keys (status) only inside `shipping`,
  // because top-level `status` is the job status.
  for (final src in [order, shipping, job]) {
    final v = scalar(src[key]);
    if (v != null) return v;
  }
  if (lower.isNotEmpty) return scalar(shipping[lower]);
  return null;
}

/// A compact shipping summary chip row used on the home list.
Widget shippingChip(Map order) {
  final s = shipField(order, 'shippingStatus')?.toString();
  if (s == null) return const SizedBox.shrink();
  final c = shippingColors(s);
  return StatusChip(label: humanStatus(s), colorHex: c.bg, textHex: c.fg, dense: true);
}

class CustomerOrderPage extends ConsumerStatefulWidget {
  const CustomerOrderPage({super.key, required this.orderId});
  final String orderId;

  @override
  ConsumerState<CustomerOrderPage> createState() => _CustomerOrderPageState();
}

class _CustomerOrderPageState extends ConsumerState<CustomerOrderPage> {
  Map<String, dynamic>? _order;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final repo = ref.read(rabsRepoProvider);
      var o = await repo.portalOrder(widget.orderId);
      // Older API: fall back to the job record which carries the same shipping fields.
      o ??= asMap(await ref.read(dioProvider).portalGet('/jobs/${widget.orderId}'));
      if (!mounted) return;
      setState(() {
        _order = o;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = apiErrorMessage(e));
    }
  }

  bool get _canEditShipping {
    final s = shipField(_order ?? {}, 'shippingStatus')?.toString();
    return s == null || const ['not_required', 'pending', 'packed'].contains(s);
  }

  Future<void> _editShipping() async {
    final o = _order!;
    final address = TextEditingController(text: nz(shipField(o, 'shippingAddress'), ''));
    final notes = TextEditingController(text: nz(shipField(o, 'shippingNotes'), ''));
    final options = asMapList(o['shippingOptions'] ?? asMap(o['shipping'])['options']);
    var method = nz(shipField(o, 'shippingMethod'), '');
    String? error;
    var busy = false;
    final saved = await showRabsSheet<bool>(
      context,
      title: 'Delivery details',
      subtitle: 'You can change these until your order is dispatched.',
      builder: (ctx, setLocal) => FormStack(children: [
        if (options.isNotEmpty)
          RabsDropdown<String>(
            label: 'Delivery method',
            value: options.any((x) => nz(x['code'] ?? x['label'], '') == method) ? method : null,
            items: [for (final x in options) DropdownMenuItem(value: nz(x['code'] ?? x['label'], ''), child: Text('${nz(x['label'], 'Option')} · ${gbp.format(parseNum(x['cost']) ?? 0)}'))],
            onChanged: (v) => setLocal(() => method = v ?? method),
          ),
        TextField(controller: address, maxLines: 3, decoration: const InputDecoration(labelText: 'Delivery address')),
        TextField(controller: notes, maxLines: 2, decoration: const InputDecoration(labelText: 'Notes for the driver (optional)')),
        if (error != null) ErrorBanner(error!),
        FilledButton(
          onPressed: busy
              ? null
              : () async {
                  if (address.text.trim().length < 5) {
                    setLocal(() => error = 'Please enter the full delivery address.');
                    return;
                  }
                  setLocal(() {
                    busy = true;
                    error = null;
                  });
                  try {
                    await ref.read(rabsRepoProvider).portalSaveShipping(widget.orderId, {
                      'shippingAddress': address.text.trim(),
                      'shippingNotes': notes.text.trim(),
                      if (method.isNotEmpty && options.isNotEmpty) 'shippingMethod': method,
                    });
                    if (ctx.mounted) Navigator.pop(ctx, true);
                  } catch (e) {
                    setLocal(() {
                      busy = false;
                      error = apiErrorMessage(e);
                    });
                  }
                },
          child: busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white)) : const Text('Save delivery details'),
        ),
      ]),
    );
    if (saved == true) {
      await _load();
      if (mounted) await showBusySnack(context, 'Delivery details saved');
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_error != null) {
      return Scaffold(appBar: AppBar(title: const Text('Your order')), body: Padding(padding: const EdgeInsets.all(16), child: ErrorBanner(_error!, onRetry: _load)));
    }
    if (_order == null) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    final o = _order!;
    final job = asMap(o['job']).isEmpty ? o : asMap(o['job']);
    final status = asMap(o['status'] ?? job['status']);
    final ship = shipField(o, 'shippingStatus')?.toString();
    final cost = parseNum(shipField(o, 'shippingCost'));
    final lines = asMapList(asMap(o['quote'])['lines'] ?? o['lines'] ?? o['quoteLines']);
    final payments = asMapList(o['payments']);
    final inv = asMap(o['invoice']);
    final money = asMap(o['money']);

    final left = <Widget>[
      SectionCard(
        title: 'Shipping & delivery',
        subtitle: 'Where your order is right now',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (ship == null)
              Text('Delivery has not been set up yet. We will confirm the details with you.', style: TextStyle(color: Colors.grey.shade700))
            else ...[
              _ShipProgress(status: ship),
              const SizedBox(height: 12),
              _kv('Status', humanStatus(ship)),
              _kv('Method', nz(shipField(o, 'shippingMethod'), 'To be confirmed')),
              if (cost != null) _kv('Delivery cost', cost == 0 ? 'Free' : gbp.format(cost)),
              if (nz(shipField(o, 'shippingCarrier'), '').isNotEmpty) _kv('Carrier', nz(shipField(o, 'shippingCarrier'))),
              if (nz(shipField(o, 'shippingTrackingNumber'), '').isNotEmpty) _kv('Tracking number', nz(shipField(o, 'shippingTrackingNumber'))),
              if (shipField(o, 'shippedAt') != null) _kv('Dispatched', fmtDateTime(shipField(o, 'shippedAt'))),
              if (shipField(o, 'deliveredAt') != null) _kv('Delivered', fmtDateTime(shipField(o, 'deliveredAt'))),
              if (nz(shipField(o, 'shippingAddress'), '').isNotEmpty) _kv('Address', nz(shipField(o, 'shippingAddress'))),
              if (nz(shipField(o, 'shippingNotes'), '').isNotEmpty) _kv('Notes', nz(shipField(o, 'shippingNotes'))),
            ],
            const SizedBox(height: 10),
            if (_canEditShipping)
              OutlinedButton.icon(onPressed: _editShipping, icon: const Icon(Icons.edit_location_alt_outlined), label: const Text('Change delivery details'))
            else
              Text('Your order has been dispatched, so the delivery details can no longer be changed here. Please call the office if you need help.', style: TextStyle(color: Colors.grey.shade700, fontSize: 12.5)),
          ],
        ),
      ),
      if (lines.isNotEmpty)
        SectionCard(
          title: 'What you ordered',
          child: Column(children: [
            for (final l in lines)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 5),
                child: Row(children: [
                  Expanded(child: Text(nz(l['description'], 'Item'))),
                  Text('× ${fmtNum(parseNum(l['qty']) ?? 1)}', style: TextStyle(color: Colors.grey.shade700)),
                  if (l['lineTotal'] != null) Padding(padding: const EdgeInsets.only(left: 12), child: Text(gbp.format(parseNum(l['lineTotal']) ?? 0), style: const TextStyle(fontWeight: FontWeight.w700))),
                ]),
              ),
          ]),
        ),
    ];

    final right = <Widget>[
      if (money.isNotEmpty || payments.isNotEmpty || inv.isNotEmpty)
        SectionCard(
          title: 'Payment',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (money['quoteTotal'] != null || money['total'] != null) _kv('Total', gbp.format(parseNum(money['quoteTotal'] ?? money['total']) ?? 0)),
              if (money['paid'] != null) _kv('Paid', gbp.format(parseNum(money['paid']) ?? 0)),
              if (money['balance'] != null) _kv('Balance due', gbp.format(parseNum(money['balance']) ?? 0)),
              if (inv.isNotEmpty) _kv('Invoice', joinClean([nz(inv['invoiceNumber'], ''), humanStatus(inv['status'])])),
              for (final p in payments.take(6)) _kv(joinClean([fmtDate(p['paidAt'] ?? p['createdAt']), humanStatus(p['method'])]), gbp.format(parseNum(p['amount']) ?? 0)),
            ],
          ),
        ),
    ];

    return Scaffold(
      appBar: AppBar(title: Text(nz(job['jobNumber'] ?? o['orderNumber'], 'Your order'))),
      body: PageBody(
        onRefresh: _load,
        maxWidth: 1000,
        children: [
          Row(children: [
            Expanded(child: Text(nz(job['siteAddress'] ?? o['siteAddress'], 'Your order'), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16))),
            if (status.isNotEmpty) StatusChip.fromStatus(status),
          ]),
          const SizedBox(height: 14),
          TwoColumn(left: left, right: right),
        ],
      ),
    );
  }

  Widget _kv(String k, String v) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(flex: 4, child: Text(k, style: TextStyle(color: Colors.grey.shade700))),
          Expanded(flex: 6, child: Text(v, textAlign: TextAlign.right, style: const TextStyle(fontWeight: FontWeight.w700))),
        ]),
      );
}

/// Horizontal step tracker for shipping.
class _ShipProgress extends StatelessWidget {
  const _ShipProgress({required this.status});
  final String status;

  @override
  Widget build(BuildContext context) {
    if (status == 'failed' || status == 'not_required') {
      final c = shippingColors(status);
      return StatusChip(label: status == 'failed' ? 'Delivery problem — we will contact you' : 'No delivery needed', colorHex: c.bg, textHex: c.fg);
    }
    final idx = _shipSteps.indexOf(status).clamp(0, _shipSteps.length - 1);
    return Row(
      children: [
        for (var i = 0; i < _shipSteps.length; i++) ...[
          Expanded(
            child: Column(
              children: [
                Container(
                  height: 8,
                  decoration: BoxDecoration(color: i <= idx ? RabsTheme.statusColor(shippingColors(_shipSteps[idx]).bg) : Colors.grey.shade300, borderRadius: BorderRadius.circular(8)),
                ),
                const SizedBox(height: 4),
                Text(i == idx ? humanStatus(_shipSteps[i]) : '', textAlign: TextAlign.center, maxLines: 2, style: const TextStyle(fontSize: 10, fontWeight: FontWeight.w800)),
              ],
            ),
          ),
          if (i < _shipSteps.length - 1) const SizedBox(width: 3),
        ],
      ],
    );
  }
}
