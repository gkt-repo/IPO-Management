import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ipo_tracker/core/models/dashboard_summary_model.dart';
import 'package:ipo_tracker/core/models/ipo_model.dart';
import 'package:ipo_tracker/core/models/pan_model.dart';
import 'package:ipo_tracker/providers/auth_provider.dart';
import 'package:ipo_tracker/providers/ipo_provider.dart';
import 'package:ipo_tracker/providers/pan_provider.dart';
import 'package:ipo_tracker/providers/refresh_job_provider.dart';
import 'package:ipo_tracker/screens/dashboard/dashboard_screen.dart';
import 'package:ipo_tracker/screens/pan/pan_settings_screen.dart';

class _FakeAuth extends AuthNotifier {
  @override
  AuthState build() => AuthState(isLoading: false, isAuthenticated: true);
}

class _MultiPanNotifier extends PanNotifier {
  final List<SavedPanModel> initial;
  _MultiPanNotifier(this.initial);

  @override
  PanState build() => PanState(isLoading: false, pans: initial);

  @override
  Future<void> fetchSavedPans() async {}

  @override
  Future<bool> addPan({
    required String pan,
    required bool consent,
    String? label,
  }) async {
    final masked = '${pan.substring(0, 5)}****${pan.substring(9)}';
    if (state.pans.any((p) => p.panMasked == masked)) {
      state = state.copyWith(
        isDuplicatePan: true,
        errorMessage: 'This PAN card is already added to your account.',
      );
      return false;
    }
    state = state.copyWith(
      pans: [
        ...state.pans,
        SavedPanModel(
          id: 'pan-${state.pans.length + 1}',
          label: label?.trim().isEmpty == true ? null : label?.trim(),
          panMasked: masked,
          consentGiven: consent,
        ),
      ],
    );
    return true;
  }

  @override
  Future<bool> updatePanLabel({
    required String panId,
    String? label,
  }) async {
    state = state.copyWith(
      pans: state.pans
          .map(
            (p) => p.id == panId
                ? SavedPanModel(
                    id: p.id,
                    label: label?.trim().isEmpty == true ? null : label?.trim(),
                    panMasked: p.panMasked,
                    consentGiven: p.consentGiven,
                    checksCount: p.checksCount,
                  )
                : p,
          )
          .toList(),
    );
    return true;
  }

  @override
  Future<bool> deletePan(String panId) async {
    state = state.copyWith(
      pans: state.pans.where((p) => p.id != panId).toList(),
      clearSelectedPanId: state.selectedPanId == panId,
    );
    return true;
  }
}

