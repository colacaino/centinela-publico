import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/material.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/modelos.dart';
import '../core/notificacion_utils.dart';
import '../pantallas/alerta_fullscreen.dart';
import 'incidentes_servicio.dart';
import 'telemetria_servicio.dart';

const _channelId = 'alertas_centinela_v3';

const AndroidNotificationChannel canalAlertas = AndroidNotificationChannel(
  _channelId,
  'Alertas CENTINELA',
  description: 'Incidentes escolares vigentes que requieren atención',
  importance: Importance.max,
  playSound: true,
  sound: RawResourceAndroidNotificationSound('alerta'),
  enableVibration: true,
  audioAttributesUsage: AudioAttributesUsage.alarm,
);

// Avisos informativos: se ven en la bandeja, sin alarma.
const AndroidNotificationChannel canalAvisos = AndroidNotificationChannel(
  'avisos_centinela',
  'Avisos CENTINELA',
  description: 'Cancelaciones, vencimientos e intentos no entregados',
  importance: Importance.high,
);

NotificationDetails _detallesAviso() => NotificationDetails(
  android: AndroidNotificationDetails(
    canalAvisos.id,
    canalAvisos.name,
    channelDescription: canalAvisos.description,
    importance: Importance.high,
    priority: Priority.high,
  ),
);

AndroidNotificationDetails _androidDetails() => AndroidNotificationDetails(
  canalAlertas.id,
  canalAlertas.name,
  channelDescription: canalAlertas.description,
  importance: Importance.max,
  priority: Priority.max,
  category: AndroidNotificationCategory.alarm,
  fullScreenIntent: true,
  playSound: true,
  sound: const RawResourceAndroidNotificationSound('alerta'),
  audioAttributesUsage: AudioAttributesUsage.alarm,
  enableVibration: true,
  vibrationPattern: Int64List.fromList([0, 800, 400, 800, 400]),
  // FLAG_INSISTENT (4): con la app cerrada, el sonido se repite hasta que se abra o se
  // descarte la notificación, en vez de sonar una sola vez.
  additionalFlags: Int32List.fromList(const [4]),
  visibility: NotificationVisibility.public,
  autoCancel: true,
  color: Color(0xFFC8102E),
);

Future<Incidente?> _fetchAuthorizedIncident(String incidentId) async {
  if (FirebaseAuth.instance.currentUser == null) return null;
  try {
    final snapshot = await FirebaseFirestore.instance
        .collection('incidentes')
        .doc(incidentId)
        .get();
    if (!snapshot.exists || snapshot.data() == null) return null;
    final incident = Incidente.desdeDoc(snapshot.id, snapshot.data()!);
    return incident.vigente ? incident : null;
  } catch (_) {
    return null;
  }
}

@pragma('vm:entry-point')
Future<void> mostrarNotificacionDesdePush(Map<String, dynamic> data) async {
  if (!pushVigente(data)) return;
  final incidentId = data['incidentId'].toString();
  await TelemetriaServicio.instancia.registrarRecepcion(incidentId);
  if (await _fetchAuthorizedIncident(incidentId) == null) return;
  final plugin = FlutterLocalNotificationsPlugin();
  const initialization = AndroidInitializationSettings(
    '@drawable/ic_notificacion',
  );
  await plugin.initialize(
    settings: const InitializationSettings(android: initialization),
  );
  await plugin
      .resolvePlatformSpecificImplementation<
        AndroidFlutterLocalNotificationsPlugin
      >()
      ?.createNotificationChannel(canalAlertas);
  await plugin.show(
    id: notificationId(incidentId),
    title: data['titulo']?.toString() ?? 'Alerta CENTINELA',
    body: data['cuerpo']?.toString() ?? '',
    notificationDetails: NotificationDetails(android: _androidDetails()),
    payload: jsonEncode({'incidentId': incidentId}),
  );
  await TelemetriaServicio.instancia.registrarNotificacionPresentada(
    incidentId,
  );
  await TelemetriaServicio.instancia.informarPresentacion(
    incidentId,
    'notificacion',
  );
}

Future<FlutterLocalNotificationsPlugin> _pluginAvisos() async {
  final plugin = FlutterLocalNotificationsPlugin();
  const initialization = AndroidInitializationSettings(
    '@drawable/ic_notificacion',
  );
  await plugin.initialize(
    settings: const InitializationSettings(android: initialization),
  );
  await plugin
      .resolvePlatformSpecificImplementation<
        AndroidFlutterLocalNotificationsPlugin
      >()
      ?.createNotificationChannel(canalAvisos);
  return plugin;
}

// HU-24: reemplaza la alarma por un aviso de que la alerta ya no está activa.
Future<void> _mostrarCierre(Map<String, dynamic> data) async {
  final incidentId = data['incidentId']?.toString() ?? '';
  if (incidentId.isEmpty) return;
  final plugin = await _pluginAvisos();
  await plugin.cancel(id: notificationId(incidentId));
  await plugin.show(
    id: notificationId(incidentId),
    title: data['titulo']?.toString() ?? 'Alerta cerrada',
    body: data['cuerpo']?.toString() ?? '',
    notificationDetails: _detallesAviso(),
  );
}

Future<void> _mostrarAviso(Map<String, dynamic> data) async {
  final clave =
      data['incidentId']?.toString() ??
      '${data['type']}-${DateTime.now().millisecondsSinceEpoch}';
  final plugin = await _pluginAvisos();
  await plugin.show(
    id: notificationId('aviso-$clave'),
    title: data['titulo']?.toString() ?? 'Aviso CENTINELA',
    body: data['cuerpo']?.toString() ?? '',
    notificationDetails: _detallesAviso(),
  );
}

