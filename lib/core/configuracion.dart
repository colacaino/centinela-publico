import 'roles.dart';

const niveles = ['1', '2', '3'];

String etiquetaNivel(String nivel) {
  switch (nivel) {
    case '1':
      return 'Apoyo';
    case '2':
      return 'Urgente';
    case '3':
      return 'Crítico';
    default:
      return 'Alerta';
  }
}

/// configuracion/{sedeId}: la única fuente de la matriz de niveles y los plazos.
/// Los valores por defecto solo se usan si el documento aún no existe.
class ConfiguracionSede {
  const ConfiguracionSede({
    this.matriz = matrizPorDefecto,
    this.escalamientoSeg = 90,
    this.vencimientoSeg = 300,
  });

  static const matrizPorDefecto = {
    '1': [Roles.inspector],
    '2': [Roles.inspector, Roles.convivencia],
    '3': [Roles.inspector, Roles.convivencia, Roles.direccion],
  };

  final Map<String, List<String>> matriz;
  final int escalamientoSeg;
  final int vencimientoSeg;

  factory ConfiguracionSede.desdeDoc(Map<String, dynamic>? data) {
    if (data == null) return const ConfiguracionSede();
    final fuente = data['matriz'];
    final matriz = <String, List<String>>{};
    for (final nivel in niveles) {
      final roles = fuente is Map ? fuente[nivel] : null;
      matriz[nivel] = roles is List && roles.isNotEmpty
          ? roles.map((rol) => rol.toString()).toList()
          : matrizPorDefecto[nivel]!;
    }
    return ConfiguracionSede(
      matriz: matriz,
      escalamientoSeg: (data['escalamientoSeg'] as num?)?.toInt() ?? 90,
      vencimientoSeg: (data['vencimientoSeg'] as num?)?.toInt() ?? 300,
    );
  }

  bool recibeNivel(String rol, String nivel) =>
      matriz[nivel]?.contains(rol) ?? false;

  List<String> nivelesParaRol(String rol) =>
      niveles.where((nivel) => recibeNivel(rol, nivel)).toList();

  String destinatarios(String nivel) =>
      (matriz[nivel] ?? const <String>[]).map(Roles.etiqueta).join(', ');
}
