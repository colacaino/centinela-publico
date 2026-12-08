import 'dart:async';

import 'package:centinela/core/configuracion.dart';
import 'package:centinela/core/diagnostico.dart';
import 'package:centinela/core/modelos.dart';
import 'package:centinela/core/notificacion_utils.dart';
import 'package:centinela/core/roles.dart';
import 'package:centinela/core/streams.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('los estados terminales e intermedios quedan diferenciados', () {
    expect(EstadoIncidente.desde('ACKNOWLEDGED'), EstadoIncidente.acknowledged);
    expect(EstadoIncidente.resolved.terminal, isTrue);
    expect(EstadoIncidente.cancelled.terminal, isTrue);
    expect(EstadoIncidente.notified.terminal, isFalse);
    expect(EstadoIncidente.desde('DESCONOCIDO'), EstadoIncidente.expired);
  });

  test('la matriz por defecto es la del Informe 2 y el admin no recibe', () {
    const config = ConfiguracionSede();
    expect(config.nivelesParaRol(Roles.inspector), ['1', '2', '3']);
    expect(config.nivelesParaRol(Roles.convivencia), ['2', '3']);
    expect(config.nivelesParaRol(Roles.direccion), ['3']);
    expect(config.nivelesParaRol(Roles.docente), isEmpty);
    expect(config.nivelesParaRol(Roles.admin), isEmpty);
    expect(config.escalamientoSeg, 90);
    expect(config.vencimientoSeg, 300);
  });

  test('la matriz de configuracion/{sedeId} tiene prioridad', () {
    final config = ConfiguracionSede.desdeDoc({
      'matriz': {
        '1': ['convivencia'],
        '3': ['direccion'],
      },
      'vencimientoSeg': 240,
    });
    expect(config.recibeNivel(Roles.convivencia, '1'), isTrue);
    expect(config.recibeNivel(Roles.inspector, '1'), isFalse);
    expect(config.recibeNivel(Roles.inspector, '2'), isTrue);
    expect(config.vencimientoSeg, 240);
    expect(
      ConfiguracionSede.desdeDoc(null).recibeNivel('inspector', '1'),
      isTrue,
    );
  });

  test('todos emiten excepto el admin', () {
    expect(Roles.emite(Roles.docente), isTrue);
    expect(Roles.emite(Roles.convivencia), isTrue);
    expect(Roles.emite(Roles.admin), isFalse);
    expect(Roles.esReceptor(Roles.admin), isFalse);
    expect(Roles.esReceptor(Roles.convivencia), isTrue);
  });

  test('solo una alerta nueva o escalada suena', () {
    Map<String, dynamic> push(String tipo) => {
      'schemaVersion': '2',
      'type': tipo,
    };
    expect(clasificarPush(push('INCIDENT_CREATED')), TipoPush.alarma);
    expect(clasificarPush(push('INCIDENT_ESCALATED')), TipoPush.alarma);
    expect(clasificarPush(push('INCIDENT_CLOSED')), TipoPush.cierre);
    expect(clasificarPush(push('AVISO_ESCALADA')), TipoPush.aviso);
    expect(clasificarPush(push('AVISO_VENCIDA')), TipoPush.aviso);
    expect(clasificarPush(push('INTENTOS_NO_ENTREGADOS')), TipoPush.aviso);
    expect(clasificarPush(push('OTRO')), TipoPush.ignorar);
    expect(clasificarPush({'type': 'INCIDENT_CREATED'}), TipoPush.ignorar);
  });

  test('HU-36: la ventana solo está abierta en su estado y horario', () {
    final ventana = VentanaSimulacro(
      id: 'v',
      estado: 'ABIERTA',
      inicio: DateTime(2026, 12, 7, 10),
      fin: DateTime(2026, 12, 7, 12),
      descripcion: 'Simulacro',
    );
    expect(ventana.abiertaEn(DateTime(2026, 12, 7, 11)), isTrue);
    expect(ventana.abiertaEn(DateTime(2026, 12, 7, 9)), isFalse);
    expect(ventana.abiertaEn(DateTime(2026, 12, 7, 12)), isFalse);
    expect(ventana.horaFin, '12:00');
  });

  test('HU-35: una alerta escalada sigue pendiente', () {
    expect(EstadoIncidente.desde('ESCALATED'), EstadoIncidente.escalated);
    expect(EstadoIncidente.escalated.pendiente, isTrue);
    expect(EstadoIncidente.escalated.terminal, isFalse);
    expect(EstadoIncidente.acknowledged.pendiente, isFalse);
  });

  test('HU-22, CP-18: el diagnóstico detecta permisos que faltan', () {
    const completo = ResultadoDiagnostico(
      notificaciones: true,
      pantallaCompleta: true,
      bateriaExenta: true,
      sonido: true,
    );
    expect(completo.listo, isTrue);
    expect(completo.problemas, isEmpty);
    const sinPermisos = ResultadoDiagnostico(
      notificaciones: true,
      pantallaCompleta: false,
      bateriaExenta: false,
      sonido: true,
    );
    expect(sinPermisos.listo, isFalse);
    expect(sinPermisos.problemas, hasLength(2));
    expect(sinPermisos.problemas.first, contains('pantalla completa'));
    expect(sinPermisos.aMapa()['bateriaExenta'], isFalse);
  });

  test('cambiarFlujo sigue solo al flujo más reciente', () async {
    final fuente = StreamController<int>();
    final primero = StreamController<String>();
    final segundo = StreamController<String>();
    final valores = <String>[];
    final suscripcion = cambiarFlujo<int, String>(
      fuente.stream,
      (valor) => valor == 1 ? primero.stream : segundo.stream,
    ).listen(valores.add);
    fuente.add(1);
    await pumpEventQueue();
    primero.add('a');
    await pumpEventQueue();
    fuente.add(2);
    await pumpEventQueue();
    expect(primero.hasListener, isFalse);
    segundo.add('b');
    await pumpEventQueue();
    expect(valores, ['a', 'b']);
    await suscripcion.cancel();
    expect(segundo.hasListener, isFalse);
  });

  test('los niveles expresan urgencia', () {
    expect(etiquetaNivel('1'), 'Apoyo');
    expect(etiquetaNivel('2'), 'Urgente');
    expect(etiquetaNivel('3'), 'Crítico');
  });

  test('HU-23: el emisor ve quién atiende y con qué rol', () {
    final incidente = Incidente.desdeDoc('inc', {
      'nivel': '2',
      'acknowledgedByName': 'Ana',
      'acknowledgedByRole': 'convivencia',
    });
    expect(incidente.textoAtiende, 'Atiende: Ana (Convivencia)');
    expect(incidente.nivelEfectivo, '2');
    expect(Incidente.desdeDoc('inc', {'nivel': '2'}).textoAtiende, isNull);
  });

  test('el modelo de usuario exige los campos v2 activos', () {
    final user = Usuario.desdeDoc('uid-1', {
      'nombre': 'Ana',
      'email': 'ana@example.com',
      'role': 'docente',
      'sedeId': 'site-a',
      'active': true,
      'mustChangePassword': false,
    });
    expect(user.uid, 'uid-1');
    expect(user.role, 'docente');
    expect(user.sedeId, 'site-a');
    expect(user.active, isTrue);
    expect(user.mustChangePassword, isFalse);
  });

  test('un push vencido o terminal nunca se considera vigente', () {
    final now = DateTime.fromMillisecondsSinceEpoch(2_000_000);
    final valid = {
      'schemaVersion': '2',
      'incidentId': 'inc_123',
      'createdAtMillis': '1000000',
      'expiresAtMillis': '3000000',
      'estado': 'NOTIFIED',
    };
    expect(pushVigente(valid, now: now), isTrue);
    expect(
      pushVigente({...valid, 'expiresAtMillis': '1500000'}, now: now),
      isFalse,
    );
    expect(pushVigente({...valid, 'estado': 'CANCELLED'}, now: now), isFalse);
    expect(pushVigente({...valid, 'estado': 'ESCALATED'}, now: now), isTrue);
    expect(notificationId('inc_123'), notificationId('inc_123'));
    expect(notificationId('inc_123'), isNot(notificationId('inc_124')));
  });
}
