import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ipo_tracker/core/constants/app_colors.dart';
import 'package:ipo_tracker/core/models/ipo_model.dart';
import 'package:ipo_tracker/core/models/pan_model.dart';
import 'package:ipo_tracker/core/theme/app_theme.dart';
import 'package:ipo_tracker/core/utils/formatters.dart';
import 'package:ipo_tracker/main.dart';
import 'package:ipo_tracker/providers/auth_provider.dart';
import 'package:ipo_tracker/providers/ipo_provider.dart';
import 'package:ipo_tracker/providers/pan_provider.dart';
import 'package:ipo_tracker/providers/refresh_job_provider.dart';
import 'package:ipo_tracker/screens/auth/login_screen.dart';
import 'package:ipo_tracker/screens/auth/register_screen.dart';
import 'package:ipo_tracker/screens/dashboard/dashboard_screen.dart';
import 'package:ipo_tracker/screens/pan/pan_settings_screen.dart';
import 'package:ipo_tracker/widgets/ipo_card.dart';

class _TestAuth extends AuthNotifier {
  @override
  AuthState build() => AuthState(isLoading: false, isAuthenticated: false);
}

class _TestPan extends PanNotifier {
  @override
  PanState build() => PanState(
        isLoading: false,
        pans: [
          SavedPanModel(
            id: 'pan-1',
            label: 'Self',
            panMasked: 'ABCDE****F',
            consentGiven: true,
          ),
        ],
      );

  @override
  Future<void> fetchSavedPans() async {}
}

class _TestIpos extends IpoListNotifier {
  @override
  IpoListState build() {
    final now = DateTime.now().toUtc();
    return IpoListState(
      isLoading: false,
      ipos: [
        IpoItemModel(
          id: 'open-1',
          name: 'Bharat Precision Heavy Engineering Limited',
          slug: 'bharat-precision',
          issueType: 'MAINBOARD',
          openDate: now.subtract(const Duration(days: 1)),
          closeDate: now.add(const Duration(days: 2)),
          priceBand: '₹410 - ₹432',
          lotSize: 34,
          registrar: 'MUFG_INTIME',
          officialVerificationUrl: 'https://in.mpms.mufg.com/Initial_Offer/IPO.aspx',
          status: AllotmentStatusEnum.notApplied,
        ),
        IpoItemModel(
          id: 'allotted-1',
          name: 'Alpha Finserv Limited',
          slug: 'alpha-finserv',
          issueType: 'SME',
          openDate: now.subtract(const Duration(days: 8)),
          closeDate: now.subtract(const Duration(days: 5)),
          issuePrice: 100,
          listingPrice: 145,
          lotSize: 100,
          registrar: 'KFINTECH',
          officialVerificationUrl: 'https://ipostatus.kfintech.com/',
          status: AllotmentStatusEnum.allotted,
          hasApplied: true,
          allottedQuantity: 100,
        ),
      ],
    );
  }

  @override
  Future<void> fetchIposAndSummary({bool silent = false}) async {}
}

class _NoopRefresh extends RefreshJobNotifier {
  @override
  Future<void> triggerAppOpenRefresh() async {}
}

