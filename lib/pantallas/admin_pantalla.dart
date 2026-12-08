import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';
import '../core/mensajes.dart';
import '../core/modelos.dart';
import '../core/roles.dart';
import '../diseno/tokens.dart';
import '../servicios/auth_servicio.dart';
import '../servicios/usuarios_servicio.dart';
import '../servicios/ventanas_servicio.dart';
import '../widgets/ventana_control.dart';
import 'monitoreo_pantalla.dart';
import 'perfil_pantalla.dart';

/// Administración desde el teléfono: abrir o cerrar el simulacro, ver las alertas e invitar
/// o ajustar personas. Lo demás (salas, botones, indicadores, informes) está en el panel web.
class AdminPantalla extends StatefulWidget {
  const AdminPantalla({
    super.key,
    required this.usuario,
    this.usuarios,
    this.ventanas,
  });
  final Usuario usuario;
  final UsuariosServicio? usuarios;
  final VentanasServicio? ventanas;

  @override
  State<AdminPantalla> createState() => _AdminPantallaState();
}

class _AdminPantallaState extends State<AdminPantalla> {
  late final _users = widget.usuarios ?? UsuariosServicio();
  late final Stream<List<Usuario>> _lista = _users.listaUsuarios(
    widget.usuario.sedeId,
  );
  String _filtro = '';

  void _avisar(String texto) => ScaffoldMessenger.of(
    context,
  ).showSnackBar(SnackBar(content: Text(texto)));

  Future<void> _accion(Future<void> Function() accion, String hecho) async {
    try {
      await accion();
      _avisar(hecho);
    } on FirebaseFunctionsException catch (error) {
      _avisar(mensajeCallable(error));
    } catch (_) {
      _avisar('No se pudo completar. Revisa tu conexión.');
    }
  }

  Future<void> _hoja({Usuario? persona}) async {
    final aviso = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _HojaPersona(servicio: _users, persona: persona),
    );
    if (aviso != null && mounted) _avisar(aviso);
  }

  Future<void> _eliminar(Usuario persona) async {
    final aceptado = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('¿Eliminar a ${persona.nombre}?'),
        content: const Text(
          'Se elimina la cuenta y sus teléfonos registrados. No se puede deshacer. '
          'Si solo dejará de trabajar un tiempo, mejor desactívala.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Volver'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: Paleta.critico),
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Eliminar cuenta'),
          ),
        ],
      ),
    );
    if (aceptado == true) {
      await _accion(
        () => _users.eliminarUsuario(persona.uid),
        'Cuenta eliminada',
      );
    }
  }

  void _abrir(Widget pantalla) =>
      Navigator.push(context, MaterialPageRoute(builder: (_) => pantalla));

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    final esquema = Theme.of(context).colorScheme;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Administración'),
        actions: [
          IconButton(
            tooltip: 'Perfil y ajustes',
            onPressed: () => _abrir(PerfilPantalla(usuario: widget.usuario)),
            icon: const Icon(Icons.account_circle_outlined),
          ),
          const SizedBox(width: Espacio.xs),
        ],
      ),
      body: StreamBuilder<List<Usuario>>(
        stream: _lista,
        builder: (context, snapshot) {
          final todas = snapshot.data ?? const <Usuario>[];
          final filtro = _filtro.trim().toLowerCase();
          final personas = todas
              .where(
                (persona) =>
                    filtro.isEmpty ||
                    '${persona.nombre} ${persona.correo} ${Roles.etiqueta(persona.role)}'
                        .toLowerCase()
                        .contains(filtro),
              )
              .toList();
          final activas = todas.where((persona) => persona.active).length;
          return ListView(
            padding: const EdgeInsets.fromLTRB(
              Espacio.l,
              Espacio.s,
              Espacio.l,
              Espacio.xxl,
            ),
            children: [
              VentanaControl(
                sedeId: widget.usuario.sedeId,
                servicio: widget.ventanas,
              ),
              const SizedBox(height: Espacio.m),
              _Acceso(
                icono: Icons.notifications_outlined,
                titulo: 'Alertas de la sede',
                detalle: 'En curso e historial reciente, solo lectura',
                onTap: () => _abrir(MonitoreoPantalla(usuario: widget.usuario)),
              ),
              const SizedBox(height: Espacio.xl),
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Personas', style: texto.titleLarge),
                        Text(
                          snapshot.hasData
                              ? '$activas activas de ${todas.length}'
                              : 'Cargando…',
                          style: texto.bodySmall,
                        ),
                      ],
                    ),
                  ),
                  FilledButton.icon(
                    key: const ValueKey('admin-invitar'),
                    onPressed: () => _hoja(),
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(0, 48),
                    ),
                    icon: const Icon(Icons.person_add_alt_1),
                    label: const Text('Invitar'),
                  ),
                ],
              ),
              if (todas.length > 6) ...[
                const SizedBox(height: Espacio.m),
                TextField(
                  onChanged: (valor) => setState(() => _filtro = valor),
                  decoration: const InputDecoration(
                    labelText: 'Buscar por nombre, correo o rol',
                    prefixIcon: Icon(Icons.search),
                  ),
                ),
              ],
              const SizedBox(height: Espacio.m),
              if (snapshot.hasError)
                Text(
                  'No se pudieron cargar las personas. Revisa tu conexión.',
                  style: texto.bodyMedium,
                )
              else if (!snapshot.hasData)
                const Center(child: CircularProgressIndicator())
              else if (personas.isEmpty)
                Text('Nadie coincide con «$_filtro».', style: texto.bodyMedium)
              else
                Material(
                  color: esquema.surface,
                  clipBehavior: Clip.antiAlias,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(Curva.control),
                    side: BorderSide(color: esquema.outline),
                  ),
                  child: Column(
                    children: [
                      for (final (indice, persona) in personas.indexed) ...[
                        if (indice > 0)
                          Divider(
                            height: 1,
                            indent: 72,
                            color: esquema.outline,
                          ),
                        _FilaPersona(
                          persona: persona,
                          esYo: persona.uid == widget.usuario.uid,
                          onTap: persona.uid == widget.usuario.uid
                              ? null
                              : () => _hoja(persona: persona),
                          onActivo: () => _accion(
                            () => _users.establecerActivo(
                              persona.uid,
                              !persona.active,
                            ),
                            persona.active
                                ? '${persona.nombre} ya no puede ingresar'
                                : '${persona.nombre} puede ingresar de nuevo',
                          ),
                          onEliminar: () => _eliminar(persona),
                        ),
                      ],
                    ],
                  ),
                ),
              const SizedBox(height: Espacio.l),
              Text(
                'Salas, botones físicos, indicadores e informes de simulacro están en el panel web.',
                style: texto.bodySmall,
              ),
            ],
          );
        },
      ),
    );
  }
}

