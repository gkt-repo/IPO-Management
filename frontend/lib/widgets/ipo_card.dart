import 'package:flutter/material.dart';
import '../core/constants/app_colors.dart';
import '../core/models/ipo_model.dart';
import '../core/utils/formatters.dart';
import 'status_badges.dart';

class IpoCard extends StatelessWidget {
  final IpoItemModel ipo;
  final bool isMultiPanAllMode;
  final int totalPanCount;
  final bool showBoardBadge;
  final VoidCallback onTap;
  final VoidCallback onApplyTap;
  final VoidCallback? onOpenRegistrar;

  const IpoCard({
    super.key,
    required this.ipo,
    required this.isMultiPanAllMode,
    required this.totalPanCount,
    this.showBoardBadge = false,
    required this.onTap,
    required this.onApplyTap,
    this.onOpenRegistrar,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final isAllotted = ipo.status == AllotmentStatusEnum.allotted;
    final showApplyButton =
        !ipo.isUpcoming && (!isAllotted || isMultiPanAllMode);
    final showGmpBadge = ipo.gmpPercent != null;
    final totalSubscription = ipo.subscription?.effectiveTotalTimes;
    final showSubBadge = totalSubscription != null && totalSubscription > 0;
    final urgencyCue = formatUrgencyCue(ipo);
    final minInvestment =
        ipo.lotSize != null && ipo.effectiveIssuePrice != null
            ? ipo.lotSize! * ipo.effectiveIssuePrice!
            : null;
    final hasIssueMetrics =
        ipo.issueSize != null ||
        ipo.priceBand != null ||
        ipo.lotSize != null ||
        minInvestment != null;
    final minLotValue = minInvestment != null && ipo.lotSize != null
        ? '${formatInr(minInvestment)} (${ipo.lotSize})'
        : minInvestment != null
        ? formatInr(minInvestment)
        : ipo.lotSize != null
        ? '${ipo.lotSize} sh'
        : '—';

    return Material(
      color: palette.surface,
      borderRadius: BorderRadius.zero,
      child: Container(
        decoration: BoxDecoration(
          border: Border(
            top: BorderSide(color: palette.border),
            bottom: BorderSide(color: palette.border),
          ),
        ),
        child: Stack(
          children: [
            InkWell(
              onTap: onTap,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Header: square monogram + title + pill GMP badge, then full-width metadata line
                  Padding(
                    padding: EdgeInsets.fromLTRB(
                      16,
                      12,
                      16,
                      (hasIssueMetrics ||
                              ipo.hasApplied ||
                              isMultiPanAllMode ||
                              isAllotted ||
                              showApplyButton ||
                              showSubBadge)
                          ? 9
                          : 12,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: [
                            CompanyAvatar(name: ipo.name, size: 34),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                ipo.name,
                                style: TextStyle(
                                  fontSize: 15,
                                  fontWeight: FontWeight.w700,
                                  color: palette.textPrimary,
                                  letterSpacing: -0.2,
                                  height: 1.22,
                                ),
                              ),
                            ),
                            if (showGmpBadge) ...[
                              const SizedBox(width: 8),
                              _GmpBadge(
                                gmpPrice: ipo.gmpPrice,
                                gmpPercent: ipo.gmpPercent!,
                              ),
                            ],
                          ],
                        ),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 6,
                          runSpacing: 4,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            LifecycleBadge(lifecycle: ipo.lifecycle),
                            if (showBoardBadge)
                              BoardBadge(issueType: ipo.issueType),
                            Text(
                              formatBiddingLabel(ipo),
                              style: TextStyle(
                                fontSize: 11.5,
                                color: palette.textSecondary,
                                fontFeatures: tabularFigures,
                              ),
                            ),
                            if (urgencyCue != null)
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 5.5,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: palette.surfaceSubtle,
                                  borderRadius: BorderRadius.circular(3),
                                  border: Border.all(
                                    color: palette.borderSubtle,
                                  ),
                                ),
                                child: Text(
                                  urgencyCue,
                                  style: TextStyle(
                                    fontSize: 10.2,
                                    fontWeight: FontWeight.w600,
                                    color: palette.textSecondary,
                                  ),
                                ),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),

                  // Flat hairline-divided metrics row (no nested rounded box)
                  if (hasIssueMetrics) ...[
                    Divider(height: 1, color: palette.borderSubtle),
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 8,
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            child: _CardMetric(
                              label: 'Issue Size',
                              value: ipo.issueSize != null
                                  ? formatIssueSize(ipo.issueSize!)
                                  : '—',
                            ),
                          ),
                          Container(
                            width: 1,
                            height: 26,
                            margin: const EdgeInsets.symmetric(horizontal: 10),
                            color: palette.borderSubtle,
                          ),
                          Expanded(
                            child: _CardMetric(
                              label: 'Price Band',
                              value: ipo.priceBand ?? '—',
                              alignment: CrossAxisAlignment.center,
                            ),
                          ),
                          Container(
                            width: 1,
                            height: 26,
                            margin: const EdgeInsets.symmetric(horizontal: 10),
                            color: palette.borderSubtle,
                          ),
                          Expanded(
                            child: _CardMetric(
                              label: 'Min / Lot',
                              value: minLotValue,
                              alignment: CrossAxisAlignment.end,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],

                  // Allotment status & per-PAN tags
                  if (ipo.hasApplied || isMultiPanAllMode)
                    _buildStatusSection(ipo, palette),

                  // Flat full-width profit breakdown band when allotted
                  if (isAllotted)
                    _buildAllotmentProfitBox(
                      ipo,
                      palette,
                      isDarkMode: context.isDarkMode,
                    ),

                  // Bottom row: Apply action (left) + Subscription tag (right)
                  if (showApplyButton || showSubBadge) ...[
                    Divider(height: 1, color: palette.borderSubtle),
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 8,
                      ),
                      child: SizedBox(
                        width: double.infinity,
                        child: Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          alignment: showApplyButton
                              ? WrapAlignment.spaceBetween
                              : WrapAlignment.end,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          children: [
                            if (showApplyButton)
                              _ApplyToggleButton(
                                hasApplied: ipo.hasApplied,
                                label: isMultiPanAllMode
                                    ? (ipo.appliedPanCount > 0
                                          ? 'Applied (${ipo.appliedPanCount}/$totalPanCount PANs)'
                                          : '+ I have applied')
                                    : (ipo.hasApplied
                                          ? 'Applied ✓'
                                          : '+ I have applied'),
                                onTap: onApplyTap,
                              ),
                            if (showSubBadge)
                              _SubscriptionBadge(times: totalSubscription),
                          ],
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
            if (isAllotted)
              const Positioned(
                left: 0,
                top: 0,
                bottom: 0,
                width: 3,
                child: IgnorePointer(
                  child: ColoredBox(color: AppColors.success),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildStatusSection(IpoItemModel ipo, AppPalette palette) {
    final hasPerPan =
        isMultiPanAllMode && ipo.panChecks.any((c) => c.hasApplied);
    if (!ipo.hasApplied && !hasPerPan) return const SizedBox.shrink();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Divider(height: 1, color: palette.borderSubtle),
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (ipo.hasApplied)
                StatusPill(
                  status: ipo.status,
                  shares: ipo.allottedQuantity,
                  allottedPanCount: ipo.allottedPanCount,
                ),
              if (hasPerPan) _buildPerPanBreakdown(ipo, palette),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildPerPanBreakdown(IpoItemModel ipo, AppPalette palette) {
    final appliedChecks = ipo.panChecks.where((c) => c.hasApplied).toList();
    if (appliedChecks.isEmpty) return const SizedBox.shrink();

    return Padding(
      padding: EdgeInsets.only(top: ipo.hasApplied ? 7 : 0),
      child: Wrap(
        spacing: 6,
        runSpacing: 6,
        children: appliedChecks.map((check) {
          final visuals = statusVisuals(check.status, palette: palette);
          final statusSuffix =
              check.status == AllotmentStatusEnum.allotted &&
                      check.allottedQuantity != null &&
                      check.allottedQuantity! > 0
                  ? '${check.allottedQuantity} sh'
                  : allotmentStatusLabel(check.status);
          return Container(
            padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
            decoration: BoxDecoration(
              color: visuals.bg,
              borderRadius: BorderRadius.circular(3),
              border: Border.all(color: visuals.border),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(visuals.icon, size: 11.5, color: visuals.fg),
                const SizedBox(width: 4),
                Text(
                  '${check.shortLabel}: $statusSuffix',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: visuals.fg,
                    fontFeatures: tabularFigures,
                  ),
                ),
              ],
            ),
          );
        }).toList(),
      ),
    );
  }

  Widget _buildAllotmentProfitBox(
    IpoItemModel ipo,
    AppPalette palette, {
    required bool isDarkMode,
  }) {
    final shares = ipo.allottedQuantity ?? 0;
    final issuePrice = ipo.effectiveIssuePrice;
    final listingPrice = ipo.effectiveListingPrice;
    final gainPerShare = ipo.gainPerShare;
    final gainPct = ipo.gainPercentage;
    final profit = ipo.totalProfit;
    final invested = ipo.totalInvested;
    final currentValue = ipo.totalCurrentValue;

    final isProfit = (profit ?? 0) >= 0;
    final profitColor = isProfit ? palette.success : palette.error;
    final solidBadgeColor = isProfit ? AppColors.success : AppColors.error;
    final accentColor = listingPrice != null ? profitColor : palette.primaryFg;

    return Ink(
      color: accentColor.withValues(alpha: isDarkMode ? 0.08 : 0.045),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Divider(height: 1, color: accentColor.withValues(alpha: 0.2)),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: _CardMetric(
                        label: 'Issued',
                        value:
                            issuePrice != null ? formatInr(issuePrice) : 'N/A',
                      ),
                    ),
                    Expanded(
                      child: _CardMetric(
                        label: 'Listed',
                        value: listingPrice != null
                            ? formatInr(listingPrice)
                            : 'Awaiting',
                        valueColor: listingPrice != null
                            ? palette.textPrimary
                            : palette.warning,
                      ),
                    ),
                    if (gainPerShare != null && gainPct != null)
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 7,
                          vertical: 3.5,
                        ),
                        decoration: BoxDecoration(
                          color: profitColor.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(3),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(
                              '${isProfit ? '+' : ''}${formatInr(gainPerShare)}/sh',
                              style: TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w700,
                                color: profitColor,
                                fontFeatures: tabularFigures,
                              ),
                            ),
                            Text(
                              '${isProfit ? '+' : ''}${gainPct.toStringAsFixed(1)}%',
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w600,
                                color: profitColor,
                                fontFeatures: tabularFigures,
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 8),
                  child: Divider(
                    height: 1,
                    color: accentColor.withValues(alpha: 0.16),
                  ),
                ),
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '$shares Shares Allotted',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: palette.textPrimary,
                              fontFeatures: tabularFigures,
                            ),
                          ),
                          if (invested != null) ...[
                            const SizedBox(height: 2),
                            Text(
                              'Invested ${formatInr(invested)}${currentValue != null ? ' • Listed ${formatInr(currentValue)}' : ''}',
                              style: TextStyle(
                                fontSize: 11,
                                color: palette.textSecondary,
                                fontFeatures: tabularFigures,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    if (profit != null)
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 9,
                          vertical: 5,
                        ),
                        decoration: BoxDecoration(
                          color: solidBadgeColor,
                          borderRadius: BorderRadius.circular(3),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            const Text(
                              'LISTING P&L',
                              style: TextStyle(
                                fontSize: 8.5,
                                fontWeight: FontWeight.w700,
                                color: Colors.white70,
                                letterSpacing: 0.5,
                              ),
                            ),
                            Text(
                              formatSignedInr(profit),
                              style: const TextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w800,
                                color: Colors.white,
                                fontFeatures: tabularFigures,
                              ),
                            ),
                          ],
                        ),
                      )
                    else
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 4.5,
                        ),
                        decoration: BoxDecoration(
                          color: palette.warningLight,
                          borderRadius: BorderRadius.circular(3),
                          border: Border.all(
                            color: palette.warningBright.withValues(alpha: 0.3),
                          ),
                        ),
                        child: Text(
                          'Listing Pending',
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: palette.warning,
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
    );
  }
}

class _CardMetric extends StatelessWidget {
  final String label;
  final String value;
  final CrossAxisAlignment alignment;
  final Color? valueColor;

