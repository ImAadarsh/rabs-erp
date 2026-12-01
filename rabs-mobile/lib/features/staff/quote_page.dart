import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../core/api_client.dart';
import '../../core/auth_state.dart';
import '../../core/meta_provider.dart';
import '../../core/rabs_repo.dart';
import '../../core/theme.dart';
import '../../core/units.dart';
import '../../shared/area_widgets.dart';
import '../../shared/deposit_editor.dart';
import '../../shared/forms.dart';
import '../../shared/letterhead_preview.dart';
import '../../shared/responsive.dart';
import '../../shared/share_sheet.dart';
import '../../shared/widgets.dart';

const _recentKey = 'rabs_recent_items_v1';

/// Distinct colours for every quote state (draft / sent / accepted / declined / revised / expired).
({String bg, String fg}) quoteStatusColors(String? s) => switch (s) {
      'draft' => (bg: '#6B7280', fg: '#FFFFFF'),
      'sent' => (bg: '#F59E0B', fg: '#111827'),
      'accepted' => (bg: '#16A34A', fg: '#FFFFFF'),
      'declined' => (bg: '#DC2626', fg: '#FFFFFF'),
      'superseded' || 'revised' => (bg: '#7C3AED', fg: '#FFFFFF'),
      'expired' => (bg: '#0EA5E9', fg: '#FFFFFF'),
      _ => (bg: '#4F46E5', fg: '#FFFFFF'),
    };

class QuotePage extends ConsumerStatefulWidget {
  const QuotePage({super.key, required this.jobId});
  final String jobId;

  @override
  ConsumerState<QuotePage> createState() => _QuotePageState();
}

