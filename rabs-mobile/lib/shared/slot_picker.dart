import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../core/rabs_repo.dart';
import '../core/theme.dart';

/// Horizontal strip of upcoming days + a calendar button — "pick a day" in one tap.
class DayStrip extends StatelessWidget {
  const DayStrip({super.key, required this.selected, required this.onChanged, this.days = 14, this.skipSundays = false});
  final DateTime? selected;
  final ValueChanged<DateTime> onChanged;
  final int days;
  final bool skipSundays;

  @override
  Widget build(BuildContext context) {
    final today = DateTime.now();
    final start = DateTime(today.year, today.month, today.day);
    final list = <DateTime>[];
    for (var i = 0; list.length < days && i < days * 2; i++) {
      final d = start.add(Duration(days: i));
      if (skipSundays && d.weekday == DateTime.sunday) continue;
      list.add(d);
    }
    bool same(DateTime a, DateTime? b) => b != null && a.year == b.year && a.month == b.month && a.day == b.day;
    final custom = selected != null && !list.any((d) => same(d, selected));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          height: 78,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            itemCount: list.length + 1,
            separatorBuilder: (_, _) => const SizedBox(width: 8),
            itemBuilder: (_, i) {
              if (i == list.length) {
                return _DayTile(
                  top: 'More',
                  mid: '',
                  bottom: 'dates',
                  icon: Icons.calendar_month,
                  selected: custom,
                  onTap: () async {
                    final d = await showDatePicker(
                      context: context,
                      initialDate: selected ?? start.add(const Duration(days: 1)),
                      firstDate: start,
                      lastDate: start.add(const Duration(days: 365)),
                    );
                    if (d != null) onChanged(d);
                  },
                );
              }
              final d = list[i];
              return _DayTile(
                top: i == 0 ? 'Today' : DateFormat('EEE').format(d),
                mid: DateFormat('d').format(d),
                bottom: DateFormat('MMM').format(d),
                selected: same(d, selected),
                onTap: () => onChanged(d),
              );
            },
          ),
        ),
        if (selected != null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text(DateFormat('EEEE d MMMM yyyy').format(selected!), style: const TextStyle(fontWeight: FontWeight.w800, color: RabsTheme.brandDark)),
          ),
      ],
    );
  }
}

class _DayTile extends StatelessWidget {
  const _DayTile({required this.top, required this.mid, required this.bottom, required this.selected, required this.onTap, this.icon});
  final String top;
  final String mid;
  final String bottom;
  final bool selected;
  final VoidCallback onTap;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final fg = selected ? Colors.white : RabsTheme.ink;
    return Material(
      color: selected ? RabsTheme.brand : Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: selected ? RabsTheme.brand : RabsTheme.charcoal.withValues(alpha: 0.2))),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: SizedBox(
          width: 62,
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Text(top, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: fg.withValues(alpha: 0.85))),
              if (icon != null) Icon(icon, size: 22, color: fg) else Text(mid, style: TextStyle(fontSize: 21, fontWeight: FontWeight.w900, color: fg)),
              Text(bottom, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: fg.withValues(alpha: 0.85))),
            ],
          ),
        ),
      ),
    );
  }
}

/// Time-slot chips ("Morning 09:00–12:00"). Unavailable slots are greyed out.
class SlotPicker extends StatelessWidget {
  const SlotPicker({super.key, required this.slots, required this.selectedId, required this.onChanged});
  final List<TimeSlot> slots;
  final String? selectedId;
  final ValueChanged<TimeSlot> onChanged;

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        for (final s in slots)
          ChoiceChip(
            label: Padding(
              padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(s.label, style: const TextStyle(fontWeight: FontWeight.w800)),
                  Text('${s.start}–${s.end}', style: const TextStyle(fontSize: 12)),
                ],
              ),
            ),
            selected: s.id == selectedId,
            onSelected: s.available ? (_) => onChanged(s) : null,
            selectedColor: RabsTheme.brand.withValues(alpha: 0.16),
            side: BorderSide(color: s.id == selectedId ? RabsTheme.brand : RabsTheme.charcoal.withValues(alpha: 0.2)),
            showCheckmark: false,
          ),
      ],
    );
  }
}

/// Parses "HH:mm" into a TimeOfDay.
TimeOfDay? parseHm(String? v) {
  if (v == null || !v.contains(':')) return null;
  final p = v.split(':');
  final h = int.tryParse(p[0]);
  final m = int.tryParse(p[1]);
  if (h == null || m == null) return null;
  return TimeOfDay(hour: h, minute: m);
}

String fmtHm(TimeOfDay t) => '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';
