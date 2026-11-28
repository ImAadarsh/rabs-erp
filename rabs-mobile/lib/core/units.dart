// Area unit helpers: square metres <-> square yards (UK carpet trade uses both).

/// 1 square yard = 0.83612736 m².
const double sqmPerSqyd = 0.83612736;

enum AreaUnit { sqm, sqyd }

extension AreaUnitX on AreaUnit {
  String get short => this == AreaUnit.sqm ? 'm²' : 'sq yd';
  String get label => this == AreaUnit.sqm ? 'Square metres' : 'Square yards';
  String get code => this == AreaUnit.sqm ? 'sqm' : 'sqyd';
}

double sqmToSqyd(double sqm) => sqm / sqmPerSqyd;
double sqydToSqm(double sqyd) => sqyd * sqmPerSqyd;

double? parseNum(Object? v) {
  if (v == null) return null;
  if (v is num) return v.toDouble();
  final s = '$v'.trim().replaceAll(',', '');
  if (s.isEmpty || s == 'null') return null;
  return double.tryParse(s);
}

String _trim(double v, int dp) {
  final s = v.toStringAsFixed(dp);
  if (!s.contains('.')) return s;
  return s.replaceFirst(RegExp(r'0+$'), '').replaceFirst(RegExp(r'\.$'), '');
}

/// "12.5" style number with up to [dp] decimals and no trailing zeros.
String fmtNum(num? v, {int dp = 2}) => v == null ? '—' : _trim(v.toDouble(), dp);

/// "12.5 m²"
String fmtSqm(num? sqm, {int dp = 2}) => sqm == null ? '—' : '${_trim(sqm.toDouble(), dp)} m²';

/// "15 sq yd"
String fmtSqyd(num? sqyd, {int dp = 2}) => sqyd == null ? '—' : '${_trim(sqyd.toDouble(), dp)} sq yd';

/// Both units on one line: "12.5 m² · 14.95 sq yd". Accepts either or both values.
String fmtBothAreas({num? sqm, num? sqyd, int dp = 2}) {
  final m = sqm?.toDouble() ?? (sqyd != null ? sqydToSqm(sqyd.toDouble()) : null);
  final y = sqyd?.toDouble() ?? (sqm != null ? sqmToSqyd(sqm.toDouble()) : null);
  if (m == null && y == null) return '—';
  return '${fmtSqm(m, dp: dp)} · ${fmtSqyd(y, dp: dp)}';
}

/// Reads a room/job-like map that may carry areaM2 / areaSqyd (either may be missing).
({double? sqm, double? sqyd}) areasOf(Map? m, {String sqmKey = 'areaM2', String sqydKey = 'areaSqyd'}) {
  if (m == null) return (sqm: null, sqyd: null);
  var sqm = parseNum(m[sqmKey]);
  var sqyd = parseNum(m[sqydKey]);
  sqm ??= sqyd != null ? sqydToSqm(sqyd) : null;
  sqyd ??= sqm != null ? sqmToSqyd(sqm) : null;
  return (sqm: sqm, sqyd: sqyd);
}

/// Total area across rooms (both units).
({double sqm, double sqyd}) totalAreas(Iterable rooms) {
  var sqm = 0.0;
  for (final r in rooms) {
    final a = areasOf(r is Map ? r : null);
    sqm += a.sqm ?? 0;
  }
  return (sqm: sqm, sqyd: sqmToSqyd(sqm));
}