class _QuotePageState extends ConsumerState<QuotePage> {
  Map<String, dynamic>? _agg;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final a = await ref.read(dioProvider).rabsGet('/jobs/${widget.jobId}') as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        _agg = a;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = apiErrorMessage(e));
    }
  }

  void _snack(String m, {bool error = false}) {
    if (!mounted) return;
    showBusySnack(context, m, error: error);
  }

  Future<void> _run(Future Function() fn, {String? ok}) async {
    setState(() => _busy = true);
    try {
      await fn();
      await _load();
      if (ok != null) _snack(ok);
    } catch (e) {
      _snack(apiErrorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Map get _quote => asMap(asMap(_agg?['currentQuote'])['quote']);
  List get _lines => (asMap(_agg?['currentQuote'])['lines'] as List?) ?? [];
  String get _quoteId => '${_quote['id']}';
  bool get _isDraft => _quote['status'] == 'draft';

  Future<void> _ensureQuote() async {
    if (_quote['id'] != null) return;
    await _run(() => ref.read(dioProvider).rabsPost('/jobs/${widget.jobId}/quotes'));
  }

  Future<void> _confirmPost(String path, String title, String body, String success) async {
    final ok = await confirmAction(context, title: title, body: body, confirmLabel: title);
    if (!ok) return;
    await _run(() => ref.read(dioProvider).rabsPost(path, data: {}), ok: success);
  }

  // ---- Line editing ---------------------------------------------------------------------------

  Future<void> _editLine(Map line) async {
    final canPrice = ref.read(authProvider).user?.can('view_prices') == true;
    final qtyCtrl = TextEditingController(text: fmtNum(parseNum(line['qty']) ?? 1));
    final priceCtrl = TextEditingController(text: (parseNum(line['unitPrice']) ?? 0).toStringAsFixed(2));
    final reasonCtrl = TextEditingController();
    final descCtrl = TextEditingController(text: '${line['description'] ?? ''}');
    final a = areasOf(line, sqmKey: 'areaM2', sqydKey: 'areaSqyd');
    final res = await showRabsDialog<String>(
      context,
      title: 'Edit line',
      builder: (ctx) => FormStack(children: [
        TextField(controller: descCtrl, decoration: const InputDecoration(labelText: 'Description')),
        if (a.sqm != null || a.sqyd != null)
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: RabsTheme.gold.withValues(alpha: 0.15), borderRadius: BorderRadius.circular(10)),
            child: Row(children: [
              const Icon(Icons.square_foot, size: 18),
              const SizedBox(width: 8),
              Expanded(child: Text('Area: ${fmtBothAreas(sqm: a.sqm, sqyd: a.sqyd)}', style: const TextStyle(fontWeight: FontWeight.w700))),
            ]),
          ),
        FieldRow(children: [
          NumField(controller: qtyCtrl, label: 'Quantity'),
          if (canPrice) NumField(controller: priceCtrl, label: 'Unit price', prefix: '£ '),
        ]),
        if (canPrice) TextField(controller: reasonCtrl, decoration: const InputDecoration(labelText: 'Override reason (if below minimum)')),
      ]),
      actions: (ctx) => [
        TextButton(style: TextButton.styleFrom(foregroundColor: const Color(0xFFB91C1C)), onPressed: () => Navigator.pop(ctx, 'delete'), child: const Text('Remove')),
        TextButton(onPressed: () => Navigator.pop(ctx, null), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(ctx, 'save'), child: const Text('Save')),
      ],
    );
    if (res == null || !mounted) return;
    final dio = ref.read(dioProvider);
    if (res == 'delete') {
      final ok = await confirmAction(context, title: 'Remove this line?', body: nz(line['description'], 'This line'), confirmLabel: 'Remove', destructive: true);
      if (!ok) return;
      await _run(() => dio.rabsDelete('/quotes/$_quoteId/lines/${line['id']}'), ok: 'Line removed');
      return;
    }
    final body = <String, dynamic>{
      'qty': parseNum(qtyCtrl.text) ?? line['qty'],
      'description': descCtrl.text.trim(),
      if (canPrice) 'unitPrice': parseNum(priceCtrl.text) ?? line['unitPrice'],
      if (canPrice && reasonCtrl.text.trim().isNotEmpty) 'overrideReason': reasonCtrl.text.trim(),
    };
    await _run(() => dio.rabsPatch('/quotes/$_quoteId/lines/${line['id']}', data: body));
  }

  Future<void> _bump(Map line, double delta) async {
    final qty = (parseNum(line['qty']) ?? 1) + delta;
    if (qty < 0.01) return;
    await _run(() => ref.read(dioProvider).rabsPatch('/quotes/$_quoteId/lines/${line['id']}', data: {'qty': qty}));
  }

  Future<void> _addCustomLine() async {
    final desc = TextEditingController();
    final qty = TextEditingController(text: '1');
    final price = TextEditingController();
    final ok = await showRabsDialog<bool>(
      context,
      title: 'Add custom line',
      subtitle: 'For extras that are not in the catalogue (e.g. disposal, special trim).',
      builder: (ctx) => FormStack(children: [
        TextField(controller: desc, decoration: const InputDecoration(labelText: 'What is this line?', hintText: 'e.g. Uplift & dispose old carpet')),
        FieldRow(children: [
          NumField(controller: qty, label: 'Quantity'),
          NumField(controller: price, label: 'Unit price', prefix: '£ ', helper: 'Sell price'),
        ]),
      ]),
      actions: (ctx) => [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Add line')),
      ],
    );
    if (ok != true) return;
    if (desc.text.trim().length < 2) {
      _snack('Enter a description for the line', error: true);
      return;
    }
    await _run(
      () => ref.read(dioProvider).rabsPost('/quotes/$_quoteId/lines', data: {
        'description': desc.text.trim(),
        'qty': parseNum(qty.text) ?? 1,
        'unitPrice': parseNum(price.text) ?? 0,
      }),
      ok: 'Line added',
    );
  }

  // ---- Quick add (catalogue, accessories, recent, bulk) ----------------------------------------

  Future<void> _quickAdd() async {
    final meta = await ref.read(rabsMetaProvider.future);
    final repo = ref.read(rabsRepoProvider);
    final accessories = await repo.accessories(meta: meta);
    final products = metaProducts(meta).where((p) => p['kind'] != 'accessory').toList();
    final prefs = await SharedPreferences.getInstance();
    final recent = <Map<String, dynamic>>[];
    try {
      recent.addAll(asMapList(jsonDecode(prefs.getString(_recentKey) ?? '[]')));
    } catch (_) {}
    if (!mounted) return;
    final basket = await showModalBottomSheet<List<Map<String, dynamic>>>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      constraints: const BoxConstraints(maxWidth: 760),
      backgroundColor: Colors.white,
      builder: (ctx) {
        final media = MediaQuery.of(ctx);
        return Material(
          color: Colors.white,
          child: AnimatedPadding(
            duration: const Duration(milliseconds: 120),
            padding: EdgeInsets.only(bottom: media.viewInsets.bottom),
            child: SizedBox(
              height: media.size.height * 0.88,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text('Add items', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 20)),
                    const SizedBox(height: 2),
                    Text('Search, set quantities with + and − and add everything in one go.', style: TextStyle(color: Colors.grey.shade700, fontSize: 13)),
                    const SizedBox(height: 14),
                    Expanded(child: _QuickAddBody(products: products, accessories: accessories, recent: recent)),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
    if (basket == null || basket.isEmpty || !mounted) return;
    await _addBasket(basket, prefs, recent);
  }

  Future<void> _addBasket(List<Map<String, dynamic>> basket, SharedPreferences prefs, List<Map<String, dynamic>> recent) async {
    final repo = ref.read(rabsRepoProvider);
    final dio = ref.read(dioProvider);
    final items = [
      for (final b in basket) {
        if (b['_accessory'] == true) 'accessoryId': '${b['id']}' else 'productId': '${b['id']}',
        'qty': b['_qty'],
      },
    ];
    await _run(() async {
      try {
        await repo.quickAddLines(_quoteId, items);
      } catch (e) {
        if (!isMissingEndpoint(e)) rethrow;
        // Older API: add lines one at a time.
        for (final b in basket) {
          await dio.rabsPost('/quotes/$_quoteId/lines', data: {
            if (b['_accessory'] != true) 'productId': '${b['id']}' else 'description': nz(b['name'], 'Accessory'),
            'qty': b['_qty'],
            if (b['_accessory'] == true) 'unitPrice': parseNum(b['sellPrice'] ?? b['defaultPrice']) ?? 0,
          });
        }
      }
      // Remember for next time (most recent first, no duplicates).
      final next = <Map<String, dynamic>>[
        for (final b in basket) {'id': b['id'], 'name': b['name'], 'sellPrice': b['sellPrice'] ?? b['defaultPrice'], 'unit': b['unit'], '_accessory': b['_accessory'] == true},
        ...recent,
      ];
      final seen = <String>{};
      final unique = [for (final r in next) if (seen.add('${r['_accessory']}${r['id']}')) r].take(10).toList();
      await prefs.setString(_recentKey, jsonEncode(unique));
    }, ok: '${basket.length} item${basket.length == 1 ? '' : 's'} added');
  }

  Future<void> _copyFromPrevious() async {
    final repo = ref.read(rabsRepoProvider);
    final customerId = '${asMap(_agg?['customer'])['id'] ?? asMap(_agg?['job'])['customerId'] ?? ''}';
    setState(() => _busy = true);
    List<Map<String, dynamic>> quotes;
    try {
      quotes = customerId.isEmpty ? <Map<String, dynamic>>[] : await repo.previousQuotes(customerId);
      if (quotes.isEmpty) quotes = await repo.recentQuotes(customerId: customerId.isEmpty ? null : customerId);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
    quotes = quotes.where((q) => '${q['id']}' != _quoteId).toList();
    if (!mounted) return;
    if (quotes.isEmpty) {
      _snack('No earlier quotations to copy from yet');
      return;
    }
    final pick = await showRabsSheet<Map<String, dynamic>>(
      context,
      title: 'Copy from a previous quote',
      subtitle: 'Pick a quotation — its lines are added to this one.',
      builder: (ctx, setLocal) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (final q in quotes.take(12))
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.copy_all_outlined, color: RabsTheme.brandDark),
              title: Text(joinClean([nz(q['quoteNumber'], 'Quotation'), nz(q['jobNumber'], '')]), style: const TextStyle(fontWeight: FontWeight.w800)),
              subtitle: Text(joinClean([humanStatus(q['status']), fmtDate(q['createdAt']), q['lineCount'] == null ? null : '${q['lineCount']} lines'])),
              trailing: Text(gbp.format(parseNum(q['total']) ?? 0), style: const TextStyle(fontWeight: FontWeight.w800)),
              onTap: () => Navigator.pop(ctx, q),
            ),
        ],
      ),
    );
    if (pick == null || !mounted) return;
    final replace = _lines.isNotEmpty
        ? await showRabsDialog<bool?>(
            context,
            title: 'Add or replace?',
            subtitle: 'This quote already has ${_lines.length} line${_lines.length == 1 ? '' : 's'}.',
            builder: (_) => const SizedBox.shrink(),
            actions: (c) => [
              TextButton(onPressed: () => Navigator.pop(c, null), child: const Text('Cancel')),
              OutlinedButton(onPressed: () => Navigator.pop(c, false), child: const Text('Add to it')),
              FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Replace')),
            ],
          )
        : false;
    if (replace == null) return;
    await _run(() => repo.copyFromQuote(_quoteId, '${pick['id']}', mode: replace ? 'replace' : 'append'), ok: 'Lines copied from ${nz(pick['quoteNumber'], 'quotation')}');
  }

  // ---- Deposit / documents ----------------------------------------------------------------------

  Future<void> _editDeposit() async {
    final meta = await ref.read(rabsMetaProvider.future);
    final defPct = parseNum(asMap(meta?['settings'])['depositPercent']) ?? 50;
    final total = parseNum(_quote['total']) ?? 0;
    final deposit = parseNum(_quote['depositRequired']) ?? 0;
    final pct = parseNum(_quote['depositPercent']) ?? (total > 0 && deposit > 0 ? deposit / total * 100 : defPct);
    final repo = ref.read(rabsRepoProvider);
    if (!mounted) return;
    final saved = await showDepositEditor(
      context,
      total: total,
      currentPercent: pct,
      currentAmount: deposit,
      defaultPercent: defPct,
      onSave: (mode, p, a) => repo.setQuoteDeposit(_quoteId, mode: mode, percent: p, amount: a),
    );
    if (saved) {
      await _load();
      _snack('Deposit updated — now ${gbp.format(parseNum(_quote['depositRequired']) ?? 0)}');
    }
  }

  Future<void> _preview() async {
    final meta = await ref.read(rabsMetaProvider.future);
    final lh = await ref.read(rabsRepoProvider).letterhead(meta: meta);
    if (!mounted) return;
    final defaults = asMap(asMap(meta?['settings'])['printDefaults']);
    final q = _quote;
    final total = parseNum(q['total']) ?? 0;
    final deposit = parseNum(q['depositRequired']) ?? 0;
    final rooms = ((_agg?['measurement'] as Map?)?['rooms'] as List?) ?? [];
    await showLetterheadPreview(
      context,
      hideMeasurements: defaults['hideMeasurements'] == true,
      hideCustomer: defaults['hideCustomerDetails'] == true,
      build: (hm, hc) => LetterheadPreview(
        letterhead: lh,
        title: 'QUOTATION',
        number: nz(q['quoteNumber'], ''),
        date: fmtDate(q['sentAt'] ?? q['createdAt']),
        statusLabel: q['status']?.toString(),
        customer: asMap(_agg?['customer']),
        lines: _lines,
        rooms: rooms,
        hideMeasurements: hm,
        hideCustomerDetails: hc,
        totals: {
          'subtotal': parseNum(q['subtotal']),
          'discountAmount': parseNum(q['discountAmount']),
          'deliveryCharge': parseNum(q['deliveryCharge']),
          'vatAmount': parseNum(q['vatAmount']),
          'total': total,
          'depositRequired': deposit,
          'balanceAfterDeposit': total - deposit,
        },
      ),
    );
  }

  Future<void> _share() async {
    final customer = asMap(_agg?['customer']);
    await showShareSheet(
      context,
      ref,
      doc: 'quote',
      id: _quoteId,
      docLabel: 'Quotation ${nz(_quote['quoteNumber'], '')}'.trim(),
      customerEmail: nz(customer['email'], ''),
      customerPhone: nz(customer['phone'], ''),
      onSent: _load,
      onPreview: _preview,
    );
  }

  // ---- Build -------------------------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authProvider).user;
    if (_error != null) {
      return Scaffold(appBar: AppBar(title: const Text('Quote')), body: Padding(padding: const EdgeInsets.all(16), child: ErrorBanner(_error!, onRetry: _load)));
    }
    if (_agg == null) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    final quote = _quote;
    final hasQuote = quote['id'] != null;
    final canEdit = _isDraft && user?.can('quotes') == true;
    final canPrice = user?.can('view_prices') == true;

    if (!hasQuote) {
      return Scaffold(
        appBar: AppBar(title: const Text('Quotation')),
        body: PageBody(children: [
          const EmptyState('No quotation yet', hint: 'Finish measuring rooms first, then create the quote from those sizes.', icon: Icons.request_quote_outlined),
          FilledButton(onPressed: _busy ? null : _ensureQuote, child: _busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white)) : const Text('Create quotation from measurement')),
        ]),
      );
    }

    final colors = quoteStatusColors(quote['status']?.toString());
    final left = <Widget>[
      SectionCard(
        title: 'Lines',
        subtitle: canEdit ? 'Use + / − to change quantity, tap a line for more' : 'Locked for this version',
        child: Column(
          children: [
            if (_lines.isEmpty)
              const Padding(padding: EdgeInsets.symmetric(vertical: 12), child: Text('No lines yet — add items below.')),
            for (final line in _lines.whereType<Map>()) _lineTile(line, canEdit, canPrice),
          ],
        ),
      ),
      if (canEdit)
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            FilledButton.icon(onPressed: _busy ? null : _quickAdd, icon: const Icon(Icons.playlist_add), label: const Text('Add items')),
            OutlinedButton.icon(onPressed: _busy ? null : _addCustomLine, icon: const Icon(Icons.edit_note), label: const Text('Custom line')),
            OutlinedButton.icon(onPressed: _busy ? null : _copyFromPrevious, icon: const Icon(Icons.copy_all_outlined), label: const Text('Copy from previous quote')),
          ],
        ),
    ];

    final total = parseNum(quote['total']) ?? 0;
    final deposit = parseNum(quote['depositRequired']) ?? 0;
    final sqm = parseNum(quote['totalAreaM2'] ?? quote['sqm']);
    final sqyd = parseNum(quote['totalAreaSqyd'] ?? quote['sqyd']);
    final right = <Widget>[
      SectionCard(
        title: 'Totals',
        child: Column(
          children: [
            if (sqm != null || sqyd != null) ...[
              Row(children: [
                const Expanded(child: Text('Total area', style: TextStyle(fontWeight: FontWeight.w700))),
                const AreaUnitToggle(compact: true),
              ]),
              const SizedBox(height: 8),
              Align(alignment: Alignment.centerLeft, child: AreaBoth(sqm: sqm, sqyd: sqyd)),
              const Divider(height: 22),
            ],
            if (canPrice) ...[
              if (parseNum(quote['subtotal']) != null) _kv('Subtotal', gbp.format(parseNum(quote['subtotal']))),
              if ((parseNum(quote['discountAmount']) ?? 0) > 0) _kv('Discount', '− ${gbp.format(parseNum(quote['discountAmount']))}'),
              if ((parseNum(quote['deliveryCharge']) ?? 0) > 0) _kv('Delivery / shipping', gbp.format(parseNum(quote['deliveryCharge']))),
              if ((parseNum(quote['vatAmount']) ?? 0) > 0) _kv('VAT', gbp.format(parseNum(quote['vatAmount']))),
              _kv('Total', gbp.format(total), bold: true),
              if (user?.can('view_costs') == true && quote['costTotal'] != null) _kv('Cost (internal)', gbp.format(parseNum(quote['costTotal']) ?? 0)),
              const SizedBox(height: 10),
              DepositSummary(
                total: total,
                deposit: deposit,
                paid: 0,
                percent: parseNum(quote['depositPercent']),
                onEdit: (quote['status'] == 'draft' || quote['status'] == 'sent') && user?.can('quotes') == true ? _editDeposit : null,
              ),
            ] else
              Text('Prices are hidden for your role.', style: TextStyle(color: Colors.grey.shade700)),
          ],
        ),
      ),
      if (canPrice)
        SectionCard(
          title: 'Print & send',
          subtitle: 'Preview with letterhead, download PDF, hide details, or send to customer',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              OutlinedButton.icon(onPressed: _preview, icon: const Icon(Icons.visibility_outlined), label: const Text('Preview quotation')),
              const SizedBox(height: 8),
              if (user?.can('quotes') == true)
                FilledButton.icon(onPressed: _busy ? null : _share, icon: const Icon(Icons.send_outlined), label: Text(quote['status'] == 'draft' ? 'Send to customer' : 'Print / send again')),
            ],
          ),
        ),
      if (user?.can('accept') == true && (quote['status'] == 'draft' || quote['status'] == 'sent'))
        FilledButton(
          onPressed: _busy ? null : () => _confirmPost('/quotes/$_quoteId/accept', 'Accept quote', 'Locks prices and moves the job toward deposit. Only do this when the customer has agreed.', 'Quote accepted'),
          style: FilledButton.styleFrom(backgroundColor: const Color(0xFF16A34A)),
          child: const Text('Accept quote'),
        ),
      if (quote['status'] == 'sent' && user?.can('quotes') == true) ...[
        OutlinedButton(
          onPressed: _busy ? null : () => _confirmPost('/quotes/$_quoteId/decline', 'Decline quote', 'Marks the quotation as declined by the customer.', 'Quote declined'),
          child: const Text('Decline'),
        ),
        OutlinedButton(
          onPressed: _busy ? null : () => _confirmPost('/quotes/$_quoteId/revise', 'Start a revision', 'Creates a new draft version so you can change lines without losing the old quote.', 'Revision started'),
          child: const Text('Revise'),
        ),
      ],
    ];

    return Scaffold(
      appBar: AppBar(
        title: Text(nz(quote['quoteNumber'], 'Quotation')),
        actions: [IconButton(tooltip: 'Refresh', icon: const Icon(Icons.refresh), onPressed: _busy ? null : _load)],
      ),
      body: PageBody(
        onRefresh: _load,
        maxWidth: 1200,
        children: [
          Row(children: [
            StatusChip(label: humanStatus(quote['status']), colorHex: colors.bg, textHex: colors.fg),
            const SizedBox(width: 10),
            if (_busy) const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.4)),
          ]),
          const SizedBox(height: 12),
          const GuideBanner(
            title: 'Quotation workflow',
            body: 'Edit lines while Draft → Send to customer → Accept when they agree.',
            icon: Icons.edit_note_outlined,
          ),
          const SizedBox(height: 14),
          TwoColumn(left: left, right: right, leftFlex: 11, rightFlex: 8),
        ],
      ),
    );
  }

  Widget _lineTile(Map line, bool canEdit, bool canPrice) {
    final qty = parseNum(line['qty']) ?? 1;
    final a = areasOf(line);
    final hasArea = a.sqm != null || a.sqyd != null;
    return InkWell(
      onTap: canEdit ? () => _editLine(line) : null,
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(nz(line['description'], 'Line'), style: const TextStyle(fontWeight: FontWeight.w700)),
                  if (hasArea) Text(fmtBothAreas(sqm: a.sqm, sqyd: a.sqyd), style: TextStyle(color: Colors.grey.shade700, fontSize: 12.5)),
                  if (canPrice) Text('${fmtNum(qty)} × ${gbp.format(parseNum(line['unitPrice']) ?? 0)}', style: TextStyle(color: Colors.grey.shade700, fontSize: 13))
                  else Text('Qty ${fmtNum(qty)}', style: TextStyle(color: Colors.grey.shade700, fontSize: 13)),
                  if (canEdit)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: QtyStepper(value: qty, min: 1, step: 1, compact: true, onChanged: (v) => _bump(line, v - qty)),
                    ),
                ],
              ),
            ),
            if (canPrice) Text(gbp.format(parseNum(line['lineTotal']) ?? 0), style: const TextStyle(fontWeight: FontWeight.w800)),
            if (canEdit) const Padding(padding: EdgeInsets.only(left: 4, top: 2), child: Icon(Icons.chevron_right, color: Colors.black38)),
          ],
        ),
      ),
    );
  }

  Widget _kv(String k, String v, {bool bold = false}) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(children: [
          Expanded(child: Text(k, style: TextStyle(fontWeight: bold ? FontWeight.w800 : FontWeight.w500))),
          Text(v, style: TextStyle(fontWeight: FontWeight.w800, fontSize: bold ? 17 : 14)),
        ]),
      );
}

