import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rabs_mobile/core/rabs_repo.dart';
import 'package:rabs_mobile/core/status_colors.dart';
import 'package:rabs_mobile/core/uploads.dart';
import 'package:rabs_mobile/core/units.dart';
import 'package:rabs_mobile/features/customer/customer_order_page.dart';
import 'package:rabs_mobile/features/staff/quote_page.dart';
import 'package:rabs_mobile/shared/deposit_editor.dart';
import 'package:rabs_mobile/shared/forms.dart';
import 'package:rabs_mobile/shared/visit_lifecycle.dart';

void main() {
  group('Area units (m² / sq yd)', () {
    test('converts both ways', () {
      expect(sqmToSqyd(10), closeTo(11.96, 0.01));
      expect(sqydToSqm(12), closeTo(10.03, 0.01));
      expect(sqydToSqm(sqmToSqyd(7.5)), closeTo(7.5, 1e-9));
    });

    test('parseNum tolerates strings, commas and junk', () {
      expect(parseNum('1,234.5'), 1234.5);
      expect(parseNum('  '), isNull);
      expect(parseNum('null'), isNull);
      expect(parseNum(null), isNull);
      expect(parseNum(3), 3.0);
    });

    test('both areas are always shown together', () {
      final s = fmtBothAreas(sqm: 10);
      expect(s, contains('m²'));
      expect(s, contains('sq yd'));
      final fromYd = fmtBothAreas(sqyd: 12);
      expect(fromYd, contains('10.03'));
    });

    test('areasOf derives the missing unit and totals rooms', () {
      final a = areasOf({'areaM2': 8.3612736});
      expect(a.sqyd, closeTo(10, 1e-6));
      final t = totalAreas([
        {'areaM2': 10},
        {'areaSqyd': 12},
        {'name': 'no area'},
      ]);
      expect(t.sqm, closeTo(20.03, 0.01));
    });
  });

  group('Status colours', () {
    test('default status palette has no duplicates', () {
      StatusColors.load(null);
      const codes = [
        'NEW', 'APPOINTMENT', 'MEASUREMENT', 'QUOTE_DRAFT', 'QUOTE_SENT', 'ACCEPTED', 'DEPOSIT_PENDING', 'CONFIRMED',
        'MATERIALS_PENDING', 'READY_TO_FIT', 'DELIVERY_REQUIRED', 'FITTING_BOOKED', 'FITTING_TODAY', 'FITTING_COMPLETE',
        'DELIVERY_BOOKED', 'DELIVERY_COMPLETE', 'BALANCE_PENDING', 'FULLY_PAID', 'ISSUE', 'CLOSED',
      ];
      final seen = <int>{};
      for (final c in codes) {
        expect(seen.add(StatusColors.of(c).toARGB32()), isTrue, reason: '$c repeats another status colour');
      }
    });

    test('API duplicates are replaced, unique API colours are kept', () {
      StatusColors.load([
        {'code': 'A', 'color': '#112233'},
        {'code': 'B', 'color': '#112233'},
        {'code': 'C', 'color': '#445566'},
      ]);
      expect(StatusColors.of('A').toARGB32(), const Color(0xFF112233).toARGB32());
      expect(StatusColors.of('B').toARGB32(), isNot(StatusColors.of('A').toARGB32()));
      expect(StatusColors.of('C').toARGB32(), const Color(0xFF445566).toARGB32());
      StatusColors.load(null);
    });

    test('quote and shipping statuses are all different', () {
      final q = ['draft', 'sent', 'accepted', 'declined', 'superseded', 'expired'].map((s) => quoteStatusColors(s).bg).toSet();
      expect(q.length, 6);
      final sh = ['not_required', 'pending', 'packed', 'dispatched', 'in_transit', 'out_for_delivery', 'delivered', 'failed'].map((s) => shippingColors(s).bg).toSet();
      expect(sh.length, 8);
    });
  });

  group('Time slots & media rules', () {
    test('TimeSlot parses objects, key aliases and plain strings', () {
      final a = TimeSlot.fromJson({'id': 'am', 'label': 'Morning', 'startTime': '09:00', 'endTime': '12:00'})!;
      expect(a.id, 'am');
      expect(a.start, '09:00');
      expect(a.durationMin, 180);
      final b = TimeSlot.fromJson('Afternoon 13:00-17:00');
      expect(b, isNotNull);
      expect(b!.start, '13:00');
      expect(TimeSlot.defaults(), isNotEmpty);
    });

    test('MediaStage blocks only when required and short', () {
      final s = MediaStage.fromJson({'enabled': true, 'required': true, 'minCount': 2, 'actualCount': 1});
      expect(s.blocking, isTrue);
      expect(s.missing, 1);
      expect(s.withActual(2).blocking, isFalse);
      expect(MediaStage.fromJson({'enabled': false, 'required': true, 'minCount': 2}).blocking, isFalse);
      expect(MediaStage.fromJson(null).blocking, isFalse);
    });

    test('MediaRules reads job.mediaStatus', () {
      final r = MediaRules.from({
        'fitting_after': {'required': true, 'minCount': 1, 'actualCount': 0, 'met': false},
        'measurement': {'required': false, 'minCount': 0, 'actualCount': 0, 'met': true},
      });
      expect(r.stage('fitting_after').blocking, isTrue);
      expect(r.stage('delivery_after').blocking, isFalse);
      expect(r.any, isTrue);
    });
  });

  group('Letterhead + repo helpers', () {
    test('Letterhead falls back to brand defaults and accepts aliases', () {
      final lh = Letterhead.fromSource({
        'letterhead': {'businessName': 'RABS Ltd', 'vatNo': 'GB123', 'primaryColor': '#A31F24'},
      });
      expect(lh.businessName, 'RABS Ltd');
      expect(lh.vatNumber, 'GB123');
      expect(Letterhead.fromSource(null).businessName, isNotEmpty);
    });

    test('asMap / asMapList never throw on odd shapes', () {
      expect(asMap(null), isEmpty);
      expect(asMap('x'), isEmpty);
      expect(asMapList('x'), isEmpty);
      expect(asMapList([{'a': 1}, 'junk', null]).length, 1);
      expect(pickAny({'b': 2}, ['a', 'b']), 2);
    });

    test('ymd pads', () {
      expect(ymd(DateTime(2026, 3, 4)), '2026-03-04');
    });
  });

  group('Uploads', () {
    test('sniffs image types from magic bytes even with no extension', () {
      final jpeg = Uint8List.fromList([0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0]);
      final png = Uint8List.fromList([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0]);
      expect(sniffImage(jpeg)?.mime, 'image/jpeg');
      expect(sniffImage(png)?.mime, 'image/png');
      expect(sniffImage(Uint8List(4)), isNull);
    });

    test('field name is one the API accepts', () {
      expect(kUploadField, 'files');
    });
  });

  group('Visit lifecycle', () {
    test('progress follows timestamps and stage', () {
      expect(visitProgress({}, null), 0);
      expect(visitProgress({'dispatchedAt': '2026-01-01T09:00:00Z'}, null), 1);
      expect(visitProgress({'dispatchedAt': 'x', 'arrivedAt': 'x', 'measuredAt': 'x'}, null), 3);
      expect(visitProgress({'visitStage': 'completed'}, null), 5);
    });
  });

  group('Shipping fields', () {
    test('shipField reads top-level, nested shipping and job maps', () {
      expect(shipField({'shippingStatus': 'packed'}, 'shippingStatus'), 'packed');
      expect(shipField({'shipping': {'status': 'dispatched'}}, 'shippingStatus'), 'dispatched');
      expect(shipField({'job': {'shippingTrackingNumber': 'T1'}}, 'shippingTrackingNumber'), 'T1');
      expect(shipField({'shippingStatus': null}, 'shippingStatus'), isNull);
      // The job's own `status` map must never be mistaken for the shipping status.
      expect(shipField({'status': {'code': 'X'}}, 'shippingStatus'), isNull);
    });
  });

  group('Widgets', () {
    testWidgets('QtyStepper increments and respects min', (tester) async {
      var v = 1.0;
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(body: StatefulBuilder(builder: (c, set) => QtyStepper(value: v, min: 1, onChanged: (n) => set(() => v = n)))),
      ));
      await tester.tap(find.byIcon(Icons.add));
      await tester.pump();
      expect(v, 2.0);
      await tester.tap(find.byIcon(Icons.remove));
      await tester.pump();
      expect(v, 1.0);
      final minus = tester.widget<IconButton>(find.widgetWithIcon(IconButton, Icons.remove));
      expect(minus.onPressed, isNull);
    });

    testWidgets('DepositSummary shows live balance after deposit', (tester) async {
      await tester.pumpWidget(const MaterialApp(home: Scaffold(body: SingleChildScrollView(child: DepositSummary(total: 1000, deposit: 500, paid: 0, percent: 50)))));
      expect(find.textContaining('50'), findsWidgets);
      expect(find.textContaining('500'), findsWidgets);
    });

    testWidgets('form dialog keeps label and field apart (no overlap)', (tester) async {
      await tester.pumpWidget(MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (c) => TextButton(
              onPressed: () => showRabsDialog<void>(
                c,
                title: 'Test',
                builder: (_) => const FormStack(children: [TextField(decoration: InputDecoration(labelText: 'First')), TextField(decoration: InputDecoration(labelText: 'Second'))]),
                actions: (ctx) => [TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('OK'))],
              ),
              child: const Text('open'),
            ),
          ),
        ),
      ));
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      final first = tester.getRect(find.byType(TextField).at(0));
      final second = tester.getRect(find.byType(TextField).at(1));
      expect(second.top - first.bottom, greaterThanOrEqualTo(8), reason: 'fields must not touch/overlap');
    });
  });
}
