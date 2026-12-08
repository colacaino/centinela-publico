// La app completa depende de Firebase, que no existe en estas pruebas. Por eso se
// prueba la parte visual de la emisión, separada de los servicios.

import 'package:centinela/core/configuracion.dart';
import 'package:centinela/core/modelos.dart';
import 'package:centinela/pantallas/diagnostico_pantalla.dart';
import 'package:centinela/pantallas/emision_pantalla.dart';
import 'package:centinela/servicios/envio_alerta.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

const _salas = [
  Sala(id: 'sala-id-101', nombre: 'Sala 101', active: true),
  Sala(id: 'sala-id-102', nombre: 'Sala 102', active: true),
];

VentanaSimulacro _ventana() => VentanaSimulacro(
  id: 'v-1',
  estado: 'ABIERTA',
  inicio: DateTime.now().subtract(const Duration(minutes: 5)),
  fin: DateTime.now().add(const Duration(hours: 1)),
  descripcion: 'Simulacro de prueba',
);

Widget _vista({
  void Function(String, Sala)? onEnviar,
  bool conRed = true,
  bool ventanaAbierta = true,
  EstadoEnvio estado = EstadoEnvio.inactivo,
  String? mensaje,
}) => MediaQuery(
  // La señal parpadea sin fin, como el LED; sin animaciones, pumpAndSettle puede terminar.
  data: const MediaQueryData(disableAnimations: true, size: Size(390, 1400)),
  child: MaterialApp(
    home: Scaffold(
      body: EmisionVista(
        nombreUsuario: 'Ana',
        salas: _salas,
        configuracion: const ConfiguracionSede(),
        conRed: conRed,
        ventana: ventanaAbierta ? _ventana() : null,
        estado: estado,
        mensaje: mensaje,
        ocupado: estado == EstadoEnvio.enviando,
        onEnviar: onEnviar ?? (_, _) {},
      ),
    ),
  ),
);

// Pantalla de teléfono alta (390 × 1400): la emisión rediseñada no cabe en los 800 × 600 de
// la prueba por defecto, y la lista solo construye lo visible.
Future<void> _montar(WidgetTester tester, Widget widget) async {
  tester.view.physicalSize = const Size(390, 1400);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(widget);
}

FilledButton _botonEnviar(WidgetTester tester) =>
    tester.widget<FilledButton>(find.byKey(const ValueKey('boton-enviar')));

Future<void> _elegirSala(WidgetTester tester, String nombre) async {
  await tester.tap(find.byKey(const ValueKey('selector-sala')));
  await tester.pumpAndSettle();
  await tester.tap(find.text(nombre).last);
  await tester.pumpAndSettle();
}

void main() {
  testWidgets(
    'muestra los niveles por urgencia y sin interruptor de simulacro',
    (tester) async {
      await _montar(tester, _vista());
      expect(find.text('Apoyo'), findsOneWidget);
      expect(find.text('Urgente'), findsOneWidget);
      expect(find.text('Crítico'), findsOneWidget);
      expect(find.text('Recibe: Inspectoría, Convivencia'), findsOneWidget);
      expect(find.byType(Switch), findsNothing);
      expect(find.textContaining('mergencia'), findsNothing);
    },
  );

  testWidgets('J5: sin sala y nivel no se puede enviar', (tester) async {
    await _montar(tester, _vista());
    expect(_botonEnviar(tester).onPressed, isNull);
    await tester.tap(find.byKey(const ValueKey('nivel-2')));
    await tester.pump();
    expect(_botonEnviar(tester).onPressed, isNull, reason: 'falta la sala');
    await _elegirSala(tester, 'Sala 102');
    expect(_botonEnviar(tester).onPressed, isNotNull);
  });

  testWidgets('CU-02: la confirmación muestra el nombre de la sala', (
    tester,
  ) async {
    String? nivelEnviado;
    Sala? salaEnviada;
    await _montar(
      tester,
      _vista(
        onEnviar: (nivel, sala) {
          nivelEnviado = nivel;
          salaEnviada = sala;
        },
      ),
    );
    await tester.tap(find.byKey(const ValueKey('nivel-3')));
    await tester.pump();
    await _elegirSala(tester, 'Sala 101');
    await tester.ensureVisible(find.byKey(const ValueKey('boton-enviar')));
    await tester.tap(find.byKey(const ValueKey('boton-enviar')));
    await tester.pumpAndSettle();
    expect(find.textContaining('Sala: Sala 101'), findsOneWidget);
    expect(find.textContaining('sala-id-101'), findsNothing);
    expect(nivelEnviado, isNull, reason: 'aún no se confirma');
    await tester.tap(find.text('Enviar alerta').last);
    await tester.pumpAndSettle();
    expect(nivelEnviado, '3');
    expect(salaEnviada?.id, 'sala-id-101');
  });

  testWidgets('HU-30: sin red lo avisa antes de enviar', (tester) async {
    await _montar(tester, _vista(conRed: false));
    expect(find.text('Sin conexión: usa el canal habitual.'), findsOneWidget);
  });

  testWidgets('HU-32: muestra el estado del envío', (tester) async {
    await _montar(
      tester,
      _vista(
        estado: EstadoEnvio.noEnviada,
        mensaje: 'No enviada: usa el canal habitual',
      ),
    );
    await tester.scrollUntilVisible(
      find.text('No enviada: usa el canal habitual'),
      100,
    );
    expect(find.text('No enviada: usa el canal habitual'), findsOneWidget);
  });

  testWidgets(
    'HU-36, CP-36: fuera de ventana dice usar el canal habitual y no emite',
    (tester) async {
      await _montar(tester, _vista(ventanaAbierta: false));
      expect(
        find.text('No hay simulacro abierto. Usa el canal habitual.'),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const ValueKey('nivel-2')));
      await tester.pump();
      expect(_botonEnviar(tester).onPressed, isNull);
      expect(
        find.byIcon(Icons.check_circle),
        findsNothing,
        reason: 'nivel sin elegir',
      );
    },
  );

  testWidgets('HU-36: dentro de la ventana muestra la marca de simulacro', (
    tester,
  ) async {
    await _montar(tester, _vista());
    expect(find.textContaining('Simulacro autorizado hasta'), findsOneWidget);
    expect(find.textContaining('No hay simulacro abierto'), findsNothing);
  });

  testWidgets('HU-22, CP-18: un permiso revocado se ve en rojo con su acción', (
    tester,
  ) async {
    var abierto = false;
    await _montar(
      tester,
      MaterialApp(
        home: Scaffold(
          body: DiagnosticoFila(
            titulo: 'Pantalla completa',
            correcto: false,
            detalleCorrecto: 'Permitida',
            detalleProblema: 'Sin permiso',
            accion: 'Abrir ajuste',
            onAccion: () => abierto = true,
          ),
        ),
      ),
    );
    expect(find.text('Sin permiso'), findsOneWidget);
    expect(find.byIcon(Icons.error), findsOneWidget);
    await tester.tap(find.text('Abrir ajuste'));
    expect(abierto, isTrue);
  });
}