/// The searchable add-items basket. Pops with the list of chosen items (each with `_qty`, `_accessory`).
class _QuickAddBody extends StatefulWidget {
  const _QuickAddBody({required this.products, required this.accessories, required this.recent});
  final List<Map<String, dynamic>> products;
  final List<Map<String, dynamic>> accessories;
  final List<Map<String, dynamic>> recent;

  @override
  State<_QuickAddBody> createState() => _QuickAddBodyState();
}

class _QuickAddBodyState extends State<_QuickAddBody> {
  final _search = TextEditingController();
  bool _showAccessories = false;
  final _qty = <String, double>{};
  final _chosen = <String, Map<String, dynamic>>{};

  String _key(Map<String, dynamic> p, bool acc) => '${acc ? 'a' : 'p'}${p['id']}';

  void _set(Map<String, dynamic> p, bool acc, double v) {
    final k = _key(p, acc);
    setState(() {
      if (v <= 0) {
        _qty.remove(k);
        _chosen.remove(k);
      } else {
        _qty[k] = v;
        _chosen[k] = {...p, '_accessory': acc};
      }
    });
  }

  double get _total {
    var t = 0.0;
    for (final e in _chosen.entries) {
      t += (parseNum(e.value['sellPrice'] ?? e.value['defaultPrice']) ?? 0) * (_qty[e.key] ?? 0);
    }
    return t;
  }

