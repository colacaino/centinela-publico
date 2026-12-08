import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/configuracion.dart';
import '../core/modelos.dart';
import '../core/roles.dart';
import '../diseno/componentes.dart';
import '../diseno/tokens.dart';
import '../servicios/conectividad_servicio.dart';
import '../servicios/configuracion_servicio.dart';
import '../servicios/envio_alerta.dart';
import '../servicios/incidentes_servicio.dart';
import '../servicios/intentos_servicio.dart';
import '../servicios/ventanas_servicio.dart';
import '../widgets/dialogo_motivo.dart';
import '../widgets/ventana_control.dart';
import 'encuesta_pantalla.dart';
import 'perfil_pantalla.dart';

/// HU-03 y CU-02: pantalla de emisión para todos los roles, excepto admin.
class EmisionPantalla extends StatefulWidget {
  const EmisionPantalla({super.key, required this.usuario});
  final Usuario usuario;

  @override
  State<EmisionPantalla> createState() => _EmisionPantallaState();
}

class _EmisionPantallaState extends State<EmisionPantalla> {
  final _incidents = IncidentesServicio();
  final _configuracion = ConfiguracionServicio();
  final _conectividad = ConectividadServicio();
  final _ventanas = VentanasServicio();
  late final EnvioAlertaControlador _envio;
  late final Stream<VentanaSimulacro?> _ventana;
  Timer? _reloj;
  String? _salaRecordada;

  String get _claveSala => 'centinela_ultima_sala:${widget.usuario.uid}';

  @override
  void initState() {
    super.initState();
    _envio = EnvioAlertaControlador(
      crear: _incidents.crear,
      hayRed: _conectividad.hayRedAhora,
      cola: ColaIntentos(widget.usuario.uid),
    );
    IntentosServicio.instancia.informarPendientes();
    _ventana = _ventanas.observarAbierta(widget.usuario.sedeId);
    // La ventana termina a su hora aunque nadie la cierre.
    _reloj = Timer.periodic(const Duration(seconds: 30), (_) {
      if (mounted) setState(() {});
    });
    // La sala del último aviso queda elegida: bajo estrés, un paso menos.
    SharedPreferences.getInstance()
        .then((preferencias) {
          final sala = preferencias.getString(_claveSala);
          if (mounted && sala != null) setState(() => _salaRecordada = sala);
        })
        .catchError((Object _) {});
  }

  Future<void> _enviar(String nivel, Sala sala) async {
    SharedPreferences.getInstance()
        .then((preferencias) => preferencias.setString(_claveSala, sala.id))
        .catchError((Object _) => false);
    await _envio.enviar(nivel: nivel, salaId: sala.id, salaNombre: sala.nombre);
  }