class _MultiPanIpoNotifier extends IpoListNotifier {
  @override
  IpoListState build() {
    final now = DateTime.now().toUtc();
    return IpoListState(
      isLoading: false,
      selectedLifecycle: IpoLifecycle.closed,
      ipos: [
        IpoItemModel(
          id: 'ipo-1',
          name: 'Multi PAN Motors Ltd',
          slug: 'multi-pan-motors',
          issueType: 'MAINBOARD',
          openDate: now.subtract(const Duration(days: 6)),
          closeDate: now.subtract(const Duration(days: 3)),
          issuePrice: 100.0,
          listingPrice: 150.0,
          registrar: 'KFINTECH',
          officialVerificationUrl: '',
          status: AllotmentStatusEnum.allotted,
          hasApplied: true,
          allottedQuantity: 20,
          appliedPanCount: 2,
          allottedPanCount: 1,
          panChecks: [
            PanIpoCheckModel(
              panId: 'pan-1',
              label: 'Self',
              panMasked: 'ABCDE****F',
              hasApplied: true,
              status: AllotmentStatusEnum.allotted,
              allottedQuantity: 20,
            ),
            PanIpoCheckModel(
              panId: 'pan-2',
              label: 'Mom',
              panMasked: 'XYZPA****Q',
              hasApplied: true,
              status: AllotmentStatusEnum.notAllotted,
              allottedQuantity: 0,
            ),
          ],
        ),
      ],
      summary: DashboardSummaryModel(
        hasPan: true,
        panCount: 2,
        allottedCount: 1,
        notAllottedCount: 1,
        pendingCount: 0,
        lookupFailedCount: 0,
        notSupportedCount: 0,
        totalCount: 2,
        panSummaries: [
          PanSummaryModel(
            panId: 'pan-1',
            label: 'Self',
            panMasked: 'ABCDE****F',
            allottedCount: 1,
            notAllottedCount: 0,
            pendingCount: 0,
          ),
          PanSummaryModel(
            panId: 'pan-2',
            label: 'Mom',
            panMasked: 'XYZPA****Q',
            allottedCount: 0,
            notAllottedCount: 1,
            pendingCount: 0,
          ),
        ],
      ),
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
  test('IpoItemModel.forPan projects per-PAN status and profit independently', () {
    final ipo = IpoItemModel.fromJson({
      'id': 'ipo-1',
      'name': 'Test Co',
      'slug': 'test-co',
      'issueType': 'MAINBOARD',
      'issuePrice': 100,
      'listingPrice': 140,
      'registrar': 'KFINTECH',
      'officialVerificationUrl': '',
      'hasApplied': true,
      'appliedPanCount': 2,
      'allottedPanCount': 1,
      'status': 'ALLOTTED',
      'allottedQuantity': 15,
      'panChecks': [
        {
          'panId': 'pan-1',
          'label': 'Self',
          'panMasked': 'ABCDE****F',
          'hasApplied': true,
          'status': 'ALLOTTED',
          'allottedQuantity': 15,
        },
        {
          'panId': 'pan-2',
          'label': 'Mom',
          'panMasked': 'XYZPA****Q',
          'hasApplied': true,
          'status': 'NOT_ALLOTTED',
          'allottedQuantity': 0,
        },
      ],
    });

    expect(ipo.forPan(null).allottedQuantity, 15);
    expect(ipo.forPan(null).totalProfit, 600.0);

    final selfView = ipo.forPan('pan-1');
    expect(selfView.status, AllotmentStatusEnum.allotted);
    expect(selfView.allottedQuantity, 15);
    expect(selfView.totalProfit, 600.0);
    expect(selfView.panChecks.map((c) => c.panId).toList(), ['pan-1']);

    final momView = ipo.forPan('pan-2');
    expect(momView.status, AllotmentStatusEnum.notAllotted);
    expect(momView.hasApplied, isTrue);
    expect(momView.allottedQuantity, 0);
    expect(momView.totalProfit, isNull);
    expect(momView.panChecks.map((c) => c.panId).toList(), ['pan-2']);

    final unappliedView = ipo.forPan('pan-3');
    expect(unappliedView.status, AllotmentStatusEnum.notApplied);
    expect(unappliedView.hasApplied, isFalse);
    expect(unappliedView.allottedQuantity, isNull);
    expect(unappliedView.panChecks, isEmpty);
  });

  test('setStatusFilter picks open lifecycle when only open IPOs match Pending', () {
    final now = DateTime.now().toUtc();
    final container = ProviderContainer();
    addTearDown(container.dispose);

    final notifier = container.read(ipoListProvider.notifier);
    notifier.state = IpoListState(
      isLoading: false,
      selectedLifecycle: IpoLifecycle.closed,
      ipos: [
        IpoItemModel(
          id: 'open-pending',
          name: 'Open Applied Co',
          slug: 'open-applied',
          issueType: 'MAINBOARD',
          openDate: now.subtract(const Duration(days: 1)),
          closeDate: now.add(const Duration(days: 2)),
          registrar: 'KFINTECH',
          officialVerificationUrl: '',
          status: AllotmentStatusEnum.pending,
          hasApplied: true,
        ),
      ],
    );

    notifier.setStatusFilter('PENDING');
    final nextState = container.read(ipoListProvider);
    expect(nextState.selectedLifecycle, IpoLifecycle.open);
    expect(nextState.filteredIpos.map((i) => i.id).toList(), ['open-pending']);
  });

  testWidgets('Dashboard Not Allotted filter includes not-allotted PANs and excludes them from Pending', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final pans = [
      SavedPanModel(id: 'pan-1', label: 'Self', panMasked: 'ABCDE****F', consentGiven: true),
      SavedPanModel(id: 'pan-2', label: 'Mom', panMasked: 'XYZPA****Q', consentGiven: true),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          panProvider.overrideWith(() => _MultiPanNotifier(pans)),
          ipoListProvider.overrideWith(_MultiPanIpoNotifier.new),
          refreshJobProvider.overrideWith(_NoopRefresh.new),
        ],
        child: const MaterialApp(home: DashboardScreen()),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('Not Allotted'));
    await tester.pumpAndSettle();

    expect(find.text('Showing: NOT ALLOTTED (1)'), findsOneWidget);
    expect(find.text('Multi PAN Motors Ltd'), findsOneWidget);

    await tester.tap(find.text('Pending'));
    await tester.pumpAndSettle();

    expect(find.text('Showing: PENDING (0)'), findsOneWidget);
    expect(find.text('Multi PAN Motors Ltd'), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('PAN filter lives in PanSettingsScreen and updates Dashboard view', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final pans = [
      SavedPanModel(id: 'pan-1', label: 'Self', panMasked: 'ABCDE****F', consentGiven: true),
      SavedPanModel(id: 'pan-2', label: 'Mom', panMasked: 'XYZPA****Q', consentGiven: true),
    ];

    final container = ProviderContainer(
      overrides: [
        authProvider.overrideWith(_FakeAuth.new),
        panProvider.overrideWith(() => _MultiPanNotifier(pans)),
        ipoListProvider.overrideWith(_MultiPanIpoNotifier.new),
        refreshJobProvider.overrideWith(_NoopRefresh.new),
      ],
    );
    addTearDown(container.dispose);

    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: const MaterialApp(home: DashboardScreen()),
      ),
    );
    await tester.pumpAndSettle();

    // All PANs and Manage PANs are moved off the home screen.
    expect(find.text('All PANs (2)'), findsNothing);
    expect(find.text('Manage PANs'), findsNothing);
    expect(find.text('Self: 20 sh'), findsOneWidget);
    expect(find.text('Mom: Not Allotted'), findsOneWidget);
    expect(find.text('Applied (2/2 PANs)'), findsOneWidget);

    // Filter lives inside PanSettingsScreen.
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: const MaterialApp(home: PanSettingsScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Dashboard PAN Filter'), findsOneWidget);
    expect(find.text('All PANs (2)'), findsOneWidget);
    expect(find.text('Self · ABCDE****F'), findsOneWidget);
    expect(find.text('Mom · XYZPA****Q'), findsOneWidget);

    await tester.tap(find.text('Mom · XYZPA****Q'));
    await tester.pumpAndSettle();

    // Returning to Dashboard reflects the selected PAN filter.
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: const MaterialApp(home: DashboardScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('NOT ALLOTTED'), findsOneWidget);
    expect(find.text('Applied ✓'), findsOneWidget);
    expect(find.text('Self: 20 sh'), findsNothing);
    expect(find.text('Mom'), findsOneWidget);

    // Clearing the compact PAN indicator restores All PANs.
    await tester.tap(find.text('Mom'));
    await tester.pumpAndSettle();
    expect(find.text('Self: 20 sh'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Dashboard opens multi-PAN bottom sheet when tapping Applied button in All PANs mode', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    final pans = [
      SavedPanModel(id: 'pan-1', label: 'Self', panMasked: 'ABCDE****F', consentGiven: true),
      SavedPanModel(id: 'pan-2', label: 'Mom', panMasked: 'XYZPA****Q', consentGiven: true),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          panProvider.overrideWith(() => _MultiPanNotifier(pans)),
          ipoListProvider.overrideWith(_MultiPanIpoNotifier.new),
          refreshJobProvider.overrideWith(_NoopRefresh.new),
        ],
        child: const MaterialApp(home: DashboardScreen()),
      ),
    );
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.text('Applied (2/2 PANs)'));
    await tester.tap(find.text('Applied (2/2 PANs)'));
    await tester.pumpAndSettle();

    expect(find.text('Applied PANs • Multi PAN Motors Ltd'), findsOneWidget);
    expect(find.text('Confirmed allotted (20 shares)'), findsOneWidget);
    expect(find.text('Save (2 PANs)'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('PanSettingsScreen allows adding multiple PANs without single-PAN restriction', (tester) async {
    final initialPans = [
      SavedPanModel(id: 'pan-1', label: 'Self', panMasked: 'ABCDE****F', consentGiven: true),
    ];

    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authProvider.overrideWith(_FakeAuth.new),
          panProvider.overrideWith(() => _MultiPanNotifier(initialPans)),
          ipoListProvider.overrideWith(_MultiPanIpoNotifier.new),
          refreshJobProvider.overrideWith(_NoopRefresh.new),
        ],
        child: const MaterialApp(home: PanSettingsScreen()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Multi-PAN Encrypted Storage'), findsOneWidget);
    expect(find.text('Saved PAN Cards (1)'), findsOneWidget);
    expect(find.text('Add Another PAN Card'), findsOneWidget);

    await tester.enterText(find.widgetWithText(TextFormField, 'Holder Label (Optional)'), 'Dad');
    await tester.enterText(find.widgetWithText(TextFormField, 'Permanent Account Number (PAN)'), 'LMNOP6789R');
    await tester.ensureVisible(find.byType(Checkbox));
    await tester.tap(find.byType(Checkbox));
    await tester.ensureVisible(find.text('Add PAN Securely'));
    await tester.tap(find.text('Add PAN Securely'));
    await tester.pumpAndSettle();

    expect(find.text('Saved PAN Cards (2)'), findsOneWidget);
    expect(find.text('Dad'), findsOneWidget);
    expect(find.text('LMNOP****R'), findsOneWidget);

    await tester.ensureVisible(find.byTooltip('Edit label').first);
    await tester.tap(find.byTooltip('Edit label').first);
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextField, 'Holder Name / Label'), 'Primary');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(find.text('Primary'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
