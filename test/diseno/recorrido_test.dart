import 'package:centinela/core/configuracion.dart';
import 'package:centinela/core/modelos.dart';
import 'package:centinela/diseno/tema.dart';
import 'package:centinela/diseno/componentes.dart';
import 'package:centinela/pantallas/admin_pantalla.dart';
import 'package:centinela/pantallas/bienvenida_pantalla.dart';
import 'package:centinela/pantallas/detalle_alerta_pantalla.dart';
import 'package:centinela/pantallas/emision_pantalla.dart';
import 'package:centinela/pantallas/encuesta_pantalla.dart';
import 'package:centinela/pantallas/login_pantalla.dart';
import 'package:centinela/pantallas/monitoreo_pantalla.dart';
import 'package:centinela/pantallas/perfil_pantalla.dart';
import 'package:centinela/pantallas/verificar_correo_pantalla.dart';
import 'package:centinela/servicios/encuesta_servicio.dart';
import 'package:centinela/servicios/envio_alerta.dart';
import 'package:centinela/servicios/incidentes_servicio.dart';
import 'package:centinela/servicios/usuarios_servicio.dart';
import 'package:centinela/servicios/ventanas_servicio.dart';
import 'package:centinela/widgets/ventana_control.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'cargar_fuentes.dart';

/// Recorrido por perfil: cada pantalla que ve cada rol, con datos ficticios y sin Firebase.
/// Se regenera con `flutter test --update-goldens test/diseno/recorrido_test.dart`.
// Fecha fija y futura: las horas no cambian entre corridas y las alertas siguen vigentes.
final _ahora = DateTime(2099, 12, 4, 10, 42, 30);

const _docente = Usuario(
  uid: 'docente-1',
  nombre: 'Ana Rojas',
  correo: 'ana.rojas@liceo.cl',
  role: 'docente',
  sedeId: 'liceo-piloto',
  active: true,
  mustChangePassword: false,
);
const _inspector = Usuario(
  uid: 'insp-1',
  nombre: 'Pedro Soto',
  correo: 'pedro.soto@liceo.cl',
  role: 'inspector',
  sedeId: 'liceo-piloto',
  active: true,
  mustChangePassword: false,
);
const _direccion = Usuario(
  uid: 'dir-1',
  nombre: 'Carmen Fuentes',
  correo: 'carmen.fuentes@liceo.cl',
  role: 'direccion',
  sedeId: 'liceo-piloto',
  active: true,
  mustChangePassword: false,
);
const _admin = Usuario(
  uid: 'admin-1',
  nombre: 'Luis Herrera',
  correo: 'luis.herrera@liceo.cl',
  role: 'admin',
  sedeId: 'liceo-piloto',
  active: true,
  mustChangePassword: false,
);