  @override
  void dispose() {
    _reloj?.cancel();
    _envio.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const MarcaCentinela(tamano: 22),
      actions: [
        IconButton(
          tooltip: 'Perfil y ajustes',
          onPressed: () => Navigator.push(
            context,
            MaterialPageRoute(
              builder: (_) => PerfilPantalla(usuario: widget.usuario),
            ),
          ),
          icon: const Icon(Icons.account_circle_outlined),
        ),
        const SizedBox(width: Espacio.xs),
      ],
    ),
    body: StreamBuilder<bool>(
      stream: _conectividad.cambios,
      initialData: true,
      builder: (context, conexion) => StreamBuilder<List<Sala>>(
        stream: _incidents.salas(widget.usuario.sedeId),
        builder: (context, salas) => StreamBuilder<ConfiguracionSede>(
          stream: _configuracion.observar(widget.usuario.sedeId),
          builder: (context, configuracion) => StreamBuilder<VentanaSimulacro?>(
            stream: _ventana,
            builder: (context, ventana) => ListenableBuilder(
              listenable: _envio,
              builder: (context, _) => EmisionVista(
                nombreUsuario: widget.usuario.nombre,
                ventana: ventana.data,
                salaInicialId: _salaRecordada,
                // Dirección abre y cierra el simulacro desde la misma franja.
                franja: widget.usuario.role == Roles.direccion
                    ? VentanaControl(sedeId: widget.usuario.sedeId)
                    : null,
                // HU-26: aparece solo si hay una encuesta por responder, después del
                // formulario para no empujarlo hacia abajo. Quien también recibe alertas
                // la ve en la pestaña «Alertas».
                pie: widget.usuario.role == Roles.docente
                    ? const EncuestaAviso()
                    : null,
                salas: salas.data ?? const [],
                configuracion: configuracion.data ?? const ConfiguracionSede(),
                conRed: conexion.data ?? true,
                estado: _envio.estado,
                mensaje: _envio.mensaje,
                ocupado: _envio.ocupado,
                onEnviar: _enviar,
                recientes: _AlertaReciente(
                  usuario: widget.usuario,
                  servicio: _incidents,
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

/// Parte visual de la emisión, separada de Firebase para poder probarla.
///
/// Orden pensado para el estrés: primero dónde (la sala), después qué tan urgente, y al final
/// un solo botón grande con el color del nivel elegido. Nada se envía sin confirmar.
class EmisionVista extends StatefulWidget {
  const EmisionVista({
    super.key,
    required this.nombreUsuario,
    required this.salas,
    required this.configuracion,
    required this.conRed,
    required this.estado,
    required this.mensaje,
    required this.ocupado,
    required this.onEnviar,
    this.ventana,
    this.encabezado,
    this.franja,
    this.pie,
    this.recientes,
    this.salaInicialId,
  });

  final String nombreUsuario;
  final List<Sala> salas;
  final ConfiguracionSede configuracion;
  final bool conRed;
  final EstadoEnvio estado;
  final String? mensaje;
  final bool ocupado;
  final void Function(String nivel, Sala sala) onEnviar;
  final VentanaSimulacro? ventana;
  final Widget? encabezado;

  /// Reemplaza la franja del simulacro (dirección la usa con la acción de abrir o cerrar).
  final Widget? franja;

  /// Contenido secundario al final, como la encuesta pendiente.
  final Widget? pie;
  final Widget? recientes;

  /// Sala elegida de antemano: la del último aviso enviado desde este teléfono.
  final String? salaInicialId;

  @override
  State<EmisionVista> createState() => _EmisionVistaState();
}

class _EmisionVistaState extends State<EmisionVista> {
  String? _nivel;
  String? _salaId;
  bool _salaRecordada = false;
  final _resultado = GlobalKey();

  @override
  void initState() {
    super.initState();
    _usarSalaInicial();
  }

  @override
  void didUpdateWidget(EmisionVista anterior) {
    super.didUpdateWidget(anterior);
    _usarSalaInicial();
    // Tras enviar, el resultado queda a la vista aunque el botón estuviera abajo.
    if (widget.mensaje != null && widget.mensaje != anterior.mensaje) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final contexto = _resultado.currentContext;
        if (contexto != null && contexto.mounted) {
          Scrollable.ensureVisible(
            contexto,
            alignment: 0.3,
            duration: const Duration(milliseconds: 300),
            curve: Curves.easeOut,
          );
        }
      });
    }
  }

  void _usarSalaInicial() {
    final inicial = widget.salaInicialId;
    if (_salaId != null || inicial == null) return;
    if (widget.salas.any((sala) => sala.id == inicial)) {
      _salaId = inicial;
      _salaRecordada = true;
    }
  }

  Sala? get _sala {
    for (final sala in widget.salas) {
      if (sala.id == _salaId) return sala;
    }
    return null;
  }

  Future<void> _elegirSala() async {
    final elegida = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => _SelectorSala(salas: widget.salas, actual: _salaId),
    );
    if (elegida != null) {
      setState(() {
        _salaId = elegida;
        _salaRecordada = false;
      });
    }
  }

  Future<void> _confirmar() async {
    final codigo = _nivel;
    final sala = _sala;
    if (codigo == null || sala == null) return;
    final nivel = Nivel.desde(codigo);
    final texto = Theme.of(context).textTheme;
    final confirmado = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('¿Enviar alerta ${nivel.etiqueta.toLowerCase()}?'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(Espacio.l),
              decoration: BoxDecoration(
                color: nivel.color,
                borderRadius: BorderRadius.circular(Curva.control),
              ),
              child: PlacaSala(
                nombre: sala.nombre,
                detalle: 'Nivel ${nivel.codigo}: ${nivel.etiqueta}',
                color: nivel.sobreColor,
                tamano: PlacaTamano.compacta,
              ),
            ),
            const SizedBox(height: Espacio.l),
            Text('Sala: ${sala.nombre}', style: texto.bodyMedium),
            Text(
              'Recibe: ${widget.configuracion.destinatarios(codigo)}',
              style: texto.bodyMedium,
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Volver'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            style: FilledButton.styleFrom(
              backgroundColor: nivel.color,
              foregroundColor: nivel.sobreColor,
            ),
            child: const Text('Enviar alerta'),
          ),
        ],
      ),
    );
    if (confirmado == true) {
      HapticFeedback.heavyImpact();
      widget.onEnviar(codigo, sala);
    }
  }

