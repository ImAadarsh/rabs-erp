import 'package:flutter/material.dart';

import '../core/theme.dart';
import 'widgets.dart';

/// One step in the on-site visit lifecycle.
class VisitStep {
  const VisitStep(this.stage, this.label, this.actionLabel, this.icon, this.timestampKeys);
  final String stage; // API stage value
  final String label;
  final String actionLabel;
  final IconData icon;
  final List<String> timestampKeys;
}

const visitSteps = <VisitStep>[
  VisitStep('dispatched', 'Team dispatched for measurement', 'Team dispatched', Icons.local_shipping_outlined, ['dispatchedAt']),
  VisitStep('arrived', 'Arrived on site', 'Mark arrived', Icons.location_on_outlined, ['arrivedAt']),
  VisitStep('measured', 'Measured', 'Mark measured', Icons.straighten, ['measuredAt']),
  VisitStep('work_in_progress', 'Work started / in progress', 'Start work', Icons.handyman_outlined, ['workStartedAt', 'startedAt']),
  VisitStep('completed', 'Complete', 'Mark complete', Icons.verified_outlined, ['completedAt']),
];

/// Index (0..5) of how far the visit has got; 0 = only scheduled.
int visitProgress(Map? appointment, Map? job) {
  var done = 0;
  for (var i = 0; i < visitSteps.length; i++) {
    if (_ts(visitSteps[i], appointment, job) != null) done = i + 1;
  }
  final stage = '${appointment?['visitStage'] ?? ''}';
  final ix = visitSteps.indexWhere((s) => s.stage == stage);
  if (ix + 1 > done) done = ix + 1;
  return done;
}

dynamic _ts(VisitStep s, Map? appt, Map? job) {
  for (final k in s.timestampKeys) {
    final v = appt?[k] ?? job?[k];
    if (v != null && '$v' != 'null' && '$v'.isNotEmpty) return v;
  }
  return null;
}

/// Vertical stepper with a timestamp per completed step and clear action buttons.
class VisitLifecycle extends StatelessWidget {
  const VisitLifecycle({
    super.key,
    required this.appointment,
    required this.job,
    required this.onStage,
    this.onViewDone,
    this.busy = false,
    this.canAct = true,
  });

  final Map? appointment;
  final Map? job;
  final Future<void> Function(VisitStep step) onStage;
  final void Function(VisitStep step, dynamic when)? onViewDone;
  final bool busy;
  final bool canAct;

  @override
  Widget build(BuildContext context) {
    final progress = visitProgress(appointment, job);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (var i = 0; i < visitSteps.length; i++)
          _StepRow(
            step: visitSteps[i],
            done: i < progress,
            isNext: i == progress,
            last: i == visitSteps.length - 1,
            when: _ts(visitSteps[i], appointment, job),
            onTap: i < progress
                ? (onViewDone == null ? null : () => onViewDone!(visitSteps[i], _ts(visitSteps[i], appointment, job)))
                : (!canAct || busy ? null : () => onStage(visitSteps[i])),
          ),
      ],
    );
  }
}

class _StepRow extends StatelessWidget {
  const _StepRow({required this.step, required this.done, required this.isNext, required this.last, required this.when, required this.onTap});
  final VisitStep step;
  final bool done;
  final bool isNext;
  final bool last;
  final dynamic when;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    const green = Color(0xFF16A34A);
    final color = done ? green : (isNext ? RabsTheme.brand : Colors.grey.shade400);
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 36,
            child: Column(
              children: [
                Container(
                  width: 30,
                  height: 30,
                  decoration: BoxDecoration(shape: BoxShape.circle, color: done ? green : Colors.white, border: Border.all(color: color, width: 2)),
                  child: Icon(done ? Icons.check : step.icon, size: 17, color: done ? Colors.white : color),
                ),
                if (!last) Expanded(child: Container(width: 2, color: done ? green : Colors.grey.shade300)),
              ],
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.only(bottom: 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(step.label, style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15, color: done || isNext ? RabsTheme.ink : Colors.grey.shade600)),
                  if (done)
                    InkWell(
                      onTap: onTap,
                      borderRadius: BorderRadius.circular(8),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 2),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(when != null ? fmtDateTime(when) : 'Done', style: TextStyle(color: green.withValues(alpha: 0.9), fontWeight: FontWeight.w700, fontSize: 12.5)),
                            if (onTap != null) ...[
                              const SizedBox(width: 6),
                              Text('· View details', style: TextStyle(color: RabsTheme.brand, fontWeight: FontWeight.w700, fontSize: 12)),
                            ],
                          ],
                        ),
                      ),
                    )
                  else if (!isNext)
                    Text('Not yet', style: TextStyle(color: Colors.grey.shade500, fontSize: 12.5)),
                  if (!done) ...[
                    const SizedBox(height: 6),
                    isNext
                        ? FilledButton.icon(
                            style: FilledButton.styleFrom(minimumSize: const Size(64, 46)),
                            onPressed: onTap,
                            icon: Icon(step.icon, size: 18),
                            label: Text(step.actionLabel),
                          )
                        : Align(
                            alignment: Alignment.centerLeft,
                            child: OutlinedButton(
                              style: OutlinedButton.styleFrom(minimumSize: const Size(64, 40)),
                              onPressed: onTap,
                              child: Text(step.actionLabel),
                            ),
                          ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
