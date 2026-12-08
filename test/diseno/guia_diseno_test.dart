import 'package:centinela/core/modelos.dart';
import 'package:centinela/diseno/componentes.dart';
import 'package:centinela/diseno/tema.dart';
import 'package:centinela/diseno/tokens.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'cargar_fuentes.dart';

/// Guía visual del sistema «Señal y pizarra». Genera capturas en test/diseno/goldens/ con
/// `flutter test --update-goldens test/diseno`; sin esa opción, compara contra ellas.
class _Guia extends StatelessWidget {
  const _Guia();

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    final esquema = Theme.of(context).colorScheme;
    return Scaffold(
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(Espacio.l),
          children: [
            const MarcaCentinela(),
            const SizedBox(height: Espacio.l),
            const FranjaSimulacro(
              texto: 'Simulacro autorizado hasta las 11:30',
            ),
            const SizedBox(height: Espacio.s),
            const FranjaSimulacro(
              texto: 'Sin simulacro abierto: usa el canal habitual',
              abierta: false,
            ),
            const SizedBox(height: Espacio.xl),
            Text('Desde', style: texto.bodySmall),
            const PlacaSala(
              nombre: 'Sala 204',
              detalle: 'Segundo piso, pabellón B',
            ),
            const SizedBox(height: Espacio.xl),
            for (final nivel in Nivel.values) ...[
              Material(
                color: nivel.color,
                borderRadius: BorderRadius.circular(Curva.control),
                child: Padding(
                  padding: const EdgeInsets.all(Espacio.l),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              nivel.etiqueta,
                              style: texto.headlineSmall?.copyWith(
                                color: nivel.sobreColor,
                              ),
                            ),
                            Text(
                              nivel.descripcion,
                              style: texto.bodyMedium?.copyWith(
                                color: nivel.sobreColor,
                              ),
                            ),
                          ],
                        ),
                      ),
                      Senal(color: nivel.sobreColor, tamano: 12),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: Espacio.s),
            ],
            const SizedBox(height: Espacio.l),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(Espacio.l),
                child: Wrap(
                  spacing: Espacio.l,
                  runSpacing: Espacio.m,
                  children: [
                    for (final estado in EstadoIncidente.values)
                      EstadoAlerta(estado: estado, nivel: Nivel.urgente),
                  ],
                ),
              ),
            ),
            const SizedBox(height: Espacio.l),
            Container(
              padding: const EdgeInsets.all(Espacio.l),
              decoration: BoxDecoration(
                color: Paleta.urgente,
                borderRadius: BorderRadius.circular(Curva.hoja),
              ),
              child: Row(
                children: [
                  const Expanded(
                    child: PlacaSala(
                      nombre: 'Sala 204',
                      detalle: 'Emitida por Ana Rojas, 10:42',
                      color: Colors.white,
                    ),
                  ),
                  AnilloTiempo(
                    restante: const Duration(seconds: 63),
                    total: const Duration(seconds: 90),
                    tamano: 76,
                  ),
                ],
              ),
            ),
            const SizedBox(height: Espacio.l),
            const TextField(
              decoration: InputDecoration(labelText: 'Correo institucional'),
            ),
            const SizedBox(height: Espacio.m),
            FilledButton(onPressed: () {}, child: const Text('Ingresar')),
            const SizedBox(height: Espacio.s),
            OutlinedButton(
              onPressed: () {},
              child: const Text('Enviar el correo de verificación'),
            ),
            TextButton(
              onPressed: () {},
              child: const Text('¿Olvidaste tu contraseña?'),
            ),
            Text(
              'Atiende: Pedro Soto (Inspectoría)',
              style: texto.bodySmall?.copyWith(color: esquema.onSurfaceVariant),
            ),
          ],
        ),
      ),
    );
  }
}

void main() {
  setUpAll(cargarFuentes);

  for (final (nombre, tema) in [
    ('claro', TemaCentinela.claro),
    ('oscuro', TemaCentinela.oscuro),
  ]) {
    testWidgets('guía de diseño en modo $nombre', (tester) async {
      tester.view.physicalSize = const Size(1170, 3000);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(
        MediaQuery(
          data: const MediaQueryData(disableAnimations: true),
          child: MaterialApp(
            debugShowCheckedModeBanner: false,
            theme: tema,
            home: const _Guia(),
          ),
        ),
      );
      await tester.pump(const Duration(milliseconds: 100));
      await expectLater(
        find.byType(_Guia),
        matchesGoldenFile('goldens/guia_$nombre.png'),
      );
    });
  }
}
