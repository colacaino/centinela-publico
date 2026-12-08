import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import '../core/modelos.dart';
import '../core/roles.dart';
import '../diseno/componentes.dart';
import '../diseno/tokens.dart';
import '../servicios/incidentes_servicio.dart';
import '../widgets/dialogo_motivo.dart';

/// Detalle de una alerta con su línea de tiempo (HU-08) y las acciones que el rol permite:
/// atender (HU-05), resolver con motivo (HU-07) o cancelar la propia (HU-24).
class DetalleAlertaPantalla extends StatefulWidget {
  const DetalleAlertaPantalla({
    super.key,
    required this.incidente,
    required this.usuario,
    this.servicio,
  });
  final Incidente incidente;
  final Usuario usuario;
  final IncidentesServicio? servicio;

  @override
  State<DetalleAlertaPantalla> createState() => _DetalleAlertaPantallaState();
}

class _DetalleAlertaPantallaState extends State<DetalleAlertaPantalla> {
  late final _servicio = widget.servicio ?? IncidentesServicio();
  late final Stream<Incidente?> _incidente = _servicio.observar(
    widget.incidente.id,
  );
  late final Stream<List<EventoIncidente>> _eventos = _servicio.eventos(
    widget.incidente.id,
  );
  bool _ocupado = false;

