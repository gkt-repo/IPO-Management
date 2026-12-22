import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import '../constants/app_colors.dart';
import '../models/ipo_model.dart';

const List<FontFeature> tabularFigures = [FontFeature.tabularFigures()];

final NumberFormat _inr0 = NumberFormat.currency(
  locale: 'en_IN',
  symbol: '₹',
  decimalDigits: 0,
);

final NumberFormat _inr2 = NumberFormat.currency(
  locale: 'en_IN',
  symbol: '₹',
  decimalDigits: 2,
);

String formatInr(num value, {int decimals = 0}) {
  return decimals == 0 ? _inr0.format(value) : _inr2.format(value);
}

String formatSignedInr(num value, {int decimals = 0}) {
  final prefix = value >= 0 ? '+' : '-';
  return '$prefix${formatInr(value.abs(), decimals: decimals)}';
}

final NumberFormat _inNum0 = NumberFormat.decimalPattern('en_IN');
final NumberFormat _inNum2 = NumberFormat('#,##,##0.00', 'en_IN');

/// Formats an IPO issue size (in INR rupees) into Cr / L notation,
/// e.g. 3067200000 -> "₹306.72 Cr", 11000000000 -> "₹1,100 Cr".
String formatIssueSize(num rupees) {
  if (rupees >= 10000000) {
    final crores = rupees / 10000000;
    final formatted = crores % 1 == 0
        ? _inNum0.format(crores.round())
        : _inNum2.format(crores);
    return '₹$formatted Cr';
  }
  if (rupees >= 100000) {
    final lakhs = rupees / 100000;
    final formatted = lakhs % 1 == 0
        ? _inNum0.format(lakhs.round())
        : _inNum2.format(lakhs);
    return '₹$formatted L';
  }
  return formatInr(rupees);
}

/// Formats a subscription multiplier (e.g. 12.4316 -> "12.43x", 124.5 -> "124.5x").
String formatSubscriptionTimes(num times) {
  final value = times.toDouble();
  if (value >= 100) {
    return '${value.toStringAsFixed(1)}x';
  }
  return '${value.toStringAsFixed(2)}x';
}

/// Formats a share count with Indian grouping (e.g. 749000 -> "7,49,000").
String formatShareCount(num count) {
  return _inNum0.format(count.round());
}

String _trimTrailingZeros(num value, int maxDecimals) {
  var text = value.toStringAsFixed(maxDecimals);
  if (text.contains('.')) {
    text = text.replaceFirst(RegExp(r'\.?0+$'), '');
  }
  return text;
}

/// Formats a financial figure already denominated in INR Crores.
/// e.g. 223.19 -> "₹223.19 Cr", -1214.79 -> "-₹1,214.79 Cr",
/// compact 1500 -> "₹1.5K", compact -6000 -> "-₹6K".
String formatCrores(num value, {bool compact = false}) {
  final isNeg = value < 0;
  final absVal = value.abs();
  final sign = isNeg ? '-' : '';

  if (compact) {
    if (absVal == 0) return '₹0';
    if (absVal >= 100000) {
      return '$sign₹${_trimTrailingZeros(absVal / 100000, 1)}L';
    }
    if (absVal >= 1000) {
      return '$sign₹${_trimTrailingZeros(absVal / 1000, 1)}K';
    }
    if (absVal >= 100) {
      return '$sign₹${absVal.round()}';
    }
    return '$sign₹${_trimTrailingZeros(absVal, absVal < 1 ? 2 : 1)}';
  }

  final formatted = absVal % 1 == 0
      ? _inNum0.format(absVal.round())
      : _inNum2.format(absVal);
  return '$sign₹$formatted Cr';
}

