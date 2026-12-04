-- =====================================================================
--  POPPINS · Esquema de base de datos (PostgreSQL 17 / Supabase)
--  Fuente: Poppins_Diagrama_Entidad_Relacion.pdf v2.1 (nov-2026)
--          34 tablas en 3FN · 22 tipos enumerados
--  Actualizado con la migración de Randy `unificar_estado_verificacion_y_check_estado_envio` (2026-11-27):
--          personal.estado_verificacion usa `estado_verificacion` (se eliminó `estado_verificacion_personal`
--          y el valor `verificado`), fn_validar_reserva exige 'aprobada' y notificacion.estado_envio tiene
--          el CHECK ck_notificacion_estado_envio.
--  Seguridad: Poppins_Requerimientos_Seguridad.pdf
--          RS-06/07 (roles y propiedad), RS-13 (integridad), RS-15 (cifrado),
--          RS-21 (bitácora solo inserción), RS-24 (mínimo privilegio + RLS)
--
--  Cómo usarlo: pegar completo en el SQL Editor de Supabase y ejecutar.
--  Corre dentro de una transacción: si algo falla, no se aplica nada.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Rol de base de datos del backend (RS-24)
--    La API (Node.js + Express) es la única que consulta la base.
--    Se crea sin LOGIN; para activarlo, ejecutar aparte y fuera de este
--    archivo:  alter role poppins_api with login password '<secreto>';
-- ---------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'poppins_api') then
    create role poppins_api nologin;
  end if;
end
$$;

-- =====================================================================
-- 1. TIPOS ENUMERADOS (23) — sección 6 del documento ER
-- =====================================================================

-- 6.1 Estados (13)
create type public.estado_cuenta_usuario          as enum ('activa', 'suspendida');
create type public.estado_cuenta_responsable      as enum ('invitado', 'activo', 'suspendido');
create type public.estado_cuenta_personal         as enum ('activa', 'suspendida');
create type public.estado_operativo_empresa       as enum ('pendiente', 'certificada', 'suspendida');
create type public.estado_verificacion            as enum ('pendiente', 'aprobada', 'rechazada');
create type public.estado_disponibilidad_personal as enum ('disponible', 'no_disponible', 'vacaciones');
create type public.estado_reserva                 as enum ('agendada', 'confirmada', 'en_camino', 'en_ejecucion', 'completada', 'cancelada');
create type public.estado_pago                    as enum ('pendiente', 'aprobado', 'rechazado', 'reembolsado');
create type public.estado_liquidacion             as enum ('por_liquidar', 'liquidada');
create type public.estado_moderacion_resena       as enum ('visible', 'reportada', 'oculta');
create type public.estado_incidencia              as enum ('abierta', 'en_revision', 'resuelta');
create type public.estado_ticket                  as enum ('abierto', 'en_proceso', 'respondido', 'resuelto');

-- 6.2 Dominios (10)
create type public.evento_seguimiento          as enum ('asignado', 'recepcion_confirmada', 'en_camino', 'llegada', 'inicio_limpieza', 'fin_limpieza', 'completada');
create type public.tipo_incidencia             as enum ('acceso_denegado', 'cliente_ausente', 'condiciones_inseguras', 'dano_material', 'otro');
create type public.tipo_ticket                 as enum ('problema_servicio', 'cobro_incorrecto', 'cancelacion', 'calidad', 'otro');
create type public.prioridad_ticket            as enum ('alta', 'media', 'baja');
create type public.metodo_pago_tipo            as enum ('tarjeta_credito', 'tarjeta_debito', 'transferencia');
create type public.nivel_permiso_admin         as enum ('operaciones', 'soporte', 'finanzas');
create type public.tipo_evento_notificacion    as enum ('reserva_confirmada', 'personal_asignado', 'personal_en_camino', 'servicio_iniciado', 'servicio_completado', 'pago_procesado', 'resena_recibida', 'ticket_respondido', 'incidencia_reportada');
create type public.etiqueta_resena             as enum ('puntual', 'detallista', 'amable', 'eficiente');
create type public.tipo_telefono               as enum ('movil', 'casa', 'trabajo');
create type public.tipo_documento_verificacion as enum ('cedula', 'antecedentes_penales', 'rnc', 'poliza', 'representante_legal');

-- =====================================================================
-- 2. TABLAS (34)
--    · PK uuid: los identificadores expuestos serán UUID (RS-07).
--    · id_auth enlaza cada perfil con su cuenta en Supabase Auth; la base
--      de negocio no guarda contraseñas.
--    · Campos marcados [CIFRADO RS-15] guardan el texto cifrado con
--      AES-256-GCM por la API; la llave vive fuera de la base.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 2.1 Cuentas de usuario (hogar)
-- ---------------------------------------------------------------------
create table public.usuario (
  id_usuario           uuid primary key default gen_random_uuid(),
  id_auth              uuid unique references auth.users (id) on delete set null,
  documento_identidad  text,                                  -- [CIFRADO RS-15]
  nombres              text not null,
  apellidos            text not null,
  correo               text not null unique,
  foto_url             text,
  estado_cuenta        public.estado_cuenta_usuario not null default 'activa',
  fecha_creacion       timestamptz not null default now(),
  fecha_actualizacion  timestamptz not null default now()
);

