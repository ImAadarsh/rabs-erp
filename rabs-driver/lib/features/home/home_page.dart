import 'package:flutter/material.dart';

import '../../core/api_client.dart';
import '../../core/location_service.dart';
import '../../core/session.dart';
import '../../shared/widgets.dart';
import '../routes/routes_page.dart';

class HomePage extends StatefulWidget {
  const HomePage({super.key});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  bool _onShift = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _loadShift();
  }

  Future<void> _loadShift() async {
    try {
      final s = await ApiClient.instance.get('/api/driver/shift');
      if (mounted) {
        setState(() => _onShift = s['onShift'] == true);
        if (_onShift) {
          LocationService.instance.start();
        } else {
          LocationService.instance.stop();
        }
      }
    } catch (_) {}
  }

  Future<void> _toggleShift() async {
    setState(() => _busy = true);
    try {
      if (_onShift) {
        await ApiClient.instance.post('/api/driver/shift/clock-out');
        LocationService.instance.stop();
      } else {
        await ApiClient.instance.post('/api/driver/shift/clock-in');
        LocationService.instance.start();
      }
      await _loadShift();
      if (mounted) showSnack(context, _onShift ? 'Clocked out' : 'Clocked in');
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final driver = Session.instance.driver;
    final stats = driver?['stats'] as Map<String, dynamic>? ?? const {};

    return Scaffold(
      appBar: AppBar(title: const Text('RABS Driver')),
      body: RefreshIndicator(
        onRefresh: () async {
          await Session.instance.refreshDriver();
          await _loadShift();
        },
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            // Greeting + shift
            SectionCard(
              child: Row(
                children: [
                  ClipOval(
                    child: Image.asset('assets/brand/rabs-circle.png', width: 52, height: 52, fit: BoxFit.cover),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '${driver?['firstName'] ?? ''} ${driver?['lastName'] ?? ''}'.trim(),
                          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
                        ),
                        if (driver?['vehicleType'] != null)
                          Text(
                            '${driver?['vehicleType']}${driver?['vehicleRegistration'] != null ? ' · ${driver?['vehicleRegistration']}' : ''}',
                            style: TextStyle(color: Colors.grey.shade600, fontSize: 13),
                          ),
                      ],
                    ),
                  ),
                  FilledButton.tonal(
                    onPressed: _busy ? null : _toggleShift,
                    style: FilledButton.styleFrom(
                      backgroundColor: _onShift ? const Color(0xFF15803D) : null,
                      foregroundColor: _onShift ? Colors.white : null,
                    ),
                    child: Text(_onShift ? 'Clock out' : 'Clock in'),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),

            // Stats
            Row(
              children: [
                _StatTile(value: '${stats['delivered'] ?? 0}', label: 'Delivered'),
                const SizedBox(width: 10),
                _StatTile(value: '${stats['distanceKm'] ?? 0}', label: 'km today'),
                const SizedBox(width: 10),
                _StatTile(value: '${stats['hoursWorked'] ?? 0}', label: 'hours'),
              ],
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                _StatTile(value: '${stats['totalDeliveries'] ?? 0}', label: 'Total assigned'),
                const SizedBox(width: 10),
                _StatTile(value: stats['onTimePercent'] != null ? '${stats['onTimePercent']}%' : '—', label: 'On time'),
                const SizedBox(width: 10),
                _StatTile(value: '${stats['failed'] ?? 0}', label: 'Failed'),
              ],
            ),
            const SizedBox(height: 20),

            SectionCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Start your day', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 6),
                  Text(
                    'Open Routes to see the deliveries assigned to you, navigate to each stop and capture proof of delivery.',
                    style: TextStyle(color: Colors.grey.shade600),
                  ),
                  const SizedBox(height: 12),
                  FilledButton.icon(
                    onPressed: () {
                      // Switch to the routes tab via the shell.
                      Navigator.of(context).push(MaterialPageRoute(builder: (_) => const RoutesPage()));
                    },
                    icon: const Icon(Icons.route),
                    label: const Text('View my routes'),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _StatTile extends StatelessWidget {
  const _StatTile({required this.value, required this.label});
  final String value;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 16),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: const Color(0xFFE5E2DE)),
        ),
        child: Column(
          children: [
            Text(value, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
            const SizedBox(height: 2),
            Text(label, style: TextStyle(fontSize: 11, color: Colors.grey.shade500)),
          ],
        ),
      ),
    );
  }
}