  @override
  Widget build(BuildContext context) {
    final sala = _sala;
    final texto = Theme.of(context).textTheme;
    // HU-36: la app lo refleja, pero quien rechaza fuera de ventana es el servidor.
    final ventana = widget.ventana;
    final ventanaAbierta = ventana != null && ventana.abiertaEn(DateTime.now());
    final bloqueado = widget.ocupado || !ventanaAbierta;
    final puedeEnviar = !bloqueado && _nivel != null && sala != null;
    final nivelElegido = _nivel == null ? null : Nivel.desde(_nivel!);
    return ListView(
      padding: const EdgeInsets.fromLTRB(
        Espacio.l,
        Espacio.s,
        Espacio.l,
        Espacio.xxl,
      ),
      children: [
        Text('Hola, ${widget.nombreUsuario}', style: texto.headlineMedium),
        const SizedBox(height: Espacio.l),
        if (widget.encabezado != null) ...[
          widget.encabezado!,
          const SizedBox(height: Espacio.m),
        ],
        widget.franja ??
            FranjaSimulacro(
              abierta: ventanaAbierta,
              texto: ventanaAbierta
                  ? 'Simulacro autorizado hasta las ${ventana.horaFin}'
                  : 'No hay simulacro abierto. Usa el canal habitual.',
            ),
        if (!widget.conRed) ...[
          const SizedBox(height: Espacio.s),
          const _Aviso(
            icono: Icons.wifi_off,
            color: Paleta.critico,
            texto: 'Sin conexión: usa el canal habitual.',
          ),
        ],
        const SizedBox(height: Espacio.xl),
        Text('¿Dónde estás?', style: texto.titleMedium),
        const SizedBox(height: Espacio.s),
        _PlacaSelector(
          key: const ValueKey('selector-sala'),
          sala: sala,
          habilitado: !bloqueado,
          onTap: _elegirSala,
        ),
        if (_salaRecordada && sala != null)
          Padding(
            padding: const EdgeInsets.only(top: Espacio.xs),
            child: Text(
              'Es la sala de tu último aviso. Tócala si estás en otra.',
              style: texto.bodySmall,
            ),
          ),
        const SizedBox(height: Espacio.xl),
        Text('¿Qué tan urgente es?', style: texto.titleMedium),
        const SizedBox(height: Espacio.s),
        for (final nivel in Nivel.values) ...[
          _TeclaNivel(
            key: ValueKey('nivel-${nivel.codigo}'),
            nivel: nivel,
            recibe: widget.configuracion.destinatarios(nivel.codigo),
            elegido: _nivel == nivel.codigo,
            habilitado: !bloqueado,
            onTap: () {
              HapticFeedback.selectionClick();
              setState(() => _nivel = nivel.codigo);
            },
          ),
          const SizedBox(height: Espacio.s),
        ],
        const SizedBox(height: Espacio.m),
        SizedBox(
          height: 64,
          child: FilledButton.icon(
            key: const ValueKey('boton-enviar'),
            onPressed: puedeEnviar ? _confirmar : null,
            style: nivelElegido == null
                ? null
                : FilledButton.styleFrom(
                    backgroundColor: nivelElegido.color,
                    foregroundColor: nivelElegido.sobreColor,
                  ),
            icon: const Icon(Icons.campaign_outlined),
            label: Text(
              nivelElegido == null
                  ? 'Enviar alerta'
                  : 'Enviar alerta ${nivelElegido.etiqueta.toLowerCase()}',
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600),
            ),
          ),
        ),
        if (!puedeEnviar && !bloqueado)
          Padding(
            padding: const EdgeInsets.only(top: Espacio.s),
            child: Text(
              sala == null && _nivel == null
                  ? 'Para enviar, elige la sala y qué tan urgente es.'
                  : sala == null
                  ? 'Para enviar, elige la sala.'
                  : 'Para enviar, elige qué tan urgente es.',
              textAlign: TextAlign.center,
              style: texto.bodySmall,
            ),
          ),
        if (widget.mensaje != null) ...[
          const SizedBox(height: Espacio.l),
          KeyedSubtree(
            key: _resultado,
            child: _EstadoEnvioTarjeta(
              estado: widget.estado,
              mensaje: widget.mensaje!,
            ),
          ),
        ],
        if (widget.recientes != null) ...[
          const SizedBox(height: Espacio.l),
          widget.recientes!,
        ],
        if (widget.pie != null) ...[
          const SizedBox(height: Espacio.xl),
          widget.pie!,
        ],
      ],
    );
  }
}

