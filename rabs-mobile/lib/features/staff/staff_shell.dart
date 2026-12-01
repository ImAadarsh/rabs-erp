import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/auth_state.dart';
import '../../core/theme.dart';
import '../../shared/widgets.dart';

class StaffShell extends ConsumerWidget {
  const StaffShell({super.key, required this.child});
  final Widget child;

  int _index(String loc) {
    if (loc.startsWith('/staff/diary')) return 2;
    if (loc.startsWith('/staff/work')) return 3;
    if (loc.startsWith('/staff/reports')) return 4;
    if (loc.startsWith('/staff/jobs') || loc.startsWith('/staff/new')) return 1;
    return 0;
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final loc = GoRouterState.of(context).uri.toString();
    final user = ref.watch(authProvider).user;
    final idx = _index(loc);
    void go(int i) {
      switch (i) {
        case 0:
          context.go('/staff');
        case 1:
          context.go('/staff/jobs');
        case 2:
          context.go('/staff/diary');
        case 3:
          context.go('/staff/work');
        case 4:
          context.go('/staff/reports');
      }
    }

    // Detail pages (job, measure, quote…) hide the shell chrome only on phones; on tablet/desktop
    // the navigation rail stays visible so the app feels like a proper desktop tool.
    final wide = MediaQuery.sizeOf(context).width >= 720;
    final onNewPage = loc.startsWith('/staff/new');
    final fab = user?.can('customers') == true && idx <= 1 && !onNewPage
        ? (wide
            ? FloatingActionButton.extended(
                onPressed: () => context.push('/staff/new'),
                backgroundColor: RabsTheme.brand,
                foregroundColor: Colors.white,
                icon: const Icon(Icons.add),
                label: const Text('New enquiry'),
                tooltip: 'Start a new customer enquiry and optional appointment',
              )
            : FloatingActionButton.small(
                onPressed: () => context.push('/staff/new'),
                backgroundColor: RabsTheme.brand,
                foregroundColor: Colors.white,
                tooltip: 'New enquiry',
                child: const Icon(Icons.add),
              ))
        : null;

    const items = <({IconData icon, IconData sel, String label, String tip})>[
      (icon: Icons.dashboard_outlined, sel: Icons.dashboard, label: 'Home', tip: 'Today’s overview and jobs that need action'),
      (icon: Icons.work_outline, sel: Icons.work, label: 'Jobs', tip: 'Search and open every job in the pipeline'),
      (icon: Icons.calendar_today_outlined, sel: Icons.calendar_today, label: 'Diary', tip: 'Appointments and visits by day'),
      (icon: Icons.handyman_outlined, sel: Icons.handyman, label: 'Field', tip: 'Fitting and delivery work assigned to you'),
      (icon: Icons.bar_chart_outlined, sel: Icons.bar_chart, label: 'Reports', tip: 'Sales, outstanding balances and schedule'),
    ];

    if (wide) {
      return Scaffold(
        body: Row(
          children: [
            SafeArea(
              child: NavigationRail(
                selectedIndex: idx,
                onDestinationSelected: go,
                labelType: NavigationRailLabelType.all,
                leading: const Padding(padding: EdgeInsets.only(top: 12, bottom: 12), child: BrandLogo(height: 44)),
                destinations: [
                  for (final it in items)
                    NavigationRailDestination(icon: Icon(it.icon), selectedIcon: Icon(it.sel), label: Text(it.label)),
                ],
              ),
            ),
            VerticalDivider(width: 1, thickness: 1, color: RabsTheme.brand.withValues(alpha: 0.08)),
            Expanded(child: child),
          ],
        ),
        floatingActionButton: fab,
      );
    }

    return Scaffold(
      body: child,
      bottomNavigationBar: NavigationBar(
        selectedIndex: idx,
        onDestinationSelected: go,
        destinations: [
          for (final it in items)
            NavigationDestination(icon: Icon(it.icon), selectedIcon: Icon(it.sel), label: it.label, tooltip: it.tip),
        ],
      ),
      floatingActionButton: fab,
    );
  }
}