  @override
  Widget build(BuildContext context) {
    final q = _search.text.trim().toLowerCase();
    final source = _showAccessories ? widget.accessories : widget.products;
    final filtered = source.where((p) {
      if (q.isEmpty) return true;
      return '${p['name']} ${p['code']} ${p['category']} ${p['colour']}'.toLowerCase().contains(q);
    }).take(60).toList();
    final count = _chosen.length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: _search,
          onChanged: (_) => setState(() {}),
          decoration: InputDecoration(
            labelText: 'Search ${_showAccessories ? 'accessories' : 'catalogue'}',
            prefixIcon: const Icon(Icons.search),
            suffixIcon: q.isEmpty ? null : IconButton(icon: const Icon(Icons.close), onPressed: () => setState(_search.clear)),
          ),
        ),
        const SizedBox(height: 10),
        SegmentedButton<bool>(
          showSelectedIcon: false,
          segments: const [ButtonSegment(value: false, label: Text('Catalogue')), ButtonSegment(value: true, label: Text('Accessories'))],
          selected: {_showAccessories},
          onSelectionChanged: (s) => setState(() => _showAccessories = s.first),
        ),
        if (widget.recent.isNotEmpty && q.isEmpty) ...[
          const SizedBox(height: 10),
          const Text('Recently used', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13)),
          const SizedBox(height: 6),
          SizedBox(
            height: 40,
            child: ListView(
              scrollDirection: Axis.horizontal,
              children: [
                for (final r in widget.recent.take(8))
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ActionChip(
                      avatar: const Icon(Icons.history, size: 16),
                      label: Text(nz(r['name'], 'Item')),
                      onPressed: () => _set(r, r['_accessory'] == true, (_qty[_key(r, r['_accessory'] == true)] ?? 0) + 1),
                    ),
                  ),
              ],
            ),
          ),
        ],
        const SizedBox(height: 6),
        Expanded(
          child: filtered.isEmpty
              ? Padding(padding: const EdgeInsets.all(24), child: Text(_showAccessories ? 'No accessories match. Add new ones from the Rooms screen or ask the office.' : 'Nothing matches “$q”.', textAlign: TextAlign.center))
              : ListView.separated(
                  itemCount: filtered.length,
                  separatorBuilder: (_, _) => const Divider(height: 1),
                  itemBuilder: (_, i) {
                    final p = filtered[i];
                    final v = _qty[_key(p, _showAccessories)] ?? 0;
                    final price = parseNum(p['sellPrice'] ?? p['defaultPrice']);
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(nz(p['name'], 'Item'), style: const TextStyle(fontWeight: FontWeight.w700)),
                                Text(joinClean([p['code'], p['category'], price == null ? null : '${gbp.format(price)}${nz(p['unit'], '').isEmpty ? '' : ' / ${p['unit']}'}']), style: TextStyle(color: Colors.grey.shade700, fontSize: 12.5)),
                              ],
                            ),
                          ),
                          if (v == 0)
                            OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: const Size(64, 40)), onPressed: () => _set(p, _showAccessories, 1), child: const Text('Add'))
                          else
                            QtyStepper(value: v, min: 0, compact: true, onChanged: (n) => _set(p, _showAccessories, n)),
                        ],
                      ),
                    );
                  },
                ),
        ),
        const SizedBox(height: 10),
        FilledButton.icon(
          onPressed: count == 0 ? null : () => Navigator.pop(context, [for (final e in _chosen.entries) {...e.value, '_qty': _qty[e.key]}]),
          icon: const Icon(Icons.add_shopping_cart),
          label: Text(count == 0 ? 'Choose items to add' : 'Add $count item${count == 1 ? '' : 's'} · ${gbp.format(_total)}'),
        ),
        const SizedBox(height: 8),
      ],
    );
  }
}
