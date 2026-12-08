import 'package:flutter/material.dart';

/// Sistema de diseño «Señal y pizarra» (ADR-033).
///
/// El color solo comunica significado, como en la señalética de seguridad: amarillo, naranja y
/// rojo son la urgencia de la alerta; verde, que alguien atiende (condición segura); pizarra y
/// tiza son neutros. Ningún color se usa para decorar. Los mismos valores viven en
/// `web-admin/src/app/globals.css`.
abstract final class Paleta {
  // Neutros: la pizarra y la tiza de la sala de clases.
  static const pizarra = Color(0xFF1E2A3A);
  static const pizarraProfunda = Color(0xFF17212E);
  static const pizarraSuave = Color(0xFF2A3849);
  static const tiza = Color(0xFFF2F4F6);
  static const papel = Color(0xFFFFFFFF);
  static const grafito = Color(0xFF4B5868);
  static const niebla = Color(0xFF7A8594);
  static const borde = Color(0xFFD5DBE2);
  static const bordeOscuro = Color(0xFF3A4A5E);

  // Urgencia (Informe 2, Tabla 16). Apoyo usa tinta sobre amarillo, como un letrero de
  // precaución; Urgente y Crítico usan texto blanco con contraste AA.
  static const apoyo = Color(0xFFF2B33D);
  static const urgente = Color(0xFFC4470F);
  static const critico = Color(0xFFC8102E);
  static const criticoProfundo = Color(0xFF9D0C24);

  // Condición segura: alguien atiende o el ciclo terminó bien.
  static const salida = Color(0xFF1F7A4D);
  static const salidaClara = Color(0xFFE2F2E9);

  // Fondos suaves para avisos en pantalla, siempre con su texto oscuro.
  static const apoyoClaro = Color(0xFFFDF1D8);
  static const urgenteClaro = Color(0xFFFBE6DB);
  static const criticoClaro = Color(0xFFFBE3E6);
}

/// Espaciado en múltiplos de 4.
abstract final class Espacio {
  static const xs = 4.0;
  static const s = 8.0;
  static const m = 12.0;
  static const l = 16.0;
  static const xl = 24.0;
  static const xxl = 32.0;
  static const xxxl = 48.0;
}

/// Radios por jerarquía: las placas (información fija) casi rectas, los controles más
/// redondos, la señal circular.
abstract final class Curva {
  static const placa = 4.0;
  static const control = 12.0;
  static const hoja = 20.0;
}

/// Familias tipográficas (ver pubspec.yaml).
abstract final class Fuente {
  /// Letrero de puerta: el nombre de la sala, lo primero que se necesita saber.
  static const letrero = 'ArchivoCondensed';

  /// Títulos.
  static const titulo = 'Archivo';

  /// Texto e interfaz: diseñada por el Braille Institute para máxima legibilidad.
  static const texto = 'Atkinson';
}

/// Nivel de urgencia con su color, su texto y su color de texto.
enum Nivel {
  apoyo(
    '1',
    'Apoyo',
    'Necesito apoyo de inspectoría',
    Paleta.apoyo,
    Paleta.pizarra,
    Paleta.apoyoClaro,
  ),
  urgente(
    '2',
    'Urgente',
    'Situación que requiere ayuda pronto',
    Paleta.urgente,
    Colors.white,
    Paleta.urgenteClaro,
  ),
  critico(
    '3',
    'Crítico',
    'Riesgo inmediato: avisa a todos los responsables',
    Paleta.critico,
    Colors.white,
    Paleta.criticoClaro,
  );

  const Nivel(
    this.codigo,
    this.etiqueta,
    this.descripcion,
    this.color,
    this.sobreColor,
    this.claro,
  );

  final String codigo;
  final String etiqueta;
  final String descripcion;
  final Color color;
  final Color sobreColor;
  final Color claro;

  static Nivel desde(String codigo) => Nivel.values.firstWhere(
    (nivel) => nivel.codigo == codigo,
    orElse: () => Nivel.critico,
  );
}
