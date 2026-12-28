import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ipo_tracker/core/models/ipo_model.dart';
import 'package:ipo_tracker/core/models/pan_model.dart';
import 'package:ipo_tracker/providers/ipo_provider.dart';
import 'package:ipo_tracker/providers/pan_provider.dart';
import 'package:ipo_tracker/providers/refresh_job_provider.dart';
import 'package:ipo_tracker/screens/dashboard/dashboard_screen.dart';

class TestIpos extends IpoListNotifier {
  @override
  IpoListState build() {
    final now = DateTime.now().toUtc();
    IpoItemModel item(
      String name,
      String board,
      int open,
      int close, {
      bool hasApplied = false,
      AllotmentStatusEnum status = AllotmentStatusEnum.notApplied,
    }) => IpoItemModel(
      id: name,
      name: name,
      slug: name,
      issueType: board,
      openDate: now.add(Duration(days: open)),
      closeDate: now.add(Duration(days: close)),
      registrar: 'KFINTECH',
      officialVerificationUrl: '',
      status: status,
      hasApplied: hasApplied,
    );
    return IpoListState(isLoading: false, ipos: [
      item(
        'Open Mainboard Company',
        'MAINBOARD',
        -1,
        1,
        hasApplied: true,
        status: AllotmentStatusEnum.pending,
      ),
      item('Closed Mainboard Company', 'MAINBOARD', -5, -2),
      item(
        'Applied Closed Company',
        'MAINBOARD',
        -8,
        -6,
        hasApplied: true,
        status: AllotmentStatusEnum.notAllotted,
      ),
      item('Upcoming Mainboard Company', 'MAINBOARD', 2, 5),
      item('Upcoming SME Company', 'SME', 2, 5),
    ]);
  }
  @override
  Future<void> fetchIposAndSummary({bool silent = false}) async {}
}

class TestPan extends PanNotifier {
  @override
  PanState build() => PanState(
    isLoading: false,
    pans: [
      SavedPanModel(id: 'pan-1', label: 'Self', panMasked: 'ABCDE****F', consentGiven: true),
    ],
  );
  @override
  Future<void> fetchSavedPans() async {}
}

class TestRefresh extends RefreshJobNotifier {
  @override
  Future<void> triggerAppOpenRefresh() async {}
}

class ScrollableTestIpos extends IpoListNotifier {
  @override
  IpoListState build() {
    final now = DateTime.now().toUtc();
    return IpoListState(
      isLoading: false,
      ipos: [
        for (var i = 0; i < 15; i++)
          IpoItemModel(
            id: 'open-$i',
            name: 'Open Company $i',
            slug: 'open-$i',
            issueType: 'MAINBOARD',
            openDate: now.add(const Duration(days: -1)),
            closeDate: now.add(const Duration(days: 2)),
            registrar: 'KFINTECH',
            officialVerificationUrl: '',
            status: AllotmentStatusEnum.notApplied,
            hasApplied: false,
          ),
        IpoItemModel(
          id: 'closed-1',
          name: 'Closed Single Company',
          slug: 'closed-1',
          issueType: 'MAINBOARD',
          openDate: now.add(const Duration(days: -5)),
          closeDate: now.add(const Duration(days: -2)),
          registrar: 'KFINTECH',
          officialVerificationUrl: '',
          status: AllotmentStatusEnum.notApplied,
          hasApplied: false,
        ),
      ],
    );
  }

  @override
  Future<void> fetchIposAndSummary({bool silent = false}) async {}
}

class CountingTestRefresh extends RefreshJobNotifier {
  int manualRefreshCount = 0;

  @override
  Future<void> triggerAppOpenRefresh() async {}

  @override
  Future<void> triggerManualRefresh({String? panId}) async {
    manualRefreshCount++;
  }
}

class DelayedUnscheduledTestIpos extends IpoListNotifier {
  @override
  IpoListState build() {
    final now = DateTime.now().toUtc();
    return IpoListState(
      isLoading: false,
      ipos: [
        for (var i = 0; i < 6; i++)
          IpoItemModel(
            id: 'open-$i',
            name: 'Open Scheduled $i',
            slug: 'open-$i',
            issueType: 'MAINBOARD',
            openDate: now.add(const Duration(days: -1)),
            closeDate: now.add(const Duration(days: 2)),
            registrar: 'KFINTECH',
            officialVerificationUrl: '',
            status: AllotmentStatusEnum.notApplied,
          ),
      ],
    );
  }

  void addUnscheduledIpo() {
    state = state.copyWith(
      ipos: [
        ...state.ipos,
        IpoItemModel(
          id: 'unsched-1',
          name: 'Unscheduled Test IPO',
          slug: 'unsched-1',
          issueType: 'MAINBOARD',
          registrar: 'KFINTECH',
          officialVerificationUrl: '',
          status: AllotmentStatusEnum.notApplied,
        ),
      ],
    );
  }

