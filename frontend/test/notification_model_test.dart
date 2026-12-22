import 'package:flutter_test/flutter_test.dart';
import 'package:ipo_tracker/core/models/notification_model.dart';

void main() {
  test('parses notification items and resolves deep-link route', () {
    final item = NotificationItemModel.fromJson({
      'id': 'n-1',
      'ipoId': 'ipo-42',
      'type': 'ALLOTMENT_MIXED',
      'title': 'Acme Ltd — 1 of 2 PANs Allotted',
      'body': 'Self: 15 shares • Mom: Not allotted',
      'data': {'ipoId': 'ipo-42', 'route': '/ipo/ipo-42'},
      'readAt': null,
      'pushStatus': 'SENT',
      'emailStatus': 'SKIPPED',
      'createdAt': '2026-12-22T12:00:00.000Z',
    });

    expect(item.type, NotificationTypeEnum.mixed);
    expect(item.isUnread, isTrue);
    expect(item.targetRoute, '/ipo/ipo-42');

    final readItem = item.copyWith(readAt: DateTime.utc(2026, 12, 22, 12, 5));
    expect(readItem.isUnread, isFalse);
  });

  test('falls back to /ipo/:id when data.route is missing', () {
    final item = NotificationItemModel.fromJson({
      'id': 'n-2',
      'ipoId': 'ipo-99',
      'type': 'ALLOTMENT_ALLOTTED',
      'title': 'Test',
      'body': 'Self: 10 shares allotted.',
      'data': {},
      'readAt': '2026-12-22T12:05:00.000Z',
      'pushStatus': 'SENT',
      'emailStatus': 'SKIPPED',
      'createdAt': '2026-12-22T12:00:00.000Z',
    });

    expect(item.type, NotificationTypeEnum.allotted);
    expect(item.isUnread, isFalse);
    expect(item.targetRoute, '/ipo/ipo-99');
  });

  test('parses notification preferences', () {
    final prefs = NotificationPreferencesModel.fromJson({
      'pushNotificationsEnabled': true,
      'emailNotificationsEnabled': true,
      'pushConfigured': false,
      'emailConfigured': true,
      'activeDeviceCount': 2,
    });

    expect(prefs.pushNotificationsEnabled, isTrue);
    expect(prefs.emailNotificationsEnabled, isTrue);
    expect(prefs.pushConfigured, isFalse);
    expect(prefs.emailConfigured, isTrue);
    expect(prefs.activeDeviceCount, 2);
  });
}