create table public.telefono_usuario (
  id_telefono_usuario  uuid primary key default gen_random_uuid(),
  id_usuario           uuid not null references public.usuario (id_usuario) on delete cascade,
  numero               text not null,
  tipo_telefono        public.tipo_telefono not null,
  es_principal         boolean not null default false,
  fecha_creacion       timestamptz not null default now(),
  fecha_actualizacion  timestamptz not null default now()
);

create table public.direccion (
  id_direccion         uuid primary key default gen_random_uuid(),
  id_usuario           uuid not null references public.usuario (id_usuario) on delete cascade,
  alias                text,
  calle                text not null,
  sector               text not null,
  ciudad               text not null,
  es_principal         boolean not null default false,
  fecha_creacion       timestamptz not null default now(),
  fecha_actualizacion  timestamptz not null default now()
);

create table public.metodo_pago (
  id_metodo_pago       uuid primary key default gen_random_uuid(),
  id_usuario           uuid not null references public.usuario (id_usuario) on delete cascade,
  metodo_pago_tipo     public.metodo_pago_tipo not null,
  ultimos_digitos      text,                                  -- [CIFRADO RS-15]
  vencimiento          text,                                  -- MM/AA
  token_pasarela       text,                                  -- [CIFRADO RS-15] token de la bóveda de la pasarela
  es_predeterminado    boolean not null default false,
  fecha_creacion       timestamptz not null default now(),
  fecha_actualizacion  timestamptz not null default now()
);

create table public.preferencia_notificacion (
  id_pref_notificacion      uuid primary key default gen_random_uuid(),
  id_usuario                uuid not null references public.usuario (id_usuario) on delete cascade,
  tipo_evento_notificacion  public.tipo_evento_notificacion not null,
  activo                    boolean not null default true,
  fecha_actualizacion       timestamptz not null default now(),
  constraint uq_preferencia_usuario_evento unique (id_usuario, tipo_evento_notificacion)
);

-- ---------------------------------------------------------------------
-- 2.2 Empresa y equipo
-- ---------------------------------------------------------------------
create table public.empresa (
  id_empresa             uuid primary key default gen_random_uuid(),
  razon_social           text not null,
  nombre_comercial       text not null,
  rnc                    text not null unique,
  correo_empresarial     text not null unique,
  telefono_contacto      text not null,
  direccion_fiscal       text not null,
  descripcion            text,
  estado_operativo       public.estado_operativo_empresa not null default 'pendiente',
  fecha_certificacion    timestamptz,
  tasa_comision          numeric(5,2) check (tasa_comision between 0 and 100),   -- porcentaje
  logo_url               text,
  banco                  text,
  numero_cuenta          text,
  -- Desnormalización deliberada (ER §4.3): se recalculan por trigger
  calificacion_promedio  numeric(3,2) not null default 0 check (calificacion_promedio between 0 and 5),
  total_resenas          integer      not null default 0 check (total_resenas >= 0),
  fecha_creacion         timestamptz not null default now(),
  fecha_actualizacion    timestamptz not null default now()
);

create table public.zona_empresa (
  id_zona_empresa  uuid primary key default gen_random_uuid(),
  id_empresa       uuid not null references public.empresa (id_empresa) on delete cascade,
  zona             text not null,
  provincia        text not null
);

create table public.responsable_empresa (
  id_responsable       uuid primary key default gen_random_uuid(),
  id_empresa           uuid not null references public.empresa (id_empresa) on delete restrict,
  id_auth              uuid unique references auth.users (id) on delete set null,
  nombres              text not null,
  apellidos            text not null,
  correo               text not null unique,
  telefono             text,
  estado_cuenta        public.estado_cuenta_responsable not null default 'invitado',
  fecha_invitacion     timestamptz not null default now(),
  fecha_activacion     timestamptz,
  fecha_creacion       timestamptz not null default now(),
  fecha_actualizacion  timestamptz not null default now()
);

-- 3FN: PERSONAL no guarda id_empresa; la empresa se obtiene por
-- id_zona_empresa → ZONA_EMPRESA → EMPRESA (ER §4.1).
create table public.personal (
  id_personal            uuid primary key default gen_random_uuid(),
  id_zona_empresa        uuid not null references public.zona_empresa (id_zona_empresa) on delete restrict,
  id_auth                uuid unique references auth.users (id) on delete set null,
  documento_identidad    text,                                -- [CIFRADO RS-15]
  nombres                text not null,
  apellidos              text not null,
  correo                 text not null unique,
  foto_url               text,
  estado_verificacion    public.estado_verificacion            not null default 'pendiente',
  estado_disponibilidad  public.estado_disponibilidad_personal not null default 'disponible',
  estado_cuenta          public.estado_cuenta_personal         not null default 'activa',
  fecha_creacion         timestamptz not null default now(),
  fecha_actualizacion    timestamptz not null default now()
);