  const _CardMetric({
    required this.label,
    required this.value,
    this.alignment = CrossAxisAlignment.start,
    this.valueColor,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final (textAlign, boxAlignment) = switch (alignment) {
      CrossAxisAlignment.center => (TextAlign.center, Alignment.center),
      CrossAxisAlignment.end => (TextAlign.end, Alignment.centerRight),
      _ => (TextAlign.start, Alignment.centerLeft),
    };
    return Column(
      crossAxisAlignment: alignment,
      children: [
        Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          textAlign: textAlign,
          style: TextStyle(
            fontSize: 10.5,
            fontWeight: FontWeight.w500,
            color: palette.textSecondary,
          ),
        ),
        const SizedBox(height: 2),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: boxAlignment,
          child: Text(
            value,
            maxLines: 1,
            textAlign: textAlign,
            style: TextStyle(
              fontSize: 12.5,
              fontWeight: FontWeight.w700,
              color: valueColor ?? palette.textPrimary,
              fontFeatures: tabularFigures,
            ),
          ),
        ),
      ],
    );
  }
}

class _SubscriptionBadge extends StatelessWidget {
  final double times;

  const _SubscriptionBadge({required this.times});

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3.5),
      decoration: BoxDecoration(
        color: palette.surfaceSubtle,
        borderRadius: BorderRadius.circular(3),
        border: Border.all(color: palette.border),
      ),
      child: Text(
        'Sub ${formatSubscriptionTimes(times)}',
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w700,
          color: times >= 1 ? palette.textPrimary : palette.textSecondary,
          fontFeatures: tabularFigures,
        ),
      ),
    );
  }
}

