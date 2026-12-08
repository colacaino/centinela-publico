import 'package:cloud_firestore/cloud_firestore.dart';
import 'roles.dart';

enum EstadoIncidente {
  created,
  notified,
  escalated,
  acknowledged,
  resolved,
  cancelled,
  expired;

  static EstadoIncidente desde(String value) {
    return EstadoIncidente.values.firstWhere(
      (state) => state.name.toUpperCase() == value.toUpperCase(),
      orElse: () => EstadoIncidente.expired,
    );
  }

  String get firestore => name.toUpperCase();

  bool get terminal =>
      this == EstadoIncidente.resolved ||
      this == EstadoIncidente.cancelled ||
      this == EstadoIncidente.expired;

  // Enviada y aún sin nadie que la atienda.
  bool get pendiente =>
      this == EstadoIncidente.created ||
      this == EstadoIncidente.notified ||
      this == EstadoIncidente.escalated;

  String get etiqueta {
    switch (this) {
      case EstadoIncidente.created:
        return 'Enviada';
      case EstadoIncidente.notified:
        return 'Notificada';
      case EstadoIncidente.escalated:
        return 'Escalada';
      case EstadoIncidente.acknowledged:
        return 'En atención';
      case EstadoIncidente.resolved:
        return 'Resuelta';
      case EstadoIncidente.cancelled:
        return 'Cancelada';
      case EstadoIncidente.expired:
        return 'Vencida, sin atención';
    }
  }
}

class Usuario {
  final String uid;
  final String nombre;
  final String correo;
  final String role;
  final String sedeId;
  final bool active;
  final bool mustChangePassword;

  const Usuario({
    required this.uid,
    required this.nombre,
    required this.correo,
    required this.role,
    required this.sedeId,
    required this.active,
    required this.mustChangePassword,
  });

  factory Usuario.desdeDoc(String uid, Map<String, dynamic> data) {
    return Usuario(
      uid: uid,
      nombre: (data['nombre'] ?? data['email'] ?? 'Usuario').toString(),
      correo: (data['email'] ?? data['correo'] ?? '').toString(),
      role: (data['role'] ?? data['rol'] ?? '').toString(),
      sedeId: (data['sedeId'] ?? '').toString(),
      active: data['active'] == true,
      mustChangePassword: data['mustChangePassword'] == true,
    );
  }

  String get rol => role;
  String get sede => sedeId;
}

class Sala {
  final String id;
  final String nombre;
  final bool active;
  final String? piso;
  final String? edificio;

  const Sala({
    required this.id,
    required this.nombre,
    required this.active,
    this.piso,
    this.edificio,
  });

  factory Sala.desdeDoc(String id, Map<String, dynamic> data) => Sala(
    id: id,
    nombre: (data['nombre'] ?? id).toString(),
    active: data['active'] != false,
    piso: data['piso']?.toString(),
    edificio: data['edificio']?.toString(),
  );
}

class VentanaSimulacro {
  const VentanaSimulacro({
    required this.id,
    required this.estado,
    required this.inicio,
    required this.fin,
    required this.descripcion,
  });

  final String id;
  final String estado;
  final DateTime inicio;
  final DateTime fin;
  final String descripcion;

  factory VentanaSimulacro.desdeDoc(String id, Map<String, dynamic> data) {
    DateTime date(dynamic value) => value is Timestamp
        ? value.toDate()
        : DateTime.fromMillisecondsSinceEpoch(0);
    return VentanaSimulacro(
      id: id,
      estado: (data['estado'] ?? '').toString(),
      inicio: date(data['inicio']),
      fin: date(data['fin']),
      descripcion: (data['descripcion'] ?? '').toString(),
    );
  }

  bool abiertaEn(DateTime ahora) =>
      estado == 'ABIERTA' && !ahora.isBefore(inicio) && ahora.isBefore(fin);

  String get horaFin {
    String two(int value) => value.toString().padLeft(2, '0');
    return '${two(fin.hour)}:${two(fin.minute)}';
  }
}

class Incidente {
  final String id;
  final int schemaVersion;
  final String nivel;
  final String nivelEfectivo;
  final String etiqueta;
  final String sedeId;
  final String? salaId;
  final String salaNombre;
  final String? emisorUid;
  final String nombreEmisor;
  final String origen;
  final bool simulacro;
  final EstadoIncidente estado;
  final DateTime createdAt;
  final DateTime expiresAt;
  final DateTime? escaladoAt;
  final String? acknowledgedBy;
  final String? acknowledgedByName;
  final String? acknowledgedByRole;
  final DateTime? acknowledgedAt;