create table public.telefono_personal (
  id_telefono_personal  uuid primary key default gen_random_uuid(),
  id_personal           uuid not null references public.personal (id_personal) on delete cascade,
  numero                text not null,
  tipo_telefono         public.tipo_telefono not null,
  es_principal          boolean not null default false,
  fecha_creacion        timestamptz not null default now(),
  fecha_actualizacion   timestamptz not null default now()
);

create table public.categoria_servicio (
  id_categoria          uuid primary key default gen_random_uuid(),
  nombre                text not null unique,                 -- Profunda, Express, Mudanza
  descripcion           text,
  precio_referencial    numeric(12,2) check (precio_referencial >= 0),
  duracion_referencial  integer check (duracion_referencial > 0),       -- minutos
  fecha_creacion        timestamptz not null default now(),
  fecha_actualizacion   timestamptz not null default now()
);

create table public.personal_categoria (
  id_personal   uuid not null references public.personal (id_personal) on delete cascade,
  id_categoria  uuid not null references public.categoria_servicio (id_categoria) on delete restrict,
  primary key (id_personal, id_categoria)
);

create table public.horario_personal (
  id_horario_personal  uuid primary key default gen_random_uuid(),
  id_personal          uuid not null references public.personal (id_personal) on delete cascade,
  dia                  smallint not null check (dia between 1 and 7),   -- 1 = lunes … 7 = domingo
  hora_inicio          time not null,
  hora_fin             time not null,
  constraint ck_horario_rango check (hora_fin > hora_inicio)
);

-- ---------------------------------------------------------------------
-- 2.3 Administración y verificación
-- ---------------------------------------------------------------------
create table public.administrador (
  id_administrador     uuid primary key default gen_random_uuid(),
  id_auth              uuid unique references auth.users (id) on delete set null,
  nombres              text not null,
  apellidos            text not null,
  correo               text not null unique,
  nivel_permiso        public.nivel_permiso_admin not null,
  fecha_creacion       timestamptz not null default now(),
  fecha_actualizacion  timestamptz not null default now()
);

create table public.verificacion_empresa (
  id_verificacion_empresa  uuid primary key default gen_random_uuid(),
  id_administrador         uuid references public.administrador (id_administrador) on delete restrict,  -- nulo mientras está pendiente
  id_empresa               uuid not null references public.empresa (id_empresa) on delete restrict,
  estado_verificacion      public.estado_verificacion not null default 'pendiente',
  observaciones            text,
  fecha_envio              timestamptz not null default now(),
  fecha_decision           timestamptz,
  constraint ck_verif_empresa_decision check (
    estado_verificacion = 'pendiente'
    or (id_administrador is not null and fecha_decision is not null)
  )
);

create table public.documento_verificacion_empresa (
  id_documento_empresa     uuid primary key default gen_random_uuid(),
  id_verificacion_empresa  uuid not null references public.verificacion_empresa (id_verificacion_empresa) on delete cascade,
  tipo                     public.tipo_documento_verificacion not null,
  archivo_url              text not null                       -- [CIFRADO RS-15] ruta en almacenamiento privado
);

create table public.verificacion_personal (
  id_verificacion_personal  uuid primary key default gen_random_uuid(),
  id_administrador          uuid references public.administrador (id_administrador) on delete restrict,  -- nulo mientras está pendiente
  id_personal               uuid not null references public.personal (id_personal) on delete restrict,
  estado_verificacion       public.estado_verificacion not null default 'pendiente',
  observaciones             text,
  fecha_envio               timestamptz not null default now(),
  fecha_decision            timestamptz,
  constraint ck_verif_personal_decision check (
    estado_verificacion = 'pendiente'
    or (id_administrador is not null and fecha_decision is not null)
  )
);

create table public.documento_verificacion_personal (
  id_documento_personal     uuid primary key default gen_random_uuid(),
  id_verificacion_personal  uuid not null references public.verificacion_personal (id_verificacion_personal) on delete cascade,
  tipo                      public.tipo_documento_verificacion not null,
  archivo_url               text not null                      -- [CIFRADO RS-15] ruta en almacenamiento privado
);

