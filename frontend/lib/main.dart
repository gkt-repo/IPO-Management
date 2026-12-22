import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_displaymode/flutter_displaymode.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'core/services/notification_service.dart';
import 'core/theme/app_theme.dart';
import 'providers/auth_provider.dart';
import 'providers/notification_provider.dart';
import 'router/app_router.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // 1. Lock screen orientation strictly to portrait
  await SystemChrome.setPreferredOrientations([
    DeviceOrientation.portraitUp,
  ]);

  // 2. Set screen refresh rate to 120Hz / highest supported rate if available on Android
  await _configureRefreshRate();

  runApp(const ProviderScope(child: IpoTrackerApp()));
}

/// Discovers and locks the display mode to 120Hz (or highest available refresh rate)
Future<void> _configureRefreshRate() async {
  if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
    try {
      final List<DisplayMode> supportedModes = await FlutterDisplayMode.supported;
      final DisplayMode activeMode = await FlutterDisplayMode.active;

      // Look for 120Hz mode matching current resolution
      DisplayMode? target120HzMode;
      for (final DisplayMode mode in supportedModes) {
        if (mode.width == activeMode.width &&
            mode.height == activeMode.height &&
            mode.refreshRate.round() == 120) {
          target120HzMode = mode;
          break;
        }
      }

      if (target120HzMode != null) {
        await FlutterDisplayMode.setPreferredMode(target120HzMode);
      } else {
        await FlutterDisplayMode.setHighRefreshRate();
      }
    } catch (e) {
      debugPrint('High refresh rate setup error: $e');
    }
  }
}

class IpoTrackerApp extends ConsumerStatefulWidget {
  const IpoTrackerApp({super.key});

  @override
  ConsumerState<IpoTrackerApp> createState() => _IpoTrackerAppState();
}

class _IpoTrackerAppState extends ConsumerState<IpoTrackerApp> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      NotificationService.instance.initialize(
        onNavigate: (route) {
          if (!mounted) return;
          ref.read(routerProvider).push(route);
        },
        onNotificationReceived: () {
          if (!mounted) return;
          ref.read(notificationProvider.notifier).fetchUnreadCount();
        },
      );
    });
  }

  @override
  Widget build(BuildContext context) {
    final router = ref.watch(routerProvider);
    final authState = ref.watch(authProvider);
    final isReady = !authState.isLoading && authState.isAuthenticated;

    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      NotificationService.instance.setNavigationReady(isReady);
    });

    return MaterialApp.router(
      title: 'Indian IPO Allotment Tracker',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light,
      darkTheme: AppTheme.dark,
      themeMode: ThemeMode.system,
      routerConfig: router,
    );
  }
}
