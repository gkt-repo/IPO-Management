import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../core/constants/app_colors.dart';
import '../core/models/ipo_model.dart';
import '../core/utils/formatters.dart';

enum _PerformanceFilter { all, revenue, profit, totalAssets }

class _AxisScale {
  final double min;
  final double max;
  final double step;
  final List<double> ticks;

  const _AxisScale({
    required this.min,
    required this.max,
    required this.step,
    required this.ticks,
  });

  double get range => max - min;

  /// Fraction of chart height occupied above zero (0.0 to 1.0).
  double get zeroFromTop => range <= 0 ? 1.0 : (max / range).clamp(0.0, 1.0);
}

_AxisScale _computeAxisScale(Iterable<double> values) {
  var rawMin = 0.0;
  var rawMax = 0.0;
  for (final v in values) {
    if (!v.isFinite) continue;
    if (v < rawMin) rawMin = v;
    if (v > rawMax) rawMax = v;
  }
  if (rawMin == 0 && rawMax == 0) {
    return const _AxisScale(min: 0, max: 1, step: 0.5, ticks: [1, 0.5, 0]);
  }

  final rawSpan = rawMax - rawMin;
  final roughStep = rawSpan / 3.0;
  final magnitude = math.pow(10, (math.log(roughStep) / math.ln10).floor()).toDouble();
  final residual = roughStep / magnitude;
  final niceResidual = residual <= 1.0
      ? 1.0
      : residual <= 2.0
      ? 2.0
      : residual <= 2.5
      ? 2.5
      : residual <= 5.0
      ? 5.0
      : 10.0;
  final step = niceResidual * magnitude;

  final niceMax = rawMax > 0 ? (rawMax / step).ceil() * step : 0.0;
  final niceMin = rawMin < 0 ? (rawMin / step).floor() * step : 0.0;

  // Build descending ticks (top -> bottom), snapping floating-point noise near 0.
  final ticks = <double>[];
  final count = ((niceMax - niceMin) / step).round().clamp(1, 8);
  for (var i = 0; i <= count; i++) {
    final tick = niceMax - i * step;
    ticks.add(tick.abs() < step * 1e-6 ? 0.0 : tick);
  }

  return _AxisScale(min: niceMin, max: niceMax, step: step, ticks: ticks);
}

double? _yoyChange(double? current, double? previous) {
  if (current == null || previous == null || previous == 0) return null;
  return ((current - previous) / previous.abs()) * 100.0;
}

String _formatYoY(double pct) {
  final sign = pct > 0 ? '+' : pct < 0 ? '-' : '';
  final abs = pct.abs();
  if (abs >= 1000) return '$sign>999%';
  return '$sign${abs.toStringAsFixed(abs >= 100 ? 0 : 1)}%';
}

class CompanyPerformanceCard extends StatefulWidget {
  final IpoFinancialsModel financials;

  const CompanyPerformanceCard({super.key, required this.financials});

  @override
  State<CompanyPerformanceCard> createState() => _CompanyPerformanceCardState();
}

class _CompanyPerformanceCardState extends State<CompanyPerformanceCard> {
  _PerformanceFilter _filter = _PerformanceFilter.all;
  int _selectedYearIndex = 0;

  @override
  void initState() {
    super.initState();
    _selectedYearIndex = widget.financials.years.length - 1;
  }

  @override
  void didUpdateWidget(covariant CompanyPerformanceCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    final maxIdx = widget.financials.years.length - 1;
    if (_selectedYearIndex > maxIdx) {
      _selectedYearIndex = maxIdx;
    } else if (oldWidget.financials.years.length !=
        widget.financials.years.length) {
      _selectedYearIndex = maxIdx;
    }
    if (!_availableFilters.contains(_filter)) {
      _filter = _PerformanceFilter.all;
    }
  }

  List<_PerformanceFilter> get _availableFilters {
    final f = widget.financials;
    final metricCount =
        (f.hasRevenue ? 1 : 0) +
        (f.hasProfit ? 1 : 0) +
        (f.hasTotalAssets ? 1 : 0);
    return [
      if (metricCount > 1) _PerformanceFilter.all,
      if (f.hasRevenue) _PerformanceFilter.revenue,
      if (f.hasProfit) _PerformanceFilter.profit,
      if (f.hasTotalAssets) _PerformanceFilter.totalAssets,
    ];
  }

  String _filterLabel(_PerformanceFilter filter) => switch (filter) {
    _PerformanceFilter.all => 'All',
    _PerformanceFilter.revenue => 'Revenue',
    _PerformanceFilter.profit => 'Profit',
    _PerformanceFilter.totalAssets => 'Assets',
  };

