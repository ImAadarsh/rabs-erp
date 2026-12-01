import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/auth_state.dart';
import '../../core/meta_provider.dart';
import '../../core/rabs_repo.dart';
import '../../core/theme.dart';
import '../../shared/forms.dart';
import '../../shared/slot_picker.dart';
import '../../shared/widgets.dart';

String _staffName(Map s) => nz(s['name'] ?? s['email'], 'Staff');

/// Staff: book an appointment with a day AND a time slot.
/// Returns true when saved.
Future<bool> showAppointmentSheet(
  BuildContext context,
  WidgetRef ref, {
  required String jobId,
  DateTime? initialDay,
  String purpose = 'measure',
}) async {
  final meta = await ref.read(rabsMetaProvider.future);
  if (!context.mounted) return false;
  final repo = ref.read(rabsRepoProvider);
  final slots = repo.configuredSlots(meta);
  final staff = metaStaff(meta);
  final rawPurposes = meta?['appointmentPurposes'] as List?;
  final purposes = <({String value, String label})>[
    if (rawPurposes != null && rawPurposes.isNotEmpty)
      for (final e in rawPurposes)
        if (e is Map)
          (value: '${e['value'] ?? ''}', label: nz(e['label'], _purposeLabel('${e['value'] ?? ''}')))
        else
          (value: '$e', label: _purposeLabel('$e'))
    else ...[
      (value: 'measure', label: 'Measure & quote'),
      (value: 'consultation', label: 'Showroom consultation'),
      (value: 'sample', label: 'Bring samples'),
      (value: 'snag', label: 'Snag / aftercare visit'),
    ],
  ].where((p) => p.value.isNotEmpty).toList();

  DateTime? day = initialDay ?? DateTime.now().add(const Duration(days: 1));
  TimeSlot? slot = slots.isNotEmpty ? slots.first : null;
  TimeOfDay? exactTime;
  String purposeV = purposes.any((p) => p.value == purpose) ? purpose : purposes.first.value;
  String? staffId = staff.isNotEmpty ? '${staff.first['id']}' : null;
  final notes = TextEditingController();
  String? error;
  var busy = false;

  final res = await showRabsSheet<bool>(
    context,
    title: 'Book appointment',
    subtitle: 'Choose the day, then a time slot. The customer is notified when messaging is configured.',
    builder: (ctx, setLocal) => FormStack(
      topPad: 8,
      children: [
        const Text('Day', style: TextStyle(fontWeight: FontWeight.w800)),
        DayStrip(selected: day, onChanged: (d) => setLocal(() => day = d), skipSundays: false),
        const Text('Time slot', style: TextStyle(fontWeight: FontWeight.w800)),
        SlotPicker(
          slots: slots,
          selectedId: slot?.id,
          onChanged: (s) => setLocal(() {
            slot = s;
            exactTime = parseHm(s.start);
          }),
        ),
        PickerField(
          label: 'Exact arrival time (optional)',
          value: exactTime == null ? null : fmtHm(exactTime!),
          icon: Icons.schedule,
          placeholder: slot == null ? 'Tap to choose' : 'Starts ${slot!.start}',
          onTap: () async {
            final t = await showTimePicker(
              context: ctx,
              initialTime: exactTime ?? parseHm(slot?.start) ?? const TimeOfDay(hour: 9, minute: 0),
            );
            if (t != null) setLocal(() => exactTime = t);
          },
        ),
        RabsDropdown<String>(
          label: 'Purpose',
          value: purposeV,
          items: [for (final p in purposes) DropdownMenuItem(value: p.value, child: Text(p.label))],
          onChanged: (v) => setLocal(() => purposeV = v ?? purposeV),
        ),
        if (staff.isNotEmpty)
          RabsDropdown<String>(
            label: 'Assigned staff',
            value: staffId,
            items: [for (final s in staff) DropdownMenuItem(value: '${s['id']}', child: Text(_staffName(s), overflow: TextOverflow.ellipsis))],
            onChanged: (v) => setLocal(() => staffId = v),
          ),
        TextField(controller: notes, maxLines: 2, decoration: const InputDecoration(labelText: 'Notes for the visit (optional)')),
        if (error != null) ErrorBanner(error!),
        FilledButton(
          onPressed: busy
              ? null
              : () async {
                  if (day == null || slot == null) {
                    setLocal(() => error = 'Choose a day and a time slot.');
                    return;
                  }
                  setLocal(() {
                    busy = true;
                    error = null;
                  });
                  try {
                    await repo.bookAppointment(
                      jobId,
                      day: day!,
                      slot: slot!,
                      startHour: exactTime?.hour,
                      startMinute: exactTime?.minute,
                      purpose: purposeV,
                      staffUserId: staffId,
                      notes: notes.text,
                    );
                    if (ctx.mounted) Navigator.pop(ctx, true);
                  } catch (e) {
                    setLocal(() {
                      busy = false;
                      error = apiErrorMessage(e);
                    });
                  }
                },
          child: busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white))
              : Text(day == null || slot == null
                  ? 'Book appointment'
                  : 'Book ${fmtDate(day)} · ${exactTime != null ? fmtHm(exactTime!) : slot!.label}'),
        ),
      ],
    ),
  );
  return res == true;
}

