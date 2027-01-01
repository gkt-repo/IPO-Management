import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:intl/intl.dart';
import '../../core/api/api_client.dart';
import '../../core/constants/app_colors.dart';
import '../../core/models/ipo_model.dart';
import '../../core/services/notification_service.dart';
import '../../core/utils/formatters.dart';
import '../../providers/account_session_provider.dart';
import '../../providers/ipo_provider.dart';
import '../../providers/refresh_job_provider.dart';
import '../../widgets/company_performance_card.dart';
import '../../widgets/status_badges.dart';

enum _DetailSection { details, application }

class IpoDetailScreen extends ConsumerStatefulWidget {
  final String ipoId;

  const IpoDetailScreen({super.key, required this.ipoId});

  @override
  ConsumerState<IpoDetailScreen> createState() => _IpoDetailScreenState();
}

class _IpoDetailScreenState extends ConsumerState<IpoDetailScreen> {
  final ApiClient _apiClient = ApiClient();
  bool _isLoading = true;
  IpoItemModel? _ipo;
  List<PanIpoCheckModel> _panChecks = [];
  AllotmentStatusEnum _currentStatus = AllotmentStatusEnum.notApplied;
  int? _allottedQuantity;
  int _appliedPanCount = 0;
  int _allottedPanCount = 0;
  DateTime? _lastCheckedAt;
  String? _diagnosticMessage;
  List<AllotmentHistoryItemModel> _history = [];
  String? _errorMessage;
  final Set<String> _togglingPanIds = {};
  _DetailSection _selectedSection = _DetailSection.details;
  late final PageController _pageController;
  int? _animatingToPage;
  bool _isNiiExpanded = false;
  bool _viewAllPans = false;

  @override
  void initState() {
    super.initState();
    _pageController = PageController(initialPage: _selectedSection.index);
    _loadDetails();
  }

  @override
  void dispose() {
    _pageController.dispose();
    super.dispose();
  }

