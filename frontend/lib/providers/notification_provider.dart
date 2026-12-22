import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/api/api_client.dart';
import '../core/constants/api_constants.dart';
import '../core/models/notification_model.dart';
import 'account_session_provider.dart';

class NotificationState {
  final List<NotificationItemModel> items;
  final int unreadCount;
  final bool isLoading;
  final bool isSavingPreferences;
  final bool isSendingTest;
  final String? errorMessage;
  final NotificationPreferencesModel preferences;

  const NotificationState({
    this.items = const [],
    this.unreadCount = 0,
    this.isLoading = false,
    this.isSavingPreferences = false,
    this.isSendingTest = false,
    this.errorMessage,
    this.preferences = const NotificationPreferencesModel(),
  });

  NotificationState copyWith({
    List<NotificationItemModel>? items,
    int? unreadCount,
    bool? isLoading,
    bool? isSavingPreferences,
    bool? isSendingTest,
    String? errorMessage,
    bool clearError = false,
    NotificationPreferencesModel? preferences,
  }) {
    return NotificationState(
      items: items ?? this.items,
      unreadCount: unreadCount ?? this.unreadCount,
      isLoading: isLoading ?? this.isLoading,
      isSavingPreferences: isSavingPreferences ?? this.isSavingPreferences,
      isSendingTest: isSendingTest ?? this.isSendingTest,
      errorMessage: clearError ? null : errorMessage ?? this.errorMessage,
      preferences: preferences ?? this.preferences,
    );
  }
}

class NotificationNotifier extends Notifier<NotificationState> {
  final ApiClient _apiClient = ApiClient();

  @override
  NotificationState build() {
    ref.watch(accountSessionProvider);
    return const NotificationState();
  }

  bool _isCurrent(AccountSession session) =>
      ref.mounted && identical(ref.read(accountSessionProvider), session);

  Future<void> fetchUnreadCount() async {
    final session = ref.read(accountSessionProvider);
    if (session.userId == null) return;
    try {
      final res = await _apiClient.dio.get(
        ApiConstants.notificationsUnreadCount,
      );
      if (!_isCurrent(session)) return;
      final count = (res.data['unreadCount'] as num?)?.toInt() ?? 0;
      state = state.copyWith(unreadCount: count);
    } catch (_) {
      // Keep last known badge count on transient errors.
    }
  }

