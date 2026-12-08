import 'dart:async';

/// Al llegar un valor nuevo cancela el flujo interno anterior y sigue con el nuevo.
/// `asyncExpand` no sirve aquí: esperaría a que termine un flujo de Firestore,
/// y esos flujos nunca terminan.
Stream<R> cambiarFlujo<T, R>(Stream<T> fuente, Stream<R> Function(T) crear) {
  late StreamController<R> controlador;
  StreamSubscription<T>? externa;
  StreamSubscription<R>? interna;
  controlador = StreamController<R>(
    onListen: () {
      externa = fuente.listen((valor) {
        interna?.cancel();
        interna = crear(
          valor,
        ).listen(controlador.add, onError: controlador.addError);
      }, onError: controlador.addError);
    },
    onCancel: () async {
      await interna?.cancel();
      await externa?.cancel();
    },
  );
  return controlador.stream;
}
