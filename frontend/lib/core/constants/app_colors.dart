import 'package:flutter/material.dart';

class AppColors {
  // Core brand palette aligned with the IPO Tracker icon
  static const Color primary = Color(0xFF102A63); // Deep Midnight Navy
  static const Color primaryLight = Color(0xFF1B3F8A); // Rich Royal Navy
  static const Color primaryDark = Color(0xFF081633); // Obsidian Navy
  static const Color accent = Color(0xFF2563EB); // Electric Blue
  static const Color accentSky = Color(0xFF0EA5E9); // Bright Sky Blue
  static const Color emerald = Color(0xFF10B981); // Icon Emerald

  // Semantic allotment status colors (AA contrast on light tints & white)
  static const Color success = Color(0xFF15803D); // Forest Emerald (Allotted)
  static const Color successLight = Color(0xFFDCFCE7);
  static const Color neutral = Color(0xFF475569); // Cool Slate (Not Allotted)
  static const Color neutralLight = Color(0xFFF1F5F9);
  static const Color warning = Color(0xFFB45309); // Deep Amber (Pending)
  static const Color warningBright = Color(0xFFD97706);
  static const Color warningLight = Color(0xFFFEF3C7);
  static const Color error = Color(0xFFDC2626); // Crimson (Lookup Failed)
  static const Color errorLight = Color(0xFFFEE2E2);
  static const Color info = Color(0xFF0369A1); // Deep Sky (Not Supported)
  static const Color infoLight = Color(0xFFE0F2FE);

  // Neutral surfaces & borders (Light)
  static const Color background = Color(0xFFF3F6FB); // Soft cool slate canvas
  static const Color surface = Colors.white;
  static const Color surfaceSubtle = Color(0xFFF8FAFC);
  static const Color segmentedTrack = Color(0xFFE8EEF7);
  static const Color textPrimary = Color(0xFF0F172A);
  static const Color textSecondary = Color(0xFF64748B);
  static const Color textTertiary = Color(0xFF94A3B8);
  static const Color border = Color(0xFFE2E8F0);
  static const Color borderSubtle = Color(0xFFEDF2F7);
  static const Color borderStrong = Color(0xFFCBD5E1);

  // Top bar (always black in light & dark modes)
  static const Color topBar = Colors.black;

  // Dark mode palette (pitch black background, neutral grey cards)
  static const Color darkBackground = Colors.black;
  static const Color darkSurface = Color(0xFF1E1E1E);
  static const Color darkSurfaceSubtle = Color(0xFF262626);
  static const Color darkSegmentedTrack = Color(0xFF2A2A2A);
  static const Color darkTextPrimary = Color(0xFFF5F5F5);
  static const Color darkTextSecondary = Color(0xFFA3A3A3);
  static const Color darkTextTertiary = Color(0xFF737373);
  static const Color darkBorder = Color(0xFF2E2E2E);
  static const Color darkBorderSubtle = Color(0xFF242424);
  static const Color darkBorderStrong = Color(0xFF404040);

  static const Color darkPrimaryFg = Color(0xFF60A5FA);
  static const Color darkAccent = Color(0xFF60A5FA);
  static const Color darkSuccess = Color(0xFF4ADE80);
  static const Color darkSuccessLight = Color(0xFF0D2B1F);
  static const Color darkNeutral = Color(0xFFD4D4D4);
  static const Color darkNeutralLight = Color(0xFF262626);
  static const Color darkWarning = Color(0xFFFBBF24);
  static const Color darkWarningBright = Color(0xFFF59E0B);
  static const Color darkWarningLight = Color(0xFF2D220B);
  static const Color darkError = Color(0xFFF87171);
  static const Color darkErrorLight = Color(0xFF311216);
  static const Color darkInfo = Color(0xFF38BDF8);
  static const Color darkInfoLight = Color(0xFF0C2538);
}

/// Theme-aware color tokens for Light and Dark modes.
class AppPalette extends ThemeExtension<AppPalette> {
  final Color background;
  final Color surface;
  final Color surfaceSubtle;
  final Color segmentedTrack;
  final Color textPrimary;
  final Color textSecondary;
  final Color textTertiary;
  final Color border;
  final Color borderSubtle;
  final Color borderStrong;
  final Color primaryFg;
  final Color primaryButtonBg;
  final Color accent;
  final Color success;
  final Color successLight;
  final Color neutral;
  final Color neutralLight;
  final Color warning;
  final Color warningBright;
  final Color warningLight;
  final Color error;
  final Color errorLight;
  final Color info;
  final Color infoLight;
  final Color smeFg;
  final Color smeBg;
  final Color mainboardFg;
  final Color mainboardBg;
  final Color upcomingBg;
  final Color skeletonBase;
  final Color skeletonHighlight;

