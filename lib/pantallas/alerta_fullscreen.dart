import 'dart:async';
import 'package:audioplayers/audioplayers.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:vibration/vibration.dart';
import '../diseno/componentes.dart';
import '../diseno/tokens.dart';
import '../core/modelos.dart';
import '../servicios/incidentes_servicio.dart';
import '../servicios/volumen_alarma.dart';

class AlertaFullscreen extends StatefulWidget {
  const AlertaFullscreen({super.key, required this.incidente});
  final Incidente incidente;

  @override
  State<AlertaFullscreen> createState() => _AlertaFullscreenState();
}

class _AlertaFullscreenState extends State<AlertaFullscreen> {
  final _player = AudioPlayer();
  final _service = IncidentesServicio();
  StreamSubscription<Incidente?>? _subscription;
  Timer? _reloj;
  late Incidente _incident;
  Timer? _guardia;
  int? _originalVolume;
  int _maximumVolume = 0;
  bool _silenced = false;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _incident = widget.incidente;
    _startAlarm();
    _reloj = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
    _subscription = _service.observar(_incident.id).listen((latest) {
      if (latest == null || !mounted) return;
      setState(() => _incident = latest);
      if (latest.estado == EstadoIncidente.acknowledged ||
          latest.estado.terminal) {
        _silence();
      }
    });
  }

  Future<void> _startAlarm() async {
    _originalVolume = await VolumenAlarma.obtenerVolumen();
    _maximumVolume = await VolumenAlarma.obtenerVolumenMaximo();
    if (_maximumVolume > 0) await VolumenAlarma.fijarVolumen(_maximumVolume);
    // Como en las apps de conductor: mientras nadie atienda, si la persona baja el volumen
    // se vuelve a subir, y si otra app o una llamada cortó el sonido, se reanuda.
    _guardia = Timer.periodic(const Duration(seconds: 1), (_) => _keepAlarm());
    try {
      if (await Vibration.hasVibrator()) {
        await Vibration.vibrate(
          pattern: [0, 800, 400, 800, 400],
          intensities: [0, 255, 0, 255, 0],
          repeat: 0,
        );
      }
    } catch (_) {}
    try {
      await _player.setAudioContext(
        AudioContext(
          android: const AudioContextAndroid(
            isSpeakerphoneOn: false,
            stayAwake: true,
            contentType: AndroidContentType.sonification,
            usageType: AndroidUsageType.alarm,
            // Pide el audio para sí: pausa TikTok, Reels, YouTube o un audio de WhatsApp
            // en vez de solo bajarles el volumen.
            audioFocus: AndroidAudioFocus.gainTransient,
          ),
        ),
      );
      await _player.setReleaseMode(ReleaseMode.loop);
      await _player.play(AssetSource('sonidos/alerta.wav'));
    } catch (_) {}
  }

  Future<void> _keepAlarm() async {
    if (_silenced || !mounted) return;
    if (_maximumVolume > 0 &&
        await VolumenAlarma.obtenerVolumen() < _maximumVolume) {
      await VolumenAlarma.fijarVolumen(_maximumVolume);
    }
    // Android no deja que otra app suene fuerte durante una llamada; al cortar, la alarma
    // vuelve a sonar sola si todavía nadie la atendió.
    if (_player.state != PlayerState.playing && !_silenced) {
      try {
        await _player.resume();
      } catch (_) {}
    }
  }

  Future<void> _silence() async {
    if (_silenced) return;
    _silenced = true;
    _guardia?.cancel();
    try {
      await Vibration.cancel();
    } catch (_) {}
    try {
      await _player.stop();
    } catch (_) {}
    if (_originalVolume != null) {
      await VolumenAlarma.fijarVolumen(_originalVolume!);
    }
    if (mounted) setState(() {});
  }

  Future<void> _acknowledge() async {
    if (_busy) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final ganador = await _service.reconocer(_incident.id);
      await _silence();
      final miUid = FirebaseAuth.instance.currentUser?.uid;
      // Si varias personas tocan «Voy yo» a la vez, el servidor deja a cargo solo a la
      // primera. Las demás no salen de la pantalla: ven quién va y que no necesitan ir.
      if (ganador.uid != null && ganador.uid != miUid) {
        if (mounted) {
          setState(
            () => _error =
                'Se te adelantaron: ya va ${ganador.nombre ?? 'otra persona'}. No necesitas ir.',
          );
        }
        return;
      }
      if (mounted) Navigator.pop(context);
    } catch (_) {
      if (mounted) {
        setState(
          () => _error =
              'No se pudo registrar la atención; otra persona pudo tomarla antes.',
        );
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    _subscription?.cancel();
    _reloj?.cancel();
    _guardia?.cancel();
    _silence();
    _player.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final alreadyHandled =
        _incident.estado == EstadoIncidente.acknowledged ||
        _incident.estado.terminal;
    // La alarma no se puede silenciar ni cerrar: suena hasta que alguien toca «Voy yo»,
    // hasta que otra persona la toma (entonces se apaga sola en todos los teléfonos) o
    // hasta que la alerta se cierra.
    return PopScope(
      canPop: alreadyHandled,
      child: VistaAlarma(
        incidente: _incident,
        ahora: DateTime.now(),
        miUid: FirebaseAuth.instance.currentUser?.uid,
        ocupada: _busy,
        error: _error,
        onAtender: _acknowledge,
        onCerrar: () => Navigator.pop(context),
      ),
    );
  }
}