/// La sala elegida, como el letrero de la puerta. Tocar abre el buscador.
class _PlacaSelector extends StatelessWidget {
  const _PlacaSelector({
    super.key,
    required this.sala,
    required this.habilitado,
    required this.onTap,
  });

  final Sala? sala;
  final bool habilitado;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final esquema = Theme.of(context).colorScheme;
    final texto = Theme.of(context).textTheme;
    final sala = this.sala;
    final detalle = sala == null
        ? null
        : [
            sala.piso,
            sala.edificio,
          ].whereType<String>().where((value) => value.isNotEmpty).join(', ');
    return Semantics(
      button: true,
      label: sala == null ? 'Elegir sala' : 'Sala ${sala.nombre}. Cambiar sala',
      excludeSemantics: true,
      child: Material(
        color: esquema.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(Curva.placa),
          side: BorderSide(
            color: sala == null ? esquema.outline : esquema.onSurface,
            width: sala == null ? 1 : 2,
          ),
        ),
        child: InkWell(
          onTap: habilitado ? onTap : null,
          borderRadius: BorderRadius.circular(Curva.placa),
          child: Padding(
            padding: const EdgeInsets.all(Espacio.l),
            child: Row(
              children: [
                Expanded(
                  child: sala == null
                      ? Text(
                          'Elige la sala',
                          style: texto.headlineMedium?.copyWith(
                            fontFamily: Fuente.letrero,
                            color: esquema.onSurfaceVariant,
                          ),
                        )
                      : PlacaSala(
                          nombre: sala.nombre,
                          detalle: detalle,
                          tamano: PlacaTamano.normal,
                        ),
                ),
                Icon(
                  sala == null ? Icons.search : Icons.swap_horiz,
                  color: esquema.onSurfaceVariant,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Buscador de salas en una hoja inferior: en un liceo puede haber decenas.
class _SelectorSala extends StatefulWidget {
  const _SelectorSala({required this.salas, required this.actual});
  final List<Sala> salas;
  final String? actual;

  @override
  State<_SelectorSala> createState() => _SelectorSalaState();
}

class _SelectorSalaState extends State<_SelectorSala> {
  String _filtro = '';

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    final filtro = _filtro.trim().toLowerCase();
    final salas = widget.salas
        .where(
          (sala) =>
              filtro.isEmpty ||
              '${sala.nombre} ${sala.piso ?? ''} ${sala.edificio ?? ''}'
                  .toLowerCase()
                  .contains(filtro),
        )
        .toList();
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.8,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: Espacio.l),
              child: Text('¿Dónde estás?', style: texto.headlineSmall),
            ),
            if (widget.salas.length > 6)
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  Espacio.l,
                  Espacio.m,
                  Espacio.l,
                  0,
                ),
                child: TextField(
                  autofocus: true,
                  onChanged: (value) => setState(() => _filtro = value),
                  decoration: const InputDecoration(
                    labelText: 'Buscar sala',
                    prefixIcon: Icon(Icons.search),
                  ),
                ),
              ),
            const SizedBox(height: Espacio.s),
            if (widget.salas.isEmpty)
              Padding(
                padding: const EdgeInsets.all(Espacio.l),
                child: Text(
                  'Tu sede aún no tiene salas. Pide al administrador que las cree en el panel.',
                  style: texto.bodyMedium,
                ),
              )
            else if (salas.isEmpty)
              Padding(
                padding: const EdgeInsets.all(Espacio.l),
                child: Text(
                  'Ninguna sala coincide con «$_filtro».',
                  style: texto.bodyMedium,
                ),
              ),
            Flexible(
              child: ListView.separated(
                shrinkWrap: true,
                padding: const EdgeInsets.fromLTRB(
                  Espacio.s,
                  0,
                  Espacio.s,
                  Espacio.xl,
                ),
                itemCount: salas.length,
                separatorBuilder: (_, _) => const Divider(indent: Espacio.l),
                itemBuilder: (context, index) {
                  final sala = salas[index];
                  final detalle = [sala.piso, sala.edificio]
                      .whereType<String>()
                      .where((value) => value.isNotEmpty)
                      .join(', ');
                  return ListTile(
                    minTileHeight: 64,
                    title: Text(
                      sala.nombre,
                      style: texto.headlineSmall?.copyWith(
                        fontFamily: Fuente.letrero,
                      ),
                    ),
                    subtitle: detalle.isEmpty ? null : Text(detalle),
                    trailing: sala.id == widget.actual
                        ? const Icon(Icons.check)
                        : null,
                    onTap: () => Navigator.pop(context, sala.id),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Tecla de nivel. Sin elegir, una franja del color; elegida, se llena como un letrero
/// encendido. El texto siempre nombra el nivel y quién lo recibe.
class _TeclaNivel extends StatelessWidget {
  const _TeclaNivel({
    super.key,
    required this.nivel,
    required this.recibe,
    required this.elegido,
    required this.habilitado,
    required this.onTap,
  });

  final Nivel nivel;
  final String recibe;
  final bool elegido;
  final bool habilitado;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final esquema = Theme.of(context).colorScheme;
    final texto = Theme.of(context).textTheme;
    final fondo = elegido ? nivel.color : esquema.surface;
    final tinta = elegido ? nivel.sobreColor : esquema.onSurface;
    return Semantics(
      selected: elegido,
      button: true,
      child: Opacity(
        opacity: habilitado ? 1 : 0.55,
        child: Material(
          color: fondo,
          clipBehavior: Clip.antiAlias,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(Curva.control),
            side: BorderSide(color: elegido ? nivel.color : esquema.outline),
          ),
          child: InkWell(
            onTap: habilitado ? onTap : null,
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Container(width: 10, color: nivel.color),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(
                        Espacio.l,
                        Espacio.m,
                        Espacio.m,
                        Espacio.m,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            nivel.etiqueta,
                            style: texto.headlineSmall?.copyWith(color: tinta),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            nivel.descripcion,
                            style: texto.bodyMedium?.copyWith(color: tinta),
                          ),
                          const SizedBox(height: Espacio.xs),
                          Text(
                            'Recibe: $recibe',
                            style: texto.bodySmall?.copyWith(
                              color: elegido
                                  ? tinta.withValues(alpha: 0.85)
                                  : null,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  Padding(
                    padding: const EdgeInsets.only(right: Espacio.l),
                    child: Center(
                      child: elegido
                          ? Icon(Icons.check_circle, color: tinta, size: 28)
                          : Icon(
                              Icons.circle_outlined,
                              color: esquema.outline,
                              size: 28,
                            ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Aviso extends StatelessWidget {
  const _Aviso({required this.icono, required this.color, required this.texto});
  final IconData icono;
  final Color color;
  final String texto;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(
      horizontal: Espacio.l,
      vertical: Espacio.m,
    ),
    decoration: BoxDecoration(
      color: color,
      borderRadius: BorderRadius.circular(Curva.placa),
    ),
    child: Row(
      children: [
        Icon(icono, color: Colors.white),
        const SizedBox(width: Espacio.m),
        Expanded(
          child: Text(
            texto,
            style: Theme.of(
              context,
            ).textTheme.labelLarge?.copyWith(color: Colors.white),
          ),
        ),
      ],
    ),
  );
}

/// HU-32: el estado combina texto, ícono y color, y sale de la respuesta del servidor.
class _EstadoEnvioTarjeta extends StatelessWidget {
  const _EstadoEnvioTarjeta({required this.estado, required this.mensaje});
  final EstadoEnvio estado;
  final String mensaje;

  @override
  Widget build(BuildContext context) {
    final (icono, color) = switch (estado) {
      EstadoEnvio.enviada => (Icons.check_circle, Paleta.salida),
      EstadoEnvio.enviando => (Icons.sync, Paleta.grafito),
      EstadoEnvio.sinConexion => (Icons.wifi_off, Paleta.urgente),
      _ => (Icons.error, Paleta.critico),
    };
    return Semantics(
      liveRegion: true,
      child: _Aviso(icono: icono, color: color, texto: mensaje),
    );
  }
}

/// HU-23: la última alerta propia, con quién la atiende en tiempo real.
class _AlertaReciente extends StatelessWidget {
  const _AlertaReciente({required this.usuario, required this.servicio});
  final Usuario usuario;
  final IncidentesServicio servicio;

  Future<void> _cancelar(BuildContext context, Incidente incidente) async {
    final mensajero = ScaffoldMessenger.of(context);
    final motivo = await pedirMotivo(
      context,
      titulo: 'Cancelar alerta',
      accion: 'Cancelar alerta',
      ayuda: 'Motivo de la cancelación',
    );
    if (motivo == null) return;
    try {
      await servicio.cancelar(incidente.id, motivo);
      mensajero.showSnackBar(const SnackBar(content: Text('Alerta cancelada')));
    } catch (_) {
      mensajero.showSnackBar(
        const SnackBar(
          content: Text(
            'No se pudo cancelar: quizás ya la están atendiendo. Contacta a esa persona.',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) => StreamBuilder<List<Incidente>>(
    stream: servicio.emitidosPor(usuario),
    builder: (context, snapshot) {
      final valores = snapshot.data ?? const <Incidente>[];
      if (valores.isEmpty) return const SizedBox.shrink();
      final incidente = valores.first;
      final nivel = Nivel.desde(incidente.nivel);
      final texto = Theme.of(context).textTheme;
      return Card(
        child: Padding(
          padding: const EdgeInsets.all(Espacio.l),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Tu última alerta', style: texto.bodySmall),
              const SizedBox(height: Espacio.xs),
              PlacaSala(
                nombre: incidente.salaNombre,
                detalle: '${nivel.etiqueta}, ${incidente.horaTexto}',
                tamano: PlacaTamano.compacta,
              ),
              const SizedBox(height: Espacio.m),
              EstadoAlerta(estado: incidente.estado, nivel: nivel),
              if (incidente.textoAtiende != null)
                Padding(
                  padding: const EdgeInsets.only(top: Espacio.xs),
                  child: Text(incidente.textoAtiende!, style: texto.bodyMedium),
                ),
              if (incidente.estado == EstadoIncidente.escalated)
                Padding(
                  padding: const EdgeInsets.only(top: Espacio.xs),
                  child: Text(
                    'Nadie la ha atendido todavía: usa el canal habitual.',
                    style: texto.bodyMedium?.copyWith(
                      color: Paleta.critico,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              if (incidente.estado.pendiente)
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton.icon(
                    onPressed: () => _cancelar(context, incidente),
                    icon: const Icon(Icons.cancel_outlined),
                    label: const Text('Cancelar esta alerta'),
                  ),
                ),
            ],
          ),
        ),
      );
    },
  );
}
