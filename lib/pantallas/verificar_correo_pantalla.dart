import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import '../diseno/tokens.dart';
import '../core/mensajes.dart';
import '../servicios/auth_servicio.dart';

/// HU-21: sin correo verificado no se entra. Las reglas y las Functions también lo exigen.
class VerificarCorreoPantalla extends StatefulWidget {
  const VerificarCorreoPantalla({super.key, required this.correo});
  final String correo;

  @override
  State<VerificarCorreoPantalla> createState() =>
      _VerificarCorreoPantallaState();
}

class _VerificarCorreoPantallaState extends State<VerificarCorreoPantalla> {
  late final _auth = AuthServicio();
  bool _busy = false;
  String? _mensaje;
  bool _esError = false;

  Future<void> _run(Future<(String, bool)> Function() action) async {
    setState(() {
      _busy = true;
      _mensaje = null;
    });
    try {
      final (texto, error) = await action();
      if (mounted) {
        setState(() {
          _mensaje = texto;
          _esError = error;
        });
      }
    } on FirebaseAuthException catch (error) {
      if (mounted) {
        setState(() {
          _mensaje = mensajeAuth(error.code);
          _esError = true;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _mensaje = 'No se pudo completar. Revisa tu conexión.';
          _esError = true;
        });
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<(String, bool)> _reenviar() async {
    await _auth.enviarVerificacion();
    return (
      'Te enviamos un correo a ${widget.correo}. Abre el enlace y vuelve aquí.',
      false,
    );
  }

  // Si ya está verificado, el AuthGate cambia de pantalla solo al llegar el token nuevo.
  Future<(String, bool)> _confirmar() async {
    if (await _auth.confirmarVerificacion()) {
      return ('Correo verificado. Entrando…', false);
    }
    return (
      'Aún no aparece verificado. Abre el enlace del correo y vuelve a intentarlo.',
      true,
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    body: SafeArea(
      child: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Icon(
                  Icons.mark_email_unread_outlined,
                  size: 72,
                  color: Paleta.critico,
                ),
                const SizedBox(height: 16),
                Text(
                  'Verifica tu correo',
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                const SizedBox(height: 8),
                Text(
                  'Para proteger las alertas de tu sede, confirma que ${widget.correo} es tuyo. '
                  'Si llegaste con una invitación, ya está verificado: toca «Ya lo verifiqué».',
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 24),
                FilledButton.icon(
                  onPressed: _busy ? null : () => _run(_confirmar),
                  style: FilledButton.styleFrom(
                    minimumSize: const Size.fromHeight(52),
                  ),
                  icon: const Icon(Icons.verified_outlined),
                  label: const Text('Ya lo verifiqué'),
                ),
                const SizedBox(height: 12),
                OutlinedButton.icon(
                  onPressed: _busy ? null : () => _run(_reenviar),
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size.fromHeight(52),
                  ),
                  icon: const Icon(Icons.forward_to_inbox),
                  label: const Text('Enviar el correo de verificación'),
                ),
                if (_mensaje != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 16),
                    child: Text(
                      _mensaje!,
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: _esError ? Paleta.critico : Paleta.salida,
                      ),
                    ),
                  ),
                const SizedBox(height: 12),
                TextButton(
                  onPressed: _busy ? null : () => _auth.cerrarSesion(),
                  child: const Text('Usar otra cuenta'),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}
