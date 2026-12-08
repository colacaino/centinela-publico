import 'package:flutter/material.dart';

/// Pide un motivo escrito por el usuario (HU-07, HU-24). Devuelve null si se desiste.
Future<String?> pedirMotivo(
  BuildContext context, {
  required String titulo,
  required String accion,
  String ayuda = 'Motivo',
}) async {
  final controlador = TextEditingController();
  final motivo = await showDialog<String>(
    context: context,
    builder: (context) => StatefulBuilder(
      builder: (context, setDialogState) => AlertDialog(
        title: Text(titulo),
        content: TextField(
          controller: controlador,
          autofocus: true,
          maxLength: 240,
          maxLines: 3,
          minLines: 1,
          textCapitalization: TextCapitalization.sentences,
          decoration: InputDecoration(
            labelText: ayuda,
            // El texto se usa para saber qué tipo de situación fue (ADR-036).
            helperText: 'Describe la situación sin nombres de estudiantes.',
            helperMaxLines: 2,
          ),
          onChanged: (_) => setDialogState(() {}),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Volver'),
          ),
          FilledButton(
            onPressed: controlador.text.trim().isEmpty
                ? null
                : () => Navigator.pop(context, controlador.text.trim()),
            child: Text(accion),
          ),
        ],
      ),
    ),
  );
  WidgetsBinding.instance.addPostFrameCallback((_) => controlador.dispose());
  return motivo;
}
