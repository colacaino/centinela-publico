import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import '../core/modelos.dart';

class VentanasServicio {
  VentanasServicio({FirebaseFirestore? firestore, FirebaseFunctions? functions})
    : _db = firestore ?? FirebaseFirestore.instance,
      _functions =
          functions ??
          FirebaseFunctions.instanceFor(region: 'southamerica-east1');

  final FirebaseFirestore _db;
  final FirebaseFunctions _functions;

  /// Ventana abierta de la sede, o null. El servidor decide de todas formas al emitir.
  ///
  /// Las ventanas de un horario se crean antes de que empiecen (inicio futuro), así que
  /// además de escuchar la base se vuelve a evaluar la hora cada [revision]: la app pasa a
  /// «abierta» a las 08:00 aunque nada haya cambiado en la base.
  Stream<VentanaSimulacro?> observarAbierta(
    String sedeId, {
    Duration revision = const Duration(seconds: 20),
  }) {
    late StreamController<VentanaSimulacro?> controller;
    StreamSubscription<QuerySnapshot<Map<String, dynamic>>>? suscripcion;
    Timer? reloj;
    var candidatas = <VentanaSimulacro>[];
    var primera = true;
    String? ultimaId;

    void emitir() {
      final ahora = DateTime.now();
      final abiertas = candidatas.where((v) => v.abiertaEn(ahora)).toList();
      final actual = abiertas.isEmpty ? null : abiertas.first;
      if (primera || actual?.id != ultimaId) {
        primera = false;
        ultimaId = actual?.id;
        controller.add(actual);
      }
    }

    controller = StreamController<VentanaSimulacro?>(
      onListen: () {
        suscripcion = _db
            .collection('ventanasSimulacro')
            .where('sedeId', isEqualTo: sedeId)
            .where('estado', isEqualTo: 'ABIERTA')
            .snapshots()
            .listen((snapshot) {
              candidatas = snapshot.docs
                  .map((doc) => VentanaSimulacro.desdeDoc(doc.id, doc.data()))
                  .toList();
              ultimaId = null;
              primera = true;
              emitir();
            }, onError: controller.addError);
        reloj = Timer.periodic(revision, (_) => emitir());
      },
      onCancel: () async {
        reloj?.cancel();
        await suscripcion?.cancel();
      },
    );
    return controller.stream;
  }

  Future<void> abrir({
    required DateTime fin,
    required String descripcion,
  }) async {
    await _functions.httpsCallable('abrirVentana').call({
      'finMillis': fin.millisecondsSinceEpoch,
      'descripcion': descripcion,
    });
  }

  Future<void> cerrar(String ventanaId) async {
    await _functions.httpsCallable('cerrarVentana').call({
      'ventanaId': ventanaId,
    });
  }
}