Incidente _incidente({
  String nivel = '2',
  EstadoIncidente estado = EstadoIncidente.notified,
  String sala = 'Sala 204',
  String origen = 'app',
  String? atiende,
  String? atiendeUid,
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
  acknowledgedBy: atiende == null ? null : (atiendeUid ?? 'insp-2'),
  acknowledgedByName: atiende,
  acknowledgedByRole: atiende == null ? null : 'inspector',
  acknowledgedAt: atiende == null ? null : _ahora,
);

class _Incidentes implements IncidentesServicio {
  _Incidentes(this.lista);
  final List<Incidente> lista;

  @override
  Stream<List<Incidente>> paraReceptor(Usuario user) => Stream.value(lista);

  @override
  Stream<Incidente?> observar(String incidentId) =>
      Stream.value(lista.firstWhere((item) => item.id == incidentId));

  @override
  Stream<List<EventoIncidente>> eventos(String incidentId) {
    final inicio = lista.firstWhere((item) => item.id == incidentId).createdAt;
    return Stream.value([
      EventoIncidente(tipo: 'CREATED', at: inicio),
      EventoIncidente(
        tipo: 'NOTIFIED',
        at: inicio.add(const Duration(seconds: 2)),
        entregados: 3,
      ),
    ]);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Encuesta implements EncuestaServicio {
  @override
  Future<EncuestaPendiente?> pendiente() async => const EncuestaPendiente(
    ventanaId: 'v-1',
    descripcion: 'Evacuación por sismo',
  );

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Ventanas implements VentanasServicio {
  _Ventanas(this.ventana);
  final VentanaSimulacro? ventana;

  @override
  Stream<VentanaSimulacro?> observarAbierta(
    String sedeId, {
    Duration revision = const Duration(seconds: 20),
  }) => Stream.value(ventana);

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Usuarios implements UsuariosServicio {
  @override
  Stream<List<Usuario>> listaUsuarios(String siteId) => Stream.value(const [
    _admin,
    _direccion,
    _inspector,
    _docente,
    Usuario(
      uid: 'conv-1',
      nombre: 'Marta Díaz',
      correo: 'marta.diaz@liceo.cl',
      role: 'convivencia',
      sedeId: 'liceo-piloto',
      active: false,
      mustChangePassword: false,
    ),
  ]);

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

final _ventanaAbierta = VentanaSimulacro(
  id: 'v',
  estado: 'ABIERTA',
  inicio: DateTime(2020),
  fin: DateTime(2099, 1, 1, 11, 30),
  descripcion: 'Evacuación por sismo',
);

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

Future<void> _captura(
  WidgetTester tester,
  Widget pantalla,
  String nombre, {
  double alto = 844,
  ThemeData? tema,
  Future<void> Function(WidgetTester)? antes,
}) async {
  tester.view.physicalSize = Size(390 * 3, alto * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    MediaQuery(
      data: MediaQueryData(
        disableAnimations: true,
        size: Size(390, alto),
        devicePixelRatio: 3,
        padding: const EdgeInsets.only(top: 24),
      ),
      child: MaterialApp(
        debugShowCheckedModeBanner: false,
        theme: tema ?? TemaCentinela.claro,
        home: pantalla,
      ),
    ),
  );
  await tester.pump(const Duration(milliseconds: 50));
  await tester.pump(const Duration(milliseconds: 50));
  if (antes != null) await antes(tester);
  await tester.pump(const Duration(milliseconds: 400));
  await expectLater(
    find.byType(MaterialApp),
    matchesGoldenFile('recorrido/$nombre.png'),
  );
}

Widget _emision({
  required Usuario usuario,
  VentanaSimulacro? ventana,
  Widget? franja,
  Widget? pie,
  String? salaInicialId,
  EstadoEnvio estado = EstadoEnvio.inactivo,
  String? mensaje,
}) => Scaffold(
  appBar: AppBar(
    title: const MarcaCentinela(tamano: 22),
    actions: [
      IconButton(
        onPressed: () {},
        icon: const Icon(Icons.account_circle_outlined),
      ),
    ],
  ),
  body: EmisionVista(
    nombreUsuario: usuario.nombre,
    salas: _salas,
    configuracion: const ConfiguracionSede(),
    conRed: true,
    ventana: ventana,
    franja: franja,
    pie: pie,
    salaInicialId: salaInicialId,
    estado: estado,
    mensaje: mensaje,
    ocupado: false,
    onEnviar: (_, _) {},
  ),
);

Widget _receptor(Widget alertas) => Scaffold(
  body: alertas,
  bottomNavigationBar: NavigationBar(
    selectedIndex: 0,
    destinations: const [
      NavigationDestination(
        icon: Icon(Icons.notifications_outlined),
        selectedIcon: Icon(Icons.notifications_active),
        label: 'Alertas',
      ),
      NavigationDestination(
        icon: Icon(Icons.campaign_outlined),
        selectedIcon: Icon(Icons.campaign),
        label: 'Pedir apoyo',
      ),
    ],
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

void main() {
  setUpAll(cargarFuentes);

  group('común', () {
    testWidgets(
      'ingreso',
      (tester) => _captura(tester, const LoginPantalla(), 'comun_ingreso'),
    );
    testWidgets(
      'verificar correo',
      (tester) => _captura(
        tester,
        const VerificarCorreoPantalla(correo: 'ana.rojas@liceo.cl'),
        'comun_verificar_correo',
      ),
    );
    testWidgets(
      'bienvenida',
      (tester) => _captura(
        tester,
        BienvenidaPantalla(usuario: _docente, onTerminar: () {}),
        'comun_bienvenida',
      ),
    );
    testWidgets(
      'perfil',
      (tester) => _captura(
        tester,
        const PerfilPantalla(usuario: _inspector),
        'comun_perfil',
        alto: 1100,
      ),
    );
    testWidgets(
      'privacidad',
      (tester) => _captura(
        tester,
        const PrivacidadPantalla(),
        'comun_privacidad',
        alto: 1600,
      ),
    );
  });

  group('docente', () {
    testWidgets(
      'inicio con encuesta pendiente',
      (tester) => _captura(
        tester,
        _emision(
          usuario: _docente,
          ventana: _ventanaAbierta,
          salaInicialId: 's-1',
          pie: TarjetaEncuesta(
            descripcion: 'Evacuación por sismo',
            onResponder: () {},
          ),
        ),
        'docente_inicio',
        alto: 1200,
      ),
    );
    testWidgets(
      'sala y nivel elegidos',
      (tester) => _captura(
        tester,
        _emision(usuario: _docente, ventana: _ventanaAbierta),
        'docente_lista',
        antes: _elegir,
      ),
    );
    testWidgets(
      'confirmación',
      (tester) => _captura(
        tester,
        _emision(usuario: _docente, ventana: _ventanaAbierta),
        'docente_confirmar',
        antes: (tester) async {
          await _elegir(tester);
          await tester.ensureVisible(
            find.byKey(const ValueKey('boton-enviar')),
          );
          await tester.tap(find.byKey(const ValueKey('boton-enviar')));
          await tester.pumpAndSettle();
        },
      ),
    );
    testWidgets(
      'alerta enviada',
      (tester) => _captura(
        tester,
        _emision(
          usuario: _docente,
          ventana: _ventanaAbierta,
          estado: EstadoEnvio.enviada,
          mensaje: 'Alerta enviada. Avisamos a 3 personas.',
        ),
        'docente_enviada',
        alto: 1200,
      ),
    );
    testWidgets(
      'sin simulacro abierto',
      (tester) => _captura(
        tester,
        _emision(usuario: _docente),
        'docente_sin_simulacro',
      ),
    );
    testWidgets(
      'encuesta',
      (tester) => _captura(
        tester,
        Scaffold(
          appBar: AppBar(title: const Text('Encuesta del simulacro')),
          body: EncuestaVista(
            descripcion: 'Evacuación por sismo',
            onEnviar: (_, _, _) {},
          ),
        ),
        'docente_encuesta',
        alto: 1100,
      ),
    );
  });

  group('receptores', () {
    final alertas = [
      _incidente(segundos: 12),
      _incidente(
        nivel: '3',
        estado: EstadoIncidente.acknowledged,
        atiende: 'Pedro Soto',
        atiendeUid: 'insp-1',
        sala: 'Sala 305',
        segundos: 80,
      ),
      _incidente(
        nivel: '1',
        estado: EstadoIncidente.resolved,
        sala: 'Biblioteca',
        origen: 'dispositivo',
        segundos: 900,
      ),
    ];
    testWidgets(
      'alertas activas',
      (tester) => _captura(
        tester,
        _receptor(
          MonitoreoPantalla(
            usuario: _inspector,
            servicio: _Incidentes(alertas),
            encuesta: _Encuesta(),
          ),
        ),
        'receptor_alertas',
      ),
    );
    testWidgets(
      'todo en calma',
      (tester) => _captura(
        tester,
        _receptor(
          MonitoreoPantalla(usuario: _inspector, servicio: _Incidentes([])),
        ),
        'receptor_calma',
      ),
    );
    testWidgets(
      'detalle por atender',
      (tester) => _captura(
        tester,
        DetalleAlertaPantalla(
          incidente: alertas.first,
          usuario: _inspector,
          servicio: _Incidentes(alertas),
        ),
        'receptor_detalle_pendiente',
      ),
    );
    testWidgets(
      'detalle atendida por mí',
      (tester) => _captura(
        tester,
        DetalleAlertaPantalla(
          incidente: alertas[1],
          usuario: _inspector,
          servicio: _Incidentes(alertas),
        ),
        'receptor_detalle_atendida',
      ),
    );
    testWidgets(
      'dirección pide apoyo y controla el simulacro',
      (tester) => _captura(
        tester,
        _emision(
          usuario: _direccion,
          ventana: _ventanaAbierta,
          franja: VentanaControl(
            sedeId: 'liceo-piloto',
            servicio: _Ventanas(_ventanaAbierta),
          ),
        ),
        'direccion_pedir_apoyo',
        alto: 1200,
      ),
    );
  });

  group('admin', () {
    testWidgets(
      'administración',
      (tester) => _captura(
        tester,
        AdminPantalla(
          usuario: _admin,
          usuarios: _Usuarios(),
          ventanas: _Ventanas(null),
        ),
        'admin_inicio',
      ),
    );
    testWidgets(
      'invitar persona',
      (tester) => _captura(
        tester,
        AdminPantalla(
          usuario: _admin,
          usuarios: _Usuarios(),
          ventanas: _Ventanas(null),
        ),
        'admin_invitar',
        antes: (tester) async {
          await tester.tap(find.byKey(const ValueKey('admin-invitar')));
          await tester.pumpAndSettle();
        },
      ),
    );
    testWidgets(
      'abrir simulacro',
      (tester) => _captura(
        tester,
        AdminPantalla(
          usuario: _admin,
          usuarios: _Usuarios(),
          ventanas: _Ventanas(null),
        ),
        'admin_abrir_simulacro',
        antes: (tester) async {
          await tester.tap(find.byKey(const ValueKey('abrir-simulacro')));
          await tester.pumpAndSettle();
          await tester.tap(find.text('Amago de incendio'));
          await tester.pumpAndSettle();
        },
      ),
    );
    testWidgets(
      'alertas de la sede',
      (tester) => _captura(
        tester,
        MonitoreoPantalla(
          usuario: _admin,
          servicio: _Incidentes([_incidente(segundos: 12)]),
        ),
        'admin_alertas',
      ),
    );
  });
}
