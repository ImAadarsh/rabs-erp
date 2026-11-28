import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../core/theme.dart';
import '../core/units.dart';

/// Preferred unit for the *emphasised* area value (the other is always shown beside it).
class AreaUnitNotifier extends StateNotifier<AreaUnit> {
  AreaUnitNotifier() : super(AreaUnit.sqm) {
    _load();
  }
  static const _k = 'rabs_area_unit';

  Future<void> _load() async {
    try {
      final p = await SharedPreferences.getInstance();
      final v = p.getString(_k);
      if (v == 'sqyd') state = AreaUnit.sqyd;
    } catch (_) {}
  }

  Future<void> set(AreaUnit u) async {
    state = u;
    try {
      final p = await SharedPreferences.getInstance();
      await p.setString(_k, u.code);
    } catch (_) {}
  }
}

final areaUnitProvider = StateNotifierProvider<AreaUnitNotifier, AreaUnit>((ref) => AreaUnitNotifier());

/// m² / sq yd toggle.
class AreaUnitToggle extends ConsumerWidget {
  const AreaUnitToggle({super.key, this.compact = false, this.onChanged});
  final bool compact;
  final void Function(AreaUnit unit)? onChanged;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final unit = ref.watch(areaUnitProvider);
    return SegmentedButton<AreaUnit>(
      showSelectedIcon: false,
      style: compact ? SegmentedButton.styleFrom(visualDensity: VisualDensity.compact, minimumSize: const Size(44, 38)) : null,
      segments: const [
        ButtonSegment(value: AreaUnit.sqm, label: Text('m²')),
        ButtonSegment(value: AreaUnit.sqyd, label: Text('sq yd')),
      ],
      selected: {unit},
      onSelectionChanged: (s) {
        ref.read(areaUnitProvider.notifier).set(s.first);
        onChanged?.call(s.first);
      },
    );
  }
}

/// Shows an area in BOTH units, the preferred unit large + the other beneath it.
class AreaBoth extends ConsumerWidget {
  const AreaBoth({super.key, required this.sqm, this.sqyd, this.big = false, this.label});
  final num? sqm;
  final num? sqyd;
  final bool big;
  final String? label;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final unit = ref.watch(areaUnitProvider);
    final m = sqm?.toDouble() ?? (sqyd != null ? sqydToSqm(sqyd!.toDouble()) : null);
    final y = sqyd?.toDouble() ?? (sqm != null ? sqmToSqyd(sqm!.toDouble()) : null);
    final primary = unit == AreaUnit.sqm ? fmtSqm(m) : fmtSqyd(y);
    final secondary = unit == AreaUnit.sqm ? fmtSqyd(y) : fmtSqm(m);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (label != null) Text(label!, style: TextStyle(fontSize: 12, color: Colors.grey.shade700, fontWeight: FontWeight.w600)),
        Text(primary, style: TextStyle(fontWeight: FontWeight.w900, fontSize: big ? 26 : 16, color: RabsTheme.ink)),
        Text(secondary, style: TextStyle(fontWeight: FontWeight.w600, fontSize: big ? 14 : 12, color: Colors.grey.shade700)),
      ],
    );
  }
}

/// Two linked fields: type square metres OR square yards and the other updates live.
class AreaEntry extends StatefulWidget {
  const AreaEntry({super.key, required this.sqm, required this.sqyd, this.onChanged, this.label = 'Area'});
  final TextEditingController sqm;
  final TextEditingController sqyd;
  final ValueChanged<AreaUnit>? onChanged;
  final String label;

  @override
  State<AreaEntry> createState() => _AreaEntryState();
}

class _AreaEntryState extends State<AreaEntry> {
  bool _syncing = false;

  void _fromSqm(String v) {
    if (_syncing) return;
    final n = parseNum(v);
    _syncing = true;
    widget.sqyd.text = n == null ? '' : fmtNum(sqmToSqyd(n), dp: 3);
    _syncing = false;
    widget.onChanged?.call(AreaUnit.sqm);
  }

  void _fromSqyd(String v) {
    if (_syncing) return;
    final n = parseNum(v);
    _syncing = true;
    widget.sqm.text = n == null ? '' : fmtNum(sqydToSqm(n), dp: 3);
    _syncing = false;
    widget.onChanged?.call(AreaUnit.sqyd);
  }

  @override
  Widget build(BuildContext context) {
    final filter = [FilteringTextInputFormatter.allow(RegExp(r'[0-9.]'))];
    final kb = const TextInputType.numberWithOptions(decimal: true);
    return LayoutBuilder(builder: (context, c) {
      final a = TextField(
        controller: widget.sqm,
        keyboardType: kb,
        inputFormatters: filter,
        onChanged: _fromSqm,
        decoration: InputDecoration(labelText: '${widget.label} (m²)', suffixText: 'm²'),
      );
      final b = TextField(
        controller: widget.sqyd,
        keyboardType: kb,
        inputFormatters: filter,
        onChanged: _fromSqyd,
        decoration: InputDecoration(labelText: '${widget.label} (sq yd)', suffixText: 'sq yd'),
      );
      if (c.maxWidth < 300) {
        return Column(children: [a, const SizedBox(height: 16), b]);
      }
      return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Expanded(child: a),
        const Padding(padding: EdgeInsets.only(top: 16, left: 8, right: 8), child: Icon(Icons.swap_horiz, color: RabsTheme.brandDark)),
        Expanded(child: b),
      ]);
    });
  }
}
