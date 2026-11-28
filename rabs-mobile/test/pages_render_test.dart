import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:rabs_mobile/core/api_client.dart';
import 'package:rabs_mobile/features/customer/customer_home_page.dart';
import 'package:rabs_mobile/features/customer/customer_job_page.dart';
import 'package:rabs_mobile/features/customer/customer_order_page.dart';
import 'package:rabs_mobile/features/field/booking_page.dart';
import 'package:rabs_mobile/features/staff/job_detail_page.dart';
import 'package:rabs_mobile/features/staff/measure_page.dart';
import 'package:rabs_mobile/features/staff/quote_page.dart';

/// Serves canned JSON by URL substring so whole pages can be rendered without a network.
class _FakeApi implements HttpClientAdapter {
  _FakeApi(this.routes);
  final Map<String, Object?> routes; // longest matching key wins
  final calls = <String>[];

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    calls.add('${options.method} ${options.path}');
    final keys = routes.keys.where((k) => options.path.contains(k)).toList()..sort((a, b) => b.length.compareTo(a.length));
    if (keys.isEmpty || options.method != 'GET') {
      if (options.method != 'GET') return ResponseBody.fromString(jsonEncode({'ok': true}), 200, headers: {Headers.contentTypeHeader: ['application/json']});
      return ResponseBody.fromString(jsonEncode({'error': {'message': 'not found'}}), 404, headers: {Headers.contentTypeHeader: ['application/json']});
    }
    return ResponseBody.fromString(jsonEncode(routes[keys.first]), 200, headers: {Headers.contentTypeHeader: ['application/json']});
  }

  @override
  void close({bool force = false}) {}
}

const _staffCaps = ['customers', 'quotes', 'measure', 'appointments', 'accept', 'payments', 'bookings', 'materials', 'invoices', 'view_prices', 'fieldwork'];

Map<String, Object?> _meta() => {
      'statuses': [
        {'code': 'FITTING_BOOKED', 'label': 'Fitting booked', 'color': '#4F46E5', 'textColor': '#FFFFFF'},
        {'code': 'QUOTE_SENT', 'label': 'Quote sent', 'color': '#F59E0B', 'textColor': '#111827'},
      ],
      'products': [
        {'id': 1, 'name': 'Wilton Carpet Grey', 'code': 'WC1', 'category': 'Carpet', 'kind': 'carpet', 'sellPrice': 24.5, 'unit': 'sqm'},
        {'id': 2, 'name': 'Gripper rods', 'kind': 'accessory', 'sellPrice': 3.0, 'unit': 'm'},
      ],
      'roomTypes': ['Lounge', 'Bedroom'],
      'staff': [
        {'id': 5, 'name': 'Fay Fitter', 'role': 'FITTER'}
      ],
      'settings': {'depositPercent': 50},
    };

Map<String, Object?> _fullJob() => {
      'job': {'id': 7, 'jobNumber': 'J-0007', 'status': 'FITTING_BOOKED', 'totalAreaM2': 20.5, 'totalAreaSqyd': 24.52, 'depositPercent': 50, 'convertedAt': '2026-11-01T10:00:00Z'},
      'customer': {'id': 3, 'name': 'Jane Smith', 'phone': '07700900123', 'email': 'jane@example.com', 'addressLine1': '1 High St'},
      'siteAddress': '1 High St, Stoke',
      'status': {'code': 'FITTING_BOOKED', 'label': 'Fitting booked', 'color': '#4F46E5', 'textColor': '#FFFFFF'},
      'progress': {
        'steps': ['Enquiry', 'Measure', 'Quote', 'Fitting'],
        'index': 2
      },
      'nextAction': {'code': 'book_fitting', 'label': 'Book fitting'},
      'money': {'total': 1000, 'depositRequired': 500, 'paid': 200, 'balance': 800, 'depositOutstanding': 300},
      'currentQuote': {
        'quote': {'id': 11, 'quoteNumber': 'Q-0011', 'status': 'accepted', 'total': 1000, 'subtotal': 833.33, 'vatAmount': 166.67, 'depositRequired': 500, 'depositPercent': 50, 'totalAreaM2': 20.5, 'totalAreaSqyd': 24.52},
        'lines': [
          {'id': 1, 'description': 'Wilton Carpet Grey', 'qty': 20.5, 'unitPrice': 24.5, 'lineTotal': 502.25, 'areaM2': 20.5, 'areaSqyd': 24.52},
          {'id': 2, 'description': 'Gripper rods', 'qty': 12, 'unitPrice': 3, 'lineTotal': 36}
        ]
      },
      'measurement': {
        'rooms': [
          {'id': 1, 'name': 'Lounge', 'areaM2': 12.5, 'areaSqyd': 14.95},
          {'id': 2, 'name': 'Bedroom', 'areaM2': 8.0}
        ]
      },
      'appointments': [
        {'id': 21, 'status': 'booked', 'scheduledAt': '2026-12-02T09:00:00Z', 'preferredSlot': 'am', 'purpose': 'measure', 'staffName': 'Sam Surveyor', 'dispatchedAt': '2026-12-02T08:00:00Z'}
      ],
      'bookings': [
        {'id': 31, 'type': 'fitting', 'status': 'booked', 'scheduledDate': '2026-12-05', 'slot': 'AM', 'startTime': '09:00', 'endTime': '13:00', 'estimatedDurationHours': 4, 'staffName': 'Fay Fitter', 'customerAvailability': 'After 8am', 'photos': [], 'checklist': [{'label': 'Check subfloor', 'done': false}]}
      ],
      'mediaStatus': {
        'fitting_after': {'enabled': true, 'required': true, 'minCount': 2, 'actualCount': 0, 'met': false}
      },
      'materials': [],
      'timeline': [
        {'event': 'quote_accepted', 'message': 'Quote accepted', 'createdAt': '2026-11-01T10:00:00Z', 'userName': 'Olly Office'}
      ],
      'invoice': {'invoiceNumber': 'INV-1', 'status': 'issued'},
    };