String _purposeLabel(String p) {
  switch (p) {
    case 'measure':
      return 'Measure & quote';
    case 'consultation':
      return 'Consultation';
    case 'sample':
      return 'Samples';
    case 'snag':
      return 'Snag / aftercare';
    default:
      return humanStatus(p);
  }
}

/// Staff: schedule fitting / delivery — date, time, customer availability window, duration, assignee.
Future<bool> showFittingSheet(
  BuildContext context,
  WidgetRef ref, {
  required String jobId,
  required String type, // fitting | delivery
  String? customerAvailabilityHint,
  double? estimatedHours,
}) async {
  final meta = await ref.read(rabsMetaProvider.future);
  if (!context.mounted) return false;
  final repo = ref.read(rabsRepoProvider);
  final slots = repo.configuredSlots(meta, fitting: true);
  final isAdmin = ref.read(authProvider).user?.can('admin') ?? false;

  // Fitters/drivers first in the assignee list.
  final staff = metaStaff(meta);
  bool isField(Map s) => ((s['roles'] as List?) ?? []).map((e) => '$e'.toUpperCase()).any((r) => r == 'FITTER' || r == 'DRIVER');
  final ordered = [...staff.where(isField), ...staff.where((s) => !isField(s))];

  DateTime? day = DateTime.now().add(const Duration(days: 2));
  TimeSlot? slot = slots.isNotEmpty ? slots.first : null;
  TimeOfDay? start;
  TimeOfDay? availFrom;
  TimeOfDay? availTo;
  double hours = estimatedHours ?? (type == 'fitting' ? 3 : 1);
  String? staffId = ordered.isNotEmpty ? '${ordered.first['id']}' : null;
  final availNote = TextEditingController(text: customerAvailabilityHint ?? '');
  final instructions = TextEditingController();
  String? error;
  var busy = false;
  var conflict = false;

  String? availabilityText() {
    final parts = <String>[];
    if (availFrom != null || availTo != null) {
      parts.add('Available ${availFrom != null ? fmtHm(availFrom!) : 'any time'}–${availTo != null ? fmtHm(availTo!) : 'late'}');
    }
    if (availNote.text.trim().isNotEmpty) parts.add(availNote.text.trim());
    return parts.isEmpty ? null : parts.join(' · ');
  }

  final label = humanStatus(type);
  final res = await showRabsSheet<bool>(
    context,
    title: 'Schedule $label',
    subtitle: 'Set when the team arrives, how long it takes, and when the customer is home.',
    fullHeight: true,
    builder: (ctx, setLocal) => FormStack(
      topPad: 8,
      children: [
        const Text('Date', style: TextStyle(fontWeight: FontWeight.w800)),
        DayStrip(selected: day, onChanged: (d) => setLocal(() => day = d)),
        const Text('Time slot', style: TextStyle(fontWeight: FontWeight.w800)),
        SlotPicker(slots: slots, selectedId: slot?.id, onChanged: (s) => setLocal(() {
              slot = s;
              start = parseHm(s.start);
            })),
        PickerField(
          label: 'Exact start time (optional)',
          value: start == null ? null : fmtHm(start!),
          icon: Icons.schedule,
          placeholder: slot == null ? 'Tap to choose' : 'Starts ${slot!.start}',
          onTap: () async {
            final t = await showTimePicker(context: ctx, initialTime: start ?? parseHm(slot?.start) ?? const TimeOfDay(hour: 9, minute: 0));
            if (t != null) setLocal(() => start = t);
          },
        ),
        Row(
          children: [
            const Expanded(child: Text('Estimated duration', style: TextStyle(fontWeight: FontWeight.w800))),
            QtyStepper(value: hours, min: 0.5, max: 24, step: 0.5, onChanged: (v) => setLocal(() => hours = v)),
            const SizedBox(width: 6),
            const Text('hrs', style: TextStyle(fontWeight: FontWeight.w700)),
          ],
        ),
        RabsDropdown<String>(
          label: type == 'fitting' ? 'Assigned fitter' : 'Assigned driver',
          value: staffId,
          items: [
            for (final s in ordered) DropdownMenuItem(value: '${s['id']}', child: Text(_staffName(s), overflow: TextOverflow.ellipsis)),
          ],
          onChanged: (v) => setLocal(() => staffId = v),
          helper: ordered.isEmpty ? 'No staff list available — you can assign from the diary later.' : null,
        ),
        const Text('Customer availability', style: TextStyle(fontWeight: FontWeight.w800)),
        FieldRow(children: [
          PickerField(
            label: 'Available from',
            value: availFrom == null ? null : fmtHm(availFrom!),
            icon: Icons.schedule,
            placeholder: 'Any time',
            onTap: () async {
              final t = await showTimePicker(context: ctx, initialTime: availFrom ?? const TimeOfDay(hour: 9, minute: 0));
              if (t != null) setLocal(() => availFrom = t);
            },
          ),
          PickerField(
            label: 'Available until',
            value: availTo == null ? null : fmtHm(availTo!),
            icon: Icons.schedule,
            placeholder: 'Any time',
            onTap: () async {
              final t = await showTimePicker(context: ctx, initialTime: availTo ?? const TimeOfDay(hour: 17, minute: 0));
              if (t != null) setLocal(() => availTo = t);
            },
          ),
        ]),
        TextField(controller: availNote, decoration: const InputDecoration(labelText: 'Availability notes', hintText: 'e.g. Not home Tuesdays, key with neighbour')),
        TextField(controller: instructions, maxLines: 2, decoration: const InputDecoration(labelText: 'Instructions for the team (optional)')),
        if (error != null) ErrorBanner(error!),
        FilledButton(
          onPressed: busy
              ? null
              : () async {
                  if (day == null || slot == null) {
                    setLocal(() => error = 'Choose a date and a time slot.');
                    return;
                  }
                  setLocal(() {
                    busy = true;
                    error = null;
                  });
                  try {
                    final startStr = start == null ? slot!.start : fmtHm(start!);
                    if (staffId != null) {
                      final c = await repo.bookingConflicts(staffUserId: staffId!, day: day!, startTime: startStr, durationHours: hours, slot: slot!.bookingSlot);
                      if (c.has && !conflict) {
                        conflict = true;
                        if (!ctx.mounted) return;
                        final names = c.items.map((e) => joinClean([e['jobNumber'], e['startTime'], e['slot']], sep: ' ')).where((e) => e != '—').take(3).join(', ');
                        final go = await confirmAction(
                          ctx,
                          title: 'Possible clash',
                          body: 'This person already has work at that time${names.isEmpty ? '' : ' ($names)'}.${isAdmin ? '\n\nBook anyway?' : '\n\nPick another time or another team member.'}',
                          confirmLabel: isAdmin ? 'Book anyway' : 'OK',
                          destructive: isAdmin,
                        );
                        if (!go || !isAdmin) {
                          setLocal(() => busy = false);
                          return;
                        }
                      }
                    }
                    await repo.bookFitting(
                      jobId,
                      type: type,
                      day: day!,
                      slot: slot!.bookingSlot,
                      startTime: startStr,
                      durationHours: hours,
                      customerAvailability: availabilityText(),
                      staffUserId: staffId,
                      instructions: instructions.text,
                      allowConflict: conflict && isAdmin,
                    );
                    if (ctx.mounted) Navigator.pop(ctx, true);
                  } catch (e) {
                    setLocal(() {
                      busy = false;
                      error = apiErrorMessage(e);
                    });
                  }
                },
          child: busy
              ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white))
              : Text('Book $label'),
        ),
        Text('The customer and assignee get a reminder before the visit.', style: TextStyle(color: RabsTheme.charcoal.withValues(alpha: 0.65), fontSize: 12.5)),
      ],
    ),
  );
  return res == true;
}
