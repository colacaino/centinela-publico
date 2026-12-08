import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';
import '../core/mensajes.dart';
import '../diseno/tokens.dart';
import '../servicios/encuesta_servicio.dart';

/// HU-26: aviso de encuesta pendiente. Se muestra solo si hay una por responder; si la
/// consulta falla (sin red, por ejemplo), no muestra nada: la encuesta nunca estorba.
class EncuestaAviso extends StatefulWidget {
  const EncuestaAviso({super.key, this.servicio});
  final EncuestaServicio? servicio;

  @override
  State<EncuestaAviso> createState() => _EncuestaAvisoState();
}

class _EncuestaAvisoState extends State<EncuestaAviso> {
  late final EncuestaServicio _servicio = widget.servicio ?? EncuestaServicio();
  EncuestaPendiente? _pendiente;

  @override
  void initState() {
    super.initState();
    _consultar();
  }

  Future<void> _consultar() async {
    try {
      final pendiente = await _servicio.pendiente();
      if (mounted) setState(() => _pendiente = pendiente);
    } catch (_) {
      // Sin encuesta visible: no es información crítica.
    }
  }

  Future<void> _abrir() async {
    final pendiente = _pendiente;
    if (pendiente == null) return;
    final respondida = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) =>
            EncuestaPantalla(pendiente: pendiente, servicio: _servicio),
      ),
    );
    if (respondida == true && mounted) setState(() => _pendiente = null);
  }

  @override
  Widget build(BuildContext context) {
    final pendiente = _pendiente;
    if (pendiente == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: Espacio.l),
      child: TarjetaEncuesta(
        descripcion: pendiente.descripcion,
        onResponder: _abrir,
      ),
    );
  }
}

/// La tarjeta del aviso, separada para probarla sin Firebase.
class TarjetaEncuesta extends StatelessWidget {
  const TarjetaEncuesta({
    super.key,
    required this.descripcion,
    required this.onResponder,
  });
  final String descripcion;
  final VoidCallback onResponder;

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    final esquema = Theme.of(context).colorScheme;
    return Material(
      color: esquema.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(Curva.control),
        side: const BorderSide(color: Paleta.apoyo, width: 2),
      ),
      child: InkWell(
        key: const ValueKey('encuesta-aviso'),
        borderRadius: BorderRadius.circular(Curva.control),
        onTap: onResponder,
        child: Padding(
          padding: const EdgeInsets.all(Espacio.l),
          child: Row(
            children: [
              const Icon(Icons.rate_review_outlined, size: 32),
              const SizedBox(width: Espacio.m),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '¿Cómo te fue en «$descripcion»?',
                      style: texto.titleMedium,
                    ),
                    const SizedBox(height: Espacio.xs),
                    Text(
                      'Tres preguntas, menos de un minuto. Es anónima y ayuda a mejorar el protocolo.',
                      style: texto.bodySmall,
                    ),
                  ],
                ),
              ),
              const Icon(Icons.chevron_right),
            ],
          ),
        ),
      ),
    );
  }
}

class EncuestaPantalla extends StatefulWidget {
  const EncuestaPantalla({
    super.key,
    required this.pendiente,
    required this.servicio,
  });
  final EncuestaPendiente pendiente;
  final EncuestaServicio servicio;

  @override
  State<EncuestaPantalla> createState() => _EncuestaPantallaState();
}

class _EncuestaPantallaState extends State<EncuestaPantalla> {
  bool _enviando = false;
  String? _error;

