import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:package_info_plus/package_info_plus.dart';
import '../diseno/tokens.dart';
import '../core/diagnostico.dart';
import '../core/modelos.dart';
import '../servicios/instalaciones_servicio.dart';
import '../servicios/notificaciones_servicio.dart';
import '../servicios/permisos_servicio.dart';
import '../servicios/volumen_alarma.dart';

/// HU-22 y CU-16: revisa si el teléfono puede presentar alertas y guarda el resultado
/// en la instalación. Comprueba la configuración; no demuestra que una alerta llegará.
class DiagnosticoPantalla extends StatefulWidget {
  const DiagnosticoPantalla({super.key, required this.usuario});
  final Usuario usuario;
  @override
  State<DiagnosticoPantalla> createState() => _DiagnosticoPantallaState();
}

class _Datos {
  const _Datos(this.resultado, this.version, this.sesionActiva);
  final ResultadoDiagnostico resultado;
  final String version;
  final bool sesionActiva;
}

class _DiagnosticoPantallaState extends State<DiagnosticoPantalla>
    with WidgetsBindingObserver {
  Future<_Datos>? _datos;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _datos = _cargar();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  // Al volver de los ajustes del sistema se revisa de nuevo.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _actualizar();
  }

  Future<_Datos> _cargar() async {
    final paquete = await PackageInfo.fromPlatform();
    final resultado = ResultadoDiagnostico(
      notificaciones: await NotificacionesServicio.instancia
          .notificacionesHabilitadas(),
      pantallaCompleta: await PermisosServicio.puedeFullScreen(),
      bateriaExenta: await PermisosServicio.ignoraOptimizacionBateria(),
      sonido: await VolumenAlarma.obtenerVolumen() > 0,
    );
    // Si no se puede guardar, igual se muestra el resultado en pantalla.
    await InstalacionesServicio.instancia
        .guardarDiagnostico(resultado)
        .catchError((Object error) => debugPrint('Diagnóstico: $error'));
    return _Datos(
      resultado,
      '${paquete.version}+${paquete.buildNumber}',
      FirebaseAuth.instance.currentUser != null,
    );
  }

  void _actualizar() => setState(() => _datos = _cargar());

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('Diagnóstico del teléfono'),
      actions: [
        IconButton(
          tooltip: 'Revisar de nuevo',
          onPressed: _actualizar,
          icon: const Icon(Icons.refresh),
        ),
      ],
    ),
    body: FutureBuilder<_Datos>(
      future: _datos,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return const Center(
            child: Padding(
              padding: EdgeInsets.all(24),
              child: Text('No se pudo revisar el teléfono. Intenta de nuevo.'),
            ),
          );
        }
        if (!snapshot.hasData) {
          return const Center(child: CircularProgressIndicator());
        }
        final datos = snapshot.data!;
        final resultado = datos.resultado;
        return ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              resultado.listo
                  ? 'Este teléfono está listo para presentar alertas.'
                  : 'Corrige lo que aparece en rojo para recibir alertas.',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: 4),
            const Text(
              'Esta revisión no asegura que una alerta llegue: mantén siempre el canal habitual.',
            ),
            const SizedBox(height: 12),
            DiagnosticoFila(
              titulo: 'Notificaciones',
              correcto: resultado.notificaciones,
              detalleCorrecto: 'Activadas',
              detalleProblema: 'Desactivadas',
              accion: 'Activar',
              onAccion: () async {
                await FirebaseMessaging.instance.requestPermission(
                  alert: true,
                  badge: true,
                  sound: true,
                );
                _actualizar();
              },
            ),
            DiagnosticoFila(
              titulo: 'Pantalla completa',
              correcto: resultado.pantallaCompleta,
              detalleCorrecto: 'Permitida',
              detalleProblema:
                  'Sin permiso: la alerta será solo una notificación',
              accion: 'Abrir ajuste',
              onAccion: PermisosServicio.abrirAjusteFullScreen,
            ),
            DiagnosticoFila(
              titulo: 'Optimización de batería',
              correcto: resultado.bateriaExenta,
              detalleCorrecto: 'CENTINELA está exenta',
              detalleProblema: 'Activa: las alertas pueden llegar tarde',
              accion: 'Abrir ajuste',
              onAccion: PermisosServicio.abrirAjusteBateria,
            ),
            DiagnosticoFila(
              titulo: 'Volumen de alarma',
              correcto: resultado.sonido,
              detalleCorrecto: 'Con sonido',
              detalleProblema: 'En cero: súbelo con los botones de volumen',
            ),
            const SizedBox(height: 12),
            Text(
              'Versión ${datos.version} · ${datos.sesionActiva ? 'Sesión activa' : 'Sin sesión'}',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        );
      },
    ),
  );
}

class DiagnosticoFila extends StatelessWidget {
  const DiagnosticoFila({
    super.key,
    required this.titulo,
    required this.correcto,
    required this.detalleCorrecto,
    required this.detalleProblema,
    this.accion,
    this.onAccion,
  });

  final String titulo;
  final bool correcto;
  final String detalleCorrecto;
  final String detalleProblema;
  final String? accion;
  final VoidCallback? onAccion;

  @override
  Widget build(BuildContext context) => Card(
    child: ListTile(
      leading: Icon(
        correcto ? Icons.check_circle : Icons.error,
        color: correcto ? Paleta.salida : Paleta.critico,
      ),
      title: Text(titulo),
      subtitle: Text(
        correcto ? detalleCorrecto : detalleProblema,
        style: correcto ? null : const TextStyle(color: Paleta.critico),
      ),
      trailing: !correcto && accion != null
          ? TextButton(onPressed: onAccion, child: Text(accion!))
          : null,
    ),
  );
}