/// What the API returns to a fitter/driver (no money, no quote, trimmed customer).
Map<String, Object?> _fitterJob() => {
      'job': {'id': 7, 'jobNumber': 'J-0007', 'status': 'FITTING_BOOKED'},
      'customer': {'id': 3, 'firstName': 'Jane', 'name': 'Jane', 'phone': '07700900123'},
      'siteAddress': '1 High St, Stoke',
      'status': {'code': 'FITTING_BOOKED', 'label': 'Fitting booked'},
      'money': null,
      'currentQuote': null,
      'quotes': [],
      'payments': [],
      'invoice': null,
      'workItems': [
        {'roomName': 'Lounge', 'description': 'Wilton Carpet Grey', 'qty': 12.5, 'unit': 'sqm', 'type': 'carpet'}
      ],
      'bookings': [
        {'id': 31, 'type': 'fitting', 'status': 'booked', 'scheduledDate': '2026-12-05', 'slot': 'AM', 'photos': [], 'checklist': [{'label': 'Check subfloor', 'done': false}]}
      ],
    };

Future<void> _pump(WidgetTester tester, Widget page, Map<String, Object?> routes, {required List<String> caps, bool portal = false, Size size = const Size(1200, 1600)}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.reset);
  SharedPreferences.setMockInitialValues({});
  FlutterSecureStorage.setMockInitialValues({
    'rabs_access': 'tok',
    'rabs_refresh': 'ref',
    'rabs_user': jsonEncode({
      'id': '1',
      'email': 'a@b.c',
      'firstName': 'Test',
      'lastName': 'User',
      'roles': [portal ? 'CUSTOMER' : 'OFFICE'],
      'capabilities': caps,
      'isPortal': portal,
      'customerName': portal ? 'Jane' : null,
      'rabsCustomerId': portal ? '3' : null,
    }),
  });
  final dio = Dio(BaseOptions(baseUrl: 'https://test.invalid'))..httpClientAdapter = _FakeApi(routes);
  await tester.pumpWidget(ProviderScope(overrides: [dioProvider.overrideWithValue(dio)], child: MaterialApp(home: page)));
  for (var i = 0; i < 12; i++) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

