import 'package:flutter/material.dart';
import '../core/constants/app_colors.dart';
import '../core/models/ipo_model.dart';
import '../core/utils/formatters.dart';
import 'status_badges.dart';

class IpoCard extends StatelessWidget {
  final IpoItemModel ipo;
  final bool isMultiPanAllMode;
  final int totalPanCount;
  final VoidCallback onTap;
  final VoidCallback onApplyTap;
  final VoidCallback? onOpenRegistrar;

  const IpoCard({
    super.key,
    required this.ipo,
    required this.isMultiPanAllMode,
    required this.totalPanCount,
    required this.onTap,
    required this.onApplyTap,
    this.onOpenRegistrar,
  });

  @override
  Widget build(BuildContext context) {
    final isAllotted = ipo.status == AllotmentStatusEnum.allotted;
    final showApplyButton =
        !ipo.isUpcoming && (!isAllotted || isMultiPanAllMode);
    final showRegistrarLink =
        ipo.officialVerificationUrl.isNotEmpty &&
        onOpenRegistrar != null &&
        !ipo.isUpcoming;
    final urgencyCue = formatUrgencyCue(ipo);
    final minInvestment =
        ipo.lotSize != null && ipo.effectiveIssuePrice != null
            ? ipo.lotSize! * ipo.effectiveIssuePrice!
            : null;
    final hasIssueMetrics =
        ipo.priceBand != null || ipo.lotSize != null || minInvestment != null;
    final registrarName = formatRegistrar(ipo.registrar);

    return Card(
      elevation: 0,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(
          color: isAllotted
              ? AppColors.success.withValues(alpha: 0.35)
              : AppColors.border,
          width: isAllotted ? 1.25 : 1,
        ),
      ),
      color: AppColors.surface,
      child: InkWell(
        onTap: onTap,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (isAllotted)
              Container(
                height: 3,
                decoration: const BoxDecoration(
                  gradient: LinearGradient(
                    colors: [AppColors.emerald, AppColors.success],
                  ),
                ),
              ),
            Padding(
              padding: const EdgeInsets.all(13),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  // Header: Avatar + Title + Registrar + Board pill
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      CompanyAvatar(name: ipo.name, size: 38),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Expanded(
                                  child: Text(
                                    ipo.name,
                                    style: const TextStyle(
                                      fontSize: 15,
                                      fontWeight: FontWeight.w700,
                                      color: AppColors.textPrimary,
                                      letterSpacing: -0.2,
                                      height: 1.2,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                BoardBadge(issueType: ipo.issueType),
                              ],
                            ),
                            const SizedBox(height: 3),
                            Text(
                              registrarName,
                              style: const TextStyle(
                                fontSize: 11.5,
                                fontWeight: FontWeight.w500,
                                color: AppColors.textSecondary,
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 9),

                  // Lifecycle pill + bidding schedule + urgency cue
                  Wrap(
                    spacing: 7,
                    runSpacing: 5,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      LifecycleBadge(lifecycle: ipo.lifecycle),
                      if (urgencyCue != null)
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: ipo.lifecycle == IpoLifecycle.open
                                ? AppColors.warningLight
                                : AppColors.infoLight,
                            borderRadius: BorderRadius.circular(20),
                          ),
                          child: Text(
                            urgencyCue,
                            style: TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w700,
                              color: ipo.lifecycle == IpoLifecycle.open
                                  ? AppColors.warning
                                  : AppColors.info,
                            ),
                          ),
                        ),
                      Text(
                        formatBiddingLabel(ipo),
                        style: const TextStyle(
                          fontSize: 11.5,
                          color: AppColors.textSecondary,
                          fontFeatures: tabularFigures,
                        ),
                      ),
                    ],
                  ),
                  // Compact structured metrics strip (only when data is available)
                  if (hasIssueMetrics) ...[
                    const SizedBox(height: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 7,
                      ),
                      decoration: BoxDecoration(
                        color: AppColors.surfaceSubtle,
                        borderRadius: BorderRadius.circular(10),
                        border: Border.all(color: AppColors.borderSubtle),
                      ),
                      child: Row(
                        children: [
                          Expanded(
                            flex: 3,
                            child: _CardMetric(
                              label: 'Price Band',
                              value: ipo.priceBand ?? '—',
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            flex: 2,
                            child: _CardMetric(
                              label: 'Lot Size',
                              value: ipo.lotSize != null
                                  ? '${ipo.lotSize}'
                                  : '—',
                            ),
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            flex: 2,
                            child: _CardMetric(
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
                  ],

                  // Allotment status pill
                  if (ipo.hasApplied) ...[
                    const SizedBox(height: 9),
                    StatusPill(
                      status: ipo.status,
                      shares: ipo.allottedQuantity,
                      allottedPanCount: ipo.allottedPanCount,
                    ),
                  ],

                  // Per-PAN breakdown pills when viewing All PANs
                  if (isMultiPanAllMode) _buildPerPanBreakdown(ipo),

                  // Profit breakdown card when allotted
                  if (isAllotted) _buildAllotmentProfitBox(ipo),

                  // Action row (comfortable hit targets, wraps cleanly on narrow phones)
                  if (showApplyButton || showRegistrarLink) ...[
                    const SizedBox(height: 8),
                    const Divider(height: 1),
                    const SizedBox(height: 7),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      alignment: showApplyButton
                          ? WrapAlignment.spaceBetween
                          : WrapAlignment.end,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        if (showApplyButton)
                          _ApplyTogglePill(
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
                        if (showRegistrarLink)
                          InkWell(
                            onTap: onOpenRegistrar,
                            borderRadius: BorderRadius.circular(10),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 7,
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    'Open $registrarName',
                                    style: const TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w600,
                                      color: AppColors.accent,
                                    ),
                                  ),
                                  const SizedBox(width: 4),
                                  const Icon(
                                    Icons.open_in_new_rounded,
                                    size: 13.5,
                                    color: AppColors.accent,
                                  ),
                                ],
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
      ),
    );
  }

  Widget _buildPerPanBreakdown(IpoItemModel ipo) {
    final appliedChecks = ipo.panChecks.where((c) => c.hasApplied).toList();
    if (appliedChecks.isEmpty) return const SizedBox.shrink();

    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: Wrap(
        spacing: 6,
        runSpacing: 6,
        children: appliedChecks.map((check) {
          final visuals = statusVisuals(check.status);
          final statusSuffix =
              check.status == AllotmentStatusEnum.allotted &&
                      check.allottedQuantity != null &&
                      check.allottedQuantity! > 0
                  ? '${check.allottedQuantity} sh'
                  : allotmentStatusLabel(check.status);
          return Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            decoration: BoxDecoration(
              color: visuals.bg,
              borderRadius: BorderRadius.circular(20),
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

  Widget _buildAllotmentProfitBox(IpoItemModel ipo) {
    final shares = ipo.allottedQuantity ?? 0;
    final issuePrice = ipo.effectiveIssuePrice;
    final listingPrice = ipo.effectiveListingPrice;
    final gainPerShare = ipo.gainPerShare;
    final gainPct = ipo.gainPercentage;
    final profit = ipo.totalProfit;
    final invested = ipo.totalInvested;
    final currentValue = ipo.totalCurrentValue;

    final isProfit = (profit ?? 0) >= 0;
    final profitColor = isProfit ? AppColors.success : AppColors.error;
    final accentColor = listingPrice != null ? profitColor : AppColors.primary;

    return Container(
      margin: const EdgeInsets.only(top: 7),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: accentColor.withValues(alpha: 0.045),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: accentColor.withValues(alpha: 0.2)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: _CardMetric(
                  label: 'Issued',
                  value: issuePrice != null ? formatInr(issuePrice) : 'N/A',
                ),
              ),
              Expanded(
                child: _CardMetric(
                  label: 'Listed',
                  value: listingPrice != null
                      ? formatInr(listingPrice)
                      : 'Awaiting',
                  valueColor: listingPrice != null
                      ? AppColors.textPrimary
                      : AppColors.warning,
                ),
              ),
              if (gainPerShare != null && gainPct != null)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: profitColor.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(8),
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
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 6),
            child: Divider(height: 1),
          ),
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '$shares Shares Allotted',
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: AppColors.textPrimary,
                        fontFeatures: tabularFigures,
                      ),
                    ),
                    if (invested != null) ...[
                      const SizedBox(height: 2),
                      Text(
                        'Invested ${formatInr(invested)}${currentValue != null ? ' • Listed ${formatInr(currentValue)}' : ''}',
                        style: const TextStyle(
                          fontSize: 11,
                          color: AppColors.textSecondary,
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
                    horizontal: 10,
                    vertical: 6,
                  ),
                  decoration: BoxDecoration(
                    color: profitColor,
                    borderRadius: BorderRadius.circular(10),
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
                    horizontal: 9,
                    vertical: 5,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.warningLight,
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(
                      color: AppColors.warningBright.withValues(alpha: 0.3),
                    ),
                  ),
                  child: const Text(
                    'Listing Pending',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: AppColors.warning,
                    ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class _CardMetric extends StatelessWidget {
  final String label;
  final String value;
  final bool alignEnd;
  final Color? valueColor;

  const _CardMetric({
    required this.label,
    required this.value,
    this.alignEnd = false,
    this.valueColor,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment:
          alignEnd ? CrossAxisAlignment.end : CrossAxisAlignment.start,
      children: [
        Text(
          label,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(
            fontSize: 10.5,
            fontWeight: FontWeight.w500,
            color: AppColors.textSecondary,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 12.5,
            fontWeight: FontWeight.w700,
            color: valueColor ?? AppColors.textPrimary,
            fontFeatures: tabularFigures,
          ),
        ),
      ],
    );
  }
}

class _ApplyTogglePill extends StatelessWidget {
  final bool hasApplied;
  final String label;
  final VoidCallback onTap;

  const _ApplyTogglePill({
    required this.hasApplied,
    required this.label,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: hasApplied
          ? AppColors.primary.withValues(alpha: 0.1)
          : AppColors.surfaceSubtle,
      borderRadius: BorderRadius.circular(20),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(20),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(20),
            border: Border.all(
              color: hasApplied
                  ? AppColors.primary.withValues(alpha: 0.55)
                  : AppColors.borderStrong,
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                hasApplied
                    ? Icons.check_circle_rounded
                    : Icons.add_circle_outline_rounded,
                size: 15,
                color: hasApplied ? AppColors.primary : AppColors.textSecondary,
              ),
              const SizedBox(width: 6),
              Text(
                label,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: hasApplied ? AppColors.primary : AppColors.textPrimary,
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