  @override
  Future<void> fetchIposAndSummary({bool silent = false}) async {}
}

void main() {
  testWidgets('phone listing switches bidding tabs and preserves tab on board change', (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ipoListProvider.overrideWith(TestIpos.new),
        panProvider.overrideWith(TestPan.new),
        refreshJobProvider.overrideWith(TestRefresh.new),
      ],
      child: const MaterialApp(home: DashboardScreen()),
    ));
    await tester.pumpAndSettle();
    expect(find.text('Open Mainboard Company'), findsOneWidget);
    expect(find.text('Upcoming Mainboard Company'), findsNothing);
    expect(find.byType(NavigationBar), findsNothing);
    expect(find.bySemanticsLabel('Open (1)'), findsOneWidget);
    expect(find.bySemanticsLabel('Closed (2)'), findsOneWidget);
    expect(find.bySemanticsLabel('Upcoming (1)'), findsOneWidget);
    expect(find.bySemanticsLabel('Applied (2)'), findsOneWidget);
    expect(find.byType(FloatingActionButton), findsOneWidget);
    expect(find.text('Refresh Allotments'), findsNothing);
    expect(tester.takeException(), isNull);

    // Swipe gesture moves Open -> Closed -> Upcoming -> Applied -> Upcoming -> Closed.
    await tester.fling(find.byType(PageView), const Offset(-300, 0), 1000);
    await tester.pumpAndSettle();
    expect(find.text('Closed Mainboard Company'), findsOneWidget);
    expect(find.text('Open Mainboard Company'), findsNothing);

    await tester.fling(find.byType(PageView), const Offset(-300, 0), 1000);
    await tester.pumpAndSettle();
    expect(find.text('Upcoming Mainboard Company'), findsOneWidget);
    expect(find.text('+ I have applied'), findsNothing);

    await tester.fling(find.byType(PageView), const Offset(-300, 0), 1000);
    await tester.pumpAndSettle();
    expect(find.text('Open Mainboard Company'), findsOneWidget);
    expect(find.text('Applied Closed Company'), findsOneWidget);
    expect(find.text('Closed Mainboard Company'), findsNothing);
    expect(find.text('Upcoming Mainboard Company'), findsNothing);

    await tester.fling(find.byType(PageView), const Offset(300, 0), 1000);
    await tester.pumpAndSettle();
    expect(find.text('Upcoming Mainboard Company'), findsOneWidget);

    await tester.fling(find.byType(PageView), const Offset(300, 0), 1000);
    await tester.pumpAndSettle();
    expect(find.text('Closed Mainboard Company'), findsOneWidget);

    // Bottom top-indicator tabs work directly, including Open -> Applied jump.
    await tester.tap(find.bySemanticsLabel('Open (1)'));
    await tester.pumpAndSettle();
    expect(find.text('Open Mainboard Company'), findsOneWidget);

    await tester.tap(find.bySemanticsLabel('Applied (2)'));
    await tester.pumpAndSettle();
    expect(find.text('Open Mainboard Company'), findsOneWidget);
    expect(find.text('Applied Closed Company'), findsOneWidget);
    expect(find.text('Closed Mainboard Company'), findsNothing);

    await tester.tap(find.bySemanticsLabel('Closed (2)'));
    await tester.pumpAndSettle();
    expect(find.text('Closed Mainboard Company'), findsOneWidget);

    // Jump directly Open -> Upcoming (skipping Closed) without intermediate tab flicker.
    await tester.tap(find.bySemanticsLabel('Open (1)'));
    await tester.pumpAndSettle();
    expect(find.text('Open Mainboard Company'), findsOneWidget);

    await tester.tap(find.bySemanticsLabel('Upcoming (1)'));
    await tester.pumpAndSettle();
    expect(find.text('Upcoming Mainboard Company'), findsOneWidget);
    await tester.tap(find.byType(DropdownButton<String>));
    await tester.pumpAndSettle();
    await tester.tap(find.text('SME').last);
    await tester.pumpAndSettle();
    expect(find.text('Upcoming SME Company'), findsOneWidget);
    expect(find.text('Upcoming Mainboard Company'), findsNothing);
    expect(find.bySemanticsLabel('Applied (0)'), findsOneWidget);
    await tester.tap(find.bySemanticsLabel('Applied (0)'));
    await tester.pumpAndSettle();
    expect(find.text('No applied SME IPOs'), findsOneWidget);
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('scrolling up from collapsed header does not trigger pull-to-refresh', (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    late CountingTestRefresh refreshNotifier;
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ipoListProvider.overrideWith(ScrollableTestIpos.new),
        panProvider.overrideWith(TestPan.new),
        refreshJobProvider.overrideWith(() {
          refreshNotifier = CountingTestRefresh();
          return refreshNotifier;
        }),
      ],
      child: const MaterialApp(home: DashboardScreen()),
    ));
    await tester.pumpAndSettle();

    final nested = tester.state<NestedScrollViewState>(find.byType(NestedScrollView));
    expect(nested.outerController.offset, 0);

    // 1. Scroll down so the outer header collapses completely.
    await tester.drag(find.byType(PageView), const Offset(0, -400));
    await tester.pumpAndSettle();
    expect(nested.outerController.offset, greaterThan(0));

    // 2. Switch to Closed tab (inner offset is 0 while outer header is collapsed).
    await tester.tap(find.bySemanticsLabel('Closed (1)'));
    await tester.pumpAndSettle();
    expect(nested.outerController.offset, greaterThan(0));

    // 3. Drag down (up-to-down) to scroll the header back into view.
    await tester.drag(find.byType(PageView), const Offset(0, 350));
    await tester.pumpAndSettle();
    expect(refreshNotifier.manualRefreshCount, 0);

    // 4. Switch back to Open, scroll down again, then swipe down multiple times
    // to scroll back up to the top without triggering refresh.
    await tester.tap(find.bySemanticsLabel('Open (15)'));
    await tester.pumpAndSettle();
    await tester.drag(find.byType(PageView), const Offset(0, -500));
    await tester.pumpAndSettle();
    await tester.drag(find.byType(PageView), const Offset(0, 300));
    await tester.pumpAndSettle();
    await tester.drag(find.byType(PageView), const Offset(0, 300));
    await tester.pumpAndSettle();
    expect(refreshNotifier.manualRefreshCount, 0);

    // 5. Scroll all the way back to the very top.
    nested.outerController.jumpTo(0);
    await tester.pumpAndSettle();
    expect(nested.outerController.offset, 0);

    // 5b. Drag up slightly from top and release — indicator state must reset cleanly.
    await tester.drag(find.byType(PageView), const Offset(0, -80));
    await tester.pumpAndSettle();
    expect(nested.outerController.offset, greaterThan(0));
    await tester.drag(find.byType(PageView), const Offset(0, 200));
    await tester.pumpAndSettle();
    expect(refreshNotifier.manualRefreshCount, 0);
    expect(nested.outerController.offset, 0);

    // 6. Intentional pull-to-refresh at the very top triggers refresh once.
    await tester.drag(find.byType(PageView), const Offset(0, 350));
    await tester.pumpAndSettle();
    expect(refreshNotifier.manualRefreshCount, 1);

    await tester.pumpWidget(const SizedBox.shrink());
  });

  testWidgets('unscheduled ExpansionTile does not collide with tab PageStorageKey', (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    late DelayedUnscheduledTestIpos ipoNotifier;
    await tester.pumpWidget(ProviderScope(
      overrides: [
        ipoListProvider.overrideWith(() {
          ipoNotifier = DelayedUnscheduledTestIpos();
          return ipoNotifier;
        }),
        panProvider.overrideWith(TestPan.new),
        refreshJobProvider.overrideWith(TestRefresh.new),
      ],
      child: const MaterialApp(home: DashboardScreen()),
    ));
    await tester.pumpAndSettle();

    // Scroll first so the Open tab CustomScrollView saves a double scroll offset.
    await tester.drag(find.byType(PageView), const Offset(0, -250));
    await tester.pumpAndSettle();

    // Mounting the unscheduled ExpansionTile afterward must not throw on PageStorage.
    ipoNotifier.addUnscheduledIpo();
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.byType(ErrorWidget), findsNothing);
    expect(find.text('Dates unavailable (1)', skipOffstage: false), findsOneWidget);

    // Scroll further so the ExpansionTile is in view, expand it, then switch tabs
    // away and back to confirm saved bool/double PageStorage entries stay isolated.
    await tester.drag(find.byType(PageView), const Offset(0, -500));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Dates unavailable (1)'));
    await tester.pumpAndSettle();
    expect(find.text('Unscheduled Test IPO'), findsOneWidget);
    expect(tester.takeException(), isNull);

    await tester.tap(find.bySemanticsLabel('Upcoming (0)'));
    await tester.pumpAndSettle();
    expect(find.byType(ErrorWidget), findsNothing);
    expect(tester.takeException(), isNull);

    await tester.tap(find.bySemanticsLabel('Open (6)'));
    await tester.pumpAndSettle();
    expect(find.byType(ErrorWidget), findsNothing);
    expect(find.text('Dates unavailable (1)'), findsOneWidget);
    expect(find.text('Unscheduled Test IPO'), findsOneWidget);
    expect(tester.takeException(), isNull);

    await tester.pumpWidget(const SizedBox.shrink());
  });
}