  Color _metricColor(AppPalette palette, _PerformanceFilter metric, {double? value}) {
    return switch (metric) {
      _PerformanceFilter.revenue => palette.accent,
      _PerformanceFilter.profit =>
        (value != null && value < 0) ? palette.error : palette.success,
      _PerformanceFilter.totalAssets => palette.smeFg,
      _PerformanceFilter.all => palette.primaryFg,
    };
  }

  List<double> _visibleValues() {
    final values = <double>[];
    for (final y in widget.financials.years) {
      switch (_filter) {
        case _PerformanceFilter.all:
          if (y.revenue != null) values.add(y.revenue!);
          if (y.profit != null) values.add(y.profit!);
          if (y.totalAssets != null) values.add(y.totalAssets!);
        case _PerformanceFilter.revenue:
          if (y.revenue != null) values.add(y.revenue!);
        case _PerformanceFilter.profit:
          if (y.profit != null) values.add(y.profit!);
        case _PerformanceFilter.totalAssets:
          if (y.totalAssets != null) values.add(y.totalAssets!);
      }
    }
    return values;
  }

  Widget _buildFilterSwitcher(AppPalette palette) {
    final filters = _availableFilters;
    if (filters.length <= 1) return const SizedBox.shrink();
    final isDark = context.isDarkMode;

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: palette.segmentedTrack,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        children: filters.map((filter) {
          final selected = _filter == filter;
          final dotColor = filter == _PerformanceFilter.all
              ? null
              : _metricColor(palette, filter);
          return Expanded(
            child: Semantics(
              selected: selected,
              button: true,
              child: GestureDetector(
                behavior: HitTestBehavior.opaque,
                onTap: () => setState(() => _filter = filter),
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 180),
                  curve: Curves.easeOutCubic,
                  padding: const EdgeInsets.symmetric(
                    vertical: 6.5,
                    horizontal: 4,
                  ),
                  decoration: BoxDecoration(
                    color: selected ? palette.surface : Colors.transparent,
                    borderRadius: BorderRadius.circular(7.5),
                    border: selected
                        ? Border.all(
                            color: isDark
                                ? palette.borderStrong
                                : AppColors.primary.withValues(alpha: 0.12),
                          )
                        : null,
                    boxShadow: selected
                        ? [
                            BoxShadow(
                              color: Colors.black.withValues(
                                alpha: isDark ? 0.22 : 0.06,
                              ),
                              blurRadius: 4,
                              offset: const Offset(0, 1),
                            ),
                          ]
                        : null,
                  ),
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (dotColor != null) ...[
                          Container(
                            width: 6.5,
                            height: 6.5,
                            decoration: BoxDecoration(
                              color: selected
                                  ? dotColor
                                  : dotColor.withValues(alpha: 0.55),
                              shape: BoxShape.circle,
                            ),
                          ),
                          const SizedBox(width: 4.5),
                        ],
                        Text(
                          _filterLabel(filter),
                          maxLines: 1,
                          style: TextStyle(
                            fontSize: 11.8,
                            fontWeight:
                                selected ? FontWeight.w700 : FontWeight.w600,
                            color: selected
                                ? palette.textPrimary
                                : palette.textSecondary,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          );
        }).toList(),
      ),
    );
  }

  Widget _buildSingleBar({
    required double? value,
    required Color color,
    required _AxisScale scale,
    required double plotHeight,
    required double barWidth,
    bool showValueLabel = false,
    required AppPalette palette,
  }) {
    if (value == null) {
      return SizedBox(width: barWidth, height: plotHeight);
    }

    final zeroY = plotHeight * scale.zeroFromTop;
    final range = scale.range <= 0 ? 1.0 : scale.range;
    final rawHeight = (value.abs() / range) * plotHeight;
    final isNeg = value < 0;
    final barHeight = value == 0
        ? 0.0
        : rawHeight.clamp(2.5, isNeg ? (plotHeight - zeroY) : zeroY);

    final top = isNeg ? zeroY : (zeroY - barHeight);
    final labelText = formatCrores(value, compact: true);

    return SizedBox(
      width: showValueLabel ? double.infinity : barWidth,
      height: plotHeight,
      child: Stack(
        clipBehavior: Clip.none,
        alignment: Alignment.center,
        children: [
          if (barHeight > 0)
            AnimatedPositioned(
              duration: const Duration(milliseconds: 240),
              curve: Curves.easeOutCubic,
              top: top,
              child: AnimatedContainer(
                duration: const Duration(milliseconds: 240),
                curve: Curves.easeOutCubic,
                width: barWidth,
                height: barHeight,
                decoration: BoxDecoration(
                  color: color,
                  borderRadius: isNeg
                      ? const BorderRadius.vertical(bottom: Radius.circular(4))
                      : const BorderRadius.vertical(top: Radius.circular(4)),
                ),
              ),
            ),
          if (showValueLabel)
            AnimatedPositioned(
              duration: const Duration(milliseconds: 240),
              curve: Curves.easeOutCubic,
              left: 2,
              right: 2,
              top: isNeg ? zeroY + barHeight + 3 : top - 15,
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(
                  labelText,
                  maxLines: 1,
                  softWrap: false,
                  style: TextStyle(
                    fontSize: 9.8,
                    fontWeight: FontWeight.w700,
                    color: isNeg ? palette.error : palette.textSecondary,
                    fontFeatures: tabularFigures,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildChart(AppPalette palette) {
    final years = widget.financials.years;
    final scale = _computeAxisScale(_visibleValues());
    const plotHeight = 168.0;
    const axisLabelWidth = 48.0;
    final isGrouped = _filter == _PerformanceFilter.all;
    final topPad = !isGrouped && scale.max > 0 ? 16.0 : 8.0;
    final bottomLabelOffset = !isGrouped && scale.min < 0 ? 18.0 : 6.0;

    return Padding(
      padding: EdgeInsets.only(top: topPad),
      child: SizedBox(
        height: plotHeight + bottomLabelOffset + 22,
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // Y-axis tick labels
            SizedBox(
              width: axisLabelWidth,
              height: plotHeight,
              child: Stack(
                clipBehavior: Clip.none,
                children: scale.ticks.map((tick) {
                  final frac = scale.range <= 0
                      ? 0.0
                      : (scale.max - tick) / scale.range;
                  final top = (frac * plotHeight) - 7;
                  return Positioned(
                    top: top,
                    right: 6,
                    left: 0,
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerRight,
                      child: Text(
                        formatCrores(tick, compact: true),
                        maxLines: 1,
                        softWrap: false,
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight:
                              tick == 0 ? FontWeight.w600 : FontWeight.w500,
                          color: tick == 0
                              ? palette.textSecondary
                              : palette.textTertiary,
                          fontFeatures: tabularFigures,
                        ),
                      ),
                    ),
                  );
                }).toList(),
              ),
            ),
            // Plot area (gridlines + tappable year bar columns)
            Expanded(
              child: LayoutBuilder(
                builder: (context, constraints) {
                  final slotWidth = constraints.maxWidth / years.length;
                  final groupedBarWidth =
                      ((slotWidth - 22) / 3).clamp(6.0, 16.0);
                  final singleBarWidth = (slotWidth * 0.42).clamp(20.0, 38.0);

                  return Stack(
                    clipBehavior: Clip.none,
                    children: [
                      // Gridlines and zero baseline
                      Positioned(
                        left: 0,
                        right: 0,
                        top: 0,
                        height: plotHeight,
                        child: CustomPaint(
                          painter: _ChartGridPainter(
                            scale: scale,
                            gridColor: palette.borderSubtle,
                            zeroLineColor: palette.borderStrong,
                          ),
                        ),
                      ),
                      // Year columns + X labels
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: List.generate(years.length, (i) {
                          final y = years[i];
                          final isSelected = i == _selectedYearIndex;

                          final bars = isGrouped
                              ? <({double? value, Color color})>[
                                  if (widget.financials.hasRevenue)
                                    (
                                      value: y.revenue,
                                      color: _metricColor(
                                        palette,
                                        _PerformanceFilter.revenue,
                                      ),
                                    ),
                                  if (widget.financials.hasProfit)
                                    (
                                      value: y.profit,
                                      color: _metricColor(
                                        palette,
                                        _PerformanceFilter.profit,
                                        value: y.profit,
                                      ),
                                    ),
                                  if (widget.financials.hasTotalAssets)
                                    (
                                      value: y.totalAssets,
                                      color: _metricColor(
                                        palette,
                                        _PerformanceFilter.totalAssets,
                                      ),
                                    ),
                                ]
                              : const <({double? value, Color color})>[];

                          final singleValue = switch (_filter) {
                            _PerformanceFilter.revenue => y.revenue,
                            _PerformanceFilter.profit => y.profit,
                            _PerformanceFilter.totalAssets => y.totalAssets,
                            _PerformanceFilter.all => null,
                          };

                          return Expanded(
                            child: Semantics(
                              button: true,
                              selected: isSelected,
                              label: 'Financial performance for ${y.year}',
                              child: GestureDetector(
                                behavior: HitTestBehavior.opaque,
                                onTap: () =>
                                    setState(() => _selectedYearIndex = i),
                                child: Column(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    AnimatedContainer(
                                      duration:
                                          const Duration(milliseconds: 160),
                                      height: plotHeight,
                                      margin: const EdgeInsets.symmetric(
                                        horizontal: 3,
                                      ),
                                      decoration: BoxDecoration(
                                        color: isSelected
                                            ? palette.primaryFg.withValues(
                                                alpha: context.isDarkMode
                                                    ? 0.08
                                                    : 0.05,
                                              )
                                            : Colors.transparent,
                                        borderRadius: BorderRadius.circular(8),
                                      ),
                                      alignment: Alignment.center,
                                      child: isGrouped
                                          ? Row(
                                              mainAxisSize: MainAxisSize.min,
                                              crossAxisAlignment:
                                                  CrossAxisAlignment.center,
                                              children: [
                                                for (
                                                  var b = 0;
                                                  b < bars.length;
                                                  b++
                                                ) ...[
                                                  if (b > 0)
                                                    const SizedBox(width: 3),
                                                  _buildSingleBar(
                                                    value: bars[b].value,
                                                    color: bars[b].color,
                                                    scale: scale,
                                                    plotHeight: plotHeight,
                                                    barWidth: groupedBarWidth,
                                                    palette: palette,
                                                  ),
                                                ],
                                              ],
                                            )
                                          : _buildSingleBar(
                                              value: singleValue,
                                              color: _metricColor(
                                                palette,
                                                _filter,
                                                value: singleValue,
                                              ),
                                              scale: scale,
                                              plotHeight: plotHeight,
                                              barWidth: singleBarWidth,
                                              showValueLabel: true,
                                              palette: palette,
                                            ),
                                    ),
                                    SizedBox(height: bottomLabelOffset),
                                    Text(
                                      y.year,
                                      maxLines: 1,
                                      style: TextStyle(
                                        fontSize: 11.5,
                                        fontWeight: isSelected
                                            ? FontWeight.w800
                                            : FontWeight.w600,
                                        color: isSelected
                                            ? palette.primaryFg
                                            : palette.textSecondary,
                                        fontFeatures: tabularFigures,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          );
                        }),
                      ),
                    ],
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildLegend(AppPalette palette) {
    final f = widget.financials;
    final items = <({String label, Color color})>[
      if (f.hasRevenue) (label: 'Revenue', color: palette.accent),
      if (f.hasProfit) (label: 'Profit', color: palette.success),
      if (f.hasNegativeProfit) (label: 'Loss', color: palette.error),
      if (f.hasTotalAssets) (label: 'Total Assets', color: palette.smeFg),
    ];

    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Wrap(
        spacing: 14,
        runSpacing: 6,
        alignment: WrapAlignment.center,
        children: items.map((item) {
          return Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 9,
                height: 9,
                decoration: BoxDecoration(
                  color: item.color,
                  borderRadius: BorderRadius.circular(2.5),
                ),
              ),
              const SizedBox(width: 5),
              Text(
                item.label,
                style: TextStyle(
                  fontSize: 11.2,
                  fontWeight: FontWeight.w600,
                  color: palette.textSecondary,
                ),
              ),
            ],
          );
        }).toList(),
      ),
    );
  }

  Widget _buildBreakdownRow({
    required AppPalette palette,
    required String label,
    required Color dotColor,
    required double? value,
    required double? yoyPct,
    String? subtitle,
    bool valueAsLoss = false,
  }) {
    final valueColor = value == null
        ? palette.textTertiary
        : (valueAsLoss ? palette.error : palette.textPrimary);

    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5.5),
      child: Row(
        children: [
          Container(
            width: 8,
            height: 8,
            decoration: BoxDecoration(
              color: dotColor,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            flex: 2,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                    color: palette.textSecondary,
                  ),
                ),
                if (subtitle != null)
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 10.2,
                      fontWeight: FontWeight.w500,
                      color: palette.textTertiary,
                      fontFeatures: tabularFigures,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          Flexible(
            flex: 3,
            child: FittedBox(
              fit: BoxFit.scaleDown,
              alignment: Alignment.centerRight,
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    value != null ? formatCrores(value) : '—',
                    maxLines: 1,
                    style: TextStyle(
                      fontSize: 12.8,
                      fontWeight: FontWeight.w700,
                      color: valueColor,
                      fontFeatures: tabularFigures,
                    ),
                  ),
                  if (yoyPct != null) ...[
                    const SizedBox(width: 6),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 5.5,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: yoyPct >= 0
                            ? palette.successLight
                            : palette.errorLight,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        _formatYoY(yoyPct),
                        maxLines: 1,
                        style: TextStyle(
                          fontSize: 9.8,
                          fontWeight: FontWeight.w700,
                          color: yoyPct >= 0 ? palette.success : palette.error,
                          fontFeatures: tabularFigures,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildYearBreakdown(AppPalette palette) {
    final years = widget.financials.years;
    final idx = _selectedYearIndex.clamp(0, years.length - 1);
    final current = years[idx];
    final previous = idx > 0 ? years[idx - 1] : null;
    final margin =
        (current.profit != null &&
            current.revenue != null &&
            current.revenue! > 0)
        ? (current.profit! / current.revenue!) * 100.0
        : null;

    return Container(
      margin: const EdgeInsets.only(top: 12),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: palette.surfaceSubtle,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: palette.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  '${current.year} Breakdown',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12.2,
                    fontWeight: FontWeight.w700,
                    color: palette.textPrimary,
                    fontFeatures: tabularFigures,
                  ),
                ),
              ),
              if (previous != null) ...[
                const SizedBox(width: 8),
                Flexible(
                  child: Text(
                    'YoY vs ${previous.year}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    textAlign: TextAlign.end,
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w500,
                      color: palette.textTertiary,
                      fontFeatures: tabularFigures,
                    ),
                  ),
                ),
              ],
            ],
          ),
          const SizedBox(height: 5),
          const Divider(height: 1),
          const SizedBox(height: 4),
          if (widget.financials.hasRevenue)
            _buildBreakdownRow(
              palette: palette,
              label: 'Revenue',
              dotColor: palette.accent,
              value: current.revenue,
              yoyPct: _yoyChange(current.revenue, previous?.revenue),
            ),
          if (widget.financials.hasProfit)
            _buildBreakdownRow(
              palette: palette,
              label: (current.profit ?? 0) < 0 ? 'Profit (Loss)' : 'Profit',
              dotColor: (current.profit ?? 0) < 0
                  ? palette.error
                  : palette.success,
              value: current.profit,
              yoyPct: _yoyChange(current.profit, previous?.profit),
              subtitle: margin != null
                  ? 'Net margin ${margin.toStringAsFixed(1)}%'
                  : null,
              valueAsLoss: (current.profit ?? 0) < 0,
            ),
          if (widget.financials.hasTotalAssets)
            _buildBreakdownRow(
              palette: palette,
              label: 'Total Assets',
              dotColor: palette.smeFg,
              value: current.totalAssets,
              yoyPct: _yoyChange(current.totalAssets, previous?.totalAssets),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final f = widget.financials;
    final sourceLabel = f.source == 'GROWW' ? 'Groww' : f.source;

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
                  Icons.assessment_outlined,
                  size: 19,
                  color: palette.primaryFg,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'Company Performance',
                    style: TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: palette.textPrimary,
                    ),
                  ),
                ),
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
                    f.unit == 'CR' ? '₹ Cr' : f.unit,
                    style: TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                      color: palette.textSecondary,
                    ),
                  ),
                ),
                const SizedBox(width: 6),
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
            _buildFilterSwitcher(palette),
            _buildChart(palette),
            if (_filter == _PerformanceFilter.all) _buildLegend(palette),
            _buildYearBreakdown(palette),
            const SizedBox(height: 8),
            Text(
              f.unit == 'CR'
                  ? 'All values in ₹ Cr • Tap any year to inspect'
                  : 'Tap any year to inspect',
              style: TextStyle(
                fontSize: 10.8,
                color: palette.textTertiary,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ChartGridPainter extends CustomPainter {
  final _AxisScale scale;
  final Color gridColor;
  final Color zeroLineColor;

  const _ChartGridPainter({
    required this.scale,
    required this.gridColor,
    required this.zeroLineColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final gridPaint = Paint()
      ..color = gridColor
      ..strokeWidth = 1;
    final zeroPaint = Paint()
      ..color = zeroLineColor
      ..strokeWidth = 1.25;

    final range = scale.range <= 0 ? 1.0 : scale.range;
    for (final tick in scale.ticks) {
      final y = ((scale.max - tick) / range) * size.height;
      final isZero = tick == 0;
      canvas.drawLine(
        Offset(0, y),
        Offset(size.width, y),
        isZero ? zeroPaint : gridPaint,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _ChartGridPainter oldDelegate) {
    return oldDelegate.scale.min != scale.min ||
        oldDelegate.scale.max != scale.max ||
        oldDelegate.scale.step != scale.step ||
        oldDelegate.gridColor != gridColor ||
        oldDelegate.zeroLineColor != zeroLineColor;
  }
}
