# Doña Rosa en La Esquinita

La tendera lleva las cuentas en una libreta. Cuando alguien se acerca por el frente, deja el lápiz y levanta la mirada. Con **E** abre la tienda y atiende al cliente. Al pulsar **Comprar**, Doña Rosa toma el paquete por los dos lados y lo acerca al borde del mostrador. **Esc** devuelve la vista al jugador.

El nombre viene del texto de la tienda. La escena conserva el sonido habitual de compra. El saludo y la respuesta se comunican con la mirada, la expresión y las manos.

## Cómo se integra

- `Shop` mantiene el mismo punto del GPS y la misma caja de colisión. La tendera forma parte de la caseta y queda fuera de la lista de peatones.
- `Menu.counter` identifica el mostrador activo. Su animación usa el tiempo de render mientras la simulación está en pausa. La entrega se dispara después de cobrar y añadir la compra al inventario. Varias compras seguidas comparten el movimiento sin interrumpir la entrega.
- `Tendera` usa las prendas femeninas que el distrito ya precargó. Da preferencia a una mujer mayor con el pelo recogido. El esqueleto, los materiales y los gestos son propios. Una partida sin vecinas cargadas conserva una tendera procedural.
- `manosTendera` calcula las poses de los dedos al vestir a Doña Rosa y ajusta los codos al alcance de cada brazo. La libreta queda a la derecha de la tendera y la pesa junto a la nevera.
- `shopModel` registra dónde colocó cada producto para que `surtidoEsquinita` añada etiquetas, tapas y precios sobre los envases. El detalle de cerca usa una malla y un atlas de 768 × 512.

## Comprobación en PC

Con la cámara a menos de siete metros entra el modelo completo. Se mantiene hasta los nueve metros para evitar cambios repetidos de detalle. Desde ahí hasta los 28 metros se anima el modelo ligero como máximo ocho veces por segundo. Al alejarse más o pasar por detrás de la caseta, la rama de Doña Rosa se retira de la escena.

Para comprobar la compra, el contacto de las dos manos, la escritura, el azar, la cámara y la caseta desde la raíz del proyecto se puede ejecutar

```sh
node --test --test-concurrency=1 tests/tendera.test.js tests/camera-counter.test.js tests/quiosco.test.js tests/tiendas.test.js
```

En el navegador, probar una compra de día y otra de noche. Verificar que la lista deja visibles las manos, que el saldo cambia una vez por compra y que cerrar la ventana conserva la orientación anterior. En una chaza deben mantenerse sus precios, su fiado y su cámara habitual.
