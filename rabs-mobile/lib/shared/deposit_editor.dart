import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/api_client.dart';
import '../core/theme.dart';
import '../core/units.dart';
import 'forms.dart';
import 'widgets.dart';

/// Deposit summary strip: % and £ with the live balance. Tap "Edit" to change either.
class DepositSummary extends StatelessWidget {
  const DepositSummary({super.key, required this.total, required this.deposit, required this.paid, this.percent, this.onEdit});
  final double total;
  final double deposit;
  final double paid;
  final double? percent;
  final VoidCallback? onEdit;

  @override
  Widget build(BuildContext context) {
    final pct = percent ?? (total > 0 ? deposit / total * 100 : 0);
    final balanceAfterDeposit = (total - deposit).clamp(0, double.infinity);
    final stillDue = (deposit - paid).clamp(0, double.infinity);
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: RabsTheme.gold.withValues(alpha: 0.13), borderRadius: BorderRadius.circular(14), border: Border.all(color: RabsTheme.gold.withValues(alpha: 0.5))),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.savings_outlined, color: RabsTheme.brandDark),
              const SizedBox(width: 8),
              const Expanded(child: Text('Initial deposit', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 15))),
              if (onEdit != null) TextButton.icon(onPressed: onEdit, icon: const Icon(Icons.edit, size: 18), label: const Text('Edit')),
            ],
          ),
          Text('${fmtNum(pct, dp: 1)}%  ·  ${gbp.format(deposit)}', style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 22, color: RabsTheme.ink)),
          const SizedBox(height: 6),
          _row('Balance after deposit', gbp.format(balanceAfterDeposit)),
          if (paid > 0) _row('Paid so far', gbp.format(paid)),
          if (paid > 0) _row('Deposit still due', gbp.format(stillDue)),
        ],
      ),
    );
  }

  Widget _row(String k, String v) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(children: [Expanded(child: Text(k, style: TextStyle(color: Colors.grey.shade800))), Text(v, style: const TextStyle(fontWeight: FontWeight.w800))]),
      );
}

/// Edit deposit by percentage OR amount (the other updates live) and see the balance before saving.
/// [onSave] receives (mode, percent, amount): `percent` | `fixed` | `none`.
Future<bool> showDepositEditor(
  BuildContext context, {
  required double total,
  required double currentPercent,
  required double currentAmount,
  double paid = 0,
  double defaultPercent = 50,
  required Future<void> Function(String mode, double? percent, double? amount) onSave,
}) async {
  final pctCtrl = TextEditingController(text: fmtNum(currentPercent > 0 ? currentPercent : defaultPercent, dp: 2));
  final amtCtrl = TextEditingController(text: (currentAmount > 0 ? currentAmount : total * defaultPercent / 100).toStringAsFixed(2));
  var mode = 'percent';
  var syncing = false;
  String? error;
  var busy = false;

  double pct() => (parseNum(pctCtrl.text) ?? 0).clamp(0, 100).toDouble();
  double amt() => (parseNum(amtCtrl.text) ?? 0).clamp(0, total > 0 ? total : 1e9).toDouble();

  final ok = await showRabsSheet<bool>(
    context,
    title: 'Edit deposit',
    subtitle: 'Default is 50%. Change the percentage or the exact amount — the other updates for you.',
    maxWidth: 520,
    builder: (ctx, setLocal) {
      final deposit = mode == 'none' ? 0.0 : amt();
      final balance = (total - deposit).clamp(0, double.infinity);
      final stillDue = (deposit - paid).clamp(0, double.infinity);
      return FormStack(
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final p in const [0, 25, 30, 40, 50, 75, 100])
                ChoiceChip(
                  label: Text(p == 0 ? 'None' : '$p%'),
                  selected: p == 0 ? mode == 'none' : (mode != 'none' && (pct() - p).abs() < 0.01),
                  onSelected: (_) => setLocal(() {
                    if (p == 0) {
                      mode = 'none';
                      pctCtrl.text = '0';
                      amtCtrl.text = '0.00';
                    } else {
                      mode = 'percent';
                      syncing = true;
                      pctCtrl.text = '$p';
                      amtCtrl.text = (total * p / 100).toStringAsFixed(2);
                      syncing = false;
                    }
                  }),
                ),
            ],
          ),
          FieldRow(children: [
            TextField(
              controller: pctCtrl,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.]'))],
              decoration: const InputDecoration(labelText: 'Percentage', suffixText: '%'),
              onChanged: (_) {
                if (syncing) return;
                setLocal(() {
                  mode = 'percent';
                  syncing = true;
                  amtCtrl.text = (total * pct() / 100).toStringAsFixed(2);
                  syncing = false;
                });
              },
            ),
            TextField(
              controller: amtCtrl,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.]'))],
              decoration: const InputDecoration(labelText: 'Amount', prefixText: '£ '),
              onChanged: (_) {
                if (syncing) return;
                setLocal(() {
                  mode = 'fixed';
                  syncing = true;
                  pctCtrl.text = total > 0 ? fmtNum(amt() / total * 100, dp: 2) : '0';
                  syncing = false;
                });
              },
            ),
          ]),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: RabsTheme.brand.withValues(alpha: 0.06), borderRadius: BorderRadius.circular(12)),
            child: Column(
              children: [
                _line('Order total', gbp.format(total)),
                _line('Deposit', gbp.format(deposit), bold: true),
                _line('Balance after deposit', gbp.format(balance)),
                if (paid > 0) _line('Already paid', gbp.format(paid)),
                if (paid > 0) _line('Deposit still due', gbp.format(stillDue)),
              ],
            ),
          ),
          if (error != null) ErrorBanner(error!),
          FilledButton(
            onPressed: busy
                ? null
                : () async {
                    if (mode != 'none' && total > 0 && amt() > total + 0.005) {
                      setLocal(() => error = 'The deposit cannot be more than the order total.');
                      return;
                    }
                    setLocal(() {
                      busy = true;
                      error = null;
                    });
                    try {
                      await onSave(mode, mode == 'percent' ? pct() : null, mode == 'fixed' ? amt() : null);
                      if (ctx.mounted) Navigator.pop(ctx, true);
                    } catch (e) {
                      setLocal(() {
                        busy = false;
                        error = apiErrorMessage(e);
                      });
                    }
                  },
            child: busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white)) : const Text('Save deposit'),
          ),
        ],
      );
    },
  );
  return ok == true;
}

Widget _line(String k, String v, {bool bold = false}) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(children: [Expanded(child: Text(k)), Text(v, style: TextStyle(fontWeight: bold ? FontWeight.w900 : FontWeight.w700, fontSize: bold ? 16 : 14))]),
    );
