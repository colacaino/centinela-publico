import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:package_info_plus/package_info_plus.dart';
import '../core/mensajes.dart';
import '../core/modelos.dart';
import '../core/roles.dart';
import '../diseno/componentes.dart';
import '../diseno/tokens.dart';
import '../servicios/auth_servicio.dart';
import 'diagnostico_pantalla.dart';

/// Perfil y ajustes: lo que la persona puede revisar o cambiar de su cuenta y su teléfono.
class PerfilPantalla extends StatelessWidget {
  const PerfilPantalla({super.key, required this.usuario});
  final Usuario usuario;

  Future<void> _cambiarClave(BuildContext context) async {
    final mensajero = ScaffoldMessenger.of(context);
    try {
      await AuthServicio().enviarEnlaceContrasena(usuario.correo);
      mensajero.showSnackBar(
        SnackBar(
          content: Text(
            'Te enviamos un enlace a ${usuario.correo} para definir una contraseña nueva.',
          ),
        ),
      );
    } on FirebaseAuthException catch (error) {
      mensajero.showSnackBar(SnackBar(content: Text(mensajeAuth(error.code))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: const Text('Perfil y ajustes')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(
          Espacio.l,
          Espacio.s,
          Espacio.l,
          Espacio.xxl,
        ),
        children: [
          Text(usuario.nombre, style: texto.headlineMedium),
          const SizedBox(height: Espacio.xs),
          Text(usuario.correo, style: texto.bodyMedium),
          const SizedBox(height: Espacio.s),
          Text(Roles.etiqueta(usuario.role), style: texto.bodySmall),
          const SizedBox(height: Espacio.xl),
          _Grupo(
            titulo: 'Teléfono',
            filas: [
              _Fila(
                icono: Icons.health_and_safety_outlined,
                titulo: 'Diagnóstico del teléfono',
                detalle:
                    'Revisa si recibirás las alertas con sonido y en pantalla completa',
                onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute(
                    builder: (_) => DiagnosticoPantalla(usuario: usuario),
                  ),
                ),
              ),
            ],
          ),
          _Grupo(
            titulo: 'Cuenta',
            filas: [
              _Fila(
                icono: Icons.password_outlined,
                titulo: 'Cambiar contraseña',
                detalle: 'Te enviamos un enlace a tu correo',
                onTap: () => _cambiarClave(context),
              ),
              _Fila(
                icono: Icons.privacy_tip_outlined,
                titulo: 'Privacidad',
                detalle: 'Qué datos usa CENTINELA y por cuánto tiempo',
                onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute(builder: (_) => const PrivacidadPantalla()),
                ),
              ),
            ],
          ),
          const _AcercaDe(),
          const SizedBox(height: Espacio.l),
          OutlinedButton.icon(
            onPressed: () async {
              Navigator.of(context).popUntil((route) => route.isFirst);
              await AuthServicio().cerrarSesion();
            },
            icon: const Icon(Icons.logout),
            label: const Text('Cerrar sesión'),
          ),
          const SizedBox(height: Espacio.s),
          Text(
            'Al cerrar sesión, este teléfono deja de recibir alertas.',
            textAlign: TextAlign.center,
            style: texto.bodySmall,
          ),
        ],
      ),
    );
  }
}

class _Grupo extends StatelessWidget {
  const _Grupo({required this.titulo, required this.filas});
  final String titulo;
  final List<Widget> filas;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: Espacio.xl),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(titulo, style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: Espacio.s),
        Card(
          child: Column(
            children: [
              for (var index = 0; index < filas.length; index++) ...[
                if (index > 0) const Divider(indent: 56),
                filas[index],
              ],
            ],
          ),
        ),
      ],
    ),
  );
}

class _Fila extends StatelessWidget {
  const _Fila({
    required this.icono,
    required this.titulo,
    required this.detalle,
    required this.onTap,
  });
  final IconData icono;
  final String titulo;
  final String detalle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => ListTile(
    minTileHeight: 64,
    leading: Icon(icono),
    title: Text(titulo, style: Theme.of(context).textTheme.titleSmall),
    subtitle: Text(detalle),
    trailing: const Icon(Icons.chevron_right),
    onTap: onTap,
  );
}

class _AcercaDe extends StatelessWidget {
  const _AcercaDe();

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    return FutureBuilder<PackageInfo>(
      future: PackageInfo.fromPlatform(),
      builder: (context, info) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const MarcaCentinela(tamano: 20),
          const SizedBox(height: Espacio.s),
          Text(
            'Alertas internas para simulacros escolares. Proyecto de título, INACAP, 2026.',
            style: texto.bodyMedium,
          ),
          if (info.hasData)
            Text(
              'Versión ${info.data!.version} (${info.data!.buildNumber})',
              style: texto.bodySmall,
            ),
        ],
      ),
    );
  }
}

/// Resumen del aviso de privacidad (Leyes 19.628 y 21.719), legible sin conexión.
class PrivacidadPantalla extends StatelessWidget {
  const PrivacidadPantalla({super.key});

  static const _secciones = [
    (
      'Qué datos usamos',
      'Tu nombre, correo institucional, rol y sede; las alertas que emites o atiendes (sala, nivel y horas) y los datos técnicos de este teléfono necesarios para avisarte. La encuesta del simulacro es anónima. No usamos datos de estudiantes.',
    ),
    (
      'Para qué',
      'Solo para coordinar las alertas internas de los simulacros y medir los tiempos de respuesta del protocolo. Nunca para evaluar o sancionar a personas.',
    ),
    (
      'Quién los ve',
      'Solo las personas de tu sede que tu rol permite: quien recibe un nivel ve esas alertas; la administración de la sede ve los registros.',
    ),
    (
      'Uso de IA',
      'Claude Haiku (Anthropic) lee el texto con que se resuelve o cancela una alerta para saber qué tipo de situación fue, redacta el informe del simulacro y propone el siguiente. Recibe ese texto, cifras agregadas y comentarios anónimos; nunca nombres de usuarios. No escribas nombres de estudiantes al resolver una alerta. El envío de alertas nunca depende de la IA.',
    ),
    (
      'Por cuánto tiempo',
      'Los registros se eliminan automáticamente al cumplir el plazo de retención de tu sede (90 días por defecto).',
    ),
    (
      'Tus derechos',
      'Puedes pedir acceso, corrección o eliminación de tus datos a la administración de tu sede.',
    ),
  ];

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: const Text('Privacidad')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(
          Espacio.l,
          Espacio.s,
          Espacio.l,
          Espacio.xxl,
        ),
        children: [
          for (final (titulo, cuerpo) in _secciones) ...[
            Text(titulo, style: texto.titleMedium),
            const SizedBox(height: Espacio.xs),
            Text(cuerpo, style: texto.bodyMedium),
            const SizedBox(height: Espacio.l),
          ],
          Text(
            'Aviso completo: centinela-inacap.web.app/privacidad',
            style: texto.bodySmall,
          ),
        ],
      ),
    );
  }
}
