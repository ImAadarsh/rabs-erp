import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api_client.dart';
import '../../core/auth_state.dart';
import '../../core/meta_provider.dart';
import '../../core/rabs_repo.dart';
import '../../core/status_colors.dart';
import '../../core/theme.dart';
import '../../core/units.dart';
import '../../shared/area_widgets.dart';
import '../../shared/deposit_editor.dart';
import '../../shared/forms.dart';
import '../../shared/letterhead_preview.dart';
import '../../shared/responsive.dart';
import '../../shared/share_sheet.dart';
import '../../shared/visit_lifecycle.dart';
import '../../shared/widgets.dart';
import 'scheduling_sheets.dart';

const _actionCap = {
  'book_appointment': 'appointments',
  'start_measurement': 'measure',
  'create_quote': 'quotes',
  'accept_quote': 'accept',
  'convert_job': 'accept',
  'record_deposit': 'payments',
  'check_materials': 'materials',
  'book_fitting': 'bookings',
  'book_delivery': 'bookings',
  'open_fitting': 'fieldwork',
  'open_delivery': 'fieldwork',
  'collect_balance': 'payments',
  'close_job': 'payments',
  'resolve_issue': 'bookings',
};

class JobDetailPage extends ConsumerStatefulWidget {
  const JobDetailPage({super.key, required this.jobId});
  final String jobId;

  @override
  ConsumerState<JobDetailPage> createState() => _JobDetailPageState();
}

