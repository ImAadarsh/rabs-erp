import 'package:flutter/material.dart';

/// Every job status gets its own clearly different colour.
///
/// Source of truth is the API (`/meta` statuses: code, color, textColor). When the API
/// reuses a colour for two statuses (or gives none) we fall back to a palette that never
/// repeats, so chips, lists and timelines are always distinguishable.
class StatusColors {
  StatusColors._();

  /// Fallback palette — all visually distinct, brand-friendly. Keyed by well-known status codes.
  static const Map<String, String> fallback = {
    'NEW': '#6B7280', // grey
    'APPOINTMENT': '#2563EB', // blue
    'MEASUREMENT': '#7C3AED', // violet
    'QUOTE_DRAFT': '#9CA3AF', // light grey
    'QUOTE_SENT': '#F59E0B', // amber
    'ACCEPTED': '#16A34A', // green
    'DEPOSIT_PENDING': '#EA580C', // orange
    'CONFIRMED': '#0D9488', // teal
    'MATERIALS_PENDING': '#DC2626', // red
    'READY_TO_FIT': '#0891B2', // cyan
    'DELIVERY_REQUIRED': '#DB2777', // pink
    'FITTING_BOOKED': '#4F46E5', // indigo
    'FITTING_TODAY': '#FACC15', // yellow
    'FITTING_COMPLETE': '#65A30D', // lime
    'DELIVERY_BOOKED': '#0284C7', // sky
    'DELIVERY_COMPLETE': '#059669', // emerald
    'BALANCE_PENDING': '#C2410C', // burnt orange
    'FULLY_PAID': '#166534', // forest
    'ISSUE': '#B91C1C', // crimson-red
    'CLOSED': '#111111', // black
  };

  /// Extra colours used when we run out of well-known ones (custom admin statuses).
  static const List<String> _spare = [
    '#A855F7', '#14B8A6', '#F97316', '#84CC16', '#EC4899', '#06B6D4', '#8B5CF6', '#EAB308',
    '#10B981', '#F43F5E', '#3B82F6', '#78716C', '#D946EF', '#0EA5E9', '#22C55E', '#FB7185',
  ];

  static const Map<String, String> _defaultApi = {
    'NEW': '#6B7280',
    'APPOINTMENT': '#2563EB',
    'MEASUREMENT': '#7C3AED',
    'QUOTE_DRAFT': '#D1D5DB',
    'QUOTE_SENT': '#F59E0B',
    'ACCEPTED': '#16A34A',
    'DEPOSIT_PENDING': '#EA580C',
    'CONFIRMED': '#0D9488',
    'MATERIALS_PENDING': '#DC2626',
    'READY_TO_FIT': '#0E9F9A',
    'DELIVERY_REQUIRED': '#0E9F9A',
    'FITTING_BOOKED': '#2563EB',
    'FITTING_TODAY': '#FACC15',
    'FITTING_COMPLETE': '#16A34A',
    'DELIVERY_BOOKED': '#2563EB',
    'DELIVERY_COMPLETE': '#16A34A',
    'BALANCE_PENDING': '#EA580C',
    'FULLY_PAID': '#166534',
    'ISSUE': '#DC2626',
    'CLOSED': '#111111',
  };

  static final Map<String, String> _resolved = {};
  static final Map<String, String?> _text = {};

  static String _norm(String? hex) {
    var h = (hex ?? '').trim().replaceFirst('#', '').toUpperCase();
    if (h.length == 3) h = h.split('').map((c) => '$c$c').join();
    return h.length == 6 ? '#$h' : '';
  }

  /// Rebuild the registry from an ordered list of `{code,color,textColor}` maps.
  /// Duplicate colours are replaced with the fallback palette so nothing repeats.
  static void load(Iterable<dynamic>? statuses) {
    final rows = <Map>[];
    for (final s in statuses ?? const []) {
      if (s is Map && s['code'] != null) rows.add(s);
    }
    if (rows.isEmpty) {
      rows.addAll(_defaultApi.entries.map((e) => {'code': e.key, 'color': e.value}));
    }
    _resolved.clear();
    _text.clear();
    final used = <String>{};
    final pending = <String>[];
    for (final r in rows) {
      final code = '${r['code']}';
      final api = _norm(r['color']?.toString());
      if (api.isNotEmpty && !used.contains(api)) {
        used.add(api);
        _resolved[code] = api;
        final t = _norm(r['textColor']?.toString());
        if (t.isNotEmpty) _text[code] = t;
      } else {
        pending.add(code);
      }
    }
    var spareIx = 0;
    for (final code in pending) {
      var c = _norm(fallback[code]);
      if (c.isEmpty || used.contains(c)) {
        c = '';
        while (spareIx < _spare.length) {
          final cand = _spare[spareIx++];
          if (!used.contains(cand)) {
            c = cand;
            break;
          }
        }
        if (c.isEmpty) c = '#6B7280';
      }
      used.add(c);
      _resolved[code] = c;
    }
  }

  static bool _ready = false;
  static void ensure() {
    if (_ready) return;
    _ready = true;
    load(null);
  }

  /// Colour for a status code. [apiHex] is only trusted when the registry doesn't know the code.
  static Color of(String? code, {String? apiHex}) {
    ensure();
    final c = (code ?? '').toUpperCase().replaceAll(' ', '_');
    final reg = _resolved[c] ?? _resolved[code ?? ''];
    if (reg != null) return _hex(reg);
    final api = _norm(apiHex);
    if (api.isNotEmpty) return _hex(api);
    return _hex(fallback[c] ?? '#6B7280');
  }

  static Color textOn(Color bg, {String? code, String? apiTextHex}) {
    ensure();
    final t = _text[(code ?? '').toUpperCase()];
    if (t != null && _hex(t) != bg) {
      // only trust the API text colour if it has enough contrast with the (possibly replaced) background
      final fg = _hex(t);
      if ((bg.computeLuminance() - fg.computeLuminance()).abs() > 0.35) return fg;
    }
    return bg.computeLuminance() > 0.55 ? const Color(0xFF111827) : Colors.white;
  }

  static Color _hex(String h) => Color(int.parse('FF${h.replaceFirst('#', '')}', radix: 16));

  /// Named palette for timeline event types (separate from job status colours).
  static Color timelineColor(String? event) {
    switch ((event ?? '').toLowerCase()) {
      case 'accepted':
        return const Color(0xFF16A34A);
      case 'quote':
      case 'quote_sent':
        return const Color(0xFFF59E0B);
      case 'payment':
        return const Color(0xFF0D9488);
      case 'issue':
        return const Color(0xFFB91C1C);
      case 'booking':
      case 'fitting':
        return const Color(0xFF4F46E5);
      case 'appointment':
      case 'visit':
        return const Color(0xFF2563EB);
      case 'measurement':
        return const Color(0xFF7C3AED);
      case 'closed':
        return const Color(0xFF111111);
      case 'reopened':
        return const Color(0xFFEA580C);
      default:
        return const Color(0xFF6B7280);
    }
  }
}
