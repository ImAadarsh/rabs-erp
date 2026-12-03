class AppConfig {
  AppConfig._();

  /// Base URL of the RABS API (override at build/run time with
  /// `--dart-define=API_BASE=https://api.rabsinteriors.app`).
  static const String apiBase = String.fromEnvironment(
    'API_BASE',
    defaultValue: 'https://api.rabsinteriors.app',
  );

  /// Google Maps API key (override with `--dart-define=GOOGLE_MAPS_API_KEY=…`).
  static const String googleMapsApiKey = String.fromEnvironment(
    'GOOGLE_MAPS_API_KEY',
    defaultValue: '',
  );
}