/// Parte visual de la alarma, sin Firebase ni audio, para poder probarla y verla en capturas.
class VistaAlarma extends StatelessWidget {
  const VistaAlarma({
    super.key,
    required this.incidente,
    required this.ahora,
    this.miUid,
    required this.ocupada,
    required this.onAtender,
    required this.onCerrar,
    this.error,
  });

  final Incidente incidente;
  final DateTime ahora;

  /// Cuenta de este teléfono, para distinguir «vas tú» de «va otra persona».
  final String? miUid;
  final bool ocupada;
  final String? error;
  final VoidCallback onAtender;
  final VoidCallback onCerrar;

  /// HU-35: si nadie atiende, a los 90 s escala y a los 5 min vence. El anillo muestra el
  /// próximo hito para que quien recibe sepa cuánto tiempo tiene.
  ({Duration restante, Duration total, String rotulo})? _hito(DateTime ahora) {
    if (!incidente.estado.pendiente) return null;
    if (incidente.estado != EstadoIncidente.escalated) {
      final limite = incidente.createdAt.add(_escalamiento);
      if (limite.isAfter(ahora)) {
        return (
          restante: limite.difference(ahora),
          total: _escalamiento,
          rotulo: 'para escalar',
        );
      }
    }
    final total = incidente.expiresAt.difference(incidente.createdAt);
    final restante = incidente.expiresAt.difference(ahora);
    if (restante.isNegative) return null;
    return (restante: restante, total: total, rotulo: 'para vencer');
  }

  static const _escalamiento = Duration(seconds: 90);

