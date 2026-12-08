import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/modelos.dart';
import '../core/roles.dart';
import '../diseno/componentes.dart';
import '../diseno/tokens.dart';
import '../servicios/notificaciones_servicio.dart';
import '../servicios/permisos_servicio.dart';

const _claveVista = 'centinela_bienvenida_v1';

/// Muestra la bienvenida la primera vez que una persona entra en este teléfono; después,
/// directamente su pantalla.
class PrimerUso extends StatefulWidget {
  const PrimerUso({super.key, required this.usuario, required this.child});
  final Usuario usuario;
  final Widget child;

  @override
  State<PrimerUso> createState() => _PrimerUsoState();
}

class _PrimerUsoState extends State<PrimerUso> {
  late final Future<bool> _vista = SharedPreferences.getInstance().then(
    (preferencias) =>
        preferencias.getBool('$_claveVista:${widget.usuario.uid}') ?? false,
  );
  bool _terminada = false;

  Future<void> _terminar() async {
    final preferencias = await SharedPreferences.getInstance();
    await preferencias.setBool('$_claveVista:${widget.usuario.uid}', true);
    if (mounted) setState(() => _terminada = true);
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<bool>(
    future: _vista,
    builder: (context, vista) {
      if (!vista.hasData) {
        return const Scaffold(
          body: Center(child: MarcaCentinela(tamano: 34, animada: true)),
        );
      }
      if (vista.data! || _terminada) return widget.child;
      return BienvenidaPantalla(usuario: widget.usuario, onTerminar: _terminar);
    },
  );
}

/// Tres pasos: qué es, que solo funciona en simulacros y, para quien recibe alertas, que el
/// teléfono pueda avisar con sonido y en pantalla completa (HU-22).
class BienvenidaPantalla extends StatefulWidget {
  const BienvenidaPantalla({
    super.key,
    required this.usuario,
    required this.onTerminar,
  });
  final Usuario usuario;
  final VoidCallback onTerminar;

  @override
  State<BienvenidaPantalla> createState() => _BienvenidaPantallaState();
}

class _BienvenidaPantallaState extends State<BienvenidaPantalla> {
  final _paginas = PageController();
  int _actual = 0;

  bool get _recibe => Roles.esReceptor(widget.usuario.role);
  int get _total => _recibe ? 3 : 2;

  void _siguiente() {
    if (_actual == _total - 1) {
      widget.onTerminar();
      return;
    }
    _paginas.nextPage(
      duration: const Duration(milliseconds: 280),
      curve: Curves.easeOutCubic,
    );
  }

