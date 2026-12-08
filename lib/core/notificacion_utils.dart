const estadosPushActivos = {'CREATED', 'NOTIFIED', 'ESCALATED'};

enum TipoPush { alarma, cierre, aviso, ignorar }

/// Qué hacer con un push según su tipo. Solo una alerta nueva o escalada suena.
TipoPush clasificarPush(Map<String, dynamic> data) {
  if (data['schemaVersion']?.toString() != '2') return TipoPush.ignorar;
  switch (data['type']?.toString()) {
    case 'INCIDENT_CREATED':
    case 'INCIDENT_ESCALATED':
      return TipoPush.alarma;
    case 'INCIDENT_CLOSED':
      return TipoPush.cierre;
    case 'AVISO_ESCALADA':
    case 'AVISO_VENCIDA':
    case 'INTENTOS_NO_ENTREGADOS':
      return TipoPush.aviso;
    default:
      return TipoPush.ignorar;
  }
}

int notificationId(String incidentId) {
  var hash = 0x811c9dc5;
  for (final unit in incidentId.codeUnits) {
    hash ^= unit;
    hash = (hash * 0x01000193) & 0x7fffffff;
  }
  return hash == 0 ? 1 : hash;
}

bool pushVigente(Map<String, dynamic> data, {DateTime? now}) {
  if (data['schemaVersion']?.toString() != '2' ||
      data['incidentId']?.toString().isEmpty != false) {
    return false;
  }
  final expires = int.tryParse(data['expiresAtMillis']?.toString() ?? '');
  final created = int.tryParse(data['createdAtMillis']?.toString() ?? '');
  if (expires == null || created == null || expires <= created) return false;
  final current = (now ?? DateTime.now()).millisecondsSinceEpoch;
  return current < expires &&
      estadosPushActivos.contains(data['estado']?.toString());
}
