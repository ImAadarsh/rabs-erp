import 'package:flutter/material.dart';

/// RABS brand: deep crimson + gold on warm charcoal ink (matches rabs-panels).
class RabsTheme {
  static const brand = Color(0xFFA31F24); // crimson 500
  static const brandDark = Color(0xFF8E1B1F); // crimson 600
  static const brandDeep = Color(0xFF75161A); // crimson 700
  static const gold = Color(0xFFD4AF37);
  static const goldWarm = Color(0xFFE8A33D);
  static const ink = Color(0xFF141111);
  static const charcoal = Color(0xFF262222);
  static const surface = Color(0xFFFAF7F5);
  static const card = Color(0xFFFFFFFF);

  static ThemeData light() {
    final scheme = ColorScheme.fromSeed(
      seedColor: brand,
      primary: brand,
      secondary: gold,
      surface: surface,
      brightness: Brightness.light,
    ).copyWith(
      primary: brand,
      onPrimary: Colors.white,
      secondary: gold,
      onSecondary: ink,
      tertiary: goldWarm,
      error: const Color(0xFFB91C1C),
    );
    return ThemeData(
      useMaterial3: true,
      visualDensity: VisualDensity.standard,
      materialTapTargetSize: MaterialTapTargetSize.padded,
      colorScheme: scheme,
      scaffoldBackgroundColor: surface,
      appBarTheme: const AppBarTheme(
        centerTitle: false,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        backgroundColor: Colors.white,
        foregroundColor: ink,
        titleTextStyle: TextStyle(color: ink, fontWeight: FontWeight.w800, fontSize: 18),
      ),
      cardTheme: CardThemeData(
        elevation: 0,
        color: card,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: brand.withValues(alpha: 0.08)),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: Colors.white,
        isDense: false,
        // Label always sits on the border: it can never overlap hint text or a typed value,
        // inside dialogs, bottom sheets or scroll views (use FormStack for spacing).
        floatingLabelBehavior: FloatingLabelBehavior.always,
        floatingLabelAlignment: FloatingLabelAlignment.start,
        labelStyle: TextStyle(color: charcoal.withValues(alpha: 0.75), fontWeight: FontWeight.w600),
        floatingLabelStyle: const TextStyle(color: brandDark, fontWeight: FontWeight.w800),
        hintStyle: TextStyle(color: Colors.grey.shade500, fontWeight: FontWeight.w400),
        helperStyle: TextStyle(color: Colors.grey.shade700, fontSize: 12),
        helperMaxLines: 2,
        errorMaxLines: 2,
        alignLabelWithHint: true,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: charcoal.withValues(alpha: 0.25))),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: charcoal.withValues(alpha: 0.25))),
        disabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide(color: charcoal.withValues(alpha: 0.12))),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: brand, width: 1.8),
        ),
        errorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFFB91C1C))),
        focusedErrorBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Color(0xFFB91C1C), width: 1.8)),
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        titleTextStyle: const TextStyle(color: ink, fontWeight: FontWeight.w800, fontSize: 20),
        contentTextStyle: TextStyle(color: charcoal.withValues(alpha: 0.9), fontSize: 15, height: 1.4),
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: Colors.white,
        surfaceTintColor: Colors.transparent,
        showDragHandle: true,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(22))),
      ),
      chipTheme: ChipThemeData(
        side: BorderSide(color: brand.withValues(alpha: 0.18)),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
        labelStyle: const TextStyle(fontWeight: FontWeight.w700),
      ),
      listTileTheme: const ListTileThemeData(minVerticalPadding: 8),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: brandDark,
          minimumSize: const Size(48, 44),
          textStyle: const TextStyle(fontWeight: FontWeight.w800),
        ),
      ),
      segmentedButtonTheme: SegmentedButtonThemeData(
        style: ButtonStyle(
          minimumSize: const WidgetStatePropertyAll(Size(48, 44)),
          backgroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? brand.withValues(alpha: 0.12) : Colors.white),
          foregroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? brandDark : charcoal),
        ),
      ),
      navigationRailTheme: NavigationRailThemeData(
        backgroundColor: Colors.white,
        indicatorColor: brand.withValues(alpha: 0.12),
        selectedIconTheme: const IconThemeData(color: brand),
        selectedLabelTextStyle: const TextStyle(color: brandDark, fontWeight: FontWeight.w800, fontSize: 12),
        unselectedLabelTextStyle: TextStyle(color: charcoal.withValues(alpha: 0.7), fontWeight: FontWeight.w600, fontSize: 12),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: brand,
          foregroundColor: Colors.white,
          disabledBackgroundColor: brand.withValues(alpha: 0.35),
          minimumSize: const Size(64, 52),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          textStyle: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15, letterSpacing: 0.2),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: brandDark,
          side: BorderSide(color: brand.withValues(alpha: 0.35)),
          minimumSize: const Size(64, 50),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: Colors.white,
        indicatorColor: brand.withValues(alpha: 0.12),
        labelTextStyle: WidgetStateProperty.resolveWith((s) {
          final selected = s.contains(WidgetState.selected);
          return TextStyle(
            fontSize: 12,
            fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
            color: selected ? brandDark : charcoal.withValues(alpha: 0.65),
          );
        }),
        iconTheme: WidgetStateProperty.resolveWith((s) {
          final selected = s.contains(WidgetState.selected);
          return IconThemeData(color: selected ? brand : charcoal.withValues(alpha: 0.55));
        }),
      ),
      snackBarTheme: SnackBarThemeData(
        backgroundColor: charcoal,
        contentTextStyle: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
      progressIndicatorTheme: const ProgressIndicatorThemeData(color: brand),
      floatingActionButtonTheme: const FloatingActionButtonThemeData(
        backgroundColor: brand,
        foregroundColor: Colors.white,
      ),
      dividerTheme: DividerThemeData(color: brand.withValues(alpha: 0.08), thickness: 1),
    );
  }

  static Color statusColor(String? hex, {Color fallback = brand}) {
    if (hex == null || hex.isEmpty) return fallback;
    final h = hex.replaceFirst('#', '');
    if (h.length != 6) return fallback;
    return Color(int.parse('FF$h', radix: 16));
  }
}

class RabsBrand {
  static const name = 'RABS Carpets & Furniture';
  static const shortName = 'RABS';
  static const tagline = 'Turning Houses Into Homes';
  static const phone = '07774 596 596';
  static const address = '194 Waterloo Road, Stoke-on-Trent ST6 3HF';

  /// Circle mark (same as favicon) — use everywhere in the app UI.
  static const logo = 'assets/brand/rabs-circle.png';
  static const logoCompact = 'assets/brand/rabs-circle.png';
  static const badge = 'assets/brand/rabs-circle.png';
  static const logoWordmark = 'assets/brand/rabs-logo.png';
}