  const AppPalette({
    required this.background,
    required this.surface,
    required this.surfaceSubtle,
    required this.segmentedTrack,
    required this.textPrimary,
    required this.textSecondary,
    required this.textTertiary,
    required this.border,
    required this.borderSubtle,
    required this.borderStrong,
    required this.primaryFg,
    required this.primaryButtonBg,
    required this.accent,
    required this.success,
    required this.successLight,
    required this.neutral,
    required this.neutralLight,
    required this.warning,
    required this.warningBright,
    required this.warningLight,
    required this.error,
    required this.errorLight,
    required this.info,
    required this.infoLight,
    required this.smeFg,
    required this.smeBg,
    required this.mainboardFg,
    required this.mainboardBg,
    required this.upcomingBg,
    required this.skeletonBase,
    required this.skeletonHighlight,
  });

  static const AppPalette light = AppPalette(
    background: AppColors.background,
    surface: AppColors.surface,
    surfaceSubtle: AppColors.surfaceSubtle,
    segmentedTrack: AppColors.segmentedTrack,
    textPrimary: AppColors.textPrimary,
    textSecondary: AppColors.textSecondary,
    textTertiary: AppColors.textTertiary,
    border: AppColors.border,
    borderSubtle: AppColors.borderSubtle,
    borderStrong: AppColors.borderStrong,
    primaryFg: AppColors.primary,
    primaryButtonBg: AppColors.primary,
    accent: AppColors.accent,
    success: AppColors.success,
    successLight: AppColors.successLight,
    neutral: AppColors.neutral,
    neutralLight: AppColors.neutralLight,
    warning: AppColors.warning,
    warningBright: AppColors.warningBright,
    warningLight: AppColors.warningLight,
    error: AppColors.error,
    errorLight: AppColors.errorLight,
    info: AppColors.info,
    infoLight: AppColors.infoLight,
    smeFg: Color(0xFF6D28D9),
    smeBg: Color(0xFFF3E8FF),
    mainboardFg: AppColors.primary,
    mainboardBg: Color(0xFFEFF6FF),
    upcomingBg: Color(0xFFDBEAFE),
    skeletonBase: Color(0xFFE2E8F0),
    skeletonHighlight: Color(0xFFF1F5F9),
  );

  static const AppPalette dark = AppPalette(
    background: AppColors.darkBackground,
    surface: AppColors.darkSurface,
    surfaceSubtle: AppColors.darkSurfaceSubtle,
    segmentedTrack: AppColors.darkSegmentedTrack,
    textPrimary: AppColors.darkTextPrimary,
    textSecondary: AppColors.darkTextSecondary,
    textTertiary: AppColors.darkTextTertiary,
    border: AppColors.darkBorder,
    borderSubtle: AppColors.darkBorderSubtle,
    borderStrong: AppColors.darkBorderStrong,
    primaryFg: AppColors.darkPrimaryFg,
    primaryButtonBg: AppColors.accent,
    accent: AppColors.darkAccent,
    success: AppColors.darkSuccess,
    successLight: AppColors.darkSuccessLight,
    neutral: AppColors.darkNeutral,
    neutralLight: AppColors.darkNeutralLight,
    warning: AppColors.darkWarning,
    warningBright: AppColors.darkWarningBright,
    warningLight: AppColors.darkWarningLight,
    error: AppColors.darkError,
    errorLight: AppColors.darkErrorLight,
    info: AppColors.darkInfo,
    infoLight: AppColors.darkInfoLight,
    smeFg: Color(0xFFC4B5FD),
    smeBg: Color(0xFF24173D),
    mainboardFg: Color(0xFF93C5FD),
    mainboardBg: Color(0xFF13233F),
    upcomingBg: Color(0xFF13233F),
    skeletonBase: Color(0xFF262626),
    skeletonHighlight: Color(0xFF333333),
  );

  static AppPalette of(BuildContext context) {
    final theme = Theme.of(context);
    return theme.extension<AppPalette>() ??
        (theme.brightness == Brightness.dark ? dark : light);
  }

