import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:signature/signature.dart';

import '../../core/api_client.dart';
import '../../core/meta_provider.dart';
import '../../core/rabs_repo.dart';
import '../../core/theme.dart';
import '../../core/uploads.dart';
import '../../core/units.dart';
import '../../shared/forms.dart';
import '../../shared/photo_actions.dart';
import '../../shared/responsive.dart';
import '../../shared/widgets.dart';

class BookingPage extends ConsumerStatefulWidget {
  const BookingPage({super.key, required this.jobId, required this.bookingId});
  final String jobId;
  final String bookingId;

  @override
  ConsumerState<BookingPage> createState() => _BookingPageState();
}

class _BookingPageState extends ConsumerState<BookingPage> {
  Map<String, dynamic>? _agg;
  Map<String, dynamic>? _meta;
  String? _error;
  String? _busy;
  List<Map<String, dynamic>> _checklist = [];
  final _notes = TextEditingController();
  final _signedName = TextEditingController();
  final _sig = SignatureController(penStrokeWidth: 2.5, penColor: Colors.black);
  bool _init = false;

  // Upload state
  String? _uploadKind;
  int _upDone = 0;
  int _upTotal = 0;
  double _upFraction = 0;

  @override
  void initState() {
    super.initState();
    _load();
    ref.read(rabsMetaProvider.future).then((m) {
      if (mounted) setState(() => _meta = m);
    });
  }

  @override
  void dispose() {
    _notes.dispose();
    _signedName.dispose();
    _sig.dispose();
    super.dispose();
  }

  Map? get _booking {
    final list = (_agg?['bookings'] as List?) ?? [];
    return list.whereType<Map>().where((b) => '${b['id']}' == widget.bookingId).firstOrNull;
  }

  Future<void> _load() async {
    try {
      final dio = ref.read(dioProvider);
      final a = await dio.rabsGet('/jobs/${widget.jobId}') as Map<String, dynamic>;
      final b = ((a['bookings'] as List?) ?? []).whereType<Map>().where((x) => '${x['id']}' == widget.bookingId).firstOrNull;
      if (!mounted) return;
      setState(() {
        _agg = a;
        _error = null;
        if (b != null && !_init) {
          _checklist = ((b['checklist'] as List?) ?? []).map((e) => Map<String, dynamic>.from(e as Map)).toList();
          _notes.text = '${b['completionNotes'] ?? ''}'.replaceAll('null', '');
          _signedName.text = nz(b['signedName'] ?? asMap(a['customer'])['name'], '');
          _init = true;
        }
      });
    } catch (e) {
      if (mounted) setState(() => _error = apiErrorMessage(e));
    }
  }

  void _snack(String m, {bool error = false}) {
    if (!mounted) return;
    showBusySnack(context, m, error: error);
  }