  Future<void> fetchNotifications({bool silent = false}) async {
    final session = ref.read(accountSessionProvider);
    if (session.userId == null) return;
    if (!silent) {
      state = state.copyWith(isLoading: true, clearError: true);
    }
    try {
      final res = await _apiClient.dio.get(ApiConstants.notifications);
      if (!_isCurrent(session)) return;
      final rawItems = res.data['items'] as List? ?? [];
      final items = rawItems
          .whereType<Map<String, dynamic>>()
          .map(NotificationItemModel.fromJson)
          .toList();
      final unread =
          (res.data['unreadCount'] as num?)?.toInt() ??
          items.where((i) => i.isUnread).length;
      state = state.copyWith(
        items: items,
        unreadCount: unread,
        isLoading: false,
        clearError: true,
      );
    } catch (_) {
      if (!_isCurrent(session)) return;
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'Could not load notifications right now.',
      );
    }
  }

  Future<void> markRead(String notificationId) async {
    final session = ref.read(accountSessionProvider);
    if (session.userId == null) return;

    final idx = state.items.indexWhere((i) => i.id == notificationId);
    if (idx >= 0 && state.items[idx].isUnread) {
      final updated = [...state.items];
      updated[idx] = updated[idx].copyWith(readAt: DateTime.now());
      final nextUnread = state.unreadCount > 0 ? state.unreadCount - 1 : 0;
      state = state.copyWith(items: updated, unreadCount: nextUnread);
    }

    try {
      await _apiClient.dio.post(
        '${ApiConstants.notifications}/$notificationId/read',
      );
    } catch (_) {
      if (!_isCurrent(session)) return;
      await fetchNotifications(silent: true);
    }
  }

  Future<void> markAllRead() async {
    final session = ref.read(accountSessionProvider);
    if (session.userId == null) return;

    final now = DateTime.now();
    state = state.copyWith(
      items: state.items
          .map((i) => i.isUnread ? i.copyWith(readAt: now) : i)
          .toList(),
      unreadCount: 0,
    );

    try {
      await _apiClient.dio.post(ApiConstants.notificationsReadAll);
    } catch (_) {
      if (!_isCurrent(session)) return;
      await fetchNotifications(silent: true);
    }
  }

  Future<void> fetchPreferences() async {
    final session = ref.read(accountSessionProvider);
    if (session.userId == null) return;
    try {
      final res = await _apiClient.dio.get(
        ApiConstants.notificationPreferences,
      );
      if (!_isCurrent(session)) return;
      state = state.copyWith(
        preferences: NotificationPreferencesModel.fromJson(
          res.data as Map<String, dynamic>,
        ),
      );
    } catch (_) {
      // Non-fatal in settings view.
    }
  }

  Future<bool> updatePreferences({
    bool? pushNotificationsEnabled,
    bool? emailNotificationsEnabled,
  }) async {
    final session = ref.read(accountSessionProvider);
    if (session.userId == null) return false;
    state = state.copyWith(isSavingPreferences: true);
    try {
      final res = await _apiClient.dio.put(
        ApiConstants.notificationPreferences,
        data: {
          'pushNotificationsEnabled': ?pushNotificationsEnabled,
          'emailNotificationsEnabled': ?emailNotificationsEnabled,
        },
      );
      if (!_isCurrent(session)) return false;
      state = state.copyWith(
        isSavingPreferences: false,
        preferences: NotificationPreferencesModel.fromJson(
          res.data as Map<String, dynamic>,
        ),
      );
      return true;
    } catch (_) {
      if (!_isCurrent(session)) return false;
      state = state.copyWith(isSavingPreferences: false);
      return false;
    }
  }

  Future<({bool success, String message})> sendTestNotification() async {
    final session = ref.read(accountSessionProvider);
    if (session.userId == null) {
      return (success: false, message: 'Sign in required.');
    }
    state = state.copyWith(isSendingTest: true);
    try {
      final res = await _apiClient.dio.post(ApiConstants.notificationTest);
      if (!_isCurrent(session)) {
        return (success: false, message: 'Session changed.');
      }
      state = state.copyWith(isSendingTest: false);
      final pushStatus = res.data['pushStatus'] as String? ?? 'SKIPPED';
      final emailStatus = res.data['emailStatus'] as String? ?? 'SKIPPED';
      final pushConfigured = res.data['pushConfigured'] as bool? ?? false;
      unawaited(fetchNotifications(silent: true));

      if (pushStatus == 'SENT' && emailStatus == 'SENT') {
        return (
          success: true,
          message: 'Test push and email notifications sent!',
        );
      }
      if (pushStatus == 'SENT') {
        return (success: true, message: 'Test push notification sent!');
      }
      if (emailStatus == 'SENT') {
        return (
          success: true,
          message: 'Test email sent (push not active on this device yet).',
        );
      }
      if (!pushConfigured) {
        return (
          success: true,
          message:
              'Saved to inbox. Push delivery activates once Firebase Admin key is set on the backend.',
        );
      }
      return (
        success: true,
        message: 'Saved to inbox. Enable notifications on Android to receive push alerts.',
      );
    } catch (_) {
      if (!_isCurrent(session)) {
        return (success: false, message: 'Session changed.');
      }
      state = state.copyWith(isSendingTest: false);
      return (success: false, message: 'Failed to send test notification.');
    }
  }
}

final notificationProvider =
    NotifierProvider<NotificationNotifier, NotificationState>(
      NotificationNotifier.new,
    );
