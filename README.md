# Las Crujichamas · ventas, inventario y ganancias

> **Modo demostración.** Los datos se guardan solo en el navegador del equipo donde se usa (localStorage).
> No hay nube ni sincronización entre tablet, celular y computadora. Descarga respaldos desde **Ajustes → Datos**.

## Ejecutar
Requiere Node.js 20.19 o superior.

```bash
npm install
npm run dev       # abre la dirección "Local"; desde la tablet, la dirección "Network" (misma Wi-Fi)
npm test          # pruebas de las reglas del negocio
npm run build     # versión para publicar (carpeta dist)
npm run preview   # sirve esa versión
```

PIN de ejemplo: Administradora `1234`, Vendedora `1111`, Consulta `2222`. **Cámbialos en Ajustes.**

Cada dirección guarda sus propios datos: `localhost`, la IP de la red y un sitio publicado no comparten información. Usa siempre la misma.

## Primeros pasos con datos reales
1. **Ajustes → Datos → Empezar de cero con mis datos** (escribe `BORRAR`). Se conservan usuarios, logo y categorías.
2. **Logo:** ya está el que enviaste (`public/img/logo.png`). Para cambiarlo: Ajustes → Negocio → Logo.
3. **QR:** Ajustes → Pago móvil → Código QR, completa banco, teléfono, cédula/RIF y titular, y pulsa **Guardar cambios**.
4. **Tasa:** Ajustes → Tasa del día → Nueva tasa → **Actualizar tasa**. Cada venta y compra conserva la suya.
5. **Ingredientes:** Inventario → **+ Artículo**. Agrega las equivalencias (bolsa = gramos, lata = gramos escurridos, paquete = unidades).
6. **Existencias:** Compras → **+ Compra** (lo recomendado) o existencia inicial al crear el artículo.
7. **Preparaciones:** Recetas → **+ Receta**, y luego **Preparar** para producirlas.
8. **Extras y productos:** Productos → pestaña Extras, y después **+ Producto** (ingredientes, empaques, precio, foto y extras permitidos). Un producto listo para vender lleva un solo componente.
9. **Caja:** ábrela antes de recibir efectivo.

## Pedido desde la carta
El cliente elige en la **Carta** y paga ahí mismo:
- **Pago móvil:** ve el QR, escribe los 4 dígitos de la referencia y envía. En **Pedidos**, verifica en el banco, pulsa **Llegó** y luego **Preparar**.
- **Efectivo o punto:** envía el pedido y paga en el puesto. En **Pedidos**, pulsa **Cobrar** y luego **Preparar**.

Funciona en el **mismo equipo** (le prestas la tablet al cliente). Un pedido hecho desde el teléfono del cliente no te llegaría: para eso falta conectar la base de datos.

## Datos de ejemplo que debes sustituir
Todos los costos, cantidades por vaso, rendimientos, precios, existencias y mínimos; la tasa (Bs 50); los datos de pago móvil; la compra y el gasto de ejemplo; los usuarios y PIN. El paso 1 borra casi todo de una vez.

Las fotos de los Crujivasos son las que enviaste y las asigné a ojo: revisa que cada una corresponda. La de "pepitona" es de relleno. Platani-loco, Dori-loco y el refresco no tienen foto.

## Reglas
- **Inventario:** al confirmar un pedido se reserva. Se descuenta una sola vez, al quedar pagado y verificado o al empezar a prepararlo.
- Las preparaciones descuentan sus ingredientes al producirse; al vender solo se descuenta la preparación.
- **Pago móvil:** queda pendiente hasta que alguien autorizado lo verifique. Si se rechaza antes de preparar, se libera la reserva.
- **Cancelar:** antes de preparar, todo vuelve al inventario. Ya preparado, eliges entre pérdida o devolución. Los pagos quedan marcados como devueltos (el dinero se devuelve a mano).
- **Venta confirmada:** pagada por completo, verificada y no cancelada. Una venta cuenta en la fecha en que se cubrió el pago.
- **Ganancia estimada** = ventas − costo de lo vendido − gastos operativos − mermas, pérdidas y ajustes de conteo. Las compras de inventario se muestran aparte y no se restan.
- **Costo:** promedio ponderado.
- **Redondeo:** dinero a 2 decimales (mitad hacia arriba), cantidades a 3. El total en Bs se calcula sobre el total en $ del pedido. Los precios se fijan en $.
- Cancelar un pedido lo saca de los reportes del período en que se vendió.

## Estado
**Hecho:** inicio, compras y gastos, inventario con movimientos, recetas y producción, productos y extras, carta, pedidos, pago móvil, efectivo, punto y pago mixto, caja, reportes con CSV e impresión/PDF, ajustes, usuarios y roles, respaldo.

**Pendiente o limitado:**
- **Supabase:** no está conectado.
- **Seguridad:** los PIN separan funciones, pero **no son seguridad real**: quien tenga acceso al navegador puede leer o cambiar los datos.
- **Sin internet:** la app guarda una copia de sus archivos al usarla (solo con `build`, por `https` o `localhost`). No se probó sin conexión y no sincroniza nada.
- **Instalar como app (PWA):** tiene manifiesto, pero requiere publicarla con `https`. No se probó la instalación.
- Los "permisos de reportes" son por rol, no reporte por reporte.
- Las unidades base son gramos, mililitros y unidades; las demás se definen como presentaciones de cada artículo.
- No se probó en una tablet física.

## Conectar Supabase (siguiente etapa)
1. Crea un proyecto en supabase.com y ejecuta [supabase/schema.sql](supabase/schema.sql) en el SQL Editor (no se ha probado).
2. Crea los usuarios en Authentication y su fila en `profiles` con el rol.
3. Falta programar: funciones SQL transaccionales para pedidos, pagos, producción y caja; reemplazar `src/store.ts` por consultas a Supabase; inicio de sesión con Supabase Auth; y fotos en Storage.
4. En el frontend solo van la URL y la clave pública (`anon`), en `.env.local`. **Nunca** la clave `service_role`.

## Decisiones técnicas
- React, TypeScript y Vite; gráficos con Recharts, iconos con Lucide.
- Componentes propios con CSS en vez de una librería de interfaz: botones grandes y la identidad de la marca sin pelear con estilos ajenos.
- Reglas del negocio en `src/domain` (sin React), para probarlas y reutilizarlas al conectar la base de datos.
