import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../core/constants/app_colors.dart';
import '../../core/models/ipo_model.dart';
import '../../core/utils/formatters.dart';
import '../../providers/account_session_provider.dart';
import '../../providers/ipo_provider.dart';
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
  final _searchController = TextEditingController();
  final _scrollController = ScrollController();
  Timer? _lifecycleTimer;
  bool _isFabExtended = true;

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

  void _onScroll() {
    final shouldExtend = !_scrollController.hasClients ||
        _scrollController.offset < 120;
    if (shouldExtend != _isFabExtended) {
      setState(() => _isFabExtended = shouldExtend);
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      setState(() {});
      ref.read(ipoListProvider.notifier).fetchIposAndSummary(silent: true);
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _scrollController.addListener(_onScroll);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      ref.read(panProvider.notifier).fetchSavedPans();
      ref.read(ipoListProvider.notifier).fetchIposAndSummary();
      ref.read(refreshJobProvider.notifier).triggerAppOpenRefresh();
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _lifecycleTimer?.cancel();
    _scrollController.removeListener(_onScroll);
    _scrollController.dispose();
    _searchController.dispose();
    super.dispose();
  }

  Widget _buildSummaryCard({
    required String title,
    required int count,
    required Color color,
    required Color tint,
    required IconData icon,
    required bool isSelected,
    required VoidCallback onTap,
  }) {
    return Material(
      color: isSelected ? tint : AppColors.surface,
      borderRadius: BorderRadius.circular(14),
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: isSelected ? color : AppColors.border,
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
                color: isSelected ? color : color.withValues(alpha: 0.25),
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
                                    : AppColors.textSecondary,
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
                        color: isSelected ? color : AppColors.textPrimary,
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

  Widget _buildPanSelectorStrip(PanState panState, IpoListState ipoState) {
    final chips = <Widget>[
      _PanFilterPill(
        label: 'All PANs (${panState.pans.length})',
        selected: ipoState.selectedPanId == null,
        onTap: () {
          ref.read(ipoListProvider.notifier).setPanFilter(null);
          ref.read(panProvider.notifier).selectPanFilter(null);
        },
      ),
      ...panState.pans.map((pan) {
        final selected = ipoState.selectedPanId == pan.id;
        final chipLabel = pan.label != null && pan.label!.trim().isNotEmpty
            ? '${pan.shortLabel} · ${pan.panMasked}'
            : pan.panMasked;
        return _PanFilterPill(
          label: chipLabel,
          selected: selected,
          onTap: () {
            final nextId = selected ? null : pan.id;
            ref.read(ipoListProvider.notifier).setPanFilter(nextId);
            ref.read(panProvider.notifier).selectPanFilter(nextId);
          },
        );
      }),
      _ManagePansPill(onTap: () => context.push('/pan-settings')),
    ];

    // Keep 1–3 PANs wrapped so all filters are visible at once;
    // scroll horizontally when 4+ PANs to keep the dashboard compact.
    if (panState.pans.length >= 4) {
      return SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          children: [
            for (var i = 0; i < chips.length; i++) ...[
              if (i > 0) const SizedBox(width: 8),
              chips[i],
            ],
          ],
        ),
      );
    }

    return Wrap(
      spacing: 7,
      runSpacing: 7,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: chips,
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
      ref
          .read(ipoListProvider.notifier)
          .toggleApplied(viewIpo.id, panId: ipoState.selectedPanId);
      return;
    }

    if (panState.pans.length == 1) {
      ref
          .read(ipoListProvider.notifier)
          .toggleApplied(viewIpo.id, panId: panState.pans.first.id);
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
      onSave: (selectedIds) =>
          ref.read(ipoListProvider.notifier).setAppliedPans(
                rawIpo.id,
                selectedIds,
              ),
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

    final ipoState = ref.watch(ipoListProvider);
    final refreshState = ref.watch(refreshJobProvider);
    final panState = ref.watch(panProvider);

    final summary = ipoState.summary;
    final filteredList = ipoState.filteredIpos;
    _scheduleStatusUpdate(ipoState.ipos);

    final effectiveAllottedCount =
        summary?.allottedCountFor(ipoState.selectedPanId) ?? 0;
    final effectiveNotAllottedCount =
        summary?.notAllottedCountFor(ipoState.selectedPanId) ?? 0;
    final effectivePendingCount =
        summary?.pendingCountFor(ipoState.selectedPanId) ?? 0;
    final effectiveLastScanAt = summary?.lastScanAtFor(ipoState.selectedPanId);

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
        if (ref.read(ipoListProvider).selectedIssueType != 'MAINBOARD') {
          ref.read(ipoListProvider.notifier).setIssueTypeFilter('MAINBOARD');
          return;
        }
        SystemNavigator.pop();
      },
      child: Scaffold(
        backgroundColor: AppColors.background,
        appBar: AppBar(
          titleSpacing: 14,
          title: Row(
            children: [
              Container(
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
              const SizedBox(width: 10),
              const Expanded(
                child: Text(
                  'IPO Allotment Tracker',
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
          actions: [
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
                            color: AppColors.primary,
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
        floatingActionButton: FloatingActionButton.extended(
          backgroundColor: AppColors.primary,
          foregroundColor: Colors.white,
          elevation: 3,
          isExtended: _isFabExtended,
          tooltip: refreshState.isRefreshing
              ? 'Scanning allotments...'
              : 'Refresh Allotments',
          onPressed: refreshState.isRefreshing
              ? null
              : () => ref
                    .read(refreshJobProvider.notifier)
                    .triggerManualRefresh(),
          icon: refreshState.isRefreshing
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: Colors.white,
                  ),
                )
              : const Icon(Icons.refresh_rounded),
          label: Text(
            refreshState.isRefreshing
                ? 'Scanning...'
                : 'Refresh Allotments',
            style: const TextStyle(fontWeight: FontWeight.w700),
          ),
        ),
        body: RefreshIndicator(
          color: AppColors.primary,
          onRefresh: () async {
            await ref.read(panProvider.notifier).fetchSavedPans();
            await ref.read(ipoListProvider.notifier).fetchIposAndSummary();
            await ref.read(refreshJobProvider.notifier).triggerManualRefresh();
          },
          child: CustomScrollView(
            controller: _scrollController,
            physics: const AlwaysScrollableScrollPhysics(),
            slivers: [
              SliverPadding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                sliver: SliverToBoxAdapter(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      // No PAN linked onboarding banner
                      if (!panState.hasPan && !panState.isLoading) ...[
                        Container(
                          margin: const EdgeInsets.only(bottom: 14),
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: AppColors.warningLight.withValues(
                              alpha: 0.75,
                            ),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: AppColors.warningBright.withValues(
                                alpha: 0.35,
                              ),
                            ),
                          ),
                          child: Row(
                            children: [
                              Container(
                                padding: const EdgeInsets.all(8),
                                decoration: BoxDecoration(
                                  color: Colors.white,
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: const Icon(
                                  Icons.add_card_rounded,
                                  color: AppColors.warning,
                                  size: 22,
                                ),
                              ),
                              const SizedBox(width: 12),
                              const Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Link your PAN to get started',
                                      style: TextStyle(
                                        fontWeight: FontWeight.w700,
                                        fontSize: 13.5,
                                        color: AppColors.textPrimary,
                                      ),
                                    ),
                                    SizedBox(height: 2),
                                    Text(
                                      'Add one or more PAN cards to check allotments automatically.',
                                      style: TextStyle(
                                        fontSize: 12,
                                        color: AppColors.textSecondary,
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
                                onPressed: () => context.push('/pan-settings'),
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
                          margin: const EdgeInsets.only(bottom: 14),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: AppColors.infoLight.withValues(alpha: 0.7),
                            borderRadius: BorderRadius.circular(14),
                            border: Border.all(
                              color: AppColors.accent.withValues(alpha: 0.25),
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  const SizedBox(
                                    width: 15,
                                    height: 15,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: AppColors.accent,
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Text(
                                      refreshState.statusMessage ??
                                          'Refreshing allotment data...',
                                      style: const TextStyle(
                                        fontSize: 12.5,
                                        fontWeight: FontWeight.w600,
                                        color: AppColors.primary,
                                      ),
                                    ),
                                  ),
                                  if (refreshState.totalIpos > 0)
                                    Text(
                                      '${refreshState.processedIpos}/${refreshState.totalIpos}',
                                      style: const TextStyle(
                                        fontSize: 11.5,
                                        fontWeight: FontWeight.w700,
                                        color: AppColors.accent,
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
                                    backgroundColor: Colors.white,
                                    valueColor:
                                        const AlwaysStoppedAnimation<Color>(
                                      AppColors.accent,
                                    ),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ],

                      // PAN selector strip
                      if (panState.hasPan) ...[
                        _buildPanSelectorStrip(panState, ipoState),
                        const SizedBox(height: 10),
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
                                    ? AppColors.accent
                                    : AppColors.emerald,
                                shape: BoxShape.circle,
                              ),
                            ),
                            const SizedBox(width: 6),
                            Text(
                              'Last checked: ${DateFormat('dd MMM, hh:mm a').format(effectiveLastScanAt.toLocal())}',
                              style: const TextStyle(
                                fontSize: 11.5,
                                fontWeight: FontWeight.w500,
                                color: AppColors.textSecondary,
                                fontFeatures: tabularFigures,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 10),
                      ],

                      // Summary Metrics: Allotted, Not Allotted, Pending
                      Row(
                        children: [
                          Expanded(
                            child: _buildSummaryCard(
                              title: 'Allotted',
                              count: effectiveAllottedCount,
                              color: AppColors.success,
                              tint: AppColors.successLight.withValues(
                                alpha: 0.65,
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
                              title: 'Not Allotted',
                              count: effectiveNotAllottedCount,
                              color: AppColors.neutral,
                              tint: AppColors.neutralLight,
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
                              title: 'Pending',
                              count: effectivePendingCount,
                              color: AppColors.warning,
                              tint: AppColors.warningLight.withValues(
                                alpha: 0.7,
                              ),
                              icon: Icons.schedule_rounded,
                              isSelected:
                                  ipoState.selectedStatusFilter == 'PENDING',
                              onTap: () {
                                final current = ipoState.selectedStatusFilter;
                                ref
                                    .read(ipoListProvider.notifier)
                                    .setStatusFilter(
                                      current == 'PENDING' ? 'ALL' : 'PENDING',
                                    );
                              },
                            ),
                          ),
                        ],
                      ),

                      // Total Allotted Profit Summary Card (shown when Allotted filter is active)
                      if (ipoState.selectedStatusFilter == 'ALLOTTED') ...[
                        const SizedBox(height: 14),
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
                            color: AppColors.surface,
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: Row(
                            children: [
                              Icon(
                                Icons.filter_list_rounded,
                                size: 15,
                                color: switch (ipoState.selectedStatusFilter) {
                                  'ALLOTTED' => AppColors.success,
                                  'NOT_ALLOTTED' => AppColors.neutral,
                                  _ => AppColors.warning,
                                },
                              ),
                              const SizedBox(width: 7),
                              Expanded(
                                child: Text(
                                  'Showing: ${ipoState.selectedStatusFilter.replaceAll('_', ' ')} (${filteredList.length})',
                                  style: const TextStyle(
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w600,
                                    color: AppColors.textPrimary,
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
                                child: const Padding(
                                  padding: EdgeInsets.symmetric(
                                    horizontal: 6,
                                    vertical: 3,
                                  ),
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Icon(
                                        Icons.close_rounded,
                                        size: 14,
                                        color: AppColors.accent,
                                      ),
                                      SizedBox(width: 3),
                                      Text(
                                        'Clear Filter',
                                        style: TextStyle(
                                          fontSize: 12,
                                          color: AppColors.accent,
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

                      const SizedBox(height: 12),

                      // Search bar with live clear button
                      ValueListenableBuilder<TextEditingValue>(
                        valueListenable: _searchController,
                        builder: (context, value, _) {
                          return TextField(
                            controller: _searchController,
                            textInputAction: TextInputAction.search,
                            decoration: InputDecoration(
                              hintText: 'Search IPOs or Registrars...',
                              prefixIcon: const Icon(
                                Icons.search_rounded,
                                size: 20,
                              ),
                              suffixIcon: value.text.isNotEmpty
                                  ? IconButton(
                                      tooltip: 'Clear search',
                                      icon: const Icon(
                                        Icons.close_rounded,
                                        size: 18,
                                      ),
                                      onPressed: () {
                                        _searchController.clear();
                                        ref
                                            .read(ipoListProvider.notifier)
                                            .setSearchQuery('');
                                      },
                                    )
                                  : null,
                              contentPadding: const EdgeInsets.symmetric(
                                vertical: 12,
                                horizontal: 14,
                              ),
                            ),
                            onChanged: (val) {
                              ref
                                  .read(ipoListProvider.notifier)
                                  .setSearchQuery(val);
                            },
                          );
                        },
                      ),
                      const SizedBox(height: 10),

                      // Board selector + section heading
                      Row(
                        children: [
                          const Text(
                            'IPOs',
                            style: TextStyle(
                              fontSize: 19,
                              fontWeight: FontWeight.w800,
                              color: AppColors.textPrimary,
                              letterSpacing: -0.4,
                            ),
                          ),
                          const SizedBox(width: 8),
                          const Expanded(
                            child: Text(
                              'India time (IST)',
                              style: TextStyle(
                                fontSize: 11.5,
                                color: AppColors.textSecondary,
                              ),
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                          Container(
                            height: 36,
                            padding: const EdgeInsets.symmetric(horizontal: 12),
                            decoration: BoxDecoration(
                              color: AppColors.surface,
                              border: Border.all(color: AppColors.border),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: DropdownButtonHideUnderline(
                              child: DropdownButton<String>(
                                value: ipoState.selectedIssueType,
                                borderRadius: BorderRadius.circular(12),
                                icon: const Icon(
                                  Icons.keyboard_arrow_down_rounded,
                                  size: 18,
                                  color: AppColors.textSecondary,
                                ),
                                style: const TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: AppColors.textPrimary,
                                ),
                                items: const [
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
                      const SizedBox(height: 10),

                      // Modern segmented lifecycle tabs
                      Container(
                        padding: const EdgeInsets.all(4),
                        decoration: BoxDecoration(
                          color: const Color(0xFFE8EEF7),
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Row(
                          children: [
                            IpoLifecycle.open,
                            IpoLifecycle.closed,
                            IpoLifecycle.upcoming,
                          ].map((lifecycle) {
                            final selected =
                                ipoState.selectedLifecycle == lifecycle;
                            return Expanded(
                              child: Semantics(
                                selected: selected,
                                button: true,
                                child: GestureDetector(
                                  behavior: HitTestBehavior.opaque,
                                  onTap: () => ref
                                      .read(ipoListProvider.notifier)
                                      .setLifecycleFilter(lifecycle),
                                  child: AnimatedContainer(
                                    duration: const Duration(milliseconds: 180),
                                    padding: const EdgeInsets.symmetric(
                                      vertical: 7,
                                      horizontal: 4,
                                    ),
                                    decoration: BoxDecoration(
                                      color: selected
                                          ? AppColors.surface
                                          : Colors.transparent,
                                      borderRadius: BorderRadius.circular(9),
                                      boxShadow: selected
                                          ? [
                                              BoxShadow(
                                                color: AppColors.primaryDark
                                                    .withValues(alpha: 0.08),
                                                blurRadius: 6,
                                                offset: const Offset(0, 2),
                                              ),
                                            ]
                                          : null,
                                    ),
                                    child: FittedBox(
                                      fit: BoxFit.scaleDown,
                                      child: Text(
                                        '${lifecycle.label} (${ipoState.lifecycleCount(lifecycle)})',
                                        textAlign: TextAlign.center,
                                        maxLines: 1,
                                        style: TextStyle(
                                          fontSize: 12.5,
                                          fontWeight: selected
                                              ? FontWeight.w700
                                              : FontWeight.w600,
                                          color: selected
                                              ? AppColors.primary
                                              : AppColors.textSecondary,
                                          fontFeatures: tabularFigures,
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            );
                          }).toList(),
                        ),
                      ),
                      const SizedBox(height: 10),

                      // Error card
                      if (ipoState.errorMessage != null) ...[
                        Container(
                          margin: const EdgeInsets.only(bottom: 12),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 10,
                          ),
                          decoration: BoxDecoration(
                            color: AppColors.errorLight.withValues(alpha: 0.65),
                            borderRadius: BorderRadius.circular(12),
                            border: Border.all(
                              color: AppColors.error.withValues(alpha: 0.28),
                            ),
                          ),
                          child: Row(
                            children: [
                              const Icon(
                                Icons.cloud_off_rounded,
                                size: 18,
                                color: AppColors.error,
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  ipoState.errorMessage!,
                                  style: const TextStyle(
                                    color: AppColors.error,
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

              // Main lazy IPO list / skeleton / empty state
              if (ipoState.isLoading && filteredList.isEmpty)
                const SliverPadding(
                  padding: EdgeInsets.symmetric(horizontal: 16),
                  sliver: SliverToBoxAdapter(child: DashboardSkeletonList()),
                )
              else if (filteredList.isEmpty)
                SliverPadding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  sliver: SliverToBoxAdapter(
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 24,
                        vertical: 34,
                      ),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Column(
                        children: [
                          Container(
                            width: 56,
                            height: 56,
                            decoration: const BoxDecoration(
                              color: AppColors.neutralLight,
                              shape: BoxShape.circle,
                            ),
                            child: const Icon(
                              Icons.event_note_outlined,
                              size: 28,
                              color: AppColors.textSecondary,
                            ),
                          ),
                          const SizedBox(height: 14),
                          Text(
                            'No ${ipoState.selectedLifecycle.label.toLowerCase()} ${ipoState.selectedIssueType == 'SME' ? 'SME' : 'mainboard'} IPOs',
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              fontWeight: FontWeight.w700,
                              fontSize: 15.5,
                              color: AppColors.textPrimary,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            ipoState.searchQuery.trim().isNotEmpty ||
                                    ipoState.selectedStatusFilter != 'ALL'
                                ? 'Try clearing your search or allotment filter.'
                                : 'Switch tabs or toggle between Mainboard and SME.',
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              fontSize: 13,
                              color: AppColors.textSecondary,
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
                              icon: const Icon(Icons.clear_all_rounded, size: 17),
                              label: const Text('Clear filters'),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                )
              else
                SliverPadding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  sliver: SliverList.separated(
                    itemCount: filteredList.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 12),
                    itemBuilder: (context, index) {
                      final ipo = filteredList[index];
                      return IpoCard(
                        ipo: ipo,
                        isMultiPanAllMode: isMultiPanAllMode,
                        totalPanCount: panState.pans.length,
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
                ),

              // Unscheduled IPOs section wrapped neatly
              if (ipoState.unscheduledIpos.isNotEmpty)
                SliverPadding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 0),
                  sliver: SliverToBoxAdapter(
                    child: Container(
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Theme(
                        data: Theme.of(context).copyWith(
                          dividerColor: Colors.transparent,
                        ),
                        child: ExpansionTile(
                          tilePadding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 2,
                          ),
                          leading: const Icon(
                            Icons.help_outline_rounded,
                            size: 20,
                            color: AppColors.textSecondary,
                          ),
                          title: Text(
                            'Dates unavailable (${ipoState.unscheduledIpos.length})',
                            style: const TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w600,
                              color: AppColors.textPrimary,
                            ),
                          ),
                          subtitle: const Text(
                            'IPOs without a complete bidding schedule',
                            style: TextStyle(
                              fontSize: 11.5,
                              color: AppColors.textSecondary,
                            ),
                          ),
                          children: ipoState.unscheduledIpos
                              .map(
                                (ipo) => ListTile(
                                  leading: CompanyAvatar(
                                    name: ipo.name,
                                    size: 34,
                                  ),
                                  title: Text(
                                    ipo.name,
                                    style: const TextStyle(
                                      fontSize: 13.5,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                  subtitle: const Text(
                                    'Dates unavailable',
                                    style: TextStyle(fontSize: 12),
                                  ),
                                  trailing: const Icon(
                                    Icons.chevron_right_rounded,
                                    color: AppColors.textSecondary,
                                  ),
                                  onTap: () => context.push('/ipo/${ipo.id}'),
                                ),
                              )
                              .toList(),
                        ),
                      ),
                    ),
                  ),
                ),

              const SliverToBoxAdapter(child: SizedBox(height: 92)),
            ],
          ),
        ),
      ),
    );
  }
}

class _PanFilterPill extends StatelessWidget {
  final String label;
  final bool selected;
  final VoidCallback onTap;

  const _PanFilterPill({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: selected ? AppColors.primary : AppColors.surface,
      borderRadius: BorderRadius.circular(20),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(20),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6.5),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(20),
            border: Border.all(
              color: selected ? AppColors.primary : AppColors.border,
            ),
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: 11.5,
              fontWeight: FontWeight.w600,
              color: selected ? Colors.white : AppColors.textPrimary,
              fontFeatures: tabularFigures,
            ),
          ),
        ),
      ),
    );
  }
}

class _ManagePansPill extends StatelessWidget {
  final VoidCallback onTap;

  const _ManagePansPill({required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.accent.withValues(alpha: 0.08),
      borderRadius: BorderRadius.circular(20),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(20),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6.5),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(20),
            border: Border.all(
              color: AppColors.accent.withValues(alpha: 0.25),
            ),
          ),
          child: const Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(Icons.add_rounded, size: 14, color: AppColors.accent),
              SizedBox(width: 3),
              Text(
                'Manage PANs',
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                  color: AppColors.accent,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
