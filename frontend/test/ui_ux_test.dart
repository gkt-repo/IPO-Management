import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ipo_tracker/core/constants/app_colors.dart';
import 'package:ipo_tracker/core/models/ipo_model.dart';
import 'package:ipo_tracker/core/models/pan_model.dart';
import 'package:ipo_tracker/core/theme/app_theme.dart';
import 'package:ipo_tracker/core/utils/formatters.dart';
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

    expect(find.text('MUFG Intime'), findsOneWidget);
    expect(find.text('Open MUFG Intime'), findsNothing);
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

    expect(find.text('Min / Lot'), findsOneWidget);
    expect(find.text('₹10,000'), findsOneWidget);
    expect(find.text('Open KFintech'), findsNothing);
    expect(find.text('LISTING P&L'), findsOneWidget);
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
}
