# Llegar en carro al taller o seguir a pie

Marca una tienda, una estación o cualquier punto del mapa. Si estás al volante, el GPS te lleva a una calle cercana y muestra cuánto falta caminar. Al bajarte calcula de nuevo desde la puerta por la que saliste. La llegada se confirma a pie, en el mismo lugar en que puedes usar el servicio.

Si sales de la red vial o subes al tablero reservado al B12, el marcador sigue en el mapa. El GPS recupera la guía al volver a una calle o al bajarte del carro. El conductor puede apartarse de la ruta. La navegación no impone reglas de circulación.

## Entrar al taller con el carro

Con el carro averiado, abre **M**, elige **Gasolinera** en el mapa y vuelve al volante. El radar anticipa el giro. Reduce la velocidad y frena bajo el techo rojo. La llegada se confirma a bordo. El tablero de [reparación](choques-peleas-peatones.md) permite elegir el pago cuando el carro está quieto.

Por el norte se entra entre las dos islas de surtidores, en X 154. Por el oriente se pasa entre la tienda y las columnas, en Z 109, y se gira a la derecha. Si un carro estacionado impide el paso, el GPS busca el otro acceso. Si se bloquean los dos, mantiene el destino y vuelve a calcular cuando se libera el paso.

`WorkshopNavigation.js` reserva estas maniobras para la **Gasolinera** del mapa. Una marca libre en el lote conserva la bajada junto al andén. Quien ya va a pie sigue viendo el camino peatonal.

## Cómo se elige la bajada

`DrivingNavigation.js` usa la calzada de Bogotá y da preferencia al sentido de los carriles de tráfico. Incluye calles donde no circula la flota y los dos costados de tráfico mixto del Portal del Centro. Los separadores, la isla de pasajeros, el patio del B12 y el viaducto exclusivo quedan fuera. En los cruces bajo el tablero se comprueban la altura útil y la cota de la calle.

La búsqueda compara el coste de conducir con el de caminar desde una bajada junto al borde de la vía. Evita detener el carro en la boca de un cruce o sobre una cebra. Busca una entrada de frente que deje las ruedas en la calle, las dos puertas libres y el carro paralelo al sardinel. Calcula cuánto anticipar el giro según el ancho, la distancia entre ejes y el límite del volante a 3 m/s. Es una guía para llegar despacio. No reserva un puesto ni predice el tráfico al llegar.

`ParkedNavigation.js` comprueba la huella que barre el carro a lo largo del recorrido contra las cajas giradas de los estacionados. Cuenta los que tienen conductor y los que están fuera de cámara. Excluye al jugador, a los dados de baja y al tráfico, incluso cuando se detiene ante un semáforo. Cada cierre se registra aparte de la red vial. Si se retira el vehículo que cortaba la única salida, el GPS puede recuperar la guía sin que el jugador se mueva.

La distancia a pie desde la bajada es una estimación. Al usar **Y**, la puerta real y el ángulo de parqueo pueden cambiarla. `WalkingDeparture.js` revisa los primeros metros y, si la línea atraviesa el carro, compara pasar por el capó o por el baúl con la misma geometría del abordaje. Después enlaza con la ruta peatonal al destino original.

## Integración

`GpsNavigation.setVehicleSource(district, currentCar, parkedCars)` recibe el distrito, una función que devuelve el carro actual o `null` y una función opcional que devuelve los carros del juego sin filtrar.

```js
this.gps.setVehicleSource?.(district, () => this.carjack?.car ?? null, () => this.cars ?? []);
```

La red se prepara al marcar un destino en carro o al tomar el volante con un destino activo. Se reutiliza entre trayectos con las mismas dimensiones y distancia entre ejes. Las cajas de estacionados solo guardan geometría. Una referencia débil permite reconocer el cambio de carro aun entre modelos idénticos.

- `waypoint`, `serialize()` y la comprobación de llegada conservan el destino final. La bajada es provisional.
- Con `driving` activo, `route`, `remainingRoute()`, `remainingDistance()` y `lookAhead()` se refieren al recorrido hasta `dropOff`. El enlace está en `walkingRoute` y `walkingDistance` lo mide en metros. Para el taller, `toWorkshop` indica que se conduce hasta el destino. En ese caso `dropOff` queda en `null` y el recorrido peatonal queda vacío.
- Sin ruta en carro, `route` y `walkingRoute` están vacías. `dropOff`, `remainingDistance()` y `lookAhead()` devuelven `null`.
- `findPath()` y `routeLengthTo()` siguen consultando rutas a pie. Sirven para comparar destinos sin reemplazar el trayecto activo.
- Al seguir la ruta solo se actualiza el avance. Una vez por segundo, si hay guía en carro, se compara la ocupación con la del último plan. Un cambio lejos del trayecto no obliga a recalcular. La desviación de más de 6 m se recalcula como máximo una vez por segundo. Cambiar de modo o de vehículo aplica de inmediato el trazado correspondiente.
- La búsqueda examina hasta 24 maniobras de bajada y comprueba hasta cuatro enlaces a pie, incluidos los accesos concretos de mostradores y lectores.

Para probar el paso entre ambos modos, conduce el sedán popular desde la Carrera 10 en X 130, Z 104 y marca **Tienda La Esquinita**. Con el sardinel despejado, la bajada queda en X 108, Z 74 sobre la Calle 9. Si se estaciona otro sedán en X 108, Z 75,5, la sugerencia pasa a X 114, Z 74. En ambos casos el destino sigue frente al mostrador, en X 108, Z 72,45.

Pruebas dirigidas en PC con `node --experimental-test-module-mocks --test --test-concurrency=1 tests/gps-driving.test.js tests/gps-navigation.test.js`.