void main() {
  test('formatter helpers produce clean registrar labels and monograms', () {
    expect(formatRegistrar('MUFG_INTIME'), 'MUFG Intime');
    expect(formatRegistrar('KFINTECH'), 'KFintech');
    expect(formatRegistrar('BIGSHARE'), 'Bigshare');
    expect(formatRegistrar('LINKINTIME'), 'MUFG Intime');
    expect(companyMonogram('Paras Healthcare Limited'), 'PH');
    expect(companyMonogram('NTPC Green Energy India Ltd'), 'NG');
    expect(companyMonogram('Ola'), 'OL');
    expect(extractHost('https://ipostatus.kfintech.com/some/path'), 'ipostatus.kfintech.com');
    expect(formatIssueSize(3067200000), '₹306.72 Cr');
    expect(formatIssueSize(11000000000), '₹1,100 Cr');
    expect(formatIssueSize(34095000000), '₹3,409.50 Cr');
    expect(formatIssueSize(187400000), '₹18.74 Cr');
    expect(formatIssueSize(5000000), '₹50 L');
    expect(formatIssueSize(4250000), '₹42.50 L');
    expect(formatIssueSize(75000), '₹75,000');

    final parsed = IpoItemModel.fromJson({
      'id': 'ipo-1',
      'name': 'Sized IPO',
      'slug': 'sized-ipo',
      'issueType': 'MAINBOARD',
      'issueSize': 3067200000,
      'registrar': 'KFINTECH',
      'officialVerificationUrl': '',
      'status': 'NOT_APPLIED',
    });
    expect(parsed.issueSize, 3067200000.0);
    expect(parsed.copyWith(lotSize: 18).issueSize, 3067200000.0);
  });

  test('UpperCaseTextFormatter converts lowercase PAN text to uppercase', () {
    final formatter = UpperCaseTextFormatter();
    final result = formatter.formatEditUpdate(
      const TextEditingValue(text: ''),
      const TextEditingValue(
        text: 'abcde1234f',
        selection: TextSelection.collapsed(offset: 10),
      ),
    );
    expect(result.text, 'ABCDE1234F');
  });

  testWidgets('LoginScreen toggles password visibility and renders cleanly on 360px phone', (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [authProvider.overrideWith(_TestAuth.new)],
        child: MaterialApp(theme: AppTheme.light, home: const LoginScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byTooltip('Show password'), findsOneWidget);
    await tester.tap(find.byTooltip('Show password'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Hide password'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('RegisterScreen toggles password visibility and shows step eyebrow', (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [authProvider.overrideWith(_TestAuth.new)],
        child: MaterialApp(theme: AppTheme.light, home: const RegisterScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Step 1 of 2 · Account Setup'), findsOneWidget);
    await tester.tap(find.byTooltip('Show password'));
    await tester.pumpAndSettle();
    expect(find.byTooltip('Hide password'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Dashboard search clear button works and long names do not overflow at 360px', (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          panProvider.overrideWith(_TestPan.new),
          ipoListProvider.overrideWith(_TestIpos.new),
          refreshJobProvider.overrideWith(_NoopRefresh.new),
        ],
        child: MaterialApp(theme: AppTheme.light, home: const DashboardScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('MUFG Intime'), findsNothing);
    expect(find.text('Open MUFG Intime'), findsNothing);
    expect(tester.getSize(find.byType(IpoCard).first).width, 360.0);
    expect(find.byTooltip('Clear search'), findsNothing);
    expect(
      find.descendant(
        of: find.byType(AppBar),
        matching: find.byType(TextField),
      ),
      findsOneWidget,
    );

    await tester.enterText(find.byType(TextField), 'Nonexistent');
    await tester.pumpAndSettle();
    expect(find.byTooltip('Clear search'), findsOneWidget);
    expect(find.text('No open mainboard IPOs'), findsOneWidget);

    await tester.tap(find.byTooltip('Clear search'));
    await tester.pumpAndSettle();
    expect(find.text('Bharat Precision Heavy Engineering Limited'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('IpoCard displays min investment when supplied and keeps registrar link on allotted cards', (tester) async {
    final now = DateTime.now().toUtc();
    final allottedIpo = IpoItemModel(
      id: 'allotted-1',
      name: 'Alpha Finserv Limited',
      slug: 'alpha-finserv',
      issueType: 'MAINBOARD',
      openDate: now.subtract(const Duration(days: 8)),
      closeDate: now.subtract(const Duration(days: 5)),
      priceBand: '₹95 - ₹100',
      issuePrice: 100,
      listingPrice: 145,
      lotSize: 100,
      registrar: 'KFINTECH',
      officialVerificationUrl: 'https://ipostatus.kfintech.com/',
      status: AllotmentStatusEnum.allotted,
      hasApplied: true,
      allottedQuantity: 100,
    );

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: Padding(
            padding: const EdgeInsets.all(16),
            child: IpoCard(
              ipo: allottedIpo,
              isMultiPanAllMode: false,
              totalPanCount: 1,
              onTap: () {},
              onApplyTap: () {},
              onOpenRegistrar: () {},
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Issue Size'), findsOneWidget);
    expect(find.text('Price Band'), findsOneWidget);
    expect(find.text('Min / Lot'), findsOneWidget);
    expect(find.text('₹10,000 (100)'), findsOneWidget);
    expect(find.text('Lot Size'), findsNothing);
    expect(find.text('Open KFintech'), findsNothing);
    expect(find.text('LISTING P&L'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('IpoCard orders Issue Size left, Price Band center, merged Min / Lot right and handles partial data', (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    Future<void> pumpCard(IpoItemModel ipo) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: IpoCard(
                ipo: ipo,
                isMultiPanAllMode: false,
                totalPanCount: 1,
                onTap: () {},
                onApplyTap: () {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    final fullIpo = IpoItemModel(
      id: 'full-1',
      name: 'Sample Mainboard IPO Limited',
      slug: 'sample-mainboard',
      issueType: 'MAINBOARD',
      openDate: DateTime.now().subtract(const Duration(days: 1)),
      closeDate: DateTime.now().add(const Duration(days: 2)),
      issueSize: 3067200000,
      priceBand: '₹410 - ₹432',
      lotSize: 34,
      registrar: 'KFINTECH',
      officialVerificationUrl: '',
      status: AllotmentStatusEnum.notApplied,
    );

    await pumpCard(fullIpo);
    expect(find.text('₹306.72 Cr'), findsOneWidget);
    expect(find.text('₹410 - ₹432'), findsOneWidget);
    expect(find.text('₹14,688 (34)'), findsOneWidget);

    final issueSizeX = tester.getCenter(find.text('Issue Size')).dx;
    final priceBandX = tester.getCenter(find.text('Price Band')).dx;
    final minLotX = tester.getCenter(find.text('Min / Lot')).dx;
    expect(issueSizeX, lessThan(priceBandX));
    expect(priceBandX, lessThan(minLotX));
    expect(tester.takeException(), isNull);

    // Long SME figures do not overflow at 360px.
    await pumpCard(
      fullIpo.copyWith(
        issueSize: 12345600000,
        priceBand: '₹1,410 - ₹1,432',
        lotSize: 1000,
      ),
    );
    expect(find.text('₹1,234.56 Cr'), findsOneWidget);
    expect(find.text('₹1,410 - ₹1,432'), findsOneWidget);
    expect(find.text('₹14,32,000 (1000)'), findsOneWidget);
    expect(tester.takeException(), isNull);

    // Lot size only (no price band / issue price).
    final lotOnlyIpo = IpoItemModel(
      id: 'lot-only',
      name: 'Lot Only IPO',
      slug: 'lot-only',
      issueType: 'MAINBOARD',
      lotSize: 34,
      registrar: 'KFINTECH',
      officialVerificationUrl: '',
      status: AllotmentStatusEnum.notApplied,
    );
    await pumpCard(lotOnlyIpo);
    expect(find.text('34 sh'), findsOneWidget);
    expect(tester.takeException(), isNull);

    // Issue size only still renders the metrics strip.
    final sizeOnlyIpo = IpoItemModel(
      id: 'size-only',
      name: 'Size Only IPO',
      slug: 'size-only',
      issueType: 'MAINBOARD',
      issueSize: 5000000,
      registrar: 'KFINTECH',
      officialVerificationUrl: '',
      status: AllotmentStatusEnum.notApplied,
    );
    await pumpCard(sizeOnlyIpo);
    expect(find.text('Issue Size'), findsOneWidget);
    expect(find.text('₹50 L'), findsOneWidget);
    expect(find.text('—'), findsNWidgets(2));
    expect(tester.takeException(), isNull);
  });

  testWidgets('IpoCard renders GMP badge with red/yellow/green thresholds', (tester) async {
    Future<void> pumpWithGmp(double? price, double? percent) async {
      final ipo = IpoItemModel(
        id: 'gmp-test',
        name: 'Acme Test Limited',
        slug: 'acme-test',
        issueType: 'MAINBOARD',
        openDate: DateTime.now().add(const Duration(days: 2)),
        closeDate: DateTime.now().add(const Duration(days: 4)),
        priceBand: '₹100 - ₹110',
        lotSize: 100,
        gmpPrice: price,
        gmpPercent: percent,
        registrar: 'KFINTECH',
        officialVerificationUrl: 'https://ipostatus.kfintech.com/',
        status: AllotmentStatusEnum.pending,
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: IpoCard(
              ipo: ipo,
              isMultiPanAllMode: false,
              totalPanCount: 1,
              onTap: () {},
              onApplyTap: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
    }

    await pumpWithGmp(null, null);
    expect(find.textContaining('GMP'), findsNothing);

    await pumpWithGmp(3, 3.0);
    expect(tester.widget<Text>(find.text('GMP ₹3 (+3.0%)')).style?.color, AppColors.error);

    await pumpWithGmp(12, 12.0);
    expect(tester.widget<Text>(find.text('GMP ₹12 (+12.0%)')).style?.color, AppColors.warning);

    await pumpWithGmp(35, 29.2);
    expect(tester.widget<Text>(find.text('GMP ₹35 (+29.2%)')).style?.color, AppColors.success);
    final gmpBox = find.ancestor(
      of: find.text('GMP ₹35 (+29.2%)'),
      matching: find.byType(Container),
    ).first;
    final gmpDecoration = tester.widget<Container>(gmpBox).decoration as BoxDecoration;
    expect(gmpDecoration.borderRadius, BorderRadius.circular(20));
    expect(tester.takeException(), isNull);
  });

  testWidgets('IpoCard renders subscription badge and model parses category breakdown', (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final ipo = IpoItemModel.fromJson({
      'id': 'sub-test',
      'name': 'APPL Containers Limited',
      'slug': 'appl-containers-limited',
      'issueType': 'MAINBOARD',
      'openDate': DateTime.now().subtract(const Duration(days: 1)).toIso8601String(),
      'closeDate': DateTime.now().add(const Duration(days: 1)).toIso8601String(),
      'priceBand': '₹774 - ₹819',
      'lotSize': 18,
      'gmpPrice': 35,
      'gmpPercent': 29.2,
      'registrar': 'KFINTECH',
      'officialVerificationUrl': 'https://ipostatus.kfintech.com/',
      'status': 'NOT_APPLIED',
      'subscription': {
        'source': 'NSE',
        'totalTimes': 8.5493,
        'updatedAt': '2026-12-21T13:30:00.000Z',
        'checkedAt': '2026-12-21T13:35:00.000Z',
        'final': false,
        'categories': [
          {'key': 'QIB', 'label': 'QIB', 'times': 12.4316, 'sharesOffered': 749000, 'sharesBid': 9311274},
          {'key': 'BNII', 'label': 'bNII (>₹10L)', 'times': 12.1681},
          {'key': 'RETAIL', 'label': 'Retail', 'times': 4.9135},
          {'key': 'TOTAL', 'label': 'Total', 'times': 8.5493},
        ],
      },
    });

    expect(ipo.subscription?.source, 'NSE');
    expect(ipo.subscription?.categories.length, 4);
    expect(ipo.subscription?.effectiveTotalTimes, closeTo(8.5493, 0.0001));

    await tester.pumpWidget(
      MaterialApp(
        theme: AppTheme.light,
        home: Scaffold(
          body: IpoCard(
            ipo: ipo,
            isMultiPanAllMode: false,
            totalPanCount: 1,
            onTap: () {},
            onApplyTap: () {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Sub 8.55x'), findsOneWidget);
    expect(find.text('GMP ₹35 (+29.2%)'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('PanSettingsScreen uppercases PAN input and shows live validity check', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authProvider.overrideWith(_TestAuth.new),
          panProvider.overrideWith(_TestPan.new),
          ipoListProvider.overrideWith(_TestIpos.new),
          refreshJobProvider.overrideWith(_NoopRefresh.new),
        ],
        child: MaterialApp(theme: AppTheme.light, home: const PanSettingsScreen()),
      ),
    );
    await tester.pumpAndSettle();

    final panField = find.widgetWithText(TextFormField, 'Permanent Account Number (PAN)');
    await tester.enterText(panField, 'abcde12');
    await tester.pumpAndSettle();
    expect(find.text('7/10'), findsOneWidget);

    await tester.enterText(panField, 'fghij5678k');
    await tester.pumpAndSettle();
    expect(find.text('FGHIJ5678K'), findsOneWidget);
    expect(find.byIcon(Icons.check_circle_rounded), findsWidgets);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Top bar is black in both light and dark modes', (tester) async {
    expect(AppTheme.light.appBarTheme.backgroundColor, Colors.black);
    expect(AppTheme.dark.appBarTheme.backgroundColor, Colors.black);
    expect(AppTheme.light.appBarTheme.foregroundColor, Colors.white);
    expect(AppTheme.dark.appBarTheme.foregroundColor, Colors.white);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authProvider.overrideWith(_TestAuth.new),
          panProvider.overrideWith(_TestPan.new),
          ipoListProvider.overrideWith(_TestIpos.new),
          refreshJobProvider.overrideWith(_NoopRefresh.new),
        ],
        child: const IpoTrackerApp(),
      ),
    );
    await tester.pumpAndSettle();

    final app = tester.widget<MaterialApp>(find.byType(MaterialApp));
    expect(app.themeMode, ThemeMode.system);
    expect(app.theme?.brightness, Brightness.light);
    expect(app.darkTheme?.brightness, Brightness.dark);
  });

  testWidgets('Dashboard follows system dark mode automatically with black top bar', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          panProvider.overrideWith(_TestPan.new),
          ipoListProvider.overrideWith(_TestIpos.new),
          refreshJobProvider.overrideWith(_NoopRefresh.new),
        ],
        child: MaterialApp(
          theme: AppTheme.light,
          darkTheme: AppTheme.dark,
          themeMode: ThemeMode.system,
          home: const DashboardScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final scaffold = tester.widget<Scaffold>(find.byType(Scaffold));
    expect(scaffold.backgroundColor, AppColors.darkBackground);

    final appBarTheme = Theme.of(tester.element(find.byType(AppBar))).appBarTheme;
    expect(appBarTheme.backgroundColor, Colors.black);
    expect(tester.takeException(), isNull);
  });

  testWidgets('LoginScreen renders cleanly in dark mode', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [authProvider.overrideWith(_TestAuth.new)],
        child: MaterialApp(
          theme: AppTheme.light,
          darkTheme: AppTheme.dark,
          themeMode: ThemeMode.system,
          home: const LoginScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(
      tester.widget<Scaffold>(find.byType(Scaffold)).backgroundColor,
      AppColors.darkBackground,
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets('PanSettingsScreen renders cleanly in dark mode', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authProvider.overrideWith(_TestAuth.new),
          panProvider.overrideWith(_TestPan.new),
          ipoListProvider.overrideWith(_TestIpos.new),
          refreshJobProvider.overrideWith(_NoopRefresh.new),
        ],
        child: MaterialApp(
          theme: AppTheme.light,
          darkTheme: AppTheme.dark,
          themeMode: ThemeMode.system,
          home: const PanSettingsScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(
      tester.widget<Scaffold>(find.byType(Scaffold)).backgroundColor,
      AppColors.darkBackground,
    );
    expect(tester.takeException(), isNull);
  });
}
