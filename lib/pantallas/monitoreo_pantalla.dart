import 'package:flutter/material.dart';
import '../core/modelos.dart';
import '../core/roles.dart';
import '../diseno/componentes.dart';
import '../diseno/tokens.dart';
import '../servicios/encuesta_servicio.dart';
import '../servicios/incidentes_servicio.dart';
import 'detalle_alerta_pantalla.dart';
import 'encuesta_pantalla.dart';
import 'perfil_pantalla.dart';

/// Alertas que el rol puede ver (HU-04). El admin solo consulta (decisión J3).
class MonitoreoPantalla extends StatefulWidget {
  const MonitoreoPantalla({
    super.key,
    required this.usuario,
    this.servicio,
    this.encuesta,
  });
  final Usuario usuario;
  final IncidentesServicio? servicio;
  final EncuestaServicio? encuesta;

  @override
  State<MonitoreoPantalla> createState() => _MonitoreoPantallaState();
}

class _MonitoreoPantallaState extends State<MonitoreoPantalla> {
  late final _incidents = widget.servicio ?? IncidentesServicio();
  late final Stream<List<Incidente>> _alertas = _incidents.paraReceptor(
    widget.usuario,
  );
  bool _soloActivas = true;

  bool get _soloConsulta => widget.usuario.role == Roles.admin;

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(
        title: Text(_soloConsulta ? 'Alertas de la sede' : 'Alertas'),
        actions: _soloConsulta
            ? null
            : [
                IconButton(
                  tooltip: 'Perfil y ajustes',
                  onPressed: () => Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => PerfilPantalla(usuario: widget.usuario),
                    ),
                  ),
                  icon: const Icon(Icons.account_circle_outlined),
                ),
                const SizedBox(width: Espacio.xs),
              ],
      ),
      body: StreamBuilder<List<Incidente>>(
        stream: _alertas,
        builder: (context, snapshot) {
          if (snapshot.hasError) {
            return const _Vacio(
              icono: Icons.cloud_off,
              titulo: 'No se pudieron cargar las alertas',
              detalle:
                  'Revisa tu conexión. Si recibes una alerta, igual sonará.',
            );
          }
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          final todas = snapshot.data!;
          final activas = todas
              .where(
                (item) =>
                    item.estado.pendiente ||
                    item.estado == EstadoIncidente.acknowledged,
              )
              .toList();
          final valores = _soloActivas ? activas : todas;
          return ListView(
            padding: const EdgeInsets.fromLTRB(
              Espacio.l,
              Espacio.s,
              Espacio.l,
              Espacio.xxl,
            ),
            children: [
              SegmentedButton<bool>(
                segments: [
                  ButtonSegment(
                    value: true,
                    label: Text('Activas (${activas.length})'),
                  ),
                  ButtonSegment(
                    value: false,
                    label: Text('Historial (${todas.length})'),
                  ),
                ],
                selected: {_soloActivas},
                showSelectedIcon: false,
                onSelectionChanged: (value) =>
                    setState(() => _soloActivas = value.first),
              ),
              const SizedBox(height: Espacio.l),
              if (valores.isEmpty)
                _Vacio(
                  icono: Icons.check_circle_outline,
                  titulo: _soloActivas ? 'Todo en calma' : 'Aún no hay alertas',
                  detalle: _soloActivas
                      ? 'Cuando alguien pida apoyo, sonará la alarma y aparecerá aquí.'
                      : 'Las alertas de los simulacros quedarán registradas aquí.',
                )
              else
                for (final incidente in valores) ...[
                  TarjetaAlerta(
                    incidente: incidente,
                    onTap: () => Navigator.push(
                      context,
                      MaterialPageRoute(
                        builder: (_) => DetalleAlertaPantalla(
                          incidente: incidente,
                          usuario: widget.usuario,
                          servicio: widget.servicio,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: Espacio.s),
                ],
              if (valores.isNotEmpty && !_soloActivas)
                Padding(
                  padding: const EdgeInsets.only(top: Espacio.s),
                  child: Text(
                    'Se muestran las últimas 50. El historial completo está en el panel web.',
                    textAlign: TextAlign.center,
                    style: texto.bodySmall,
                  ),
                ),
              // HU-26: después de las alertas, nunca encima de una que esté sonando.
              if (!_soloConsulta) ...[
                const SizedBox(height: Espacio.xl),
                EncuestaAviso(servicio: widget.encuesta),
              ],
            ],
          );
        },
      ),
    );
  }
}

/// Una alerta en la lista: la franja con el color del nivel, la sala como letrero y el
/// estado con su señal.
class TarjetaAlerta extends StatelessWidget {
  const TarjetaAlerta({
    super.key,
    required this.incidente,
    required this.onTap,
  });
  final Incidente incidente;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final nivel = Nivel.desde(incidente.nivelEfectivo);
    final texto = Theme.of(context).textTheme;
    final esquema = Theme.of(context).colorScheme;
    final apagada = incidente.estado.terminal;
    return Material(
      color: esquema.surface,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(Curva.placa),
        side: BorderSide(color: esquema.outline),
      ),
      child: InkWell(
        onTap: onTap,
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(
                width: 8,
                color: apagada ? esquema.outline : nivel.color,
              ),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.all(Espacio.l),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              '${nivel.etiqueta}, ${incidente.horaTexto}',
                              style: texto.labelMedium,
                            ),
                          ),
                          EstadoAlerta(estado: incidente.estado, nivel: nivel),
                        ],
                      ),
                      const SizedBox(height: Espacio.xs),
                      PlacaSala(
                        nombre: incidente.salaNombre,
                        tamano: PlacaTamano.compacta,
                        color: apagada ? esquema.onSurfaceVariant : null,
                      ),
                      const SizedBox(height: Espacio.xs),
                      Text(
                        incidente.textoAtiende ??
                            (incidente.origen == 'dispositivo'
                                ? 'Desde el botón físico'
                                : 'Envía ${incidente.nombreEmisor}'),
                        style: texto.bodySmall,
                      ),
                    ],
                  ),
                ),
              ),
              Padding(
                padding: const EdgeInsets.only(right: Espacio.s),
                child: Icon(
                  Icons.chevron_right,
                  color: esquema.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Vacio extends StatelessWidget {
  const _Vacio({
    required this.icono,
    required this.titulo,
    required this.detalle,
  });
  final IconData icono;
  final String titulo;
  final String detalle;

  @override
  Widget build(BuildContext context) {
    final texto = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: Espacio.xl,
        vertical: Espacio.xxxl,
      ),
      child: Column(
        children: [
          Icon(
            icono,
            size: 48,
            color: Theme.of(context).colorScheme.onSurfaceVariant,
          ),
          const SizedBox(height: Espacio.m),
          Text(titulo, style: texto.headlineSmall, textAlign: TextAlign.center),
          const SizedBox(height: Espacio.xs),
          Text(detalle, style: texto.bodyMedium, textAlign: TextAlign.center),
        ],
      ),
    );
  }
}
