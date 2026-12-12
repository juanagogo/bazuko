# Viajeros en los andenes del Metro

Durante el trayecto entre Calle 72 y Calle 26, por la ventanilla del tren se ven siete personas en cada estación. Entre ellas hay una pareja conversando, viajeros que esperan sentados o revisan el teléfono y dos caminantes con equipaje. El reparto, el vestuario y la perspectiva cambian según el sentido del viaje.

## Integración

`crearAndenMetro(game, direction)` devuelve un grupo temporal en coordenadas de Bogotá. El controlador del viaje lo incorpora a la escena al abrir la ventanilla y llama a `dispose()` al terminar o saltar la toma. La promesa `ready` permite esperar a que los personajes estén montados al capturar fotogramas.

La posición de la cámara se obtiene de `rideFrame`. El reloj de la toma gobierna las zancadas y el movimiento de las miradas. Solo se animan las personas que pasan frente al marco. El corte entre estaciones ocurre durante el fundido. Los viajeros permanecen entre la banda de seguridad y los soportes de la cubierta. Las dos bancas tienen la misma altura y profundidad que las del Portal para conservar la postura sentada.

La escena aprovecha las piezas y animaciones precargadas del distrito. Cada viajero tiene su propio esqueleto y sus tintes. La mochila, el maletín, el bolso y el teléfono usan los accesorios del juego. Los viajeros quedan fuera del tráfico, las colisiones, las conversaciones y el guardado. Si faltan los modelos del distrito, el andén conserva su mobiliario y sus señales. El montaje interrumpido también libera los cuerpos que terminen de prepararse después de cerrar la ventanilla.

## Comprobación en PC

Ejecutar `node --test --test-concurrency=1 tests/anden-metro.test.js` con los recursos locales del juego. La prueba recorre los dos sentidos a 30 muestras por segundo. Comprueba el espacio libre junto a los accesos, el calzado, los apoyos, la animación de los caminantes, la separación respecto a los peatones de la calle y la liberación de la escena. El límite de 35 llamadas se estima contando las mallas visibles y las pasadas dobles de materiales transparentes. Los FPS se deben comprobar en el navegador.

| Hora de la toma | Calle 72 hacia Calle 26 | Calle 26 hacia Calle 72 |
| --- | --- | --- |
| 0,70 s | Placa de Calle 72 | Espera en Calle 26 |
| 1,03–1,42 s | Banca y maletín | Banca y bolsa de mercado |
| 1,91–2,10 s | Conversación | Salida de Calle 26 |
| 3,13–3,34 s | Salida de Calle 26 | Conversación |
| 4,05–4,89 s | Bolsa de mercado, banca y placa de Calle 26 | Banca y placa de Calle 72 |

Al comparar día y noche, revisar que se lean los rótulos, que los pies apoyen en la losa y que las gotas exteriores permitan distinguir las personas y el paisaje. Verificar también que al pulsar Escape se recupere la vista de la partida.