class _GmpBadge extends StatelessWidget {
  final double? gmpPrice;
  final double gmpPercent;

  const _GmpBadge({required this.gmpPrice, required this.gmpPercent});

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final Color fg;
    final Color bg;
    if (gmpPercent < 5) {
      fg = palette.error;
      bg = palette.errorLight;
    } else if (gmpPercent <= 20) {
      fg = palette.warning;
      bg = palette.warningLight;
    } else {
      fg = palette.success;
      bg = palette.successLight;
    }

    final sign = gmpPercent > 0 ? '+' : '';
    final pctText = '$sign${gmpPercent.toStringAsFixed(1)}%';
    final priceText = gmpPrice != null
        ? '${gmpPrice! >= 0 ? '' : '-'}₹${gmpPrice!.abs().toStringAsFixed(gmpPrice! % 1 == 0 ? 0 : 1)} '
        : '';

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: fg.withValues(alpha: 0.3)),
      ),
      child: Text(
        'GMP $priceText($pctText)',
        style: TextStyle(
          fontSize: 11.5,
          fontWeight: FontWeight.w700,
          color: fg,
          fontFeatures: tabularFigures,
        ),
      ),
    );
  }
}

class _ApplyToggleButton extends StatelessWidget {
  final bool hasApplied;
  final String label;
  final VoidCallback onTap;

  const _ApplyToggleButton({
    required this.hasApplied,
    required this.label,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Material(
      color: hasApplied
          ? palette.primaryFg.withValues(alpha: 0.1)
          : palette.surfaceSubtle,
      borderRadius: BorderRadius.circular(4),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(4),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(4),
            border: Border.all(
              color: hasApplied
                  ? palette.primaryFg.withValues(alpha: 0.5)
                  : palette.borderStrong,
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                hasApplied
                    ? Icons.check_circle_rounded
                    : Icons.add_circle_outline_rounded,
                size: 14.5,
                color: hasApplied ? palette.primaryFg : palette.textSecondary,
              ),
              const SizedBox(width: 5),
              Text(
                label,
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                  color: hasApplied ? palette.primaryFg : palette.textPrimary,
                  fontFeatures: tabularFigures,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
