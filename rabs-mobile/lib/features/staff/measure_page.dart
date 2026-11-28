import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api_client.dart';
import '../../core/auth_state.dart';
import '../../core/meta_provider.dart';
import '../../core/rabs_repo.dart';
import '../../core/theme.dart';
import '../../core/units.dart';
import '../../core/uploads.dart';
import '../../shared/area_widgets.dart';
import '../../shared/forms.dart';
import '../../shared/photo_actions.dart';
import '../../shared/responsive.dart';
import '../../shared/widgets.dart';

class MeasurePage extends ConsumerStatefulWidget {
  const MeasurePage({super.key, required this.jobId});
  final String jobId;

  @override
  ConsumerState<MeasurePage> createState() => _MeasurePageState();
}

class _MeasurePageState extends ConsumerState<MeasurePage> {
  Map<String, dynamic>? _agg;
  String? _error;
  bool _busy = false;
  Map<String, dynamic>? _meta;

  // upload state
  String? _uploadRoom;
  int _upDone = 0;
  int _upTotal = 0;
  double _upFrac = 0;

  @override
  void initState() {
    super.initState();
    _load();
    ref.read(rabsMetaProvider.future).then((m) {
      if (mounted) setState(() => _meta = m);
    }).catchError((_) {});
  }

  /// Required-media stage for measurement photos, with live counts from the rooms on screen.
  MediaStage get _stage {
    final rules = ref.read(rabsRepoProvider).mediaRules(job: _agg, meta: _meta);
    final base = rules.stage('measurement');
    final total = _rooms.fold<int>(0, (n, r) => n + _photoCount(r));
    return base.withActual(total);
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

  Future<void> _ensureMeasurement() async {
    if (_agg?['measurement'] != null) return;
    await ref.read(dioProvider).rabsPost('/jobs/${widget.jobId}/measurement');
    await _load();
  }

  List<Map<String, dynamic>> get _rooms {
    final rooms = ((_agg?['measurement'] as Map?)?['rooms'] as List?) ?? [];
    return rooms.cast<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  int _photoCount(Map r) => ((r['photos'] as List?) ?? []).length;

  void _snack(String m, {bool error = false}) {
    if (!mounted) return;
    showBusySnack(context, m, error: error);
  }

  // ---------------------------------------------------------------------------------------
  // Room editor
  // ---------------------------------------------------------------------------------------

  Future<void> _editRoom({Map<String, dynamic>? existing}) async {
    try {
      await _ensureMeasurement();
    } catch (e) {
      _snack(apiErrorMessage(e), error: true);
      return;
    }
    final mid = _agg?['measurement']?['id'];
    if (mid == null || !mounted) return;

    final meta = await ref.read(rabsMetaProvider.future);
    if (!mounted) return;
    final repo = ref.read(rabsRepoProvider);
    final canPrice = ref.read(authProvider).user?.can('view_prices') ?? false;
    final categories = (await repo.roomCategories(meta: meta)).toList();
    final flooring = metaProducts(meta, kind: 'flooring');
    final catalogue = await repo.accessories(meta: meta);
    if (!mounted) return;

    String name = existing?['categoryName']?.toString() ?? existing?['name']?.toString() ?? (categories.isNotEmpty ? categories.first.name : 'Lounge');
    if (!categories.any((c) => c.name.toLowerCase() == name.toLowerCase())) categories.add(RoomCat(name, id: existing?['roomCategoryId']?.toString()));
    String mode = existing?['unitInput']?.toString() == 'ftin' ? 'ftin' : 'm';
    final wM = TextEditingController(text: _numText(existing?['widthM']));
    final lM = TextEditingController(text: _numText(existing?['lengthM']));
    final wFt = TextEditingController(text: _numText(existing?['widthFt']));
    final wIn = TextEditingController(text: _numText(existing?['widthIn']));
    final lFt = TextEditingController(text: _numText(existing?['lengthFt']));
    final lIn = TextEditingController(text: _numText(existing?['lengthIn']));
    final areaSqm = TextEditingController();
    final areaSqyd = TextEditingController();
    final notes = TextEditingController(text: '${existing?['notes'] ?? ''}');
    final accSearch = TextEditingController();
    var typedSqyd = false;
    String? productId = existing?['productId']?.toString();
    final accQty = <String, double>{
      for (final a in (existing?['accessories'] as List? ?? []))
        if (a is Map && a['productId'] != null) '${a['productId']}': (parseNum(a['qty']) ?? 1)
    };
    final accNames = <String, String>{
      for (final a in catalogue) '${a['id']}': nz(a['name'], 'Accessory'),
      for (final a in (existing?['accessories'] as List? ?? []))
        if (a is Map && a['productId'] != null) '${a['productId']}': nz(a['name'], 'Accessory'),
    };
    final accPrice = <String, num?>{for (final a in catalogue) '${a['id']}': parseNum(a['sellPrice'])};

    double? calcSqm() {
      if (mode == 'area') return parseNum(areaSqm.text);
      if (mode == 'm') {
        final l = parseNum(lM.text);
        final w = parseNum(wM.text);
        return (l != null && w != null) ? l * w : null;
      }
      double? ftin(String ft, String inch) {
        final f = parseNum(ft);
        final i = parseNum(inch) ?? 0;
        if (f == null && i == 0) return null;
        return ((f ?? 0) * 12 + i) * 0.0254;
      }

      final l = ftin(lFt.text, lIn.text);
      final w = ftin(wFt.text, wIn.text);
      return (l != null && w != null) ? l * w : null;
    }

    final saved = await showRabsSheet<bool>(
      context,
      title: existing == null ? 'Add room / area' : 'Edit room / area',
      subtitle: 'Pick the room, enter the size, choose the floor and any accessories.',
      fullHeight: true,
      builder: (ctx, setLocal) {
        final q = accSearch.text.trim().toLowerCase();
        final matches = catalogue
            .where((a) => !accQty.containsKey('${a['id']}'))
            .where((a) => q.isEmpty || '${a['name']} ${a['code']} ${a['category']}'.toLowerCase().contains(q))
            .take(q.isEmpty ? 6 : 12)
            .toList();
        final sqm = calcSqm();
        return FormStack(
          children: [
            // --- Room / area category with "Add category"
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: RabsDropdown<String>(
                    label: 'Room / area',
                    value: name,
                    items: [for (final c in categories) DropdownMenuItem(value: c.name, child: Text(c.name, overflow: TextOverflow.ellipsis))],
                    onChanged: (v) => setLocal(() => name = v ?? name),
                  ),
                ),
                const SizedBox(width: 8),
                SizedBox(
                  height: 56,
                  child: OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(minimumSize: const Size(64, 56), padding: const EdgeInsets.symmetric(horizontal: 12)),
                    onPressed: () async {
                      final added = await _addCategoryDialog(ctx);
                      if (added == null) return;
                      setLocal(() {
                        if (!categories.any((c) => c.name.toLowerCase() == added.name.toLowerCase())) categories.add(added);
                        name = categories.firstWhere((c) => c.name.toLowerCase() == added.name.toLowerCase()).name;
                      });
                    },
                    icon: const Icon(Icons.add),
                    label: const Text('Category'),
                  ),
                ),
              ],
            ),
            // --- Size mode
            SegmentedButton<String>(
              showSelectedIcon: false,
              segments: const [
                ButtonSegment(value: 'm', label: Text('Metres')),
                ButtonSegment(value: 'ftin', label: Text('Feet & in')),
                ButtonSegment(value: 'area', label: Text('Area only')),
              ],
              selected: {mode},
              onSelectionChanged: (s) => setLocal(() => mode = s.first),
            ),
            if (mode == 'm')
              FieldRow(children: [
                NumField(controller: lM, label: 'Length', suffix: 'm', onChanged: (_) => setLocal(() {})),
                NumField(controller: wM, label: 'Width', suffix: 'm', onChanged: (_) => setLocal(() {})),
              ])
            else if (mode == 'ftin') ...[
              FieldRow(children: [
                NumField(controller: lFt, label: 'Length', suffix: 'ft', integer: true, onChanged: (_) => setLocal(() {})),
                NumField(controller: lIn, label: 'Length', suffix: 'in', onChanged: (_) => setLocal(() {})),
              ]),
              FieldRow(children: [
                NumField(controller: wFt, label: 'Width', suffix: 'ft', integer: true, onChanged: (_) => setLocal(() {})),
                NumField(controller: wIn, label: 'Width', suffix: 'in', onChanged: (_) => setLocal(() {})),
              ]),
            ] else
              AreaEntry(sqm: areaSqm, sqyd: areaSqyd, onChanged: (u) => setLocal(() => typedSqyd = u == AreaUnit.sqyd)),
            // --- Live area in both units
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: RabsTheme.gold.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(12)),
              child: Row(
                children: [
                  const Icon(Icons.square_foot, color: RabsTheme.brandDark),
                  const SizedBox(width: 10),
                  Expanded(
                    child: sqm == null || sqm <= 0
                        ? Text('Enter the size to see the area in m² and square yards.', style: TextStyle(color: Colors.grey.shade800))
                        : Text(fmtBothAreas(sqm: sqm), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                  ),
                ],
              ),
            ),
            // --- Floor product
            RabsDropdown<String>(
              label: 'Floor product *',
              value: productId,
              items: [
                for (final p in flooring)
                  DropdownMenuItem(
                    value: '${p['id']}',
                    child: Text(
                      canPrice && p['sellPrice'] != null ? '${p['name']} · £${p['sellPrice']}' : nz(p['name'], 'Product'),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
              ],
              onChanged: (v) => setLocal(() => productId = v),
              helper: flooring.isEmpty ? 'No flooring products yet — ask the office to add some in the catalogue.' : null,
            ),
            // --- Accessories (dynamic, searchable, custom)
            Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Accessories', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                const SizedBox(height: 4),
                Text('Search the catalogue, tap + to add, or create a custom accessory.', style: TextStyle(color: Colors.grey.shade700, fontSize: 12.5)),
                const SizedBox(height: 14),
                if (accQty.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Column(
                      children: [
                        for (final e in accQty.entries)
                          Container(
                            margin: const EdgeInsets.only(bottom: 6),
                            padding: const EdgeInsets.fromLTRB(12, 6, 6, 6),
                            decoration: BoxDecoration(color: RabsTheme.brand.withValues(alpha: 0.06), borderRadius: BorderRadius.circular(12)),
                            child: Row(
                              children: [
                                Expanded(child: Text(accNames[e.key] ?? 'Accessory', style: const TextStyle(fontWeight: FontWeight.w700))),
                                QtyStepper(compact: true, value: e.value, min: 1, onChanged: (v) => setLocal(() => accQty[e.key] = v)),
                                IconButton(
                                  tooltip: 'Remove',
                                  onPressed: () => setLocal(() => accQty.remove(e.key)),
                                  icon: const Icon(Icons.close, size: 20),
                                ),
                              ],
                            ),
                          ),
                      ],
                    ),
                  ),
                TextField(
                  controller: accSearch,
                  onChanged: (_) => setLocal(() {}),
                  decoration: InputDecoration(
                    labelText: 'Search accessories',
                    prefixIcon: const Icon(Icons.search),
                    suffixIcon: accSearch.text.isEmpty
                        ? null
                        : IconButton(onPressed: () => setLocal(accSearch.clear), icon: const Icon(Icons.clear)),
                  ),
                ),
                const SizedBox(height: 8),
                if (matches.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Text(q.isEmpty ? 'All catalogue accessories are already added.' : 'No accessory matches “${accSearch.text.trim()}”.',
                        style: TextStyle(color: Colors.grey.shade700)),
                  ),
                for (final a in matches)
                  ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    title: Text(nz(a['name'], 'Accessory'), style: const TextStyle(fontWeight: FontWeight.w600)),
                    subtitle: Text(joinClean([a['category'], canPrice && a['sellPrice'] != null ? '£${a['sellPrice']}' : null])),
                    trailing: const Icon(Icons.add_circle_outline, color: RabsTheme.brand),
                    onTap: () => setLocal(() => accQty['${a['id']}'] = 1),
                  ),
                const SizedBox(height: 4),
                OutlinedButton.icon(
                  onPressed: () async {
                    final created = await _customAccessoryDialog(ctx, repo, canPrice, initialName: accSearch.text.trim());
                    if (created == null) return;
                    final id = '${created['id']}';
                    setLocal(() {
                      catalogue.add(created);
                      accNames[id] = nz(created['name'], 'Accessory');
                      accPrice[id] = parseNum(created['sellPrice']);
                      accQty[id] = 1;
                      accSearch.clear();
                    });
                  },
                  icon: const Icon(Icons.add),
                  label: const Text('Add custom accessory'),
                ),
              ],
            ),
            TextField(controller: notes, maxLines: 2, decoration: const InputDecoration(labelText: 'Notes')),
            FilledButton(
              onPressed: () {
                if (productId == null || productId!.isEmpty) {
                  showBusySnack(ctx, 'Choose a floor product for this room', error: true);
                  return;
                }
                final s = calcSqm();
                if (s == null || s <= 0) {
                  showBusySnack(ctx, 'Enter the room size first', error: true);
                  return;
                }
                Navigator.pop(ctx, true);
              },
              child: Text(existing == null ? 'Save room' : 'Update room'),
            ),
          ],
        );
      },
    );

    final lenTxt = lM.text, widTxt = wM.text, lf = lFt.text, li = lIn.text, wf = wFt.text, wi = wIn.text;
    final sqmFinal = calcSqm();
    final areaTypedSqyd = mode == 'area' && typedSqyd;
    final notesTxt = notes.text.trim();
    if (saved != true) return;
    if (productId == null || productId!.isEmpty) return;

    final cat = categories.where((c) => c.name == name).firstOrNull;
    final body = <String, dynamic>{
      'name': name.trim(),
      'categoryName': name.trim(),
      if (cat?.id != null) 'roomCategoryId': cat!.id,
      'unitInput': mode == 'ftin' ? 'ftin' : 'm',
      'notes': notesTxt.isEmpty ? null : notesTxt,
      'productId': productId,
      'accessories': accQty.entries.map((e) => {'productId': e.key, 'qty': e.value}).toList(),
    };
    if (mode == 'm') {
      body['lengthM'] = parseNum(lenTxt) ?? 0;
      body['widthM'] = parseNum(widTxt) ?? 0;
    } else if (mode == 'ftin') {
      body['lengthFt'] = (parseNum(lf) ?? 0).round();
      body['lengthIn'] = parseNum(li) ?? 0;
      body['widthFt'] = (parseNum(wf) ?? 0).round();
      body['widthIn'] = parseNum(wi) ?? 0;
    } else {
      // Area-only entry (API contract §1): no L×W, just the area in the unit the user typed.
      final a = sqmFinal ?? 0;
      body['areaUnit'] = areaTypedSqyd ? 'sqyd' : 'm2';
      body['areaInput'] = areaTypedSqyd ? double.parse(sqmToSqyd(a).toStringAsFixed(3)) : double.parse(a.toStringAsFixed(3));
      body['areaM2'] = double.parse(a.toStringAsFixed(3));
      body['areaSqyd'] = double.parse(sqmToSqyd(a).toStringAsFixed(3));
    }

    setState(() => _busy = true);
    try {
      final dio = ref.read(dioProvider);
      dynamic res;
      if (existing == null) {
        res = await dio.rabsPost('/measurements/$mid/rooms', data: body);
      } else {
        res = await dio.rabsPatch('/rooms/${existing['id']}', data: body);
      }
      // Older servers ignore direct-area input; if the saved area is wrong, re-save as an equivalent square.
      if (mode == 'area') {
        final room = res is Map ? (res['room'] is Map ? res['room'] as Map : res) : null;
        final saved = parseNum(room?['areaM2']);
        final want = sqmFinal ?? 0;
        if (room != null && room['id'] != null && (saved == null || (saved - want).abs() > want * 0.02 + 0.01)) {
          final side = double.parse(math.sqrt(want).toStringAsFixed(3));
          await dio.rabsPatch('/rooms/${room['id']}', data: {'unitInput': 'm', 'lengthM': side, 'widthM': side});
        }
      }
      await _load();
      _snack(existing == null ? 'Room added' : 'Room updated');
    } catch (e) {
      _snack(apiErrorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _numText(Object? v) {
    final n = parseNum(v);
    return n == null || n == 0 ? '' : fmtNum(n, dp: 3);
  }

  Future<RoomCat?> _addCategoryDialog(BuildContext ctx) async {
    final ctrl = TextEditingController();
    String? err;
    final result = await showRabsDialog<RoomCat>(
      ctx,
      title: 'Add category',
      subtitle: 'New rooms / areas appear in the picker for everyone, e.g. “Conservatory” or “Stairs & landing”.',
      builder: (c) => StatefulBuilder(
        builder: (c, setD) => FormStack(children: [
          TextField(
            controller: ctrl,
            autofocus: true,
            textCapitalization: TextCapitalization.words,
            decoration: InputDecoration(labelText: 'Category name', errorText: err),
          ),
        ]),
      ),
      actions: (c) => [
        TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
        FilledButton(
          onPressed: () async {
            final nav = Navigator.of(c);
            try {
              final saved = await ref.read(rabsRepoProvider).addRoomCategory(ctrl.text);
              nav.pop(saved);
            } catch (e) {
              if (c.mounted) showBusySnack(c, apiErrorMessage(e), error: true);
            }
          },
          child: const Text('Add'),
        ),
      ],
    );
    return result;
  }

  Future<Map<String, dynamic>?> _customAccessoryDialog(BuildContext ctx, RabsRepo repo, bool canPrice, {String initialName = ''}) async {
    final nameCtrl = TextEditingController(text: initialName);
    final priceCtrl = TextEditingController();
    final res = await showRabsDialog<Map<String, dynamic>>(
      ctx,
      title: 'Custom accessory',
      subtitle: 'Saved to the accessory catalogue so you can search for it next time.',
      builder: (c) => FormStack(children: [
        TextField(controller: nameCtrl, autofocus: true, textCapitalization: TextCapitalization.sentences, decoration: const InputDecoration(labelText: 'Accessory name')),
        if (canPrice) NumField(controller: priceCtrl, label: 'Price each', prefix: '£ '),
      ]),
      actions: (c) => [
        TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancel')),
        FilledButton(
          onPressed: () async {
            final nav = Navigator.of(c);
            try {
              final created = await repo.addAccessory(name: nameCtrl.text, sellPrice: parseNum(priceCtrl.text) ?? 0);
              nav.pop(created);
            } catch (e) {
              if (c.mounted) showBusySnack(c, apiErrorMessage(e), error: true);
            }
          },
          child: const Text('Save accessory'),
        ),
      ],
    );
    return res;
  }

  // ---------------------------------------------------------------------------------------
  // Photos
  // ---------------------------------------------------------------------------------------

  Future<void> _photos(String roomId) async {
    final files = await pickPhotosWithSheet(context, limit: 12);
    if (files.isEmpty || !mounted) return;
    setState(() {
      _busy = true;
      _uploadRoom = roomId;
      _upDone = 0;
      _upTotal = files.length;
      _upFrac = 0;
    });
    try {
      final n = await uploadPhotos(
        ref.read(dioProvider),
        '/rooms/$roomId/photos',
        files,
        onProgress: (done, total, frac) {
          if (mounted) {
            setState(() {
              _upDone = done;
              _upTotal = total;
              _upFrac = frac;
            });
          }
        },
      );
      await _load();
      if (!mounted) return;
      final st = _stage;
      if (st.blocking) {
        _snack('Uploaded $n. ${st.actual} of ${st.minCount} required photos so far.');
      } else {
        _snack('$n photo${n == 1 ? '' : 's'} uploaded');
      }
    } catch (e) {
      _snack(apiErrorMessage(e, 'Photo upload failed. Please try again.'), error: true);
      await _load();
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _uploadRoom = null;
        });
      }
    }
  }

  Future<void> _deleteRoom(Map<String, dynamic> r) async {
    final ok = await confirmAction(
      context,
      title: 'Remove ${nz(r['name'], 'this room')}?',
      body: 'The room and its photos are removed from the measurement. Quote lines already created are not changed.',
      confirmLabel: 'Remove room',
      destructive: true,
    );
    if (!ok) return;
    setState(() => _busy = true);
    try {
      await ref.read(dioProvider).rabsDelete('/rooms/${r['id']}');
      await _load();
      _snack('Room removed');
    } catch (e) {
      _snack(apiErrorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // ---------------------------------------------------------------------------------------
  // Quote creation with media-required gate
  // ---------------------------------------------------------------------------------------

  List<String> _blockers() {
    final out = <String>[];
    final rooms = _rooms;
    if (rooms.isEmpty) out.add('Add at least one room or area.');
    final noProduct = rooms.where((r) => r['productId'] == null).map((r) => nz(r['name'], 'Room')).toList();
    if (noProduct.isNotEmpty) out.add('Choose a floor product for: ${noProduct.join(', ')}.');
    final st = _stage;
    if (st.blocking) {
      out.add('Add ${st.missing} more photo${st.missing == 1 ? '' : 's'} — ${st.actual} of ${st.minCount} required measurement photos uploaded.');
    }
    return out;
  }

  Future<void> _createQuote() async {
    final blockers = _blockers();
    if (blockers.isNotEmpty) {
      await showRabsDialog<void>(
        context,
        title: 'Almost there',
        subtitle: 'Finish these before creating the quotation:',
        builder: (c) => Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [for (final b in blockers) Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [const Icon(Icons.radio_button_unchecked, size: 18, color: RabsTheme.brand), const SizedBox(width: 8), Expanded(child: Text(b))]))],
        ),
        actions: (c) => [FilledButton(onPressed: () => Navigator.pop(c), child: const Text('OK, got it'))],
      );
      return;
    }
    setState(() => _busy = true);
    try {
      await ref.read(dioProvider).rabsPost('/jobs/${widget.jobId}/quotes');
      if (mounted) context.push('/staff/jobs/${widget.jobId}/quote');
    } catch (e) {
      _snack(apiErrorMessage(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  // ---------------------------------------------------------------------------------------
  // Build
  // ---------------------------------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    if (_error != null) {
      return Scaffold(appBar: AppBar(title: const Text('Measurement')), body: Padding(padding: const EdgeInsets.all(16), child: ErrorBanner(_error!, onRetry: _load)));
    }
    if (_agg == null) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    final customer = asMap(_agg!['customer']);
    final rooms = _rooms;
    final totals = totalAreas(rooms);
    final blockers = _blockers();
    final ready = blockers.isEmpty;
    final stage = _stage;

    final roomCards = <Widget>[
      if (rooms.isEmpty) const EmptyState('No rooms yet', hint: 'Tap “Add room / area” to add a room with its size, floor and accessories.', icon: Icons.straighten),
      for (final r in rooms) _roomCard(r),
    ];

    final side = <Widget>[
      SectionCard(
        title: 'Total area',
        subtitle: 'Shown in both units — switch which one leads',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const AreaUnitToggle(),
            const SizedBox(height: 12),
            AreaBoth(sqm: totals.sqm, sqyd: totals.sqyd, big: true),
            Text('${rooms.length} room${rooms.length == 1 ? '' : 's'}', style: TextStyle(color: Colors.grey.shade700)),
          ],
        ),
      ),
      if (stage.required && stage.minCount > 0)
        SectionCard(
          title: 'Photos required',
          subtitle: 'The office needs at least ${stage.minCount} measurement photo${stage.minCount == 1 ? '' : 's'} before a quotation can be created.',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(stage.met ? Icons.check_circle : Icons.photo_camera_outlined, color: stage.met ? const Color(0xFF16A34A) : RabsTheme.brand),
                  const SizedBox(width: 8),
                  Text('${stage.actual} of ${stage.minCount} photos', style: const TextStyle(fontWeight: FontWeight.w800)),
                ],
              ),
              const SizedBox(height: 8),
              LinearProgressIndicator(
                value: (stage.actual / stage.minCount).clamp(0.0, 1.0),
                minHeight: 8,
                borderRadius: BorderRadius.circular(8),
                color: stage.met ? const Color(0xFF16A34A) : RabsTheme.brand,
              ),
            ],
          ),
        ),
      NextActionButton(
        label: 'CREATE QUOTATION',
        busy: _busy && _uploadRoom == null,
        onPressed: _busy ? null : _createQuote,
      ),
      if (!ready && rooms.isNotEmpty)
        GuideBanner(
          title: 'Before you can quote',
          body: blockers.take(3).join('\n'),
          icon: Icons.checklist_rtl,
        ),
    ];

    return Scaffold(
      appBar: AppBar(
        title: const Text('Measurement'),
        actions: [IconButton(tooltip: 'Add room / area', onPressed: _busy ? null : () => _editRoom(), icon: const Icon(Icons.add))],
      ),
      body: PageBody(
        onRefresh: _load,
        maxWidth: 1100,
        padding: const EdgeInsets.fromLTRB(16, 14, 16, 60),
        children: [
          SectionCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(nz(customer['name'], 'Customer'), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                if (nz(_agg!['siteAddress'] ?? customer['address'], '').isNotEmpty)
                  Text(nz(_agg!['siteAddress'] ?? customer['address'], ''), style: TextStyle(color: Colors.grey.shade700)),
                if (nz(customer['phone'], '').isNotEmpty) Text(nz(customer['phone'], ''), style: TextStyle(color: Colors.grey.shade700)),
              ],
            ),
          ),
          const SizedBox(height: 14),
          if (_uploadRoom != null) ...[UploadProgress(done: _upDone, total: _upTotal, fraction: _upFrac), const SizedBox(height: 12)],
          TwoColumn(
            leftFlex: 3,
            rightFlex: 2,
            left: [
              ...roomCards,
              OutlinedButton.icon(onPressed: _busy ? null : () => _editRoom(), icon: const Icon(Icons.add), label: const Text('Add room / area')),
            ],
            right: side,
          ),
        ],
      ),
    );
  }

  Widget _roomCard(Map<String, dynamic> r) {
    final photos = _photoCount(r);
    final photoOk = photos >= 3;
    final a = areasOf(r);
    final product = asMap(r['product']);
    final productName = nz(product['name'] ?? r['productName'], '');
    final accs = (r['accessories'] as List? ?? []).whereType<Map>().toList();
    final isBusy = _busy && _uploadRoom == '${r['id']}';
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(child: Text(nz(r['name'], 'Room'), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17))),
                if (r['productId'] == null)
                  const StatusChip(label: 'No product', colorHex: '#DC2626')
                else
                  StatusChip(
                    label: '$photos photo${photos == 1 ? '' : 's'}',
                    colorHex: photoOk ? '#16A34A' : '#F59E0B',
                    textHex: photoOk ? '#FFFFFF' : '#111827',
                  ),
              ],
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 18,
              runSpacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text(
                  '${fmtNum(parseNum(r['lengthM']))} m × ${fmtNum(parseNum(r['widthM']))} m',
                  style: TextStyle(color: Colors.grey.shade800, fontWeight: FontWeight.w600),
                ),
                AreaBoth(sqm: a.sqm, sqyd: a.sqyd),
              ],
            ),
            if (productName.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text(productName, style: const TextStyle(fontWeight: FontWeight.w600))),
            if (accs.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(
                  accs.map((x) => '${nz(x['name'], 'Accessory')}${(parseNum(x['qty']) ?? 1) != 1 ? ' ×${fmtNum(parseNum(x['qty']), dp: 1)}' : ''}').join(' · '),
                  style: TextStyle(fontSize: 12.5, color: Colors.grey.shade700),
                ),
              ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 4,
              children: [
                TextButton.icon(onPressed: _busy ? null : () => _editRoom(existing: r), icon: const Icon(Icons.edit, size: 18), label: const Text('Edit')),
                TextButton.icon(
                  onPressed: _busy ? null : () => _photos('${r['id']}'),
                  icon: isBusy ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.camera_alt, size: 18),
                  label: Text(isBusy ? 'Uploading…' : 'Photos'),
                ),
                TextButton.icon(onPressed: _busy ? null : () => _deleteRoom(r), icon: const Icon(Icons.delete_outline, size: 18), label: const Text('Remove')),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
