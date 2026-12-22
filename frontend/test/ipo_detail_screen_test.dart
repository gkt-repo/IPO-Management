import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ipo_tracker/core/api/api_client.dart';
import 'package:ipo_tracker/core/constants/app_colors.dart';
import 'package:ipo_tracker/core/theme/app_theme.dart';
import 'package:ipo_tracker/providers/ipo_provider.dart';
import 'package:ipo_tracker/providers/refresh_job_provider.dart';
import 'package:ipo_tracker/screens/ipo/ipo_detail_screen.dart';

class _SelectedPanIpoNotifier extends IpoListNotifier {
  final String panId;
  _SelectedPanIpoNotifier(this.panId);

  @override
  IpoListState build() => IpoListState(
        isLoading: false,
        ipos: const [],
        selectedPanId: panId,
      );
}

class _NoopRefresh extends RefreshJobNotifier {
  @override
  Future<void> triggerAppOpenRefresh() async {}

  @override
  Future<void> triggerManualRefresh({String? panId}) async {}
}

Map<String, dynamic> _baseDetailPayload({
  required List<Map<String, dynamic>> subscriptionCategories,
  Map<String, dynamic>? financials,
  bool applied = true,
  String status = 'PENDING',
  int? allottedQuantity,
  List<Map<String, dynamic>>? history,
}) {
  final now = DateTime.now().toUtc();
  return {
    'ipo': {
      'id': 'ipo-1',
      'name': 'Apex Precision Systems Limited',
      'slug': 'apex-precision-systems',
      'issueType': 'MAINBOARD',
      'openDate': now.subtract(const Duration(days: 1)).toIso8601String(),
      'closeDate': now.add(const Duration(days: 1)).toIso8601String(),
      'allotmentDate': now.add(const Duration(days: 3)).toIso8601String(),
      'listingDate': now.add(const Duration(days: 5)).toIso8601String(),
      'priceBand': '₹400 - ₹420',
      'lotSize': 35,
      'issueSize': 4500000000,
      'registrar': 'KFINTECH',
      'officialVerificationUrl': 'https://ipostatus.kfintech.com/',
      'status': status,
      'hasApplied': applied,
      'allottedQuantity': allottedQuantity,
      'appliedPanCount': applied ? 1 : 0,
      'allottedPanCount': status == 'ALLOTTED' ? 1 : 0,
      'subscription': {
        'source': 'NSE',
        'totalTimes': 8.55,
        'updatedAt': now.toIso8601String(),
        'checkedAt': now.toIso8601String(),
        'final': false,
        'categories': subscriptionCategories,
      },
      'financials': ?financials,
    },
    'panChecks': [
      {
        'panId': 'pan-1',
        'label': 'Self',
        'panMasked': 'ABCDE****F',
        'hasApplied': applied,
        'status': applied ? status : 'NOT_APPLIED',
        'allottedQuantity': allottedQuantity,
        'lastCheckedAt': now.toIso8601String(),
      },
    ],
    'appliedPanCount': applied ? 1 : 0,
    'allottedPanCount': status == 'ALLOTTED' ? 1 : 0,
    'currentCheck': applied
        ? {
            'status': status,
            'allottedQuantity': allottedQuantity,
            'checkedAt': now.toIso8601String(),
          }
        : null,
    'history': history ??
        [
          {
            'id': 'hist-1',
            'savedPanId': 'pan-1',
            'panLabel': 'Self',
            'panMasked': 'ABCDE****F',
            'status': 'PENDING',
            'source': 'PEEK',
            'timestamp': now.toIso8601String(),
          },
        ],
  };
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late InterceptorsWrapper interceptor;
  late Map<String, dynamic> mockPayload;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'jwt_token': 'test-token'});
    mockPayload = _baseDetailPayload(
      subscriptionCategories: [
        {
          'key': 'QIB',
          'label': 'QIB',
          'times': 12.43,
          'sharesOffered': 749000,
          'sharesBid': 9311274,
        },
        {
          'key': 'NII',
          'label': 'NII',
          'times': 10.12,
          'sharesOffered': 561750,
          'sharesBid': 5684910,
        },
        {
          'key': 'BNII',
          'label': 'bNII (>₹10L)',
          'times': 12.17,
          'sharesOffered': 374500,
          'sharesBid': 4557665,
        },
        {
          'key': 'SNII',
          'label': 'sNII (₹2L–₹10L)',
          'times': 6.02,
          'sharesOffered': 187250,
          'sharesBid': 1127245,
        },
        {
          'key': 'RETAIL',
          'label': 'Retail',
          'times': 4.91,
          'sharesOffered': 1310750,
          'sharesBid': 6435783,
        },
        {'key': 'TOTAL', 'label': 'Total', 'times': 8.55},
      ],
    );

    interceptor = InterceptorsWrapper(
      onRequest: (options, handler) {
        if (options.path.startsWith('/api/ipo/')) {
          return handler.resolve(
            Response(requestOptions: options, data: mockPayload),
          );
        }
        return handler.reject(
          DioException(
            requestOptions: options,
            type: DioExceptionType.connectionError,
          ),
        );
      },
    );
    ApiClient().dio.interceptors.insert(0, interceptor);
  });

  tearDown(() {
    ApiClient().dio.interceptors.remove(interceptor);
  });

  Future<void> pumpDetail(
    WidgetTester tester, {
    Brightness brightness = Brightness.light,
  }) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.platformBrightnessTestValue = brightness;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [refreshJobProvider.overrideWith(_NoopRefresh.new)],
        child: MaterialApp(
          theme: AppTheme.light,
          darkTheme: AppTheme.dark,
          themeMode: ThemeMode.system,
          home: const IpoDetailScreen(ipoId: 'ipo-1'),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets(
    'separates IPO Details and Application & Status sections cleanly',
    (tester) async {
      await pumpDetail(tester);

      // Default tab: IPO Details only
      expect(find.text('IPO Details'), findsOneWidget);
      expect(find.text('Application & Status'), findsOneWidget);
      expect(find.text('IPO Timeline'), findsOneWidget);
      expect(find.text('Subscription Status'), findsOneWidget);
      expect(find.text('Issue Details'), findsOneWidget);

      // Application-only widgets must not appear in IPO Details
      expect(find.text('Tracked PANs'), findsNothing);
      expect(find.textContaining('Track by PAN'), findsNothing);
      expect(find.text('Official Registrar Verification'), findsNothing);
      expect(find.text('Allotment Check History'), findsNothing);

      // Switch to Application & Status via tap
      await tester.tap(find.text('Application & Status'));
      await tester.pumpAndSettle();

      expect(find.text('Allotment Pending'), findsOneWidget);
      expect(find.text('Applied (1/1)'), findsOneWidget);
      expect(find.text('Track by PAN (1/1)'), findsOneWidget);
      expect(find.text('Official Registrar Verification'), findsOneWidget);
      expect(find.text('Verify on KFintech Portal'), findsOneWidget);
      expect(find.text('Allotment Check History'), findsOneWidget);

      // IPO Details-only widgets must not appear in Application & Status
      expect(find.text('IPO Timeline'), findsNothing);
      expect(find.text('Subscription Status'), findsNothing);
      expect(find.text('Issue Details'), findsNothing);

      // Swipe back to IPO Details
      await tester.fling(find.byType(PageView), const Offset(300, 0), 1000);
      await tester.pumpAndSettle();
      expect(find.text('Subscription Status'), findsOneWidget);
      expect(find.text('Allotment Check History'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'hides bNII and sNII until NII is tapped and highlights Retail vibrantly',
    (tester) async {
      await pumpDetail(tester);

      // Combined NII shown; bNII and sNII hidden initially
      expect(find.text('NII'), findsOneWidget);
      expect(find.text('10.12x'), findsOneWidget);
      expect(find.text('bNII (>₹10L)'), findsNothing);
      expect(find.text('sNII (₹2L–₹10L)'), findsNothing);
      expect(find.byIcon(Icons.expand_more_rounded), findsOneWidget);

      // Retail is vibrant while QIB and NII are muted
      final retailText = tester.widget<Text>(find.text('4.91x'));
      final qibText = tester.widget<Text>(find.text('12.43x'));
      final niiText = tester.widget<Text>(find.text('10.12x'));
      expect(retailText.style?.color, AppColors.success);
      expect(retailText.style?.fontSize, greaterThan(qibText.style!.fontSize!));
      expect(qibText.style?.color, AppColors.textSecondary);
      expect(niiText.style?.color, AppColors.textSecondary);

      // Tap NII to expand bNII and sNII
      await tester.ensureVisible(find.text('NII'));
      await tester.tap(find.text('NII'));
      await tester.pumpAndSettle();

      expect(find.text('bNII (>₹10L)'), findsOneWidget);
      expect(find.text('sNII (₹2L–₹10L)'), findsOneWidget);
      expect(find.text('12.17x'), findsOneWidget);
      expect(find.text('6.02x'), findsOneWidget);
      expect(
        tester.widget<Text>(find.text('12.17x')).style?.color,
        AppColors.textTertiary,
      );

      // Tap NII again to collapse
      await tester.tap(find.text('NII'));
      await tester.pumpAndSettle();
      expect(find.text('bNII (>₹10L)'), findsNothing);
      expect(find.text('sNII (₹2L–₹10L)'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'synthesizes expandable NII row when only bNII and sNII are present',
    (tester) async {
      mockPayload = _baseDetailPayload(
        subscriptionCategories: [
          {'key': 'QIB', 'label': 'QIB', 'times': 3.5},
          {
            'key': 'BNII',
            'label': 'bNII (>₹10L)',
            'times': 4.0,
            'sharesOffered': 1000,
            'sharesBid': 4000,
          },
          {
            'key': 'SNII',
            'label': 'sNII (₹2L–₹10L)',
            'times': 2.0,
            'sharesOffered': 1000,
            'sharesBid': 2000,
          },
          {'key': 'RETAIL', 'label': 'Retail', 'times': 0.75},
          {'key': 'TOTAL', 'label': 'Total', 'times': 2.0},
        ],
      );

      await pumpDetail(tester);

      // Combined NII = (4000 + 2000) / (1000 + 1000) = 3.00x
      expect(find.text('NII'), findsOneWidget);
      expect(find.text('3.00x'), findsOneWidget);
      expect(find.text('bNII (>₹10L)'), findsNothing);
      expect(find.text('sNII (₹2L–₹10L)'), findsNothing);

      // Retail < 1x still uses vibrant accent color
      expect(
        tester.widget<Text>(find.text('0.75x')).style?.color,
        AppColors.accent,
      );

      await tester.ensureVisible(find.text('NII'));
      await tester.tap(find.text('NII'));
      await tester.pumpAndSettle();
      expect(find.text('bNII (>₹10L)'), findsOneWidget);
      expect(find.text('sNII (₹2L–₹10L)'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'non-expandable NII without sub-categories renders cleanly in dark mode',
    (tester) async {
      mockPayload = _baseDetailPayload(
        applied: false,
        status: 'NOT_APPLIED',
        subscriptionCategories: [
          {'key': 'QIB', 'label': 'QIB', 'times': 2.1},
          {'key': 'NII', 'label': 'NII', 'times': 1.4},
          {'key': 'RETAIL', 'label': 'Retail', 'times': 3.2},
          {'key': 'TOTAL', 'label': 'Total', 'times': 2.5},
        ],
        history: [],
      );

      await pumpDetail(tester, brightness: Brightness.dark);

      expect(find.byIcon(Icons.expand_more_rounded), findsNothing);
      expect(
        tester.widget<Text>(find.text('3.20x')).style?.color,
        AppColors.darkSuccess,
      );
      expect(
        tester.widget<Text>(find.text('1.40x')).style?.color,
        AppColors.darkTextSecondary,
      );

      await tester.tap(find.text('Application & Status'));
      await tester.pumpAndSettle();
      expect(find.text('Not Applied'), findsOneWidget);
      expect(find.text('No previous check logs for this IPO.'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'shows neutral pending styling for allotted IPO awaiting listing',
    (tester) async {
      mockPayload = _baseDetailPayload(
        applied: true,
        status: 'ALLOTTED',
        allottedQuantity: 35,
        subscriptionCategories: [
          {'key': 'TOTAL', 'label': 'Total', 'times': 4.5},
        ],
      );

      await pumpDetail(tester);
      await tester.tap(find.text('Application & Status'));
      await tester.pumpAndSettle();

      expect(find.text('Allotment Profit Calculation'), findsOneWidget);
      expect(find.text('Awaiting Listing'), findsOneWidget);
      expect(find.text('Total Invested Amount'), findsOneWidget);
      expect(find.text('LISTING DAY PROFIT'), findsNothing);
      expect(find.byIcon(Icons.trending_up_rounded), findsNothing);
      expect(find.byIcon(Icons.schedule_rounded), findsWidgets);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'renders Company Performance bar chart, supports year selection and metric filters',
    (tester) async {
      mockPayload = _baseDetailPayload(
        subscriptionCategories: [
          {'key': 'RETAIL', 'label': 'Retail', 'times': 1.5},
          {'key': 'TOTAL', 'label': 'Total', 'times': 2.0},
        ],
        financials: {
          'source': 'GROWW',
          'unit': 'CR',
          'checkedAt': DateTime.now().toUtc().toIso8601String(),
          'years': [
            {
              'year': '2024',
              'revenue': 223.19,
              'profit': 90.06,
              'totalAssets': 316.45,
            },
            {
              'year': '2025',
              'revenue': 472.5,
              'profit': 146.79,
              'totalAssets': 580.04,
            },
            {
              'year': '2026',
              'revenue': 615.51,
              'profit': 200.92,
              'totalAssets': 980.31,
            },
          ],
        },
      );

      await pumpDetail(tester);

      // Defaults to latest year (2026) breakdown
      expect(find.text('Company Performance'), findsOneWidget);
      expect(find.text('2026 Breakdown'), findsOneWidget);
      expect(find.text('₹615.51 Cr'), findsOneWidget);
      expect(find.text('₹200.92 Cr'), findsOneWidget);
      expect(find.text('₹980.31 Cr'), findsOneWidget);
      expect(find.text('Net margin 32.6%'), findsOneWidget);

      // Tap 2024 column to inspect that year
      await tester.ensureVisible(find.text('2024'));
      await tester.tap(find.text('2024'));
      await tester.pumpAndSettle();
      expect(find.text('2024 Breakdown'), findsOneWidget);
      expect(find.text('₹223.19 Cr'), findsOneWidget);
      expect(find.text('₹90.06 Cr'), findsOneWidget);
      expect(find.text('₹316.45 Cr'), findsOneWidget);

      // Switch to Profit filter tab
      await tester.ensureVisible(find.text('Profit').first);
      await tester.tap(find.text('Profit').first);
      await tester.pumpAndSettle();
      expect(find.text('₹90.1'), findsOneWidget);
      expect(find.text('₹147'), findsOneWidget);
      expect(find.text('₹201'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'renders negative profit loss bars cleanly in dark mode',
    (tester) async {
      mockPayload = _baseDetailPayload(
        subscriptionCategories: [
          {'key': 'TOTAL', 'label': 'Total', 'times': 1.2},
        ],
        financials: {
          'source': 'GROWW',
          'unit': 'CR',
          'checkedAt': DateTime.now().toUtc().toIso8601String(),
          'years': [
            {
              'year': '2024',
              'revenue': 4454.52,
              'profit': -1214.79,
              'totalAssets': 2898.27,
            },
            {
              'year': '2025',
              'revenue': 11109.95,
              'profit': -4699.71,
              'totalAssets': 13800.13,
            },
            {
              'year': '2026',
              'revenue': 22623.58,
              'profit': -5905.19,
              'totalAssets': 13510.11,
            },
          ],
        },
      );

      await pumpDetail(tester, brightness: Brightness.dark);

      expect(find.text('Company Performance'), findsOneWidget);
      expect(find.text('Loss'), findsOneWidget);
      expect(find.text('Profit (Loss)'), findsOneWidget);
      expect(find.text('-₹5,905.19 Cr'), findsOneWidget);
      expect(
        tester.widget<Text>(find.text('-₹5,905.19 Cr')).style?.color,
        AppColors.darkError,
      );

      await tester.ensureVisible(find.text('Profit').first);
      await tester.tap(find.text('Profit').first);
      await tester.pumpAndSettle();
      expect(find.text('-₹5.9K'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'scopes status banner, profit, and history to dashboard PAN filter with non-destructive toggle',
    (tester) async {
      final now = DateTime.now().toUtc();
      mockPayload = {
        ..._baseDetailPayload(
          applied: true,
          status: 'ALLOTTED',
          allottedQuantity: 20,
          subscriptionCategories: [
            {'key': 'TOTAL', 'label': 'Total', 'times': 2.0},
          ],
          history: [
            {
              'id': 'hist-self',
              'savedPanId': 'pan-1',
              'panLabel': 'Self',
              'panMasked': 'ABCDE****F',
              'status': 'ALLOTTED',
              'source': 'PEEK',
              'timestamp': now.toIso8601String(),
            },
            {
              'id': 'hist-mom',
              'savedPanId': 'pan-2',
              'panLabel': 'Mom',
              'panMasked': 'XYZPA****Q',
              'status': 'NOT_ALLOTTED',
              'source': 'PEEK',
              'timestamp': now.toIso8601String(),
            },
          ],
        ),
        'panChecks': [
          {
            'panId': 'pan-1',
            'label': 'Self',
            'panMasked': 'ABCDE****F',
            'hasApplied': true,
            'status': 'ALLOTTED',
            'allottedQuantity': 20,
            'lastCheckedAt': now.toIso8601String(),
          },
          {
            'panId': 'pan-2',
            'label': 'Mom',
            'panMasked': 'XYZPA****Q',
            'hasApplied': true,
            'status': 'NOT_ALLOTTED',
            'allottedQuantity': 0,
            'lastCheckedAt': now.toIso8601String(),
          },
        ],
        'appliedPanCount': 2,
        'allottedPanCount': 1,
      };

      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final container = ProviderContainer(
        overrides: [
          refreshJobProvider.overrideWith(_NoopRefresh.new),
          ipoListProvider.overrideWith(() => _SelectedPanIpoNotifier('pan-2')),
        ],
      );
      addTearDown(container.dispose);

      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp(
            theme: AppTheme.light,
            home: const IpoDetailScreen(ipoId: 'ipo-1'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.text('Application & Status'));
      await tester.pumpAndSettle();

      // Scoped to Mom: shows Not Allotted, hides profit card, shows only Mom history.
      expect(find.text('No Shares Allotted'), findsOneWidget);
      expect(find.text('Allotment Profit Calculation'), findsNothing);
      expect(find.text('Not Allotted • Mom (XYZPA****Q)'), findsOneWidget);
      expect(find.text('Allotted • Self (ABCDE****F)'), findsNothing);
      expect(find.text('Mom · Show all'), findsOneWidget);

      // Toggling Show all reveals aggregated status, profit card, and both histories
      // without clearing the Dashboard PAN filter.
      await tester.tap(find.text('Mom · Show all'));
      await tester.pumpAndSettle();

      expect(find.text('20 Shares Allotted!'), findsOneWidget);
      expect(find.text('Allotment Profit Calculation'), findsOneWidget);
      expect(find.text('Allotted • Self (ABCDE****F)'), findsOneWidget);
      expect(find.text('Not Allotted • Mom (XYZPA****Q)'), findsOneWidget);
      expect(find.text('Filter: Mom'), findsOneWidget);
      expect(container.read(ipoListProvider).selectedPanId, 'pan-2');
      expect(tester.takeException(), isNull);
    },
  );
}
