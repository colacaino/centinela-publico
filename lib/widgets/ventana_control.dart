import 'package:flutter/material.dart';
import '../core/modelos.dart';
import '../diseno/componentes.dart';
import '../diseno/tokens.dart';
import '../servicios/ventanas_servicio.dart';

/// SP2.4: abrir y cerrar el simulacro, para admin y dirección. Es la misma franja que ven
/// los demás, con la acción al lado: así no hay dos avisos que digan lo mismo.
class VentanaControl extends StatefulWidget {
  const VentanaControl({super.key, required this.sedeId, this.servicio});
  final String sedeId;
  final VentanasServicio? servicio;

  @override
  State<VentanaControl> createState() => _VentanaControlState();
}

class _VentanaControlState extends State<VentanaControl> {
  late final _servicio = widget.servicio ?? VentanasServicio();
  late final Stream<VentanaSimulacro?> _ventana = _servicio.observarAbierta(
    widget.sedeId,
  );
  bool _ocupado = false;

  Future<void> _ejecutar(
    Future<void> Function() accion,
    String hecho,
    String error,
  ) async {
    final mensajero = ScaffoldMessenger.of(context);
    setState(() => _ocupado = true);
    try {
      await accion();
      mensajero.showSnackBar(SnackBar(content: Text(hecho)));
    } catch (_) {
      mensajero.showSnackBar(SnackBar(content: Text(error)));
    } finally {
      if (mounted) setState(() => _ocupado = false);
    }
  }

  Future<void> _abrir() async {
    final datos = await showModalBottomSheet<(String, int)>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => const _HojaAbrir(),
    );
    if (datos == null) return;
    final (descripcion, minutos) = datos;
    await _ejecutar(
      () => _servicio.abrir(
        fin: DateTime.now().add(Duration(minutes: minutos)),
        descripcion: descripcion,
      ),
      'Simulacro abierto: ya se pueden enviar alertas.',
      'No se pudo abrir el simulacro. Quizás ya hay uno abierto.',
    );
  }

  Future<void> _cerrar(VentanaSimulacro ventana) async {
    final confirmado = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('¿Cerrar el simulacro?'),
        content: Text(
          'Desde ese momento nadie podrá enviar alertas de «${ventana.descripcion}». '
          'El informe y la encuesta quedan disponibles.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Volver'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Cerrar simulacro'),
          ),
        ],
      ),
    );
    if (confirmado != true) return;
    await _ejecutar(
      () => _servicio.cerrar(ventana.id),
      'Simulacro cerrado.',
      'No se pudo cerrar el simulacro.',
    );
  }

  @override
  Widget build(BuildContext context) => StreamBuilder<VentanaSimulacro?>(
    stream: _ventana,
    builder: (context, snapshot) {
      final ventana = snapshot.data;
      final abierta = ventana != null && ventana.abiertaEn(DateTime.now());
      final Widget accion = _ocupado
          ? Padding(
              padding: const EdgeInsets.all(Espacio.s),
              child: SizedBox.square(
                dimension: 20,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: abierta ? Colors.white : null,
                ),
              ),
            )
          : abierta
          ? OutlinedButton(
              key: const ValueKey('cerrar-simulacro'),
              onPressed: () => _cerrar(ventana),
              style: OutlinedButton.styleFrom(
                foregroundColor: Colors.white,
                side: const BorderSide(color: Colors.white70),
                minimumSize: const Size(0, 44),
                padding: const EdgeInsets.symmetric(horizontal: Espacio.m),
              ),
              child: const Text('Cerrar'),
            )
          : FilledButton(
              key: const ValueKey('abrir-simulacro'),
              onPressed: _abrir,
              style: FilledButton.styleFrom(
                minimumSize: const Size(0, 44),
                padding: const EdgeInsets.symmetric(horizontal: Espacio.l),
              ),
              child: const Text('Abrir'),
            );
      return FranjaSimulacro(
        abierta: abierta,
        texto: abierta
            ? 'Simulacro hasta las ${ventana.horaFin}'
            : 'No hay simulacro abierto',
        detalle: abierta
            ? ventana.descripcion
            : 'Ábrelo para que el personal pueda enviar alertas.',
        accion: Padding(
          padding: const EdgeInsets.only(left: Espacio.s),
          child: accion,
        ),
      );
    },
  );
}

/// Hoja para abrir un simulacro: qué se simula y cuánto dura.
class _HojaAbrir extends StatefulWidget {
  const _HojaAbrir();

  @override
  State<_HojaAbrir> createState() => _HojaAbrirState();
}

class _HojaAbrirState extends State<_HojaAbrir> {
  static const _sugerencias = [
    'Evacuación por sismo',
    'Amago de incendio',
    'Emergencia médica en sala',
  ];
  final _descripcion = TextEditingController();
  int _minutos = 60;

  @override
  void dispose() {
    _descripcion.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    final listo = _descripcion.text.trim().isNotEmpty;
    return Padding(
      padding: EdgeInsets.fromLTRB(
        Espacio.l,
        0,
        Espacio.l,
        Espacio.xl + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Abrir simulacro', style: texto.headlineSmall),
          const SizedBox(height: Espacio.xs),
          Text(
            'Mientras esté abierto, el personal puede enviar alertas desde la app y los botones.',
            style: texto.bodyMedium,
          ),
          const SizedBox(height: Espacio.l),
          TextField(
            key: const ValueKey('simulacro-descripcion'),
            controller: _descripcion,
            textCapitalization: TextCapitalization.sentences,
            decoration: const InputDecoration(labelText: '¿Qué se simula?'),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: Espacio.s),
          Wrap(
            spacing: Espacio.s,
            runSpacing: Espacio.xs,
            children: [
              for (final sugerencia in _sugerencias)
                ActionChip(
                  label: Text(sugerencia),
                  onPressed: () => setState(() {
                    _descripcion.text = sugerencia;
                  }),
                ),
            ],
          ),
          const SizedBox(height: Espacio.l),
          Text('Duración', style: texto.titleSmall),
          const SizedBox(height: Espacio.s),
          SegmentedButton<int>(
            segments: const [
              ButtonSegment(value: 30, label: Text('30 min')),
              ButtonSegment(value: 60, label: Text('1 hora')),
              ButtonSegment(value: 120, label: Text('2 horas')),
            ],
            selected: {_minutos},
            showSelectedIcon: false,
            onSelectionChanged: (valor) =>
                setState(() => _minutos = valor.first),
          ),
          const SizedBox(height: Espacio.xl),
          FilledButton(
            key: const ValueKey('simulacro-confirmar'),
            onPressed: listo
                ? () => Navigator.pop(context, (
                    _descripcion.text.trim(),
                    _minutos,
                  ))
                : null,
            child: const Text('Abrir simulacro'),
          ),
        ],
      ),
    );
  }
}