  Future<void> _ejecutar(Future<void> Function() accion, String hecho) async {
    final mensajero = ScaffoldMessenger.of(context);
    setState(() => _ocupado = true);
    try {
      await accion();
      mensajero.showSnackBar(SnackBar(content: Text(hecho)));
    } catch (_) {
      mensajero.showSnackBar(
        const SnackBar(
          content: Text(
            'No se aceptó: el estado de la alerta cambió. Revisa quién la atiende.',
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _ocupado = false);
    }
  }

  Future<void> _resolver(Incidente incidente) async {
    final motivo = await pedirMotivo(
      context,
      titulo: 'Marcar resuelta',
      accion: 'Marcar resuelta',
      ayuda: 'Qué se hizo',
    );
    if (motivo == null) return;
    await _ejecutar(
      () => _servicio.resolver(incidente.id, motivo),
      'Alerta resuelta',
    );
  }

  Future<void> _cancelar(Incidente incidente) async {
    final motivo = await pedirMotivo(
      context,
      titulo: 'Cancelar alerta',
      accion: 'Cancelar alerta',
      ayuda: 'Motivo de la cancelación',
    );
    if (motivo == null) return;
    await _ejecutar(
      () => _servicio.cancelar(incidente.id, motivo),
      'Alerta cancelada',
    );
  }

  @override
  Widget build(BuildContext context) => StreamBuilder<Incidente?>(
    stream: _incidente,
    initialData: widget.incidente,
    builder: (context, snapshot) {
      final incidente = snapshot.data ?? widget.incidente;
      final nivel = Nivel.desde(incidente.nivelEfectivo);
      final texto = Theme.of(context).textTheme;
      final usuario = widget.usuario;
      final esEmisor = incidente.emisorUid == usuario.uid;
      final puedeAtender =
          usuario.role != Roles.admin &&
          !esEmisor &&
          incidente.estado.pendiente &&
          incidente.vigente;
      final puedeResolver =
          incidente.estado == EstadoIncidente.acknowledged &&
          (incidente.acknowledgedBy == usuario.uid ||
              usuario.role == Roles.admin);
      final puedeCancelar =
          incidente.estado.pendiente &&
          (esEmisor || usuario.role == Roles.admin);
      return Scaffold(
        appBar: AppBar(title: const Text('Detalle de la alerta')),
        body: ListView(
          padding: const EdgeInsets.fromLTRB(
            Espacio.l,
            Espacio.s,
            Espacio.l,
            Espacio.xxl,
          ),
          children: [
            Container(
              padding: const EdgeInsets.all(Espacio.l),
              decoration: BoxDecoration(
                color: incidente.estado.terminal
                    ? Theme.of(context).colorScheme.surfaceContainerHigh
                    : nivel.color,
                borderRadius: BorderRadius.circular(Curva.control),
              ),
              child: PlacaSala(
                nombre: incidente.salaNombre,
                detalle: '${nivel.etiqueta}, nivel ${nivel.codigo}',
                color: incidente.estado.terminal ? null : nivel.sobreColor,
              ),
            ),
            const SizedBox(height: Espacio.s),
            Text(
              incidente.origen == 'dispositivo'
                  ? 'Desde el botón físico de la sala, a las ${incidente.horaTexto}'
                  : 'Envía ${esEmisor ? 'tú' : incidente.nombreEmisor}, a las ${incidente.horaTexto}',
              style: texto.bodyMedium,
            ),
            const SizedBox(height: Espacio.l),
            EstadoAlerta(estado: incidente.estado, nivel: nivel),
            if (incidente.textoAtiende != null)
              Padding(
                padding: const EdgeInsets.only(top: Espacio.xs),
                child: Text(incidente.textoAtiende!, style: texto.bodyMedium),
              ),
            const SizedBox(height: Espacio.l),
            if (puedeAtender)
              FilledButton.icon(
                onPressed: _ocupado
                    ? null
                    : () => _ejecutar(() async {
                        final ganador = await _servicio.reconocer(incidente.id);
                        // Otra persona tocó antes: no queda a cargo de esta persona.
                        final miUid = FirebaseAuth.instance.currentUser?.uid;
                        if (ganador.uid != null && ganador.uid != miUid) {
                          throw StateError('ya atendida');
                        }
                      }, 'Avisaste que vas en camino'),
                style: FilledButton.styleFrom(
                  backgroundColor: nivel.color,
                  foregroundColor: nivel.sobreColor,
                  minimumSize: const Size.fromHeight(64),
                ),
                icon: const Icon(Icons.directions_run),
                label: const Text('Voy yo'),
              ),
            if (puedeResolver)
              FilledButton.icon(
                onPressed: _ocupado ? null : () => _resolver(incidente),
                style: FilledButton.styleFrom(
                  backgroundColor: Paleta.salida,
                  foregroundColor: Colors.white,
                ),
                icon: const Icon(Icons.task_alt),
                label: const Text('Marcar resuelta'),
              ),
            if (puedeCancelar)
              Padding(
                padding: const EdgeInsets.only(top: Espacio.s),
                child: OutlinedButton.icon(
                  onPressed: _ocupado ? null : () => _cancelar(incidente),
                  icon: const Icon(Icons.cancel_outlined),
                  label: const Text('Cancelar alerta'),
                ),
              ),
            const SizedBox(height: Espacio.xl),
            Text('Qué pasó', style: texto.titleMedium),
            const SizedBox(height: Espacio.s),
            StreamBuilder<List<EventoIncidente>>(
              stream: _eventos,
              builder: (context, eventos) {
                if (eventos.hasError) {
                  return Text(
                    'No se pudo cargar la línea de tiempo.',
                    style: texto.bodyMedium,
                  );
                }
                final lista = eventos.data;
                if (lista == null) return const LinearProgressIndicator();
                return LineaDeTiempo(
                  eventos: lista,
                  inicio: incidente.createdAt,
                );
              },
            ),
          ],
        ),
      );
    },
  );
}

/// Línea de tiempo vertical: cada hito con su hora, el tiempo desde el envío y una señal
/// del color de lo que significó (verde cuando alguien atiende, rojo cuando escala).
class LineaDeTiempo extends StatelessWidget {
  const LineaDeTiempo({super.key, required this.eventos, required this.inicio});
  final List<EventoIncidente> eventos;
  final DateTime inicio;

  ({Color color, Patron patron}) _apariencia(String tipo) => switch (tipo) {
    'ACKNOWLEDGED' => (color: Paleta.salida, patron: Patron.fijo),
    'RESOLVED' => (color: Paleta.salida, patron: Patron.hueca),
    'ESCALATED' => (color: Paleta.critico, patron: Patron.fijo),
    'EXPIRED' || 'CANCELLED' => (color: Paleta.niebla, patron: Patron.hueca),
    _ => (color: Paleta.grafito, patron: Patron.fijo),
  };

  String _hora(DateTime value) =>
      '${value.hour.toString().padLeft(2, '0')}:${value.minute.toString().padLeft(2, '0')}:${value.second.toString().padLeft(2, '0')}';

  String _desde(DateTime value) {
    final segundos = value.difference(inicio).inSeconds;
    if (segundos <= 0) return '';
    return segundos < 60
        ? '+$segundos s'
        : '+${segundos ~/ 60} min ${segundos % 60} s';
  }

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    final linea = Theme.of(context).colorScheme.outline;
    if (eventos.isEmpty) {
      return Text('Sin eventos registrados.', style: texto.bodyMedium);
    }
    return Column(
      children: [
        for (var index = 0; index < eventos.length; index++)
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SizedBox(
                  width: 28,
                  child: Column(
                    children: [
                      Senal(
                        color: _apariencia(eventos[index].tipo).color,
                        patron: _apariencia(eventos[index].tipo).patron,
                        tamano: 10,
                      ),
                      if (index < eventos.length - 1)
                        Expanded(child: Container(width: 2, color: linea)),
                    ],
                  ),
                ),
                const SizedBox(width: Espacio.s),
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.only(bottom: Espacio.l, top: 2),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          eventos[index].descripcion,
                          style: texto.titleSmall,
                        ),
                        Text(
                          '${_hora(eventos[index].at)}  ${_desde(eventos[index].at)}',
                          style: texto.bodySmall?.copyWith(
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                        ),
                        if (eventos[index].motivo != null &&
                            eventos[index].motivo!.isNotEmpty)
                          Text(
                            'Motivo: ${eventos[index].motivo}',
                            style: texto.bodyMedium,
                          ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}