String formatRegistrar(String? raw) {
  final value = (raw ?? '').trim();
  if (value.isEmpty) return 'Registrar';
  switch (value.toUpperCase()) {
    case 'KFINTECH':
    case 'KFIN':
    case 'KARVY':
      return 'KFintech';
    case 'MUFG_INTIME':
    case 'MUFG':
    case 'LINKINTIME':
    case 'LINK_INTIME':
      return 'MUFG Intime';
    case 'BIGSHARE':
      return 'Bigshare';
    case 'MAASHITLA':
      return 'Maashitla';
    case 'SKYLINE':
      return 'Skyline';
    case 'CAMEO':
      return 'Cameo';
    case 'PURVA':
      return 'Purva';
    case 'CDSL':
      return 'CDSL';
    case 'NSDL':
      return 'NSDL';
    case 'UNKNOWN':
      return 'Unknown';
    default:
      return value
          .split(RegExp(r'[_\s-]+'))
          .where((part) => part.isNotEmpty)
          .map(
            (part) =>
                part[0].toUpperCase() +
                (part.length > 1 ? part.substring(1).toLowerCase() : ''),
          )
          .join(' ');
  }
}

({Color fg, Color bg, Color border, IconData icon}) statusVisuals(
  AllotmentStatusEnum status, {
  AppPalette? palette,
}) {
  final p = palette ?? AppPalette.light;
  return switch (status) {
    AllotmentStatusEnum.allotted => (
      fg: p.success,
      bg: p.successLight,
      border: p.success.withValues(alpha: 0.28),
      icon: Icons.check_circle_rounded,
    ),
    AllotmentStatusEnum.notAllotted => (
      fg: p.neutral,
      bg: p.neutralLight,
      border: p.neutral.withValues(alpha: 0.22),
      icon: Icons.cancel_rounded,
    ),
    AllotmentStatusEnum.pending => (
      fg: p.warning,
      bg: p.warningLight,
      border: p.warningBright.withValues(alpha: 0.28),
      icon: Icons.schedule_rounded,
    ),
    AllotmentStatusEnum.lookupFailed => (
      fg: p.error,
      bg: p.errorLight,
      border: p.error.withValues(alpha: 0.26),
      icon: Icons.error_outline_rounded,
    ),
    AllotmentStatusEnum.notSupported => (
      fg: p.info,
      bg: p.infoLight,
      border: p.info.withValues(alpha: 0.26),
      icon: Icons.info_outline_rounded,
    ),
    AllotmentStatusEnum.notApplied => (
      fg: p.textSecondary,
      bg: p.neutralLight,
      border: p.border,
      icon: Icons.remove_circle_outline_rounded,
    ),
  };
}

String formatBiddingLabel(IpoItemModel ipo, {DateTime? now}) {
  final current = now ?? DateTime.now();
  final lifecycle = ipo.lifecycleAt(current);
  final date = lifecycle == IpoLifecycle.upcoming ? ipo.opensAt : ipo.closesAt;
  if (date == null) {
    return lifecycle == IpoLifecycle.closed
        ? 'Bidding closed'
        : 'Dates unavailable';
  }
  final istDate = inIndia(date);
  final istNow = inIndia(current);
  final dateDay = DateTime.utc(istDate.year, istDate.month, istDate.day);
  final nowDay = DateTime.utc(istNow.year, istNow.month, istNow.day);
  final dayDiff = dateDay.difference(nowDay).inDays;

  final timeStr = DateFormat('h:mm a').format(istDate);
  if (lifecycle == IpoLifecycle.closed) {
    return 'Closed ${DateFormat('d MMM yyyy').format(istDate)}';
  }
  final verb = lifecycle == IpoLifecycle.upcoming ? 'Opens' : 'Closes';
  if (dayDiff == 0) {
    return '$verb today, $timeStr IST';
  }
  if (dayDiff == 1) {
    return '$verb tomorrow, $timeStr IST';
  }
  return '$verb ${DateFormat('d MMM, h:mm a').format(istDate)} IST';
}