class _JobDetailPageState extends ConsumerState<JobDetailPage> {
  Map<String, dynamic>? _agg;
  String? _error;
  bool _busy = false;
  bool _unitSynced = false;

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
      if (!_unitSynced) {
        _unitSynced = true;
        final u = asMap(a['job'])['areaUnit']?.toString();
        if (u == 'sqyd') ref.read(areaUnitProvider.notifier).set(AreaUnit.sqyd);
      }
    } catch (e) {
      if (mounted) setState(() => _error = apiErrorMessage(e));
    }
  }

  void _snack(String m, {bool error = false}) {
    if (!mounted) return;
    showBusySnack(context, m, error: error);
  }

  Future<void> _act(Future Function() fn, [String? msg]) async {
    setState(() => _busy = true);
    try {
      final r = await fn();
      if (!mounted) return;
      if (r is Map && r['job'] != null && r['customer'] != null) {
        setState(() => _agg = Map<String, dynamic>.from(r));
      } else {
        await _load();
      }
      if (msg != null) _snack(msg);
    } catch (e) {
      _snack(apiErrorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Map? _activeBooking(String type) {
    final bookings = (_agg?['bookings'] as List?) ?? [];
    return bookings.cast<Map>().where((b) => b['type'] == type && b['status'] != 'cancelled' && b['status'] != 'complete').firstOrNull;
  }

  Future<void> _runNext() async {
    final next = _agg?['nextAction'] as Map?;
    if (next == null) return;
    final code = '${next['code']}';
    final label = nz(next['label'], humanStatus(code));
    final id = widget.jobId;
    final dio = ref.read(dioProvider);

    const needsConfirm = {'accept_quote', 'convert_job', 'close_job', 'create_quote', 'check_materials', 'resolve_issue'};
    if (needsConfirm.contains(code)) {
      final ok = await confirmAction(
        context,
        title: label,
        body: '${nextActionHint(code)}\n\nContinue with “$label”?',
        confirmLabel: 'Yes, continue',
      );
      if (!ok || !mounted) return;
    }

    switch (code) {
      case 'book_appointment':
        await _bookAppointment();
        return;
      case 'start_measurement':
        await _act(() => dio.rabsPost('/jobs/$id/measurement'), 'Measurement started — enter rooms next');
        if (mounted) context.push('/staff/jobs/$id/measure');
        return;
      case 'create_quote':
        await _act(() => dio.rabsPost('/jobs/$id/quotes'), 'Quotation created from measurements');
        if (mounted) context.push('/staff/jobs/$id/quote');
        return;
      case 'accept_quote':
        final qid = _agg?['currentQuote']?['quote']?['id'];
        if (qid == null) {
          _snack('No quotation to accept yet', error: true);
          return;
        }
        await _act(() => dio.rabsPost('/quotes/$qid/accept', data: {}), 'Quote accepted — prices locked');
        return;
      case 'convert_job':
        await _act(() => dio.rabsPost('/jobs/$id/convert'), 'Converted — ready for deposit & booking');
        return;
      case 'record_deposit':
      case 'collect_balance':
        await _showPayment(code == 'record_deposit' ? 'deposit' : 'balance');
        return;
      case 'check_materials':
        await _act(() => dio.rabsPost('/jobs/$id/materials/check'), 'Materials checked against stock');
        return;
      case 'book_fitting':
        await _bookWork('fitting');
        return;
      case 'book_delivery':
        await _bookWork('delivery');
        return;
      case 'open_fitting':
      case 'open_delivery':
        final b = _activeBooking(code == 'open_fitting' ? 'fitting' : 'delivery');
        if (b == null) {
          _snack('No active ${code == 'open_fitting' ? 'fitting' : 'delivery'} booking', error: true);
          return;
        }
        context.push('/staff/jobs/$id/work/${b['id']}');
        return;
      case 'close_job':
        await _closeJob();
        return;
      case 'resolve_issue':
        await _act(() => dio.rabsPost('/jobs/$id/issue/resolve', data: {'note': 'Resolved on mobile'}), 'Issue cleared — job can continue');
        return;
      default:
        _snack('This step is not available on mobile yet. Use the office web app.', error: true);
    }
  }

  Future<void> _closeJob() async {
    try {
      await ref.read(dioProvider).rabsPost('/jobs/${widget.jobId}/close', data: {}).then((r) async {
        await _load();
        _snack('Job closed');
      });
    } catch (e) {
      // Required-media (or balance) problems come back as a friendly message — show it clearly.
      if (!mounted) return;
      await showRabsDialog<void>(
        context,
        title: 'Cannot close yet',
        subtitle: apiErrorMessage(e),
        builder: (_) => const SizedBox.shrink(),
        actions: (c) => [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('OK'))],
      );
    }
  }

  Future<void> _bookAppointment() async {
    final ok = await showAppointmentSheet(context, ref, jobId: widget.jobId);
    if (ok) {
      await _load();
      _snack('Appointment booked');
    }
  }

  Future<void> _bookWork(String type) async {
    final job = asMap(_agg?['job']);
    final ok = await showFittingSheet(
      context,
      ref,
      jobId: widget.jobId,
      type: type,
      customerAvailabilityHint: nz(job['customerAvailability'], ''),
      estimatedHours: parseNum(job['estimatedFittingHours']),
    );
    if (ok) {
      await _load();
      _snack('${humanStatus(type)} scheduled');
    }
  }

  Future<void> _stage(VisitStep step, Map? appt) async {
    final ok = await confirmAction(
      context,
      title: step.actionLabel,
      body: 'Records “${step.label}” with the current time. The customer may be notified.',
      confirmLabel: 'Yes, ${step.actionLabel.toLowerCase()}',
    );
    if (!ok) return;
    await _act(() => ref.read(rabsRepoProvider).visitStage(widget.jobId, step.stage, appointmentId: appt?['id']?.toString()), '${step.label} — recorded');
  }

  Future<void> _viewCheckpoint(VisitStep step, dynamic when, Map? appt, Map job) async {
    final rooms = ((_agg?['measurement'] as Map?)?['rooms'] as List?) ?? [];
    final quote = asMap(asMap(_agg?['currentQuote'])['quote']);
    final bookings = (_agg?['bookings'] as List?) ?? [];
    await showRabsSheet<void>(
      context,
      title: step.label,
      subtitle: when != null ? 'Recorded ${fmtDateTime(when)}' : 'Completed checkpoint',
      builder: (ctx, _) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (appt != null && appt.isNotEmpty) ...[
            _kv('Appointment', fmtDateTime(appt['scheduledAt'])),
            _kv('Staff', nz(appt['staffName'], 'Unassigned')),
            if (nz(appt['customerNotes'], '').isNotEmpty) _kv('Customer notes', nz(appt['customerNotes'])),
            if (nz(appt['notes'], '').isNotEmpty) _kv('Visit notes', nz(appt['notes'])),
          ],
          if (step.stage == 'measured') ...[
            const Divider(height: 20),
            _kv('Measured rooms', '${rooms.length}'),
            if (rooms.isNotEmpty)
              for (final r in rooms.whereType<Map>().take(6))
                _kv(nz(r['name'], 'Room'), fmtBothAreas(sqm: areasOf(r).sqm, sqyd: areasOf(r).sqyd)),
            const SizedBox(height: 10),
            FilledButton.icon(
              onPressed: () {
                Navigator.pop(ctx);
                context.push('/staff/jobs/${widget.jobId}/measure');
              },
              icon: const Icon(Icons.straighten),
              label: const Text('Open measurement sheet'),
            ),
          ],
          if (step.stage == 'work_in_progress' && bookings.isNotEmpty) ...[
            const Divider(height: 20),
            for (final b in bookings.whereType<Map>().take(3))
              _kv(humanStatus(b['type']), '${fmtDate(b['scheduledDate'])} · ${nz(b['staffName'], 'Unassigned')}'),
          ],
          if (step.stage == 'completed' && quote['id'] != null) ...[
            const SizedBox(height: 10),
            OutlinedButton.icon(
              onPressed: () {
                Navigator.pop(ctx);
                context.push('/staff/jobs/${widget.jobId}/quote');
              },
              icon: const Icon(Icons.request_quote_outlined),
              label: const Text('View quotation'),
            ),
          ],
        ],
      ),
    );
  }

  Future<void> _showPayment(String mode) async {
    final money = _agg?['money'] as Map?;
    final amountCtrl = TextEditingController(
      text: mode == 'deposit' ? '${money?['depositOutstanding'] ?? money?['depositRequired'] ?? ''}' : '${money?['balance'] ?? ''}',
    );
    final refCtrl = TextEditingController();
    String method = 'cash';
    final ok = await showRabsDialog<bool>(
      context,
      title: mode == 'deposit' ? 'Record deposit' : 'Collect balance',
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => FormStack(children: [
          NumField(controller: amountCtrl, label: 'Amount', prefix: '£ '),
          RabsDropdown<String>(
            label: 'Method',
            value: method,
            items: const [
              DropdownMenuItem(value: 'cash', child: Text('Cash')),
              DropdownMenuItem(value: 'card', child: Text('Card')),
              DropdownMenuItem(value: 'bank_transfer', child: Text('Bank transfer')),
              DropdownMenuItem(value: 'other', child: Text('Other')),
            ],
            onChanged: (v) => setLocal(() => method = v ?? 'cash'),
          ),
          TextField(controller: refCtrl, decoration: const InputDecoration(labelText: 'Reference (optional)')),
        ]),
      ),
      actions: (ctx) => [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Save')),
      ],
    );
    if (ok != true) return;
    final amount = parseNum(amountCtrl.text);
    if (amount == null || amount <= 0) {
      _snack('Enter an amount greater than £0', error: true);
      return;
    }
    await _act(
      () => ref.read(dioProvider).rabsPost('/jobs/${widget.jobId}/payments', data: {
            'amount': amount,
            'method': method,
            'kind': mode == 'deposit' ? 'deposit' : 'balance',
            if (refCtrl.text.trim().isNotEmpty) 'reference': refCtrl.text.trim(),
          }),
      'Payment recorded',
    );
  }

  // ---- Deposit -----------------------------------------------------------------------------

  Future<void> _editDeposit() async {
    final job = asMap(_agg?['job']);
    final money = asMap(_agg?['money']);
    final quote = asMap(asMap(_agg?['currentQuote'])['quote']);
    final meta = await ref.read(rabsMetaProvider.future);
    final defPct = parseNum(asMap(meta?['settings'])['depositPercent']) ?? 50;
    final total = parseNum(money['total']) ?? parseNum(quote['total']) ?? 0;
    final deposit = parseNum(money['depositRequired']) ?? 0;
    final pct = parseNum(job['depositPercent']) ?? parseNum(quote['depositPercent']) ?? (total > 0 && deposit > 0 ? deposit / total * 100 : defPct);
    final converted = job['convertedAt'] != null;
    final repo = ref.read(rabsRepoProvider);
    if (!mounted) return;
    final saved = await showDepositEditor(
      context,
      total: total,
      currentPercent: pct,
      currentAmount: deposit,
      paid: parseNum(money['paid']) ?? 0,
      defaultPercent: defPct,
      onSave: (mode, p, a) async {
        if (converted || quote['id'] == null) {
          await repo.setJobDeposit(widget.jobId, mode: mode, percent: p, amount: a);
        } else {
          await repo.setQuoteDeposit('${quote['id']}', mode: mode, percent: p, amount: a);
        }
      },
    );
    if (saved) {
      await _load();
      final nowDeposit = parseNum(asMap(_agg?['money'])['depositRequired']) ?? 0;
      _snack('Deposit updated — now ${gbp.format(nowDeposit)}');
    }
  }

  // ---- Documents ---------------------------------------------------------------------------

  Future<void> _previewQuote({required bool invoice}) async {
    final meta = await ref.read(rabsMetaProvider.future);
    final lh = await ref.read(rabsRepoProvider).letterhead(meta: meta);
    if (!mounted) return;
    final cq = asMap(_agg?['currentQuote']);
    final quote = asMap(cq['quote']);
    final lines = (cq['lines'] as List?) ?? [];
    final inv = asMap(_agg?['invoice']);
    final rooms = ((_agg?['measurement'] as Map?)?['rooms'] as List?) ?? [];
    final defaults = asMap(asMap(meta?['settings'])['printDefaults']);
    final total = parseNum(quote['total']) ?? 0;
    final deposit = parseNum(quote['depositRequired']) ?? 0;
    await showLetterheadPreview(
      context,
      hideMeasurements: defaults['hideMeasurements'] == true,
      hideCustomer: defaults['hideCustomerDetails'] == true,
      build: (hm, hc) => LetterheadPreview(
        letterhead: lh,
        title: invoice ? 'INVOICE' : 'QUOTATION',
        number: invoice ? nz(inv['invoiceNumber'], '') : nz(quote['quoteNumber'], ''),
        date: fmtDate(invoice ? (inv['issuedAt'] ?? inv['createdAt']) : (quote['sentAt'] ?? quote['createdAt'])),
        statusLabel: invoice ? inv['status']?.toString() : quote['status']?.toString(),
        customer: asMap(_agg?['customer']),
        lines: lines,
        rooms: rooms,
        hideMeasurements: hm,
        hideCustomerDetails: hc,
        totals: {
          'subtotal': parseNum(quote['subtotal']),
          'discountAmount': parseNum(quote['discountAmount']),
          'deliveryCharge': parseNum(quote['deliveryCharge']),
          'vatAmount': parseNum(quote['vatAmount']),
          'total': total,
          'depositRequired': deposit,
          'balanceAfterDeposit': total - deposit,
        },
      ),
    );
  }

  Future<void> _share({required bool invoice}) async {
    final customer = asMap(_agg?['customer']);
    final quote = asMap(asMap(_agg?['currentQuote'])['quote']);
    final inv = asMap(_agg?['invoice']);
    if (invoice && inv.isEmpty) {
      _snack('Generate the invoice first', error: true);
      return;
    }
    if (!invoice && quote['id'] == null) {
      _snack('There is no quotation to send yet', error: true);
      return;
    }
    await showShareSheet(
      context,
      ref,
      doc: invoice ? 'invoice' : 'quote',
      id: invoice ? widget.jobId : '${quote['id']}',
      docLabel: invoice ? 'Invoice ${nz(inv['invoiceNumber'], '')}'.trim() : 'Quotation ${nz(quote['quoteNumber'], '')}'.trim(),
      customerEmail: nz(customer['email'], ''),
      customerPhone: nz(customer['phone'], ''),
      onSent: _load,
      onPreview: () => _previewQuote(invoice: invoice),
    );
  }

  // ---- Shipping ----------------------------------------------------------------------------

  Future<void> _editShipping() async {
    final job = asMap(_agg?['job']);
    final meta = await ref.read(rabsMetaProvider.future);
    if (!mounted) return;
    final options = asMapList(asMap(meta?['settings'])['shippingOptions']);
    final address = TextEditingController(text: nz(job['shippingAddress'], ''));
    final cost = TextEditingController(text: _num0(job['shippingCost']));
    final carrier = TextEditingController(text: nz(job['shippingCarrier'], ''));
    final tracking = TextEditingController(text: nz(job['shippingTrackingNumber'], ''));
    final notes = TextEditingController(text: nz(job['shippingNotes'], ''));
    final method = TextEditingController(text: nz(job['shippingMethod'], ''));
    const statuses = ['not_required', 'pending', 'packed', 'dispatched', 'in_transit', 'out_for_delivery', 'delivered', 'failed'];
    var status = statuses.contains('${job['shippingStatus']}') ? '${job['shippingStatus']}' : 'pending';
    String? error;
    var busy = false;
    final saved = await showRabsSheet<bool>(
      context,
      title: 'Shipping',
      subtitle: 'Method, cost, carrier and tracking are shown to the customer in their portal.',
      builder: (ctx, setLocal) => FormStack(children: [
        if (options.isNotEmpty)
          RabsDropdown<String>(
            label: 'Shipping option',
            value: options.any((o) => o['code'] == method.text || o['label'] == method.text) ? method.text : null,
            items: [for (final o in options) DropdownMenuItem(value: nz(o['code'] ?? o['label'], ''), child: Text('${nz(o['label'], 'Option')} · ${gbp.format(parseNum(o['cost']) ?? 0)}'))],
            onChanged: (v) => setLocal(() {
              method.text = v ?? '';
              final o = options.where((x) => (x['code'] ?? x['label']) == v).firstOrNull;
              if (o != null) cost.text = _num0(o['cost']);
            }),
          )
        else
          TextField(controller: method, decoration: const InputDecoration(labelText: 'Shipping method')),
        NumField(controller: cost, label: 'Shipping cost', prefix: '£ '),
        RabsDropdown<String>(
          label: 'Shipping status',
          value: status,
          items: [for (final s in statuses) DropdownMenuItem(value: s, child: Text(humanStatus(s)))],
          onChanged: (v) => setLocal(() => status = v ?? status),
        ),
        TextField(controller: carrier, decoration: const InputDecoration(labelText: 'Carrier')),
        TextField(controller: tracking, decoration: const InputDecoration(labelText: 'Tracking number')),
        TextField(controller: address, maxLines: 2, decoration: const InputDecoration(labelText: 'Delivery address')),
        TextField(controller: notes, maxLines: 2, decoration: const InputDecoration(labelText: 'Notes')),
        if (error != null) ErrorBanner(error!),
        FilledButton(
          onPressed: busy
              ? null
              : () async {
                  setLocal(() {
                    busy = true;
                    error = null;
                  });
                  try {
                    await ref.read(rabsRepoProvider).saveShipping(widget.jobId, {
                      'shippingMethod': method.text.trim(),
                      'shippingCost': parseNum(cost.text) ?? 0,
                      'shippingStatus': status,
                      'shippingCarrier': carrier.text.trim(),
                      'shippingTrackingNumber': tracking.text.trim(),
                      'shippingAddress': address.text.trim(),
                      'shippingNotes': notes.text.trim(),
                    });
                    if (ctx.mounted) Navigator.pop(ctx, true);
                  } catch (e) {
                    setLocal(() {
                      busy = false;
                      error = apiErrorMessage(e);
                    });
                  }
                },
          child: busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white)) : const Text('Save shipping'),
        ),
      ]),
    );
    if (saved == true) {
      await _load();
      _snack('Shipping saved');
    }
  }

  String _num0(Object? v) {
    final n = parseNum(v);
    return n == null || n == 0 ? '' : n.toStringAsFixed(2);
  }

  // ---- Build -------------------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authProvider).user;
    if (_error != null) {
      return Scaffold(appBar: AppBar(title: const Text('Job')), body: Padding(padding: const EdgeInsets.all(16), child: ErrorBanner(_error!, onRetry: _load)));
    }
    if (_agg == null) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }

    final job = asMap(_agg!['job']);
    final customer = asMap(_agg!['customer']);
    final status = asMap(_agg!['status']);
    final progress = asMap(_agg!['progress']);
    final next = _agg!['nextAction'] as Map?;
    final money = _agg!['money'] as Map?;
    final steps = ((progress['steps'] as List?) ?? []).map((e) => nz(e is Map ? (e['label'] ?? e['name']) : e, '')).where((s) => s.isNotEmpty).toList();
    final idx = (progress['index'] as num?)?.toInt() ?? 0;
    final nextCode = next == null ? null : '${next['code']}';
    final cap = nextCode == null ? null : _actionCap[nextCode] ?? 'customers';
    final canNext = next != null && (user?.can(cap!) ?? false);
    final site = nz(_agg!['siteAddress'] ?? customer['addressLine1'], '');
    final phone = nz(customer['phone'], '');
    final materials = (_agg!['materials'] as List?) ?? [];
    final bookings = (_agg!['bookings'] as List?) ?? [];
    final timeline = (_agg!['timeline'] as List?) ?? [];
    final appointments = ((_agg!['appointments'] as List?) ?? []).whereType<Map>().toList();
    final rooms = ((_agg!['measurement'] as Map?)?['rooms'] as List?) ?? [];
    final canPrice = money != null;
    final canSchedule = user?.can('bookings') == true;
    final canAppt = user?.can('appointments') == true || user?.can('measure') == true;

    final header = <Widget>[
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(nz(customer['name'], 'Customer'), style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 22, color: RabsTheme.ink)),
                if (site.isNotEmpty) Text(site, style: TextStyle(color: Colors.grey.shade700, height: 1.3)),
              ],
            ),
          ),
          const SizedBox(width: 8),
          StatusChip.fromStatus(status, fallbackLabel: job['status']?.toString()),
        ],
      ),
      Wrap(
        spacing: 4,
        children: [
          if (phone.isNotEmpty) TextButton.icon(onPressed: () => launchPhone(phone), icon: const Icon(Icons.phone), label: const Text('Call customer')),
          if (site.isNotEmpty) TextButton.icon(onPressed: () => launchMaps(site), icon: const Icon(Icons.map), label: const Text('Directions')),
          if (user?.can('customers') == true && customer['id'] != null)
            TextButton.icon(
              onPressed: () => context.push('/staff/new?customerId=${customer['id']}'),
              icon: const Icon(Icons.add_circle_outline),
              label: const Text('New enquiry'),
            ),
        ],
      ),
      if (steps.isNotEmpty) ...[
        ProgressBar(steps: steps, index: idx),
        Text('Job progress — completed steps stay highlighted', style: TextStyle(fontSize: 12, color: Colors.grey.shade600)),
      ],
      if (canNext)
        NextActionButton(label: nz(next['label'], 'Continue'), hint: nextActionHint(nextCode), onPressed: _runNext, busy: _busy)
      else if (next != null)
        GuideBanner(
          title: 'Waiting on another role',
          body: 'Next step is “${nz(next['label'])}”, but your login cannot do that action. Ask office staff or switch account.',
          icon: Icons.lock_outline,
        ),
    ];

    final left = <Widget>[
      _visitCard(appointments, job, canAppt),
      _workCard(bookings, canSchedule),
      if (materials.isNotEmpty) _materialsCard(materials, job, user),
      if (timeline.isNotEmpty) _historyCard(timeline),
    ];

    final right = <Widget>[
      _areaCard(job, rooms),
      if (canPrice) _moneyCard(money, job, user),
      _documentsCard(user, canPrice),
      if (user?.can('quotes') == true || nz(job['shippingMethod'], '').isNotEmpty) _shippingCard(job, user),
      if (_agg!['mediaStatus'] is Map || job['mediaStatus'] is Map) _mediaCard(),
      _moreActions(user),
    ];

    return Scaffold(
      appBar: AppBar(
        title: Text(nz(job['jobNumber'], 'Job')),
        actions: [IconButton(tooltip: 'Refresh job', icon: const Icon(Icons.refresh), onPressed: _busy ? null : _load)],
      ),
      body: PageBody(
        onRefresh: _load,
        maxWidth: 1200,
        padding: EdgeInsets.fromLTRB(MediaQuery.sizeOf(context).width >= 720 ? 28 : 16, 12, MediaQuery.sizeOf(context).width >= 720 ? 28 : 16, 40),
        children: [
          for (var i = 0; i < header.length; i++) ...[if (i > 0) const SizedBox(height: 10), header[i]],
          const SizedBox(height: 16),
          TwoColumn(left: left, right: right, gap: 16, leftFlex: 11, rightFlex: 9),
        ],
      ),
    );
  }

  // ---- Cards ---------------------------------------------------------------------------------

  Widget _areaCard(Map job, List rooms) {
    var sqm = parseNum(job['totalAreaM2'] ?? job['sqm']);
    var sqyd = parseNum(job['totalAreaSqyd'] ?? job['sqyd']);
    if (sqm == null && sqyd == null && rooms.isNotEmpty) {
      final t = totalAreas(rooms);
      sqm = t.sqm;
      sqyd = t.sqyd;
    }
    final roomCount = (parseNum(job['roomCount']) ?? rooms.length).round();
    return SectionCard(
      title: 'Area',
      subtitle: 'Square metres and square yards, always shown together',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Expanded(child: Text('Lead with', style: TextStyle(fontWeight: FontWeight.w700))),
              AreaUnitToggle(
                compact: true,
                onChanged: (u) {
                  // Remember the job's display unit on the server (best effort).
                  ref.read(dioProvider).rabsPatch('/jobs/${widget.jobId}', data: {'areaUnit': u == AreaUnit.sqyd ? 'sqyd' : 'm2'}).catchError((_) => null);
                },
              ),
            ],
          ),
          const SizedBox(height: 12),
          if (sqm == null && sqyd == null)
            Text('No rooms measured yet.', style: TextStyle(color: Colors.grey.shade700))
          else ...[
            AreaBoth(sqm: sqm, sqyd: sqyd, big: true),
            Text('$roomCount room${roomCount == 1 ? '' : 's'}', style: TextStyle(color: Colors.grey.shade700)),
          ],
          if (rooms.isNotEmpty) ...[
            const Divider(height: 22),
            for (final r in rooms.whereType<Map>())
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 3),
                child: Row(
                  children: [
                    Expanded(child: Text(nz(r['name'], 'Room'), style: const TextStyle(fontWeight: FontWeight.w600))),
                    Text(fmtBothAreas(sqm: areasOf(r).sqm, sqyd: areasOf(r).sqyd), style: TextStyle(color: Colors.grey.shade800, fontSize: 13)),
                  ],
                ),
              ),
          ],
        ],
      ),
    );
  }

  Widget _visitCard(List<Map> appointments, Map job, bool canAct) {
    final active = appointments.where((a) => a['status'] != 'cancelled').toList();
    final appt = active.firstWhere((a) => a['status'] == 'booked', orElse: () => active.isNotEmpty ? active.first : <String, dynamic>{});
    final has = appt.isNotEmpty;
    return SectionCard(
      title: 'Site visit',
      subtitle: 'Measurement visit — tap each step as the team progresses',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (has)
            Container(
              margin: const EdgeInsets.only(bottom: 14),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: RabsTheme.brand.withValues(alpha: 0.06), borderRadius: BorderRadius.circular(12)),
              child: Row(
                children: [
                  const Icon(Icons.event, color: RabsTheme.brandDark),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(fmtDateTime(appt['scheduledAt']), style: const TextStyle(fontWeight: FontWeight.w800)),
                        Text(
                          joinClean([_slotLabel(appt), humanStatus(appt['purpose']), nz(appt['staffName'], 'Unassigned')]),
                          style: TextStyle(color: Colors.grey.shade800, fontSize: 13),
                        ),
                        if (nz(appt['customerNotes'], '').isNotEmpty) Text('Customer: ${nz(appt['customerNotes'])}', style: TextStyle(color: Colors.grey.shade700, fontSize: 12.5)),
                      ],
                    ),
                  ),
                ],
              ),
            )
          else
            Padding(padding: const EdgeInsets.only(bottom: 10), child: Text('No appointment booked yet.', style: TextStyle(color: Colors.grey.shade700))),
          if (has)
            VisitLifecycle(
              appointment: appt,
              job: job,
              busy: _busy,
              canAct: canAct,
              onStage: (s) => _stage(s, appt),
              onViewDone: (s, when) => _viewCheckpoint(s, when, appt, job),
            ),
          if (canAct) ...[
            const SizedBox(height: 4),
            OutlinedButton.icon(
              onPressed: _busy ? null : _bookAppointment,
              icon: const Icon(Icons.edit_calendar),
              label: Text(has ? 'Book another appointment' : 'Book appointment'),
            ),
          ],
        ],
      ),
    );
  }

  String _slotLabel(Map a) {
    final s = nz(a['preferredSlot'] ?? a['slot'], '');
    return s.isEmpty ? '' : humanStatus(s.replaceAll('-', '_'));
  }

  Widget _workCard(List bookings, bool canSchedule) {
    final job = asMap(_agg?['job']);
    final requiresFitting = job['requiresFitting'] != false;
    final requiresDelivery = job['requiresDelivery'] == true;
    final hasFit = bookings.whereType<Map>().any((b) => b['type'] == 'fitting' && b['status'] != 'cancelled');
    final hasDel = bookings.whereType<Map>().any((b) => b['type'] == 'delivery' && b['status'] != 'cancelled');
    return SectionCard(
      title: 'Fitting & delivery',
      subtitle: 'Scheduled visits with start, finish and who is going',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (bookings.isEmpty) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text('Nothing scheduled yet.', style: TextStyle(color: Colors.grey.shade700))),
          for (final b in bookings.whereType<Map>()) _bookingTile(b),
          if (canSchedule) ...[
            const SizedBox(height: 4),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (requiresFitting || !hasFit)
                  OutlinedButton.icon(onPressed: _busy ? null : () => _bookWork('fitting'), icon: const Icon(Icons.handyman_outlined), label: Text(hasFit ? 'Schedule another fitting' : 'Schedule fitting')),
                if (requiresDelivery || hasDel)
                  OutlinedButton.icon(onPressed: _busy ? null : () => _bookWork('delivery'), icon: const Icon(Icons.local_shipping_outlined), label: Text(hasDel ? 'Schedule another delivery' : 'Schedule delivery')),
              ],
            ),
          ],
        ],
      ),
    );
  }

  Widget _bookingTile(Map b) {
    final st = '${b['status']}';
    final active = st != 'complete' && st != 'cancelled';
    final dur = parseNum(b['estimatedDurationHours']);
    final timeRange = nz(b['startTime'], '').isEmpty ? '' : '${nz(b['startTime'])}${nz(b['endTime'], '').isEmpty ? '' : '–${nz(b['endTime'])}'}';
    final color = switch (st) { 'complete' => const Color(0xFF16A34A), 'in_progress' => const Color(0xFFF59E0B), 'cancelled' => Colors.grey, _ => const Color(0xFF4F46E5) };
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(border: Border.all(color: color.withValues(alpha: 0.4)), borderRadius: BorderRadius.circular(12), color: color.withValues(alpha: 0.05)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(b['type'] == 'delivery' ? Icons.local_shipping_outlined : Icons.handyman_outlined, color: color),
              const SizedBox(width: 8),
              Expanded(child: Text(humanStatus(b['type']), style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15))),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(999)),
                child: Text(humanStatus(st), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 12)),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(joinClean([fmtDate(b['scheduledDate']), nz(b['slot'], ''), timeRange]), style: const TextStyle(fontWeight: FontWeight.w700)),
          Text(joinClean([nz(b['staffName'], 'Unassigned'), dur == null ? null : '${fmtNum(dur, dp: 1)} hrs']), style: TextStyle(color: Colors.grey.shade800, fontSize: 13)),
          if (nz(b['customerAvailability'], '').isNotEmpty) Text('Customer available: ${nz(b['customerAvailability'])}', style: TextStyle(color: Colors.grey.shade700, fontSize: 12.5)),
          if (b['startedAt'] != null) Text('Started ${fmtDateTime(b['startedAt'])}', style: TextStyle(color: Colors.grey.shade700, fontSize: 12.5)),
          if (b['completedAt'] != null) Text('Completed ${fmtDateTime(b['completedAt'])}', style: const TextStyle(color: Color(0xFF166534), fontSize: 12.5, fontWeight: FontWeight.w700)),
          if (active) ...[
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: () => context.push('/staff/jobs/${widget.jobId}/work/${b['id']}'),
              icon: const Icon(Icons.checklist),
              label: Text('Open ${humanStatus(b['type']).toLowerCase()} checklist'),
            ),
          ],
        ],
      ),
    );
  }

  Widget _moneyCard(Map? money, Map job, AuthUser? user) {
    final total = parseNum(money?['total']) ?? 0;
    final deposit = parseNum(money?['depositRequired']) ?? 0;
    final paid = parseNum(money?['paid']) ?? 0;
    final canEdit = user?.can('quotes') == true || user?.can('payments') == true;
    final quote = asMap(asMap(_agg?['currentQuote'])['quote']);
    final editable = canEdit && (quote['id'] != null || job['convertedAt'] != null) && job['closedAt'] == null;
    return SectionCard(
      title: 'Money',
      subtitle: 'Customer-facing totals — no catalogue costs here',
      child: Column(
        children: [
          _kv('Quote / job total', gbp.format(total)),
          _kv('Paid so far', gbp.format(paid)),
          _kv('Balance due', gbp.format(parseNum(money?['balance']) ?? 0)),
          const SizedBox(height: 10),
          DepositSummary(
            total: total,
            deposit: deposit,
            paid: paid,
            percent: parseNum(job['depositPercent'] ?? quote['depositPercent']),
            onEdit: editable ? _editDeposit : null,
          ),
        ],
      ),
    );
  }

  Widget _documentsCard(AuthUser? user, bool canPrice) {
    final quote = asMap(asMap(_agg?['currentQuote'])['quote']);
    final inv = asMap(_agg?['invoice']);
    final hasQuote = quote['id'] != null;
    final hasInvoice = inv.isNotEmpty;
    final canSend = user?.can('quotes') == true || user?.can('invoices') == true;
    if (!canPrice) return const SizedBox.shrink();
    return SectionCard(
      title: 'Documents',
      subtitle: 'Preview with your letterhead, then print or send',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _docRow(
            icon: Icons.request_quote_outlined,
            title: hasQuote ? 'Quotation ${nz(quote['quoteNumber'], '')}' : 'Quotation',
            sub: hasQuote ? humanStatus(quote['status']) : 'Not created yet',
            onPreview: hasQuote ? () => _previewQuote(invoice: false) : null,
            onShare: hasQuote && canSend ? () => _share(invoice: false) : null,
            onOpen: user?.can('quotes') == true ? () => context.push('/staff/jobs/${widget.jobId}/quote') : null,
          ),
          const Divider(height: 22),
          _docRow(
            icon: Icons.receipt_long_outlined,
            title: hasInvoice ? 'Invoice ${nz(inv['invoiceNumber'], '')}' : 'Invoice',
            sub: hasInvoice ? humanStatus(inv['status']) : 'Not generated yet',
            onPreview: hasInvoice ? () => _previewQuote(invoice: true) : null,
            onShare: hasInvoice && canSend ? () => _share(invoice: true) : null,
            onOpen: !hasInvoice && user?.can('invoices') == true ? _generateInvoice : null,
            openLabel: 'Generate',
          ),
        ],
      ),
    );
  }

  Widget _docRow({required IconData icon, required String title, required String sub, VoidCallback? onPreview, VoidCallback? onShare, VoidCallback? onOpen, String openLabel = 'Open'}) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(children: [
          Icon(icon, color: RabsTheme.brandDark),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: const TextStyle(fontWeight: FontWeight.w800)),
              Text(sub, style: TextStyle(color: Colors.grey.shade700, fontSize: 13)),
            ]),
          ),
        ]),
        const SizedBox(height: 8),
        Wrap(spacing: 8, runSpacing: 8, children: [
          if (onOpen != null) OutlinedButton(onPressed: _busy ? null : onOpen, child: Text(openLabel)),
          if (onPreview != null) OutlinedButton.icon(onPressed: onPreview, icon: const Icon(Icons.visibility_outlined, size: 18), label: const Text('Preview')),
          if (onShare != null) FilledButton.icon(style: FilledButton.styleFrom(minimumSize: const Size(64, 46)), onPressed: _busy ? null : onShare, icon: const Icon(Icons.send_outlined, size: 18), label: const Text('Print / send')),
        ]),
      ],
    );
  }

  Future<void> _generateInvoice() async {
    final ok = await confirmAction(
      context,
      title: 'Generate invoice?',
      body: 'Creates the invoice from the accepted quote and approved variations.',
      confirmLabel: 'Generate',
    );
    if (!ok) return;
    await _act(() => ref.read(dioProvider).rabsPost('/jobs/${widget.jobId}/invoice'), 'Invoice generated');
  }

  Widget _shippingCard(Map job, AuthUser? user) {
    final method = nz(job['shippingMethod'], '');
    final statusV = nz(job['shippingStatus'], '');
    final has = method.isNotEmpty || statusV.isNotEmpty;
    return SectionCard(
      title: 'Shipping',
      subtitle: 'What the customer sees under their order',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (!has) Text('No shipping set up on this job.', style: TextStyle(color: Colors.grey.shade700)),
          if (has) ...[
            _kv('Method', nz(method, '—')),
            _kv('Status', statusV.isEmpty ? '—' : humanStatus(statusV)),
            _kv('Cost', gbp.format(parseNum(job['shippingCost']) ?? 0)),
            if (nz(job['shippingCarrier'], '').isNotEmpty) _kv('Carrier', nz(job['shippingCarrier'])),
            if (nz(job['shippingTrackingNumber'], '').isNotEmpty) _kv('Tracking', nz(job['shippingTrackingNumber'])),
          ],
          if (user?.can('quotes') == true || user?.can('bookings') == true) ...[
            const SizedBox(height: 8),
            OutlinedButton.icon(onPressed: _busy ? null : _editShipping, icon: const Icon(Icons.local_shipping_outlined), label: Text(has ? 'Edit shipping' : 'Add shipping')),
          ],
        ],
      ),
    );
  }

  Widget _mediaCard() {
    final raw = asMap(_agg!['mediaStatus'] ?? asMap(_agg!['job'])['mediaStatus']);
    final rules = MediaRules.from(raw);
    final rows = <MapEntry<String, MediaStage>>[
      for (final e in rules.stages.entries)
        if (e.value.required && e.value.minCount > 0) e,
    ];
    if (rows.isEmpty) return const SizedBox.shrink();
    String label(String k) => humanStatus(k.replaceAll('_', ' ')).replaceAll('Fitting Before', 'Fitting — before photos').replaceAll('Fitting After', 'Fitting — after photos').replaceAll('Delivery Before', 'Delivery — before photos').replaceAll('Delivery After', 'Delivery — after photos').replaceAll('Measurement', 'Measurement photos').replaceAll('Job Close', 'Before closing the job');
    final done = rows.where((e) => e.value.met).length;
    return SectionCard(
      title: 'Photos required',
      subtitle: '$done of ${rows.length} requirements complete',
      child: Column(
        children: [
          for (final e in rows)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(
                children: [
                  Icon(e.value.met ? Icons.check_circle : Icons.radio_button_unchecked, color: e.value.met ? const Color(0xFF16A34A) : RabsTheme.brand, size: 20),
                  const SizedBox(width: 8),
                  Expanded(child: Text(label(e.key), style: const TextStyle(fontWeight: FontWeight.w600))),
                  Text('${e.value.actual}/${e.value.minCount}', style: const TextStyle(fontWeight: FontWeight.w800)),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _materialsCard(List materials, Map job, AuthUser? user) {
    return SectionCard(
      title: 'Materials',
      subtitle: materialsStatusLabel(job['materialsStatus']),
      child: Column(
        children: [
          for (final m in materials)
            ListTile(
              contentPadding: EdgeInsets.zero,
              dense: true,
              title: Text(nz((m as Map)['description'] ?? m['product']?['name'], 'Material line'), style: const TextStyle(fontWeight: FontWeight.w600)),
              subtitle: Text(joinClean(['Need ${nz(m['qtyRequired'] ?? m['qty'], '?')}', 'Reserved ${nz(m['qtyReserved'], '0')}', materialsStatusLabel(m['status'])])),
              trailing: user?.can('materials') == true && m['status'] == 'to_order'
                  ? TextButton(
                      onPressed: _busy
                          ? null
                          : () async {
                              final ok = await confirmAction(
                                context,
                                title: 'Mark as ordered?',
                                body: 'Confirm purchasing has ordered: ${nz(m['description'], 'this item')}.',
                                confirmLabel: 'Yes, ordered',
                              );
                              if (!ok) return;
                              await _act(() => ref.read(dioProvider).rabsPost('/materials/${m['id']}/status', data: {'status': 'ordered'}), 'Marked ordered');
                            },
                      child: const Text('Ordered'),
                    )
                  : null,
            ),
        ],
      ),
    );
  }

  Widget _historyCard(List timeline) {
    return SectionCard(
      title: 'History',
      subtitle: 'What has already happened on this job',
      child: Column(
        children: [
          for (final t in timeline.take(15))
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    margin: const EdgeInsets.only(top: 5, right: 12),
                    width: 10,
                    height: 10,
                    decoration: BoxDecoration(shape: BoxShape.circle, color: StatusColors.timelineColor((t as Map)['event']?.toString())),
                  ),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(nz(t['message'] ?? t['summary'], humanStatus(t['event'])), style: const TextStyle(fontSize: 13.5)),
                        Text(joinClean([fmtDateTime(t['createdAt']), t['userName']]), style: TextStyle(fontSize: 12, color: Colors.grey.shade600)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _moreActions(AuthUser? user) {
    return SectionCard(
      title: 'More actions',
      child: Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          if (user?.can('measure') == true)
            OutlinedButton.icon(onPressed: () => context.push('/staff/jobs/${widget.jobId}/measure'), icon: const Icon(Icons.straighten), label: const Text('Rooms & measure')),
          if (user?.can('quotes') == true)
            OutlinedButton.icon(onPressed: () => context.push('/staff/jobs/${widget.jobId}/quote'), icon: const Icon(Icons.request_quote), label: const Text('Quotation')),
          if (user?.can('invoices') == true && asMap(_agg?['invoice']).isNotEmpty)
            OutlinedButton.icon(onPressed: _busy ? null : _generateInvoice, icon: const Icon(Icons.refresh), label: const Text('Refresh invoice')),
          if (user?.can('bookings') == true)
            OutlinedButton.icon(
              onPressed: _busy
                  ? null
                  : () async {
                      final note = TextEditingController();
                      final ok = await showRabsDialog<bool>(
                        context,
                        title: 'Raise an issue?',
                        subtitle: 'Pauses the normal next step until someone resolves the snag.',
                        builder: (c) => FormStack(children: [TextField(controller: note, maxLines: 2, decoration: const InputDecoration(labelText: 'What is the problem?'))]),
                        actions: (c) => [
                          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
                          FilledButton(style: FilledButton.styleFrom(backgroundColor: const Color(0xFFB91C1C)), onPressed: () => Navigator.pop(c, true), child: const Text('Raise issue')),
                        ],
                      );
                      if (ok != true) return;
                      final text = note.text.trim().length >= 3 ? note.text.trim() : 'Issue raised from mobile';
                      await _act(() => ref.read(dioProvider).rabsPost('/jobs/${widget.jobId}/issue', data: {'note': text}), 'Issue raised — resolve when fixed');
                    },
              icon: const Icon(Icons.report_problem_outlined),
              label: const Text('Raise issue'),
            ),
        ],
      ),
    );
  }

  Widget _kv(String k, String v) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(
          children: [
            Expanded(child: Text(k, style: TextStyle(color: Colors.grey.shade700))),
            Flexible(child: Text(v, textAlign: TextAlign.right, style: const TextStyle(fontWeight: FontWeight.w700))),
          ],
        ),
      );
}