  Future<void> _enviar(
    int supo,
    LlegadaAlarma alarma,
    String comentario,
  ) async {
    setState(() {
      _enviando = true;
      _error = null;
    });
    try {
      await widget.servicio.responder(
        ventanaId: widget.pendiente.ventanaId,
        supoQueHacer: supo,
        alarma: alarma,
        comentario: comentario,
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Gracias. Tu respuesta quedó guardada.')),
      );
      Navigator.pop(context, true);
    } on FirebaseFunctionsException catch (error) {
      setState(() => _error = mensajeCallable(error));
    } catch (_) {
      setState(() => _error = 'No se pudo enviar. Revisa tu conexión.');
    } finally {
      if (mounted) setState(() => _enviando = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Encuesta del simulacro')),
    body: EncuestaVista(
      descripcion: widget.pendiente.descripcion,
      enviando: _enviando,
      error: _error,
      onEnviar: _enviar,
    ),
  );
}

/// Parte visual de la encuesta, separada de Firebase para probarla.
class EncuestaVista extends StatefulWidget {
  const EncuestaVista({
    super.key,
    required this.descripcion,
    required this.onEnviar,
    this.enviando = false,
    this.error,
  });
  final String descripcion;
  final bool enviando;
  final String? error;
  final void Function(int supo, LlegadaAlarma alarma, String comentario)
  onEnviar;

  @override
  State<EncuestaVista> createState() => _EncuestaVistaState();
}

class _EncuestaVistaState extends State<EncuestaVista> {
  static const _escala = ['Nada', 'Poco', 'Algo', 'Bastante', 'Totalmente'];
  int? _supo;
  LlegadaAlarma? _alarma;
  final _comentario = TextEditingController();

  @override
  void dispose() {
    _comentario.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    final listo = _supo != null && _alarma != null && !widget.enviando;
    return ListView(
      padding: const EdgeInsets.fromLTRB(
        Espacio.l,
        Espacio.s,
        Espacio.l,
        Espacio.xxl,
      ),
      children: [
        Text(widget.descripcion, style: texto.headlineSmall),
        const SizedBox(height: Espacio.xs),
        Text(
          'Es anónima: no guardamos quién respondió. Las respuestas se ven juntas en el informe del simulacro.',
          style: texto.bodyMedium,
        ),
        const SizedBox(height: Espacio.xl),
        Text('1. ¿Supiste qué hacer?', style: texto.titleMedium),
        const SizedBox(height: Espacio.s),
        Row(
          children: [
            for (var valor = 1; valor <= 5; valor++) ...[
              if (valor > 1) const SizedBox(width: Espacio.xs),
              Expanded(
                child: _Opcion(
                  key: ValueKey('supo-$valor'),
                  titulo: '$valor',
                  detalle: _escala[valor - 1],
                  elegida: _supo == valor,
                  onTap: () => setState(() => _supo = valor),
                ),
              ),
            ],
          ],
        ),
        Padding(
          padding: const EdgeInsets.only(top: Espacio.xs),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('1: nada', style: texto.bodySmall),
              Text('5: totalmente', style: texto.bodySmall),
            ],
          ),
        ),
        const SizedBox(height: Espacio.xl),
        Text('2. ¿La alarma te llegó a tiempo?', style: texto.titleMedium),
        const SizedBox(height: Espacio.s),
        for (final opcion in LlegadaAlarma.values)
          Padding(
            padding: const EdgeInsets.only(bottom: Espacio.xs),
            child: _Opcion(
              key: ValueKey('alarma-${opcion.codigo}'),
              titulo: opcion.etiqueta,
              elegida: _alarma == opcion,
              onTap: () => setState(() => _alarma = opcion),
              ancha: true,
            ),
          ),
        const SizedBox(height: Espacio.xl),
        Text('3. ¿Algo que mejorar? (opcional)', style: texto.titleMedium),
        const SizedBox(height: Espacio.s),
        TextField(
          key: const ValueKey('encuesta-comentario'),
          controller: _comentario,
          maxLength: 500,
          minLines: 3,
          maxLines: 6,
          textCapitalization: TextCapitalization.sentences,
          decoration: const InputDecoration(
            hintText:
                'Por ejemplo: no escuché la alarma porque tenía el teléfono en silencio.',
            helperText: 'No escribas nombres de personas.',
          ),
        ),
        if (widget.error != null) ...[
          const SizedBox(height: Espacio.s),
          Text(
            widget.error!,
            style: texto.bodyMedium?.copyWith(
              color: Paleta.critico,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
        const SizedBox(height: Espacio.l),
        FilledButton(
          key: const ValueKey('encuesta-enviar'),
          onPressed: listo
              ? () => widget.onEnviar(_supo!, _alarma!, _comentario.text)
              : null,
          child: Text(widget.enviando ? 'Enviando…' : 'Enviar respuesta'),
        ),
      ],
    );
  }
}

class _Opcion extends StatelessWidget {
  const _Opcion({
    super.key,
    required this.titulo,
    required this.elegida,
    required this.onTap,
    this.detalle,
    this.ancha = false,
  });
  final String titulo;
  final String? detalle;
  final bool elegida;
  final bool ancha;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final esquema = Theme.of(context).colorScheme;
    final texto = Theme.of(context).textTheme;
    final tinta = elegida ? esquema.surface : esquema.onSurface;
    return Semantics(
      selected: elegida,
      button: true,
      label: detalle == null ? null : '$titulo, $detalle',
      child: Material(
        color: elegida ? esquema.onSurface : esquema.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(Curva.control),
          side: BorderSide(
            color: elegida ? esquema.onSurface : esquema.outline,
          ),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(Curva.control),
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 56),
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: Espacio.m,
                vertical: Espacio.s,
              ),
              child: ancha
                  ? Row(
                      children: [
                        Icon(
                          elegida
                              ? Icons.radio_button_checked
                              : Icons.radio_button_unchecked,
                          color: tinta,
                        ),
                        const SizedBox(width: Espacio.m),
                        Expanded(
                          child: Text(
                            titulo,
                            style: texto.titleSmall?.copyWith(color: tinta),
                          ),
                        ),
                      ],
                    )
                  : Center(
                      child: ExcludeSemantics(
                        excluding: detalle != null,
                        child: Text(
                          titulo,
                          style: texto.titleLarge?.copyWith(color: tinta),
                        ),
                      ),
                    ),
            ),
          ),
        ),
      ),
    );
  }
}
