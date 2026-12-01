import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../shared/display.dart';
import 'api_client.dart';
import 'meta_provider.dart';
import 'units.dart';

/// Single place that knows the newer RABS endpoints (see rabs-api/docs/RABS_V2_CONTRACT.md and
/// rabs-mobile/docs/MOBILE_API_USAGE.md). Every call degrades gracefully when the API piece
/// is not deployed yet (404/405/501) so screens never show raw errors or null.
final rabsRepoProvider = Provider<RabsRepo>((ref) => RabsRepo(ref.read(dioProvider), ref));

Map<String, dynamic> asMap(Object? v) => v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};

List<Map<String, dynamic>> asMapList(Object? v) {
  final raw = v is List ? v : (v is Map ? (v['data'] ?? v['items'] ?? v['rows'] ?? const []) : const []);
  return (raw is List ? raw : const []).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
}

/// First non-null value among [keys] (API field aliases).
dynamic pickAny(Map? m, List<String> keys) {
  if (m == null) return null;
  for (final k in keys) {
    final v = m[k];
    if (v != null && '$v' != 'null' && '$v'.trim().isNotEmpty) return v;
  }
  return null;
}

bool isMissingEndpoint(Object e) => e is ApiException && (e.status == 404 || e.status == 405 || e.status == 501);

/// One media requirement (e.g. fitting "after" photos) from `job.mediaStatus` / `mediaPolicy`.
class MediaStage {
  const MediaStage({this.required = false, this.minCount = 0, this.actual = 0, this.met = true});
  final bool required;
  final int minCount;
  final int actual;
  final bool met;

  /// True when the stage must be satisfied and isn't yet.
  bool get blocking => required && minCount > 0 && !met;
  int get missing => (minCount - actual).clamp(0, 9999);

  MediaStage withActual(int n) => MediaStage(required: required, minCount: minCount, actual: n, met: !required || minCount <= 0 || n >= minCount);

  static MediaStage fromJson(Object? j, {int? actualOverride}) {
    final m = asMap(j);
    if (m.isEmpty) return const MediaStage();
    final enabled = m['enabled'] == null ? true : m['enabled'] == true;
    final req = enabled && (m['required'] == true);
    final min = parseNum(m['minCount'] ?? m['min'])?.round() ?? 0;
    final actual = actualOverride ?? parseNum(m['actualCount'] ?? m['actual'])?.round() ?? 0;
    final met = m['met'] is bool ? m['met'] as bool : (!req || min <= 0 || actual >= min);
    return MediaStage(required: req, minCount: min, actual: actual, met: met);
  }
}

/// Admin-configured media requirements: stage keys match the API contract (§4):
/// measurement, fitting_before, fitting_after, delivery_before, delivery_after, completion, job_close.
class MediaRules {
  const MediaRules([this.stages = const {}]);
  final Map<String, MediaStage> stages;

  MediaStage stage(String key) => stages[key] ?? const MediaStage();

  /// From `job.mediaStatus` (preferred — includes live actual counts) or `settings.mediaPolicy`.
  factory MediaRules.from(Object? status) {
    final m = asMap(status);
    return MediaRules({for (final e in m.entries) e.key: MediaStage.fromJson(e.value)});
  }

  bool get any => stages.values.any((s) => s.required && s.minCount > 0);
}

class RoomCat {
  const RoomCat(this.name, {this.id});
  final String name;
  final String? id;
}

class RabsRepo {
  RabsRepo(this.dio, this.ref);
  final Dio dio;
  final Ref ref;

  // ---- Room categories ("Rooms & Area") ---------------------------------------------

  static const _kLocalCats = 'rabs_local_room_categories';

