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

  // Neutral surfaces & borders
  static const Color background = Color(0xFFF3F6FB); // Soft cool slate canvas
  static const Color surface = Colors.white;
  static const Color surfaceSubtle = Color(0xFFF8FAFC);
  static const Color textPrimary = Color(0xFF0F172A);
  static const Color textSecondary = Color(0xFF64748B);
  static const Color textTertiary = Color(0xFF94A3B8);
  static const Color border = Color(0xFFE2E8F0);
  static const Color borderSubtle = Color(0xFFEDF2F7);
  static const Color borderStrong = Color(0xFFCBD5E1);
}