-- Solo inserción (RS-21): el rol del backend no recibe UPDATE ni DELETE.
create table public.bitacora_auditoria (
  id_bitacora          uuid primary key default gen_random_uuid(),
  id_administrador     uuid not null references public.administrador (id_administrador) on delete restrict,
  accion               text not null,
  entidad_afectada     text not null,
  id_entidad_afectada  uuid,
  fecha_creacion       timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2.4 Catálogos y disponibilidad
-- ---------------------------------------------------------------------
create table public.servicio_adicional (
  id_servicio_adicional  uuid primary key default gen_random_uuid(),
  nombre                 text not null unique
);

create table public.servicio_empresa (
  id_empresa         uuid not null references public.empresa (id_empresa) on delete cascade,
  id_categoria       uuid not null references public.categoria_servicio (id_categoria) on delete restrict,
  precio             numeric(12,2) not null check (precio >= 0),
  duracion_estimada  integer not null check (duracion_estimada > 0),    -- minutos
  primary key (id_empresa, id_categoria)
);

create table public.empresa_servicio_adicional (
  id_empresa             uuid not null references public.empresa (id_empresa) on delete cascade,
  id_servicio_adicional  uuid not null references public.servicio_adicional (id_servicio_adicional) on delete restrict,
  precio                 numeric(12,2) not null check (precio >= 0),
  primary key (id_empresa, id_servicio_adicional)
);

-- cupos_ocupados se conserva como contador para el bloqueo atómico (ER §4.3).
-- RN-10: un cupo nunca supera su capacidad.
create table public.cupo (
  id_cupo              uuid primary key default gen_random_uuid(),
  id_empresa           uuid not null references public.empresa (id_empresa) on delete restrict,
  fecha_hora_inicio    timestamptz not null,
  fecha_hora_fin       timestamptz not null,
  capacidad            integer not null check (capacidad > 0),
  cupos_ocupados       integer not null default 0,
  fecha_creacion       timestamptz not null default now(),
  fecha_actualizacion  timestamptz not null default now(),
  constraint ck_cupo_rango     check (fecha_hora_fin > fecha_hora_inicio),
  constraint ck_cupo_capacidad check (cupos_ocupados between 0 and capacidad)
);

-- ---------------------------------------------------------------------
-- 2.5 Flujo de la reserva
-- ---------------------------------------------------------------------
-- La dirección del servicio se congela en columnas atómicas (ER §2.2) y
-- id_empresa se conserva junto a id_cupo por congelamiento (ER §4.2).
create table public.reserva (
  id_reserva                    uuid primary key default gen_random_uuid(),
  codigo_reserva                text not null unique,
  id_usuario                    uuid not null references public.usuario (id_usuario) on delete restrict,
  id_empresa                    uuid not null references public.empresa (id_empresa) on delete restrict,
  id_personal                   uuid references public.personal (id_personal) on delete restrict,             -- nulo hasta asignar
  id_responsable                uuid references public.responsable_empresa (id_responsable) on delete restrict, -- nulo hasta asignar/cancelar
  id_categoria                  uuid not null references public.categoria_servicio (id_categoria) on delete restrict,
  id_cupo                       uuid not null references public.cupo (id_cupo) on delete restrict,
  direccion_alias               text,
  direccion_calle               text not null,
  direccion_sector              text not null,
  direccion_ciudad              text not null,
  cantidad_habitaciones         integer check (cantidad_habitaciones > 0),
  notas                         text,
  fecha_hora                    timestamptz not null,
  precio_categoria              numeric(12,2) not null check (precio_categoria >= 0),     -- precio congelado
  subtotal_adicionales          numeric(12,2) not null default 0 check (subtotal_adicionales >= 0),
  subtotal                      numeric(12,2) not null check (subtotal >= 0),
  itbis                         numeric(12,2) not null default 0 check (itbis >= 0),
  precio_total                  numeric(12,2) not null check (precio_total >= 0),
  estado_reserva                public.estado_reserva not null default 'agendada',
  fecha_asignacion              timestamptz,
  fecha_confirmacion_recepcion  timestamptz,
  motivo_cancelacion            text,
  hora_inicio_real              timestamptz,
  hora_fin_real                 timestamptz,
  notas_cierre                  text,
  fecha_creacion                timestamptz not null default now(),
  fecha_actualizacion           timestamptz not null default now(),
  constraint ck_reserva_horas_reales check (hora_fin_real is null or hora_inicio_real is null or hora_fin_real >= hora_inicio_real)
);

create table public.reserva_servicio_adicional (
  id_reserva             uuid not null references public.reserva (id_reserva) on delete cascade,
  id_servicio_adicional  uuid not null references public.servicio_adicional (id_servicio_adicional) on delete restrict,
  precio_congelado       numeric(12,2) not null check (precio_congelado >= 0),
  primary key (id_reserva, id_servicio_adicional)
);

create table public.evidencia_reserva (
  id_evidencia    uuid primary key default gen_random_uuid(),
  id_reserva      uuid not null references public.reserva (id_reserva) on delete restrict,
  archivo_url     text not null,
  fecha_creacion  timestamptz not null default now()
);

-- RESERVA — PAGO 1:1 garantizado por UNIQUE(id_reserva).
-- metodo_pago se congela aunque el método se edite o elimine (ER §4.3).
create table public.pago (
  id_pago                 uuid primary key default gen_random_uuid(),
  id_reserva              uuid not null unique references public.reserva (id_reserva) on delete restrict,
  id_metodo_pago          uuid references public.metodo_pago (id_metodo_pago) on delete set null,
  monto_cobrado           numeric(12,2) not null check (monto_cobrado >= 0),
  metodo_pago             public.metodo_pago_tipo not null,
  referencia_transaccion  text unique,                         -- identificador de orden único (RN-09)
  fecha_transaccion       timestamptz,
  comision_poppins        numeric(12,2) not null default 0 check (comision_poppins >= 0),
  monto_neto              numeric(12,2) not null default 0 check (monto_neto >= 0),
  monto_reembolsado       numeric(12,2) not null default 0 check (monto_reembolsado >= 0),
  estado_liquidacion      public.estado_liquidacion not null default 'por_liquidar',
  fecha_liquidacion       timestamptz,
  estado                  public.estado_pago not null default 'pendiente',
  fecha_creacion          timestamptz not null default now(),
  fecha_actualizacion     timestamptz not null default now(),
  constraint ck_pago_reembolso check (monto_reembolsado <= monto_cobrado)
);

-- La ubicación del personal no se almacena (RS-18); solo hitos y ETA.
create table public.seguimiento (
  id_seguimiento      uuid primary key default gen_random_uuid(),
  id_reserva          uuid not null references public.reserva (id_reserva) on delete restrict,
  id_personal         uuid not null references public.personal (id_personal) on delete restrict,
  evento_seguimiento  public.evento_seguimiento not null,
  eta_minutos         integer check (eta_minutos >= 0),
  fecha_evento        timestamptz not null default now()
);

create table public.incidencia (
  id_incidencia        uuid primary key default gen_random_uuid(),
  id_reserva           uuid not null references public.reserva (id_reserva) on delete restrict,
  id_personal          uuid not null references public.personal (id_personal) on delete restrict,
  tipo_incidencia      public.tipo_incidencia not null,
  descripcion          text,
  estado               public.estado_incidencia not null default 'abierta',
  fecha_resolucion     timestamptz,
  fecha_creacion       timestamptz not null default now(),
  fecha_actualizacion  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2.6 Reputación
-- ---------------------------------------------------------------------
-- 3FN: RESEÑA no guarda id_usuario, id_empresa ni id_personal (ER §4.1).
-- Una reseña por reserva: UNIQUE(id_reserva).
create table public.resena (
  id_resena            uuid primary key default gen_random_uuid(),
  id_reserva           uuid not null unique references public.reserva (id_reserva) on delete restrict,
  calificacion         smallint not null check (calificacion between 1 and 5),
  comentario           text,
  estado_moderacion    public.estado_moderacion_resena not null default 'visible',
  fecha_creacion       timestamptz not null default now(),
  fecha_actualizacion  timestamptz not null default now()
);

create table public.resena_etiqueta (
  id_resena  uuid not null references public.resena (id_resena) on delete cascade,
  etiqueta   public.etiqueta_resena not null,
  primary key (id_resena, etiqueta)
);

-- ---------------------------------------------------------------------
-- 2.7 Comunicación y soporte
-- ---------------------------------------------------------------------
-- Cuatro FK reales y excluyentes: exactamente una llena (ER §1.1).
create table public.notificacion (
  id_notificacion      uuid primary key default gen_random_uuid(),
  id_usuario           uuid references public.usuario (id_usuario) on delete cascade,
  id_responsable       uuid references public.responsable_empresa (id_responsable) on delete cascade,
  id_personal          uuid references public.personal (id_personal) on delete cascade,
  id_administrador     uuid references public.administrador (id_administrador) on delete cascade,
  tipo_evento          public.tipo_evento_notificacion not null,
  leido                boolean not null default false,
  mensaje              text not null,
  estado_envio         text,
  fecha_creacion       timestamptz not null default now(),
  fecha_actualizacion  timestamptz not null default now(),
  constraint ck_notificacion_un_destinatario
    check (num_nonnulls(id_usuario, id_responsable, id_personal, id_administrador) = 1),
  constraint ck_notificacion_estado_envio
    check (estado_envio is null or estado_envio in ('enviado', 'silenciado', 'sin_canal', 'error'))
);

-- id_usuario, id_responsable, id_reserva e id_administrador son opcionales
-- (ER §1.1); id_reserva es nulo en una consulta general.
create table public.ticket_soporte (
  id_ticket            uuid primary key default gen_random_uuid(),
  id_usuario           uuid references public.usuario (id_usuario) on delete restrict,
  id_responsable       uuid references public.responsable_empresa (id_responsable) on delete restrict,
  id_reserva           uuid references public.reserva (id_reserva) on delete restrict,
  id_administrador     uuid references public.administrador (id_administrador) on delete restrict,  -- a quién se asignó
  codigo_ticket        text not null unique,
  tipo                 public.tipo_ticket not null,
  prioridad            public.prioridad_ticket not null,
  sla_vencimiento      timestamptz,
  resolucion           text,
  fecha_resolucion     timestamptz,
  estado_ticket        public.estado_ticket not null default 'abierto',
  fecha_creacion       timestamptz not null default now(),
  fecha_actualizacion  timestamptz not null default now()
);

-- Tres FK reales y excluyentes: cada mensaje tiene un único autor.
create table public.mensaje_ticket (
  id_mensaje        uuid primary key default gen_random_uuid(),
  id_ticket         uuid not null references public.ticket_soporte (id_ticket) on delete cascade,
  id_usuario        uuid references public.usuario (id_usuario) on delete restrict,
  id_responsable    uuid references public.responsable_empresa (id_responsable) on delete restrict,
  id_administrador  uuid references public.administrador (id_administrador) on delete restrict,
  contenido         text not null,
  fecha_creacion    timestamptz not null default now(),
  constraint ck_mensaje_un_autor
    check (num_nonnulls(id_usuario, id_responsable, id_administrador) = 1)
);

-- =====================================================================
-- 3. ÍNDICES
--    PostgreSQL no indexa las FK por sí solo. Las PK y UNIQUE ya tienen
--    índice propio.
-- =====================================================================
create index ix_telefono_usuario_usuario   on public.telefono_usuario (id_usuario);
create index ix_direccion_usuario          on public.direccion (id_usuario);
create index ix_metodo_pago_usuario        on public.metodo_pago (id_usuario);
create index ix_zona_empresa_empresa       on public.zona_empresa (id_empresa);
create index ix_responsable_empresa        on public.responsable_empresa (id_empresa);
create index ix_personal_zona              on public.personal (id_zona_empresa);
create index ix_telefono_personal_personal on public.telefono_personal (id_personal);
create index ix_personal_categoria_cat     on public.personal_categoria (id_categoria);
create index ix_horario_personal_personal  on public.horario_personal (id_personal);
create index ix_verif_empresa_empresa      on public.verificacion_empresa (id_empresa);
create index ix_verif_empresa_admin        on public.verificacion_empresa (id_administrador);
create index ix_doc_verif_empresa          on public.documento_verificacion_empresa (id_verificacion_empresa);
create index ix_verif_personal_personal    on public.verificacion_personal (id_personal);
create index ix_verif_personal_admin       on public.verificacion_personal (id_administrador);
create index ix_doc_verif_personal         on public.documento_verificacion_personal (id_verificacion_personal);
create index ix_bitacora_admin             on public.bitacora_auditoria (id_administrador);
create index ix_bitacora_fecha             on public.bitacora_auditoria (fecha_creacion);
create index ix_servicio_empresa_cat       on public.servicio_empresa (id_categoria);
create index ix_empresa_serv_adic_serv     on public.empresa_servicio_adicional (id_servicio_adicional);
create index ix_cupo_empresa_inicio        on public.cupo (id_empresa, fecha_hora_inicio);
create index ix_reserva_usuario            on public.reserva (id_usuario);
create index ix_reserva_empresa_estado     on public.reserva (id_empresa, estado_reserva);
create index ix_reserva_personal           on public.reserva (id_personal);
create index ix_reserva_responsable        on public.reserva (id_responsable);
create index ix_reserva_categoria          on public.reserva (id_categoria);
create index ix_reserva_cupo               on public.reserva (id_cupo);
create index ix_reserva_fecha_hora         on public.reserva (fecha_hora);
create index ix_reserva_serv_adic_serv     on public.reserva_servicio_adicional (id_servicio_adicional);
create index ix_evidencia_reserva          on public.evidencia_reserva (id_reserva);
create index ix_pago_metodo                on public.pago (id_metodo_pago);
create index ix_pago_estado                on public.pago (estado);
create index ix_seguimiento_reserva        on public.seguimiento (id_reserva, fecha_evento);
create index ix_seguimiento_personal       on public.seguimiento (id_personal);
create index ix_incidencia_reserva         on public.incidencia (id_reserva);
create index ix_incidencia_personal        on public.incidencia (id_personal);
create index ix_notif_usuario              on public.notificacion (id_usuario)       where id_usuario       is not null;
create index ix_notif_responsable          on public.notificacion (id_responsable)   where id_responsable   is not null;
create index ix_notif_personal             on public.notificacion (id_personal)      where id_personal      is not null;
create index ix_notif_administrador        on public.notificacion (id_administrador) where id_administrador is not null;
create index ix_ticket_usuario             on public.ticket_soporte (id_usuario);
create index ix_ticket_responsable         on public.ticket_soporte (id_responsable);
create index ix_ticket_reserva             on public.ticket_soporte (id_reserva);
create index ix_ticket_administrador       on public.ticket_soporte (id_administrador);
create index ix_mensaje_ticket             on public.mensaje_ticket (id_ticket, fecha_creacion);
create index ix_mensaje_usuario            on public.mensaje_ticket (id_usuario);
create index ix_mensaje_responsable        on public.mensaje_ticket (id_responsable);
create index ix_mensaje_administrador      on public.mensaje_ticket (id_administrador);

-- Un solo registro principal / predeterminado por dueño
create unique index uq_direccion_principal        on public.direccion (id_usuario)          where es_principal;
create unique index uq_telefono_usuario_principal on public.telefono_usuario (id_usuario)   where es_principal;
create unique index uq_telefono_personal_principal on public.telefono_personal (id_personal) where es_principal;
create unique index uq_metodo_pago_predeterminado on public.metodo_pago (id_usuario)        where es_predeterminado;

-- =====================================================================
-- 4. FUNCIONES Y TRIGGERS
-- =====================================================================

-- 4.1 fecha_actualizacion automática
create or replace function public.fn_set_fecha_actualizacion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.fecha_actualizacion := now();
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'usuario', 'telefono_usuario', 'direccion', 'metodo_pago', 'preferencia_notificacion',
    'empresa', 'responsable_empresa', 'personal', 'telefono_personal', 'categoria_servicio',
    'administrador', 'cupo', 'reserva', 'pago', 'incidencia', 'resena',
    'notificacion', 'ticket_soporte'
  ]
  loop
    execute format(
      'create trigger trg_%1$s_fecha_actualizacion
         before update on public.%1$I
         for each row execute function public.fn_set_fecha_actualizacion()', t);
  end loop;
end
$$;

-- 4.2 Integridad de la reserva (RS-13)
--   · El cupo debe pertenecer a la empresa de la reserva.
--   · El personal asignado debe estar VERIFICADO (RN-04) y trabajar para
--     esa empresa (vía su zona de cobertura).
--   · El operador que asigna o cancela debe pertenecer a esa empresa.
--   · Solo pasa a CONFIRMADA con un pago APROBADO (RN-05).
create or replace function public.fn_validar_reserva()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_empresa_cupo      uuid;
  v_empresa_personal  uuid;
  v_estado_personal   public.estado_verificacion;
  v_empresa_resp      uuid;
begin
  if tg_op = 'INSERT' or new.id_cupo is distinct from old.id_cupo then
    select c.id_empresa into v_empresa_cupo
      from public.cupo c where c.id_cupo = new.id_cupo;
    if v_empresa_cupo is distinct from new.id_empresa then
      raise exception 'El cupo % no pertenece a la empresa de la reserva', new.id_cupo
        using errcode = 'check_violation';
    end if;
  end if;

  if new.id_personal is not null
     and (tg_op = 'INSERT' or new.id_personal is distinct from old.id_personal) then
    select z.id_empresa, p.estado_verificacion
      into v_empresa_personal, v_estado_personal
      from public.personal p
      join public.zona_empresa z on z.id_zona_empresa = p.id_zona_empresa
     where p.id_personal = new.id_personal;

    if v_empresa_personal is distinct from new.id_empresa then
      raise exception 'El personal % no pertenece a la empresa de la reserva', new.id_personal
        using errcode = 'check_violation';
    end if;
    if v_estado_personal is distinct from 'aprobada' then
      raise exception 'Solo el personal verificado puede asignarse (RN-04)'
        using errcode = 'check_violation';
    end if;
  end if;

  if new.id_responsable is not null
     and (tg_op = 'INSERT' or new.id_responsable is distinct from old.id_responsable) then
    select r.id_empresa into v_empresa_resp
      from public.responsable_empresa r where r.id_responsable = new.id_responsable;
    if v_empresa_resp is distinct from new.id_empresa then
      raise exception 'El responsable % no pertenece a la empresa de la reserva', new.id_responsable
        using errcode = 'check_violation';
    end if;
  end if;

  if new.estado_reserva = 'confirmada'
     and (tg_op = 'INSERT' or old.estado_reserva is distinct from 'confirmada') then
    if not exists (
      select 1 from public.pago pg
       where pg.id_reserva = new.id_reserva and pg.estado = 'aprobado'
    ) then
      raise exception 'La reserva solo se confirma con un pago aprobado (RN-05)'
        using errcode = 'check_violation';
    end if;
  end if;

  return new;
end;
$$;

create trigger trg_reserva_validar
  before insert or update on public.reserva
  for each row execute function public.fn_validar_reserva();

-- 4.3 Una reseña solo se crea sobre una reserva COMPLETADA (RN-02)
create or replace function public.fn_validar_resena()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.reserva r
     where r.id_reserva = new.id_reserva and r.estado_reserva = 'completada'
  ) then
    raise exception 'Solo se puede reseñar una reserva completada (RN-02)'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger trg_resena_validar
  before insert or update of id_reserva on public.resena
  for each row execute function public.fn_validar_resena();

-- 4.4 Reputación de la empresa (ER §4.3): se recalcula cada vez que una
--     reseña se publica, se oculta o se modera. Cuenta solo las visibles.
create or replace function public.fn_recalcular_reputacion()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_reserva  uuid;
  v_empresa  uuid;
begin
  v_reserva := coalesce(new.id_reserva, old.id_reserva);
  select r.id_empresa into v_empresa from public.reserva r where r.id_reserva = v_reserva;

  update public.empresa e
     set calificacion_promedio = coalesce(s.promedio, 0),
         total_resenas         = coalesce(s.total, 0)
    from (
      select round(avg(rs.calificacion)::numeric, 2) as promedio, count(*)::int as total
        from public.resena rs
        join public.reserva r on r.id_reserva = rs.id_reserva
       where r.id_empresa = v_empresa
         and rs.estado_moderacion = 'visible'
    ) s
   where e.id_empresa = v_empresa;

  return null;
end;
$$;

create trigger trg_resena_reputacion
  after insert or delete or update of calificacion, estado_moderacion on public.resena
  for each row execute function public.fn_recalcular_reputacion();

revoke all on function public.fn_set_fecha_actualizacion() from public;
revoke all on function public.fn_validar_reserva()         from public;
revoke all on function public.fn_validar_resena()          from public;
revoke all on function public.fn_recalcular_reputacion()   from public;

-- =====================================================================
-- 5. SEGURIDAD: RLS Y PRIVILEGIOS (RS-24, RS-21)
--    · RLS habilitado en las 34 tablas.
--    · Roles anon y authenticated: sin privilegios y sin políticas, así
--      que todo les queda denegado (segunda barrera; la base solo se
--      consulta desde el backend).
--    · Rol poppins_api: una política por tabla que le da acceso. No tiene
--      permisos de administración ni de cambio de esquema.
--    · bitacora_auditoria: solo SELECT e INSERT para poppins_api.
-- =====================================================================

-- Cerrar el esquema a los roles expuestos por la Data API
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

grant usage on schema public to poppins_api;

do $$
declare
  t text;
begin
  foreach t in array array[
    -- Cuentas de usuario
    'usuario', 'telefono_usuario', 'direccion', 'metodo_pago', 'preferencia_notificacion',
    -- Empresa y equipo
    'empresa', 'zona_empresa', 'responsable_empresa', 'personal', 'telefono_personal',
    'personal_categoria', 'horario_personal',
    -- Administración y verificación (bitácora se trata aparte)
    'administrador', 'verificacion_empresa', 'documento_verificacion_empresa',
    'verificacion_personal', 'documento_verificacion_personal',
    -- Catálogos y disponibilidad
    'categoria_servicio', 'servicio_adicional', 'servicio_empresa',
    'empresa_servicio_adicional', 'cupo',
    -- Flujo de la reserva
    'reserva', 'reserva_servicio_adicional', 'evidencia_reserva', 'pago',
    'seguimiento', 'incidencia',
    -- Reputación
    'resena', 'resena_etiqueta',
    -- Comunicación y soporte
    'notificacion', 'ticket_soporte', 'mensaje_ticket'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('grant select, insert, update, delete on public.%I to poppins_api', t);
    execute format(
      'create policy %I on public.%I as permissive for all to poppins_api using (true) with check (true)',
      'api_acceso_' || t, t);
  end loop;
end
$$;

-- Bitácora: solo inserción (RS-21)
alter table public.bitacora_auditoria enable row level security;
grant select, insert on public.bitacora_auditoria to poppins_api;
create policy api_bitacora_lectura   on public.bitacora_auditoria for select to poppins_api using (true);
create policy api_bitacora_insercion on public.bitacora_auditoria for insert to poppins_api with check (true);

-- =====================================================================
-- 6. COMENTARIOS DE DOCUMENTACIÓN
-- =====================================================================
comment on schema public is 'Poppins · modelo 3FN de 34 tablas (Diagrama ER v2.1, nov-2026)';
comment on column public.usuario.documento_identidad        is 'Cifrado AES-256-GCM por la API (RS-15)';
comment on column public.personal.documento_identidad       is 'Cifrado AES-256-GCM por la API (RS-15)';
comment on column public.metodo_pago.token_pasarela         is 'Cifrado AES-256-GCM por la API (RS-15). Token de la bóveda de la pasarela; nunca el número de tarjeta';
comment on column public.metodo_pago.ultimos_digitos        is 'Cifrado AES-256-GCM por la API (RS-15)';
comment on column public.documento_verificacion_empresa.archivo_url  is 'Cifrado (RS-15). Ruta en almacenamiento privado; se sirve con URL firmada de 5 min (RS-16)';
comment on column public.documento_verificacion_personal.archivo_url is 'Cifrado (RS-15). Ruta en almacenamiento privado; se sirve con URL firmada de 5 min (RS-16)';
comment on column public.empresa.calificacion_promedio      is 'Derivado: lo mantiene trg_resena_reputacion (ER §4.3)';
comment on column public.empresa.total_resenas              is 'Derivado: lo mantiene trg_resena_reputacion (ER §4.3)';
comment on column public.cupo.cupos_ocupados                is 'Contador para el bloqueo atómico del cupo (ER §4.3, RN-10)';
comment on column public.pago.metodo_pago                   is 'Tipo de método congelado al cobrar (ER §4.3)';
comment on column public.horario_personal.dia               is 'Día de la semana: 1 = lunes … 7 = domingo';
comment on table  public.bitacora_auditoria                 is 'Solo inserción: poppins_api no tiene UPDATE ni DELETE (RS-21)';

commit;
