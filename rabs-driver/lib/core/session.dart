import 'package:flutter/foundation.dart';

import 'api_client.dart';

/// Global auth + driver state (singleton ChangeNotifier).
class Session extends ChangeNotifier {
  Session._();
  static final Session instance = Session._();

  Map<String, dynamic>? user;
  Map<String, dynamic>? driver;
  bool loading = true;

  bool get isLoggedIn => user != null;

  Future<void> bootstrap() async {
    final api = ApiClient.instance;
    await api.init();
    api.onUnauthorized = logout;

    if (api.accessToken != null) {
      try {
        final me = await api.get('/api/iam/me');
        user = (me['data'] as Map?)?.cast<String, dynamic>();
        await loadDriver();
      } catch (_) {
        await api.clearTokens();
        user = null;
      }
    }
    loading = false;
    notifyListeners();
  }

  Future<void> login(String email, String password) async {
    final api = ApiClient.instance;
    final res = await api.post('/api/iam/auth/login', body: {'email': email, 'password': password});
    await api.saveTokens(res['accessToken'] as String, res['refreshToken'] as String);
    user = (res['user'] as Map?)?.cast<String, dynamic>();
    await loadDriver();
    notifyListeners();
  }

  Future<void> loadDriver() async {
    try {
      final d = await ApiClient.instance.get('/api/driver/me');
      driver = (d as Map).cast<String, dynamic>();
    } catch (_) {
      driver = null;
    }
    notifyListeners();
  }

  Future<void> refreshDriver() => loadDriver();

  void logout() {
    ApiClient.instance.clearTokens();
    user = null;
    driver = null;
    notifyListeners();
  }
}
