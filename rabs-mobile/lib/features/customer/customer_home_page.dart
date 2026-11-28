import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/api_client.dart';
import '../../core/auth_state.dart';
import '../../core/rabs_repo.dart';
import '../../core/theme.dart';
import '../../shared/responsive.dart';
import '../../shared/widgets.dart';
import 'customer_order_page.dart';

class CustomerHomePage extends ConsumerStatefulWidget {
  const CustomerHomePage({super.key});

  @override
  ConsumerState<CustomerHomePage> createState() => _CustomerHomePageState();
}

class _CustomerHomePageState extends ConsumerState<CustomerHomePage> {
  Map<String, dynamic>? _me;
  List<dynamic> _jobs = [];
  List<Map<String, dynamic>> _orders = [];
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
      final me = await dio.portalGet('/me') as Map<String, dynamic>;
      final jobs = await dio.portalGet('/jobs');
      final orders = await ref.read(rabsRepoProvider).portalOrders();
      if (!mounted) return;
      setState(() {
        _me = me;
        _jobs = jobs is List ? jobs : (jobs['jobs'] as List? ?? []);
        _orders = orders;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = apiErrorMessage(e);
        _loading = false;
      });
    }
  }

  Future<void> _signOut() async {
    final ok = await confirmAction(
      context,
      title: 'Sign out?',
      body: 'You will need a new login code next time.',
      confirmLabel: 'Sign out',
      destructive: true,
    );
    if (ok) await ref.read(authProvider.notifier).logout();
  }

  Widget _jobCard(Map j) {
    final st = asMap(j['status']);
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: ListTile(
        minVerticalPadding: 12,
        title: Text(nz(j['jobNumber'], 'Job'), style: const TextStyle(fontWeight: FontWeight.w800)),
        subtitle: Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text(joinClean([nz(j['siteAddress'], '')])),
        ),
        trailing: Row(mainAxisSize: MainAxisSize.min, children: [
          StatusChip(label: nz(st['label'] ?? j['statusLabel'] ?? humanStatus(j['status']), 'In progress'), code: st['code']?.toString() ?? (j['status'] is String ? j['status'] as String : null), colorHex: (st['color'] ?? j['statusColor'])?.toString(), textHex: (st['textColor'] ?? j['statusTextColor'])?.toString(), dense: true),
          const SizedBox(width: 4),
          const Icon(Icons.chevron_right, color: RabsTheme.brand),
        ]),
        onTap: () => context.push('/customer/jobs/${j['id']}'),
      ),
    );
  }

  Widget _orderCard(Map<String, dynamic> o) {
    final job = asMap(o['job']).isEmpty ? o : asMap(o['job']);
    final id = o['id'] ?? job['id'];
    final tracking = nz(shipField(o, 'shippingTrackingNumber'), '');
    final method = nz(shipField(o, 'shippingMethod'), '');
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: ListTile(
        minVerticalPadding: 12,
        leading: const Icon(Icons.local_shipping_outlined, color: RabsTheme.brandDark),
        title: Text(nz(job['jobNumber'] ?? o['orderNumber'], 'Order'), style: const TextStyle(fontWeight: FontWeight.w800)),
        subtitle: Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text(joinClean([method, tracking.isEmpty ? null : 'Tracking $tracking'])),
        ),
        trailing: Row(mainAxisSize: MainAxisSize.min, children: [
          shippingChip(o),
          const SizedBox(width: 4),
          const Icon(Icons.chevron_right, color: RabsTheme.brand),
        ]),
        onTap: () => context.push('/customer/orders/$id'),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authProvider).user;
    return Scaffold(
      body: SafeArea(
        child: RefreshIndicator(
          onRefresh: _load,
          child: PageBody(
            maxWidth: 1000,
            children: [
              BrandHeader(
                subtitle: nz(_me?['name'] ?? user?.displayName, 'Your RABS jobs'),
                trailing: IconButton(tooltip: 'Sign out', onPressed: _signOut, icon: const Icon(Icons.logout, color: RabsTheme.brandDark)),
              ),
              const SizedBox(height: 14),
              const GuideBanner(
                title: 'Your job progress',
                body: 'Tap a job to see where we are — measure, quote, deposit, fitting and completion. Orders below show delivery and tracking.',
                icon: Icons.home_work_outlined,
              ),
              const SizedBox(height: 14),
              if (_error != null) ErrorBanner(_error!, onRetry: _load),
              if (_loading) const Padding(padding: EdgeInsets.all(40), child: Center(child: CircularProgressIndicator())),
              if (!_loading && _jobs.isEmpty && _error == null)
                const EmptyState(
                  'No jobs on your account yet',
                  hint: 'If you expected to see a quotation, check you signed in with the same phone or email that is on the paperwork.',
                  icon: Icons.folder_open_outlined,
                ),
              if (!_loading)
                TwoColumn(
                  left: [
                    if (_jobs.isNotEmpty) const _SectionLabel('Your jobs'),
                    for (final j in _jobs) _jobCard(j as Map),
                  ],
                  right: [
                    if (_orders.isNotEmpty) const _SectionLabel('Orders & delivery'),
                    for (final o in _orders) _orderCard(o),
                  ],
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SectionLabel extends StatelessWidget {
  const _SectionLabel(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(2, 4, 2, 8),
        child: Text(text, style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 16, color: RabsTheme.ink)),
      );
}
