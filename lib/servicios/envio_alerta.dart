import 'dart:async';
import 'dart:math';
import 'package:flutter/foundation.dart';
import 'intentos_servicio.dart';

/// Estado del envío. «Enviada» solo se alcanza con la respuesta del servidor (HU-32).
enum EstadoEnvio {
  inactivo,
  enviando,
  sinConexion,
  enviada,
  noEnviada,
  rechazada,
}

/// El servidor rechazó la alerta. Reintentar no cambiaría el resultado.
class RechazoEmision implements Exception {
  const RechazoEmision(this.motivo);
  final String motivo;
}

/// La solicitud no llegó o no hubo respuesta. Se puede reintentar con la misma clave.
class FallaTransitoria implements Exception {
  const FallaTransitoria();
}

typedef CrearAlerta =
    Future<void> Function({
      required String nivel,
      required String salaId,
      required String clave,
      required Duration tiempoMaximo,
      int? retrasoSeg,
    });

const _codigosTransitorios = {
  'unavailable',
  'deadline-exceeded',
  'internal',
  'unknown',
  'aborted',
};

/// Traduce un error del backend a una excepción de emisión. Sin conexión, Android
/// entrega `internal` o `unavailable`, así que esos códigos se consideran transitorios.
Exception clasificarErrorEmision(String codigo, Object? detalles) {
  if (_codigosTransitorios.contains(codigo)) return const FallaTransitoria();
  final motivo = detalles is Map ? detalles['motivo']?.toString() : null;
  switch (motivo) {
    case 'FUERA_DE_VENTANA':
      return const RechazoEmision(
        'No hay una ventana de simulacro abierta. Usa el canal habitual.',
      );
    case 'SALA_OBLIGATORIA':
      return const RechazoEmision('Debes seleccionar una sala.');
    case 'SALA_INVALIDA':
      return const RechazoEmision(
        'La sala ya no está disponible. Elige otra o usa el canal habitual.',
      );
    case 'FRECUENCIA':
      return const RechazoEmision(
        'Se enviaron demasiadas alertas seguidas. Usa el canal habitual.',
      );
  }
  switch (codigo) {
    case 'permission-denied':
      return const RechazoEmision(
        'Tu cuenta no tiene permiso para emitir. Usa el canal habitual.',
      );
    case 'unauthenticated':
      return const RechazoEmision(
        'Tu sesión terminó. Vuelve a ingresar y usa el canal habitual.',
      );
    case 'failed-precondition':
      return const RechazoEmision(
        'Tu cuenta aún no puede emitir. Usa el canal habitual.',
      );
    default:
      return const RechazoEmision(
        'El servidor no aceptó la alerta. Usa el canal habitual.',
      );
  }
}

String claveAleatoria() {
  final random = Random.secure();
  return List.generate(
    16,
    (_) => random.nextInt(256).toRadixString(16).padLeft(2, '0'),
  ).join();
}

/// HU-30 y SP1.4: avisa de inmediato si no hay conexión, reintenta 60 s con la misma
/// clave y, si no lo logra, muestra «NO ENVIADA» y guarda el intento para informarlo.
class EnvioAlertaControlador extends ChangeNotifier {
  EnvioAlertaControlador({
    required this._crear,
    required this._hayRed,
    required this._cola,
    DateTime Function()? ahora,
    Future<void> Function(Duration)? esperar,
    String Function()? generarClave,
  }) : _ahora = ahora ?? DateTime.now,
       _esperar = esperar ?? Future<void>.delayed,
       _generarClave = generarClave ?? claveAleatoria;

  static const plazoReintento = Duration(seconds: 60);
  static const pausaReintento = Duration(seconds: 5);
  static const tiempoPorIntento = Duration(seconds: 10);

  final CrearAlerta _crear;
  final Future<bool> Function() _hayRed;
  final ColaIntentos _cola;
  final DateTime Function() _ahora;
  final Future<void> Function(Duration) _esperar;
  final String Function() _generarClave;

  EstadoEnvio _estado = EstadoEnvio.inactivo;
  String? _motivoRechazo;
  String? _salaNombre;

  EstadoEnvio get estado => _estado;
  String? get salaNombre => _salaNombre;

  bool get ocupado =>
      _estado == EstadoEnvio.enviando || _estado == EstadoEnvio.sinConexion;

  String? get mensaje {
    switch (_estado) {
      case EstadoEnvio.inactivo:
        return null;
      case EstadoEnvio.enviando:
        return 'Enviando…';
      case EstadoEnvio.sinConexion:
        return 'Sin conexión, reintentando: usa el canal habitual';
      case EstadoEnvio.enviada:
        return 'Alerta enviada';
      case EstadoEnvio.noEnviada:
        return 'No enviada: usa el canal habitual';
      case EstadoEnvio.rechazada:
        return 'No se pudo enviar. $_motivoRechazo';
    }
  }

  void _cambiar(EstadoEnvio estado) {
    if (_estado == estado) return;
    _estado = estado;
    notifyListeners();
  }

  Future<void> enviar({
    required String nivel,
    required String salaId,
    required String salaNombre,
  }) async {
    if (ocupado) return;
    _salaNombre = salaNombre;
    _motivoRechazo = null;
    final inicio = _ahora();
    final clave = _generarClave();
    var primerIntento = true;
    _cambiar(await _hayRed() ? EstadoEnvio.enviando : EstadoEnvio.sinConexion);
    while (true) {
      final transcurrido = _ahora().difference(inicio);
      final restante = plazoReintento - transcurrido;
      if (restante <= Duration.zero) break;
      if (await _hayRed()) {
        try {
          await _crear(
            nivel: nivel,
            salaId: salaId,
            clave: clave,
            tiempoMaximo: restante < tiempoPorIntento
                ? restante
                : tiempoPorIntento,
            retrasoSeg: primerIntento || transcurrido.inSeconds == 0
                ? null
                : transcurrido.inSeconds,
          );
          _cambiar(EstadoEnvio.enviada);
          return;
        } on RechazoEmision catch (rechazo) {
          _motivoRechazo = rechazo.motivo;
          _cambiar(EstadoEnvio.rechazada);
          return;
        } catch (_) {
          // Sin respuesta: se avisa y se reintenta con la misma clave.
        }
        primerIntento = false;
      }
      _cambiar(EstadoEnvio.sinConexion);
      final espera = plazoReintento - _ahora().difference(inicio);
      if (espera <= Duration.zero) break;
      await _esperar(espera < pausaReintento ? espera : pausaReintento);
    }
    await _cola.agregar(
      IntentoNoEntregado(
        intentoId: clave,
        idempotencyKey: clave,
        nivel: nivel,
        salaId: salaId,
        ocurridoAtMillis: inicio.millisecondsSinceEpoch,
      ),
    );
    _cambiar(EstadoEnvio.noEnviada);
  }
}