  Future<List<RoomCat>> roomCategories({Map<String, dynamic>? meta}) async {
    final out = <RoomCat>[];
    void add(String s, [String? id]) {
      final t = s.trim();
      if (t.isNotEmpty && !out.any((e) => e.name.toLowerCase() == t.toLowerCase())) out.add(RoomCat(t, id: id));
    }

    try {
      final r = await dio.rabsGetOr('/room-categories', null);
      if (r != null) {
        for (final e in asMapList(r is Map ? (r['categories'] ?? r) : r)) {
          if (e['isActive'] == false) continue;
          add(nz(e['name'] ?? e['label'], ''), e['id']?.toString());
        }
        if (r is List) {
          for (final e in r.whereType<String>()) {
            add(e);
          }
        }
      }
    } catch (_) {}
    if (out.isEmpty) {
      for (final e in asMapList(meta?['roomCategories'])) {
        if (e['isActive'] == false) continue;
        add(nz(e['name'] ?? e['label'], ''), e['id']?.toString());
      }
      for (final t in metaRoomTypes(meta)) {
        add(t);
      }
    }
    final prefs = await SharedPreferences.getInstance();
    for (final s in prefs.getStringList(_kLocalCats) ?? const <String>[]) {
      add(s);
    }
    return out;
  }

  /// Creates a category on the server. If the API refuses (non-admin) or isn't live yet, the
  /// category is remembered on this device and sent by name with the room (`categoryName`).
  Future<RoomCat> addRoomCategory(String name) async {
    final clean = name.trim();
    if (clean.length < 2) throw ApiException('Enter a category name (at least 2 letters).');
    for (final path in const ['/room-categories', '/admin/room-categories']) {
      try {
        final r = await dio.rabsPost(path, data: {'name': clean});
        final m = asMap(r is Map && r['category'] is Map ? r['category'] : r);
        ref.invalidate(rabsMetaProvider);
        return RoomCat(nz(m['name'], clean), id: m['id']?.toString());
      } catch (e) {
        if (e is ApiException && (isMissingEndpoint(e) || e.status == 403)) continue;
        rethrow;
      }
    }
    final prefs = await SharedPreferences.getInstance();
    final list = prefs.getStringList(_kLocalCats) ?? <String>[];
    if (!list.any((s) => s.toLowerCase() == clean.toLowerCase())) list.add(clean);
    await prefs.setStringList(_kLocalCats, list);
    return RoomCat(clean);
  }

  // ---- Accessories catalogue -----------------------------------------------------------

  Future<List<Map<String, dynamic>>> accessories({Map<String, dynamic>? meta}) async {
    try {
      final r = await dio.rabsGetOr('/accessories', null);
      if (r != null) {
        final list = asMapList(r is Map ? (r['accessories'] ?? r) : r);
        if (list.isNotEmpty) return list;
      }
    } catch (_) {}
    return metaProducts(meta, kind: 'accessory');
  }

  /// Add a custom accessory to the catalogue so it can be searched and re-used next time.
  Future<Map<String, dynamic>> addAccessory({required String name, num sellPrice = 0, String unit = 'item'}) async {
    final clean = name.trim();
    if (clean.length < 2) throw ApiException('Enter a name for the accessory.');
    final body = {'name': clean, 'unit': unit, 'defaultPrice': sellPrice, 'sellPrice': sellPrice, 'isActive': true};
    for (final path in const ['/accessories', '/admin/accessories']) {
      try {
        final r = await dio.rabsPost(path, data: body);
        final m = asMap(r is Map && r['accessory'] is Map ? r['accessory'] : r);
        if (m['id'] != null) {
          ref.invalidate(rabsMetaProvider);
          return m;
        }
      } catch (e) {
        if (e is ApiException && (isMissingEndpoint(e) || e.status == 403)) {
          if (path == '/admin/accessories') {
            throw ApiException('Only an admin can create catalogue accessories. Ask the office to add “$clean”.');
          }
          continue;
        }
        rethrow;
      }
    }
    throw ApiException('Could not save the accessory. Please try again.');
  }

  // ---- Media requirements -----------------------------------------------------------------

  /// Prefer the live `job.mediaStatus`; fall back to the configured policy in meta.
  MediaRules mediaRules({Map<String, dynamic>? job, Map<String, dynamic>? meta}) {
    final live = job?['mediaStatus'];
    if (live is Map && live.isNotEmpty) return MediaRules.from(live);
    final settings = asMap(meta?['settings']);
    final policy = settings['mediaPolicy'] ?? meta?['mediaPolicy'];
    if (policy is Map && policy.isNotEmpty) return MediaRules.from(policy);
    return const MediaRules();
  }

// ---- Letterhead ----------------------------------------------------------------------------

