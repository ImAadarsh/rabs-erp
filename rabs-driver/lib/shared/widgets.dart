import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../core/theme.dart';

Color stopStatusColor(String status) {
  switch (status) {
    case 'delivered':
      return const Color(0xFF15803D);
    case 'failed':
      return const Color(0xFFDC2626);
    case 'arrived':
      return const Color(0xFF7C3AED);
    case 'in_progress':
      return const Color(0xFFF59E0B);
    case 'en_route':
      return const Color(0xFF0EA5E9);
    case 'skipped':
    case 'cancelled':
      return const Color(0xFF6B7280);
    default:
      return const Color(0xFFCBD5E1);
  }
}

class StatusChip extends StatelessWidget {
  const StatusChip(this.status, {super.key});
  final String status;

  @override
  Widget build(BuildContext context) {
    final bg = stopStatusColor(status);
    final fg = (status == 'pending' || status == 'in_progress') ? const Color(0xFF111827) : Colors.white;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
      child: Text(
        status.replaceAll('_', ' '),
        style: TextStyle(color: fg, fontSize: 11, fontWeight: FontWeight.w600),
      ),
    );
  }
}

class SectionCard extends StatelessWidget {
  const SectionCard({super.key, required this.child, this.padding = const EdgeInsets.all(16)});
  final Widget child;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    return Card(child: Padding(padding: padding, child: child));
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, this.subtitle});
  final IconData icon;
  final String title;
  final String? subtitle;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.all(32),
      child: Column(
        children: [
          Icon(icon, size: 44, color: Colors.grey.shade300),
          const SizedBox(height: 12),
          Text(title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
          if (subtitle != null) ...[
            const SizedBox(height: 4),
            Text(subtitle!, textAlign: TextAlign.center, style: TextStyle(color: Colors.grey.shade500)),
          ],
        ],
      ),
    );
  }
}

void showSnack(BuildContext context, String message, {bool error = false}) {
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Text(message),
      backgroundColor: error ? RabsTheme.crimson : const Color(0xFF1A1816),
      behavior: SnackBarBehavior.floating,
    ),
  );
}

String fmtDate(String? v) {
  if (v == null || v.isEmpty) return '—';
  final d = DateTime.tryParse(v);
  if (d == null) return v;
  return DateFormat('EEE, d MMM').format(d);
}

String fmtDateTime(String? v) {
  if (v == null || v.isEmpty) return '—';
  final d = DateTime.tryParse(v);
  if (d == null) return v;
  return DateFormat('EEE, d MMM · HH:mm').format(d);
}

String fmtMoney(num? v) {
  if (v == null) return '—';
  return '£${v.toStringAsFixed(2)}';
}