  @override
  Widget build(BuildContext context) {
    final nivel = Nivel.desde(incidente.nivelEfectivo);
    final tinta = nivel.sobreColor;
    final texto = Theme.of(context).textTheme;
    final alreadyHandled =
        incidente.estado == EstadoIncidente.acknowledged ||
        incidente.estado.terminal;
    final hito = _hito(ahora);
    final origen = incidente.origen == 'dispositivo'
        ? 'Botón físico de la sala'
        : 'Enviada por ${incidente.nombreEmisor}';
    return Scaffold(
      backgroundColor: nivel.color,
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(
                  Espacio.xl,
                  Espacio.l,
                  Espacio.xl,
                  Espacio.l,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const FranjaSimulacro(
                      texto: 'Simulacro: no es un evento real',
                    ),
                    const SizedBox(height: Espacio.xl),
                    Row(
                      children: [
                        Senal(
                          color: tinta,
                          patron: alreadyHandled ? Patron.fijo : Patron.rapido,
                          tamano: 14,
                        ),
                        const SizedBox(width: Espacio.s),
                        Text(
                          '${nivel.etiqueta}, nivel ${nivel.codigo}',
                          style: texto.headlineSmall?.copyWith(color: tinta),
                        ),
                      ],
                    ),
                    if (incidente.nivelEfectivo != incidente.nivel)
                      Padding(
                        padding: const EdgeInsets.only(top: Espacio.xs),
                        child: Text(
                          'Escalada: nadie la atendió a tiempo',
                          style: texto.bodyMedium?.copyWith(color: tinta),
                        ),
                      ),
                    const SizedBox(height: Espacio.l),
                    Semantics(
                      header: true,
                      child: PlacaSala(
                        nombre: incidente.salaNombre,
                        color: tinta,
                        tamano: PlacaTamano.alarma,
                      ),
                    ),
                    const SizedBox(height: Espacio.s),
                    Text(
                      '$origen a las ${incidente.horaTexto}',
                      style: texto.bodyLarge?.copyWith(color: tinta),
                    ),
                    const SizedBox(height: Espacio.xl),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.center,
                      children: [
                        if (hito != null) ...[
                          AnilloTiempo(
                            restante: hito.restante,
                            total: hito.total,
                            color: tinta,
                            tamano: 84,
                          ),
                          const SizedBox(width: Espacio.l),
                        ],
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              EstadoAlerta(
                                estado: incidente.estado,
                                nivel: nivel,
                                tinta: tinta,
                              ),
                              const SizedBox(height: Espacio.xs),
                              Text(
                                hito != null
                                    ? 'Quedan ${hito.restante.inSeconds} s ${hito.rotulo}.'
                                    : (incidente.textoAtiende ?? ''),
                                style: texto.bodyMedium?.copyWith(color: tinta),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    if (error != null)
                      Padding(
                        padding: const EdgeInsets.only(top: Espacio.l),
                        child: Text(
                          error!,
                          style: texto.bodyLarge?.copyWith(
                            color: tinta,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                Espacio.xl,
                0,
                Espacio.xl,
                Espacio.xl,
              ),
              child: alreadyHandled
                  ? Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (incidente.acknowledgedByName != null)
                          Padding(
                            padding: const EdgeInsets.only(bottom: Espacio.m),
                            child: Semantics(
                              liveRegion: true,
                              child: Text(
                                incidente.acknowledgedBy == miUid
                                    ? 'Vas tú. El resto ya sabe que atiendes.'
                                    : 'Va ${incidente.acknowledgedByName}. No necesitas ir.',
                                textAlign: TextAlign.center,
                                style: texto.headlineSmall?.copyWith(
                                  color: tinta,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ),
                        FilledButton(
                          onPressed: onCerrar,
                          style: FilledButton.styleFrom(
                            backgroundColor: tinta,
                            foregroundColor: nivel.color,
                            minimumSize: const Size.fromHeight(64),
                          ),
                          child: const Text('Cerrar'),
                        ),
                      ],
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        FilledButton.icon(
                          onPressed: ocupada ? null : onAtender,
                          style: FilledButton.styleFrom(
                            backgroundColor: tinta,
                            foregroundColor: nivel.color,
                            minimumSize: const Size.fromHeight(76),
                            textStyle: texto.headlineSmall,
                          ),
                          icon: ocupada
                              ? SizedBox.square(
                                  dimension: 22,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2.5,
                                    color: nivel.color,
                                  ),
                                )
                              : const Icon(Icons.directions_run, size: 30),
                          label: const Text('Voy yo'),
                        ),
                        const SizedBox(height: Espacio.s),
                        Text(
                          'Al tocar «Voy yo», el resto sabe que tú atiendes.',
                          textAlign: TextAlign.center,
                          style: texto.bodySmall?.copyWith(color: tinta),
                        ),
                      ],
                    ),
            ),
          ],
        ),
      ),
    );
  }
}
