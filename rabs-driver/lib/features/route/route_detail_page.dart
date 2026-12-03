import 'package:flutter/material.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';
import '../map/map_page.dart';
import '../stop/stop_page.dart';

class RouteDetailPage extends StatefulWidget {
  const RouteDetailPage({super.key, required this.routeId});
  final String routeId;

  @override
  State<RouteDetailPage> createState() => _RouteDetailPageState();
}

class _RouteDetailPageState extends State<RouteDetailPage> {
  Map<String, dynamic>? _route;
  List<dynamic> _stops = [];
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
      final data = await ApiClient.instance.get('/api/driver/routes/${widget.routeId}');
      setState(() {
        _route = (data as Map).cast<String, dynamic>();
        _stops = (_route!['stops'] as List?) ?? [];
      });
    } catch (e) {
      _error = e.toString();
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _action(String action) async {
    setState(() => _busy = true);
    try {
      await ApiClient.instance.post('/api/driver/routes/${widget.routeId}/$action');
      if (mounted) showSnack(context, action == 'start' ? 'Route started' : 'Route completed');
      await _load();
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(_route?['name'] ?? 'Route')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!, style: const TextStyle(color: Colors.red)))
              : Column(
                  children: [
                    // Header bar
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
                      child: Row(
                        children: [
                          Text(fmtDate(_route?['routeDate'] as String?), style: TextStyle(color: Colors.grey.shade600)),
                          const Spacer(),
                          StatusChip(_route?['status'] ?? 'planned'),
                        ],
                      ),
                    ),
                    // Actions
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      child: Row(
                        children: [
                          Expanded(
                            child: FilledButton.tonal(
                              onPressed: _busy ? null : () => _action('start'),
                              child: const Text('Start route'),
                            ),
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: FilledButton.tonal(
                              onPressed: _busy ? null : () => _action('complete'),
                              child: const Text('Complete'),
                            ),
                          ),
                          const SizedBox(width: 10),
                          IconButton.filledTonal(
                            onPressed: _stops.isEmpty
                                ? null
                                : () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => MapPage(stops: _stops, routeName: _route?['name'] ?? 'Route'))),
                            icon: const Icon(Icons.map),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 8),
                    Expanded(
                      child: _stops.isEmpty
                          ? const EmptyState(icon: Icons.place_outlined, title: 'No stops on this route')
                          : RefreshIndicator(
                              onRefresh: _load,
                              child: ListView.separated(
                                padding: const EdgeInsets.all(16),
                                itemCount: _stops.length,
                                separatorBuilder: (_, _) => const SizedBox(height: 10),
                                itemBuilder: (context, i) {
                                  final s = _stops[i] as Map<String, dynamic>;
                                  return _StopTile(
                                    stop: s,
                                    onTap: () async {
                                      await Navigator.of(context).push(
                                        MaterialPageRoute(builder: (_) => StopPage(stopId: s['id'].toString())),
                                      );
                                      _load();
                                    },
                                  );
                                },
                              ),
                            ),
                    ),
                  ],
                ),
    );
  }
}

class _StopTile extends StatelessWidget {
  const _StopTile({required this.stop, required this.onTap});
  final Map<String, dynamic> stop;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final address = [stop['addressLine1'], stop['city'], stop['postalCode']].where((e) => e != null).join(', ');
    return Card(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              Container(
                width: 30,
                height: 30,
                decoration: BoxDecoration(color: const Color(0xFFF0EEEA), borderRadius: BorderRadius.circular(999)),
                alignment: Alignment.center,
                child: Text('${stop['sequence'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(stop['customerName'] ?? 'Customer', style: const TextStyle(fontWeight: FontWeight.w600)),
                    if (address.isNotEmpty) Text(address, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: Colors.grey.shade600, fontSize: 12)),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              StatusChip(stop['status'] ?? 'pending'),
            ],
          ),
        ),
      ),
    );
  }
}
