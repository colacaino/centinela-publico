import 'package:flutter/material.dart';
import '../core/modelos.dart';
import 'emision_pantalla.dart';
import 'monitoreo_pantalla.dart';

/// Inspectoría, convivencia y dirección reciben alertas y también pueden emitirlas.
class InicioReceptorPantalla extends StatefulWidget {
  const InicioReceptorPantalla({super.key, required this.usuario});
  final Usuario usuario;

  @override
  State<InicioReceptorPantalla> createState() => _InicioReceptorPantallaState();
}

class _InicioReceptorPantallaState extends State<InicioReceptorPantalla> {
  int _indice = 0;

  @override
  Widget build(BuildContext context) => Scaffold(
    body: IndexedStack(
      index: _indice,
      children: [
        MonitoreoPantalla(usuario: widget.usuario),
        EmisionPantalla(usuario: widget.usuario),
      ],
    ),
    bottomNavigationBar: NavigationBar(
      selectedIndex: _indice,
      onDestinationSelected: (indice) => setState(() => _indice = indice),
      destinations: const [
        NavigationDestination(
          icon: Icon(Icons.notifications_outlined),
          selectedIcon: Icon(Icons.notifications_active),
          label: 'Alertas',
        ),
        NavigationDestination(
          icon: Icon(Icons.campaign_outlined),
          selectedIcon: Icon(Icons.campaign),
          label: 'Pedir apoyo',
        ),
      ],
    ),
  );
}
