import 'package:flutter/material.dart';
import '../core/constants/app_colors.dart';
import '../core/models/ipo_model.dart';
import '../core/utils/formatters.dart';

class CompanyAvatar extends StatelessWidget {
  final String name;
  final double size;

  const CompanyAvatar({
    super.key,
    required this.name,
    this.size = 42,
  });

  @override
  Widget build(BuildContext context) {
    final color = companyAvatarColor(name, dark: context.isDarkMode);
    return Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: color.withValues(alpha: context.isDarkMode ? 0.16 : 0.1),
        borderRadius: BorderRadius.circular(size * 0.28),
        border: Border.all(
          color: color.withValues(alpha: context.isDarkMode ? 0.28 : 0.18),
        ),
      ),
      child: Text(
        companyMonogram(name),
        style: TextStyle(
          color: color,
          fontSize: size * 0.35,
          fontWeight: FontWeight.w800,
          letterSpacing: -0.3,
        ),
      ),
    );
  }
}

class BoardBadge extends StatelessWidget {
  final String issueType;

  const BoardBadge({super.key, required this.issueType});

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final isSme = issueType.toUpperCase() == 'SME';
    final fg = isSme ? palette.smeFg : palette.mainboardFg;
    final bg = isSme ? palette.smeBg : palette.mainboardBg;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(
        issueType.toUpperCase(),
        style: TextStyle(
          fontSize: 10,
          color: fg,
          fontWeight: FontWeight.w700,
          letterSpacing: 0.3,
        ),
      ),
    );
  }
}

class LifecycleBadge extends StatelessWidget {
  final IpoLifecycle lifecycle;

  const LifecycleBadge({super.key, required this.lifecycle});

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final (fg, bg, showDot) = switch (lifecycle) {
      IpoLifecycle.open => (palette.success, palette.successLight, true),
      IpoLifecycle.upcoming => (palette.accent, palette.upcomingBg, false),
      _ => (palette.textSecondary, palette.neutralLight, false),
    };

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (showDot) ...[
            Container(
              width: 6,
              height: 6,
              decoration: BoxDecoration(color: fg, shape: BoxShape.circle),
            ),
            const SizedBox(width: 5),
          ],
          Text(
            lifecycle.label,
            style: TextStyle(
              color: fg,
              fontSize: 11,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}

class StatusPill extends StatelessWidget {
  final AllotmentStatusEnum status;
  final int? shares;
  final int allottedPanCount;

  const StatusPill({
    super.key,
    required this.status,
    this.shares,
    this.allottedPanCount = 1,
  });

  @override
  Widget build(BuildContext context) {
    final visuals = statusVisuals(status, palette: context.palette);
    final String label;
    switch (status) {
      case AllotmentStatusEnum.allotted:
        final panSuffix =
            allottedPanCount > 1 ? ' ($allottedPanCount PANs)' : '';
        label = shares != null && shares! > 0
            ? '$shares SHARES ALLOTTED$panSuffix'
            : 'ALLOTTED$panSuffix';
      case AllotmentStatusEnum.notAllotted:
        label = 'NOT ALLOTTED';
      case AllotmentStatusEnum.pending:
        label = 'PENDING';
      case AllotmentStatusEnum.lookupFailed:
        label = 'LOOKUP FAILED';
      case AllotmentStatusEnum.notSupported:
        label = 'NOT SUPPORTED';
      case AllotmentStatusEnum.notApplied:
        label = 'NOT APPLIED';
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: BoxDecoration(
        color: visuals.bg,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: visuals.border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(visuals.icon, size: 13, color: visuals.fg),
          const SizedBox(width: 5),
          Flexible(
            child: Text(
              label,
              style: TextStyle(
                color: visuals.fg,
                fontSize: 11,
                fontWeight: FontWeight.w800,
                letterSpacing: 0.35,
                fontFeatures: tabularFigures,
              ),
              overflow: TextOverflow.ellipsis,
            ),
          ),
        ],
      ),
    );
  }
}