  @override
  AppPalette copyWith({
    Color? background,
    Color? surface,
    Color? surfaceSubtle,
    Color? segmentedTrack,
    Color? textPrimary,
    Color? textSecondary,
    Color? textTertiary,
    Color? border,
    Color? borderSubtle,
    Color? borderStrong,
    Color? primaryFg,
    Color? primaryButtonBg,
    Color? accent,
    Color? success,
    Color? successLight,
    Color? neutral,
    Color? neutralLight,
    Color? warning,
    Color? warningBright,
    Color? warningLight,
    Color? error,
    Color? errorLight,
    Color? info,
    Color? infoLight,
    Color? smeFg,
    Color? smeBg,
    Color? mainboardFg,
    Color? mainboardBg,
    Color? upcomingBg,
    Color? skeletonBase,
    Color? skeletonHighlight,
  }) {
    return AppPalette(
      background: background ?? this.background,
      surface: surface ?? this.surface,
      surfaceSubtle: surfaceSubtle ?? this.surfaceSubtle,
      segmentedTrack: segmentedTrack ?? this.segmentedTrack,
      textPrimary: textPrimary ?? this.textPrimary,
      textSecondary: textSecondary ?? this.textSecondary,
      textTertiary: textTertiary ?? this.textTertiary,
      border: border ?? this.border,
      borderSubtle: borderSubtle ?? this.borderSubtle,
      borderStrong: borderStrong ?? this.borderStrong,
      primaryFg: primaryFg ?? this.primaryFg,
      primaryButtonBg: primaryButtonBg ?? this.primaryButtonBg,
      accent: accent ?? this.accent,
      success: success ?? this.success,
      successLight: successLight ?? this.successLight,
      neutral: neutral ?? this.neutral,
      neutralLight: neutralLight ?? this.neutralLight,
      warning: warning ?? this.warning,
      warningBright: warningBright ?? this.warningBright,
      warningLight: warningLight ?? this.warningLight,
      error: error ?? this.error,
      errorLight: errorLight ?? this.errorLight,
      info: info ?? this.info,
      infoLight: infoLight ?? this.infoLight,
      smeFg: smeFg ?? this.smeFg,
      smeBg: smeBg ?? this.smeBg,
      mainboardFg: mainboardFg ?? this.mainboardFg,
      mainboardBg: mainboardBg ?? this.mainboardBg,
      upcomingBg: upcomingBg ?? this.upcomingBg,
      skeletonBase: skeletonBase ?? this.skeletonBase,
      skeletonHighlight: skeletonHighlight ?? this.skeletonHighlight,
    );
  }

  @override
  AppPalette lerp(ThemeExtension<AppPalette>? other, double t) {
    if (other is! AppPalette) return this;
    return AppPalette(
      background: Color.lerp(background, other.background, t)!,
      surface: Color.lerp(surface, other.surface, t)!,
      surfaceSubtle: Color.lerp(surfaceSubtle, other.surfaceSubtle, t)!,
      segmentedTrack: Color.lerp(segmentedTrack, other.segmentedTrack, t)!,
      textPrimary: Color.lerp(textPrimary, other.textPrimary, t)!,
      textSecondary: Color.lerp(textSecondary, other.textSecondary, t)!,
      textTertiary: Color.lerp(textTertiary, other.textTertiary, t)!,
      border: Color.lerp(border, other.border, t)!,
      borderSubtle: Color.lerp(borderSubtle, other.borderSubtle, t)!,
      borderStrong: Color.lerp(borderStrong, other.borderStrong, t)!,
      primaryFg: Color.lerp(primaryFg, other.primaryFg, t)!,
      primaryButtonBg: Color.lerp(primaryButtonBg, other.primaryButtonBg, t)!,
      accent: Color.lerp(accent, other.accent, t)!,
      success: Color.lerp(success, other.success, t)!,
      successLight: Color.lerp(successLight, other.successLight, t)!,
      neutral: Color.lerp(neutral, other.neutral, t)!,
      neutralLight: Color.lerp(neutralLight, other.neutralLight, t)!,
      warning: Color.lerp(warning, other.warning, t)!,
      warningBright: Color.lerp(warningBright, other.warningBright, t)!,
      warningLight: Color.lerp(warningLight, other.warningLight, t)!,
      error: Color.lerp(error, other.error, t)!,
      errorLight: Color.lerp(errorLight, other.errorLight, t)!,
      info: Color.lerp(info, other.info, t)!,
      infoLight: Color.lerp(infoLight, other.infoLight, t)!,
      smeFg: Color.lerp(smeFg, other.smeFg, t)!,
      smeBg: Color.lerp(smeBg, other.smeBg, t)!,
      mainboardFg: Color.lerp(mainboardFg, other.mainboardFg, t)!,
      mainboardBg: Color.lerp(mainboardBg, other.mainboardBg, t)!,
      upcomingBg: Color.lerp(upcomingBg, other.upcomingBg, t)!,
      skeletonBase: Color.lerp(skeletonBase, other.skeletonBase, t)!,
      skeletonHighlight: Color.lerp(
        skeletonHighlight,
        other.skeletonHighlight,
        t,
      )!,
    );
  }
}

extension AppPaletteContext on BuildContext {
  AppPalette get palette => AppPalette.of(this);
  bool get isDarkMode => Theme.of(this).brightness == Brightness.dark;
}