String? formatUrgencyCue(IpoItemModel ipo, {DateTime? now}) {
  final current = now ?? DateTime.now();
  final lifecycle = ipo.lifecycleAt(current);
  if (lifecycle == IpoLifecycle.open && ipo.closesAt != null) {
    final istClose = inIndia(ipo.closesAt!);
    final istNow = inIndia(current);
    final dayDiff = DateTime.utc(istClose.year, istClose.month, istClose.day)
        .difference(DateTime.utc(istNow.year, istNow.month, istNow.day))
        .inDays;
    if (dayDiff == 0) return 'Last day';
    if (dayDiff == 1) return '1d left';
    if (dayDiff > 1 && dayDiff <= 7) return '${dayDiff}d left';
  }
  if (lifecycle == IpoLifecycle.upcoming && ipo.opensAt != null) {
    final istOpen = inIndia(ipo.opensAt!);
    final istNow = inIndia(current);
    final dayDiff = DateTime.utc(istOpen.year, istOpen.month, istOpen.day)
        .difference(DateTime.utc(istNow.year, istNow.month, istNow.day))
        .inDays;
    if (dayDiff == 0) return 'Today';
    if (dayDiff == 1) return 'Tomorrow';
    if (dayDiff > 1 && dayDiff <= 14) return 'In ${dayDiff}d';
  }
  return null;
}

String formatDateShort(DateTime date) {
  return DateFormat('d MMM').format(inIndia(date));
}

String formatDateFull(DateTime date) {
  return DateFormat('d MMM yyyy').format(inIndia(date));
}

String companyMonogram(String name) {
  final skip = {
    'LIMITED',
    'LTD',
    'PRIVATE',
    'PVT',
    'INDIA',
    'INDIAN',
    'OF',
    'AND',
    'THE',
    '&',
    'CO',
    'COMPANY',
    'CORP',
    'CORPORATION',
    'PLC',
    'LLP',
  };
  final words = name
      .toUpperCase()
      .replaceAll(RegExp(r'[^A-Z0-9\s]'), ' ')
      .split(RegExp(r'\s+'))
      .where((w) => w.isNotEmpty && !skip.contains(w))
      .toList();
  if (words.isEmpty) {
    final clean = name.trim();
    return clean.isEmpty ? 'IP' : clean.substring(0, clean.length.clamp(1, 2)).toUpperCase();
  }
  if (words.length == 1) {
    final w = words.first;
    return w.substring(0, w.length.clamp(1, 2));
  }
  return '${words[0][0]}${words[1][0]}';
}

const List<Color> _avatarPalette = [
  Color(0xFF1E3A8A), // Navy
  Color(0xFF0F766E), // Teal
  Color(0xFF4338CA), // Indigo
  Color(0xFF0369A1), // Sky
  Color(0xFF1D4ED8), // Blue
  Color(0xFF6D28D9), // Violet
  Color(0xFF047857), // Emerald
  Color(0xFF334155), // Slate
];

const List<Color> _avatarPaletteDark = [
  Color(0xFF60A5FA), // Blue
  Color(0xFF2DD4BF), // Teal
  Color(0xFF818CF8), // Indigo
  Color(0xFF38BDF8), // Sky
  Color(0xFF93C5FD), // Light Blue
  Color(0xFFA78BFA), // Violet
  Color(0xFF34D399), // Emerald
  Color(0xFF94A3B8), // Slate
];

Color companyAvatarColor(String seed, {bool dark = false}) {
  var hash = 0;
  for (var i = 0; i < seed.length; i++) {
    hash = ((hash * 31) + seed.codeUnitAt(i)) & 0x7fffffff;
  }
  final palette = dark ? _avatarPaletteDark : _avatarPalette;
  return palette[hash % palette.length];
}

String extractHost(String url) {
  final uri = Uri.tryParse(url);
  if (uri == null || uri.host.isEmpty) return url;
  return uri.host;
}

class UpperCaseTextFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    return newValue.copyWith(
      text: newValue.text.toUpperCase(),
      selection: newValue.selection,
    );
  }
}

final RegExp indianPanRegex = RegExp(r'^[A-Z]{5}[0-9]{4}[A-Z]{1}$');
