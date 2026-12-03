import 'dart:async';

import 'package:geolocator/geolocator.dart';

import 'api_client.dart';
import 'config.dart';

/// Streams the driver's GPS position to the ERP every few seconds while on shift.
class LocationService {
  LocationService._();
  static final LocationService instance = LocationService._();

  Timer? _timer;
  bool _running = false;

  bool get isRunning => _running;

  Future<void> start() async {
    if (_running) return;
    _running = true;
    await _push();
    _timer = Timer.periodic(const Duration(seconds: 10), (_) => _push());
  }

  void stop() {
    _timer?.cancel();
    _timer = null;
    _running = false;
  }

  Future<void> _push() async {
    try {
      final ok = await Geolocator.isLocationServiceEnabled();
      if (!ok) return;
      var perm = await Geolocator.checkPermission();
      if (perm == LocationPermission.denied) {
        perm = await Geolocator.requestPermission();
      }
      if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) return;

      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high),
      );
      await ApiClient.instance.post('/api/driver/location', body: {
        'latitude': pos.latitude,
        'longitude': pos.longitude,
        'speed': pos.speed,
        'bearing': pos.heading,
        'accuracy': pos.accuracy,
      });
    } catch (_) {
      // Ignore transient GPS failures.
    }
  }

  /// The Google Maps API key is only used by the in-app map; it is read from
  /// `--dart-define=GOOGLE_MAPS_API_KEY` and exposed to the map page.
  static String get mapsApiKey => AppConfig.googleMapsApiKey;
}
