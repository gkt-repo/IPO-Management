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
    final totalProfit = ipoState.totalAllottedProfit;
    final totalInvested = ipoState.totalAllottedInvested;
    final totalValue = ipoState.totalAllottedValue;
    final totalShares = ipoState.totalAllottedShares;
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
    scopeParts.add(
      '$totalShares share${totalShares == 1 ? '' : 's'} • ${ipoState.allottedIpos.length} issue${ipoState.allottedIpos.length == 1 ? '' : 's'}',
    );

    return Container(
      decoration: BoxDecoration(
        gradient: LinearGradient(
          colors: isPositive
              ? const [
                  Color(0xFF062C22),
                  Color(0xFF065F46),
                  Color(0xFF059669),
                ]
              : const [
                  Color(0xFF450A0A),
                  Color(0xFF7F1D1D),
                  Color(0xFFB91C1C),
                ],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(18),
        boxShadow: [
          BoxShadow(
            color: (isPositive ? const Color(0xFF059669) : AppColors.error)
                .withValues(alpha: 0.24),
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
                  isPositive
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
                ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            formatSignedInr(totalProfit),
            style: const TextStyle(
              color: Colors.white,
              fontSize: 30,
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
                    value: formatInr(totalInvested),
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
                    value: formatInr(totalValue),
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
                    value: '$totalShares',
                  ),
                ),
              ],
            ),
          ),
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
