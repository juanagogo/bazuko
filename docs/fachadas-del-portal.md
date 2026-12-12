# La primera cuadra tras las rejas del Portal

En el costado oriental, una torre de ladrillo tiene las escaleras en un cuerpo saliente y balcones entre las alas. Hacia el occidente, la torre de oficinas lleva parasoles, ventanales corridos y un núcleo en tierra cocida. Las casas con taller conservan locales bajos con visera y cierre metálico. Desde la plataforma se alcanzan a ver los tanques de agua.

## Cómo se ubican

`Bogota._buildBorder` genera doce manzanas alrededor del Portal. Otras cuatro llegan desde las calles del centro. `BarrioPortal.js` selecciona estas dieciséis huellas dentro de la reserva exterior. Las fachadas siguen las dimensiones de cada lote. Las dos esquinas donde se cruzaban los edificios usan el mismo recorte de predios que las calles de fondo.

`CityBackdrop.js` calcula el suelo, las sombras de las manzanas y la arboleda con las huellas originales. Al preparar las instancias del sector sustituye cada volumen por sus alas, balcones y remates. Los cuartos de máquinas y los depósitos de agua respetan la altura disponible. Todo sigue al fondo de la escena, sin colisiones adicionales ni cambios a la estación, al seto o a la reja.

## Materiales y coste

La fachada usa las coordenadas locales en metros y los cuatro valores de `instanceFrontage`. El primer valor distingue vivienda, oficina, balcón, escalera, moldura, baranda, tanque y jardinera. Los otros tres indican pisos, vanos y acabado para los cuerpos principales. Los perfiles llevan indicadores de orientación y material. Los vanos combinan los marcos, jambas, cortinas y persianas con la luz del cielo. El detalle fino se atenúa según el tamaño del píxel. La ocupación de las habitaciones se mantiene entre cuadros, aunque cambien la hora y la lluvia.

Se reutilizan la caja abierta de diez triángulos, el material y los sectores existentes. La cara abierta de los aleros mira hacia el muro para que desde abajo se vea el intradós. Cada predio asigna sus piezas a un mismo sector, cuyos límites incluyen los salientes. Así una baranda próxima a la frontera evita activar el sector vecino. La geometría y los atributos se crean al construir el distrito.

En las catorce vistas comparadas a 1440 × 900 con calidad Alta, las llamadas de dibujo, los programas de GPU y las texturas conservaron sus cantidades. Las 296 instancias adicionales sumaron 2960 triángulos en diez vistas y 5920 en las cuatro con doble pasada. Estos contadores describen el trabajo de dibujo. El tiempo por cuadro se mide aparte.

## Verificación en PC

```sh
node --test --test-concurrency=1 tests/portal-fachadas.test.js tests/fondo-ciudad.test.js tests/perfil-ciudad-fondo.test.js
```

Para comparar en escritorio, usar campo vertical de 55 grados y conservar la misma cámara, hora y clima entre capturas.

| Toma | Cámara XYZ | Objetivo XYZ | Hora y clima |
| --- | --- | --- | --- |
| Balcones | 82, 1.65, −18 | 113, 6.4, −26 | 10.7 soleado y 19 con llovizna |
| Reja oriental | 88, 1.7, −29 | 120, 4.1, −29 | 12 soleado |
| Oficinas | 64, 1.7, −31 | 37, 5.8, −31 | 10 soleado |
| Salida occidental | 61, 1.65, −3 | 40, 4.8, −27 | 11 soleado |
| Patio norte | 82, 2, −55 | 84, 7, −98 | 15 soleado |

Comprobar además en movimiento que los remates descansan sobre las cubiertas, que se conservan las vistas entre edificios y que la geometría queda detrás de los elementos jugables tanto a pie como en isométrica.
