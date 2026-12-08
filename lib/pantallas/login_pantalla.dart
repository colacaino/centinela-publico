import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import '../core/mensajes.dart';
import '../diseno/componentes.dart';
import '../diseno/tokens.dart';
import '../servicios/auth_servicio.dart';
import 'perfil_pantalla.dart';

// ===== Pantalla de Login (correo + contraseña) =====
class LoginPantalla extends StatefulWidget {
  const LoginPantalla({super.key});

  @override
  State<LoginPantalla> createState() => _LoginPantallaState();
}

class _LoginPantallaState extends State<LoginPantalla> {
  late final AuthServicio _auth = AuthServicio();
  final _correoCtrl = TextEditingController();
  final _contrasenaCtrl = TextEditingController();

  bool _cargando = false;
  bool _verClave = false;
  String? _error;

  @override
  void dispose() {
    _correoCtrl.dispose();
    _contrasenaCtrl.dispose();
    super.dispose();
  }

  // Intenta iniciar sesión con las credenciales ingresadas.
  Future<void> _ingresar() async {
    setState(() {
      _cargando = true;
      _error = null;
    });
    try {
      await _auth.iniciarSesion(_correoCtrl.text, _contrasenaCtrl.text);
      // No navegamos manualmente: el AuthGate detecta el cambio de sesión
      // y redirige automáticamente según el rol.
    } on FirebaseAuthException catch (e) {
      setState(() => _error = mensajeAuth(e.code));
    } on StateError catch (e) {
      setState(() => _error = e.message);
    } catch (_) {
      setState(() => _error = 'No se pudo iniciar sesión. Inténtalo de nuevo.');
    } finally {
      if (mounted) setState(() => _cargando = false);
    }
  }

  // HU-21: el mismo correo sirve para recuperar la contraseña o activar una invitación.
  // El mensaje es igual exista o no la cuenta, para no revelar qué correos están registrados.
  Future<void> _recuperar() async {
    final controller = TextEditingController(text: _correoCtrl.text.trim());
    final correo = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Recuperar contraseña'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Text(
              'Te enviaremos un enlace para crear una contraseña nueva. '
              'Sirve también para activar una invitación.',
            ),
            const SizedBox(height: 16),
            TextField(
              controller: controller,
              autofocus: true,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(
                labelText: 'Correo',
                border: OutlineInputBorder(),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, controller.text.trim()),
            child: const Text('Enviar enlace'),
          ),
        ],
      ),
    );
    controller.dispose();
    if (correo == null || correo.isEmpty || !mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    try {
      await _auth.enviarEnlaceContrasena(correo);
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            'Si $correo tiene una cuenta, recibirás el enlace en unos minutos. Revisa también el spam.',
          ),
        ),
      );
    } on FirebaseAuthException catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(mensajeAuth(e.code))));
    }
  }

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(Espacio.xl),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: AutofillGroup(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Align(
                      alignment: Alignment.centerLeft,
                      child: MarcaCentinela(tamano: 36, animada: true),
                    ),
                    const SizedBox(height: Espacio.m),
                    Text(
                      'Pide apoyo sin salir de la sala. Alertas internas para los simulacros de tu establecimiento.',
                      style: texto.bodyLarge,
                    ),
                    const SizedBox(height: Espacio.xxl),
                    TextField(
                      controller: _correoCtrl,
                      keyboardType: TextInputType.emailAddress,
                      autofillHints: const [AutofillHints.username],
                      textInputAction: TextInputAction.next,
                      decoration: const InputDecoration(
                        labelText: 'Correo institucional',
                        prefixIcon: Icon(Icons.alternate_email),
                      ),
                    ),
                    const SizedBox(height: Espacio.m),
                    TextField(
                      controller: _contrasenaCtrl,
                      obscureText: !_verClave,
                      autofillHints: const [AutofillHints.password],
                      textInputAction: TextInputAction.done,
                      onSubmitted: (_) => _cargando ? null : _ingresar(),
                      decoration: InputDecoration(
                        labelText: 'Contraseña',
                        prefixIcon: const Icon(Icons.lock_outline),
                        suffixIcon: IconButton(
                          tooltip: _verClave
                              ? 'Ocultar contraseña'
                              : 'Mostrar contraseña',
                          onPressed: () =>
                              setState(() => _verClave = !_verClave),
                          icon: Icon(
                            _verClave ? Icons.visibility_off : Icons.visibility,
                          ),
                        ),
                      ),
                    ),
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        onPressed: _cargando ? null : _recuperar,
                        child: const Text('¿Olvidaste tu contraseña?'),
                      ),
                    ),
                    if (_error != null)
                      Padding(
                        padding: const EdgeInsets.only(bottom: Espacio.m),
                        child: Semantics(
                          liveRegion: true,
                          child: Text(
                            _error!,
                            style: texto.bodyMedium?.copyWith(
                              color: Paleta.critico,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ),
                    FilledButton(
                      onPressed: _cargando ? null : _ingresar,
                      child: _cargando
                          ? SizedBox.square(
                              dimension: 24,
                              child: CircularProgressIndicator(
                                strokeWidth: 2.5,
                                color: Theme.of(context).colorScheme.surface,
                              ),
                            )
                          : const Text('Ingresar'),
                    ),
                    const SizedBox(height: Espacio.xxl),
                    Text(
                      '¿No tienes cuenta? La crea la administración de tu sede y te llega una invitación por correo.',
                      style: texto.bodySmall,
                    ),
                    TextButton(
                      style: TextButton.styleFrom(
                        alignment: Alignment.centerLeft,
                        padding: EdgeInsets.zero,
                      ),
                      onPressed: () => Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => const PrivacidadPantalla(),
                        ),
                      ),
                      child: const Text('Privacidad'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
