import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../providers/auth_provider.dart';
import '../screens/auth/login_screen.dart';
import '../screens/auth/register_screen.dart';
import '../screens/dashboard/dashboard_screen.dart';
import '../screens/pan/pan_settings_screen.dart';
import '../screens/ipo/ipo_detail_screen.dart';
import '../screens/notifications/notifications_screen.dart';
import '../screens/webview/in_app_web_view_screen.dart';

final routerProvider = Provider<GoRouter>((ref) {
  final authState = ref.watch(authProvider);

  return GoRouter(
    initialLocation: '/dashboard',
    redirect: (context, state) {
      if (authState.isLoading) return null;

      final isAuth = authState.isAuthenticated;
      final isAuthRoute = state.matchedLocation == '/login' || state.matchedLocation == '/register';

      if (!isAuth) {
        return isAuthRoute ? null : '/login';
      }

      if (isAuthRoute) {
        return '/dashboard';
      }

      return null;
    },
    routes: [
      GoRoute(
        path: '/login',
        builder: (context, state) => const LoginScreen(),
      ),
      GoRoute(
        path: '/register',
        builder: (context, state) => const RegisterScreen(),
      ),
      GoRoute(
        path: '/dashboard',
        builder: (context, state) => const DashboardScreen(),
      ),
      GoRoute(
        path: '/pan-settings',
        builder: (context, state) => const PanSettingsScreen(),
      ),
      GoRoute(
        path: '/notifications',
        builder: (context, state) => const NotificationsScreen(),
      ),
      GoRoute(
        path: '/ipo/:id',
        builder: (context, state) {
          final id = state.pathParameters['id'] ?? '';
          return IpoDetailScreen(ipoId: id);
        },
      ),
      GoRoute(
        path: '/webview',
        builder: (context, state) {
          final extra = state.extra as Map<String, dynamic>? ?? {};
          final url = extra['url'] as String? ?? 'https://ipostatus.kfintech.com/';
          final title = extra['title'] as String? ?? 'Registrar Portal';
          return InAppWebViewScreen(url: url, title: title);
        },
      ),
    ],
  );
});