  Future<Letterhead> letterhead({Map<String, dynamic>? meta}) async {
    Object? src;
    try {
      src = await dio.rabsGetOr('/letterhead', null);
    } catch (_) {}
    src ??= meta;
    return Letterhead.fromSource(src);
  }

  // ---- Appointments ---------------------------------------------------------------------------

  /// Appointment windows configured by admin (`settings.appointmentSlots`), else sensible defaults.
  List<TimeSlot> configuredSlots(Map<String, dynamic>? meta, {bool fitting = false}) {
    final settings = asMap(meta?['settings']);
    final cfg = settings['appointmentSlots'];
    Object? raw;
    if (cfg is Map) {
      raw = fitting ? (cfg['fittingSlots'] ?? cfg['appointmentSlots']) : cfg['appointmentSlots'];
    } else if (cfg is List) {
      raw = cfg;
    }
    raw ??= fitting ? settings['fittingSlots'] : null;
    final slots = raw is List ? raw.map(TimeSlot.fromJson).whereType<TimeSlot>().toList() : <TimeSlot>[];
    return slots.isEmpty ? TimeSlot.defaults() : slots;
  }

  /// Create an appointment with a day AND time slot (staff).
  Future<dynamic> bookAppointment(
    String jobId, {
    required DateTime day,
    required TimeSlot slot,
    int? startHour,
    int? startMinute,
    String purpose = 'measure',
    String? staffUserId,
    String? notes,
  }) {
    final h = startHour ?? slot.startHour;
    final m = startMinute ?? slot.startMinute;
    final start = DateTime(day.year, day.month, day.day, h, m);
    return dio.rabsPost('/jobs/$jobId/appointments', data: {
      'scheduledAt': start.toIso8601String(),
      'preferredDay': _ymd(day),
      'preferredSlot': slot.id,
      'slot': slot.id,
      'durationMin': slot.durationMin,
      'purpose': purpose,
      'staffUserId': ?staffUserId,
      if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
    });
  }

  /// Visit lifecycle step. [stage]: dispatched | arrived | measured | work_in_progress | completed.
  Future<dynamic> visitStage(String jobId, String stage, {String? appointmentId, String? notes}) {
    final body = {'stage': stage, if (notes != null && notes.isNotEmpty) 'notes': notes};
    if (appointmentId != null) return dio.rabsPost('/appointments/$appointmentId/visit-stage', data: body);
    return dio.rabsPost('/jobs/$jobId/visit-stage', data: body);
  }

  // ---- Fitting schedule -----------------------------------------------------------------------

  Future<dynamic> bookFitting(
    String jobId, {
    required String type,
    required DateTime day,
    required String slot, // AM | PM | All day | Evening
    String? startTime,
    double? durationHours,
    String? customerAvailability,
    String? staffUserId,
    String? instructions,
    bool allowConflict = false,
  }) {
    return dio.rabsPost('/jobs/$jobId/bookings', data: {
      'type': type,
      'scheduledDate': _ymd(day),
      'slot': slot,
      'startTime': ?startTime,
      'estimatedDurationHours': ?durationHours,
      if (customerAvailability != null && customerAvailability.trim().isNotEmpty) 'customerAvailability': customerAvailability.trim(),
      'staffUserId': ?staffUserId,
      if (instructions != null && instructions.trim().isNotEmpty) 'instructions': instructions.trim(),
      if (allowConflict) 'allowConflict': true,
    });
  }

  /// `{hasConflict, conflicts[]}`; returns no-conflict if the endpoint isn't live.
  Future<({bool has, List<Map<String, dynamic>> items})> bookingConflicts({
    required String staffUserId,
    required DateTime day,
    String? startTime,
    double? durationHours,
    String? slot,
  }) async {
    try {
      final r = await dio.rabsGetOr('/bookings/conflicts', null, query: {
        'staffUserId': staffUserId,
        'scheduledDate': _ymd(day),
        'startTime': ?startTime,
        'estimatedDurationHours': ?durationHours,
        'slot': ?slot,
      });
      final m = asMap(r);
      return (has: m['hasConflict'] == true, items: asMapList(m['conflicts']));
    } catch (_) {
      return (has: false, items: <Map<String, dynamic>>[]);
    }
  }

  // ---- Deposit -----------------------------------------------------------------------------------

