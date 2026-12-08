import 'package:centinela/core/configuracion.dart';
import 'package:centinela/core/modelos.dart';
import 'package:centinela/diseno/tema.dart';
import 'package:centinela/pantallas/alerta_fullscreen.dart';
import 'package:centinela/pantallas/detalle_alerta_pantalla.dart';
import 'package:centinela/pantallas/emision_pantalla.dart';
import 'package:centinela/pantallas/encuesta_pantalla.dart';
import 'package:centinela/pantallas/monitoreo_pantalla.dart';
import 'package:centinela/servicios/envio_alerta.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'cargar_fuentes.dart';

/// Capturas de las pantallas rediseñadas (Parte 3). Se regeneran con
/// `flutter test --update-goldens test/diseno`.
final _ahora = DateTime(2026, 12, 4, 10, 42, 30);

Incidente _incidente({
  String nivel = '2',
  EstadoIncidente estado = EstadoIncidente.notified,
  String sala = 'Sala 204',
  String origen = 'app',
  String? atiende,
  int segundos = 27,
}) => Incidente(
  id: 'inc-$sala-$estado',
  schemaVersion: 2,
  nivel: nivel,
  nivelEfectivo: nivel,
  etiqueta: etiquetaNivel(nivel),
  sedeId: 'liceo-piloto',
  salaId: 's-1',
  salaNombre: sala,
  emisorUid: 'docente-1',
  nombreEmisor: 'Ana Rojas',
  origen: origen,
  simulacro: true,
  estado: estado,
  createdAt: _ahora.subtract(Duration(seconds: segundos)),
  expiresAt: _ahora
      .subtract(Duration(seconds: segundos))
      .add(const Duration(minutes: 5)),
  acknowledgedBy: atiende == null ? null : 'insp-1',
  acknowledgedByName: atiende,
  acknowledgedByRole: atiende == null ? null : 'inspector',
  acknowledgedAt: atiende == null ? null : _ahora,
);

Future<void> _captura(
  WidgetTester tester,
  Widget pantalla,
  String nombre, {
  ThemeData? tema,
  Future<void> Function(WidgetTester)? antes,
}) async {
  tester.view.physicalSize = const Size(1170, 2532);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    MediaQuery(
      data: const MediaQueryData(
        disableAnimations: true,
        size: Size(390, 844),
        devicePixelRatio: 3,
      ),
      child: MaterialApp(
        debugShowCheckedModeBanner: false,
        theme: tema ?? TemaCentinela.claro,
        home: pantalla,
      ),
    ),
  );
  await tester.pump(const Duration(milliseconds: 50));
  if (antes != null) await antes(tester);
  await expectLater(
    find.byType(MaterialApp),
    matchesGoldenFile('goldens/$nombre.png'),
  );
}

const _salas = [
  Sala(
    id: 's-1',
    nombre: 'Sala 204',
    active: true,
    piso: 'Segundo piso',
    edificio: 'Pabellón B',
  ),
  Sala(id: 's-2', nombre: 'Laboratorio de ciencias', active: true),
  Sala(id: 's-3', nombre: 'Biblioteca', active: true),
];

Widget _emision({EstadoEnvio estado = EstadoEnvio.inactivo, String? mensaje}) =>
    Scaffold(
      appBar: AppBar(),
      body: EmisionVista(
        nombreUsuario: 'Ana',
        salas: _salas,
        configuracion: const ConfiguracionSede(),
        conRed: true,
        ventana: VentanaSimulacro(
          id: 'v',
          estado: 'ABIERTA',
          inicio: DateTime.now().subtract(const Duration(minutes: 5)),
          fin: DateTime(2099, 1, 1, 11, 30),
          descripcion: 'Simulacro',
        ),
        estado: estado,
        mensaje: mensaje,
        ocupado: false,
        onEnviar: (_, _) {},
      ),
    );

Future<void> _elegir(WidgetTester tester) async {
  await tester.tap(find.byKey(const ValueKey('selector-sala')));
  await tester.pumpAndSettle();
  await tester.tap(find.text('Sala 204').last);
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(const ValueKey('nivel-2')));
  await tester.pumpAndSettle();
}

