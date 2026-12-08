import 'package:connectivity_plus/connectivity_plus.dart';

/// Indica si el teléfono tiene una red. Tener red no asegura llegar al servidor:
/// por eso solo la respuesta del servidor permite mostrar «enviada».
class ConectividadServicio {
  final Connectivity _connectivity = Connectivity();

  static bool hayRed(List<ConnectivityResult> resultados) =>
      resultados.any((resultado) => resultado != ConnectivityResult.none);

  Stream<bool> get cambios => _connectivity.onConnectivityChanged.map(hayRed);

  Future<bool> hayRedAhora() async =>
      hayRed(await _connectivity.checkConnectivity());
}
