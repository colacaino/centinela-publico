import 'package:cloud_functions/cloud_functions.dart';

/// Mensajes en español para los errores de Firebase Auth. Nunca revela si un correo existe.
String mensajeAuth(String code) {
  switch (code) {
    case 'invalid-email':
      return 'El correo no es válido.';
    case 'user-disabled':
      return 'Esta cuenta está desactivada. Contacta al administrador de tu sede.';
    case 'user-not-found':
    case 'wrong-password':
    case 'invalid-credential':
    case 'INVALID_LOGIN_CREDENTIALS':
      return 'Correo o contraseña incorrectos.';
    case 'too-many-requests':
      return 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.';
    case 'network-request-failed':
      return 'Sin conexión. Revisa tu red e inténtalo de nuevo.';
    case 'missing-email':
      return 'Escribe tu correo.';
    default:
      return 'No se pudo completar la operación. Inténtalo de nuevo.';
  }
}

/// Mensaje legible de una callable. Las Functions ya responden en español; se usa su texto
/// salvo en los errores genéricos, que no explican nada al usuario.
String mensajeCallable(FirebaseFunctionsException error) {
  switch (error.code) {
    case 'internal':
    case 'unknown':
      return 'El servidor no pudo completar la operación. Inténtalo en unos segundos.';
    case 'unavailable':
    case 'deadline-exceeded':
      return 'Sin conexión con el servidor. Revisa tu red e inténtalo de nuevo.';
    case 'unauthenticated':
      return 'Tu sesión expiró. Vuelve a iniciar sesión.';
    default:
      final message = error.message?.trim() ?? '';
      return message.isEmpty ? 'No se pudo completar la operación.' : message;
  }
}
