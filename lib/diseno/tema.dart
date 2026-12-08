import 'package:flutter/material.dart';
import 'tokens.dart';

/// Escala tipográfica en razón 1,25 (tercera mayor) sobre una base de 16, que es el tamaño
/// mínimo cómodo para leer de pie y con apuro.
TextTheme _texto(Color tinta, Color secundaria) {
  TextStyle t(
    String familia,
    double tamano,
    FontWeight peso, {
    double alto = 1.3,
    double espacio = 0,
    Color? color,
  }) => TextStyle(
    fontFamily: familia,
    fontSize: tamano,
    fontWeight: peso,
    height: alto,
    letterSpacing: espacio,
    color: color ?? tinta,
  );
  return TextTheme(
    displayLarge: t(
      Fuente.letrero,
      61,
      FontWeight.w800,
      alto: 1.0,
      espacio: -0.5,
    ),
    displayMedium: t(
      Fuente.letrero,
      49,
      FontWeight.w800,
      alto: 1.02,
      espacio: -0.3,
    ),
    displaySmall: t(Fuente.letrero, 39, FontWeight.w700, alto: 1.05),
    headlineLarge: t(
      Fuente.titulo,
      31,
      FontWeight.w700,
      alto: 1.15,
      espacio: -0.2,
    ),
    headlineMedium: t(Fuente.titulo, 25, FontWeight.w700, alto: 1.2),
    headlineSmall: t(Fuente.titulo, 20, FontWeight.w700, alto: 1.25),
    titleLarge: t(Fuente.titulo, 20, FontWeight.w600, alto: 1.25),
    titleMedium: t(Fuente.texto, 17, FontWeight.w600, alto: 1.3),
    titleSmall: t(Fuente.texto, 15, FontWeight.w600, alto: 1.3),
    bodyLarge: t(Fuente.texto, 17, FontWeight.w400, alto: 1.5),
    bodyMedium: t(Fuente.texto, 16, FontWeight.w400, alto: 1.5),
    bodySmall: t(
      Fuente.texto,
      14,
      FontWeight.w400,
      alto: 1.45,
      color: secundaria,
    ),
    labelLarge: t(Fuente.texto, 16, FontWeight.w600, alto: 1.2),
    labelMedium: t(Fuente.texto, 14, FontWeight.w600, alto: 1.2),
    labelSmall: t(
      Fuente.texto,
      13,
      FontWeight.w500,
      alto: 1.2,
      color: secundaria,
    ),
  );
}

