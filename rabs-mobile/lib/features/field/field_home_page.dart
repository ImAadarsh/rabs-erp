import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api_client.dart';
import '../../core/auth_state.dart';
import '../../core/theme.dart';
import '../../shared/responsive.dart';
import '../../shared/widgets.dart';

class FieldHomePage extends ConsumerStatefulWidget {
  const FieldHomePage({super.key, this.embeddedInStaff = false});
  final bool embeddedInStaff;

  @override
  ConsumerState<FieldHomePage> createState() => _FieldHomePageState();
}

class _FieldHomePageState extends ConsumerState<FieldHomePage> {
  String _scope = 'today';
  List<dynamic>? _rows;
  String? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final dio = ref.read(dioProvider);
      final data = await dio.rabsGet('/my-work', query: {'scope': _scope});
      setState(() {
        _rows = data is List ? data : [];
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _error = apiErrorMessage(e);
        _loading = false;
      });
    }
  }

  String _workPath(Map w) {
    final jobId = '${w['jobId']}';
    final id = '${w['id']}';
    return widget.embeddedInStaff ? '/staff/jobs/$jobId/work/$id' : '/field/jobs/$jobId/work/$id';
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authProvider).user;
    final body = PageBody(
      onRefresh: _load,
      maxWidth: 900,
      children: [
          if (!widget.embeddedInStaff) ...[
            BrandHeader(
              subtitle: 'Hi ${nz(user?.displayName, 'fitter')} — your fittings & deliveries',
              trailing: IconButton(
                tooltip: 'Sign out',
                onPressed: () async {
                  final ok = await confirmAction(
                    context,
                    title: 'Sign out?',
                    body: 'You will need your work login again.',
                    confirmLabel: 'Sign out',
                    destructive: true,
                  );
                  if (ok) await ref.read(authProvider.notifier).logout();
                },
                icon: const Icon(Icons.logout, color: RabsTheme.brandDark),
              ),
            ),
            const SizedBox(height: 12),
            const GuideBanner(
              title: 'On site',
              body: 'Open a booking → complete the checklist → take before/after photos → capture the customer signature → mark complete.',
              icon: Icons.handyman_outlined,
            ),
            const SizedBox(height: 12),
          ],
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'today', label: Text('Today')),
              ButtonSegment(value: 'upcoming', label: Text('Upcoming')),
              ButtonSegment(value: 'all', label: Text('All')),
            ],
            selected: {_scope},
            onSelectionChanged: (s) {
              setState(() => _scope = s.first);
              _load();
            },
          ),
          const SizedBox(height: 16),
          if (_error != null) ErrorBanner(_error!, onRetry: _load),
          if (_loading)
            const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator()))
          else if ((_rows ?? []).isEmpty)
            EmptyState(
              _scope == 'today' ? 'Nothing booked for you today' : 'No jobs assigned to you',
              hint: 'When office books a fitting or delivery to you, it appears here. Pull down to refresh.',
              icon: Icons.event_available_outlined,
            )
          else
            ..._groupByDay(_rows!).entries.expand((e) => [
                  Padding(
                    padding: const EdgeInsets.only(top: 8, bottom: 6),
                    child: Text(fmtDate(e.key), style: TextStyle(fontWeight: FontWeight.w800, color: Colors.grey.shade600, fontSize: 13)),
                  ),
                  ...e.value.map((w) => _WorkCard(work: w, onTap: () => context.push(_workPath(w as Map)))),
                ]),
      ],
    );

    if (widget.embeddedInStaff) return body;
    return Scaffold(body: SafeArea(child: body));
  }

  Map<String, List<dynamic>> _groupByDay(List rows) {
    final map = <String, List<dynamic>>{};
    for (final r in rows) {
      final d = '${(r as Map)['scheduledDate']}'.substring(0, 10);
      map.putIfAbsent(d, () => []).add(r);
    }
    return map;
  }
}

class _WorkCard extends StatelessWidget {
  const _WorkCard({required this.work, required this.onTap});
  final dynamic work;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final w = work as Map;
    final fitting = w['type'] == 'fitting';
    final status = '${w['status'] ?? ''}';
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  color: fitting ? RabsTheme.brand.withValues(alpha: 0.15) : Colors.blue.shade50,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(fitting ? Icons.handyman : Icons.local_shipping, color: fitting ? RabsTheme.brand : Colors.blue.shade700),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(child: Text(nz(w['customerName'], 'Customer'), style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16), overflow: TextOverflow.ellipsis)),
                        StatusChip(
                          label: humanStatus(status),
                          dense: true,
                          colorHex: status == 'complete'
                              ? '#16A34A'
                              : status == 'in_progress'
                                  ? '#F59E0B'
                                  : status == 'cancelled'
                                      ? '#6B7280'
                                      : '#4F46E5',
                          textHex: status == 'in_progress' ? '#111827' : '#FFFFFF',
                        ),
                      ],
                    ),
                    Text(
                      joinClean([humanStatus(w['type']), nz(w['startTime'], '').isNotEmpty ? nz(w['startTime']) : nz(w['slot'], 'Any time'), w['jobNumber']]),
                      style: TextStyle(color: Colors.grey.shade600, fontSize: 13),
                    ),
                    if (nz(w['address'], '').isNotEmpty)
                      Text(nz(w['address']), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
                  ],
                ),
              ),
              const Icon(Icons.chevron_right),
            ],
          ),
        ),
      ),
    );
  }
}
