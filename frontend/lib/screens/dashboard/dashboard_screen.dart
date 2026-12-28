import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../core/constants/app_colors.dart';
import '../../core/models/ipo_model.dart';
import '../../core/services/notification_service.dart';
import '../../core/utils/formatters.dart';
import '../../providers/account_session_provider.dart';
import '../../providers/ipo_provider.dart';
import '../../providers/notification_provider.dart';
import '../../providers/pan_provider.dart';
import '../../providers/refresh_job_provider.dart';
import '../../widgets/dashboard_skeleton.dart';
import '../../widgets/ipo_card.dart';
import '../../widgets/pan_application_sheet.dart';
import '../../widgets/profit_summary_card.dart';
import '../../widgets/status_badges.dart';

class DashboardScreen extends ConsumerStatefulWidget {
  const DashboardScreen({super.key});

  @override
  ConsumerState<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends ConsumerState<DashboardScreen>
    with WidgetsBindingObserver {
  static const _dashboardTabs = [
    DashboardTab.open,
    DashboardTab.closed,
    DashboardTab.upcoming,
    DashboardTab.applied,
  ];

  final _searchController = TextEditingController();
  final _nestedScrollKey = GlobalKey<NestedScrollViewState>();
  late final PageController _pageController;
  Timer? _lifecycleTimer;
  int? _animatingToPage;

  int _tabIndex(DashboardTab tab) => _dashboardTabs.indexOf(tab);

  Future<void> _animateToTab(DashboardTab tab) async {
    final targetIndex = _tabIndex(tab);
    if (!_pageController.hasClients || _animatingToPage == targetIndex) return;
    final currentPage = _pageController.page?.round();
    if (currentPage == targetIndex) return;
    _animatingToPage = targetIndex;
    try {
      await _pageController.animateToPage(
        targetIndex,
        duration: const Duration(milliseconds: 260),
        curve: Curves.easeOutCubic,
      );
    } finally {
      if (_animatingToPage == targetIndex) {
        _animatingToPage = null;
      }
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      setState(() {});
      ref.read(ipoListProvider.notifier).fetchIposAndSummary(silent: true);
      ref.read(notificationProvider.notifier).fetchUnreadCount();
      ref.read(refreshJobProvider.notifier).triggerAppOpenRefresh();
      unawaited(NotificationService.instance.syncTokenWithBackend());
    }
  }

  void _scheduleStatusUpdate(List<IpoItemModel> ipos) {
    _lifecycleTimer?.cancel();
    final now = DateTime.now();
    final boundaries = ipos
        .expand((ipo) => [ipo.opensAt, ipo.closesAt, ipo.listingDate])
        .whereType<DateTime>()
        .where((date) => date.isAfter(now))
        .toList()
      ..sort();
    if (boundaries.isEmpty) return;
    _lifecycleTimer = Timer(
      boundaries.first.difference(now) + const Duration(milliseconds: 10),
      () {
        if (mounted) setState(() {});
      },
    );
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _pageController = PageController(
      initialPage: _tabIndex(ref.read(ipoListProvider).selectedTab),
    );
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      ref.read(panProvider.notifier).fetchSavedPans();
      ref.read(ipoListProvider.notifier).fetchIposAndSummary();
      ref.read(notificationProvider.notifier).fetchUnreadCount();
      ref.read(refreshJobProvider.notifier).triggerAppOpenRefresh();
      unawaited(NotificationService.instance.syncTokenWithBackend());
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _lifecycleTimer?.cancel();
    _pageController.dispose();
    _searchController.dispose();
    super.dispose();
  }

  Widget _buildSummaryCard({
    required BuildContext context,
    required String title,
    required int count,
    required Color color,
    required Color tint,
    required IconData icon,
    required bool isSelected,
    required VoidCallback onTap,
  }) {
    final palette = context.palette;
    return Material(
      color: isSelected ? tint : palette.surface,
      borderRadius: BorderRadius.circular(14),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: isSelected ? color : palette.border,
              width: isSelected ? 1.6 : 1,
            ),
            boxShadow: isSelected
                ? [
                    BoxShadow(
                      color: color.withValues(alpha: 0.14),
                      blurRadius: 10,
                      offset: const Offset(0, 3),
                    ),
                  ]
                : null,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              AnimatedContainer(
                duration: const Duration(milliseconds: 180),
                height: 3,
                color: isSelected ? color : color.withValues(alpha: 0.28),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(10, 7, 10, 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            alignment: Alignment.centerLeft,
                            child: Text(
                              title,
                              maxLines: 1,
                              softWrap: false,
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: isSelected
                                    ? FontWeight.w700
                                    : FontWeight.w600,
                                color: isSelected
                                    ? color
                                    : palette.textSecondary,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 4),
                        Icon(
                          isSelected ? Icons.check_circle_rounded : icon,
                          size: 14,
                          color: color,
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '$count',
                      style: TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w800,
                        color: isSelected ? color : palette.textPrimary,
                        letterSpacing: -0.5,
                        height: 1.05,
                        fontFeatures: tabularFigures,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildAppBarSearchPill() {
    return ValueListenableBuilder<TextEditingValue>(
      valueListenable: _searchController,
      builder: (context, value, _) {
        final pillBorder = OutlineInputBorder(
          borderRadius: BorderRadius.circular(999),
          borderSide: BorderSide(color: Colors.white.withValues(alpha: 0.24)),
        );
        return SizedBox(
          height: 36,
          child: TextField(
            controller: _searchController,
            textInputAction: TextInputAction.search,
            cursorColor: Colors.white,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 13,
              fontWeight: FontWeight.w500,
            ),
            decoration: InputDecoration(
              filled: true,
              fillColor: Colors.white.withValues(alpha: 0.14),
              isDense: true,
              hintText: 'Search IPO...',
              hintStyle: TextStyle(
                color: Colors.white.withValues(alpha: 0.72),
                fontSize: 13,
                fontWeight: FontWeight.w400,
              ),
              prefixIcon: Icon(
                Icons.search_rounded,
                size: 17,
                color: Colors.white.withValues(alpha: 0.85),
              ),
              prefixIconConstraints: const BoxConstraints(
                minWidth: 34,
                minHeight: 36,
              ),
              suffixIcon: value.text.isNotEmpty
                  ? IconButton(
                      tooltip: 'Clear search',
                      padding: EdgeInsets.zero,
                      constraints: const BoxConstraints(
                        minWidth: 32,
                        minHeight: 36,
                      ),
                      icon: Icon(
                        Icons.close_rounded,
                        size: 16,
                        color: Colors.white.withValues(alpha: 0.9),
                      ),
                      onPressed: () {
                        _searchController.clear();
                        ref.read(ipoListProvider.notifier).setSearchQuery('');
                      },
                    )
                  : null,
              suffixIconConstraints: const BoxConstraints(
                minWidth: 32,
                minHeight: 36,
              ),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 10,
                vertical: 8,
              ),
              border: pillBorder,
              enabledBorder: pillBorder,
              focusedBorder: OutlineInputBorder(
                borderRadius: BorderRadius.circular(999),
                borderSide: BorderSide(
                  color: Colors.white.withValues(alpha: 0.55),
                  width: 1.2,
                ),
              ),
            ),
            onChanged: (val) {
              ref.read(ipoListProvider.notifier).setSearchQuery(val);
            },
          ),
        );
      },
    );
  }

  Widget _buildTabPage({
    required BuildContext context,
    required DashboardTab tab,
    required IpoListState ipoState,
    required PanState panState,
    required bool isMultiPanAllMode,
    required DateTime now,
  }) {
    final pageIpos = ipoState.filteredIposForTab(tab, now: now);
    final isAppliedTab = tab == DashboardTab.applied;
    final unscheduled = isAppliedTab
        ? const <IpoItemModel>[]
        : ipoState.unscheduledIposAt(now);
    final boardLabel = switch (ipoState.selectedIssueType) {
      'SME' => 'SME ',
      'MAINBOARD' => 'mainboard ',
      _ => '',
    };

    return Builder(
      builder: (innerContext) {
        return CustomScrollView(
          key: PageStorageKey('ipo-page-${tab.name}'),
          physics: const AlwaysScrollableScrollPhysics(),
          slivers: [
            SliverOverlapInjector(
              handle: NestedScrollView.sliverOverlapAbsorberHandleFor(
                innerContext,
              ),
            ),
            if (ipoState.isLoading && pageIpos.isEmpty)
              const SliverToBoxAdapter(child: DashboardSkeletonList())
            else if (pageIpos.isEmpty)
              SliverToBoxAdapter(
                child: Builder(
                  builder: (context) {
                    final palette = context.palette;
                    return Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 24,
                        vertical: 34,
                      ),
                      decoration: BoxDecoration(
                        color: palette.surface,
                        border: Border(
                          top: BorderSide(color: palette.border),
                          bottom: BorderSide(color: palette.border),
                        ),
                      ),
                      child: Column(
                        children: [
                          Container(
                            width: 56,
                            height: 56,
                            decoration: BoxDecoration(
                              color: palette.neutralLight,
                              shape: BoxShape.circle,
                            ),
                            child: Icon(
                              Icons.event_note_outlined,
                              size: 28,
                              color: palette.textSecondary,
                            ),
                          ),
                          const SizedBox(height: 14),
                          Text(
                            'No ${tab.label.toLowerCase()} ${boardLabel}IPOs',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontWeight: FontWeight.w700,
                              fontSize: 15.5,
                              color: palette.textPrimary,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            ipoState.searchQuery.trim().isNotEmpty ||
                                    ipoState.selectedStatusFilter != 'ALL'
                                ? 'Try clearing your search or allotment filter.'
                                : isAppliedTab
                                ? 'Mark an IPO as applied to track its allotment status here.'
                                : 'Swipe or switch tabs, or toggle between Mainboard and SME.',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 13,
                              color: palette.textSecondary,
                            ),
                          ),
                          if (ipoState.searchQuery.trim().isNotEmpty ||
                              ipoState.selectedStatusFilter != 'ALL') ...[
                            const SizedBox(height: 12),
                            OutlinedButton.icon(
                              onPressed: () {
                                _searchController.clear();
                                ref
                                    .read(ipoListProvider.notifier)
                                    .setSearchQuery('');
                                ref
                                    .read(ipoListProvider.notifier)
                                    .setStatusFilter('ALL');
                              },
                              icon: const Icon(
                                Icons.clear_all_rounded,
                                size: 17,
                              ),
                              label: const Text('Clear filters'),
                            ),
                          ],
                        ],
                      ),
                    );
                  },
                ),
              )
            else
              SliverList.separated(
                itemCount: pageIpos.length,
                separatorBuilder: (_, _) => const SizedBox(height: 8),
                itemBuilder: (context, index) {
                  final ipo = pageIpos[index];
                  return IpoCard(
                    ipo: ipo,
                    isMultiPanAllMode: isMultiPanAllMode,
                    totalPanCount: panState.pans.length,
                    showBoardBadge: ipoState.selectedIssueType == 'ALL',
                    onTap: () => context.push('/ipo/${ipo.id}'),
                    onApplyTap: () => _handleApplyTap(
                      ipo,
                      ipoState,
                      panState,
                    ),
                    onOpenRegistrar: ipo.officialVerificationUrl.isEmpty
                        ? null
                        : () => context.push(
                              '/webview',
                              extra: {
                                'url': ipo.officialVerificationUrl,
                                'title':
                                    '${formatRegistrar(ipo.registrar)} Allotment Portal',
                              },
                            ),
                  );
                },
              ),
            if (unscheduled.isNotEmpty)
              SliverPadding(
                padding: const EdgeInsets.only(top: 12),
                sliver: SliverToBoxAdapter(
                  child: Builder(
                    builder: (context) {
                      final palette = context.palette;
                      return Material(
                        color: palette.surface,
                        shape: Border(
                          top: BorderSide(color: palette.border),
                          bottom: BorderSide(color: palette.border),
                        ),
                        clipBehavior: Clip.antiAlias,
                        child: Theme(
                          data: Theme.of(context).copyWith(
                            dividerColor: Colors.transparent,
                          ),
                          child: ExpansionTile(
                            key: PageStorageKey(
                              'unscheduled-expansion-${tab.name}',
                            ),
                            tilePadding: const EdgeInsets.symmetric(
                              horizontal: 16,
                              vertical: 2,
                            ),
                            leading: Icon(
                              Icons.help_outline_rounded,
                              size: 20,
                              color: palette.textSecondary,
                            ),
                            title: Text(
                              'Dates unavailable (${unscheduled.length})',
                              style: TextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w600,
                                color: palette.textPrimary,
                              ),
                            ),
                            subtitle: Text(
                              'IPOs without a complete bidding schedule',
                              style: TextStyle(
                                fontSize: 11.5,
                                color: palette.textSecondary,
                              ),
                            ),
                            children: unscheduled
                                .map(
                                  (ipo) => ListTile(
                                    leading: CompanyAvatar(
                                      name: ipo.name,
                                      size: 34,
                                    ),
                                    title: Text(
                                      ipo.name,
                                      style: TextStyle(
                                        fontSize: 13.5,
                                        fontWeight: FontWeight.w600,
                                        color: palette.textPrimary,
                                      ),
                                    ),
                                    subtitle: Text(
                                      'Dates unavailable',
                                      style: TextStyle(
                                        fontSize: 12,
                                        color: palette.textSecondary,
                                      ),
                                    ),
                                    trailing: Icon(
                                      Icons.chevron_right_rounded,
                                      color: palette.textSecondary,
                                    ),
                                    onTap: () => context.push('/ipo/${ipo.id}'),
                                  ),
                                )
                                .toList(),
                          ),
                        ),
                      );
                    },
                  ),
                ),
              ),
            const SliverToBoxAdapter(child: SizedBox(height: 84)),
          ],
        );
      },
    );
  }

  IconData _tabIcon(DashboardTab tab, {required bool selected}) => switch (tab) {
    DashboardTab.open =>
      selected
          ? Icons.radio_button_checked_rounded
          : Icons.radio_button_unchecked_rounded,
    DashboardTab.closed =>
      selected ? Icons.lock_rounded : Icons.lock_outline_rounded,
    DashboardTab.upcoming =>
      selected ? Icons.event_rounded : Icons.event_outlined,
    DashboardTab.applied =>
      selected
          ? Icons.assignment_turned_in_rounded
          : Icons.assignment_turned_in_outlined,
  };

  Widget _buildBottomTabBar(
    BuildContext context,
    IpoListState ipoState, {
    required DateTime now,
  }) {
    final palette = context.palette;
    final activeTab = ipoState.selectedTab;
    return Material(
      color: palette.surface,
      child: Container(
        decoration: BoxDecoration(
          border: Border(top: BorderSide(color: palette.border)),
        ),
        child: SafeArea(
          top: false,
          child: SizedBox(
            height: 54,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: _dashboardTabs.map((tab) {
                final selected = activeTab == tab;
                final count = ipoState.tabCount(tab, now: now);
                final fg = selected ? palette.primaryFg : palette.textSecondary;
                return Expanded(
                  child: Semantics(
                    selected: selected,
                    button: true,
                    label: '${tab.label} ($count)',
                    excludeSemantics: true,
                    child: InkWell(
                      onTap: () => ref
                          .read(ipoListProvider.notifier)
                          .setDashboardTab(tab),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          AnimatedContainer(
                            duration: const Duration(milliseconds: 180),
                            curve: Curves.easeOutCubic,
                            height: 2,
                            color: selected
                                ? palette.primaryFg
                                : Colors.transparent,
                          ),
                          Expanded(
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Icon(
                                      _tabIcon(tab, selected: selected),
                                      size: 18,
                                      color: fg,
                                    ),
                                    const SizedBox(width: 4),
                                    Text(
                                      '$count',
                                      style: TextStyle(
                                        fontSize: 11.5,
                                        fontWeight: selected
                                            ? FontWeight.w800
                                            : FontWeight.w600,
                                        color: fg,
                                        fontFeatures: tabularFigures,
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  tab.label,
                                  maxLines: 1,
                                  softWrap: false,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(
                                    fontSize: 11.5,
                                    fontWeight: selected
                                        ? FontWeight.w700
                                        : FontWeight.w500,
                                    color: fg,
                                    letterSpacing: -0.1,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),
          ),
        ),
      ),
    );
  }

  void _handleApplyTap(
    IpoItemModel viewIpo,
    IpoListState ipoState,
    PanState panState,
  ) {
    if (!panState.hasPan) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: const Text(
            'Please add a PAN card first to track applications.',
          ),
          action: SnackBarAction(
            label: 'Add PAN',
            textColor: AppColors.emerald,
            onPressed: () => context.push('/pan-settings'),
          ),
        ),
      );
      return;
    }

    if (ipoState.selectedPanId != null) {
      final wasApplied = viewIpo.hasApplied;
      ref
          .read(ipoListProvider.notifier)
          .toggleApplied(viewIpo.id, panId: ipoState.selectedPanId)
          .then((ok) {
            if (ok && !wasApplied) {
              unawaited(NotificationService.instance.requestPermissionAndSync());
            }
          });
      return;
    }

    if (panState.pans.length == 1) {
      final wasApplied = viewIpo.hasApplied;
      ref
          .read(ipoListProvider.notifier)
          .toggleApplied(viewIpo.id, panId: panState.pans.first.id)
          .then((ok) {
            if (ok && !wasApplied) {
              unawaited(NotificationService.instance.requestPermissionAndSync());
            }
          });
      return;
    }

    final rawIpo = ipoState.ipos.firstWhere(
      (i) => i.id == viewIpo.id,
      orElse: () => viewIpo,
    );
    showPanApplicationSheet(
      context: context,
      rawIpo: rawIpo,
      pans: panState.pans,
      onSave: (selectedIds) async {
        final ok = await ref.read(ipoListProvider.notifier).setAppliedPans(
              rawIpo.id,
              selectedIds,
            );
        if (ok && selectedIds.isNotEmpty) {
          unawaited(NotificationService.instance.requestPermissionAndSync());
        }
        return ok;
      },
      onSaveError: () {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Could not update applied PANs. Please try again.',
            ),
            backgroundColor: AppColors.error,
          ),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(accountSessionProvider, (previous, next) {
      if (next.userId == null) return;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        ref.read(panProvider.notifier).fetchSavedPans();
        ref.read(ipoListProvider.notifier).fetchIposAndSummary();
        ref.read(notificationProvider.notifier).fetchUnreadCount();
        ref.read(refreshJobProvider.notifier).triggerAppOpenRefresh();
      });
    });

    ref.listen(refreshJobProvider, (previous, next) {
      if (previous?.isRefreshing == true &&
          !next.isRefreshing &&
          next.statusMessage != null &&
          mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Row(
              children: [
                const Icon(
                  Icons.check_circle_rounded,
                  color: AppColors.emerald,
                  size: 18,
                ),
                const SizedBox(width: 8),
                Expanded(child: Text(next.statusMessage!)),
              ],
            ),
            duration: const Duration(seconds: 3),
          ),
        );
      }
    });

    ref.listen(ipoListProvider.select((s) => s.selectedTab), (
      previous,
      next,
    ) {
      if (previous != next) {
        _animateToTab(next);
      }
    });

    final palette = context.palette;
    final ipoState = ref.watch(ipoListProvider);
    final refreshState = ref.watch(refreshJobProvider);
    final panState = ref.watch(panProvider);

    final summary = ipoState.summary;
    final now = DateTime.now();
    final filteredList = ipoState.showAppliedOnly
        ? ipoState.filteredIposForApplied()
        : ipoState.filteredIposAt(now);
    final filteredCheckCount = ipoState.statusCheckCount(
      ipoState.selectedStatusFilter,
      filteredList,
    );
    final showingLabel = filteredCheckCount != filteredList.length
        ? 'Showing: ${ipoState.selectedStatusFilter.replaceAll('_', ' ')} (${filteredList.length} IPO${filteredList.length == 1 ? '' : 's'} • $filteredCheckCount PAN${filteredCheckCount == 1 ? '' : 's'})'
        : 'Showing: ${ipoState.selectedStatusFilter.replaceAll('_', ' ')} (${filteredList.length})';
    _scheduleStatusUpdate(ipoState.ipos);

    final effectiveAllottedCount =
        summary?.allottedCountFor(ipoState.selectedPanId) ?? 0;
    final effectiveNotAllottedCount =
        summary?.notAllottedCountFor(ipoState.selectedPanId) ?? 0;
    final effectivePendingCount =
        summary?.pendingCountFor(ipoState.selectedPanId) ?? 0;
    final effectiveLastScanAt = summary?.lastScanAtFor(ipoState.selectedPanId);
    final selectedPan = ipoState.selectedPanId != null
        ? panState.pans
              .where((p) => p.id == ipoState.selectedPanId)
              .firstOrNull
        : null;

    final isMultiPanAllMode =
        ipoState.selectedPanId == null && panState.pans.length > 1;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, result) {
        if (didPop) return;
        if (_searchController.text.isNotEmpty) {
          _searchController.clear();
          ref.read(ipoListProvider.notifier).setSearchQuery('');
          return;
        }
        if (ref.read(ipoListProvider).selectedStatusFilter != 'ALL') {
          ref.read(ipoListProvider.notifier).setStatusFilter('ALL');
          return;
        }
        if (ref.read(ipoListProvider).selectedPanId != null) {
          ref.read(ipoListProvider.notifier).setPanFilter(null);
          return;
        }
        if (ref.read(ipoListProvider).selectedIssueType != 'MAINBOARD') {
          ref.read(ipoListProvider.notifier).setIssueTypeFilter('MAINBOARD');
          return;
        }
        if (ref.read(ipoListProvider).selectedTab != DashboardTab.open) {
          ref
              .read(ipoListProvider.notifier)
              .setDashboardTab(DashboardTab.open);
          return;
        }
        SystemNavigator.pop();
      },
      child: Scaffold(
        backgroundColor: palette.background,
        appBar: AppBar(
          titleSpacing: 12,
          title: Row(
            children: [
              Semantics(
                label: 'IPO Allotment Tracker',
                child: Container(
                  width: 30,
                  height: 30,
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(
                      color: Colors.white.withValues(alpha: 0.22),
                    ),
                  ),
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(7),
                    child: Image.asset(
                      'assets/icon/app_icon.png',
                      fit: BoxFit.cover,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Align(
                  alignment: Alignment.center,
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 420),
                    child: _buildAppBarSearchPill(),
                  ),
                ),
              ),
            ],
          ),
          actions: [
            IconButton(
              tooltip: 'Notifications',
              onPressed: () async {
                await context.push('/notifications');
                if (mounted) {
                  ref.read(notificationProvider.notifier).fetchUnreadCount();
                }
              },
              icon: Consumer(
                builder: (context, ref, _) {
                  final unread = ref.watch(notificationProvider).unreadCount;
                  return Stack(
                    clipBehavior: Clip.none,
                    children: [
                      const Icon(Icons.notifications_outlined, size: 23),
                      if (unread > 0)
                        Positioned(
                          right: -5,
                          top: -5,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 4.5,
                              vertical: 1,
                            ),
                            decoration: BoxDecoration(
                              color: AppColors.error,
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(
                                color: AppColors.topBar,
                                width: 1.5,
                              ),
                            ),
                            child: Text(
                              unread > 99 ? '99+' : '$unread',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 9.5,
                                fontWeight: FontWeight.w800,
                                fontFeatures: tabularFigures,
                              ),
                            ),
                          ),
                        ),
                    ],
                  );
                },
              ),
            ),
            IconButton(
              tooltip: 'PANs & Account Settings',
              onPressed: () => context.push('/pan-settings'),
              icon: Stack(
                clipBehavior: Clip.none,
                children: [
                  const Icon(Icons.credit_card_outlined, size: 23),
                  if (panState.panCount > 0)
                    Positioned(
                      right: -6,
                      top: -5,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 4.5,
                          vertical: 1,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.emerald,
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: AppColors.topBar,
                            width: 1.5,
                          ),
                        ),
                        child: Text(
                          '${panState.panCount}',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 9.5,
                            fontWeight: FontWeight.w800,
                            fontFeatures: tabularFigures,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(width: 4),
          ],
        ),
        bottomNavigationBar: _buildBottomTabBar(context, ipoState, now: now),
        floatingActionButton: Padding(
          padding: const EdgeInsets.only(bottom: 14, right: 2),
          child: FloatingActionButton.small(
            backgroundColor: palette.primaryButtonBg,
            foregroundColor: Colors.white,
            elevation: 3,
            shape: const CircleBorder(),
            tooltip: refreshState.isRefreshing
                ? 'Scanning allotments...'
                : 'Refresh Allotments',
            onPressed: refreshState.isRefreshing
                ? null
                : () => ref
                      .read(refreshJobProvider.notifier)
                      .triggerManualRefresh(),
            child: refreshState.isRefreshing
                ? const SizedBox(
                    width: 16,
                    height: 16,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: Colors.white,
                    ),
                  )
                : const Icon(Icons.refresh_rounded, size: 20),
          ),
        ),
        body: RefreshIndicator(
          color: palette.primaryFg,
          notificationPredicate: (notification) {
            if (notification.metrics.axis != Axis.vertical) return false;
            if (notification.depth != 0 && notification.depth != 2) {
              return false;
            }
            if (notification is ScrollEndNotification) return true;
            final outer = _nestedScrollKey.currentState?.outerController;
            return outer == null ||
                !outer.hasClients ||
                outer.positions.every((position) => position.pixels <= 0.0);
          },
          onRefresh: () async {
            await ref.read(panProvider.notifier).fetchSavedPans();
            await ref.read(ipoListProvider.notifier).fetchIposAndSummary();
            await ref.read(refreshJobProvider.notifier).triggerManualRefresh();
          },
          child: NestedScrollView(
            key: _nestedScrollKey,
            headerSliverBuilder: (context, innerBoxIsScrolled) => [
              SliverOverlapAbsorber(
                handle: NestedScrollView.sliverOverlapAbsorberHandleFor(
                  context,
                ),
                sliver: SliverPadding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 10),
                  sliver: SliverToBoxAdapter(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        // No PAN linked onboarding banner
                        if (!panState.hasPan && !panState.isLoading) ...[
                          Container(
                            margin: const EdgeInsets.only(bottom: 12),
                            padding: const EdgeInsets.all(14),
                            decoration: BoxDecoration(
                              color: palette.warningLight.withValues(
                                alpha: context.isDarkMode ? 0.9 : 0.75,
                              ),
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(
                                color: palette.warningBright.withValues(
                                  alpha: 0.35,
                                ),
                              ),
                            ),
                            child: Row(
                              children: [
                                Container(
                                  padding: const EdgeInsets.all(8),
                                  decoration: BoxDecoration(
                                    color: palette.surface,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: Icon(
                                    Icons.add_card_rounded,
                                    color: palette.warning,
                                    size: 22,
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        'Link your PAN to get started',
                                        style: TextStyle(
                                          fontWeight: FontWeight.w700,
                                          fontSize: 13.5,
                                          color: palette.textPrimary,
                                        ),
                                      ),
                                      const SizedBox(height: 2),
                                      Text(
                                        'Add one or more PAN cards to check allotments automatically.',
                                        style: TextStyle(
                                          fontSize: 12,
                                          color: palette.textSecondary,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 8),
                                ElevatedButton(
                                  style: ElevatedButton.styleFrom(
                                    minimumSize: const Size(0, 38),
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 12,
                                      vertical: 8,
                                    ),
                                  ),
                                  onPressed: () =>
                                      context.push('/pan-settings'),
                                  child: const Text(
                                    'Add PAN',
                                    style: TextStyle(fontSize: 12),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],

                        // Live refresh progress banner
                        if (refreshState.isRefreshing) ...[
                          Container(
                            margin: const EdgeInsets.only(bottom: 12),
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: palette.infoLight.withValues(
                                alpha: context.isDarkMode ? 0.9 : 0.7,
                              ),
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(
                                color: palette.accent.withValues(alpha: 0.25),
                              ),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  children: [
                                    SizedBox(
                                      width: 15,
                                      height: 15,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        color: palette.accent,
                                      ),
                                    ),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Text(
                                        refreshState.statusMessage ??
                                            'Refreshing allotment data...',
                                        style: TextStyle(
                                          fontSize: 12.5,
                                          fontWeight: FontWeight.w600,
                                          color: palette.primaryFg,
                                        ),
                                      ),
                                    ),
                                    if (refreshState.totalIpos > 0)
                                      Text(
                                        '${refreshState.processedIpos}/${refreshState.totalIpos}',
                                        style: TextStyle(
                                          fontSize: 11.5,
                                          fontWeight: FontWeight.w700,
                                          color: palette.accent,
                                          fontFeatures: tabularFigures,
                                        ),
                                      ),
                                  ],
                                ),
                                if (refreshState.totalIpos > 0) ...[
                                  const SizedBox(height: 8),
                                  ClipRRect(
                                    borderRadius: BorderRadius.circular(4),
                                    child: LinearProgressIndicator(
                                      minHeight: 5,
                                      value: refreshState.processedIpos /
                                          refreshState.totalIpos,
                                      backgroundColor: palette.surface,
                                      valueColor:
                                          AlwaysStoppedAnimation<Color>(
                                        palette.accent,
                                      ),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ],

                        // Last checked status line
                        if (effectiveLastScanAt != null) ...[
                          Row(
                            children: [
                              Container(
                                width: 6,
                                height: 6,
                                decoration: BoxDecoration(
                                  color: refreshState.isRefreshing
                                      ? palette.accent
                                      : AppColors.emerald,
                                  shape: BoxShape.circle,
                                ),
                              ),
                              const SizedBox(width: 6),
                              Expanded(
                                child: Text(
                                  'Last checked: ${DateFormat('dd MMM, hh:mm a').format(effectiveLastScanAt.toLocal())}',
                                  style: TextStyle(
                                    fontSize: 11.5,
                                    fontWeight: FontWeight.w500,
                                    color: palette.textSecondary,
                                    fontFeatures: tabularFigures,
                                  ),
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                        ],

                        // Summary Metrics: Allotted, Not Allotted, Pending
                        Row(
                          children: [
                            Expanded(
                              child: _buildSummaryCard(
                                context: context,
                                title: 'Allotted',
                                count: effectiveAllottedCount,
                                color: palette.success,
                                tint: palette.successLight.withValues(
                                  alpha: context.isDarkMode ? 0.95 : 0.65,
                                ),
                                icon: Icons.check_circle_outline_rounded,
                                isSelected:
                                    ipoState.selectedStatusFilter == 'ALLOTTED',
                                onTap: () {
                                  final current = ipoState.selectedStatusFilter;
                                  ref
                                      .read(ipoListProvider.notifier)
                                      .setStatusFilter(
                                        current == 'ALLOTTED'
                                            ? 'ALL'
                                            : 'ALLOTTED',
                                      );
                                },
                              ),
                            ),
                            const SizedBox(width: 9),
                            Expanded(
                              child: _buildSummaryCard(
                                context: context,
                                title: 'Not Allotted',
                                count: effectiveNotAllottedCount,
                                color: palette.neutral,
                                tint: palette.neutralLight,
                                icon: Icons.cancel_outlined,
                                isSelected:
                                    ipoState.selectedStatusFilter ==
                                    'NOT_ALLOTTED',
                                onTap: () {
                                  final current = ipoState.selectedStatusFilter;
                                  ref
                                      .read(ipoListProvider.notifier)
                                      .setStatusFilter(
                                        current == 'NOT_ALLOTTED'
                                            ? 'ALL'
                                            : 'NOT_ALLOTTED',
                                      );
                                },
                              ),
                            ),
                            const SizedBox(width: 9),
                            Expanded(
                              child: _buildSummaryCard(
                                context: context,
                                title: 'Pending',
                                count: effectivePendingCount,
                                color: palette.warning,
                                tint: palette.warningLight.withValues(
                                  alpha: context.isDarkMode ? 0.95 : 0.7,
                                ),
                                icon: Icons.schedule_rounded,
                                isSelected:
                                    ipoState.selectedStatusFilter == 'PENDING',
                                onTap: () {
                                  final current = ipoState.selectedStatusFilter;
                                  ref
                                      .read(ipoListProvider.notifier)
                                      .setStatusFilter(
                                        current == 'PENDING'
                                            ? 'ALL'
                                            : 'PENDING',
                                      );
                                },
                              ),
                            ),
                          ],
                        ),

                        // Total Allotted Profit Summary Card (shown when Allotted filter is active)
                        if (ipoState.selectedStatusFilter == 'ALLOTTED') ...[
                          const SizedBox(height: 12),
                          ProfitSummaryCard(
                            ipoState: ipoState,
                            panState: panState,
                          ),
                        ],

                        // Compact active status filter bar
                        if (ipoState.selectedStatusFilter != 'ALL') ...[
                          const SizedBox(height: 10),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 8,
                            ),
                            decoration: BoxDecoration(
                              color: palette.surface,
                              borderRadius: BorderRadius.circular(10),
                              border: Border.all(color: palette.border),
                            ),
                            child: Row(
                              children: [
                                Icon(
                                  Icons.filter_list_rounded,
                                  size: 15,
                                  color: switch (
                                      ipoState.selectedStatusFilter) {
                                    'ALLOTTED' => palette.success,
                                    'NOT_ALLOTTED' => palette.neutral,
                                    _ => palette.warning,
                                  },
                                ),
                                const SizedBox(width: 7),
                                Expanded(
                                  child: Text(
                                    showingLabel,
                                    style: TextStyle(
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w600,
                                      color: palette.textPrimary,
                                      fontFeatures: tabularFigures,
                                    ),
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                                InkWell(
                                  onTap: () => ref
                                      .read(ipoListProvider.notifier)
                                      .setStatusFilter('ALL'),
                                  borderRadius: BorderRadius.circular(8),
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 6,
                                      vertical: 3,
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        Icon(
                                          Icons.close_rounded,
                                          size: 14,
                                          color: palette.accent,
                                        ),
                                        const SizedBox(width: 3),
                                        Text(
                                          'Clear Filter',
                                          style: TextStyle(
                                            fontSize: 12,
                                            color: palette.accent,
                                            fontWeight: FontWeight.w700,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],

                        const SizedBox(height: 10),

                        // Board selector + section heading (+ compact active PAN indicator)
                        Row(
                          children: [
                            Text(
                              'IPOs',
                              style: TextStyle(
                                fontSize: 19,
                                fontWeight: FontWeight.w800,
                                color: palette.textPrimary,
                                letterSpacing: -0.4,
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: selectedPan != null
                                  ? Align(
                                      alignment: Alignment.centerLeft,
                                      child: Material(
                                        color: palette.primaryFg.withValues(
                                          alpha: 0.12,
                                        ),
                                        borderRadius: BorderRadius.circular(20),
                                        child: InkWell(
                                          borderRadius:
                                              BorderRadius.circular(20),
                                          onTap: () {
                                            ref
                                                .read(ipoListProvider.notifier)
                                                .setPanFilter(null);
                                          },
                                          child: Padding(
                                            padding: const EdgeInsets.symmetric(
                                              horizontal: 8,
                                              vertical: 4,
                                            ),
                                            child: Row(
                                              mainAxisSize: MainAxisSize.min,
                                              children: [
                                                Flexible(
                                                  child: Text(
                                                    selectedPan.shortLabel,
                                                    maxLines: 1,
                                                    overflow:
                                                        TextOverflow.ellipsis,
                                                    style: TextStyle(
                                                      fontSize: 11,
                                                      fontWeight:
                                                          FontWeight.w700,
                                                      color: palette.primaryFg,
                                                    ),
                                                  ),
                                                ),
                                                const SizedBox(width: 3),
                                                Icon(
                                                  Icons.close_rounded,
                                                  size: 13,
                                                  color: palette.primaryFg,
                                                ),
                                              ],
                                            ),
                                          ),
                                        ),
                                      ),
                                    )
                                  : Text(
                                      'India time (IST)',
                                      style: TextStyle(
                                        fontSize: 11.5,
                                        color: palette.textSecondary,
                                      ),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                            ),
                            const SizedBox(width: 8),
                            Container(
                              height: 36,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                              ),
                              decoration: BoxDecoration(
                                color: palette.surface,
                                border: Border.all(color: palette.border),
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: DropdownButtonHideUnderline(
                                child: DropdownButton<String>(
                                  value: ipoState.selectedIssueType,
                                  dropdownColor: palette.surface,
                                  borderRadius: BorderRadius.circular(12),
                                  icon: Icon(
                                    Icons.keyboard_arrow_down_rounded,
                                    size: 18,
                                    color: palette.textSecondary,
                                  ),
                                  style: TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w600,
                                    color: palette.textPrimary,
                                  ),
                                  items: const [
                                    DropdownMenuItem(
                                      value: 'ALL',
                                      child: Text('All'),
                                    ),
                                    DropdownMenuItem(
                                      value: 'MAINBOARD',
                                      child: Text('Mainboard'),
                                    ),
                                    DropdownMenuItem(
                                      value: 'SME',
                                      child: Text('SME'),
                                    ),
                                  ],
                                  onChanged: (value) {
                                    if (value != null) {
                                      ref
                                          .read(ipoListProvider.notifier)
                                          .setIssueTypeFilter(value);
                                    }
                                  },
                                ),
                              ),
                            ),
                          ],
                        ),

                        // Error card
                        if (ipoState.errorMessage != null) ...[
                          const SizedBox(height: 10),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 10,
                            ),
                            decoration: BoxDecoration(
                              color: palette.errorLight.withValues(
                                alpha: context.isDarkMode ? 0.9 : 0.65,
                              ),
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(
                                color: palette.error.withValues(alpha: 0.3),
                              ),
                            ),
                            child: Row(
                              children: [
                                Icon(
                                  Icons.cloud_off_rounded,
                                  size: 18,
                                  color: palette.error,
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Text(
                                    ipoState.errorMessage!,
                                    style: TextStyle(
                                      color: palette.error,
                                      fontSize: 12.5,
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                ),
                                TextButton(
                                  onPressed: () => ref
                                      .read(ipoListProvider.notifier)
                                      .fetchIposAndSummary(),
                                  child: const Text('Retry'),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ],
            body: PageView.builder(
              controller: _pageController,
              itemCount: _dashboardTabs.length,
              onPageChanged: (index) {
                if (_animatingToPage != null) {
                  if (index == _animatingToPage) {
                    _animatingToPage = null;
                  }
                  return;
                }
                final target = _dashboardTabs[index];
                if (ref.read(ipoListProvider).selectedTab != target) {
                  ref.read(ipoListProvider.notifier).setDashboardTab(target);
                }
              },
              itemBuilder: (context, index) => _buildTabPage(
                context: context,
                tab: _dashboardTabs[index],
                ipoState: ipoState,
                panState: panState,
                isMultiPanAllMode: isMultiPanAllMode,
                now: now,
              ),
            ),
          ),
        ),
      ),
    );
  }
}