ThemeData _tema({
  required Brightness brillo,
  required Color fondo,
  required Color superficie,
  required Color superficieAlta,
  required Color tinta,
  required Color secundaria,
  required Color borde,
}) {
  final esquema = ColorScheme(
    brightness: brillo,
    primary: Paleta.critico,
    onPrimary: Colors.white,
    primaryContainer: brillo == Brightness.light
        ? Paleta.criticoClaro
        : Paleta.criticoProfundo,
    onPrimaryContainer: brillo == Brightness.light
        ? Paleta.criticoProfundo
        : Colors.white,
    secondary: Paleta.pizarra,
    onSecondary: Colors.white,
    secondaryContainer: brillo == Brightness.light
        ? const Color(0xFFDDE3EA)
        : Paleta.pizarraSuave,
    onSecondaryContainer: tinta,
    tertiary: Paleta.salida,
    onTertiary: Colors.white,
    error: Paleta.critico,
    onError: Colors.white,
    surface: superficie,
    onSurface: tinta,
    onSurfaceVariant: secundaria,
    surfaceContainerLowest: fondo,
    surfaceContainerLow: fondo,
    surfaceContainer: superficie,
    surfaceContainerHigh: superficieAlta,
    surfaceContainerHighest: superficieAlta,
    outline: borde,
    outlineVariant: borde,
  );
  final texto = _texto(tinta, secundaria);
  final control = RoundedRectangleBorder(
    borderRadius: BorderRadius.circular(Curva.control),
  );
  final grande = WidgetStatePropertyAll(texto.labelLarge);
  return ThemeData(
    useMaterial3: true,
    brightness: brillo,
    colorScheme: esquema,
    fontFamily: Fuente.texto,
    textTheme: texto,
    scaffoldBackgroundColor: fondo,
    visualDensity: VisualDensity.standard,
    // Objetivos táctiles de al menos 48 dp, y 56 en las acciones principales.
    materialTapTargetSize: MaterialTapTargetSize.padded,
    appBarTheme: AppBarTheme(
      backgroundColor: fondo,
      foregroundColor: tinta,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: texto.headlineSmall,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: ButtonStyle(
        minimumSize: const WidgetStatePropertyAll(Size(64, 56)),
        shape: WidgetStatePropertyAll(control),
        textStyle: grande,
        backgroundColor: WidgetStateProperty.resolveWith(
          (estados) => estados.contains(WidgetState.disabled) ? borde : tinta,
        ),
        foregroundColor: WidgetStateProperty.resolveWith(
          (estados) => estados.contains(WidgetState.disabled)
              ? secundaria
              : (brillo == Brightness.light ? Colors.white : Paleta.pizarra),
        ),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: ButtonStyle(
        minimumSize: const WidgetStatePropertyAll(Size(64, 52)),
        shape: WidgetStatePropertyAll(control),
        textStyle: grande,
        foregroundColor: WidgetStatePropertyAll(tinta),
        side: WidgetStatePropertyAll(
          BorderSide(color: tinta.withValues(alpha: 0.4), width: 1.5),
        ),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: ButtonStyle(
        minimumSize: const WidgetStatePropertyAll(Size(48, 48)),
        textStyle: WidgetStatePropertyAll(texto.labelLarge),
        foregroundColor: WidgetStatePropertyAll(
          brillo == Brightness.light
              ? Paleta.criticoProfundo
              : const Color(0xFFFF9AA8),
        ),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: superficie,
      contentPadding: const EdgeInsets.symmetric(
        horizontal: Espacio.l,
        vertical: Espacio.l,
      ),
      labelStyle: texto.bodyMedium?.copyWith(color: secundaria),
      floatingLabelStyle: texto.labelMedium?.copyWith(color: tinta),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(Curva.control),
        borderSide: BorderSide(color: borde),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(Curva.control),
        borderSide: BorderSide(color: borde),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(Curva.control),
        borderSide: BorderSide(color: tinta, width: 2),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(Curva.control),
        borderSide: const BorderSide(color: Paleta.critico, width: 1.5),
      ),
    ),
    cardTheme: CardThemeData(
      color: superficie,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(Curva.placa),
        side: BorderSide(color: borde),
      ),
    ),
    dividerTheme: DividerThemeData(color: borde, thickness: 1, space: 1),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: superficie,
      indicatorColor: brillo == Brightness.light
          ? const Color(0xFFDDE3EA)
          : Paleta.pizarraSuave,
      height: 72,
      labelTextStyle: WidgetStatePropertyAll(texto.labelMedium),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: Paleta.pizarra,
      contentTextStyle: texto.bodyMedium?.copyWith(color: Colors.white),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(Curva.control),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: superficie,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(Curva.hoja),
      ),
      titleTextStyle: texto.headlineSmall,
      contentTextStyle: texto.bodyMedium,
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: tinta),
  );
}

abstract final class TemaCentinela {
  static final ThemeData claro = _tema(
    brillo: Brightness.light,
    fondo: Paleta.tiza,
    superficie: Paleta.papel,
    superficieAlta: const Color(0xFFE8ECF0),
    tinta: Paleta.pizarra,
    secundaria: Paleta.grafito,
    borde: Paleta.borde,
  );

  static final ThemeData oscuro = _tema(
    brillo: Brightness.dark,
    fondo: Paleta.pizarraProfunda,
    superficie: Paleta.pizarra,
    superficieAlta: Paleta.pizarraSuave,
    tinta: Paleta.tiza,
    secundaria: const Color(0xFFAEB8C4),
    borde: Paleta.bordeOscuro,
  );
}