  @override
  void dispose() {
    _paginas.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    final paginas = <Widget>[
      _Paso(
        ilustracion: const _IlustracionSala(),
        titulo: 'Pide apoyo sin salir de la sala',
        cuerpo: _recibe
            ? 'Cuando alguien pida apoyo, sonará una alarma en tu teléfono con la sala y la urgencia. Toca «Voy yo» y el resto sabrá que vas en camino.'
            : 'Elige la sala y qué tan urgente es. Inspectoría recibe la alarma al instante, y tú ves quién va en camino.',
      ),
      _Paso(
        ilustracion: const Padding(
          padding: EdgeInsets.symmetric(horizontal: Espacio.xl),
          child: FranjaSimulacro(texto: 'Simulacro autorizado hasta las 11:30'),
        ),
        titulo: 'Solo para simulacros',
        cuerpo:
            'CENTINELA funciona solo cuando la dirección abre un simulacro, y lo verás marcado con esta franja. En cualquier otro momento, o si algo falla, usa el canal habitual de tu establecimiento.',
      ),
      if (_recibe) const _PasoPermisos(),
    ];
    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(
                Espacio.xl,
                Espacio.l,
                Espacio.s,
                0,
              ),
              child: Row(
                children: [
                  const MarcaCentinela(tamano: 22),
                  const Spacer(),
                  TextButton(
                    onPressed: widget.onTerminar,
                    child: const Text('Omitir'),
                  ),
                ],
              ),
            ),
            Expanded(
              child: PageView(
                controller: _paginas,
                onPageChanged: (pagina) => setState(() => _actual = pagina),
                children: paginas,
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                Espacio.xl,
                0,
                Espacio.xl,
                Espacio.xl,
              ),
              child: Row(
                children: [
                  Semantics(
                    label: 'Paso ${_actual + 1} de $_total',
                    child: Row(
                      children: [
                        for (var index = 0; index < _total; index++)
                          AnimatedContainer(
                            duration: const Duration(milliseconds: 200),
                            margin: const EdgeInsets.only(right: Espacio.xs),
                            width: index == _actual ? 22 : 8,
                            height: 8,
                            decoration: BoxDecoration(
                              color: index == _actual
                                  ? Theme.of(context).colorScheme.onSurface
                                  : Theme.of(context).colorScheme.outline,
                              borderRadius: BorderRadius.circular(4),
                            ),
                          ),
                      ],
                    ),
                  ),
                  const Spacer(),
                  FilledButton(
                    onPressed: _siguiente,
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(140, 56),
                    ),
                    child: Text(
                      _actual == _total - 1 ? 'Empezar' : 'Siguiente',
                      style: texto.labelLarge,
                    ),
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

class _Paso extends StatelessWidget {
  const _Paso({
    required this.ilustracion,
    required this.titulo,
    required this.cuerpo,
  });
  final Widget ilustracion;
  final String titulo;
  final String cuerpo;

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    return SingleChildScrollView(
      padding: const EdgeInsets.symmetric(vertical: Espacio.xxl),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          ilustracion,
          const SizedBox(height: Espacio.xxl),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: Espacio.xl),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(titulo, style: texto.headlineLarge),
                const SizedBox(height: Espacio.m),
                Text(cuerpo, style: texto.bodyLarge),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Una alerta en miniatura: la sala como letrero sobre el color de la urgencia.
class _IlustracionSala extends StatelessWidget {
  const _IlustracionSala();

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: Espacio.xl),
    child: Container(
      padding: const EdgeInsets.all(Espacio.xl),
      decoration: BoxDecoration(
        color: Paleta.urgente,
        borderRadius: BorderRadius.circular(Curva.hoja),
      ),
      child: Row(
        children: [
          const Expanded(
            child: PlacaSala(
              nombre: 'Sala 204',
              detalle: 'Urgente, hace 12 s',
              color: Colors.white,
            ),
          ),
          const Senal(color: Colors.white, patron: Patron.lento, tamano: 16),
        ],
      ),
    ),
  );
}

/// Revisa y pide los permisos que hacen sonar la alarma. Se puede volver a revisar en
/// Perfil > Diagnóstico del teléfono.
class _PasoPermisos extends StatefulWidget {
  const _PasoPermisos();

  @override
  State<_PasoPermisos> createState() => _PasoPermisosState();
}

class _PasoPermisosState extends State<_PasoPermisos>
    with WidgetsBindingObserver {
  bool? _notificaciones;
  bool? _pantallaCompleta;
  bool? _bateria;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _revisar();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _revisar();
  }

  Future<void> _revisar() async {
    final notificaciones = await NotificacionesServicio.instancia
        .notificacionesHabilitadas();
    final pantalla = await PermisosServicio.puedeFullScreen();
    final bateria = await PermisosServicio.ignoraOptimizacionBateria();
    if (!mounted) return;
    setState(() {
      _notificaciones = notificaciones;
      _pantallaCompleta = pantalla;
      _bateria = bateria;
    });
  }

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    return SingleChildScrollView(
      padding: const EdgeInsets.symmetric(
        horizontal: Espacio.xl,
        vertical: Espacio.xxl,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Que tu teléfono te avise', style: texto.headlineLarge),
          const SizedBox(height: Espacio.m),
          Text(
            'Para que la alarma suene aunque el teléfono esté bloqueado, activa estos tres permisos.',
            style: texto.bodyLarge,
          ),
          const SizedBox(height: Espacio.xl),
          _Permiso(
            titulo: 'Notificaciones',
            detalle: 'Para recibir la alarma.',
            listo: _notificaciones,
            accion: 'Revisar',
            onTap: _revisar,
          ),
          _Permiso(
            titulo: 'Pantalla completa',
            detalle:
                'Para mostrar la alerta aunque el teléfono esté bloqueado.',
            listo: _pantallaCompleta,
            accion: 'Permitir',
            onTap: PermisosServicio.abrirAjusteFullScreen,
          ),
          _Permiso(
            titulo: 'Sin ahorro de batería',
            detalle: 'Para que el sistema no retrase los avisos.',
            listo: _bateria,
            accion: 'Permitir',
            onTap: PermisosServicio.abrirAjusteBateria,
          ),
        ],
      ),
    );
  }
}

class _Permiso extends StatelessWidget {
  const _Permiso({
    required this.titulo,
    required this.detalle,
    required this.listo,
    required this.accion,
    required this.onTap,
  });
  final String titulo;
  final String detalle;
  final bool? listo;
  final String accion;
  final Future<void> Function() onTap;

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: Espacio.l),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Senal(
              color: listo == true ? Paleta.salida : Paleta.urgente,
              patron: listo == true ? Patron.fijo : Patron.hueca,
              tamano: 12,
            ),
          ),
          const SizedBox(width: Espacio.m),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(titulo, style: texto.titleMedium),
                Text(
                  listo == true ? 'Listo' : detalle,
                  style: texto.bodyMedium,
                ),
              ],
            ),
          ),
          if (listo != true) TextButton(onPressed: onTap, child: Text(accion)),
        ],
      ),
    );
  }
}