  const Incidente({
    required this.id,
    required this.schemaVersion,
    required this.nivel,
    required this.nivelEfectivo,
    required this.etiqueta,
    required this.sedeId,
    required this.salaId,
    required this.salaNombre,
    required this.emisorUid,
    required this.nombreEmisor,
    required this.origen,
    required this.simulacro,
    required this.estado,
    required this.createdAt,
    required this.expiresAt,
    required this.acknowledgedBy,
    required this.acknowledgedByName,
    required this.acknowledgedAt,
    this.acknowledgedByRole,
    this.escaladoAt,
  });

  factory Incidente.desdeDoc(String id, Map<String, dynamic> data) {
    DateTime date(dynamic value, {DateTime? fallback}) => value is Timestamp
        ? value.toDate()
        : fallback ?? DateTime.fromMillisecondsSinceEpoch(0);
    DateTime? optional(dynamic value) =>
        value is Timestamp ? value.toDate() : null;
    final nivel = (data['nivel'] ?? '').toString();
    return Incidente(
      id: id,
      schemaVersion: (data['schemaVersion'] as num?)?.toInt() ?? 0,
      nivel: nivel,
      nivelEfectivo: (data['nivelEfectivo'] ?? nivel).toString(),
      etiqueta: (data['etiqueta'] ?? 'Alerta').toString(),
      sedeId: (data['sedeId'] ?? '').toString(),
      salaId: data['salaId']?.toString(),
      salaNombre: (data['salaNombreSnapshot'] ?? 'Sala no informada')
          .toString(),
      emisorUid: data['emisorUid']?.toString(),
      nombreEmisor: (data['nombreEmisorSnapshot'] ?? 'CENTINELA').toString(),
      origen: (data['origen'] ?? 'desconocido').toString(),
      simulacro: data['simulacro'] == true,
      estado: EstadoIncidente.desde((data['estado'] ?? 'EXPIRED').toString()),
      createdAt: date(data['createdAt']),
      expiresAt: date(data['expiresAt']),
      escaladoAt: optional(data['escaladoAt']),
      acknowledgedBy: data['acknowledgedBy']?.toString(),
      acknowledgedByName: data['acknowledgedByName']?.toString(),
      acknowledgedByRole: data['acknowledgedByRole']?.toString(),
      acknowledgedAt: optional(data['acknowledgedAt']),
    );
  }

  bool get vigente =>
      schemaVersion == 2 &&
      DateTime.now().isBefore(expiresAt) &&
      !estado.terminal;

  /// HU-23: «Atiende: Nombre (rol)», o null si aún no la atiende nadie.
  String? get textoAtiende {
    if (acknowledgedByName == null) return null;
    final rol = acknowledgedByRole;
    return rol == null
        ? 'Atiende: $acknowledgedByName'
        : 'Atiende: $acknowledgedByName (${Roles.etiqueta(rol)})';
  }

  String get horaTexto {
    String two(int value) => value.toString().padLeft(2, '0');
    return '${two(createdAt.hour)}:${two(createdAt.minute)}:${two(createdAt.second)}';
  }
}

/// Evento de la línea de tiempo de una alerta (incidentes/{id}/eventos, HU-08).
class EventoIncidente {
  const EventoIncidente({
    required this.tipo,
    required this.at,
    this.actorRole,
    this.entregados,
    this.nivelEfectivo,
    this.motivo,
  });

  final String tipo;
  final DateTime at;
  final String? actorRole;
  final int? entregados;
  final String? nivelEfectivo;
  final String? motivo;

  factory EventoIncidente.desdeDoc(Map<String, dynamic> data) {
    final rawAt = data['at'];
    return EventoIncidente(
      tipo: (data['tipo'] ?? '').toString(),
      at: rawAt is Timestamp
          ? rawAt.toDate()
          : DateTime.fromMillisecondsSinceEpoch(0),
      actorRole: data['actorRole']?.toString(),
      entregados: data['deliveredCount'] is int
          ? data['deliveredCount'] as int
          : null,
      nivelEfectivo: data['nivelEfectivo']?.toString(),
      motivo: (data['reason'] ?? data['motivo'])?.toString(),
    );
  }

  /// Texto en lenguaje simple: qué pasó, no cómo lo llama el sistema.
  String get descripcion {
    final quien = actorRole == null ? '' : ' (${Roles.etiqueta(actorRole!)})';
    switch (tipo) {
      case 'CREATED':
        return 'Alerta enviada';
      case 'NOTIFIED':
        return entregados == null
            ? 'Aviso entregado a los teléfonos'
            : 'Aviso entregado a $entregados teléfono${entregados == 1 ? '' : 's'}';
      case 'ESCALATED':
        return 'Nadie atendió: subió a nivel ${nivelEfectivo ?? 'siguiente'}';
      case 'ACKNOWLEDGED':
        return 'Alguien va en camino$quien';
      case 'RESOLVED':
        return 'Resuelta$quien';
      case 'CANCELLED':
        return 'Cancelada$quien';
      case 'EXPIRED':
        return 'Venció sin atención';
      default:
        return tipo;
    }
  }
}
