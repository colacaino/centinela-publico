import 'dart:async';
import 'dart:convert';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'conectividad_servicio.dart';

class IntentoNoEntregado {
  const IntentoNoEntregado({
    required this.intentoId,
    required this.idempotencyKey,
    required this.nivel,
    required this.salaId,
    required this.ocurridoAtMillis,
  });

  final String intentoId;
  final String idempotencyKey;
  final String nivel;
  final String salaId;
  // Hora del teléfono: es aproximada y se informa como tal.
  final int ocurridoAtMillis;

  Map<String, Object> aMapa() => {
    'intentoId': intentoId,
    'idempotencyKey': idempotencyKey,
    'nivel': nivel,
    'salaId': salaId,
    'ocurridoAtMillis': ocurridoAtMillis,
  };

  factory IntentoNoEntregado.desdeMapa(Map<String, dynamic> data) =>
      IntentoNoEntregado(
        intentoId: data['intentoId'].toString(),
        idempotencyKey: data['idempotencyKey'].toString(),
        nivel: data['nivel'].toString(),
        salaId: data['salaId'].toString(),
        ocurridoAtMillis: (data['ocurridoAtMillis'] as num).toInt(),
      );
}

/// Cola local de intentos, por usuario. Máximo 50: conserva los más recientes y cuenta
/// el desborde, para que ningún intento se pierda sin registro (SP1.4, CP-38).
class ColaIntentos {
  ColaIntentos(String uid)
    : _claveCola = 'centinela_intentos_$uid',
      _claveDesborde = 'centinela_intentos_desborde_$uid';

  static const maximo = 50;

  final String _claveCola;
  final String _claveDesborde;

  Future<List<IntentoNoEntregado>> pendientes() async {
    final preferences = await SharedPreferences.getInstance();
    final textos = preferences.getStringList(_claveCola) ?? const <String>[];
    return textos
        .map(
          (texto) => IntentoNoEntregado.desdeMapa(
            jsonDecode(texto) as Map<String, dynamic>,
          ),
        )
        .toList();
  }

  Future<int> desbordados() async {
    final preferences = await SharedPreferences.getInstance();
    return preferences.getInt(_claveDesborde) ?? 0;
  }

  Future<void> agregar(IntentoNoEntregado intento) async {
    final preferences = await SharedPreferences.getInstance();
    final textos = [
      ...preferences.getStringList(_claveCola) ?? const <String>[],
      jsonEncode(intento.aMapa()),
    ];
    final exceso = textos.length - maximo;
    if (exceso > 0) {
      await preferences.setInt(
        _claveDesborde,
        (preferences.getInt(_claveDesborde) ?? 0) + exceso,
      );
    }
    await preferences.setStringList(
      _claveCola,
      exceso > 0 ? textos.sublist(exceso) : textos,
    );
  }

  /// Quita lo ya informado, sin tocar lo que se haya agregado mientras tanto.
  Future<void> confirmarInformados(Set<String> ids, int desbordes) async {
    final preferences = await SharedPreferences.getInstance();
    final restantes = (await pendientes())
        .where((intento) => !ids.contains(intento.intentoId))
        .map((intento) => jsonEncode(intento.aMapa()))
        .toList();
    await preferences.setStringList(_claveCola, restantes);
    final actual = preferences.getInt(_claveDesborde) ?? 0;
    await preferences.setInt(
      _claveDesborde,
      actual > desbordes ? actual - desbordes : 0,
    );
  }
}

typedef ReportarIntentos =
    Future<void> Function(List<Map<String, Object>> intentos, int desbordados);

/// Informa la cola al servidor. Nunca crea una alerta (HU-33). Si falla, la cola se
/// mantiene y se vuelve a intentar con la siguiente conexión.
Future<bool> informarCola(ColaIntentos cola, ReportarIntentos reportar) async {
  final pendientes = await cola.pendientes();
  final desbordados = await cola.desbordados();
  if (pendientes.isEmpty && desbordados == 0) return false;
  await reportar(
    pendientes.map((intento) => intento.aMapa()).toList(),
    desbordados,
  );
  await cola.confirmarInformados(
    pendientes.map((intento) => intento.intentoId).toSet(),
    desbordados,
  );
  return true;
}

class IntentosServicio {
  IntentosServicio._();
  static final instancia = IntentosServicio._();

  final _functions = FirebaseFunctions.instanceFor(
    region: 'southamerica-east1',
  );
  StreamSubscription<bool>? _conexion;
  StreamSubscription<User?>? _sesion;
  bool _informando = false;

  void iniciar() {
    _conexion ??= ConectividadServicio().cambios.listen((conRed) {
      if (conRed) informarPendientes();
    });
    _sesion ??= FirebaseAuth.instance.authStateChanges().listen((user) {
      if (user != null) informarPendientes();
    });
  }

  Future<void> informarPendientes() async {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null || _informando) return;
    _informando = true;
    try {
      await informarCola(ColaIntentos(user.uid), (intentos, desbordados) async {
        await _functions.httpsCallable('reportarIntentosNoEntregados').call({
          'intentos': intentos,
          'desbordados': desbordados,
        });
      });
    } catch (error) {
      debugPrint('No se pudieron informar los intentos: $error');
    } finally {
      _informando = false;
    }
  }
}