  /// Edit the deposit on a quote (`depositMode` percent|fixed|none).
  Future<dynamic> setQuoteDeposit(String quoteId, {required String mode, double? percent, double? amount}) {
    return dio.rabsPatch('/quotes/$quoteId', data: {
      'depositMode': mode,
      'depositPercent': ?percent,
      'depositFixedAmount': ?amount,
    });
  }

  /// Edit the deposit on a job (after acceptance).
  Future<dynamic> setJobDeposit(String jobId, {required String mode, double? percent, double? amount}) {
    return dio.rabsPatch('/jobs/$jobId/deposit', data: {
      'depositMode': mode,
      'depositPercent': ?percent,
      'depositFixedAmount': ?amount,
    });
  }

  // ---- Print / share --------------------------------------------------------------------------

  /// Send the quote PDF by email and/or WhatsApp. Returns `{notifications:{email,whatsapp}}`.
  Future<Map<String, dynamic>> sendQuote(String quoteId, {required bool email, required bool whatsapp, bool hideMeasurements = false, bool hideCustomerDetails = false}) async {
    final r = await dio.rabsPost('/quotes/$quoteId/send', data: {
      'sendEmail': email,
      'sendWhatsapp': whatsapp,
      'hideMeasurements': hideMeasurements,
      'hideCustomerDetails': hideCustomerDetails,
    });
    return asMap(r);
  }

  /// Send the invoice PDF by email and/or WhatsApp. Returns `{invoice, notifications}`.
  Future<Map<String, dynamic>> sendInvoice(String jobId, {required bool email, required bool whatsapp, bool hideMeasurements = false, bool hideCustomerDetails = false}) async {
    final r = await dio.rabsPost('/jobs/$jobId/invoice/send', data: {
      'sendEmail': email,
      'sendWhatsapp': whatsapp,
      'hideMeasurements': hideMeasurements,
      'hideCustomerDetails': hideCustomerDetails,
    });
    return asMap(r);
  }

  /// Download quote PDF bytes from the server.
  Future<List<int>> quotePdfBytes(String quoteId, {bool hideMeasurements = false, bool hideCustomerDetails = false}) {
    return dio.rabsGetBytes('/quotes/$quoteId/pdf', query: {
      'download': '1',
      if (hideMeasurements) 'hideMeasurements': '1',
      if (hideCustomerDetails) 'hideCustomerDetails': '1',
    });
  }

  /// Download invoice PDF bytes from the server.
  Future<List<int>> invoicePdfBytes(String jobId, {bool hideMeasurements = false, bool hideCustomerDetails = false}) {
    return dio.rabsGetBytes('/jobs/$jobId/invoice/pdf', query: {
      'download': '1',
      if (hideMeasurements) 'hideMeasurements': '1',
      if (hideCustomerDetails) 'hideCustomerDetails': '1',
    });
  }

  // ---- Shipping (staff) ---------------------------------------------------------------------------

  Future<Map<String, dynamic>> shipping(String jobId) async => asMap(await dio.rabsGetOr('/jobs/$jobId/shipping', const {}));

  Future<Map<String, dynamic>> saveShipping(String jobId, Map<String, dynamic> body) async => asMap(await dio.rabsPatch('/jobs/$jobId/shipping', data: body));

  // ---- Quote line entry --------------------------------------------------------------------------

  Future<dynamic> quickAddLines(String quoteId, List<Map<String, dynamic>> items) {
    return dio.rabsPost('/quotes/$quoteId/lines/quick-add', data: {'items': items});
  }

  Future<dynamic> bulkAddLines(String quoteId, List<Map<String, dynamic>> lines) {
    return dio.rabsPost('/quotes/$quoteId/lines/bulk', data: {'lines': lines});
  }

  Future<List<Map<String, dynamic>>> previousQuotes(String customerId) async {
    final r = await dio.rabsGetOr('/customers/$customerId/previous-quotes', const []);
    return asMapList(r is Map ? (r['quotes'] ?? r) : r);
  }

  Future<List<Map<String, dynamic>>> recentQuotes({String? customerId}) async {
    final r = await dio.rabsGetOr('/quotes/recent', const [], query: customerId == null ? null : {'customerId': customerId});
    return asMapList(r is Map ? (r['quotes'] ?? r) : r);
  }

