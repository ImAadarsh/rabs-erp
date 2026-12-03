import 'package:flutter/material.dart';

import '../../core/api_client.dart';
import '../../core/session.dart';
import '../../shared/widgets.dart';

class ProfilePage extends StatefulWidget {
  const ProfilePage({super.key});

  @override
  State<ProfilePage> createState() => _ProfilePageState();
}

class _ProfilePageState extends State<ProfilePage> {
  final _firstName = TextEditingController();
  final _lastName = TextEditingController();
  final _phone = TextEditingController();
  final _vehicleType = TextEditingController();
  final _vehicleRegistration = TextEditingController();
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    final d = Session.instance.driver;
    _firstName.text = d?['firstName'] ?? '';
    _lastName.text = d?['lastName'] ?? '';
    _phone.text = d?['phone'] ?? '';
    _vehicleType.text = d?['vehicleType'] ?? '';
    _vehicleRegistration.text = d?['vehicleRegistration'] ?? '';
  }

  @override
  void dispose() {
    _firstName.dispose();
    _lastName.dispose();
    _phone.dispose();
    _vehicleType.dispose();
    _vehicleRegistration.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      await ApiClient.instance.patch('/api/driver/me', body: {
        'firstName': _firstName.text.trim(),
        'lastName': _lastName.text.trim(),
        'phone': _phone.text.trim(),
        'vehicleType': _vehicleType.text.trim(),
        'vehicleRegistration': _vehicleRegistration.text.trim(),
      });
      await Session.instance.refreshDriver();
      if (mounted) showSnack(context, 'Profile saved');
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final d = Session.instance.driver;
    final stats = d?['stats'] as Map<String, dynamic>? ?? const {};

    return Scaffold(
      appBar: AppBar(title: const Text('Profile')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          SectionCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Driver details', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                if (d?['email'] != null) Text(d!['email'] as String, style: TextStyle(color: Colors.grey.shade600)),
                if (d?['licenseNumber'] != null) Text('Licence: ${d?['licenseNumber']}', style: TextStyle(color: Colors.grey.shade600)),
                const SizedBox(height: 16),
                TextField(controller: _firstName, decoration: const InputDecoration(labelText: 'First name')),
                const SizedBox(height: 12),
                TextField(controller: _lastName, decoration: const InputDecoration(labelText: 'Last name')),
                const SizedBox(height: 12),
                TextField(controller: _phone, decoration: const InputDecoration(labelText: 'Phone'), keyboardType: TextInputType.phone),
                const SizedBox(height: 12),
                TextField(controller: _vehicleType, decoration: const InputDecoration(labelText: 'Vehicle type')),
                const SizedBox(height: 12),
                TextField(controller: _vehicleRegistration, decoration: const InputDecoration(labelText: 'Vehicle registration')),
                const SizedBox(height: 16),
                FilledButton(onPressed: _busy ? null : _save, child: const Text('Save profile')),
              ],
            ),
          ),
          const SizedBox(height: 12),
          SectionCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('My stats', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                const SizedBox(height: 12),
                _row('Delivered', '${stats['delivered'] ?? 0} / ${stats['totalDeliveries'] ?? 0}'),
                _row('Distance today', '${stats['distanceKm'] ?? 0} km'),
                _row('Hours worked', '${stats['hoursWorked'] ?? 0}'),
                _row('On time', stats['onTimePercent'] != null ? '${stats['onTimePercent']}%' : '—'),
              ],
            ),
          ),
          const SizedBox(height: 24),
          OutlinedButton.icon(
            onPressed: () => Session.instance.logout(),
            style: OutlinedButton.styleFrom(foregroundColor: const Color(0xFFA31F24), minimumSize: const Size.fromHeight(52)),
            icon: const Icon(Icons.logout),
            label: const Text('Sign out'),
          ),
        ],
      ),
    );
  }

  Widget _row(String label, String value) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        children: [
          Text(label, style: TextStyle(color: Colors.grey.shade600)),
          const Spacer(),
          Text(value, style: const TextStyle(fontWeight: FontWeight.w700)),
        ],
      ),
    );
  }
}
