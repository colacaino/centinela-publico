import 'package:centinela/core/mensajes.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('HU-21: credenciales erróneas no revelan si el correo existe', () {
    expect(mensajeAuth('user-not-found'), mensajeAuth('wrong-password'));
    expect(
      mensajeAuth('invalid-credential'),
      'Correo o contraseña incorrectos.',
    );
  });

  test('los errores de Auth conocidos tienen un mensaje propio en español', () {
    expect(mensajeAuth('too-many-requests'), contains('Demasiados intentos'));
    expect(mensajeAuth('network-request-failed'), contains('Sin conexión'));
    expect(mensajeAuth('user-disabled'), contains('desactivada'));
    expect(mensajeAuth('codigo-raro'), isNot(contains('codigo-raro')));
  });

  test(
    'una callable muestra el texto del servidor salvo en errores genéricos',
    () {
      FirebaseFunctionsException error(String code, String message) =>
          FirebaseFunctionsException(code: code, message: message);
      expect(
        mensajeCallable(
          error(
            'already-exists',
            'No fue posible crear la cuenta; verifica el correo.',
          ),
        ),
        'No fue posible crear la cuenta; verifica el correo.',
      );
      expect(
        mensajeCallable(error('internal', 'INTERNAL')),
        contains('servidor'),
      );
      expect(
        mensajeCallable(error('unavailable', '')),
        contains('Sin conexión'),
      );
    },
  );
}
