import 'dart:async';
import 'dart:convert';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import '../api/api_client.dart';
import '../constants/api_constants.dart';

const String kAllotmentChannelId = 'ipo_allotment_alerts';
const String kAllotmentChannelName = 'IPO Allotment Alerts';
const String kAllotmentChannelDescription =
    'Notifications when allotment results are published for your applied IPOs.';

@pragma('vm:entry-point')
Future<void> firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  try {
    await Firebase.initializeApp();
  } catch (e) {
    debugPrint('FCM background init skipped: $e');
  }
}

class NotificationService {
  NotificationService._();
  static final NotificationService instance = NotificationService._();

  final FlutterLocalNotificationsPlugin _localNotifications =
      FlutterLocalNotificationsPlugin();
  final ApiClient _apiClient = ApiClient();

  Future<void>? _initFuture;
  bool _firebaseReady = false;
  bool _canNavigate = false;
  String? _pendingRoute;
  String? _lastSyncedToken;
  void Function(String route)? _onNavigate;
  void Function()? _onNotificationReceived;
  StreamSubscription<RemoteMessage>? _foregroundSub;
  StreamSubscription<RemoteMessage>? _openedSub;
  StreamSubscription<String>? _tokenRefreshSub;

  bool get isSupported =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  bool get isFirebaseReady => _firebaseReady;

  Future<void> initialize({
    void Function(String route)? onNavigate,
    void Function()? onNotificationReceived,
  }) {
    _onNavigate = onNavigate ?? _onNavigate;
    _onNotificationReceived =
        onNotificationReceived ?? _onNotificationReceived;

    if (!isSupported) return Future.value();
    _initFuture ??= _performInitialize();
    return _initFuture!;
  }

  Future<void> _performInitialize() async {
    try {
      await Firebase.initializeApp();
      _firebaseReady = true;
    } catch (e) {
      debugPrint('Firebase initialization skipped: $e');
      return;
    }

    try {
      FirebaseMessaging.onBackgroundMessage(firebaseMessagingBackgroundHandler);

      const androidInit = AndroidInitializationSettings('@mipmap/ic_launcher');
      await _localNotifications.initialize(
        settings: const InitializationSettings(android: androidInit),
        onDidReceiveNotificationResponse: (response) {
          final payload = response.payload;
          if (payload == null || payload.isEmpty) return;
          _dispatchPayload(payload);
        },
      );

      final androidPlugin = _localNotifications
          .resolvePlatformSpecificImplementation<
            AndroidFlutterLocalNotificationsPlugin
          >();
      await androidPlugin?.createNotificationChannel(
        const AndroidNotificationChannel(
          kAllotmentChannelId,
          kAllotmentChannelName,
          description: kAllotmentChannelDescription,
          importance: Importance.high,
        ),
      );

      _foregroundSub = FirebaseMessaging.onMessage.listen((message) {
        _showForegroundNotification(message);
        _onNotificationReceived?.call();
      });

      _openedSub = FirebaseMessaging.onMessageOpenedApp.listen((message) {
        _handleRouteData(message.data);
      });

      // Use classic FCM registration tokens for compatibility with
      // firebase-admin sendEachForMulticast({ tokens }).
      // ignore: deprecated_member_use
      _tokenRefreshSub = FirebaseMessaging.instance.onTokenRefresh.listen((
        token,
      ) {
        unawaited(_registerToken(token));
      });

      // Handle cold-start tap from FCM system notification.
      final initialMessage = await FirebaseMessaging.instance
          .getInitialMessage();
      if (initialMessage != null) {
        _handleRouteData(initialMessage.data);
      }

      // Handle cold-start tap from a foreground/local notification.
      final launchDetails = await _localNotifications
          .getNotificationAppLaunchDetails();
      final launchPayload = launchDetails?.notificationResponse?.payload;
      if (launchDetails?.didNotificationLaunchApp == true &&
          launchPayload != null &&
          launchPayload.isNotEmpty) {
        _dispatchPayload(launchPayload);
      }

      // Always sync current token on cold launch once Firebase finishes initializing.
      unawaited(syncTokenWithBackend());
    } catch (e) {
      debugPrint('Notification setup error: $e');
    }
  }

  Future<void> _ensureInitialized() async {
    final future = _initFuture;
    if (future != null) {
      await future;
    }
  }

  void setNavigationReady(bool ready) {
    _canNavigate = ready;
    if (ready) {
      flushPendingRoute();
    }
  }

  void setCallbacks({
    void Function(String route)? onNavigate,
    void Function()? onNotificationReceived,
  }) {
    if (onNavigate != null) _onNavigate = onNavigate;
    if (onNotificationReceived != null) {
      _onNotificationReceived = onNotificationReceived;
    }
    if (_canNavigate) {
      flushPendingRoute();
    }
  }

