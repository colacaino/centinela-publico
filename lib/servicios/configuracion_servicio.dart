import 'package:cloud_firestore/cloud_firestore.dart';
import '../core/configuracion.dart';

class ConfiguracionServicio {
  ConfiguracionServicio({FirebaseFirestore? firestore})
    : _db = firestore ?? FirebaseFirestore.instance;

  final FirebaseFirestore _db;

  Stream<ConfiguracionSede> observar(String sedeId) => _db
      .collection('configuracion')
      .doc(sedeId)
      .snapshots()
      .map((doc) => ConfiguracionSede.desdeDoc(doc.data()));
}
