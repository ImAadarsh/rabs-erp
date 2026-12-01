import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/api_client.dart';
import '../core/meta_provider.dart';
import '../core/rabs_repo.dart';
import '../core/theme.dart';
import 'forms.dart';
import 'pdf_download.dart';
import 'widgets.dart';

/// "Print / share" options for a quote or invoice:
/// hide measurements, hide customer details, then send by email and/or WhatsApp.
///
/// [doc] is `quote` (id = quote id) or `invoice` (id = job id).
/// [onSent] runs after a successful send so the caller can refresh.
Future<void> showShareSheet(
  BuildContext context,
  WidgetRef ref, {
  required String doc,
  required String id,
  required String docLabel, // e.g. "Quotation Q-0012"
  String? customerEmail,
  String? customerPhone,
  VoidCallback? onSent,
  VoidCallback? onPreview,
}) async {
  final meta = await ref.read(rabsMetaProvider.future);
  final defaults = asMap(asMap(meta?['settings'])['printDefaults'] ?? meta?['printDefaults']);
  final notify = asMap(meta?['notifyChannels']);
  final whatsappConfigured = notify['whatsapp'] == true;
  final emailConfigured = notify.isEmpty || notify['email'] != false;
  var hideMeasurements = defaults['hideMeasurements'] == true;
  var hideCustomer = defaults['hideCustomerDetails'] == true;
  String? busy; // 'email' | 'whatsapp' | 'both' | 'download'
  String? error;
  List<String> results = [];
  if (!context.mounted) return;

  final repo = ref.read(rabsRepoProvider);
  final isQuote = doc == 'quote';

  Future<void> downloadPdf(StateSetter setLocal) async {
    setLocal(() {
      busy = 'download';
      error = null;
      results = [];
    });
    try {
      final bytes = isQuote
          ? await repo.quotePdfBytes(id, hideMeasurements: hideMeasurements, hideCustomerDetails: hideCustomer)
          : await repo.invoicePdfBytes(id, hideMeasurements: hideMeasurements, hideCustomerDetails: hideCustomer);
      final msg = await saveAndOpenPdf(bytes, '$docLabel.pdf');
      setLocal(() {
        busy = null;
        results = [msg];
      });
    } catch (e) {
      setLocal(() {
        busy = null;
        error = apiErrorMessage(e);
      });
    }
  }

  Future<void> send(BuildContext ctx, StateSetter setLocal, bool email, bool whatsapp) async {
    final channels = [if (email) 'email', if (whatsapp) 'WhatsApp'].join(' and ');
    final to = [
      if (email) nz(customerEmail, 'the customer’s email'),
      if (whatsapp) nz(customerPhone, 'the customer’s phone'),
    ].join(' / ');
    final ok = await confirmAction(
      ctx,
      title: 'Send $docLabel?',
      body: 'This sends the PDF by $channels to $to.'
          '${hideMeasurements ? '\n• Measurements will be hidden.' : ''}'
          '${hideCustomer ? '\n• Customer details will be hidden.' : ''}',
      confirmLabel: 'Send now',
    );
    if (!ok) return;
    setLocal(() {
      busy = email && whatsapp ? 'both' : (email ? 'email' : 'whatsapp');
      error = null;
      results = [];
    });
    try {
      final r = isQuote
          ? await repo.sendQuote(id, email: email, whatsapp: whatsapp, hideMeasurements: hideMeasurements, hideCustomerDetails: hideCustomer)
          : await repo.sendInvoice(id, email: email, whatsapp: whatsapp, hideMeasurements: hideMeasurements, hideCustomerDetails: hideCustomer);
      final n = asMap(r['notifications']);
      final out = <String>[];
      String outcome(String name, Object? v, bool wanted) {
        if (!wanted) return '';
        if (v == null) return '$name: sent';
        if (v is bool) return v ? '$name: sent ✓' : '$name: not sent';
        if (v is Map) {
          final sent = v['sent'] == true || v['ok'] == true || v['status'] == 'sent';
          final reason = nz(v['reason'] ?? v['message'] ?? v['error'], '');
          return sent ? '$name: sent ✓' : '$name: not sent${reason.isEmpty ? '' : ' — ${_friendlyReason(reason)}'}';
        }
        return '$name: ${nz(v, 'sent')}';
      }

      final e = outcome('Email', n['email'], email);
      final w = outcome('WhatsApp', n['whatsapp'], whatsapp);
      if (e.isNotEmpty) out.add(e);
      if (w.isNotEmpty) out.add(w);
      setLocal(() {
        busy = null;
        results = out.isEmpty ? ['Sent ✓'] : out;
      });
      onSent?.call();
    } catch (e) {
      setLocal(() {
        busy = null;
        error = apiErrorMessage(e);
      });
    }
  }

  await showRabsSheet<void>(
    context,
    title: 'Print & share',
    subtitle: docLabel,
    maxWidth: 560,
    builder: (ctx, setLocal) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 4),
        Container(
          decoration: BoxDecoration(color: RabsTheme.gold.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(14)),
          child: Column(
            children: [
              SwitchListTile(
                title: const Text('Hide measurements', style: TextStyle(fontWeight: FontWeight.w700)),
                subtitle: const Text('Room sizes and areas are left off the document'),
                value: hideMeasurements,
                onChanged: busy != null ? null : (v) => setLocal(() => hideMeasurements = v),
              ),
              const Divider(height: 1),
              SwitchListTile(
                title: const Text('Hide customer details', style: TextStyle(fontWeight: FontWeight.w700)),
                subtitle: const Text('Name, address, phone and email are left off'),
                value: hideCustomer,
                onChanged: busy != null ? null : (v) => setLocal(() => hideCustomer = v),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        if (onPreview != null)
          OutlinedButton.icon(
            onPressed: busy != null
                ? null
                : () {
                    Navigator.pop(ctx);
                    onPreview();
                  },
            icon: const Icon(Icons.visibility_outlined),
            label: const Text('Preview with letterhead'),
          ),
        if (onPreview != null) const SizedBox(height: 10),
        OutlinedButton.icon(
          onPressed: busy != null ? null : () => downloadPdf(setLocal),
          icon: busy == 'download'
              ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
              : const Icon(Icons.download_outlined),
          label: Text(busy == 'download' ? 'Downloading PDF…' : 'Download ${isQuote ? 'quote' : 'invoice'} PDF'),
        ),
        const SizedBox(height: 10),
        if (emailConfigured) ...[
          FilledButton.icon(
            onPressed: busy != null ? null : () => send(ctx, setLocal, true, false),
            icon: busy == 'email' ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.email_outlined),
            label: Text(busy == 'email' ? 'Sending email…' : 'Send ${isQuote ? 'quote' : 'invoice'} by email'),
          ),
          const SizedBox(height: 10),
        ],
        if (whatsappConfigured) ...[
          FilledButton.icon(
            style: FilledButton.styleFrom(backgroundColor: const Color(0xFF128C7E), disabledBackgroundColor: const Color(0xFF128C7E).withValues(alpha: 0.35)),
            onPressed: busy != null ? null : () => send(ctx, setLocal, false, true),
            icon: busy == 'whatsapp' ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.chat_outlined),
            label: Text(busy == 'whatsapp' ? 'Sending WhatsApp…' : 'Send ${isQuote ? 'quote' : 'invoice'} by WhatsApp'),
          ),
          const SizedBox(height: 10),
          if (emailConfigured)
            OutlinedButton.icon(
              onPressed: busy != null ? null : () => send(ctx, setLocal, true, true),
              icon: const Icon(Icons.send_outlined),
              label: const Text('Send by both'),
            ),
        ],
        if (error != null) ...[const SizedBox(height: 12), ErrorBanner(error!)],
        if (results.isNotEmpty) ...[
          const SizedBox(height: 12),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: const Color(0xFFDCFCE7), borderRadius: BorderRadius.circular(12)),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Result', style: TextStyle(fontWeight: FontWeight.w900, color: Color(0xFF166534))),
                for (final r in results) Text(r, style: const TextStyle(color: Color(0xFF166534), fontWeight: FontWeight.w600)),
              ],
            ),
          ),
        ],
      ],
    ),
  );
}

String _friendlyReason(String raw) {
  final r = raw.toLowerCase();
  if (r.contains('not configured') || r.contains('unconfigured') || r.contains('no provider')) return 'not set up on the server yet';
  if (r.contains('phone')) return 'the customer has no valid phone number';
  if (r.contains('email')) return 'the customer has no email address';
  return raw;
}
