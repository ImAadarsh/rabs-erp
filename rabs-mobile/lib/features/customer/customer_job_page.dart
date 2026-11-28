import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api_client.dart';
import '../../core/rabs_repo.dart';
import '../../core/theme.dart';
import '../../core/units.dart';
import '../../shared/forms.dart';
import '../../shared/responsive.dart';
import '../../shared/slot_picker.dart';
import '../../shared/widgets.dart';
import 'customer_order_page.dart';

class CustomerJobPage extends ConsumerStatefulWidget {
  const CustomerJobPage({super.key, required this.jobId});
  final String jobId;

  @override
  ConsumerState<CustomerJobPage> createState() => _CustomerJobPageState();
}

class _CustomerJobPageState extends ConsumerState<CustomerJobPage> {
  Map<String, dynamic>? _job;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final j = await ref.read(dioProvider).portalGet('/jobs/${widget.jobId}') as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        _job = j;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = apiErrorMessage(e));
    }
  }

  Future<void> _quoteAction(String action) async {
    final qid = _job?['quote']?['id'];
    if (qid == null) return;
    final ok = await confirmAction(
      context,
      title: action == 'accept' ? 'Accept this quotation?' : 'Decline this quotation?',
      body: action == 'accept'
          ? 'This locks the prices and lets RABS move on to deposit and fitting.'
          : 'We will mark the quote as declined. You can still call the office to discuss changes.',
      confirmLabel: action == 'accept' ? 'Yes, accept' : 'Yes, decline',
      destructive: action == 'decline',
    );
    if (!ok) return;
    setState(() => _busy = true);
    try {
      await ref.read(dioProvider).portalPost('/quotes/$qid/$action');
      if (mounted) {
        await showBusySnack(context, action == 'accept' ? 'Quote accepted — thank you' : 'Quote declined');
      }
      await _load();
    } catch (e) {
      if (mounted) await showBusySnack(context, apiErrorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _requestAppointment() async {
    final repo = ref.read(rabsRepoProvider);
    final cfg = await repo.portalSlots();
    if (!mounted) return;
    DateTime? day;
    TimeSlot? slot;
    final notes = TextEditingController();
    String? error;
    var busy = false;
    final ok = await showRabsSheet<bool>(
      context,
      title: 'Book a visit',
      subtitle: 'Choose the day and time that suits you. The office will confirm.',
      fullHeight: true,
      builder: (ctx, setLocal) => FormStack(children: [
        const Text('1. Pick a day', style: TextStyle(fontWeight: FontWeight.w800)),
        DayStrip(selected: day, onChanged: (d) => setLocal(() => day = d), skipSundays: true),
        const Text('2. Pick a time', style: TextStyle(fontWeight: FontWeight.w800)),
        SlotPicker(slots: cfg.slots, selectedId: slot?.id, onChanged: (s) => setLocal(() => slot = s)),
        TextField(controller: notes, maxLines: 2, decoration: const InputDecoration(labelText: 'Anything we should know? (optional)')),
        if (error != null) ErrorBanner(error!),
        FilledButton(
          onPressed: busy
              ? null
              : () async {
                  if (day == null || slot == null) {
                    setLocal(() => error = 'Please choose both a day and a time.');
                    return;
                  }
                  setLocal(() {
                    busy = true;
                    error = null;
                  });
                  try {
                    await repo.portalRequestAppointment(widget.jobId, day: day!, slot: slot!, notes: notes.text);
                    if (ctx.mounted) Navigator.pop(ctx, true);
                  } catch (e) {
                    setLocal(() {
                      busy = false;
                      error = apiErrorMessage(e);
                    });
                  }
                },
          child: busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white)) : const Text('Request this visit'),
        ),
      ]),
    );
    if (ok == true && mounted) {
      await showBusySnack(context, 'Request sent — we will confirm shortly');
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_error != null) {
      return Scaffold(appBar: AppBar(title: const Text('Your job')), body: Padding(padding: const EdgeInsets.all(16), child: ErrorBanner(_error!, onRetry: _load)));
    }
    if (_job == null) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    final j = _job!;
    final status = j['status'] as Map? ?? {};
    final progress = j['progress'] as Map? ?? {};
    final money = j['money'] as Map? ?? {};
    final quote = j['quote'] as Map?;
    final steps = ((progress['steps'] as List?) ?? []).map((e) => nz(e is Map ? (e['label'] ?? e['name']) : e, '')).where((s) => s.isNotEmpty).toList();
    final idx = (progress['index'] as num?)?.toInt() ?? 0;
    final bookings = (j['bookings'] as List?) ?? [];
    final payInfo = nz(j['paymentInstructions'], '');
    final site = nz(j['siteAddress'], '');

    final appts = ((j['appointments'] as List?) ?? []).whereType<Map>().where((a) => a['status'] != 'cancelled').toList();
    final upcoming = appts.isNotEmpty ? appts.first : null;
    final pref = asMap(j['appointmentRequest']);
    final shipStatus = shipField(j, 'shippingStatus')?.toString();
    final showMoney = money.isNotEmpty;

    final left = <Widget>[
      SectionCard(
        title: 'Your visit',
        subtitle: 'Measure appointment',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (upcoming != null)
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: RabsTheme.brand.withValues(alpha: 0.06), borderRadius: BorderRadius.circular(12)),
                child: Row(children: [
                  const Icon(Icons.event_available, color: RabsTheme.brandDark),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(fmtDateTime(upcoming['scheduledAt']), style: const TextStyle(fontWeight: FontWeight.w800)),
                      Text(joinClean([humanStatus(upcoming['slot'] ?? upcoming['preferredSlot']), humanStatus(upcoming['status'])]), style: TextStyle(color: Colors.grey.shade800, fontSize: 13)),
                    ]),
                  ),
                ]),
              )
            else if (pref.isNotEmpty)
              GuideBanner(title: 'Request received', body: 'You asked for ${fmtDate(pref['preferredDay'])}${nz(pref['preferredSlot'], '').isEmpty ? '' : ' (${humanStatus(pref['preferredSlot'])})'}. We will confirm shortly.', icon: Icons.hourglass_top_outlined)
            else
              Text('No visit booked yet. Choose a day and time that suits you.', style: TextStyle(color: Colors.grey.shade700)),
            const SizedBox(height: 10),
            OutlinedButton.icon(onPressed: _busy ? null : _requestAppointment, icon: const Icon(Icons.edit_calendar), label: Text(upcoming != null ? 'Ask to change the visit' : 'Book a visit')),
          ],
        ),
      ),
      if (showMoney)
        SectionCard(
          title: 'Payment',
          subtitle: 'What is owed on this job',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _kv('Total', gbp.format((money['quoteTotal'] as num?)?.toDouble() ?? (money['total'] as num?)?.toDouble() ?? 0)),
              _kv('Paid', gbp.format((money['paid'] as num?)?.toDouble() ?? 0)),
              _kv('Balance due', gbp.format((money['balance'] as num?)?.toDouble() ?? 0)),
              if (money['depositOutstanding'] != null && (money['depositOutstanding'] as num) > 0.005) _kv('Deposit due', gbp.format((money['depositOutstanding'] as num).toDouble())),
              if (payInfo.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(payInfo, style: TextStyle(color: Colors.grey.shade800, fontSize: 13, height: 1.35)),
              ],
            ],
          ),
        ),
    ];

    final right = <Widget>[
      if (quote != null)
        SectionCard(
          title: 'Quotation ${nz(quote['quoteNumber'])}',
          subtitle: humanStatus(quote['status']),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(gbp.format((quote['total'] as num?)?.toDouble() ?? 0), style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 24, color: RabsTheme.brandDark)),
              if (parseNum(quote['depositRequired']) != null && (parseNum(quote['depositRequired']) ?? 0) > 0)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text('Deposit ${gbp.format(parseNum(quote['depositRequired']))} · balance ${gbp.format((parseNum(quote['total']) ?? 0) - (parseNum(quote['depositRequired']) ?? 0))}', style: TextStyle(color: Colors.grey.shade800)),
                ),
              if (quote['status'] == 'sent') ...[
                const SizedBox(height: 12),
                const GuideBanner(title: 'Your decision', body: 'Accept locks this price. Decline lets the office revise with you.', icon: Icons.handshake_outlined),
                const SizedBox(height: 12),
                FilledButton(onPressed: _busy ? null : () => _quoteAction('accept'), style: FilledButton.styleFrom(backgroundColor: const Color(0xFF16A34A)), child: const Text('Accept quote')),
                const SizedBox(height: 8),
                OutlinedButton(onPressed: _busy ? null : () => _quoteAction('decline'), child: const Text('Decline')),
              ],
            ],
          ),
        ),
      if (shipStatus != null)
        SectionCard(
          title: 'Delivery',
          subtitle: 'Shipping for this order',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(children: [
                shippingChip(j),
                const SizedBox(width: 8),
                Expanded(child: Text(joinClean([nz(shipField(j, 'shippingMethod'), ''), nz(shipField(j, 'shippingTrackingNumber'), '')]), style: TextStyle(color: Colors.grey.shade800))),
              ]),
              const SizedBox(height: 10),
              OutlinedButton.icon(onPressed: () => context.push('/customer/orders/${widget.jobId}'), icon: const Icon(Icons.local_shipping_outlined), label: const Text('Track & change delivery')),
            ],
          ),
        ),
      if (bookings.isNotEmpty)
        SectionCard(
          title: 'Fitting & delivery visits',
          subtitle: 'Dates and times',
          child: Column(
            children: [
              for (final b in bookings.whereType<Map>())
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(humanStatus(b['type']), style: const TextStyle(fontWeight: FontWeight.w800)),
                  subtitle: Text(joinClean([fmtDate(b['scheduledDate']), b['slot'], nz(b['startTime'], ''), humanStatus(b['status'])])),
                ),
            ],
          ),
        ),
    ];

    return Scaffold(
      appBar: AppBar(title: Text(nz(j['jobNumber'], 'Your job'))),
      body: PageBody(
        onRefresh: _load,
        maxWidth: 1000,
        children: [
          const GuideBanner(
            title: 'Where your job is',
            body: 'The progress bar shows the journey from measure → quote → deposit → fitting → complete. Buttons appear when something needs your decision.',
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(child: Text(humanStatus(status['label'] ?? j['statusLabel'] ?? status['code']), style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 20, color: RabsTheme.ink))),
              StatusChip.fromStatus(status),
            ],
          ),
          if (site.isNotEmpty) Text(site, style: TextStyle(color: Colors.grey.shade700)),
          if (steps.isNotEmpty) ...[const SizedBox(height: 12), ProgressBar(steps: steps, index: idx)],
          const SizedBox(height: 14),
          TwoColumn(left: left, right: right),
        ],
      ),
    );
  }

  Widget _kv(String k, String v) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 4),
        child: Row(children: [Expanded(child: Text(k)), Text(v, style: const TextStyle(fontWeight: FontWeight.w800))]),
      );
}