  Future<void> _step(String key, Future<void> Function() fn, [String? okMsg]) async {
    setState(() => _busy = key);
    try {
      await fn();
      if (okMsg != null) _snack(okMsg);
      await _load();
    } catch (e) {
      _snack(apiErrorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<void> _toggle(int i) async {
    final next = [
      for (var j = 0; j < _checklist.length; j++) {..._checklist[j], 'done': j == i ? !(_checklist[j]['done'] == true) : _checklist[j]['done'] == true}
    ];
    setState(() => _checklist = next);
    await _saveChecklist();
  }

  Future<void> _saveChecklist() async {
    try {
      await ref.read(dioProvider).rabsPut('/bookings/${widget.bookingId}/checklist', data: {
        'checklist': _checklist,
        'notes': _notes.text.trim().isEmpty ? null : _notes.text.trim(),
      });
    } catch (e) {
      _snack(apiErrorMessage(e), error: true);
    }
  }

  Future<void> _addPhotos(String kind) async {
    final files = await pickPhotosWithSheet(context);
    if (files.isEmpty || !mounted) return;
    setState(() {
      _busy = 'photo-$kind';
      _uploadKind = kind;
      _upDone = 0;
      _upTotal = files.length;
      _upFraction = 0;
    });
    try {
      final n = await uploadPhotos(
        ref.read(dioProvider),
        '/bookings/${widget.bookingId}/photos',
        files,
        fields: {'kind': kind},
        onProgress: (done, total, fraction) {
          if (mounted) {
            setState(() {
              _upDone = done;
              _upTotal = total;
              _upFraction = fraction;
            });
          }
        },
      );
      _snack('$n ${kind == 'before' ? 'before' : 'after'} photo${n == 1 ? '' : 's'} uploaded');
      await _load();
    } catch (e) {
      _snack(e is UploadException ? e.message : apiErrorMessage(e), error: true);
      await _load(); // some batches may have gone through
    } finally {
      if (mounted) {
        setState(() {
          _busy = null;
          _uploadKind = null;
        });
      }
    }
  }

  Future<String?> _sigDataUrl() async {
    if (_sig.isEmpty) return null;
    final bytes = await _sig.toPngBytes();
    if (bytes == null) return null;
    return 'data:image/png;base64,${base64Encode(bytes)}';
  }

  // ---- Media requirements -------------------------------------------------------------------

  int _count(Map b, String kind) => ((b['photos'] as List?) ?? []).whereType<Map>().where((p) => p['kind'] == kind).length;

  /// Required stages for this booking with live counts from the photos already on the booking.
  List<({String label, String kind, MediaStage stage})> _requirements(Map b) {
    final type = '${b['type']}' == 'delivery' ? 'delivery' : 'fitting';
    final job = {...asMap(_agg?['job']), if (_agg?['mediaStatus'] != null) 'mediaStatus': _agg!['mediaStatus']};
    final rules = ref.read(rabsRepoProvider).mediaRules(job: job, meta: _meta);
    // Sensible default when neither the job nor the settings say anything: 1 "after" photo.
    final hasAny = rules.stages.isNotEmpty;
    final out = <({String label, String kind, MediaStage stage})>[];
    for (final kind in const ['before', 'after']) {
      var st = rules.stage('${type}_$kind');
      if (!hasAny && kind == 'after') st = const MediaStage(required: true, minCount: 1, met: false);
      if (st.required && st.minCount > 0) {
        out.add((label: '${kind == 'before' ? 'Before' : 'After'} photos', kind: kind, stage: st.withActual(_count(b, kind))));
      }
    }
    final completion = rules.stage('completion');
    if (completion.required && completion.minCount > 0) {
      final total = _count(b, 'before') + _count(b, 'after');
      out.add((label: 'Photos of the job', kind: 'any', stage: completion.withActual(total)));
    }
    return out;
  }

  Future<void> _complete() async {
    final b = _booking;
    if (b == null) return;
    final reqs = _requirements(b);
    final blocking = reqs.where((r) => r.stage.blocking).toList();
    if (blocking.isNotEmpty) {
      await showRabsDialog<void>(
        context,
        title: 'Almost there',
        subtitle: 'Please add the required photos before finishing this ${b['type'] == 'delivery' ? 'delivery' : 'fitting'}.',
        builder: (_) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final r in blocking)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Row(children: [
                  const Icon(Icons.photo_camera_outlined, color: RabsTheme.brand, size: 20),
                  const SizedBox(width: 8),
                  Expanded(child: Text('${r.label}: add ${r.stage.missing} more (${r.stage.actual} of ${r.stage.minCount})', style: const TextStyle(fontWeight: FontWeight.w600))),
                ]),
              ),
          ],
        ),
        actions: (c) => [
          FilledButton(
            onPressed: () {
              Navigator.pop(c);
              final first = blocking.first.kind;
              if (first == 'before' || first == 'after') _addPhotos(first);
            },
            child: const Text('Add photos now'),
          ),
        ],
      );
      return;
    }
    if (b['signatureFileId'] == null) {
      if (_sig.isEmpty) {
        _snack('Ask the customer to sign first', error: true);
        return;
      }
      if (_signedName.text.trim().length < 2) {
        _snack('Enter the name of the person signing', error: true);
        return;
      }
    }
    final ok = await confirmAction(
      context,
      title: 'Complete ${b['type'] == 'delivery' ? 'delivery' : 'fitting'}?',
      body: 'This records the finish time and notifies the office. You cannot undo it.',
      confirmLabel: 'Yes, complete',
    );
    if (!ok || !mounted) return;