  Future<dynamic> copyFromQuote(String quoteId, String sourceId, {String mode = 'append', List<String>? lineIds}) {
    return dio.rabsPost('/quotes/$quoteId/copy-from/$sourceId', data: {'mode': mode, 'lineIds': ?lineIds});
  }

  // ---- Customer portal ---------------------------------------------------------------------------

  Future<List<Map<String, dynamic>>> portalOrders() async {
    final r = await dio.portalGetOr('/orders', const []);
    return asMapList(r is Map ? (r['orders'] ?? r) : r);
  }

  Future<Map<String, dynamic>?> portalOrder(String id) async {
    final r = await dio.portalGetOr('/orders/$id', null);
    return r is Map ? Map<String, dynamic>.from(r) : null;
  }

  Future<dynamic> portalSaveShipping(String orderId, Map<String, dynamic> body) => dio.portalPatch('/orders/$orderId/shipping', data: body);

  /// `{appointmentSlots, fittingSlots, allowCustomerSlotChoice}` — slots default when API isn't live.
  Future<({List<TimeSlot> slots, bool allowChoice})> portalSlots() async {
    try {
      final r = asMap(await dio.portalGetOr('/slots', null));
      final raw = r['appointmentSlots'];
      final slots = raw is List ? raw.map(TimeSlot.fromJson).whereType<TimeSlot>().toList() : <TimeSlot>[];
      return (slots: slots.isEmpty ? TimeSlot.defaults() : slots, allowChoice: r['allowCustomerSlotChoice'] != false);
    } catch (_) {
      return (slots: TimeSlot.defaults(), allowChoice: true);
    }
  }

  Future<dynamic> portalRequestAppointment(String jobId, {required DateTime day, required TimeSlot slot, String purpose = 'measure', String? notes}) {
    return dio.portalPost('/jobs/$jobId/appointment-request', data: {
      'preferredDay': _ymd(day),
      'preferredSlot': slot.id,
      'purpose': purpose,
      if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
    });
  }
}

String _ymd(DateTime d) => '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

String ymd(DateTime d) => _ymd(d);

/// A bookable time window ("Morning 09:00–12:00").
class TimeSlot {
  const TimeSlot({required this.id, required this.label, required this.start, required this.end, this.available = true});
  final String id;
  final String label;
  final String start; // HH:mm
  final String end; // HH:mm
  final bool available;

  int get startHour => int.tryParse(start.split(':').first) ?? 9;
  int get startMinute => int.tryParse(start.split(':').last) ?? 0;
  int get durationMin {
    int m(String s) => (int.tryParse(s.split(':').first) ?? 0) * 60 + (int.tryParse(s.split(':').last) ?? 0);
    final d = m(end) - m(start);
    return d > 0 ? d : 60;
  }

  /// Value for the legacy `slot` enum on bookings (AM | PM | All day | Evening).
  String get bookingSlot {
    if (startHour >= 17) return 'Evening';
    if (durationMin >= 420) return 'All day';
    return startHour < 12 ? 'AM' : 'PM';
  }

  String get display => '$label · $start–$end';

  static List<TimeSlot> defaults() => const [
        TimeSlot(id: 'am-early', label: 'Early morning', start: '08:00', end: '10:00'),
        TimeSlot(id: 'am-late', label: 'Late morning', start: '10:00', end: '12:00'),
        TimeSlot(id: 'pm-early', label: 'Early afternoon', start: '12:00', end: '14:00'),
        TimeSlot(id: 'pm-mid', label: 'Mid afternoon', start: '14:00', end: '16:00'),
        TimeSlot(id: 'pm-late', label: 'Late afternoon', start: '16:00', end: '18:00'),
      ];

  static TimeSlot? fromJson(Object? j) {
    if (j is String) {
      final m = RegExp(r'^(.*?)\s*(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})$').firstMatch(j.trim());
      if (m != null) return TimeSlot(id: j, label: j, start: _hhmm(m.group(2)!), end: _hhmm(m.group(3)!));
      return null;
    }
    if (j is! Map) return null;
    final start = nz(pickAny(j, ['start', 'startTime', 'from']), '');
    final end = nz(pickAny(j, ['end', 'endTime', 'to']), '');
    if (start.isEmpty) return null;
    final s = _hhmm(start);
    final e = end.isEmpty ? _hhmm('${(int.tryParse(s.split(':').first) ?? 9) + 2}:00') : _hhmm(end);
    final avail = j['available'] == null ? (j['booked'] == true ? false : true) : j['available'] == true;
    return TimeSlot(id: nz(j['id'] ?? j['key'], '$s-$e'), label: nz(j['label'] ?? j['name'], '$s–$e'), start: s, end: e, available: avail);
  }