  Future<void> _selectSection(_DetailSection section) async {
    if (_selectedSection != section) {
      setState(() => _selectedSection = section);
    }
    final targetIndex = section.index;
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

  Future<void> _loadDetails({bool silent = false}) async {
    final session = ref.read(accountSessionProvider);
    if (!silent || _ipo == null) {
      setState(() {
        _isLoading = true;
        _errorMessage = null;
      });
    } else if (_errorMessage != null) {
      setState(() => _errorMessage = null);
    }
    try {
      final res = await _apiClient.dio.get('/api/ipo/${widget.ipoId}');
      final ipoData = res.data['ipo'] as Map<String, dynamic>;
      final rawPanChecks = res.data['panChecks'] as List? ?? [];
      final checkData = res.data['currentCheck'] as Map<String, dynamic>?;
      final historyData = res.data['history'] as List? ?? [];

      if (!mounted ||
          !identical(ref.read(accountSessionProvider), session)) {
        return;
      }
      final parsedPanChecks = rawPanChecks
          .map((c) => PanIpoCheckModel.fromJson(c as Map<String, dynamic>))
          .toList();

      setState(() {
        _ipo = IpoItemModel.fromJson(ipoData);
        _panChecks = parsedPanChecks;
        _currentStatus = AllotmentStatusEnum.notApplied;
        _allottedQuantity = null;
        _lastCheckedAt = null;
        _diagnosticMessage = null;
        _appliedPanCount = (res.data['appliedPanCount'] as num?)?.toInt() ??
            parsedPanChecks.where((c) => c.hasApplied).length;
        _allottedPanCount = (res.data['allottedPanCount'] as num?)?.toInt() ??
            parsedPanChecks
                .where((c) => c.status == AllotmentStatusEnum.allotted)
                .length;

        if (checkData != null) {
          _currentStatus = parseAllotmentStatus(checkData['status'] as String?);
          _allottedQuantity = (checkData['allottedQuantity'] as num?)?.toInt();
          _lastCheckedAt = checkData['checkedAt'] != null
              ? DateTime.tryParse(checkData['checkedAt'] as String)
              : null;
          _diagnosticMessage = checkData['diagnosticMessage'] as String?;
        }
        _history = historyData
            .map(
              (h) =>
                  AllotmentHistoryItemModel.fromJson(h as Map<String, dynamic>),
            )
            .toList();
        _isLoading = false;
      });
    } catch (e) {
      if (!mounted ||
          !identical(ref.read(accountSessionProvider), session)) {
        return;
      }
      setState(() {
        _isLoading = false;
        if (_ipo == null) {
          _errorMessage = 'Failed to load IPO details';
        }
      });
    }
  }

  Future<void> _openOfficialVerificationUrl() async {
    final urlStr = _ipo?.officialVerificationUrl;
    if (urlStr == null || urlStr.isEmpty) return;

    if (mounted) {
      context.push(
        '/webview',
        extra: {
          'url': urlStr,
          'title': '${formatRegistrar(_ipo?.registrar)} Allotment Portal',
        },
      );
    }
  }

  Widget _buildHeroHeader(IpoItemModel ipo) {
    final palette = context.palette;
    final registrarName = formatRegistrar(ipo.registrar);
    final minInvestment =
        ipo.lotSize != null && ipo.effectiveIssuePrice != null
            ? ipo.lotSize! * ipo.effectiveIssuePrice!
            : null;
    final urgencyCue = formatUrgencyCue(ipo);

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                CompanyAvatar(name: ipo.name, size: 50),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        ipo.name,
                        style: TextStyle(
                          fontSize: 17.5,
                          fontWeight: FontWeight.w800,
                          color: palette.textPrimary,
                          letterSpacing: -0.3,
                          height: 1.25,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          BoardBadge(issueType: ipo.issueType),
                          LifecycleBadge(lifecycle: ipo.lifecycle),
                          if (urgencyCue != null)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 7,
                                vertical: 3,
                              ),
                              decoration: BoxDecoration(
                                color: ipo.lifecycle == IpoLifecycle.open
                                    ? palette.warningLight
                                    : palette.infoLight,
                                borderRadius: BorderRadius.circular(20),
                              ),
                              child: Text(
                                urgencyCue,
                                style: TextStyle(
                                  fontSize: 10.5,
                                  fontWeight: FontWeight.w700,
                                  color: ipo.lifecycle == IpoLifecycle.open
                                      ? palette.warning
                                      : palette.info,
                                ),
                              ),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: palette.surfaceSubtle,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: palette.borderSubtle),
              ),
              child: Row(
                children: [
                  Expanded(
                    flex: 3,
                    child: _HeaderStat(
                      label: 'Price Band',
                      value: ipo.priceBand ?? '—',
                    ),
                  ),
                  Expanded(
                    flex: 2,
                    child: _HeaderStat(
                      label: 'Lot Size',
                      value: ipo.lotSize != null ? '${ipo.lotSize} sh' : '—',
                    ),
                  ),
                  Expanded(
                    flex: 2,
                    child: _HeaderStat(
                      label: 'Min / Lot',
                      value: minInvestment != null
                          ? formatInr(minInvestment)
                          : '—',
                      alignEnd: true,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            Row(
              children: [
                Icon(
                  Icons.account_balance_outlined,
                  size: 14,
                  color: palette.textSecondary,
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    'Registrar: $registrarName',
                    style: TextStyle(
                      fontSize: 12,
                      color: palette.textSecondary,
                      fontWeight: FontWeight.w500,
                    ),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildStatusBanner({
    required AllotmentStatusEnum status,
    required int? allottedQuantity,
    required int appliedPanCount,
    required int allottedPanCount,
    required DateTime? lastCheckedAt,
    required String? diagnosticMessage,
    PanIpoCheckModel? filteredPanCheck,
    PanIpoCheckModel? dashboardPanCheck,
  }) {
    final palette = context.palette;
    final visuals = statusVisuals(status, palette: palette);
    final String title;
    final String sub;

    switch (status) {
      case AllotmentStatusEnum.allotted:
        final panSuffix =
            allottedPanCount > 1 ? ' across $allottedPanCount PANs' : '';
        title = allottedQuantity != null && allottedQuantity > 0
            ? '$allottedQuantity Shares Allotted$panSuffix!'
            : 'Allotment Confirmed$panSuffix';
        sub = 'Automated check verified against registrar records.';
      case AllotmentStatusEnum.notAllotted:
        title = 'No Shares Allotted';
        sub =
            'A conclusive check confirmed zero shares allotted for the applied PAN${appliedPanCount > 1 ? 's' : ''}.';
      case AllotmentStatusEnum.pending:
        title = 'Allotment Pending';
        sub = diagnosticMessage?.trim().isNotEmpty == true
            ? diagnosticMessage!
            : 'Allotment result is not confirmed yet. Verify it on the registrar portal.';
      case AllotmentStatusEnum.lookupFailed:
        title = 'Automated Lookup Inconclusive';
        sub = diagnosticMessage ??
            'A technical failure or anti-automation barrier prevented lookup. Never assumed non-allotted.';
      case AllotmentStatusEnum.notSupported:
        title = 'Registrar Not Supported';
        sub =
            'Automated check is not supported for this registrar. Please verify via the official registrar page below.';
      case AllotmentStatusEnum.notApplied:
        title = 'Not Applied';
        sub = filteredPanCheck != null
            ? '${filteredPanCheck.shortLabel} is not marked as applied for this IPO yet. Toggle it below to track allotment.'
            : 'No PAN is marked as applied for this IPO yet. Toggle any PAN below to track allotment.';
    }

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: visuals.bg.withValues(alpha: context.isDarkMode ? 0.9 : 0.72),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: visuals.border, width: 1.2),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: palette.surface,
              shape: BoxShape.circle,
            ),
            child: Icon(visuals.icon, size: 24, color: visuals.fg),
          ),
          const SizedBox(width: 13),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        title,
                        style: TextStyle(
                          fontSize: 15.5,
                          fontWeight: FontWeight.w800,
                          color: visuals.fg,
                          letterSpacing: -0.2,
                        ),
                      ),
                      if (filteredPanCheck == null &&
                          appliedPanCount > 0 &&
                          _panChecks.isNotEmpty)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 2.5,
                          ),
                          decoration: BoxDecoration(
                            color: palette.surface,
                            borderRadius: BorderRadius.circular(20),
                            border: Border.all(
                              color: visuals.border.withValues(alpha: 0.7),
                            ),
                          ),
                          child: Text(
                            'Applied ($appliedPanCount/${_panChecks.length})',
                            style: TextStyle(
                              fontSize: 10,
                              fontWeight: FontWeight.w700,
                              color: palette.textPrimary,
                              fontFeatures: tabularFigures,
                            ),
                          ),
                        ),
                      if (dashboardPanCheck != null && _panChecks.length > 1)
                        Material(
                          color: palette.surface,
                          borderRadius: BorderRadius.circular(20),
                          child: InkWell(
                            borderRadius: BorderRadius.circular(20),
                            onTap: () =>
                                setState(() => _viewAllPans = !_viewAllPans),
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 7,
                                vertical: 2.5,
                              ),
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(20),
                                border: Border.all(
                                  color: palette.primaryFg.withValues(
                                    alpha: 0.35,
                                  ),
                                ),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    filteredPanCheck != null
                                        ? '${filteredPanCheck.shortLabel} · Show all'
                                        : 'Filter: ${dashboardPanCheck.shortLabel}',
                                    style: TextStyle(
                                      fontSize: 10,
                                      fontWeight: FontWeight.w700,
                                      color: palette.primaryFg,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 4),
                Text(
                  sub,
                  style: TextStyle(
                    fontSize: 12.5,
                    color: palette.textPrimary,
                    height: 1.38,
                  ),
                ),
                if (lastCheckedAt != null) ...[
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Icon(
                        Icons.schedule_rounded,
                        size: 12,
                        color: palette.textSecondary,
                      ),
                      const SizedBox(width: 4),
                      Expanded(
                        child: Text(
                          'Checked ${DateFormat('dd MMM yyyy, hh:mm a').format(lastCheckedAt.toLocal())}',
                          style: TextStyle(
                            fontSize: 11,
                            color: palette.textSecondary,
                            fontWeight: FontWeight.w500,
                            fontFeatures: tabularFigures,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildTimelineCard(IpoItemModel ipo) {
    final palette = context.palette;
    final milestones = <({String label, DateTime? date})>[
      (label: 'Open', date: ipo.openDate),
      (label: 'Close', date: ipo.closeDate),
      (label: 'Allotment', date: ipo.allotmentDate),
      (label: 'Listing', date: ipo.listingDate),
    ];
    if (milestones.every((m) => m.date == null)) {
      return const SizedBox.shrink();
    }

    final now = DateTime.now();
    bool isReached(int index) {
      final d = milestones[index].date;
      if (d == null) return false;
      if (index == 0 && ipo.opensAt != null) {
        return !now.isBefore(ipo.opensAt!);
      }
      if (index == 1 && ipo.closesAt != null) {
        return !now.isBefore(ipo.closesAt!);
      }
      return !now.isBefore(d);
    }

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  Icons.timeline_rounded,
                  size: 18,
                  color: palette.primaryFg,
                ),
                const SizedBox(width: 8),
                Text(
                  'IPO Timeline',
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: palette.textPrimary,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: List.generate(milestones.length, (i) {
                final m = milestones[i];
                final done = isReached(i);
                final prevDone = i > 0 && isReached(i - 1);
                final nextDone =
                    i < milestones.length - 1 && isReached(i + 1);
                return Expanded(
                  child: Column(
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Container(
                              height: 2.5,
                              color: i == 0
                                  ? Colors.transparent
                                  : (prevDone && done
                                        ? AppColors.emerald
                                        : palette.border),
                            ),
                          ),
                          Container(
                            width: 18,
                            height: 18,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: done
                                  ? AppColors.emerald
                                  : palette.surface,
                              border: Border.all(
                                color: done
                                    ? AppColors.emerald
                                    : (m.date != null
                                          ? palette.accent
                                          : palette.borderStrong),
                                width: 2,
                              ),
                            ),
                            child: done
                                ? const Icon(
                                    Icons.check_rounded,
                                    size: 11,
                                    color: Colors.white,
                                  )
                                : null,
                          ),
                          Expanded(
                            child: Container(
                              height: 2.5,
                              color: i == milestones.length - 1
                                  ? Colors.transparent
                                  : (done && nextDone
                                        ? AppColors.emerald
                                        : palette.border),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 7),
                      Text(
                        m.label,
                        textAlign: TextAlign.center,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: done ? FontWeight.w700 : FontWeight.w600,
                          color: done
                              ? palette.textPrimary
                              : palette.textSecondary,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        m.date != null ? formatDateShort(m.date!) : 'TBA',
                        textAlign: TextAlign.center,
                        maxLines: 1,
                        style: TextStyle(
                          fontSize: 10.5,
                          color: m.date != null
                              ? palette.textSecondary
                              : palette.textTertiary,
                          fontFeatures: tabularFigures,
                        ),
                      ),
                    ],
                  ),
                );
              }),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildRetailSpotlight(SubscriptionCategoryModel cat) {
    final palette = context.palette;
    final isDark = context.isDarkMode;
    final isSubscribed = cat.times >= 1;
    final accent = isSubscribed
        ? (isDark ? palette.success : AppColors.emerald)
        : palette.accent;
    final valueColor = isSubscribed ? palette.success : palette.accent;
    final bg = isSubscribed
        ? palette.successLight
        : (isDark ? palette.mainboardBg : const Color(0xFFDBEAFE));
    final trackBg = accent.withValues(alpha: isDark ? 0.22 : 0.16);
    final barFraction = cat.times.isFinite ? cat.times.clamp(0.0, 1.0) : 0.0;
    final hasShareCounts =
        cat.sharesBid != null &&
        cat.sharesOffered != null &&
        cat.sharesOffered! > 0;

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(13),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: accent.withValues(alpha: isDark ? 0.5 : 0.55),
          width: 1.3,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(5),
                decoration: BoxDecoration(
                  color: accent,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: const Icon(
                  Icons.person_rounded,
                  size: 14,
                  color: Colors.white,
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  cat.label,
                  style: TextStyle(
                    fontSize: 14.5,
                    fontWeight: FontWeight.w800,
                    color: palette.textPrimary,
                    letterSpacing: -0.1,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Text(
                formatSubscriptionTimes(cat.times),
                style: TextStyle(
                  fontSize: 21,
                  fontWeight: FontWeight.w800,
                  color: valueColor,
                  letterSpacing: -0.4,
                  fontFeatures: tabularFigures,
                ),
              ),
            ],
          ),
          const SizedBox(height: 9),
          ClipRRect(
            borderRadius: BorderRadius.circular(6),
            child: LinearProgressIndicator(
              value: barFraction,
              minHeight: 8,
              backgroundColor: trackBg,
              valueColor: AlwaysStoppedAnimation<Color>(accent),
            ),
          ),
          if (hasShareCounts) ...[
            const SizedBox(height: 6),
            Text(
              '${formatShareCount(cat.sharesBid!)} / ${formatShareCount(cat.sharesOffered!)} shares',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w600,
                color: palette.textSecondary,
                fontFeatures: tabularFigures,
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildDullCategoryRow(
    SubscriptionCategoryModel cat, {
    bool isSubCategory = false,
    bool showExpandChevron = false,
    bool overrideTimesMissing = false,
    VoidCallback? onTap,
  }) {
    final palette = context.palette;
    final isDark = context.isDarkMode;
    final barFraction = !overrideTimesMissing && cat.times.isFinite
        ? cat.times.clamp(0.0, 1.0)
        : 0.0;
    final barColor = palette.textTertiary.withValues(
      alpha: isSubCategory ? (isDark ? 0.38 : 0.5) : (isDark ? 0.5 : 0.65),
    );
    final trackColor = isSubCategory ? palette.borderSubtle : palette.surfaceSubtle;
    final hasShareCounts =
        !overrideTimesMissing &&
        cat.sharesBid != null &&
        cat.sharesOffered != null &&
        cat.sharesOffered! > 0;
    final valueText = overrideTimesMissing
        ? 'Tap for split'
        : formatSubscriptionTimes(cat.times);

    final content = Padding(
      padding: EdgeInsets.symmetric(
        horizontal: isSubCategory ? 0 : 6,
        vertical: isSubCategory ? 5 : 7,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Flexible(
                      child: Text(
                        cat.label,
                        style: TextStyle(
                          fontSize: isSubCategory ? 11.8 : 12.8,
                          fontWeight:
                              isSubCategory ? FontWeight.w500 : FontWeight.w600,
                          color: isSubCategory
                              ? palette.textTertiary
                              : palette.textSecondary,
                        ),
                      ),
                    ),
                    if (showExpandChevron) ...[
                      const SizedBox(width: 4),
                      AnimatedRotation(
                        turns: _isNiiExpanded ? 0.5 : 0.0,
                        duration: const Duration(milliseconds: 200),
                        curve: Curves.easeOutCubic,
                        child: Icon(
                          Icons.expand_more_rounded,
                          size: 18,
                          color: palette.textTertiary,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Text(
                valueText,
                style: TextStyle(
                  fontSize: overrideTimesMissing
                      ? 11.5
                      : (isSubCategory ? 12 : 13),
                  fontWeight: FontWeight.w600,
                  color: isSubCategory || overrideTimesMissing
                      ? palette.textTertiary
                      : palette.textSecondary,
                  fontFeatures: tabularFigures,
                ),
              ),
            ],
          ),
          if (!overrideTimesMissing) ...[
            const SizedBox(height: 5),
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: LinearProgressIndicator(
                value: barFraction,
                minHeight: isSubCategory ? 3.5 : 4,
                backgroundColor: trackColor,
                valueColor: AlwaysStoppedAnimation<Color>(barColor),
              ),
            ),
          ],
          if (hasShareCounts) ...[
            const SizedBox(height: 3),
            Text(
              '${formatShareCount(cat.sharesBid!)} / ${formatShareCount(cat.sharesOffered!)} shares',
              style: TextStyle(
                fontSize: 10,
                color: palette.textTertiary,
                fontFeatures: tabularFigures,
              ),
            ),
          ],
        ],
      ),
    );

    if (onTap == null) return content;

    return Semantics(
      button: true,
      expanded: _isNiiExpanded,
      label: 'NII subscription breakdown',
      child: Material(
        color: Colors.transparent,
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: onTap,
          child: content,
        ),
      ),
    );
  }

  Widget _buildSubscriptionCard(IpoItemModel ipo) {
    final sub = ipo.subscription;
    if (sub == null || sub.categories.isEmpty) {
      return const SizedBox.shrink();
    }
    final palette = context.palette;
    final visible = sub.categories.where((c) => c.key != 'TOTAL').toList();

    SubscriptionCategoryModel? retailCategory;
    SubscriptionCategoryModel? niiCategory;
    final niiSubCategories = <SubscriptionCategoryModel>[];
    final otherRows = <SubscriptionCategoryModel>[];

    for (final cat in visible) {
      if (cat.key == 'RETAIL') {
        retailCategory ??= cat;
      } else if (cat.key == 'NII') {
        niiCategory ??= cat;
      } else if (cat.key == 'BNII' || cat.key == 'SNII') {
        niiSubCategories.add(cat);
      } else {
        otherRows.add(cat);
      }
    }

    // If bNII/sNII exist without a combined NII row, synthesize a combined
    // header row when mathematically exact (single sub-category or share counts).
    bool syntheticNiiTimesMissing = false;
    if (niiCategory == null && niiSubCategories.isNotEmpty) {
      if (niiSubCategories.length == 1) {
        final only = niiSubCategories.first;
        niiCategory = SubscriptionCategoryModel(
          key: 'NII',
          label: 'NII',
          times: only.times,
          sharesOffered: only.sharesOffered,
          sharesBid: only.sharesBid,
        );
      } else {
        final allHaveShares = niiSubCategories.every(
          (c) =>
              c.sharesOffered != null &&
              c.sharesOffered! > 0 &&
              c.sharesBid != null,
        );
        if (allHaveShares) {
          final totalOffered = niiSubCategories.fold<double>(
            0,
            (sum, c) => sum + c.sharesOffered!,
          );
          final totalBid = niiSubCategories.fold<double>(
            0,
            (sum, c) => sum + c.sharesBid!,
          );
          niiCategory = SubscriptionCategoryModel(
            key: 'NII',
            label: 'NII',
            times: totalOffered > 0 ? totalBid / totalOffered : 0,
            sharesOffered: totalOffered,
            sharesBid: totalBid,
          );
        } else {
          syntheticNiiTimesMissing = true;
          niiCategory = SubscriptionCategoryModel(
            key: 'NII',
            label: 'NII',
            times: 0,
          );
        }
      }
    }

    final qibRows = otherRows.where((c) => c.key == 'QIB').toList();
    final trailingOtherRows = otherRows.where((c) => c.key != 'QIB').toList();
    final total = sub.effectiveTotalTimes;
    final timestamp = sub.updatedAt ?? sub.checkedAt;
    final sourceLabel = switch (sub.source.toUpperCase()) {
      'NSE' => 'NSE (BSE+NSE)',
      'IPOGURU' => 'IPO Guru',
      'IPOS_MARKETS' => 'ipos.markets',
      'GROWW' => 'Groww',
      _ => sub.source,
    };

    return Card(
      margin: const EdgeInsets.only(top: 14),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(
                  Icons.bar_chart_rounded,
                  size: 19,
                  color: palette.primaryFg,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Subscription Status',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: palette.textPrimary,
                    ),
                  ),
                ),
                if (sub.isFinal) ...[
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 7,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: palette.neutralLight,
                      borderRadius: BorderRadius.circular(20),
                      border: Border.all(color: palette.border),
                    ),
                    child: Text(
                      'Final',
                      style: TextStyle(
                        fontSize: 10.5,
                        fontWeight: FontWeight.w700,
                        color: palette.textSecondary,
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                ],
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: palette.surfaceSubtle,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: palette.borderSubtle),
                  ),
                  child: Text(
                    sourceLabel,
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w600,
                      color: palette.textSecondary,
                    ),
                  ),
                ),
              ],
            ),
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 12),
              child: Divider(height: 1),
            ),
            if (retailCategory != null) _buildRetailSpotlight(retailCategory),
            ...qibRows.map(_buildDullCategoryRow),
            if (niiCategory != null) ...[
              _buildDullCategoryRow(
                niiCategory,
                showExpandChevron: niiSubCategories.isNotEmpty,
                overrideTimesMissing: syntheticNiiTimesMissing,
                onTap: niiSubCategories.isNotEmpty
                    ? () => setState(() => _isNiiExpanded = !_isNiiExpanded)
                    : null,
              ),
              if (niiSubCategories.isNotEmpty)
                AnimatedSize(
                  duration: const Duration(milliseconds: 200),
                  curve: Curves.easeOutCubic,
                  alignment: Alignment.topCenter,
                  child: _isNiiExpanded
                      ? Container(
                          margin: const EdgeInsets.fromLTRB(12, 2, 6, 8),
                          padding: const EdgeInsets.fromLTRB(12, 6, 10, 6),
                          decoration: BoxDecoration(
                            color: palette.surfaceSubtle.withValues(
                              alpha: context.isDarkMode ? 0.65 : 0.85,
                            ),
                            borderRadius: BorderRadius.circular(10),
                            border: Border.all(color: palette.borderSubtle),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: niiSubCategories
                                .map(
                                  (subCat) => _buildDullCategoryRow(
                                    subCat,
                                    isSubCategory: true,
                                  ),
                                )
                                .toList(),
                          ),
                        )
                      : const SizedBox(width: double.infinity),
                ),
            ],
            ...trailingOtherRows.map(_buildDullCategoryRow),
            if (total != null) ...[
              const SizedBox(height: 6),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 12,
                  vertical: 9,
                ),
                decoration: BoxDecoration(
                  color: palette.surfaceSubtle,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: palette.borderSubtle),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Text(
                        'Total Subscription',
                        style: TextStyle(
                          fontSize: 12.8,
                          fontWeight: FontWeight.w600,
                          color: palette.textSecondary,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      formatSubscriptionTimes(total),
                      style: TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w700,
                        color: palette.textSecondary,
                        fontFeatures: tabularFigures,
                      ),
                    ),
                  ],
                ),
              ),
            ],
            if (timestamp != null) ...[
              const SizedBox(height: 8),
              Text(
                '${sub.isFinal ? 'Final snapshot • ' : 'Updated '}${DateFormat('dd MMM yyyy, hh:mm a').format(inIndia(timestamp))} IST',
                style: TextStyle(
                  fontSize: 11,
                  color: palette.textTertiary,
                  fontFeatures: tabularFigures,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildPanApplicationsCard({String? highlightedPanId}) {
    final palette = context.palette;
    return Card(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(
          color: _appliedPanCount > 0
              ? palette.primaryFg.withValues(alpha: 0.45)
              : palette.border,
          width: _appliedPanCount > 0 ? 1.3 : 1,
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(
                  Icons.credit_card_outlined,
                  size: 18,
                  color: palette.primaryFg,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Track by PAN ($_appliedPanCount/${_panChecks.length})',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: palette.textPrimary,
                      fontFeatures: tabularFigures,
                    ),
                  ),
                ),
                TextButton.icon(
                  onPressed: () async {
                    await context.push('/pan-settings');
                    if (mounted) _loadDetails();
                  },
                  icon: const Icon(Icons.tune_rounded, size: 15),
                  label: const Text('Manage PANs'),
                ),
              ],
            ),
            const Divider(height: 14),
            if (_panChecks.isEmpty) ...[
              const SizedBox(height: 6),
              Text(
                'No PAN cards added yet. Add one or more PANs to mark this IPO as applied.',
                style: TextStyle(fontSize: 13, color: palette.textSecondary),
              ),
              const SizedBox(height: 12),
              ElevatedButton.icon(
                onPressed: () async {
                  await context.push('/pan-settings');
                  if (mounted) _loadDetails();
                },
                icon: const Icon(Icons.add_card_rounded, size: 18),
                label: const Text('Add PAN Card'),
              ),
            ] else
              ..._panChecks.map((check) {
                final isAllotted = check.status == AllotmentStatusEnum.allotted;
                final isToggling = _togglingPanIds.contains(check.panId);
                final visuals = statusVisuals(check.status, palette: palette);
                final statusText = isAllotted &&
                        check.allottedQuantity != null &&
                        check.allottedQuantity! > 0
                    ? '${check.allottedQuantity} Shares Allotted'
                    : allotmentStatusLabel(check.status);

                return Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 10,
                    ),
                    decoration: BoxDecoration(
                      color: isAllotted
                          ? palette.successLight.withValues(
                              alpha: context.isDarkMode ? 0.75 : 0.4,
                            )
                          : check.hasApplied
                          ? palette.primaryFg.withValues(
                              alpha: context.isDarkMode ? 0.08 : 0.03,
                            )
                          : palette.surfaceSubtle,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: isAllotted
                            ? palette.success.withValues(alpha: 0.35)
                            : check.panId == highlightedPanId
                            ? palette.primaryFg.withValues(alpha: 0.45)
                            : palette.border,
                      ),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  Flexible(
                                    child: Text(
                                      check.displayName,
                                      style: TextStyle(
                                        fontWeight: FontWeight.w700,
                                        fontSize: 13.5,
                                        color: palette.textPrimary,
                                        fontFeatures: tabularFigures,
                                      ),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  if (isAllotted) ...[
                                    const SizedBox(width: 6),
                                    Tooltip(
                                      message:
                                          'Confirmed allotment cannot be unmarked',
                                      child: Icon(
                                        Icons.lock_rounded,
                                        size: 13,
                                        color: palette.success,
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                              const SizedBox(height: 5),
                              Wrap(
                                spacing: 8,
                                runSpacing: 4,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 7,
                                      vertical: 2.5,
                                    ),
                                    decoration: BoxDecoration(
                                      color: visuals.bg,
                                      borderRadius: BorderRadius.circular(6),
                                    ),
                                    child: Text(
                                      statusText.toUpperCase(),
                                      style: TextStyle(
                                        fontSize: 10,
                                        fontWeight: FontWeight.w800,
                                        color: visuals.fg,
                                        fontFeatures: tabularFigures,
                                      ),
                                    ),
                                  ),
                                  if (check.lastCheckedAt != null)
                                    Text(
                                      DateFormat(
                                        'dd MMM, hh:mm a',
                                      ).format(check.lastCheckedAt!.toLocal()),
                                      style: TextStyle(
                                        fontSize: 11,
                                        color: palette.textSecondary,
                                        fontFeatures: tabularFigures,
                                      ),
                                    ),
                                ],
                              ),
                              if (check.diagnosticMessage != null &&
                                  (check.status ==
                                          AllotmentStatusEnum.lookupFailed ||
                                      check.status ==
                                          AllotmentStatusEnum.pending)) ...[
                                const SizedBox(height: 4),
                                Text(
                                  check.diagnosticMessage!,
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: check.status ==
                                            AllotmentStatusEnum.lookupFailed
                                        ? palette.error
                                        : palette.textSecondary,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                        const SizedBox(width: 8),
                        if (isToggling)
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 14),
                            child: SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: palette.primaryFg,
                              ),
                            ),
                          )
                        else
                          Switch(
                            value: check.hasApplied,
                            activeThumbColor: palette.primaryFg,
                            onChanged: isAllotted
                                ? null
                                : (_) async {
                                    setState(
                                      () => _togglingPanIds.add(check.panId),
                                    );
                                    final wasApplied = check.hasApplied;
                                    final ok = await ref
                                        .read(ipoListProvider.notifier)
                                        .toggleApplied(
                                          widget.ipoId,
                                          panId: check.panId,
                                        );
                                    if (!mounted) return;
                                    setState(
                                      () => _togglingPanIds.remove(check.panId),
                                    );
                                    if (ok && !wasApplied) {
                                      unawaited(
                                        NotificationService.instance
                                            .requestPermissionAndSync(),
                                      );
                                    }
                                    if (!ok) {
                                      ScaffoldMessenger.of(context)
                                          .showSnackBar(
                                        const SnackBar(
                                          content: Text(
                                            'Could not update application status. Please try again.',
                                          ),
                                          backgroundColor: AppColors.error,
                                        ),
                                      );
                                    }
                                    await _loadDetails(silent: true);
                                  },
                          ),
                      ],
                    ),
                  ),
                );
              }),
          ],
        ),
      ),
    );
  }

  Widget _buildDetailRow(String label, String value, {Color? valueColor}) {
    final palette = context.palette;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 7.5),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            label,
            style: TextStyle(
              fontSize: 13,
              color: palette.textSecondary,
            ),
          ),
          const SizedBox(width: 12),
          Flexible(
            child: Text(
              value,
              textAlign: TextAlign.end,
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: valueColor ?? palette.textPrimary,
                fontFeatures: tabularFigures,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildAllotmentProfitDetailCard({
    required AllotmentStatusEnum status,
    required int? allottedQuantity,
    required bool isFilteredToSinglePan,
  }) {
    if (_ipo == null ||
        status != AllotmentStatusEnum.allotted ||
        allottedQuantity == null ||
        allottedQuantity <= 0) {
      return const SizedBox.shrink();
    }
    final palette = context.palette;
    final shares = allottedQuantity;
    final issuePrice = _ipo!.effectiveIssuePrice;
    final listingPrice = _ipo!.effectiveListingPrice;
    final cmp = _ipo!.currentPrice;
    final gainPerShare = _ipo!.gainPerShare;
    final gainPct = _ipo!.gainPercentage;
    final profit = gainPerShare != null ? gainPerShare * shares : null;
    final invested = issuePrice != null ? issuePrice * shares : null;
    final listingValue = listingPrice != null ? listingPrice * shares : null;
    final cmpValue = cmp != null ? cmp * shares : null;
    final cmpProfit =
        (cmp != null && issuePrice != null) ? (cmp - issuePrice) * shares : null;
    final cmpPct = (cmp != null && issuePrice != null && issuePrice > 0)
        ? ((cmp - issuePrice) / issuePrice) * 100.0
        : null;

    final hasListingProfit = profit != null;
    final isProfit = (profit ?? 0) >= 0;
    final profitColor = isProfit ? palette.success : palette.error;
    final accentColor = hasListingProfit ? profitColor : palette.primaryFg;
    final allottedPans = _panChecks
        .where((c) => c.status == AllotmentStatusEnum.allotted)
        .toList();

    return Card(
      margin: const EdgeInsets.only(top: 14),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: accentColor.withValues(alpha: 0.32)),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  !hasListingProfit
                      ? Icons.schedule_rounded
                      : isProfit
                      ? Icons.trending_up_rounded
                      : Icons.trending_down_rounded,
                  color: accentColor,
                  size: 20,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Allotment Profit Calculation',
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 15,
                      color: palette.textPrimary,
                    ),
                  ),
                ),
                if (gainPct != null)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 4,
                    ),
                    decoration: BoxDecoration(
                      color: profitColor.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      '${isProfit ? '+' : ''}${gainPct.toStringAsFixed(1)}%',
                      style: TextStyle(
                        color: profitColor,
                        fontWeight: FontWeight.w800,
                        fontSize: 12,
                        fontFeatures: tabularFigures,
                      ),
                    ),
                  ),
              ],
            ),
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 12),
              child: Divider(height: 1),
            ),
            if (profit != null) ...[
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: profitColor.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: profitColor.withValues(alpha: 0.22),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'LISTING DAY PROFIT',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w700,
                        color: palette.textSecondary,
                        letterSpacing: 0.6,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      formatSignedInr(profit),
                      style: TextStyle(
                        fontSize: 26,
                        fontWeight: FontWeight.w800,
                        color: profitColor,
                        letterSpacing: -0.5,
                        fontFeatures: tabularFigures,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '$shares shares × ${formatInr(gainPerShare?.abs() ?? 0)} ${isProfit ? 'gain' : 'loss'} per share',
                      style: TextStyle(
                        fontSize: 12,
                        color: palette.textSecondary,
                        fontFeatures: tabularFigures,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 10),
            ],
            _buildDetailRow('Total Shares Allotted', '$shares Shares'),
            if (!isFilteredToSinglePan && allottedPans.length > 1)
              ...allottedPans.map(
                (p) => _buildDetailRow(
                  '  • ${p.shortLabel}',
                  '${p.allottedQuantity ?? 0} Shares',
                ),
              ),
            _buildDetailRow(
              'Issued Price',
              issuePrice != null ? formatInr(issuePrice) : 'N/A',
            ),
            _buildDetailRow(
              'Listed Price',
              listingPrice != null
                  ? formatInr(listingPrice)
                  : 'Awaiting Listing',
              valueColor: listingPrice == null ? palette.warning : null,
            ),
            if (invested != null)
              _buildDetailRow('Total Invested Amount', formatInr(invested)),
            if (listingValue != null)
              _buildDetailRow('Listing Day Value', formatInr(listingValue)),
            if (cmp != null) ...[
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 6),
                child: Divider(height: 1),
              ),
              _buildDetailRow(
                'Current Market Price (CMP)',
                formatInr(cmp, decimals: 2),
              ),
              if (cmpValue != null)
                _buildDetailRow('Current Holding Value', formatInr(cmpValue)),
              if (cmpProfit != null)
                _buildDetailRow(
                  'Current P&L vs Issue',
                  '${formatSignedInr(cmpProfit)}${cmpPct != null ? ' (${cmpProfit >= 0 ? '+' : ''}${cmpPct.toStringAsFixed(1)}%)' : ''}',
                  valueColor:
                      cmpProfit >= 0 ? palette.success : palette.error,
                ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildIssueDetailsCard(IpoItemModel ipo) {
    final palette = context.palette;
    final registrarName = formatRegistrar(ipo.registrar);

    return Card(
      margin: const EdgeInsets.only(top: 14),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'Issue Details',
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: palette.textPrimary,
              ),
            ),
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 10),
              child: Divider(height: 1),
            ),
            _buildDetailRow('Issue Type', ipo.issueType),
            if (ipo.issueSize != null)
              _buildDetailRow('Issue Size', formatIssueSize(ipo.issueSize!)),
            if (ipo.priceBand != null)
              _buildDetailRow('Price Band', ipo.priceBand!),
            if (ipo.effectiveIssuePrice != null)
              _buildDetailRow(
                'Issued Price',
                formatInr(ipo.effectiveIssuePrice!),
              ),
            if (ipo.effectiveListingPrice != null)
              _buildDetailRow(
                'Listed Price',
                formatInr(ipo.effectiveListingPrice!),
              ),
            if (ipo.lotSize != null)
              _buildDetailRow('Lot Size', '${ipo.lotSize} Shares'),
            if (ipo.openDate != null)
              _buildDetailRow('Issue Open', formatDateFull(ipo.openDate!)),
            if (ipo.closeDate != null)
              _buildDetailRow('Issue Close', formatDateFull(ipo.closeDate!)),
            if (ipo.allotmentDate != null)
              _buildDetailRow(
                'Basis of Allotment',
                formatDateFull(ipo.allotmentDate!),
              ),
            if (ipo.listingDate != null)
              _buildDetailRow('Listing Date', formatDateFull(ipo.listingDate!)),
            _buildDetailRow('Registrar', registrarName),
          ],
        ),
      ),
    );
  }

  Widget _buildRegistrarVerificationCard(String registrarName) {
    final palette = context.palette;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(7),
                  decoration: BoxDecoration(
                    color: palette.infoLight,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Icon(
                    Icons.verified_user_outlined,
                    color: palette.accent,
                    size: 20,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Official Registrar Verification',
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 15,
                      color: palette.textPrimary,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              'PEEK is an automated aggregator, not the final authority. Open the official registrar allotment portal to verify independently with your PANs.',
              style: TextStyle(
                fontSize: 12.5,
                color: palette.textSecondary,
                height: 1.4,
              ),
            ),
            const SizedBox(height: 14),
            ElevatedButton.icon(
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.accent,
              ),
              onPressed: _ipo?.officialVerificationUrl.isNotEmpty == true
                  ? _openOfficialVerificationUrl
                  : null,
              icon: const Icon(Icons.open_in_new_rounded, size: 18),
              label: Text('Verify on $registrarName Portal'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildHistoryCard(
    bool isRefreshing,
    List<AllotmentHistoryItemModel> history,
  ) {
    final palette = context.palette;

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Allotment Check History',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: palette.textPrimary,
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'Refresh allotment checks',
                  icon: isRefreshing
                      ? SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: palette.primaryFg,
                          ),
                        )
                      : Icon(
                          Icons.refresh_rounded,
                          size: 20,
                          color: palette.primaryFg,
                        ),
                  onPressed: () {
                    if (isRefreshing) {
                      _loadDetails(silent: true);
                    } else {
                      ref
                          .read(refreshJobProvider.notifier)
                          .triggerManualRefresh();
                    }
                  },
                ),
              ],
            ),
            const Divider(height: 12),
            if (history.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 14),
                child: Text(
                  'No previous check logs for this IPO.',
                  style: TextStyle(fontSize: 13, color: palette.textSecondary),
                ),
              )
            else
              ListView.separated(
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                itemCount: history.length,
                separatorBuilder: (_, _) => const Divider(height: 16),
                itemBuilder: (context, idx) {
                  final item = history[idx];
                  final visuals = statusVisuals(item.status, palette: palette);
                  final diag = item.diagnosticMessage != null
                      ? ' • ${item.diagnosticMessage}'
                      : '';
                  final panTag = item.panDisplayName;
                  return Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Padding(
                        padding: const EdgeInsets.only(top: 4),
                        child: Container(
                          width: 10,
                          height: 10,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: visuals.fg,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    '${allotmentStatusLabel(item.status)}${panTag != null ? ' • $panTag' : ''}',
                                    style: TextStyle(
                                      fontWeight: FontWeight.w700,
                                      fontSize: 13,
                                      color: palette.textPrimary,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Text(
                                  DateFormat(
                                    'dd MMM, hh:mm a',
                                  ).format(item.timestamp.toLocal()),
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: palette.textSecondary,
                                    fontFeatures: tabularFigures,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 3),
                            Text(
                              'Source: ${item.source}$diag',
                              style: TextStyle(
                                fontSize: 12,
                                color: palette.textSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  );
                },
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildSectionSwitcher({
    required int appliedPanCount,
    required AllotmentStatusEnum status,
  }) {
    final palette = context.palette;
    final hasDot = appliedPanCount > 0;
    final dotColor = status == AllotmentStatusEnum.allotted
        ? palette.success
        : palette.primaryFg;

    Widget buildTab({
      required _DetailSection section,
      required IconData icon,
      required String label,
      bool showStatusDot = false,
    }) {
      final selected = _selectedSection == section;
      final fg = selected ? palette.primaryFg : palette.textSecondary;
      return Expanded(
        child: Semantics(
          selected: selected,
          button: true,
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => _selectSection(section),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              padding: const EdgeInsets.symmetric(vertical: 9, horizontal: 8),
              decoration: BoxDecoration(
                color: selected ? palette.surface : Colors.transparent,
                borderRadius: BorderRadius.circular(9),
                border: selected
                    ? Border.all(
                        color: context.isDarkMode
                            ? palette.borderStrong
                            : AppColors.primary.withValues(alpha: 0.14),
                      )
                    : null,
                boxShadow: selected
                    ? [
                        BoxShadow(
                          color: Colors.black.withValues(
                            alpha: context.isDarkMode ? 0.25 : 0.08,
                          ),
                          blurRadius: 5,
                          offset: const Offset(0, 1.5),
                        ),
                      ]
                    : null,
              ),
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(icon, size: 15, color: fg),
                    const SizedBox(width: 6),
                    Text(
                      label,
                      maxLines: 1,
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight:
                            selected ? FontWeight.w700 : FontWeight.w600,
                        color: fg,
                      ),
                    ),
                    if (showStatusDot) ...[
                      const SizedBox(width: 5),
                      Container(
                        width: 6.5,
                        height: 6.5,
                        decoration: BoxDecoration(
                          color: dotColor,
                          shape: BoxShape.circle,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    }

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
      child: Container(
        padding: const EdgeInsets.all(3),
        decoration: BoxDecoration(
          color: palette.segmentedTrack,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Row(
          children: [
            buildTab(
              section: _DetailSection.details,
              icon: Icons.article_outlined,
              label: 'IPO Details',
            ),
            buildTab(
              section: _DetailSection.application,
              icon: Icons.assignment_turned_in_outlined,
              label: 'Application & Status',
              showStatusDot: hasDot,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildIpoDetailsSection(BuildContext context) {
    final palette = context.palette;
    return RefreshIndicator(
      color: palette.primaryFg,
      onRefresh: () => _loadDetails(silent: true),
      child: SingleChildScrollView(
        key: const PageStorageKey('ipo-detail-details'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 6, 16, 28),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_ipo != null) ...[
              _buildHeroHeader(_ipo!),
              const SizedBox(height: 14),
              _buildTimelineCard(_ipo!),
              _buildSubscriptionCard(_ipo!),
              if (_ipo!.financials != null &&
                  _ipo!.financials!.years.isNotEmpty)
                CompanyPerformanceCard(financials: _ipo!.financials!),
              _buildIssueDetailsCard(_ipo!),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildApplicationSection(
    BuildContext context,
    String registrarName,
    bool isRefreshing, {
    required AllotmentStatusEnum status,
    required int? allottedQuantity,
    required int appliedPanCount,
    required int allottedPanCount,
    required DateTime? lastCheckedAt,
    required String? diagnosticMessage,
    required List<AllotmentHistoryItemModel> history,
    PanIpoCheckModel? filteredPanCheck,
    PanIpoCheckModel? dashboardPanCheck,
  }) {
    final palette = context.palette;
    return RefreshIndicator(
      color: palette.primaryFg,
      onRefresh: () => _loadDetails(silent: true),
      child: SingleChildScrollView(
        key: const PageStorageKey('ipo-detail-application'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 6, 16, 28),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _buildStatusBanner(
              status: status,
              allottedQuantity: allottedQuantity,
              appliedPanCount: appliedPanCount,
              allottedPanCount: allottedPanCount,
              lastCheckedAt: lastCheckedAt,
              diagnosticMessage: diagnosticMessage,
              filteredPanCheck: filteredPanCheck,
              dashboardPanCheck: dashboardPanCheck,
            ),
            _buildAllotmentProfitDetailCard(
              status: status,
              allottedQuantity: allottedQuantity,
              isFilteredToSinglePan: filteredPanCheck != null,
            ),
            const SizedBox(height: 14),
            _buildPanApplicationsCard(
              highlightedPanId: filteredPanCheck?.panId,
            ),
            const SizedBox(height: 14),
            _buildRegistrarVerificationCard(registrarName),
            const SizedBox(height: 14),
            _buildHistoryCard(isRefreshing, history),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    ref.listen(refreshJobProvider, (previous, next) {
      if (previous?.isRefreshing == true && !next.isRefreshing && mounted) {
        _loadDetails(silent: true);
      }
    });
    ref.listen(ipoListProvider.select((s) => s.selectedPanId), (
      previous,
      next,
    ) {
      if (previous != next && _viewAllPans && mounted) {
        setState(() => _viewAllPans = false);
      }
    });

    final dashboardSelectedPanId = ref.watch(
      ipoListProvider.select((s) => s.selectedPanId),
    );
    final dashboardPanCheck = dashboardSelectedPanId != null
        ? _panChecks.where((c) => c.panId == dashboardSelectedPanId).firstOrNull
        : null;
    final filteredPanCheck = !_viewAllPans ? dashboardPanCheck : null;
    final effectiveStatus = filteredPanCheck?.status ?? _currentStatus;
    final effectiveAllottedQuantity = filteredPanCheck != null
        ? filteredPanCheck.allottedQuantity
        : _allottedQuantity;
    final effectiveLastCheckedAt = filteredPanCheck != null
        ? filteredPanCheck.lastCheckedAt
        : _lastCheckedAt;
    final effectiveDiagnosticMessage = filteredPanCheck != null
        ? filteredPanCheck.diagnosticMessage
        : _diagnosticMessage;
    final effectiveAppliedPanCount = filteredPanCheck != null
        ? (filteredPanCheck.hasApplied ? 1 : 0)
        : _appliedPanCount;
    final effectiveAllottedPanCount = filteredPanCheck != null
        ? (filteredPanCheck.status == AllotmentStatusEnum.allotted ? 1 : 0)
        : _allottedPanCount;
    final effectiveHistory = filteredPanCheck != null
        ? _history.where((h) => h.savedPanId == filteredPanCheck.panId).toList()
        : _history;

    final registrarName = formatRegistrar(_ipo?.registrar);
    final isRefreshing = ref.watch(refreshJobProvider).isRefreshing;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, result) {
        if (didPop) return;
        if (context.canPop()) {
          context.pop();
        } else {
          context.go('/dashboard');
        }
      },
      child: Scaffold(
        backgroundColor: palette.background,
        appBar: AppBar(
          title: Text(
            _ipo?.name ?? 'IPO Details',
            overflow: TextOverflow.ellipsis,
          ),
          leading: IconButton(
            icon: const Icon(Icons.arrow_back_rounded),
            onPressed: () {
              if (context.canPop()) {
                context.pop();
              } else {
                context.go('/dashboard');
              }
            },
          ),
        ),
        body: _isLoading
            ? const Center(child: CircularProgressIndicator())
            : _errorMessage != null
            ? Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: palette.errorLight,
                          shape: BoxShape.circle,
                        ),
                        child: Icon(
                          Icons.cloud_off_rounded,
                          size: 30,
                          color: palette.error,
                        ),
                      ),
                      const SizedBox(height: 14),
                      Text(
                        _errorMessage!,
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          color: palette.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 12),
                      ElevatedButton.icon(
                        onPressed: () => _loadDetails(),
                        icon: const Icon(Icons.refresh_rounded, size: 18),
                        label: const Text('Retry'),
                      ),
                    ],
                  ),
                ),
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  _buildSectionSwitcher(
                    appliedPanCount: effectiveAppliedPanCount,
                    status: effectiveStatus,
                  ),
                  Expanded(
                    child: PageView(
                      controller: _pageController,
                      onPageChanged: (index) {
                        if (_animatingToPage != null &&
                            _animatingToPage != index) {
                          return;
                        }
                        final next = _DetailSection.values[index];
                        if (_selectedSection != next) {
                          setState(() => _selectedSection = next);
                        }
                      },
                      children: [
                        _buildIpoDetailsSection(context),
                        _buildApplicationSection(
                          context,
                          registrarName,
                          isRefreshing,
                          status: effectiveStatus,
                          allottedQuantity: effectiveAllottedQuantity,
                          appliedPanCount: effectiveAppliedPanCount,
                          allottedPanCount: effectiveAllottedPanCount,
                          lastCheckedAt: effectiveLastCheckedAt,
                          diagnosticMessage: effectiveDiagnosticMessage,
                          history: effectiveHistory,
                          filteredPanCheck: filteredPanCheck,
                          dashboardPanCheck: dashboardPanCheck,
                        ),
                      ],
                    ),
                  ),
                ],
              ),
      ),
    );
  }
}

class _HeaderStat extends StatelessWidget {
  final String label;
  final String value;
  final bool alignEnd;

  const _HeaderStat({
    required this.label,
    required this.value,
    this.alignEnd = false,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Column(
      crossAxisAlignment:
          alignEnd ? CrossAxisAlignment.end : CrossAxisAlignment.start,
      children: [
        Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 10.5,
            fontWeight: FontWeight.w500,
            color: palette.textSecondary,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w700,
            color: palette.textPrimary,
            fontFeatures: tabularFigures,
          ),
        ),
      ],
    );
  }
}
