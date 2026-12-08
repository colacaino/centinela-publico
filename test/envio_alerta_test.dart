import 'package:centinela/servicios/envio_alerta.dart';
import 'package:centinela/servicios/intentos_servicio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Reloj de prueba: las esperas avanzan el tiempo sin demorar la prueba.
class _Reloj {
  DateTime actual = DateTime.fromMillisecondsSinceEpoch(1000000);
  DateTime ahora() => actual;
  Future<void> esperar(Duration duracion) async {
    actual = actual.add(duracion);
  }
}

class _Llamada {
  _Llamada(this.clave, this.retraso, this.tiempoMaximo);
  final String clave;
  final int? retraso;
  final Duration tiempoMaximo;
}

void main() {
  late _Reloj reloj;
  late ColaIntentos cola;
  late List<_Llamada> llamadas;
  late List<EstadoEnvio> estados;

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    reloj = _Reloj();
    cola = ColaIntentos('uid-prueba');
    llamadas = [];
    estados = [];
  });

  EnvioAlertaControlador controlador({
    required Future<void> Function(int intento) respuesta,
    bool Function()? hayRed,
  }) {
    final envio = EnvioAlertaControlador(
      crear:
          ({
            required nivel,
            required salaId,
            required clave,
            required tiempoMaximo,
            retrasoSeg,
          }) async {
            llamadas.add(_Llamada(clave, retrasoSeg, tiempoMaximo));
            await respuesta(llamadas.length);
          },
      hayRed: () async => hayRed?.call() ?? true,
      cola: cola,
      ahora: reloj.ahora,
      esperar: reloj.esperar,
      generarClave: () => 'clave-fija-0001',
    );
    envio.addListener(() => estados.add(envio.estado));
    return envio;
  }

  Future<void> enviar(EnvioAlertaControlador envio) =>
      envio.enviar(nivel: '2', salaId: 'sala-1', salaNombre: 'Sala 101');

  test('HU-32: «enviada» solo después de la respuesta del servidor', () async {
    final envio = controlador(respuesta: (_) async {});
    await enviar(envio);
    expect(estados, [EstadoEnvio.enviando, EstadoEnvio.enviada]);
    expect(envio.mensaje, 'Alerta enviada');
    expect(llamadas.single.retraso, isNull);
    expect(await cola.pendientes(), isEmpty);
  });

  test(
    'CP-35: un rechazo muestra el motivo, sin reintentar ni simular envío',
    () async {
      final envio = controlador(
        respuesta: (_) async => throw const RechazoEmision('Motivo claro.'),
      );
      await enviar(envio);
      expect(estados, [EstadoEnvio.enviando, EstadoEnvio.rechazada]);
      expect(estados, isNot(contains(EstadoEnvio.enviada)));
      expect(envio.mensaje, 'No se pudo enviar. Motivo claro.');
      expect(llamadas, hasLength(1));
      expect(await cola.pendientes(), isEmpty);
    },
  );

  test(
    'CP-37: un reintento exitoso usa la misma clave y marca el retraso',
    () async {
      final envio = controlador(
        respuesta: (intento) async {
          if (intento < 3) throw const FallaTransitoria();
        },
      );
      await enviar(envio);
      expect(llamadas.map((llamada) => llamada.clave).toSet(), {
        'clave-fija-0001',
      });
      expect(llamadas.first.retraso, isNull);
      expect(llamadas.last.retraso, 10);
      expect(estados.last, EstadoEnvio.enviada);
      expect(estados, contains(EstadoEnvio.sinConexion));
      expect(await cola.pendientes(), isEmpty);
    },
  );

  test('CP-20: sin red avisa de inmediato y nunca llama al servidor', () async {
    final envio = controlador(respuesta: (_) async {}, hayRed: () => false);
    await enviar(envio);
    expect(estados.first, EstadoEnvio.sinConexion);
    expect(estados.last, EstadoEnvio.noEnviada);
    expect(estados, isNot(contains(EstadoEnvio.enviada)));
    expect(llamadas, isEmpty);
    expect(envio.mensaje, 'No enviada: usa el canal habitual');
  });

  test('CP-30: a los 60 s queda NO ENVIADA y guarda el intento', () async {
    final inicio = reloj.actual;
    final envio = controlador(
      respuesta: (_) async => throw const FallaTransitoria(),
    );
    await enviar(envio);
    expect(reloj.actual.difference(inicio), const Duration(seconds: 60));
    expect(estados.last, EstadoEnvio.noEnviada);
    final intento = (await cola.pendientes()).single;
    expect(intento.idempotencyKey, 'clave-fija-0001');
    expect(intento.nivel, '2');
    expect(intento.salaId, 'sala-1');
    expect(intento.ocurridoAtMillis, inicio.millisecondsSinceEpoch);
  });

  test('un intento nunca excede los 60 s de plazo', () async {
    final envio = controlador(
      respuesta: (_) async {
        reloj.actual = reloj.actual.add(const Duration(seconds: 9));
        throw const FallaTransitoria();
      },
    );
    await enviar(envio);
    for (final llamada in llamadas) {
      expect(
        llamada.tiempoMaximo <= EnvioAlertaControlador.tiempoPorIntento,
        isTrue,
      );
    }
    expect(llamadas.last.tiempoMaximo <= const Duration(seconds: 10), isTrue);
  });

  test('clasifica los errores del backend', () {
    for (final codigo in ['unavailable', 'internal', 'deadline-exceeded']) {
      expect(clasificarErrorEmision(codigo, null), isA<FallaTransitoria>());
    }
    final fuera = clasificarErrorEmision('failed-precondition', {
      'motivo': 'FUERA_DE_VENTANA',
    });
    expect((fuera as RechazoEmision).motivo, contains('canal habitual'));
    expect(
      clasificarErrorEmision('permission-denied', null),
      isA<RechazoEmision>(),
    );
  });

  group('cola de intentos', () {
    IntentoNoEntregado intento(int numero) => IntentoNoEntregado(
      intentoId: 'intento-$numero',
      idempotencyKey: 'clave-$numero',
      nivel: '1',
      salaId: 'sala-1',
      ocurridoAtMillis: numero,
    );

    test('CP-38: conserva los 50 más recientes y cuenta el desborde', () async {
      for (var numero = 1; numero <= 53; numero++) {
        await cola.agregar(intento(numero));
      }
      final pendientes = await cola.pendientes();
      expect(pendientes, hasLength(50));
      expect(pendientes.first.intentoId, 'intento-4');
      expect(pendientes.last.intentoId, 'intento-53');
      expect(await cola.desbordados(), 3);
    });

    test('CP-31: al informar vacía la cola sin perder lo nuevo', () async {
      await cola.agregar(intento(1));
      List<Map<String, Object>>? informados;
      final informo = await informarCola(cola, (intentos, _) async {
        informados = intentos;
        await cola.agregar(intento(2));
      });
      expect(informo, isTrue);
      expect(informados!.single['intentoId'], 'intento-1');
      expect((await cola.pendientes()).single.intentoId, 'intento-2');
    });

    test('si el informe falla, la cola se conserva', () async {
      await cola.agregar(intento(1));
      await expectLater(
        informarCola(cola, (_, _) async => throw Exception('sin red')),
        throwsException,
      );
      expect(await cola.pendientes(), hasLength(1));
    });

    test('sin intentos no llama al servidor', () async {
      var llamado = false;
      final informo = await informarCola(cola, (_, _) async {
        llamado = true;
      });
      expect(informo, isFalse);
      expect(llamado, isFalse);
    });

    test('cada usuario tiene su propia cola', () async {
      await cola.agregar(intento(1));
      expect(await ColaIntentos('otro-usuario').pendientes(), isEmpty);
    });
  });
}