/// Punto de entrada único de los push, con la app abierta o en segundo plano.
@pragma('vm:entry-point')
Future<void> manejarPush(Map<String, dynamic> data) async {
  switch (clasificarPush(data)) {
    case TipoPush.alarma:
      await mostrarNotificacionDesdePush(data);
    case TipoPush.cierre:
      await _mostrarCierre(data);
    case TipoPush.aviso:
      await _mostrarAviso(data);
    case TipoPush.ignorar:
      break;
  }
}

class NotificacionesServicio {
  NotificacionesServicio._();
  static final instancia = NotificacionesServicio._();

  final navigatorKey = GlobalKey<NavigatorState>();
  final _local = FlutterLocalNotificationsPlugin();
  final _incidents = IncidentesServicio();
  final List<Incidente> _queue = [];
  final Set<String> _queued = {};
  Set<String> _processed = {};
  bool _presenting = false;
  bool _initialized = false;

  Future<void> inicializar() async {
    if (_initialized) return;
    _initialized = true;
    final preferences = await SharedPreferences.getInstance();
    _processed =
        preferences.getStringList('centinela_processed_incidents')?.toSet() ??
        <String>{};

    await FirebaseMessaging.instance.requestPermission(
      alert: true,
      badge: true,
      sound: true,
    );
    const initialization = AndroidInitializationSettings(
      '@drawable/ic_notificacion',
    );
    await _local.initialize(
      settings: const InitializationSettings(android: initialization),
      onDidReceiveNotificationResponse: (response) {
        final payload = response.payload;
        if (payload == null) return;
        final value = jsonDecode(payload);
        if (value is Map && value['incidentId'] != null) {
          procesarId(value['incidentId'].toString(), repetir: true);
        }
      },
    );
    final android = _local
        .resolvePlatformSpecificImplementation<
          AndroidFlutterLocalNotificationsPlugin
        >();
    await android?.createNotificationChannel(canalAlertas);
    await android?.createNotificationChannel(canalAvisos);
    await android?.requestNotificationsPermission();

    FirebaseMessaging.onMessage.listen((message) async {
      await manejarPush(message.data);
      if (clasificarPush(message.data) != TipoPush.alarma ||
          !pushVigente(message.data)) {
        return;
      }
      // Un escalamiento repite el aviso aunque ya se haya visto la alerta.
      await procesarId(
        message.data['incidentId'].toString(),
        repetir: message.data['type'] == 'INCIDENT_ESCALATED',
      );
    });
    FirebaseMessaging.onMessageOpenedApp.listen((message) {
      final id = message.data['incidentId']?.toString();
      if (id != null) procesarId(id, repetir: true);
    });

    final launch = await _local.getNotificationAppLaunchDetails();
    final payload = launch?.notificationResponse?.payload;
    if ((launch?.didNotificationLaunchApp ?? false) && payload != null) {
      final value = jsonDecode(payload);
      if (value is Map && value['incidentId'] != null) {
        WidgetsBinding.instance.addPostFrameCallback(
          (_) => procesarId(value['incidentId'].toString()),
        );
      }
    }
  }

  Future<void> procesarId(String incidentId, {bool repetir = false}) async {
    if (repetir) _processed.remove(incidentId);
    final incident = await _incidents.obtenerVigente(incidentId);
    if (incident != null) await procesarIncidente(incident);
  }

  Future<void> procesarIncidente(Incidente incident) async {
    if (!incident.vigente ||
        _processed.contains(incident.id) ||
        _queued.contains(incident.id)) {
      return;
    }
    _queue.add(incident);
    _queued.add(incident.id);
    _queue.sort((a, b) {
      final byLevel = int.parse(b.nivel).compareTo(int.parse(a.nivel));
      return byLevel != 0 ? byLevel : a.createdAt.compareTo(b.createdAt);
    });
    await _drain();
  }

  Future<void> _drain() async {
    if (_presenting || _queue.isEmpty) return;
    final navigator = navigatorKey.currentState;
    if (navigator == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _drain());
      return;
    }
    _presenting = true;
    while (_queue.isNotEmpty) {
      final incident = _queue.removeAt(0);
      _queued.remove(incident.id);
      final latest = await _incidents.obtenerVigente(incident.id);
      if (latest != null) {
        await TelemetriaServicio.instancia.registrarAlarmaPresentada(
          incident.id,
        );
        unawaited(
          TelemetriaServicio.instancia.informarPresentacion(
            incident.id,
            'alarma',
          ),
        );
        await navigator.push(
          MaterialPageRoute(
            fullscreenDialog: true,
            builder: (_) => AlertaFullscreen(incidente: latest),
          ),
        );
      }
      await _markProcessed(incident.id);
      await _local.cancel(id: notificationId(incident.id));
    }
    _presenting = false;
  }

  Future<void> _markProcessed(String id) async {
    _processed.add(id);
    if (_processed.length > 200) {
      _processed = _processed.skip(_processed.length - 200).toSet();
    }
    final preferences = await SharedPreferences.getInstance();
    await preferences.setStringList(
      'centinela_processed_incidents',
      _processed.toList(),
    );
  }

  Future<bool> notificacionesHabilitadas() async =>
      await _local
          .resolvePlatformSpecificImplementation<
            AndroidFlutterLocalNotificationsPlugin
          >()
          ?.areNotificationsEnabled() ??
      false;
}
