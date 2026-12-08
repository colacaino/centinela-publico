import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../core/modelos.dart';
import 'tokens.dart';

/// Patrón de la señal: el mismo lenguaje que el LED del botón físico (firmware, README).
enum Patron { fijo, lento, rapido, hueca }

/// La «señal»: el elemento propio de CENTINELA. Un punto con halo que se comporta como el LED
/// del botón, para que la app, el panel y el hardware hablen el mismo idioma. Si el sistema
/// pide reducir el movimiento, el parpadeo se reemplaza por un halo fijo más marcado.
class Senal extends StatefulWidget {
  const Senal({
    super.key,
    required this.color,
    this.patron = Patron.fijo,
    this.tamano = 12,
    this.etiquetaSemantica,
  });

  final Color color;
  final Patron patron;
  final double tamano;
  final String? etiquetaSemantica;

  @override
  State<Senal> createState() => _SenalState();
}

class _SenalState extends State<Senal> with SingleTickerProviderStateMixin {
  late final AnimationController _ciclo = AnimationController(
    vsync: this,
    duration: _duracion(),
  );

  Duration _duracion() => widget.patron == Patron.rapido
      ? const Duration(milliseconds: 480)
      : const Duration(milliseconds: 1800);

  bool get _anima =>
      widget.patron == Patron.lento || widget.patron == Patron.rapido;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sincronizar();
  }

  @override
  void didUpdateWidget(covariant Senal oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.patron != widget.patron) {
      _ciclo.duration = _duracion();
      _sincronizar();
    }
  }

  void _sincronizar() {
    final reducir = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    if (_anima && !reducir) {
      if (!_ciclo.isAnimating) _ciclo.repeat();
    } else {
      _ciclo.stop();
      _ciclo.value = 0.35;
    }
  }

  @override
  void dispose() {
    _ciclo.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final lado = widget.tamano * 2.2;
    final hueca = widget.patron == Patron.hueca;
    return Semantics(
      label: widget.etiquetaSemantica,
      child: SizedBox.square(
        dimension: lado,
        child: AnimatedBuilder(
          animation: _ciclo,
          builder: (context, _) {
            // El halo crece y se desvanece, como la luz de un LED en una caja.
            final fase = _anima ? _ciclo.value : 0.35;
            final halo = hueca ? 0.0 : Curves.easeOut.transform(fase);
            return Stack(
              alignment: Alignment.center,
              children: [
                if (!hueca)
                  Container(
                    width: widget.tamano + (lado - widget.tamano) * halo,
                    height: widget.tamano + (lado - widget.tamano) * halo,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: widget.color.withValues(
                        alpha: 0.32 * (1 - halo) + 0.06,
                      ),
                    ),
                  ),
                Container(
                  width: widget.tamano,
                  height: widget.tamano,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: hueca ? Colors.transparent : widget.color,
                    border: Border.all(
                      color: widget.color,
                      width: hueca ? 2 : 0,
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

/// Cómo se ve cada estado de una alerta: color, patrón de la señal y texto. Nunca solo color.
({Color color, Patron patron}) aparienciaEstado(
  EstadoIncidente estado,
  Nivel nivel,
) {
  switch (estado) {
    case EstadoIncidente.created:
    case EstadoIncidente.notified:
      return (color: nivel.color, patron: Patron.lento);
    case EstadoIncidente.escalated:
      return (color: Paleta.critico, patron: Patron.rapido);
    case EstadoIncidente.acknowledged:
      return (color: Paleta.salida, patron: Patron.fijo);
    case EstadoIncidente.resolved:
      return (color: Paleta.salida, patron: Patron.hueca);
    case EstadoIncidente.cancelled:
    case EstadoIncidente.expired:
      return (color: Paleta.niebla, patron: Patron.hueca);
  }
}

/// Estado de una alerta: señal + texto.
class EstadoAlerta extends StatelessWidget {
  const EstadoAlerta({
    super.key,
    required this.estado,
    required this.nivel,
    this.tinta,
  });

  final EstadoIncidente estado;
  final Nivel nivel;

  /// Sobre un fondo de color (pantalla de alarma): señal y texto en la tinta de ese fondo.
  final Color? tinta;

  @override
  Widget build(BuildContext context) {
    final apariencia = aparienciaEstado(estado, nivel);
    final color = tinta ?? apariencia.color;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Senal(color: color, patron: apariencia.patron, tamano: 10),
        const SizedBox(width: Espacio.xs),
        Text(
          estado.etiqueta,
          style: Theme.of(
            context,
          ).textTheme.labelMedium?.copyWith(color: tinta),
        ),
      ],
    );
  }
}

/// Placa de sala: el nombre de la sala como el letrero de su puerta. Es lo primero que necesita
/// saber quien recibe una alerta: dónde.
class PlacaSala extends StatelessWidget {
  const PlacaSala({
    super.key,
    required this.nombre,
    this.detalle,
    this.color,
    this.tamano = PlacaTamano.normal,
  });

  final String nombre;
  final String? detalle;
  final Color? color;
  final PlacaTamano tamano;

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    final tinta = color ?? Theme.of(context).colorScheme.onSurface;
    final estilo = switch (tamano) {
      PlacaTamano.compacta => texto.headlineMedium?.copyWith(
        fontFamily: Fuente.letrero,
        fontWeight: FontWeight.w700,
      ),
      PlacaTamano.normal => texto.displaySmall,
      PlacaTamano.alarma => texto.displayLarge,
    };
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(
          nombre,
          style: estilo?.copyWith(color: tinta),
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
        ),
        if (detalle != null && detalle!.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: Espacio.xs),
            child: Text(
              detalle!,
              style: texto.bodyMedium?.copyWith(
                color: tinta.withValues(alpha: 0.8),
              ),
            ),
          ),
      ],
    );
  }
}

enum PlacaTamano { compacta, normal, alarma }

/// Franja de simulacro: diagonales ámbar y pizarra, como una cinta de precaución. Aparece en
/// toda pantalla donde se puede emitir, para que nadie confunda un ejercicio con un evento real
/// (HU-13 y HU-36).
class FranjaSimulacro extends StatelessWidget {
  const FranjaSimulacro({
    super.key,
    required this.texto,
    this.abierta = true,
    this.detalle,
    this.accion,
  });

  final String texto;
  final bool abierta;

  /// Segunda línea opcional, por ejemplo la descripción del simulacro.
  final String? detalle;

  /// Acción opcional al final de la franja (dirección abre o cierra el simulacro aquí).
  final Widget? accion;

  Widget _textos(TextStyle? estilo, Color? color) {
    final principal = Text(texto, style: estilo?.copyWith(color: color));
    if (detalle == null) return principal;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        principal,
        Text(
          detalle!,
          style: estilo?.copyWith(
            color: color?.withValues(alpha: 0.8),
            fontWeight: FontWeight.w400,
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final estilo = Theme.of(context).textTheme.labelLarge;
    if (!abierta) {
      return Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(
          horizontal: Espacio.l,
          vertical: Espacio.m,
        ),
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.surfaceContainerHigh,
          borderRadius: BorderRadius.circular(Curva.placa),
        ),
        child: Row(
          children: [
            Senal(color: Paleta.niebla, patron: Patron.hueca, tamano: 10),
            const SizedBox(width: Espacio.s),
            Expanded(child: _textos(estilo, null)),
            ?accion,
          ],
        ),
      );
    }
    return ClipRRect(
      borderRadius: BorderRadius.circular(Curva.placa),
      child: CustomPaint(
        painter: const _Diagonales(),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: Espacio.m,
            vertical: Espacio.s,
          ),
          child: Container(
            padding: const EdgeInsets.symmetric(
              horizontal: Espacio.m,
              vertical: Espacio.s,
            ),
            decoration: BoxDecoration(
              color: Paleta.pizarra,
              borderRadius: BorderRadius.circular(Curva.placa),
            ),
            child: Row(
              children: [
                const Senal(
                  color: Paleta.apoyo,
                  patron: Patron.lento,
                  tamano: 10,
                ),
                const SizedBox(width: Espacio.s),
                Expanded(child: _textos(estilo, Colors.white)),
                ?accion,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Diagonales extends CustomPainter {
  const _Diagonales();

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = Paleta.apoyo);
    final franja = Paint()..color = Paleta.pizarra;
    const ancho = 10.0;
    for (
      double x = -size.height;
      x < size.width + size.height;
      x += ancho * 2
    ) {
      final path = Path()
        ..moveTo(x, size.height)
        ..lineTo(x + size.height, 0)
        ..lineTo(x + size.height + ancho, 0)
        ..lineTo(x + ancho, size.height)
        ..close();
      canvas.drawPath(path, franja);
    }
  }

  @override
  bool shouldRepaint(covariant _Diagonales oldDelegate) => false;
}

/// Marca de CENTINELA: la señal roja junto al nombre. Sin mayúsculas forzadas.
class MarcaCentinela extends StatelessWidget {
  const MarcaCentinela({
    super.key,
    this.tamano = 28,
    this.color,
    this.animada = false,
  });

  final double tamano;
  final Color? color;
  final bool animada;

  @override
  Widget build(BuildContext context) {
    final tinta = color ?? Theme.of(context).colorScheme.onSurface;
    return Semantics(
      label: 'Centinela',
      excludeSemantics: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Senal(
            color: Paleta.critico,
            patron: animada ? Patron.lento : Patron.fijo,
            tamano: tamano * 0.42,
          ),
          SizedBox(width: tamano * 0.18),
          Text(
            'Centinela',
            style: TextStyle(
              fontFamily: Fuente.titulo,
              fontWeight: FontWeight.w700,
              fontSize: tamano,
              height: 1,
              letterSpacing: -0.02 * tamano,
              color: tinta,
            ),
          ),
        ],
      ),
    );
  }
}

/// Anillo de cuenta regresiva hasta el escalamiento (HU-35). El arco se vacía a medida que pasa
/// el tiempo; el número va al centro para que se lea sin interpretar el gráfico.
class AnilloTiempo extends StatelessWidget {
  const AnilloTiempo({
    super.key,
    required this.restante,
    required this.total,
    this.color = Colors.white,
    this.tamano = 88,
  });

  final Duration restante;
  final Duration total;
  final Color color;
  final double tamano;

  @override
  Widget build(BuildContext context) {
    final fraccion = total.inMilliseconds == 0
        ? 0.0
        : (restante.inMilliseconds / total.inMilliseconds).clamp(0.0, 1.0);
    final segundos = restante.inSeconds.clamp(0, 9999);
    return SizedBox.square(
      dimension: tamano,
      child: CustomPaint(
        painter: _Arco(fraccion: fraccion, color: color),
        child: Center(
          child: Text(
            '$segundos s',
            style: TextStyle(
              fontFamily: Fuente.titulo,
              fontWeight: FontWeight.w700,
              fontSize: tamano * 0.24,
              color: color,
              fontFeatures: const [FontFeature.tabularFigures()],
            ),
          ),
        ),
      ),
    );
  }
}

class _Arco extends CustomPainter {
  const _Arco({required this.fraccion, required this.color});

  final double fraccion;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final grosor = size.width * 0.07;
    final rect = (Offset.zero & size).deflate(grosor / 2);
    canvas.drawArc(
      rect,
      0,
      math.pi * 2,
      false,
      Paint()
        ..color = color.withValues(alpha: 0.25)
        ..style = PaintingStyle.stroke
        ..strokeWidth = grosor,
    );
    canvas.drawArc(
      rect,
      -math.pi / 2,
      math.pi * 2 * fraccion,
      false,
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round
        ..strokeWidth = grosor,
    );
  }

  @override
  bool shouldRepaint(covariant _Arco oldDelegate) =>
      oldDelegate.fraccion != fraccion || oldDelegate.color != color;
}