    if (b['signatureFileId'] == null) {
      final dataUrl = await _sigDataUrl();
      if (dataUrl == null) return;
      await _step('sign', () async {
        await ref.read(dioProvider).rabsPost('/bookings/${widget.bookingId}/signature', data: {'dataUrl': dataUrl, 'signedName': _signedName.text.trim()});
      });
      if (_booking?['signatureFileId'] == null) return;
    }
    var completed = false;
    await _step('complete', () async {
      await ref.read(dioProvider).rabsPost('/bookings/${widget.bookingId}/complete', data: {'notes': _notes.text.trim().isEmpty ? null : _notes.text.trim()});
      completed = true;
    }, '${b['type'] == 'delivery' ? 'Delivery' : 'Fitting'} complete');
    if (completed && mounted) context.pop();
  }

  // ---- Build -------------------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    if (_error != null) {
      return Scaffold(appBar: AppBar(), body: Padding(padding: const EdgeInsets.all(16), child: ErrorBanner(_error!, onRetry: _load)));
    }
    if (_agg == null || _booking == null) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    final b = _booking!;
    // Fitters/drivers get a trimmed customer and job; every read is null-safe.
    final customer = asMap(_agg!['customer']);
    final job = asMap(_agg!['job']);
    final done = b['status'] == 'complete';
    final isDelivery = b['type'] == 'delivery';
    final typeLabel = isDelivery ? 'Delivery' : 'Fitting';
    final doneCount = _checklist.where((c) => c['done'] == true).length;
    final site = nz(_agg!['siteAddress'] ?? b['siteAddress'] ?? customer['addressLine1'], '');
    final phone = nz(customer['phone'], '');
    final workItems = asMapList(_agg!['workItems']);
    final reqs = _requirements(b);
    final reqMet = reqs.where((r) => r.stage.met).length;
    final stHex = switch ('${b['status']}') { 'complete' => '#16A34A', 'in_progress' => '#F59E0B', 'cancelled' => '#6B7280', _ => '#4F46E5' };
    final timeRange = nz(b['startTime'], '').isEmpty ? '' : '${nz(b['startTime'])}${nz(b['endTime'], '').isEmpty ? '' : '–${nz(b['endTime'])}'}';
    final dur = parseNum(b['estimatedDurationHours']);

    final left = <Widget>[
      SectionCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(nz(customer['name'], 'Customer'), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 18)),
            if (site.isNotEmpty) Text(site, style: TextStyle(color: Colors.grey.shade700, height: 1.3)),
            const SizedBox(height: 8),
            Text(joinClean([fmtDate(b['scheduledDate']), nz(b['slot'], ''), timeRange, dur == null ? null : '${fmtNum(dur, dp: 1)} hrs']), style: const TextStyle(fontWeight: FontWeight.w700)),
            if (nz(b['customerAvailability'], '').isNotEmpty)
              Padding(padding: const EdgeInsets.only(top: 4), child: Text('Customer available: ${nz(b['customerAvailability'])}', style: TextStyle(color: Colors.grey.shade700, fontSize: 13))),
            if (b['startedAt'] != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text('Started ${fmtDateTime(b['startedAt'])}', style: TextStyle(color: Colors.grey.shade700, fontSize: 13))),
            if (b['completedAt'] != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text('Completed ${fmtDateTime(b['completedAt'])}', style: const TextStyle(color: Color(0xFF166534), fontWeight: FontWeight.w700, fontSize: 13))),
            if (phone.isNotEmpty || site.isNotEmpty) ...[
              const SizedBox(height: 12),
              Row(
                children: [
                  if (phone.isNotEmpty)
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: () => launchPhone(phone),
                        icon: const Icon(Icons.phone),
                        label: const Text('Call'),
                        style: FilledButton.styleFrom(backgroundColor: const Color(0xFF059669)),
                      ),
                    ),
                  if (phone.isNotEmpty && site.isNotEmpty) const SizedBox(width: 8),
                  if (site.isNotEmpty)
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: () => launchMaps(site),
                        icon: const Icon(Icons.map),
                        label: const Text('Directions'),
                        style: FilledButton.styleFrom(backgroundColor: const Color(0xFF2563EB)),
                      ),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
      if (!done && b['status'] == 'booked')
        FilledButton.icon(
          onPressed: _busy != null
              ? null
              : () async {
                  final ok = await confirmAction(context, title: 'Start $typeLabel?', body: 'Records the start time. The office and customer may be notified that you are on site.', confirmLabel: 'Start now');
                  if (!ok) return;
                  await _step('start', () async {
                    await ref.read(dioProvider).rabsPost('/bookings/${widget.bookingId}/start');
                  }, 'Started');
                },
          icon: const Icon(Icons.play_arrow),
          label: Text(_busy == 'start' ? 'Starting…' : 'Start $typeLabel'),
        ),
      if (workItems.isNotEmpty)
        SectionCard(
          title: 'Work to do',
          subtitle: '${workItems.length} item${workItems.length == 1 ? '' : 's'} — no prices shown',
          child: Column(
            children: [
              for (final w in workItems)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 5),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(nz(w['description'], 'Item'), style: const TextStyle(fontWeight: FontWeight.w700)),
                          if (nz(w['roomName'], '').isNotEmpty) Text(nz(w['roomName']), style: TextStyle(color: Colors.grey.shade700, fontSize: 12.5)),
                        ]),
                      ),
                      Text(joinClean([fmtNum(parseNum(w['qty'])), nz(w['unit'], '')], sep: ' '), style: const TextStyle(fontWeight: FontWeight.w800)),
                    ],
                  ),
                ),
            ],
          ),
        ),
      SectionCard(
        title: 'Checklist ($doneCount/${_checklist.length})',
        child: Column(
          children: [
            if (_checklist.isEmpty) Text('No checklist for this visit.', style: TextStyle(color: Colors.grey.shade700)),
            for (var i = 0; i < _checklist.length; i++)
              CheckboxListTile(
                value: _checklist[i]['done'] == true,
                onChanged: done ? null : (_) => _toggle(i),
                title: Text(nz(_checklist[i]['label'], 'Step ${i + 1}')),
                controlAffinity: ListTileControlAffinity.leading,
                contentPadding: EdgeInsets.zero,
              ),
          ],
        ),
      ),
      SectionCard(
        title: 'Notes',
        child: TextField(
          controller: _notes,
          maxLines: 3,
          enabled: !done,
          decoration: const InputDecoration(labelText: 'Completion notes'),
          onEditingComplete: () {
            FocusScope.of(context).unfocus();
            _saveChecklist();
          },
        ),
      ),
    ];

    final right = <Widget>[
      if (reqs.isNotEmpty) _requirementsCard(reqs, reqMet, done),
      SectionCard(
        title: 'Photos',
        subtitle: 'Before ${_count(b, 'before')} · After ${_count(b, 'after')}',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_uploadKind != null) ...[UploadProgress(done: _upDone, total: _upTotal, fraction: _upFraction), const SizedBox(height: 10)],
            if (!done) ...[
              OutlinedButton.icon(
                onPressed: _busy != null ? null : () => _addPhotos('before'),
                icon: const Icon(Icons.camera_alt_outlined),
                label: Text('Add before photos (${_count(b, 'before')})'),
              ),
              const SizedBox(height: 8),
              OutlinedButton.icon(
                onPressed: _busy != null ? null : () => _addPhotos('after'),
                icon: const Icon(Icons.camera_alt),
                label: Text('Add after photos (${_count(b, 'after')})'),
              ),
            ] else
              Text('Photos are locked now this $typeLabel is complete.', style: TextStyle(color: Colors.grey.shade700)),
          ],
        ),
      ),
      if (!done)
        SectionCard(
          title: 'Customer signature',
          child: b['signatureFileId'] != null
              ? const Row(children: [Icon(Icons.check_circle, color: Color(0xFF16A34A)), SizedBox(width: 8), Text('Signature captured', style: TextStyle(fontWeight: FontWeight.w700))])
              : Column(
                  children: [
                    TextField(controller: _signedName, decoration: const InputDecoration(labelText: 'Signed by')),
                    const SizedBox(height: 12),
                    Container(
                      height: 160,
                      decoration: BoxDecoration(border: Border.all(color: Colors.grey.shade300), borderRadius: BorderRadius.circular(12), color: Colors.white),
                      child: ClipRRect(borderRadius: BorderRadius.circular(12), child: Signature(controller: _sig, backgroundColor: Colors.white)),
                    ),
                    Align(alignment: Alignment.centerRight, child: TextButton(onPressed: _sig.clear, child: const Text('Clear'))),
                  ],
                ),
        ),
      if (!done)
        FilledButton.icon(
          onPressed: _busy != null ? null : _complete,
          style: FilledButton.styleFrom(backgroundColor: RabsTheme.brandDark, minimumSize: const Size(64, 58)),
          icon: _busy == 'complete' || _busy == 'sign' ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white)) : const Icon(Icons.check_circle_outline),
          label: Text(_busy == 'complete' || _busy == 'sign' ? 'Please wait…' : 'Complete $typeLabel'),
        ),
    ];

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(typeLabel.toUpperCase(), style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16)),
            Text(joinClean([fmtDate(b['scheduledDate']), nz(job['jobNumber'], '')]), style: const TextStyle(fontSize: 12)),
          ],
        ),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: Center(child: StatusChip(label: humanStatus(b['status']), colorHex: stHex, textHex: b['status'] == 'in_progress' ? '#111827' : '#FFFFFF')),
          ),
        ],
      ),
      body: PageBody(
        onRefresh: _load,
        maxWidth: 1100,
        children: [TwoColumn(left: left, right: right)],
      ),
    );
  }

  Widget _requirementsCard(List<({String label, String kind, MediaStage stage})> reqs, int met, bool done) {
    final all = met == reqs.length;
    return SectionCard(
      title: all ? 'Photo requirements complete' : 'Photos needed to finish',
      subtitle: '$met of ${reqs.length} requirements met',
      child: Column(
        children: [
          for (final r in reqs)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 5),
              child: Row(
                children: [
                  Icon(r.stage.met ? Icons.check_circle : Icons.radio_button_unchecked, color: r.stage.met ? const Color(0xFF16A34A) : RabsTheme.brand),
                  const SizedBox(width: 10),
                  Expanded(child: Text(r.label, style: const TextStyle(fontWeight: FontWeight.w700))),
                  Text('${r.stage.actual}/${r.stage.minCount}', style: TextStyle(fontWeight: FontWeight.w900, color: r.stage.met ? const Color(0xFF16A34A) : RabsTheme.brandDark)),
                ],
              ),
            ),
          if (!all && !done)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text('You will not be able to complete this visit until these are done.', style: TextStyle(color: Colors.grey.shade700, fontSize: 12.5)),
            ),
        ],
      ),
    );
  }
}
