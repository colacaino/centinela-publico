import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import '../core/modelos.dart';
import '../core/roles.dart';
import '../core/streams.dart';
import 'configuracion_servicio.dart';
import 'envio_alerta.dart';
import 'instalaciones_servicio.dart';
import 'telemetria_servicio.dart';

class IncidentesServicio {
  IncidentesServicio({
    FirebaseFirestore? firestore,
    FirebaseFunctions? functions,
    ConfiguracionServicio? configuracion,
  }) : _db = firestore ?? FirebaseFirestore.instance,
       _functions =
           functions ??
           FirebaseFunctions.instanceFor(region: 'southamerica-east1'),
       _configuracion =
           configuracion ?? ConfiguracionServicio(firestore: firestore);

  final FirebaseFirestore _db;
  final FirebaseFunctions _functions;
  final ConfiguracionServicio _configuracion;

  /// Lanza [RechazoEmision] o [FallaTransitoria]. El cliente no decide la marca de
  /// simulacro: la fija el servidor.
  Future<void> crear({
    required String nivel,
    required String salaId,
    required String clave,
    required Duration tiempoMaximo,
    int? retrasoSeg,
  }) async {
    try {
      await _functions
          .httpsCallable(
            'crearIncidenteV2',
            options: HttpsCallableOptions(timeout: tiempoMaximo),
          )
          .call({
            'nivel': nivel,
            'salaId': salaId,
            'idempotencyKey': clave,
            'retrasoEnvioSeg': ?retrasoSeg,
          });
    } on FirebaseFunctionsException catch (error) {
      throw clasificarErrorEmision(error.code, error.details);
    } catch (_) {
      throw const FallaTransitoria();
    }
  }

  /// Registra «Voy yo» y devuelve quién quedó a cargo: si otra persona tocó antes, el
  /// servidor responde con sus datos y esta persona no queda a cargo.
  Future<({String? uid, String? nombre})> reconocer(String incidentId) async {
    final installationId = await InstalacionesServicio.instancia.installationId;
    final respuesta = await _functions
        .httpsCallable('reconocerIncidenteV2')
        .call({
          'incidentId': incidentId,
          'telemetry': await TelemetriaServicio.instancia.paraAck(
            incidentId,
            installationId: installationId,
          ),
        });
    final datos = respuesta.data;
    if (datos is Map && datos['duplicate'] == true) {
      return (
        uid: datos['acknowledgedBy']?.toString(),
        nombre: datos['acknowledgedByName']?.toString(),
      );
    }
    return (uid: null, nombre: null);
  }

  Future<void> resolver(String incidentId, String reason) async {
    await _functions.httpsCallable('resolverIncidenteV2').call({
      'incidentId': incidentId,
      'reason': reason,
    });
  }

  Future<void> cancelar(String incidentId, String reason) async {
    await _functions.httpsCallable('cancelarIncidenteV2').call({
      'incidentId': incidentId,
      'reason': reason,
    });
  }

  Stream<Incidente?> observar(String incidentId) => _db
      .collection('incidentes')
      .doc(incidentId)
      .snapshots()
      .map(
        (doc) => doc.exists && doc.data() != null
            ? Incidente.desdeDoc(doc.id, doc.data()!)
            : null,
      );

  /// HU-08: la línea de tiempo de la alerta, en orden.
  Stream<List<EventoIncidente>> eventos(String incidentId) => _db
      .collection('incidentes')
      .doc(incidentId)
      .collection('eventos')
      .orderBy('at')
      .snapshots()
      .map(
        (snapshot) => snapshot.docs
            .map((doc) => EventoIncidente.desdeDoc(doc.data()))
            .toList(),
      );

  Future<Incidente?> obtenerVigente(String incidentId) async {
    if (incidentId.isEmpty) return null;
    final doc = await _db.collection('incidentes').doc(incidentId).get();
    if (!doc.exists || doc.data() == null) return null;
    final incident = Incidente.desdeDoc(doc.id, doc.data()!);
    return incident.vigente ? incident : null;
  }

  List<Incidente> _lista(QuerySnapshot<Map<String, dynamic>> snapshot) =>
      snapshot.docs
          .map((doc) => Incidente.desdeDoc(doc.id, doc.data()))
          .toList();

  /// Los niveles visibles salen de la matriz de la sede, igual que en las reglas.
  /// El admin no recibe alertas, pero puede consultar todas las de su sede.
  Stream<List<Incidente>> paraReceptor(Usuario user) {
    if (user.role == Roles.admin) return _deSede(user.sedeId);
    return cambiarFlujo(_configuracion.observar(user.sedeId), (configuracion) {
      final levels = configuracion.nivelesParaRol(user.role);
      if (levels.isEmpty) return Stream.value(const <Incidente>[]);
      return _db
          .collection('incidentes')
          .where('sedeId', isEqualTo: user.sedeId)
          .where('nivelEfectivo', whereIn: levels)
          .orderBy('createdAt', descending: true)
          .limit(50)
          .snapshots()
          .map(_lista);
    });
  }

  Stream<List<Incidente>> _deSede(String sedeId) => _db
      .collection('incidentes')
      .where('sedeId', isEqualTo: sedeId)
      .orderBy('createdAt', descending: true)
      .limit(50)
      .snapshots()
      .map(_lista);

  Stream<List<Incidente>> emitidosPor(Usuario user) => _db
      .collection('incidentes')
      .where('sedeId', isEqualTo: user.sedeId)
      .where('emisorUid', isEqualTo: user.uid)
      .orderBy('createdAt', descending: true)
      .limit(20)
      .snapshots()
      .map(_lista);

  Stream<List<Sala>> salas(String siteId) => _db
      .collection('sedes')
      .doc(siteId)
      .collection('salas')
      .where('active', isEqualTo: true)
      .snapshots()
      .map((snapshot) {
        final result = snapshot.docs
            .map((doc) => Sala.desdeDoc(doc.id, doc.data()))
            .toList();
        result.sort((a, b) => a.nombre.compareTo(b.nombre));
        return result;
      });
}
