import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../core/config.dart';

class MapPage extends StatefulWidget {
  const MapPage({super.key, required this.stops, this.routeName});
  final List<dynamic> stops;
  final String? routeName;

  @override
  State<MapPage> createState() => _MapPageState();
}

class _MapPageState extends State<MapPage> {
  CameraPosition? _initial;
  final Set<Marker> _markers = {};
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    try {
      if (AppConfig.googleMapsApiKey.isEmpty) {
        setState(() {
          _loading = false;
          _error = 'Google Maps is not configured (GOOGLE_MAPS_API_KEY).';
        });
        return;
      }

      // Start at the first stop with coordinates, else current location, else a default.
      LatLng? first;
      for (final s in widget.stops) {
        final lat = (s as Map)['latitude'];
        final lng = s['longitude'];
        if (lat is num && lng is num) {
          first = LatLng(lat.toDouble(), lng.toDouble());
          break;
        }
      }

      if (first == null) {
        try {
          final pos = await Geolocator.getCurrentPosition();
          first = LatLng(pos.latitude, pos.longitude);
        } catch (_) {
          first = const LatLng(53.024, -2.176);
        }
      }

      for (var i = 0; i < widget.stops.length; i++) {
        final s = widget.stops[i] as Map;
        final lat = s['latitude'];
        final lng = s['longitude'];
        if (lat is num && lng is num) {
          _markers.add(
            Marker(
              markerId: MarkerId('stop_$i'),
              position: LatLng(lat.toDouble(), lng.toDouble()),
              infoWindow: InfoWindow(
                title: '${s['sequence'] ?? i + 1}. ${s['customerName'] ?? 'Customer'}',
                snippet: [s['addressLine1'], s['city'], s['postalCode']].where((e) => e != null).join(', '),
              ),
            ),
          );
        }
      }

      setState(() {
        _initial = CameraPosition(target: first!, zoom: 13);
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _loading = false;
        _error = e.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(widget.routeName ?? 'Map')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(Icons.map_outlined, size: 48, color: Colors.grey),
                        const SizedBox(height: 12),
                        Text(_error!, textAlign: TextAlign.center),
                        const SizedBox(height: 16),
                        ...widget.stops.map((s) {
                          final m = s as Map;
                          final lat = m['latitude'];
                          final lng = m['longitude'];
                          if (lat is num && lng is num) {
                            return TextButton(
                              onPressed: () => _openExternal(lat.toDouble(), lng.toDouble()),
                              child: Text('${m['customerName'] ?? 'Stop'} → Google Maps'),
                            );
                          }
                          return const SizedBox.shrink();
                        }),
                      ],
                    ),
                  ),
                )
              : GoogleMap(
                  initialCameraPosition: _initial!,
                  markers: _markers,
                  myLocationEnabled: true,
                  myLocationButtonEnabled: true,
                ),
    );
  }

  Future<void> _openExternal(double lat, double lng) async {
    // Not using url_launcher here to keep the map page dependency-light; the
    // stop page already provides a "Navigate" action.
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('Open $lat, $lng in your maps app')));
  }
}
