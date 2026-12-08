import 'dart:io';
import 'package:flutter/services.dart';

/// Carga las fuentes reales para que las capturas golden muestren el diseño tal como se ve en
/// el teléfono (por defecto, las pruebas usan una fuente de bloques).
Future<void> cargarFuentes() async {
  Future<void> familia(String nombre, List<String> archivos) async {
    final loader = FontLoader(nombre);
    for (final archivo in archivos) {
      loader.addFont(rootBundle.load('assets/fuentes/$archivo'));
    }
    await loader.load();
  }

  await familia('ArchivoCondensed', [
    'ArchivoCondensed-Bold.ttf',
    'ArchivoCondensed-ExtraBold.ttf',
  ]);
  await familia('Archivo', ['Archivo-SemiBold.ttf', 'Archivo-Bold.ttf']);
  await familia('Atkinson', [
    'AtkinsonHyperlegibleNext-Regular.ttf',
    'AtkinsonHyperlegibleNext-Medium.ttf',
    'AtkinsonHyperlegibleNext-SemiBold.ttf',
    'AtkinsonHyperlegibleNext-Bold.ttf',
  ]);
  // Íconos de Material desde el SDK de Flutter, si está disponible.
  final sdk = Platform.environment['FLUTTER_ROOT'];
  final iconos = sdk == null
      ? null
      : File(
          '$sdk/bin/cache/artifacts/material_fonts/materialicons-regular.otf',
        );
  if (iconos != null && iconos.existsSync()) {
    final loader = FontLoader('MaterialIcons')
      ..addFont(Future.value(ByteData.sublistView(iconos.readAsBytesSync())));
    await loader.load();
  }
}
