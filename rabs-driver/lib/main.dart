import 'package:flutter/material.dart';

import '../core/session.dart';
import '../core/theme.dart';
import '../features/auth/login_page.dart';
import '../features/home/home_page.dart';
import '../features/profile/profile_page.dart';
import '../features/routes/routes_page.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final session = Session.instance;
  await session.bootstrap();
  runApp(RabsDriverApp(session: session));
}

class RabsDriverApp extends StatelessWidget {
  const RabsDriverApp({super.key, required this.session});
  final Session session;

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'RABS Driver',
      debugShowCheckedModeBanner: false,
      theme: RabsTheme.light(),
      home: ListenableBuilder(
        listenable: session,
        builder: (context, _) {
          if (session.loading) {
            return const Scaffold(body: Center(child: CircularProgressIndicator()));
          }
          return session.isLoggedIn ? const HomeShell() : const LoginPage();
        },
      ),
    );
  }
}

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;

  static const _pages = [HomePage(), RoutesPage(), ProfilePage()];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: IndexedStack(index: _index, children: _pages),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Home'),
          NavigationDestination(icon: Icon(Icons.route_outlined), selectedIcon: Icon(Icons.route), label: 'Routes'),
          NavigationDestination(icon: Icon(Icons.person_outline), selectedIcon: Icon(Icons.person), label: 'Profile'),
        ],
      ),
    );
  }
}