  static String _hhmm(String v) {
    final p = v.split(':');
    final h = (int.tryParse(p.first) ?? 9).toString().padLeft(2, '0');
    final m = (p.length > 1 ? (int.tryParse(p[1].substring(0, p[1].length.clamp(0, 2))) ?? 0) : 0).toString().padLeft(2, '0');
    return '$h:$m';
  }
}

/// Letterhead shown on quote/invoice previews. Mirrors rabs-panels `letterheadFrom()`.
class Letterhead {
  const Letterhead({
    this.logoUrl = '',
    this.businessName = 'RABS Carpets & Furniture',
    this.tagline = 'Turning Houses Into Homes',
    this.address = '194 Waterloo Road, Stoke-on-Trent ST6 3HF',
    this.phone = '07774 596 596',
    this.email = '',
    this.website = '',
    this.vatNumber = '',
    this.companyNumber = '',
    this.bankDetails = '',
    this.footer = '',
    this.terms = '',
    this.primaryColor = '#A31F24',
    this.accentColor = '#D4AF37',
  });

  final String logoUrl, businessName, tagline, address, phone, email, website, vatNumber, companyNumber, bankDetails, footer, terms, primaryColor, accentColor;

  static String _s(Object? v) => v == null ? '' : (v is List ? v.join('\n') : '$v').trim();

  static String _pick(Map? m, List<String> keys) {
    final v = pickAny(m, keys);
    return v == null ? '' : _s(v);
  }

  factory Letterhead.fromSource(Object? src) {
    final root = asMap(src);
    final settings = asMap(root['settings']);
    final lh = asMap(root['letterhead'] ?? settings['letterhead'] ?? (root.containsKey('businessName') ? root : null));
    final cd = asMap(root['companyDetails'] ?? lh['companyDetails'] ?? settings['companyDetails']);
    const d = Letterhead();
    String first(String a, String b, String fallback) => a.isNotEmpty ? a : (b.isNotEmpty ? b : fallback);
    return Letterhead(
      logoUrl: first(_pick(lh, ['logoUrl', 'logo']), _pick(cd, ['logoUrl', 'logo']), ''),
      businessName: first(_pick(lh, ['businessName', 'name', 'companyName']), _pick(cd, ['name', 'businessName']), d.businessName),
      tagline: first(_pick(lh, ['tagline']), _pick(cd, ['tagline']), d.tagline),
      address: first(_pick(lh, ['address', 'addressLines']), _pick(cd, ['address']), d.address),
      phone: first(_pick(lh, ['phone']), _pick(cd, ['phone']), d.phone),
      email: first(_pick(lh, ['email']), _pick(cd, ['email']), ''),
      website: first(_pick(lh, ['website']), _pick(cd, ['website']), ''),
      vatNumber: first(_pick(lh, ['vatNumber', 'vatNo', 'vat']), _pick(cd, ['vatNumber']), ''),
      companyNumber: first(_pick(lh, ['companyNumber', 'companyNo']), _pick(cd, ['companyNumber']), ''),
      bankDetails: first(_pick(lh, ['bankDetails']), _pick(cd, ['bankDetails']), ''),
      footer: first(_pick(lh, ['footer', 'footerText', 'documentFooter']), _s(root['documentFooter'] ?? settings['documentFooter']), ''),
      terms: first(_pick(lh, ['terms', 'termsText', 'quoteTerms']), _s(root['quoteTerms'] ?? settings['quoteTerms']), ''),
      primaryColor: first(_pick(lh, ['primaryColor', 'primaryColour', 'brandColor']), _pick(cd, ['primaryColor']), d.primaryColor),
      accentColor: first(_pick(lh, ['accentColor', 'accentColour']), _pick(cd, ['accentColor']), d.accentColor),
    );
  }
}
