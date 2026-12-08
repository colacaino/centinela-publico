/// HU-22 y CU-16: si este teléfono está listo para presentar alertas.
class ResultadoDiagnostico {
  const ResultadoDiagnostico({
    required this.notificaciones,
    required this.pantallaCompleta,
    required this.bateriaExenta,
    required this.sonido,
  });

  final bool notificaciones;
  final bool pantallaCompleta;
  final bool bateriaExenta;
  final bool sonido;

  bool get listo =>
      notificaciones && pantallaCompleta && bateriaExenta && sonido;

  List<String> get problemas => [
    if (!notificaciones) 'Activa las notificaciones de CENTINELA.',
    if (!pantallaCompleta)
      'Permite a CENTINELA mostrar alertas a pantalla completa.',
    if (!bateriaExenta)
      'Quita a CENTINELA de la optimización de batería, o las alertas pueden llegar tarde.',
    if (!sonido) 'Sube el volumen de alarma del teléfono.',
  ];

  Map<String, bool> aMapa() => {
    'notificaciones': notificaciones,
    'pantallaCompleta': pantallaCompleta,
    'bateriaExenta': bateriaExenta,
    'sonido': sonido,
  };
}
