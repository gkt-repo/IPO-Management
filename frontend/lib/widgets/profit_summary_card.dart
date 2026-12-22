import 'package:flutter/material.dart';
import '../core/constants/app_colors.dart';
import '../core/utils/formatters.dart';
import '../providers/ipo_provider.dart';
import '../providers/pan_provider.dart';

class ProfitSummaryCard extends StatelessWidget {
  final IpoListState ipoState;
  final PanState panState;

  const ProfitSummaryCard({
    super.key,
    required this.ipoState,
    required this.panState,
  });

  @override
  Widget build(BuildContext context) {
    final listedIpos = ipoState.listedAllottedIpos;
    final hasListedPnl = listedIpos.isNotEmpty;
    final awaitingCount = ipoState.awaitingListingIpos.length;
    final awaitingInvested = ipoState.awaitingListingInvested;
    final awaitingShares = ipoState.awaitingListingShares;

    final totalProfit = ipoState.totalAllottedProfit;
    final totalInvested = ipoState.totalAllottedInvested;
    final totalValue = ipoState.totalAllottedValue;
    final totalShares = ipoState.totalAllottedShares;
    final listedShares = ipoState.listedAllottedShares;
    final returnPct = ipoState.totalAllottedReturnPercentage;
    final isPositive = totalProfit >= 0;

    final selectedPan = ipoState.selectedPanId != null
        ? panState.pans
            .where((p) => p.id == ipoState.selectedPanId)
            .firstOrNull
        : null;

    final scopeParts = <String>[];
    if (selectedPan != null) {
      scopeParts.add(selectedPan.displayName);
    } else if (panState.panCount > 1) {
      final count = ipoState.totalAllottedApplications;
      scopeParts.add('$count allotment${count == 1 ? '' : 's'}');
    }
    if (hasListedPnl && awaitingCount > 0) {
      scopeParts.add(
        '$listedShares share${listedShares == 1 ? '' : 's'} • ${listedIpos.length} listed',
      );
    } else {
      scopeParts.add(
        '$totalShares share${totalShares == 1 ? '' : 's'} • ${ipoState.allottedIpos.length} issue${ipoState.allottedIpos.length == 1 ? '' : 's'}',
      );
    }

    final gradientColors = !hasListedPnl
        ? const [
            Color(0xFF1E293B),
            Color(0xFF334155),
            Color(0xFF475569),
          ]
        : isPositive
        ? const [
            Color(0xFF062C22),
            Color(0xFF065F46),
            Color(0xFF059669),
          ]
        : const [
            Color(0xFF450A0A),
            Color(0xFF7F1D1D),
            Color(0xFFB91C1C),
          ];

    final shadowColor = !hasListedPnl
        ? const Color(0xFF334155)
        : isPositive
        ? const Color(0xFF059669)
        : AppColors.error;

    return Container(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          colors: gradientColors,
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(18),
        boxShadow: [
          BoxShadow(
            color: shadowColor.withValues(alpha: 0.24),
            blurRadius: 16,
            offset: const Offset(0, 6),
          ),
        ],
      ),
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(6),
                decoration: BoxDecoration(
                  color: Colors.white.withValues(alpha: 0.16),
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  !hasListedPnl
                      ? Icons.schedule_rounded
                      : isPositive
                      ? Icons.trending_up_rounded
                      : Icons.trending_down_rounded,
                  color: Colors.white,
                  size: 16,
                ),
              ),
              const SizedBox(width: 8),
              const Expanded(
                child: Text(
                  'TOTAL LISTING P&L',
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 0.9,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              if (returnPct != null)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 9,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: 0.18),
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(
                      color: Colors.white.withValues(alpha: 0.22),
                    ),
                  ),
                  child: Text(
                    '${isPositive ? '+' : ''}${returnPct.toStringAsFixed(1)}%',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      fontFeatures: tabularFigures,
                    ),
                  ),
                )
              else if (awaitingCount > 0)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 9,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: Colors.white.withValues(alpha: 0.16),
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(
                      color: Colors.white.withValues(alpha: 0.2),
                    ),
                  ),
                  child: const Text(
                    'Pending',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 11.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            hasListedPnl
                ? formatSignedInr(totalProfit)
                : (awaitingCount > 0 ? 'Awaiting Listing' : 'Price Unavailable'),
            style: TextStyle(
              color: Colors.white,
              fontSize: hasListedPnl ? 30 : 25,
              fontWeight: FontWeight.w800,
              letterSpacing: -0.7,
              fontFeatures: tabularFigures,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            scopeParts.join(' • '),
            style: TextStyle(
              color: Colors.white.withValues(alpha: 0.8),
              fontSize: 12,
              fontWeight: FontWeight.w500,
            ),
          ),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: Colors.black.withValues(alpha: 0.18),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(
                color: Colors.white.withValues(alpha: 0.1),
              ),
            ),
            child: Row(
              children: [
                Expanded(
                  child: _MetricColumn(
                    label: 'Invested',
                    value: hasListedPnl
                        ? formatInr(totalInvested)
                        : (awaitingInvested > 0
                              ? formatInr(awaitingInvested)
                              : '—'),
                  ),
                ),
                Container(
                  width: 1,
                  height: 28,
                  color: Colors.white.withValues(alpha: 0.18),
                ),
                Expanded(
                  child: _MetricColumn(
                    label: 'Listed Value',
                    value: hasListedPnl
                        ? formatInr(totalValue)
                        : (awaitingCount > 0 ? 'Pending' : '—'),
                  ),
                ),
                Container(
                  width: 1,
                  height: 28,
                  color: Colors.white.withValues(alpha: 0.18),
                ),
                Expanded(
                  child: _MetricColumn(
                    label: 'Shares',
                    value: hasListedPnl ? '$listedShares' : '$totalShares',
                  ),
                ),
              ],
            ),
          ),
          if (hasListedPnl && awaitingCount > 0) ...[
            const SizedBox(height: 10),
            Text(
              '+$awaitingCount awaiting listing${awaitingInvested > 0 ? ' • ${formatInr(awaitingInvested)} invested' : ''}${awaitingShares > 0 ? ' • $awaitingShares sh' : ''}',
              style: TextStyle(
                color: Colors.white.withValues(alpha: 0.82),
                fontSize: 11.5,
                fontWeight: FontWeight.w600,
                fontFeatures: tabularFigures,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _MetricColumn extends StatelessWidget {
  final String label;
  final String value;

  const _MetricColumn({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 6),
      child: Column(
        children: [
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: Colors.white.withValues(alpha: 0.72),
              fontSize: 10.5,
              fontWeight: FontWeight.w500,
            ),
          ),
          const SizedBox(height: 3),
          FittedBox(
            fit: BoxFit.scaleDown,
            child: Text(
              value,
              style: const TextStyle(
                color: Colors.white,
                fontWeight: FontWeight.w700,
                fontSize: 13.5,
                fontFeatures: tabularFigures,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