class _Acceso extends StatelessWidget {
  const _Acceso({
    required this.icono,
    required this.titulo,
    required this.detalle,
    required this.onTap,
  });
  final IconData icono;
  final String titulo;
  final String detalle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final esquema = Theme.of(context).colorScheme;
    final texto = Theme.of(context).textTheme;
    return Material(
      color: esquema.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(Curva.control),
        side: BorderSide(color: esquema.outline),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(Curva.control),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(Espacio.l),
          child: Row(
            children: [
              Icon(icono),
              const SizedBox(width: Espacio.m),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(titulo, style: texto.titleMedium),
                    Text(detalle, style: texto.bodySmall),
                  ],
                ),
              ),
              Icon(Icons.chevron_right, color: esquema.onSurfaceVariant),
            ],
          ),
        ),
      ),
    );
  }
}

class _FilaPersona extends StatelessWidget {
  const _FilaPersona({
    required this.persona,
    required this.esYo,
    required this.onTap,
    required this.onActivo,
    required this.onEliminar,
  });
  final Usuario persona;
  final bool esYo;
  final VoidCallback? onTap;
  final VoidCallback onActivo;
  final VoidCallback onEliminar;

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    final esquema = Theme.of(context).colorScheme;
    final inicial = persona.nombre.isEmpty
        ? '?'
        : persona.nombre.characters.first.toUpperCase();
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          Espacio.l,
          Espacio.m,
          Espacio.xs,
          Espacio.m,
        ),
        child: Row(
          children: [
            CircleAvatar(
              radius: 20,
              backgroundColor: persona.active
                  ? Paleta.pizarra
                  : esquema.surfaceContainerHigh,
              foregroundColor: persona.active
                  ? Colors.white
                  : esquema.onSurfaceVariant,
              child: Text(
                inicial,
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
            const SizedBox(width: Espacio.l),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    esYo ? '${persona.nombre} (tú)' : persona.nombre,
                    style: texto.titleSmall?.copyWith(
                      color: persona.active ? null : esquema.onSurfaceVariant,
                    ),
                  ),
                  Text(
                    persona.active
                        ? Roles.etiqueta(persona.role)
                        : '${Roles.etiqueta(persona.role)}, desactivada',
                    style: texto.bodySmall,
                  ),
                ],
              ),
            ),
            if (esYo)
              const SizedBox(width: 48)
            else
              PopupMenuButton<String>(
                tooltip: 'Más acciones',
                onSelected: (accion) {
                  if (accion == 'activo') onActivo();
                  if (accion == 'eliminar') onEliminar();
                },
                itemBuilder: (_) => [
                  PopupMenuItem(
                    value: 'activo',
                    child: Text(persona.active ? 'Desactivar' : 'Reactivar'),
                  ),
                  const PopupMenuItem(
                    value: 'eliminar',
                    child: Text('Eliminar cuenta'),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

/// Hoja para invitar a una persona o editar su nombre y rol.
class _HojaPersona extends StatefulWidget {
  const _HojaPersona({required this.servicio, this.persona});
  final UsuariosServicio servicio;
  final Usuario? persona;

  @override
  State<_HojaPersona> createState() => _HojaPersonaState();
}

class _HojaPersonaState extends State<_HojaPersona> {
  late final _nombre = TextEditingController(text: widget.persona?.nombre);
  final _correo = TextEditingController();
  late String _rol = widget.persona?.role ?? Roles.docente;
  bool _ocupado = false;
  String? _error;

  bool get _editando => widget.persona != null;

  @override
  void dispose() {
    _nombre.dispose();
    _correo.dispose();
    super.dispose();
  }

  Future<void> _guardar() async {
    final nombre = _nombre.text.trim();
    final correo = _correo.text.trim();
    final correoValido = RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(correo);
    if (nombre.isEmpty || (!_editando && !correoValido)) {
      setState(
        () => _error = _editando
            ? 'Escribe el nombre.'
            : 'Escribe el nombre y un correo válido.',
      );
      return;
    }
    setState(() {
      _ocupado = true;
      _error = null;
    });
    try {
      String aviso;
      if (_editando) {
        await widget.servicio.actualizarUsuario(
          uid: widget.persona!.uid,
          nombre: nombre,
          role: _rol,
        );
        aviso = 'Cambios guardados';
      } else {
        await widget.servicio.crearUsuario(
          nombre: nombre,
          correo: correo,
          role: _rol,
        );
        try {
          await AuthServicio().enviarEnlaceContrasena(correo);
          aviso = 'Invitación enviada a $correo';
        } catch (_) {
          aviso =
              'Cuenta creada, pero el correo no salió. Reenvía la invitación desde el panel web.';
        }
      }
      if (mounted) Navigator.pop(context, aviso);
    } on FirebaseFunctionsException catch (error) {
      if (mounted) setState(() => _error = mensajeCallable(error));
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'No se pudo guardar. Revisa tu conexión.');
      }
    } finally {
      if (mounted) setState(() => _ocupado = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    return Padding(
      padding: EdgeInsets.fromLTRB(
        Espacio.l,
        0,
        Espacio.l,
        Espacio.xl + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            _editando ? 'Editar persona' : 'Invitar persona',
            style: texto.headlineSmall,
          ),
          const SizedBox(height: Espacio.xs),
          Text(
            _editando
                ? widget.persona!.correo
                : 'Le llega un correo para crear su contraseña.',
            style: texto.bodyMedium,
          ),
          const SizedBox(height: Espacio.l),
          TextField(
            controller: _nombre,
            textCapitalization: TextCapitalization.words,
            textInputAction: TextInputAction.next,
            decoration: const InputDecoration(labelText: 'Nombre y apellido'),
          ),
          if (!_editando) ...[
            const SizedBox(height: Espacio.m),
            TextField(
              controller: _correo,
              keyboardType: TextInputType.emailAddress,
              decoration: const InputDecoration(labelText: 'Correo'),
            ),
          ],
          const SizedBox(height: Espacio.l),
          Text('Rol', style: texto.titleSmall),
          const SizedBox(height: Espacio.s),
          Wrap(
            spacing: Espacio.s,
            runSpacing: Espacio.xs,
            children: [
              for (final rol in Roles.todos)
                ChoiceChip(
                  label: Text(Roles.etiqueta(rol)),
                  selected: _rol == rol,
                  onSelected: _ocupado
                      ? null
                      : (_) => setState(() => _rol = rol),
                ),
            ],
          ),
          if (_error != null) ...[
            const SizedBox(height: Espacio.m),
            Text(
              _error!,
              style: texto.bodyMedium?.copyWith(
                color: Paleta.critico,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
          const SizedBox(height: Espacio.xl),
          FilledButton(
            onPressed: _ocupado ? null : _guardar,
            child: Text(
              _ocupado
                  ? 'Guardando…'
                  : (_editando ? 'Guardar cambios' : 'Enviar invitación'),
            ),
          ),
        ],
      ),
    );
  }
}
