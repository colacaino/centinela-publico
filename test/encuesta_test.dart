import 'package:centinela/pantallas/encuesta_pantalla.dart';
import 'package:centinela/servicios/encuesta_servicio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

Future<void> _montar(WidgetTester tester, Widget widget) async {
  tester.view.physicalSize = const Size(390, 1600);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MaterialApp(home: Scaffold(body: widget)));
}

void main() {
  testWidgets('HU-26: no se envía sin responder las dos preguntas', (
    tester,
  ) async {
    (int, LlegadaAlarma, String)? enviado;
    await _montar(
      tester,
      EncuestaVista(
        descripcion: 'Evacuación',
        onEnviar: (supo, alarma, comentario) =>
            enviado = (supo, alarma, comentario),
      ),
    );
    FilledButton boton() => tester.widget<FilledButton>(
      find.byKey(const ValueKey('encuesta-enviar')),
    );
    expect(find.textContaining('anónima'), findsOneWidget);
    expect(boton().onPressed, isNull);
    await tester.tap(find.byKey(const ValueKey('supo-4')));
    await tester.pump();
    expect(boton().onPressed, isNull, reason: 'falta la alarma');
    await tester.tap(find.byKey(const ValueKey('alarma-tarde')));
    await tester.enterText(
      find.byKey(const ValueKey('encuesta-comentario')),
      'Sonó con retraso',
    );
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('encuesta-enviar')));
    expect(enviado, (4, LlegadaAlarma.tarde, 'Sonó con retraso'));
  });

  testWidgets('HU-26: el aviso invita a responder y abre la encuesta', (
    tester,
  ) async {
    var abierta = false;
    await _montar(
      tester,
      TarjetaEncuesta(
        descripcion: 'Evacuación',
        onResponder: () => abierta = true,
      ),
    );
    expect(find.text('¿Cómo te fue en «Evacuación»?'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('encuesta-aviso')));
    expect(abierta, isTrue);
  });

  test('los códigos de la alarma coinciden con el servidor', () {
    expect(LlegadaAlarma.values.map((opcion) => opcion.codigo), [
      'si',
      'tarde',
      'no_recibi',
      'no_aplica',
    ]);
  });
}
