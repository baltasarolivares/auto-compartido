# Auto Compartido

App familiar para repartir la bencina de los autos compartidos (Maxus T60 y Subaru XV) entre Balta, Cande, Cleme y Magi, según los kilómetros que maneja cada uno.

## Cómo funciona

- Entras, eliges tu nombre, eliges el auto y luego **Iniciar manejada** o **Cargar bencina**.
- Al iniciar, anotas el odómetro: check si calza con el último registro, cruz si no calza (igual te deja partir).
- Si hay una manejada en curso, nadie más puede partir en ese auto. La app pregunta "¿Eres Cande?":
  - **Sí**: seguir manejando, terminar la manejada o cargar bencina.
  - **No**: cerrar la manejada de Cande y comenzar la tuya con el mismo kilometraje. Los km de Cande quedan **por confirmar** (probable: Cande).
- Cada boleta con estanque lleno reparte su monto según los km de cada uno desde la boleta anterior. Cargar en plena manejada la corta en dos.
- Los km por confirmar se confirman en el historial ("¿Quién manejó?"). Si nadie los confirma en 30 días, se reparten entre los cuatro.
- En cada auto, el mes en curso se ve en detalle. Los meses anteriores quedan resumidos en una tarjeta (km, manejadas, boletas y uso de cada uno) que se abre con **Ver detalle**. Lo que tiene km por confirmar sigue a la vista aunque sea de un mes anterior.
- La pestaña **Uso** muestra cuánto se usó cada auto por mes, año o todo: km, manejadas, bencina, promedios (km por día, por manejada y por mes), quién lo usó (al tocar un nombre se ven solo sus números) y un gráfico por mes, o por año cuando hay más de 12 meses.
- Al elegir tu nombre, **Cómo vas** muestra tus km del mes, tus km desde tu último pago, tu saldo y los km que todavía no tienen precio (se cobran con la próxima boleta de estanque lleno). **Ver todo mi uso** abre la pestaña Uso con lo tuyo.
- La ruedita de arriba muestra el historial mensual guardado en Supabase y lo descarga como tabla, por mes o completo: quién manejó, km, fecha, monto y monto por km, con las cargas de bencina entre medio y el corte de cada mes por persona.

## Estructura

- `public/`: la app (HTML, CSS y módulos de JavaScript, sin compilación).
  - `js/app.js`: pantallas y acciones.
  - `js/historial.js`, `js/reglas.js`, `js/cuentas.js`: lógica (historial, mensajes del odómetro, transferencias).
  - `js/uso.js`: cálculos de la pestaña Uso, de Cómo vas y de los meses resumidos.
  - `js/exportar.js`, `js/xlsx.js`: descarga del historial mensual como tabla (.xlsx).
  - `js/config.js`: URL y llave publicable de Supabase.
- `supabase/migrations/`: el esquema aplicado en el proyecto de Supabase "Auto Compartido" (`fpougkrqnadnxkrpimli`).
- `tests/`: pruebas de lógica (`npm test`), prueba real de la API, escenario de muestra y capturas en celular.

## Base de datos (Supabase)

- Tablas: `miembros`, `autos`, `registros` (inicio y término de manejadas), `cargas`, `asignaciones_vacio` (km confirmados), `pagos`, `configuracion`.
- Toda la lógica de reparto vive en vistas (`v_segmentos`, `v_vacios`, `v_ciclos`, `v_km_ciclo`, `v_saldos`, ...).
- `app_estado(p_limite)` entrega todo lo que la app necesita en una sola llamada.
- `cerrar_y_comenzar(...)` cierra la manejada abierta de otra persona y comienza la propia.
- `v_historial_mensual` y `v_corte_mensual`: el historial de cada mes y su corte por persona.
- `v_uso_mensual`: km, plata, boletas y manejadas por mes, auto y persona (la usa la pestaña Uso). `app_estado` también entrega los km de cada uno desde su último pago.
- `app_mes(p_auto_id, p_mes)`: el detalle de un mes de un auto, para abrirlo desde su tarjeta resumida.
- Un trigger impide iniciar si hay una manejada en curso y rechaza kilometrajes menores al último registro.
- Acceso abierto sin clave (decisión de la familia): cualquiera con el link puede ver y registrar.

## Publicar en Vercel

Desde esta carpeta, con la CLI de Vercel conectada a tu cuenta:

```
npx vercel deploy --prod
```

La primera vez crea el proyecto. `vercel.json` indica que se publica la carpeta `public/`.

## Probar en local

```
cd public && python3 -m http.server 8000
npm test
```
