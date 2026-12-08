// Archivo de ejemplo para el repositorio público: valores ficticios.
// Genera el tuyo con `flutterfire configure --project=TU_PROYECTO --platforms=android`.
import 'package:firebase_core/firebase_core.dart' show FirebaseOptions;
import 'package:flutter/foundation.dart'
    show defaultTargetPlatform, kIsWeb, TargetPlatform;

class DefaultFirebaseOptions {
  static FirebaseOptions get currentPlatform {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) {
      throw UnsupportedError('CENTINELA solo está configurado para Android.');
    }
    return android;
  }

  static const FirebaseOptions android = FirebaseOptions(
    apiKey: 'reemplazar-con-flutterfire-configure',
    appId: '1:000000000000:android:0000000000000000000000',
    messagingSenderId: '000000000000',
    projectId: 'demo-centinela',
    storageBucket: 'demo-centinela.appspot.com',
  );
}