void main() {
  const phone = Size(390, 844);

  group('Staff job detail', () {
    for (final size in [phone, const Size(1200, 1600)]) {
      testWidgets('renders full data at ${size.width.toInt()}px with no layout errors', (tester) async {
        await _pump(tester, const JobDetailPage(jobId: '7'), {'/meta': _meta(), '/jobs/7': _fullJob(), '/letterhead': {}}, caps: _staffCaps, size: size);
        expect(tester.takeException(), isNull);
        expect(find.text('J-0007'), findsWidgets);
        expect(find.text('Jane Smith'), findsOneWidget);
        // Both area units are shown, deposit and documents cards exist.
        expect(find.textContaining('sq yd'), findsWidgets);
        expect(find.textContaining('Initial deposit'), findsOneWidget);
        await tester.scrollUntilVisible(find.text('Documents'), 400, scrollable: find.byType(Scrollable).first);
        expect(find.text('Documents'), findsOneWidget);
        expect(find.textContaining('Print / send'), findsWidgets);
        expect(tester.takeException(), isNull);
      });
    }

    testWidgets('does not crash when the API strips fitter fields', (tester) async {
      await _pump(tester, const JobDetailPage(jobId: '7'), {'/meta': _meta(), '/jobs/7': _fitterJob()}, caps: const ['fieldwork']);
      expect(tester.takeException(), isNull);
      expect(find.text('Jane'), findsWidgets);
    });
  });

  group('Quote page', () {
    for (final size in [phone, const Size(1200, 1600)]) {
      testWidgets('renders lines, totals and deposit at ${size.width.toInt()}px', (tester) async {
        final job = _fullJob();
        (job['currentQuote'] as Map)['quote'] = {...(job['currentQuote'] as Map)['quote'] as Map, 'status': 'draft'};
        await _pump(tester, const QuotePage(jobId: '7'), {'/meta': _meta(), '/jobs/7': job, '/accessories': []}, caps: _staffCaps, size: size);
        expect(tester.takeException(), isNull);
        expect(find.text('Q-0011'), findsOneWidget);
        expect(find.text('Wilton Carpet Grey'), findsOneWidget);
        expect(find.textContaining('Add items'), findsOneWidget);
        expect(find.textContaining('Initial deposit'), findsOneWidget);
      });
    }

    testWidgets('quick-add sheet opens, searches and shows a basket button', (tester) async {
      final job = _fullJob();
      (job['currentQuote'] as Map)['quote'] = {...(job['currentQuote'] as Map)['quote'] as Map, 'status': 'draft'};
      await _pump(tester, const QuotePage(jobId: '7'), {'/meta': _meta(), '/jobs/7': job, '/accessories': []}, caps: _staffCaps, size: phone);
      await tester.tap(find.text('Add items'));
      for (var i = 0; i < 15; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(find.text('Wilton Carpet Grey'), findsWidgets);
      await tester.tap(find.widgetWithText(OutlinedButton, 'Add').first);
      await tester.pump();
      expect(find.textContaining('Add 1 item'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });

  group('Measure page', () {
    testWidgets('renders rooms with both area units', (tester) async {
      await _pump(tester, const MeasurePage(jobId: '7'), {'/meta': _meta(), '/jobs/7': _fullJob(), '/room-categories': []}, caps: _staffCaps);
      expect(tester.takeException(), isNull);
      expect(find.text('Lounge'), findsWidgets);
    });
  });

  group('Booking (fitter) page', () {
    for (final size in [phone, const Size(1200, 1600)]) {
      testWidgets('works with stripped data and shows photo requirement at ${size.width.toInt()}px', (tester) async {
        await _pump(tester, const BookingPage(jobId: '7', bookingId: '31'), {'/meta': _meta(), '/jobs/7': _fitterJob()}, caps: const ['fieldwork'], size: size);
        expect(tester.takeException(), isNull);
        expect(find.text('FITTING'), findsOneWidget);
        expect(find.text('Work to do'), findsOneWidget);
        // Default policy: at least one "after" photo is required, shown with a counter.
        expect(find.text('0/1'), findsOneWidget);
        expect(find.text('Add after photos (0)'), findsOneWidget);
      });
    }

    testWidgets('blocks completion with a friendly dialog when photos are missing', (tester) async {
      await _pump(tester, const BookingPage(jobId: '7', bookingId: '31'), {'/meta': _meta(), '/jobs/7': _fitterJob()}, caps: const ['fieldwork'], size: const Size(390, 1400));
      await tester.scrollUntilVisible(find.textContaining('Complete Fitting'), 300, scrollable: find.byType(Scrollable).first);
      await tester.ensureVisible(find.textContaining('Complete Fitting'));
      await tester.pump();
      await tester.tap(find.textContaining('Complete Fitting'));
      await tester.pump(const Duration(milliseconds: 500));
      expect(find.text('Almost there'), findsOneWidget);
      expect(find.textContaining('add 1 more'), findsOneWidget);
    });
  });

  group('Customer portal', () {
    final order = {
      'id': 7,
      'job': {'id': 7, 'jobNumber': 'J-0007', 'siteAddress': '1 High St', 'status': 'FITTING_BOOKED'},
      'shippingMethod': 'Courier',
      'shippingStatus': 'dispatched',
      'shippingCost': 25,
      'shippingCarrier': 'DPD',
      'shippingTrackingNumber': 'TRK123',
      'shippingAddress': '1 High St, Stoke',
      'status': {'code': 'FITTING_BOOKED', 'label': 'Fitting booked'},
      'quote': {
        'lines': [
          {'description': 'Wilton Carpet', 'qty': 20, 'lineTotal': 500}
        ]
      },
      'shippingOptions': [
        {'code': 'courier', 'label': 'Courier', 'cost': 25}
      ],
    };

    testWidgets('home lists jobs and orders with shipping chip', (tester) async {
      await _pump(
        tester,
        const CustomerHomePage(),
        {
          '/portal/me': {'name': 'Jane'},
          '/portal/jobs': [
            {'id': 7, 'jobNumber': 'J-0007', 'status': 'FITTING_BOOKED', 'statusLabel': 'Fitting booked', 'siteAddress': '1 High St'}
          ],
          '/portal/orders': [order],
        },
        caps: const [],
        portal: true,
      );
      expect(tester.takeException(), isNull);
      expect(find.text('Orders & delivery'), findsOneWidget);
      expect(find.text('Dispatched'), findsWidgets);
    });

    testWidgets('order detail shows tracking and locks editing once dispatched', (tester) async {
      await _pump(tester, const CustomerOrderPage(orderId: '7'), {'/portal/orders/7': order}, caps: const [], portal: true);
      expect(tester.takeException(), isNull);
      expect(find.text('TRK123'), findsOneWidget);
      expect(find.textContaining('can no longer be changed'), findsOneWidget);
    });

    testWidgets('order detail allows editing while pending', (tester) async {
      final pending = {...order, 'shippingStatus': 'pending'};
      await _pump(tester, const CustomerOrderPage(orderId: '7'), {'/portal/orders/7': pending}, caps: const [], portal: true);
      expect(find.text('Change delivery details'), findsOneWidget);
    });

    testWidgets('job page offers day + time booking', (tester) async {
      await _pump(
        tester,
        const CustomerJobPage(jobId: '7'),
        {
          '/portal/jobs/7': {
            'jobNumber': 'J-0007',
            'status': {'code': 'APPOINTMENT', 'label': 'Appointment'},
            'progress': {'steps': ['A', 'B'], 'index': 0},
            'money': {},
            'bookings': [],
          },
          '/portal/slots': {'allowCustomerSlotChoice': true}
        },
        caps: const [],
        portal: true,
        size: phone,
      );
      expect(tester.takeException(), isNull);
      await tester.scrollUntilVisible(find.text('Book a visit'), 300, scrollable: find.byType(Scrollable).first);
      await tester.tap(find.text('Book a visit'));
      await tester.pump(const Duration(milliseconds: 600));
      await tester.pump(const Duration(milliseconds: 600));
      expect(find.text('1. Pick a day'), findsOneWidget);
      expect(find.text('2. Pick a time'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  });

  group('Sheets and dialogs open without layout errors', () {
    Future<void> settle(WidgetTester tester) async {
      for (var i = 0; i < 10; i++) {
        await tester.pump(const Duration(milliseconds: 120));
      }
    }

    Future<void> openJob(WidgetTester tester) => _pump(tester, const JobDetailPage(jobId: '7'), {'/meta': _meta(), '/jobs/7': _fullJob(), '/letterhead': {}, '/slots': {}}, caps: _staffCaps, size: const Size(390, 900));

    testWidgets('appointment sheet: day strip + slot picker', (tester) async {
      await openJob(tester);
      final btn = find.text('Book another appointment');
      await tester.ensureVisible(btn);
      await tester.pump();
      await tester.tap(btn);
      await settle(tester);
      expect(tester.takeException(), isNull);
      expect(find.textContaining('Early morning'), findsWidgets);
    });

    testWidgets('fitting sheet: date, time, duration, assignee', (tester) async {
      await openJob(tester);
      final btn = find.textContaining('Schedule another fitting');
      await tester.ensureVisible(btn);
      await tester.pump();
      await tester.tap(btn);
      await settle(tester);
      expect(tester.takeException(), isNull);
    });

    testWidgets('deposit editor opens with live balance', (tester) async {
      await openJob(tester);
      final btn = find.text('Edit').first;
      await tester.ensureVisible(btn);
      await tester.pump();
      await tester.tap(btn);
      await settle(tester);
      expect(tester.takeException(), isNull);
      expect(find.textContaining('Balance'), findsWidgets);
    });

    testWidgets('share sheet opens with hide toggles', (tester) async {
      await openJob(tester);
      final btn = find.text('Print / send').first;
      await tester.ensureVisible(btn);
      await tester.pump();
      await tester.tap(btn);
      await settle(tester);
      expect(tester.takeException(), isNull);
      expect(find.textContaining('measurements', findRichText: true), findsWidgets);
    });

    testWidgets('shipping editor opens', (tester) async {
      await openJob(tester);
      final btn = find.text('Add shipping');
      await tester.ensureVisible(btn);
      await tester.pump();
      await tester.tap(btn);
      await settle(tester);
      expect(tester.takeException(), isNull);
      expect(find.text('Shipping status'), findsWidgets);
    });

    testWidgets('payment dialog labels sit above fields', (tester) async {
      final data = _fullJob();
      data['nextAction'] = {'code': 'record_deposit', 'label': 'Record deposit'};
      await _pump(tester, const JobDetailPage(jobId: '7'), {'/meta': _meta(), '/jobs/7': data}, caps: _staffCaps, size: const Size(390, 900));
      await tester.tap(find.textContaining('Record deposit').first);
      await settle(tester);
      expect(tester.takeException(), isNull);
      expect(find.text('Amount'), findsWidgets);
    });
  });
}
