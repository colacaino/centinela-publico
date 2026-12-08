import 'package:cloud_functions/cloud_functions.dart';

/// Encuesta pendiente de un simulacro que ya terminó (HU-26).
class EncuestaPendiente {
  const EncuestaPendiente({required this.ventanaId, required this.descripcion});
  final String ventanaId;
  final String descripcion;
}

/// Respuestas posibles a «¿La alarma te llegó a tiempo?». Los códigos son los del servidor.
enum LlegadaAlarma {
  si('si', 'Sí, a tiempo'),
  tarde('tarde', 'Llegó tarde'),
  noRecibi('no_recibi', 'No me llegó'),
  noAplica('no_aplica', 'No me tocaba recibirla');

  const LlegadaAlarma(this.codigo, this.etiqueta);
  final String codigo;
  final String etiqueta;
}

/// La encuesta es anónima: el servidor no guarda quién respondió, solo impide responder dos veces.
class EncuestaServicio {
  EncuestaServicio({FirebaseFunctions? functions})
    : _functions =
          functions ??
          FirebaseFunctions.instanceFor(region: 'southamerica-east1');

  final FirebaseFunctions _functions;

  Future<EncuestaPendiente?> pendiente() async {
    final result = await _functions.httpsCallable('encuestaSimulacro').call({
      'accion': 'pendiente',
    });
    final data = Map<String, dynamic>.from(result.data as Map);
    final pendiente = data['pendiente'];
    if (pendiente is! Map) return null;
    return EncuestaPendiente(
      ventanaId: pendiente['ventanaId'] as String,
      descripcion: (pendiente['descripcion'] as String?) ?? 'Simulacro',
    );
  }

  Future<void> responder({
    required String ventanaId,
    required int supoQueHacer,
    required LlegadaAlarma alarma,
    required String comentario,
  }) => _functions.httpsCallable('encuestaSimulacro').call({
    'accion': 'responder',
    'ventanaId': ventanaId,
    'supoQueHacer': supoQueHacer,
    'alarmaATiempo': alarma.codigo,
    'comentario': comentario.trim(),
  });
}
