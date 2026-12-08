import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import '../core/modelos.dart';
import 'instalaciones_servicio.dart';

/// Página a la que vuelve el usuario después de usar un enlace de correo de Firebase.
const String urlRetornoCorreo = 'https://centinela-inacap.web.app/login/';

class AuthServicio {
  final FirebaseAuth _auth = FirebaseAuth.instance;
  final FirebaseFirestore _db = FirebaseFirestore.instance;

  Stream<User?> get cambiosDeSesion => _auth.idTokenChanges();
  User? get usuarioActual => _auth.currentUser;

  Future<void> iniciarSesion(String correo, String contrasena) async {
    final credential = await _auth.signInWithEmailAndPassword(
      email: correo.trim(),
      password: contrasena,
    );
    final token = await credential.user!.getIdTokenResult(true);
    final claims = token.claims ?? const <String, dynamic>{};
    if (claims['active'] != true ||
        !const [
          'docente',
          'inspector',
          'convivencia',
          'direccion',
          'admin',
        ].contains(claims['role']) ||
        (claims['sedeId']?.toString().isEmpty ?? true)) {
      await _auth.signOut();
      throw StateError(
        'Tu cuenta no está habilitada. Contacta al administrador.',
      );
    }
  }

  ActionCodeSettings get _retorno =>
      ActionCodeSettings(url: urlRetornoCorreo, handleCodeInApp: false);

  /// HU-21: correo para definir o recuperar la contraseña. Sirve tanto para la invitación
  /// de una cuenta nueva como para «¿Olvidaste tu contraseña?».
  Future<void> enviarEnlaceContrasena(String correo) async {
    await _auth.setLanguageCode('es');
    await _auth.sendPasswordResetEmail(
      email: correo.trim(),
      actionCodeSettings: _retorno,
    );
  }

  /// HU-21: reenvía el correo de verificación de la cuenta con sesión abierta.
  Future<void> enviarVerificacion() async {
    final user = _auth.currentUser;
    if (user == null) return;
    await _auth.setLanguageCode('es');
    await user.sendEmailVerification(_retorno);
  }

  /// Recarga la cuenta y fuerza un token nuevo, para que el claim email_verified llegue a
  /// las reglas y las Functions. Devuelve si el correo ya está verificado.
  Future<bool> confirmarVerificacion() async {
    final user = _auth.currentUser;
    if (user == null) return false;
    await user.reload();
    final current = _auth.currentUser;
    if (current == null || !current.emailVerified) return false;
    await current.getIdToken(true);
    return true;
  }

  Future<void> cerrarSesion() async {
    try {
      await InstalacionesServicio.instancia.desactivarActual();
    } finally {
      await _auth.signOut();
    }
  }

  Future<Usuario?> obtenerPerfil(String uid) async {
    final doc = await _db.collection('usuarios').doc(uid).get();
    if (!doc.exists || doc.data() == null) return null;
    final profile = Usuario.desdeDoc(uid, doc.data()!);
    if (!profile.active || profile.sedeId.isEmpty || profile.role.isEmpty) {
      return null;
    }
    return profile;
  }
}
