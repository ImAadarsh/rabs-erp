import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:signature/signature.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';
import '../map/map_page.dart';

class StopPage extends StatefulWidget {
  const StopPage({super.key, required this.stopId});
  final String stopId;

  @override
  State<StopPage> createState() => _StopPageState();
}

class _StopPageState extends State<StopPage> {
  Map<String, dynamic>? _stop;
  bool _loading = true;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final d = await ApiClient.instance.get('/api/driver/stops/${widget.stopId}');
      setState(() => _stop = (d as Map).cast<String, dynamic>());
    } catch (e) {
      _error = e.toString();
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _setStatus(String status) async {
    setState(() => _busy = true);
    try {
      await ApiClient.instance.patch('/api/driver/stops/${widget.stopId}/status', body: {'status': status});
      if (mounted) showSnack(context, 'Marked ${status.replaceAll('_', ' ')}');
      await _load();
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _takePhoto() async {
    final picker = ImagePicker();
    final x = await picker.pickImage(source: ImageSource.camera, maxWidth: 1600);
    if (x == null) return;
    setState(() => _busy = true);
    try {
      final bytes = await x.readAsBytes();
      final url = await ApiClient.instance.uploadPhoto(bytes, 'proof_${DateTime.now().millisecondsSinceEpoch}.jpg');
      await ApiClient.instance.post('/api/driver/stops/${widget.stopId}/photos', body: {'photoUrl': url, 'kind': 'after'});
      if (mounted) showSnack(context, 'Photo saved');
      await _load();
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _captureSignature() async {
    final bytes = await showModalBottomSheet<Uint8List>(
      context: context,
      isScrollControlled: true,
      builder: (context) => const _SignatureSheet(),
    );
    if (bytes == null) return;
    setState(() => _busy = true);
    try {
      final url = await ApiClient.instance.uploadPhoto(bytes, 'signature_${DateTime.now().millisecondsSinceEpoch}.png');
      await ApiClient.instance.post('/api/driver/stops/${widget.stopId}/signature', body: {'signatureUrl': url});
      if (mounted) showSnack(context, 'Signature saved');
      await _load();
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _call() async {
    final phone = _stop?['phone'];
    if (phone != null) {
      final uri = Uri(scheme: 'tel', path: phone.toString());
      if (await canLaunchUrl(uri)) await launchUrl(uri);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return Scaffold(appBar: AppBar(), body: const Center(child: CircularProgressIndicator()));
    if (_error != null) return Scaffold(appBar: AppBar(), body: Center(child: Text(_error!, style: const TextStyle(color: Colors.red))));

    final stop = _stop!;
    final address = [stop['addressLine1'], stop['addressLine2'], stop['city'], stop['postalCode']].where((e) => e != null).join(', ');
    final items = (stop['items'] as List?) ?? [];
    final photos = (stop['photos'] as List?) ?? [];

    return Scaffold(
      appBar: AppBar(title: Text(stop['customerName'] ?? 'Stop')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Row(
            children: [
              StatusChip(stop['status'] ?? 'pending'),
              const SizedBox(width: 10),
              if (stop['scheduledTime'] != null) Text('Due ${fmtDateTime(stop['scheduledTime'] as String?)}', style: TextStyle(color: Colors.grey.shade600, fontSize: 12)),
            ],
          ),
          const SizedBox(height: 12),

          // Address
          SectionCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(address, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                if (stop['phone'] != null) ...[
                  const SizedBox(height: 4),
                  Text('Phone: ${stop['phone']}', style: TextStyle(color: Colors.grey.shade600)),
                ],
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(child: FilledButton.tonalIcon(onPressed: _call, icon: const Icon(Icons.call), label: const Text('Call'))),
                    const SizedBox(width: 10),
                    Expanded(
                      child: FilledButton.tonalIcon(
                        onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => MapPage(stops: [stop], routeName: 'Navigate'))),
                        icon: const Icon(Icons.navigation),
                        label: const Text('Navigate'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),

          // Items
          if (items.isNotEmpty)
            SectionCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('To deliver', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 8),
                  ...items.map((i) {
                    final m = i as Map<String, dynamic>;
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        children: [
                          Expanded(child: Text('${m['name']}${m['variantName'] != null ? ' — ${m['variantName']}' : ''}')),
                          Text('× ${m['quantity']}', style: const TextStyle(fontWeight: FontWeight.w600)),
                        ],
                      ),
                    );
                  }),
                ],
              ),
            ),

          // Proof of delivery
          SectionCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Proof of delivery', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                const SizedBox(height: 12),
                if (photos.isNotEmpty) ...[
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: photos.map((p) {
                      final m = p as Map<String, dynamic>;
                      return ClipRRect(
                        borderRadius: BorderRadius.circular(10),
                        child: Image.network(m['url'] as String, width: 80, height: 80, fit: BoxFit.cover),
                      );
                    }).toList(),
                  ),
                  const SizedBox(height: 12),
                ],
                if (stop['signatureUrl'] != null) ...[
                  ClipRRect(
                    borderRadius: BorderRadius.circular(10),
                    child: Image.network(stop['signatureUrl'] as String, height: 90, fit: BoxFit.contain),
                  ),
                  const SizedBox(height: 12),
                ],
                Row(
                  children: [
                    Expanded(child: FilledButton.tonalIcon(onPressed: _busy ? null : _takePhoto, icon: const Icon(Icons.photo_camera), label: const Text('Photo'))),
                    const SizedBox(width: 10),
                    Expanded(child: FilledButton.tonalIcon(onPressed: _busy ? null : _captureSignature, icon: const Icon(Icons.draw), label: const Text('Signature'))),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),

          // Status actions
          Row(
            children: [
              Expanded(child: OutlinedButton(onPressed: _busy ? null : () => _setStatus('arrived'), child: const Text('Arrived'))),
              const SizedBox(width: 8),
              Expanded(child: OutlinedButton(onPressed: _busy ? null : () => _setStatus('failed'), child: const Text('Failed'))),
            ],
          ),
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: _busy ? null : () => _setStatus('delivered'),
            style: FilledButton.styleFrom(backgroundColor: const Color(0xFF15803D)),
            icon: const Icon(Icons.check_circle),
            label: const Text('Mark delivered'),
          ),
        ],
      ),
    );
  }
}

class _SignatureSheet extends StatefulWidget {
  const _SignatureSheet();

  @override
  State<_SignatureSheet> createState() => _SignatureSheetState();
}

class _SignatureSheetState extends State<_SignatureSheet> {
  final _controller = SignatureController(
    penStrokeWidth: 3,
    penColor: const Color(0xFF1A1816),
    exportBackgroundColor: Colors.white,
  );

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text('Customer signature', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
              const SizedBox(height: 12),
              Container(
                height: 200,
                decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFFE5E2DE))),
                child: Signature(controller: _controller, backgroundColor: Colors.white),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  TextButton(onPressed: () => _controller.clear(), child: const Text('Clear')),
                  const Spacer(),
                  FilledButton(
                    onPressed: () async {
                      final bytes = await _controller.toPngBytes();
                      if (bytes != null && bytes.isNotEmpty && context.mounted) {
                        Navigator.of(context).pop(bytes);
                      }
                    },
                    child: const Text('Save'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