VistaAlarma _alarma(Incidente incidente) => VistaAlarma(
  incidente: incidente,
  ahora: _ahora,
  ocupada: false,
  onAtender: () {},
  onCerrar: () {},
);

void main() {
  setUpAll(cargarFuentes);

  testWidgets(
    'emisión vacía',
    (tester) => _captura(tester, _emision(), 'emision_inicio'),
  );

  testWidgets(
    'emisión con sala y nivel',
    (tester) => _captura(tester, _emision(), 'emision_lista', antes: _elegir),
  );

  testWidgets(
    'emisión en modo oscuro',
    (tester) => _captura(
      tester,
      _emision(),
      'emision_oscuro',
      tema: TemaCentinela.oscuro,
      antes: _elegir,
    ),
  );

  testWidgets(
    'alarma urgente',
    (tester) => _captura(tester, _alarma(_incidente()), 'alarma_urgente'),
  );

  testWidgets(
    'alarma de apoyo desde el botón',
    (tester) => _captura(
      tester,
      _alarma(
        _incidente(
          nivel: '1',
          origen: 'dispositivo',
          sala: 'Biblioteca',
          segundos: 64,
        ),
      ),
      'alarma_apoyo',
    ),
  );

  testWidgets(
    'alarma crítica atendida',
    (tester) => _captura(
      tester,
      _alarma(
        _incidente(
          nivel: '3',
          estado: EstadoIncidente.acknowledged,
          atiende: 'Pedro Soto',
          sala: 'Sala 305',
        ),
      ),
      'alarma_atendida',
    ),
  );

  testWidgets(
    'lista de alertas y línea de tiempo',
    (tester) => _captura(
      tester,
      Scaffold(
        appBar: AppBar(title: const Text('Alertas')),
        body: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TarjetaAlerta(incidente: _incidente(), onTap: () {}),
            const SizedBox(height: 8),
            TarjetaAlerta(
              incidente: _incidente(
                nivel: '3',
                estado: EstadoIncidente.acknowledged,
                atiende: 'Pedro Soto',
                sala: 'Sala 305',
              ),
              onTap: () {},
            ),
            const SizedBox(height: 8),
            TarjetaAlerta(
              incidente: _incidente(
                nivel: '1',
                estado: EstadoIncidente.resolved,
                sala: 'Biblioteca',
                origen: 'dispositivo',
              ),
              onTap: () {},
            ),
            const SizedBox(height: 24),
            LineaDeTiempo(
              inicio: _ahora,
              eventos: [
                EventoIncidente(tipo: 'CREATED', at: _ahora),
                EventoIncidente(
                  tipo: 'NOTIFIED',
                  at: _ahora.add(const Duration(seconds: 2)),
                  entregados: 3,
                ),
                EventoIncidente(
                  tipo: 'ACKNOWLEDGED',
                  at: _ahora.add(const Duration(seconds: 41)),
                  actorRole: 'inspector',
                ),
                EventoIncidente(
                  tipo: 'RESOLVED',
                  at: _ahora.add(const Duration(minutes: 6, seconds: 3)),
                  actorRole: 'inspector',
                  motivo: 'Estudiante atendido en enfermería',
                ),
              ],
            ),
          ],
        ),
      ),
      'alertas_lista',
    ),
  );

  testWidgets(
    'encuesta del simulacro',
    (tester) => _captura(
      tester,
      Scaffold(
        appBar: AppBar(title: const Text('Encuesta del simulacro')),
        body: EncuestaVista(
          descripcion: 'Evacuación por sismo',
          onEnviar: (_, _, _) {},
        ),
      ),
      'encuesta',
      antes: (tester) async {
        await tester.tap(find.byKey(const ValueKey('supo-4')));
        await tester.tap(find.byKey(const ValueKey('alarma-si')));
        await tester.pumpAndSettle();
      },
    ),
  );
}