  void flushPendingRoute() {
    final route = _pendingRoute;
    final navigator = _onNavigate;
    if (route == null || navigator == null || !_canNavigate) return;
    _pendingRoute = null;
    navigator(route);
  }

  void clearPendingRoute() {
    _pendingRoute = null;
  }

  void _dispatchPayload(String payload) {
    try {
      final data = jsonDecode(payload);
      if (data is Map<String, dynamic>) {
        _handleRouteData(data);
        return;
      }
    } catch (_) {
      // Fall through to raw route check.
    }
    if (payload.startsWith('/')) {
      _enqueueOrNavigate(payload);
    }
  }

  void _handleRouteData(Map<String, dynamic> data) {
    final route = data['route'];
    if (route is String && route.startsWith('/')) {
      _enqueueOrNavigate(route);
      return;
    }
    final ipoId = data['ipoId'];
    if (ipoId is String && ipoId.isNotEmpty) {
      _enqueueOrNavigate('/ipo/$ipoId');
    }
  }

  void _enqueueOrNavigate(String route) {
    if (_canNavigate && _onNavigate != null) {
      _onNavigate!(route);
    } else {
      _pendingRoute = route;
    }
  }

  Future<void> _showForegroundNotification(RemoteMessage message) async {
    final notification = message.notification;
    final title = notification?.title ?? message.data['title']?.toString();
    final body = notification?.body ?? message.data['body']?.toString();
    if (title == null && body == null) return;

    await _localNotifications.show(
      id: message.hashCode & 0x7fffffff,
      title: title,
      body: body,
      notificationDetails: const NotificationDetails(
        android: AndroidNotificationDetails(
          kAllotmentChannelId,
          kAllotmentChannelName,
          channelDescription: kAllotmentChannelDescription,
          importance: Importance.high,
          priority: Priority.high,
          icon: '@mipmap/ic_launcher',
        ),
      ),
      payload: jsonEncode(message.data),
    );
  }

  Future<bool> isPermissionGranted() async {
    if (!isSupported) return false;
    await _ensureInitialized();
    if (!_firebaseReady) return false;
    try {
      final settings = await FirebaseMessaging.instance
          .getNotificationSettings();
      return settings.authorizationStatus == AuthorizationStatus.authorized ||
          settings.authorizationStatus == AuthorizationStatus.provisional;
    } catch (_) {
      return false;
    }
  }

  Future<bool> requestPermissionAndSync() async {
    if (!isSupported) return false;
    await _ensureInitialized();
    if (!_firebaseReady) return false;
    try {
      final settings = await FirebaseMessaging.instance.requestPermission(
        alert: true,
        badge: true,
        sound: true,
      );
      final granted =
          settings.authorizationStatus == AuthorizationStatus.authorized ||
          settings.authorizationStatus == AuthorizationStatus.provisional;
      if (granted) {
        await syncTokenWithBackend();
      }
      return granted;
    } catch (e) {
      debugPrint('Notification permission request failed: $e');
      return false;
    }
  }

  Future<void> syncTokenWithBackend() async {
    if (!isSupported) return;
    await _ensureInitialized();
    if (!_firebaseReady) return;
    final authToken = await _apiClient.getToken();
    if (authToken == null || authToken.isEmpty) return;
    try {
      // ignore: deprecated_member_use
      final fcmToken = await FirebaseMessaging.instance.getToken();
      if (fcmToken != null && fcmToken.isNotEmpty) {
        await _registerToken(fcmToken);
      }
    } catch (e) {
      debugPrint('FCM token fetch failed: $e');
    }
  }

  Future<void> _registerToken(String token) async {
    final authToken = await _apiClient.getToken();
    if (authToken == null || authToken.isEmpty) return;
    try {
      await _apiClient.dio.post(
        ApiConstants.notificationDevices,
        data: {'token': token, 'platform': 'ANDROID'},
      );
      _lastSyncedToken = token;
    } catch (e) {
      debugPrint('Device token registration failed: $e');
    }
  }

  Future<void> unregisterTokenFromBackend() async {
    clearPendingRoute();
    if (!isSupported) return;
    await _ensureInitialized();
    if (!_firebaseReady) return;
    final authToken = await _apiClient.getToken();
    if (authToken == null || authToken.isEmpty) {
      _lastSyncedToken = null;
      return;
    }
    try {
      final token =
          // ignore: deprecated_member_use
          _lastSyncedToken ?? await FirebaseMessaging.instance.getToken();
      if (token == null || token.isEmpty) return;
      await _apiClient.dio.post(
        ApiConstants.notificationDevicesUnregister,
        data: {'token': token},
      );
      _lastSyncedToken = null;
    } catch (e) {
      debugPrint('Device token unregister failed: $e');
    }
  }

  void dispose() {
    _foregroundSub?.cancel();
    _openedSub?.cancel();
    _tokenRefreshSub?.cancel();
  }
}
