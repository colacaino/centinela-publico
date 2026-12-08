// ===== Roles de CENTINELA =====
//
// Quién recibe cada nivel no se define aquí: está en configuracion/{sedeId}.matriz
// (ver core/configuracion.dart).
class Roles {
  static const String admin = 'admin';
  static const String direccion = 'direccion';
  static const String inspector = 'inspector';
  static const String convivencia = 'convivencia';
  static const String docente = 'docente';

  // Lista usada por el selector del formulario de administración.
  static const List<String> todos = [
    admin,
    direccion,
    convivencia,
    inspector,
    docente,
  ];

  static String etiqueta(String rol) {
    switch (rol) {
      case admin:
        return 'Administrador';
      case direccion:
        return 'Dirección';
      case inspector:
        return 'Inspectoría';
      case convivencia:
        return 'Convivencia';
      case docente:
        return 'Docente';
      default:
        return rol;
    }
  }

  // El admin solo consulta: no emite ni recibe alertas.
  static bool emite(String rol) => todos.contains(rol) && rol != admin;

  // Roles que pueden recibir alertas según la matriz de la sede.
  static bool esReceptor(String rol) =>
      rol == inspector || rol == convivencia || rol == direccion;
}
