# Vagabundo

Juego de supervivencia urbana en 3D para el navegador, ambientado en un barrio inspirado en el centro de Bogotá, Santa Inés y El Cartucho. Explora las calles, recoge y vende materiales, consigue comida y agua y mejora tu cambuche.

**PC es la única plataforma objetivo.** Diseñamos el juego para navegadores de escritorio en computadores de mesa y portátiles, con teclado y ratón. En ese entorno probamos los controles, los gráficos, la interfaz y el rendimiento.

Este proyecto es un fork de [juanagogo/bazuko](https://github.com/juanagogo/bazuko), con mejoras de cámara, visibilidad, circulación y equilibrio de supervivencia.

![Cruce nocturno en tercera persona con gasolinera, edificios altos, carros y viaducto](docs/images/ciudad-nocturna-tercera-persona.webp)

## Características

- Cuando una rueda pisa un [charco junto al andén](docs/choques-peleas-peatones.md#salpicaduras-en-la-candelaria), el agua puede alcanzarte a ti o a un vecino. Busca un [techo para escampar](docs/clima.md#dónde-escampar) y deja que la ropa se seque.
- Entra al carro con `Y` y cambia a la cabina con `V`. Las gotas y las plumillas siguen la lluvia. Mira el cruce en los espejos o mantén `Shift` para ver la calle detrás de ti. El [GPS](docs/gps-en-carro.md) te da una ruta para conducir y otra para llegar a pie desde donde te bajas.
- Los vecinos comparten las bancas del parque. Si El Chato te acompaña, busca un sitio a tu lado y se echa mientras recuperas fuerzas. [Descanso en el parque](docs/choques-peleas-peatones.md#descansar-en-el-parque).
- Pasa por el [comedor del parque](docs/choques-peleas-peatones.md#el-comedor-del-parque). Don Álvaro te sirve un sancocho con seco y te muestra cuándo puedes volver por otra ración.

- Los choques abollan la zona golpeada, pueden cuartear el vidrio y dejar un faro apagado. La gasolinera tiene taller. Al cruzar, los peatones miran por dónde viene tu carro. A pie puedes cubrirte y avanzar entre puños. [Guía de controles y comparaciones en la ciudad](docs/choques-peleas-peatones.md).

- En el puesto de verduras de la plaza de Chapinero, pulsa `E` para recoger la canasta del comedor. En `J` puedes marcar el destino. Entrégala en la repisa frontal entre las 06:00 y las 18:00 del juego y vuelve al puesto al día siguiente para recoger tu porción de papa criolla. La vendedora la guarda si el costal está lleno. El encargo se conserva entre partidas.

- Carreta de reciclaje con madera envejecida, llantas de caucho y carga detallada, conservando su manejo. [Comparación visual](docs/carreta-visual.md).

- Integración experimental en `pruebas-integracion`: carriles rojos con SOLO BUS, estación, semáforos que regulan el tráfico, inventario por casillas y modelos de bolsas, canecas, lámparas, carros, taxi, TransMilenio y cambuche del fork de [mreyeswilson](https://github.com/mreyeswilson/bazuko). [Detalles de integración y procedencia](docs/modelos-importados.md).
- Identidad de cartón y marcador: letra propia, dibujos de la misma mano, HUD por zonas, inventario y fabricación coherentes, carga impresa en una tinta y creador adaptable. [Sistema visual](docs/identidad-visual.md).

- Diez tipos de vehículo de los que más se ven en Colombia, sin marcas ni logos: citadino, sedán familiar, hatchback, sedán bajo, camioneta, pick-up, caja de los 70, sedán de los 90, furgoneta y buseta, más motos parqueadas contra el andén. Ruedas con dirección, stops y direccionales, limpiaparabrisas con lluvia. [Vehículos y comprobación](docs/vehiculos-bogota.md).

- Articulado rojo y estación Portal del Centro hechos por código, con pórticos, vidrio, torniquetes, puertas que se abren en la parada y limpiaparabrisas con lluvia. [TransMilenio](docs/transmilenio.md).

- Semáforos con ménsula sobre la calzada y cabeza peatonal, postes de alumbrado de concreto y placas de esquina azules. Calles con pintura gastada, flechas, tapas de alcantarilla, postes con cables, sardineles y charcos. [Dirección visual](docs/direccion-visual.md).

- La Candelaria y Chapinero-Teusaquillo al oriente, y ciudad y cerros de fondo en todo el horizonte. [Zonas y borde de la ciudad](docs/zonas-bogota.md).

- Edificios con marcos, rejas y azoteas; arbolado de tres siluetas con ramas y hojas al viento, pastos y jardines agrupados en los parques de Bogotá.

- Recorrido cambuche → comercio → lago con materiales de Bogotá renovados, acabados por barrio, humedad y sombras de contacto también en calidad baja. [Dirección y comprobación visual](docs/recorrido-bogota.md).

- Integración experimental en `pruebas-integracion`: carriles rojos con SOLO BUS, estación, semáforos que regulan el tráfico, inventario por casillas y modelos de bolsas, canecas y cambuche del fork de [mreyeswilson](https://github.com/mreyeswilson/bazuko); sus modelos de lámparas, semáforo, carros, taxi y TransMilenio quedan en el repositorio como recursos originales, porque hoy esas piezas se hacen por código. [Detalles de integración y procedencia](docs/modelos-importados.md).
- Radar relativo a la cámara, pausa con volumen y calidad gráfica, llovizna y compañero canino El Chato, adaptados de [Cristianlv11/bazuko](https://github.com/Cristianlv11/bazuko/tree/feature/mejoras-navegacion-audio-pausa-clima). [Detalles de compatibilidad](docs/integracion-cristian.md).
- Cámaras en tercera persona e isométrica, intercambiables durante la partida.
- Techos y paredes que se ocultan cuando tapan al personaje en vista isométrica, con muros bajos y silueta del jugador.
- Peatones que caminan por los andenes y cruzan las calles, y que son alguien: oficinistas, estudiantes, señoras con su bolsa de mercado, abuelos con bastón, obreros, vendedores, recicladores con su costal y habitantes de calle, cada uno con su ropa, su talla, su paso y sus paradas, y repartidos según la zona. Otros se quedan en su sitio: dormidos y sentados en El Cartucho, parejas conversando, sentados en las bancas, quien pide y quien espera en el andén; un susto puede hacerlos levantarse de afán, huir por el andén y regresar más tarde. Miran al jugador cuando pasa cerca, se tapan la nariz si no se ha bañado y, bajo la lluvia, sacan el paraguas o se cubren y apuran el paso.
- Peleas a pie con puños, cuchillo, botella picada o arma casera. La gente puede huir, defenderse o pedir ayuda. El juego recuerda quién murió y qué pasó con la camioneta negra. [Combate a pie](#combate-a-pie) · [La camioneta negra](#la-camioneta-negra).
- Diez palomas en cada uno de los tres parques y en la plaza de La Candelaria: caminan, levantan vuelo cuando el jugador o un NPC que anda se acerca a menos de 3,5 metros y aterrizan en otro lugar. Cada bandada usa cinco lotes de geometría instanciada, sin luces ni física; se suspende a más de 90 metros del jugador.
- Carros y taxis con recorridos aleatorios entre 79 alternativas transitables, en dos redes que no se cruzan (centro y oriente), y un bus articulado que circula por la troncal y para en la estación.
- Placas bogotanas, y patrullas de la Policía Nacional que persiguen a quien ven robando.
- Comida callejera en chazas y fritangas: empanada, morcilla, papa criolla y aguapanela, que además dan calor; la aguapanela también cura la gripe. En las noches con lluvia, sin calor se pierde energía y ánimo; las fogatas de El Cartucho calientan cada 20 segundos.
- Pedir limosna requiere alguien a menos de 7 metros.
- Calzadas de 12 metros y andenes de 4 metros en el centro. Las calles angostas del oriente tienen 8 metros de calzada, con andenes de 2 metros en La Candelaria y de 6 en Chapinero.
- Ciudad de 400 × 322 metros: conserva la ampliación urbana, el gran parque al sur, los barrios al oriente y al sur, las calles y carreras adicionales y los parques nuevos, y crece 160 metros más hacia el oriente sin mover nada de lo anterior.
- Creación de personaje, inventario, reciclaje, comercio, talentos y construcción del cambuche.
- Ciclo de día y noche con sol, luna con fases, estrellas y nubes; cuatro temporadas bogotanas y siete estados del tiempo, de soleado a tormenta eléctrica. Necesidades de supervivencia con un ritmo relajado. Un día del juego dura una hora real. [Detalles del clima](docs/clima.md).
- Panel de FPS actuales, mínimos, máximos, promedio, percentiles recientes, 1 % de FPS bajos y coordenadas X, Y, Z.
- Pantalla de carga con precarga de personajes, texturas y shaders antes de iniciar la partida y la medición de FPS.
- Descarte de sectores fuera de cámara, geometría agrupada, iluminación limitada y resolución adaptable para reducir el trabajo de renderizado.

## Capturas

### Bogotá en PC, calidad Alta

![Un vecino conversa con el jugador en el parque mientras El Chato se acerca a la banca](docs/images/reacciones/banca.webp)

Desde la orilla sur del Parque del Lago se reconocen los pilares del puente y las fachadas en el reflejo. Al caminar por Comercio de noche, la luz de las vitrinas alcanza la ropa y el andén mojado. Estas dos capturas se tomaron jugando en Chromium a 1920 × 1080 el 18 de noviembre de 2026.

![Reflejos del puente y de los edificios vistos desde la orilla sur del lago](docs/images/pc-alta-orilla.webp)

![Vitrina de la licorera y andén de Comercio bajo la lluvia nocturna](docs/images/pc-alta-comercio.webp)

### Archivo de versiones anteriores

La galería reúne 12 capturas tomadas en Chromium el **1 de noviembre de 2026**. Incluye dos por tema de la interfaz, personajes, barrios, vehículos, combate y natación de esa versión. [Galería de cambios integrados](docs/cambios-integrados.md).

Las imágenes siguientes conservan vistas nocturnas compartidas durante el desarrollo.

### Parque, palomas y El Chato

![Parque de noche con palomas, El Chato, vendedor ambulante y bus sobre el viaducto](docs/images/parque-palomas-y-chato.webp)

### Estación Portal del Centro

![Bus articulado junto a la estación Portal del Centro, con la pasarela y el viaducto al fondo](docs/images/estacion-portal-del-centro.webp)

### Calles y comercio bajo el viaducto

![Cruce bajo el viaducto con semáforos, peatones, vendedor de frutas y fachadas de ladrillo](docs/images/acceso-al-viaducto.webp)

### Recorrido elevado junto a Colpatria

![Buses articulados sobre el viaducto, junto a la Torre Colpatria y los edificios del barrio](docs/images/viaducto-y-colpatria.webp)

Las capturas están en [docs/images](docs/images), en formato WebP.

## Ejecutar en el navegador

Si no quieres instalar nada, puedes jugar la [demo publicada en GitHub Pages](https://juanagogo.github.io/bazuko/).

Necesitas Node.js 22.12 o posterior, npm, Git y Git LFS. Los motores, claxones, pasos y ambiente usan Opus; los cinco efectos WAV pequeños se distribuyen con Git LFS.

```sh
git lfs install
git clone https://github.com/GrandaCoder/Vagabundo.git
cd Vagabundo
git lfs pull
npm ci
npm run dev
```

Abre la dirección que indique Vite en la terminal, normalmente **http://localhost:5173**. Si ese puerto está ocupado, Vite elegirá otro.

Al abrir una pestaña, la intro recorre Bogotá en 26,4 segundos, desde los cerros hasta el encuentro con El Chato. Pulsa **Activar sonido** para oír la música, `Espacio` para pausar o `Esc` para saltar. Usa `←` y `→` para cambiar de plano. En pausa puedes elegir directamente **Metro**, **TransMilenio** o cualquiera de los otros seis lugares.

Para repetirla durante la partida ve a **Esc → Controles → Ver intro**. Con movimiento reducido se omite el inicio automático. Para forzarla abre `/?intro=1` y para entrar directamente usa `/?intro=0`.

En la primera partida se abre el creador de personaje. Ejecuta el juego desde Vite para que todos los recursos estén disponibles.

Para probar la suspensión, el derrape y los choques con Rapier en la ciudad, añade `/?carro=fisica&aspecto=realista` a la dirección de Vite. Acércate a la puerta de un carro estacionado y pulsa `Y`. Acelera con `W` y gira con `A` y `D`. Un toque corto corrige el rumbo y mantener la tecla cierra la curva. Usa `S` para frenar y mantenla después de la parada para dar reversa. `Espacio` acciona el freno de mano. Una vez detenido, baja con `Y`. A pie, pulsa `G` y vuelve a pulsarla al final de cada golpe para encadenar hasta tres. Para comparar la conducción habitual en la misma ciudad, abre `/?aspecto=realista`.

En PowerShell, si una política de ejecución impide usar `npm`, ejecuta los mismos comandos con `npm.cmd`.

### Sala de pruebas

En la ciudad, pulsa `Esc` y entra en **Controles**. Al elegir una práctica se abre otra pestaña y la partida queda en pausa. Cierra esa pestaña para volver al juego y pulsa `Esc` para continuar.

- **Frenada de precisión**. Mantén `W` hasta ver «¡Frene!». Suelta `W` y mantén `Espacio` para parar sobre la raya amarilla. Cambia entre seco y mojado con `M` y mira el frente con `C`.
- **Choques**. Cambia de carro con `←` y `→`. Pulsa `1` a `4` para comparar el frente, la esquina, el costado y la parte trasera. Prueba los faros de noche y pulsa `N` para reparar.
- **Defensa**. Pulsa `G`, mantén `U` al ver la señal y responde con `G` al bloquear. Tanto aquí como en la pista, `N` repite la ronda y `Esc` la pausa.

La [guía con imágenes](docs/choques-peleas-peatones.md) explica cada prueba. La sala también está disponible en `/sala.html` con `npm run dev` o con `npm run preview` después de compilar. El selector incluye personajes, pelea, fumar, efectos de sustancias, flota y otras escenas. El panel cambia la luz y la velocidad, y en las pruebas a pie también permite cambiar el modelo y comparar animaciones. Consulta [cómo agregar otra escena](docs/testing.md).

## Controles

| Tecla o acción | Función |
| --- | --- |
| `W`, `A`, `S`, `D` | Moverse. En tercera persona, el movimiento sigue el rumbo de la cámara. |
| `Shift` | Correr; nadar más rápido si queda energía. |
| `Espacio` | Saltar: sostenido sube más que un toque, sale aunque se pulse un instante antes de tocar el suelo o recién salido de un borde, y en el aire queda poco control. También permite lanzarse al lago desde tierra. |
| `V` o botón de cámara | A pie alterna la tercera persona y la vista isométrica. Al volante añade la cabina. Allí puedes mantener `Shift` para mirar atrás. |
| Clic izquierdo en la calle | Fijar el ratón para girar la cámara en tercera persona. |
| Arrastrar con botón izquierdo/derecho o flechas | Girar la cámara sin fijar el ratón. |
| Rueda del ratón | Ajustar la distancia de la cámara en tercera persona. |
| `I` / `Tab` o botón Costal | Abrir el costal por casillas; el mundo queda en pausa. Es del mismo cartón que la mesa, con el nombre de cada objeto y su detalle al lado. |
| `C` o botón Fabricar | Abrir La mesa, desde cualquier parte; junto a la mesa de verdad también abre con `E`. Los botones Costal y Fabricar están abajo a la derecha, con su tecla al lado. |
| `1`–`5` | Asignar el objeto seleccionado a acceso rápido mientras el costal está abierto; usarlo cuando está cerrado. |
| `Enter`, `X`, `R` en el costal | Usar, tirar una unidad (Mayús: todo), ordenar. Las flechas o WASD mueven la selección. |
| `E` | Interactuar con el objetivo cercano. |
| `E` frente a una banca | Sentarte en el espacio libre. Pulsa de nuevo `E` o camina para levantarte. |
| `E` junto a una persona | Cosquilleo: sale una barra que se detiene con `Espacio` y se cancela con `Esc` (en el mando, `LT` y `B`). Si aciertas, robas poco sin que se den cuenta; si fallas, pueden pillarte, y una patrulla que lo vea te persigue. Robar te deja fichado: ver «Fichado y patrullas». |
| `Q` junto a una persona | Robo directo: paga más, siempre se nota, la persona puede defenderse si está de pie y una patrulla que lo vea te persigue. Robar te deja fichado: ver «Fichado y patrullas». |
| Mantener y soltar `Q` junto a basura | Seleccionar materiales y recogerlos al soltar. |
| `Q` o `E` junto al jíbaro | Abrir o cerrar su tienda: comprar y, de noche, elegir qué venderle. |
| `B` | Pedir limosna. Con pelotas de malabares, frente a la cola de un semáforo en rojo, hace el show. |
| `L` | Pedir limosna. |
| Clic izquierdo o `G` a pie | Atacar con los puños o con el arma equipada. Otra pulsación encadena el siguiente golpe. |
| `U` con los puños libres | Cubrirse de frente. Mantén la tecla para reducir el daño o pulsa justo antes del contacto para bloquearlo por completo. |
| Usar un cuchillo, una botella picada o el arma casera del costal | Equiparla en la mano; usarla otra vez la guarda y vuelves a los puños. El arma equipada se conserva al guardar, y ni la recicladora ni quien te robe mientras duermes se llevan la que tienes en la mano. |
| `F` | Activar o desactivar el boost, que consume energía y salud. |
| `T` | Abrir las mañas. |
| `P` | Editar el personaje. |
| `M` | Abrir el mapa para marcar un destino; en el mapa, cerrarlo. |
| `K` | Alternar entre el personaje realista y el modelo liviano. |
| `Esc` o botón Pausa | Abrir la pausa en la pestaña Estado; cerrar primero el panel activo y liberar el cursor. |
| `N` | Mostrar u ocultar el radar. |
| `H` / Estado | Mostrar u ocultar las necesidades detalladas. |
| `F2` | Modo foto: encuadrar, esconder los controles con `H`, guardar PNG y volver con Esc. |
| `+` / `−` | Acercar o alejar el radar. |
| `F3` | Mostrar u ocultar el panel de rendimiento. |
| `R` en la calle | Abrir o cerrar la radio AM/FM; permite sintonizar emisoras y cambiar pilas. En 890 AM se escuchan boletines de lluvia y de la ciudad. Además de las emisoras inventadas, el dial sintoniza emisoras colombianas reales en vivo, que suenan con internet y caen a la estática cuando no responden. |
| `X` en la calle | Lanzar si llevas munición; de lo contrario, hacer popó. |
| `Z` en la calle | Hacer popó. |
| `Y` junto a un carro parqueado | Subir al carro. Conduce con `W`, `A`, `S` y `D`, frena con `Espacio` y mueve la cámara con las flechas. Para bajar, frena y pulsa `Y` con un lado libre. |
| `G` al volante | Pitar para avisar a quienes cruzan. |
| `E` o `Q` en el taller | Detén el carro dañado bajo la marquesina de la gasolinera. Mantén `E` para entregar una chatarra o `Q` para pagar $900. |
| Clic en una casilla del costal | Ver el objeto en el banco; doble clic o el botón principal lo usan (comer, beber, aplicar, lanzar…). |

### Mando

Funciona con mandos de Xbox, PlayStation o genéricos conectados por USB o Bluetooth. El navegador los detecta al pulsar cualquier botón. Los botones equivalen a las teclas de la tabla anterior; los menús siguen usando el ratón.

| Mando (Xbox) | Función |
| --- | --- |
| Stick izquierdo | Moverse. |
| Stick derecho | Girar la cámara en tercera persona. |
| `RT` o pulsar el stick izquierdo | Correr. |
| `A` | Interactuar (`E`). |
| `B` | Cerrar el panel activo (`Esc`). |
| `X` | Mantener junto a basura o abrir la tienda del jíbaro (`Q`). |
| `Y` | El costal (`I`). |
| `LB` tocado solo | Cambiar de cámara (`V`), al soltarlo. |
| `LB` sostenido + `Y` / `X` | Fabricar (`C`) / Mañas (`T`). |
| `LB` sostenido + cruceta ↑ → ↓ ← / `A` | Casillas 1 a 4 / casilla 5. |
| `LB` sostenido + `B` | Robar un carro parqueado o bajarse de él (`Y`). |
| `RB` | Golpear (`G`). |
| `LT` | Saltar (`Espacio`). |
| `View` | Mapa (`M`). |
| `Menu` | Pausa (`Esc`). |
| Pulsar el stick derecho | Radar (`N`). |
| Cruceta ↑ ↓ ← → | Radio (`R`), lanzar o popó (`X`), limosna o malabares en el rojo (`B`), boost (`F`). |

## Cómo empezar

Los materiales del cambuche aparecen en bolsas de basura repartidas por nueve zonas de la ciudad. Cada conjunto de bolsas reserva al menos **8 cartones, 8 tablas, 6 latas, 1 lona, 1 colchón y 1 vela**, además del botín aleatorio. Los cartones y las latas son comunes, las tablas poco comunes, la lona y la vela raras, y el colchón muy raro. Las bolsas vaciadas se reponen tras 20 segundos y conservan su reserva de materiales para que venderlos, perderlos o usarlos no bloquee la construcción. Si el costal está lleno, lo que no cabe permanece en esa bolsa; recogerlo de nuevo no vuelve a sortear su contenido. Las rarezas aparecen al recoger materiales y al pasar el cursor sobre el inventario o los requisitos de construcción.

1. Recorre los andenes y acércate a los objetos para ver las acciones disponibles.
2. Recoge materiales y véndelos en la recicladora para conseguir dinero.
3. Compra comida y agua y consúmelas desde el costal.
4. Construye y mejora el cambuche para poder descansar. Su menú muestra una vista previa del modelo terminado, incluso antes de reunir los materiales. De noche se duerme hasta las 6:00; de día solo cabe una siesta de 3 h, con la energía en 70 o menos y después de 6 horas despierto desde la anterior. El botón dice por qué no, y la espera se guarda con la partida.

La partida guarda datos localmente en el navegador al crear o editar el personaje, al dormir, al caer preso o morir y con **Guardar partida ahora** en el menú de pausa. Recargar la página con la primera plana o el cartón de la muerte abiertos, o con el cuerpo aún en el aire tras un atropello, no se salta lo que cuestan: se paga al cargar, una sola vez. Registra automáticamente las muertes de los peatones y el resultado del encuentro con la camioneta. También guarda la amistad de El Chato y las preferencias de cámara, radar, calidad y volumen. Los datos dependen del navegador y de la dirección desde la que juegas; no hay sincronización entre dispositivos.

Al cruzar delante de un carro, este intenta frenar progresivamente. Si te atraviesas demasiado cerca, puede atropellarte: el daño depende de la velocidad y puede ser mortal. El golpe activa un ragdoll articulado y lanza al personaje hacia arriba y hacia delante según la velocidad. Si sobrevive, se levanta después de caer; si muere, la pantalla de recuperación espera a que termine la caída. El conductor sigue frenando hasta detenerse y espera brevemente antes de continuar. Los vehículos en movimiento y estacionados tienen colisiones mediante cajas invisibles simples, sin calcular los triángulos de sus modelos.

### Combate a pie

Para seguir al rival cuando retrocede, mantén `W` y vuelve a pulsar `G` o hacer clic al conectar. Si el rival se prepara para devolver el golpe, puedes salir de lado con `A` o `D` mientras mantienes `U`. Soltar la guardia y pulsar `G` después de un bloqueo a tiempo permite responder enseguida.

Con **G** o **clic izquierdo** atacas a quien tengas de frente y a tu alcance. Cada puñetazo aceptado cuesta **4 de energía**, incluso si lo dejaste en cola o el rival se aparta. El combo de tres puños cuesta **12 de energía** y hace **42 de daño** si conectan los tres. Cada golpe con un arma gasta **8 de energía**. Los puños y el cuchillo encadenan hasta tres golpes. La botella picada y el arma casera encadenan dos y tienen mayor alcance. Una pared o un vehículo entre ambos puede impedir el contacto.

Un peatón que decide defenderse te avisa antes de devolver el golpe. Si llevaba cuchillo, lo muestra durante la preparación y tienes tiempo de apartarte. Un peatón común suelta entre **$200 y $599** la primera vez que lo alcanzas. El juego recuerda ese pago al guardar y volver. Los golpes que conectan con los ocupantes de la camioneta o la Policía dan **$0**.

Si recibes un golpe y aún tienes salud, el cuerpo se ladea y puedes seguir moviéndote. Pulsa una vez durante esa reacción para atacar al recuperarte. A cero de salud debes pulsar **Volver al cambuche** en la pantalla de derrota. Un peatón que llega a cero muere. Quien ve la caída puede buscar refugio y llamar al 123. Alguien que descubre el cuerpo más tarde puede pedir ayuda aunque desconozca quién lo atacó. [Animación de combate](docs/animaciones-actionforge.md#combate-cuerpo-a-cuerpo) · [Testigos y auxilio](docs/peatones-inteligencia.md#testigos-de-una-caída).

En **Pausa → Ajustes → Sangre** puedes elegir **Desactivada**, **Discreta** o **Visible**. La opción inicial, Discreta, muestra un rastro breve sobre la ropa del personaje que recibió daño. Visible añade una pequeña mancha al suelo cuando termina la caída mortal. Con movimiento reducido se omite el rastro pasajero. El navegador recuerda tu elección.

### El conductor de la varilla

Al robar el retrovisor de un carro en circulación, el conductor se baja con una varilla en un 35 % de los casos:

- El carro frena de forma gradual hasta detenerse en su carril, y entonces el conductor sale por su puerta, o por el otro lado si algo la tapa. Si frenó tan lejos que ya no te alcanzaría, no se baja y el carro sigue.
- Te persigue a 4,4 m/s: alcanza a quien camina, pero no a quien corre con **Shift**.
- Antes de cada golpe levanta la varilla, así que apartarse a tiempo evita el daño. Cada golpe quita entre 10 y 16 de salud.
- Si te alejas más de 28 metros o pasan 18 segundos, se rinde, vuelve a su carro y el tráfico sigue.
- Si el conductor llega a cero, cae con la varilla, se termina la persecución y el carro queda vacío mientras lo ves. Si tú llegas a cero, la pantalla de recuperación indica la causa.

### La camioneta negra

De noche, de vez en cuando, llega la **limpieza social** en una camioneta 4x4 negra de vidrios polarizados, parrilla y rines cromados. En la primera visita se detiene junto al jugador y bajan tres hombres vestidos de negro, con pasamontañas y pistola corta.

- El jefe, con gorra, se queda junto a la camioneta, de pie con el brazo estirado señalando al jugador, y da la orden a gritos («¡Denle a ese chirrete hijueputa!»).
- Los otros dos lo persiguen insultándolo a 5,2 m/s: alcanzan a quien camina, no a quien corre con **Shift** sin parar.
- Los perseguidores se turnan. Uno se queda a distancia mientras el otro levanta la pistola para dar un cachazo. Si te alcanza, el golpe quita entre 20 y 30 de salud. Puedes apartarte o responder con los puños o con un arma del costal.
- Vences si cae el jefe, si caen los dos perseguidores o si, después de caer uno, el otro se retira. Los sobrevivientes dejan de atacar y vuelven hacia la camioneta. Defenderte de los atacantes deja tu fama y tu nivel de fichado como estaban. Si en ese mismo golpe alcanzas a un civil, cuenta la agresión a esa persona.
- También puedes escapar. Los perseguidores abandonan si pasan 22 segundos o te alejas más de 32 metros. Una huida permite otra visita después de cinco minutos de juego. Si vences, ese grupo deja de volver. La camioneta solo aparece de noche, fuera del radio de 15 metros del cambuche y con el jugador despierto.

## Vida de calle

- **Caleta:** el cambuche tiene una solapa «Caleta» para guardar lo que no se quiere cargar. Cabe más con cada pieza armada y no se pierde al morir ni en un arresto; sin paredes, a veces la encuentran cuando roban de noche.
- **Fama en la calle:** los parceros y los de las chazas recuerdan lo que haces cerca de ellos. Compartir comida en la fogata (**Q**) y cuidar carros mejora tu fama. Robar o agredir a un civil cerca de ellos puede bajarla. Con buena fama avisan cuando viene la camioneta, fían y rebajan; con mala no dejan arrimar a la fogata y cobran más. Se consulta en la pestaña Estado.
- **Cuidar carros:** **Q** junto a un carro parqueado. Si te quedas cerca hasta que vuelve el dueño, deja propina.
- **Comida que se daña y armas que se gastan:** empanadas, morcilla y papa duran un día de juego; café y aguapanela, medio día, y el pan, tres días. Cuchillo, botella picada y arma casera se parten después de cierto número de golpes. Las casillas del costal muestran lo que queda.
- **Agua y pila:** la botella vacía se llena con lluvia fuerte o en una de las tres pilas públicas de los parques, donde además te puedes lavar (con jabón, mejor).
- **Transporte:** desde el Portal del Centro y las estaciones del Metro se viaja pagando el pasaje o colándose, con riesgo de que te pillen.
- **Hogar de paso:** de 18:00 a 23:00, una noche bajo techo con ducha, comida y sin robos, sin entrar sustancias ni armas.

Los detalles y las cifras están en [docs/vida-de-calle.md](docs/vida-de-calle.md).

## Fichado y patrullas

Cada robo que se nota y cada golpe que alcanza a un civil suben un nivel de fichado, hasta 3. Tras 120 s sin que el fichado suba y sin persecución, baja un nivel. Una patrulla puede perseguirte si presencia el robo o si un testigo completa una llamada que te identifica como agresor. Cada nivel de fichado alarga un 25 % la distancia a la que te ve. El HUD no muestra nada en cero, una raya por nivel si estás fichado, ¡PILAS! si una patrulla te sigue y ¡CÓRRALE! si la tienes a menos de 18 m.

## Radar, mapa, GPS y pausa

La columna inferior izquierda reúne el destino, el radar y las filas de Salud, Hambre, Sed y Energía. **H** despliega higiene, ánimo y vicio; cuando bajan de 30 suben solas a la columna. Dinero y hora quedan arriba a la derecha. Cada necesidad conserva nombre, valor y barra accesible, también en la pestaña Estado. El radar tiene tres tamaños (Pequeño, Mediano y Grande, en **Ajustes**) y gira con la cámara: arriba representa el frente de la pantalla, mientras **N** indica el norte. Al correr se aleja; **+** y **−** cambian el alcance base guardado. Muestra el destino o, si no hay destino, lo que más necesitas: si te congelas, tienes mucha sed o hambre, o el costal va casi lleno, indica el lugar más cercano que puedes pagar y que te cabe en el costal, con precio, distancia y dirección, y lo señala con un aro rojo aunque quede lejos. Si no hay ninguno, te manda a vender solo si con eso te alcanza y te cabe: a la recicladora o, de noche y sin plata, al jíbaro. Sin necesidades, muestra el lugar más cercano. Chazas, fritangas y fogatas aparecen cuando están dentro de su alcance. Ocultarlo con **N** o **✕** deja un botón para recuperarlo.

**M** abre el mapa grande con el norte arriba. Se puede arrastrar, acercar con la rueda o con los botones **+** y **−**, volver al jugador con **◎** (cerca de un borde de la ciudad, el jugador no queda en el centro: la vista no se sale de ella), ver toda la ciudad con **⤢** y marcar un destino con un clic, sobre un lugar o en cualquier punto de la calle. Una leyenda identifica andenes, calles, parques, agua, edificios y la ruta. La lista **Ir a…** ordena los lugares por la distancia a pie e indica qué ofrece cada uno y desde qué precio. Los filtros **Comida**, **Agua**, **Calor** y **Vender** dejan solo lo que sirve, ponen primero lo que puedes usar, atenúan el resto en el mapa y ofrecen un botón para marcar el lugar más cercano que puedes usar. Si necesitas algo con urgencia y no tienes destino, el botón es para eso, aunque haya otro filtro elegido, y aparece al abrir el mapa: **M** y luego **Enter** (o **View** y **A** con mando) trazan la ruta. La gasolinera ofrece el taller de carros y el mercado Doña Inés sirve de referencia. Las fogatas son gratis, la mesa de crafteo se abre con **C** desde cualquier sitio y el jíbaro vende a toda hora, pero solo te compra sustancias de noche. El clic derecho o **Quitar destino** lo borra. El GPS calcula la mejor ruta a pie: prefiere andenes, parques y cruces peatonales, evita caminar por la calzada y rodea edificios y el lago. Va por la calle inferior, no por el viaducto. La ruta amarilla aparece en el radar y en el mapa y se recalcula si el jugador se desvía más de 6 metros. Un haz amarillo marca el destino en la calle y desaparece al llegar. El destino se guarda con la partida.

La pausa tiene cuatro pestañas de alto fijo, que se recorren con **Q** y **E**: Mapa, Estado (necesidades, dinero, nivel, El Chato y guardado manual), Ajustes (volumen, silencio, calidad gráfica, densidad de tráfico, panel de rendimiento, radar con su tamaño y alcance, haz del destino, modelo y radio) y Controles. Cerrar una tienda o el costal con Esc no abre a la vez la pausa. Abrir cualquier panel libera el cursor. El volumen afecta también a los motores y claxones actuales, que mantienen su reproducción normal y sus voces independientes.

El Chato es el único perro del juego y aparece junto al cambuche, donde merodea y olfatea mientras no tiene dueño. Acércate y pulsa **E**: si llevas pan o una lata de atún, lo alimentas y se vuelve compañero; también puedes acariciarlo para recuperar 5 de ánimo, con 20 segundos entre caricias, y lo celebra con un brinco y la cola. Te sigue al paso, al trote o al galope según lo lejos que estés, rodea paredes y respeta las cajas de los vehículos; si lo dejas muy atrás, por ejemplo al tomar el bus, aparece cerca de ti. Cuando te detienes se sienta y, si sigues quieto, se echa. Avisa de basura cercana que aún no se haya vaciado y ladra a los peatones que sospechan de ti; mientras te acompaña de cerca, distrae y reduce la probabilidad de que te pillen robando. Si te tienen fichado o te persiguen, le ladra a la patrulla que se acerca a menos de 32 metros y se queda unos segundos mirando hacia ella, sin dejar de seguirte si vas andando; avisa una vez por patrulla. Dormir con él aporta 15 de ánimo adicional y lo muestra dormido a tu lado. Con el cambuche armado, junto a él **E** le pide que lo cuide: se queda en su rincón aunque te vayas, y otra **E** lo llama para que te siga. Con él cuidando o durmiendo a tu lado, el ladrón de la noche no se lleva nada, ni del costal ni de la caleta. En la pestaña Estado de la pausa puedes elegir su pelaje, accesorio y tamaño. La amistad, la apariencia y si quedó cuidando se guardan sin invalidar partidas anteriores.

El cielo sigue la posición del sol y la luna sobre Bogotá, con nubes que derivan con el viento. El tiempo pasa de forma gradual entre soleado, parcialmente nublado, nublado, neblina, llovizna, aguacero y tormenta según la temporada; ver [docs/clima.md](docs/clima.md). El clima y El Chato se detienen durante la pausa; el material de lluvia se prepara en la pantalla de carga.

## Enfermedades y remedios

Escarbar basura puede enfermar, y más si se selecciona con calma; el talento Piel Dura y el origen Desplazado bajan el riesgo. La gripe, la infección y la intoxicación se pasan solas en menos de un minuto y quitan salud mientras duran. Las otras tres duran seis minutos y molestan hasta tratarlas:

- **Parásitos:** salen de la basura. El hambre baja tres veces más rápido. Se quitan con antiparasitario.
- **Tétanos:** solo cuando la bolsa traía latas o chatarra. El personaje camina un 20 % más lento. Se trata con la vacuna.
- **Sarna:** dormir en el cambuche con la higiene por debajo de 30 tiene un 35 % de probabilidad de pegarla. Baja el ánimo y cansa más. Se quita con pomada.

La gripe se cura con jarabe o aguapanela, la intoxicación con carbón activo y la infección con antibiótico; todos los remedios se venden en La Esquinita. Un remedio solo se gasta si el personaje tiene la enfermedad que trata; la aguapanela, que también es bebida, se toma de todos modos.

## El jíbaro

Su tienda se abre con `E` o `Q` a su lado. Vende tintico, pegante, basuco y pastilla a 2,5 veces su valor ($ 2.500, $ 7.500, $ 10.000 y $ 20.000). De noche también compra lo que le lleves a 1,8 veces el valor: cada sustancia del costal aparece con lo que paga y solo se vende la que eliges. El talento Contactos sube un 30 % lo que paga, que aun así queda por debajo de lo que él cobra. En cada venta hay un 15 % de probabilidad de requisa: la policía se lleva lo que ibas a vender y no recibes nada. El radar y el mapa cuentan con esa plata al mandarte a venderle, pero no pueden evitar la requisa.

Al abrir la tienda, se oye a Leon y su saludo aparece debajo del encabezado. Puedes cerrarla con `E`, `Q` o `Esc`.

## Efectos de consumo

El pegante, la hierba y la pastilla pueden aparecer en las bolsas de basura (el basuco solo lo vende el jíbaro), con poca frecuencia; la pastilla es la más rara porque el jíbaro la compra cara. Al consumirlas desde el inventario o el acceso rápido, además de sus efectos sobre las necesidades, cada una cambia la imagen y el sonido durante un rato:

- **Pegante (35 s):** mareo. La imagen se vuelve borrosa y verdosa, los bordes se oscurecen, la visión se duplica y la cámara se mece. Suena una inhalación dentro de la bolsa, un zumbido grave con un pitido de oídos tapados, y el resto de la ciudad se oye apagada, como bajo el agua.
- **Pastilla (45 s):** euforia de colores. El tono oscila despacio, los colores se saturan, una capa de arcoíris gira y la imagen deja estela. Suena un trago, un brillo que sube y un acorde que ondula.
- **Hierba (60 s):** se fuma en porro, como el cigarrillo, con humo verdoso, y pega en cada calada (cada 30 s, durante 10 minutos), así que el efecto dura mientras se fuma. Cálido y lento: tonos dorados, un brillo suave en el centro y una estela leve. Suena un encendedor, una inhalación larga y un fondo grave y cálido.
- **Basuco (40 s):** se fuma en pipa. El personaje se queda quieto, se agacha con la pipa en la boca y el encendedor debajo de la cazoleta, aspira unos tres segundos y bota una bocanada espesa al pararse; el efecto llega al soltar la pipa. Imagen fría y dura con visión de túnel y un pulso rojizo lento en los bordes. Suena el chispazo, el crujido de la pipa, un pitido de oídos y un pulso grave. Además trae 50 s de paranoia: el personaje voltea la cabeza de golpe a un lado y al otro, aparecen de reojo figuras demoníacas (cuernos, ojos rojos, garras, flotando) que se desvanecen si se las mira de frente o al acercarse, y hay susurros en pantalla, latidos, temblores y frases paranoicas. El jíbaro lo vende; si el personaje está ocupado no se gasta.

Cada efecto entra en 3 segundos y se desvanece en los últimos 6. Repetir la misma sustancia renueva su duración; otra distinta reemplaza a la anterior después de desvanecerla en un segundo. Los menús, el inventario y la pestaña oculta congelan el efecto, aunque el sonido de consumir suena con el inventario abierto. Dormir, morir o recuperarse en el cambuche lo cortan con un desvanecido, nunca de golpe. Ninguna oscilación de color o brillo supera medio ciclo por segundo. En calidad baja no hay estela ni desenfoque; el sonido respeta el volumen general, el de efectos y el silencio, y con la preferencia de movimiento reducido del sistema la cámara y la estela se mueven al 20 %. El tintico y el cigarrillo no tienen efecto visual.

## Rendimiento

**Pausa → Ajustes → Calidad gráfica** abre los tres perfiles de PC. La primera partida usa **Baja**. Si el equipo mantiene cuadros holgados durante unos veinte segundos y el jugador aún no ha elegido una calidad, el juego puede subir a Media durante esa sesión. **Alta** ofrece sombras de 4096 px en cada cuadro y resolución nativa hasta 2× en pantallas de alta densidad, incluso en una esquina concurrida. **Media** usa sombras de 1024 px y llega a 1,25×. **Baja** llega a 0,85× y apaga las sombras dinámicas y las luces puntuales. Media y Baja adaptan el detalle bajo carga. El juego recuerda la elección de cada jugador.

Al abrir el juego aparece una pantalla de carga por etapas. Espera el mapa, los modelos de jugador y NPC (incluidas sus versiones de detalle), sube las texturas a la GPU y precompila los materiales. Prepara también las sombras y la silueta de la vista inicial antes de mostrar la partida. El creador de personaje sigue disponible en la primera partida. Durante la carga no avanzan el reloj ni las necesidades; la medición de FPS comienza desde cero al entrar a jugar. Si falla un recurso imprescindible, aparece **Reintentar**; los sonidos ausentes no bloquean el inicio. Esta preparación aumenta la espera inicial y el uso de memoria al adelantar la carga de los NPC completos.

El panel de rendimiento está oculto por defecto; **F3** o **Ajustes → Rendimiento** lo muestran y la preferencia se guarda. Las mediciones y la resolución adaptativa funcionan igual aunque esté oculto. El panel inferior derecho muestra FPS actuales, mínimo y máximo por fotograma, promedio de la sesión, milisegundos por cuadro y coordenadas del jugador en metros. Incluye p95, p99, 1 % de FPS bajos y tirones superiores a 100 ms de los últimos 600 cuadros activos. El mínimo de sesión puede corresponder a un único tirón antiguo. **Reiniciar medición** inicia una nueva muestra. El promedio se calcula como cuadros / tiempo real; los menús y la pestaña en segundo plano quedan excluidos. El panel se refresca cuatro veces por segundo para evitar escrituras DOM innecesarias.

En calidad alta, las vitrinas y los postes iluminan las fachadas, las personas y los vehículos que están a su alcance en cada calle. La luz blanca de los LED, el ámbar del sodio y el tono de cada comercio llegan al andén desde el emisor. La lluvia revela sus reflejos al mover la cámara. Los fogones conservan dos luces puntuales compartidas. En media, las dos luces siguen las fuentes más cercanas al jugador. En baja, los faroles conservan sus manchas de luz sobre el suelo. Hasta 48 halos decorativos cercanos comparten una llamada de dibujo.

Los suelos y las marcas se agrupan por sectores de 32 metros; los edificios y el mobiliario, por sectores de 64; la pintura, los charcos y la luz de los faroles, por 128. En tercera persona, las paredes, techos y adornos que comparten material se dibujan juntos; al cambiar a isométrica se recuperan las piezas independientes para ocultar las que tapan al jugador. Las transformaciones de inmuebles se calculan una vez. Las pasadas de silueta solo recorren al jugador y las luces, y el tráfico descarta peatones lejanos antes de comprobar el frenado.

El *frustum culling* descarta sectores completos y vehículos fuera del encuadre antes de recorrer sus mallas. Comprueba el volumen completo para conservar objetos parcialmente visibles y funciona en ambas cámaras. Los objetos necesarios para el mapa de sombras siguen disponibles en esa pasada; Three.js descarta sus mallas fuera de la cámara en la pasada de color. El bus y los NPC siguen su recorrido fuera de pantalla. Los halos también se filtran antes de crear las instancias. El panel muestra **Grupos en cámara** y **Descartados**; los grupos conservados únicamente para sombras explican la diferencia entre ambos contadores y el total.

Si los FPS permanecen por debajo de 58 durante tres segundos, con al menos un 20 % de cuadros lentos, la resolución interna baja gradualmente hasta 0.75×. Con menos de 30 FPS sostenidos, reacciona desde un segundo y ocho cuadros lentos, con un paso mayor. Si ya llegó al mínimo, reduce el perfil efectivo; recupera los efectos antes de subir resolución, tras cuatro ventanas seguidas por encima de 59 FPS. Esto puede suavizar la imagen en equipos lentos; el texto de la interfaz conserva su resolución. El panel también muestra la calidad efectiva, resolución, llamadas de dibujo y triángulos, incluyendo sombras y silueta. Los FPS reales dependen del equipo y deben compararse recorriendo la misma zona y con la misma cámara. Véase [rendimiento y medición](docs/rendimiento.md).

Referencias técnicas: [renderizado y métricas de Three.js](https://threejs.org/docs/pages/WebGLRenderer), [resolución de renderizado](https://threejs.org/manual/pages/responsive.html), [volumen visible de la cámara](https://threejs.org/docs/pages/Frustum.html).

## Sonido

El ambiente usa `city_atmosphere_soun.opus`. Los pasos son pisadas sueltas recortadas de `Sounds_of_a_steps.opus`: suena una cada 1,25 metros caminando y cada 1,45 corriendo, al ritmo de la animación. No se repite la misma pisada dos veces seguidas, y no suenan en el aire. En pasto y tierra suenan más suaves y algo más graves. En Ajustes hay volúmenes de Ambiente (incluida la lluvia), Tráfico (motores, claxones y alarmas), Voces (conversaciones, reacciones y conductores) y Efectos (pisadas, objetos, ladrido y efectos sintetizados), que se guardan en el navegador; la radio conserva el suyo. Mientras suena una frase, el tráfico y el ambiente bajan al 45 % para que se entienda, y nunca hablan dos personas a la vez: un conductor que pita mientras otro habla se queda callado, y el reclamo por robo interrumpe cualquier frase en curso. Cada carro y cada bus mantienen voces independientes para ralentí, marcha y claxon. Robar un retrovisor de un carro estacionado activa `Sonido De Alarma De Auto.opus`, con una voz por carro, sin bucle y respetando volumen, silencio y pausa. Motores y claxon usan reproducción normal, sin paneo, y se atenúan solo por volumen según la distancia: los motores suenan plenos hasta 6 metros y callan a 40 (55 el bus), y el claxon calla a 30. El volumen depende también de la marcha o el ralentí y permanece igual al girar la cámara. Solo suenan los seis vehículos más cercanos; si varios se agolpan junto al jugador, su mezcla se compensa para no saturar. Las grabaciones se cargan una sola vez y se comparten entre instancias. Robar con E un retrovisor de un carro en circulación reproduce inmediatamente una de las cinco frases `roberto_robo_espejo_n1.mp3`–`roberto_robo_espejo_n5.mp3`, siguiendo su posición y quedando en silencio a 12 metros. En esos carros se roban solo espejos y se mantiene el enfriamiento entre robos; la alarma corresponde a los estacionados. Cuando un carro pita por una persona atravesada, reproduce también una frase elegida al azar entre doce grabaciones: `valentina_n1.mp3`, `valentina_n3.mp3`–`valentina_n7.mp3` y `roberto_n1.mp3`–`roberto_n6.mp3`. Las frases solo empiezan a menos de 8 metros, se atenúan al alejarse y quedan en silencio desde esa distancia; respetan volumen, silencio y pausa. El claxon utiliza una pitada corta de car_horn_sound1.opus, car_horn_sound.opus o car_horn_sound_v3.opus, espera ante peatones atravesados y tiene un intervalo propio de 6–11 segundos. Los conductores automáticos dejan al menos 1,5 segundos entre pitadas. El jugador puede pitar con G cada 0,9 segundos. Entre todos suenan como máximo dos pitadas a la vez. Las pitadas ocasionales entre carros que circulan pegados usan las mismas grabaciones, más suaves, solo a menos de 25 metros y con al menos 9 segundos entre una y otra, que bajan a 3,5 cuando hay varios motores cerca; cada pitada nueva suena más bajo cuanto más pitidos se solapan, así que una hora pico se oye viva sin volverse un concierto de claxones. Los semáforos y las colas de vehículos no lo activan por sí solos; si alguien se queda junto al parachoques, el conductor pita incluso estando detenido por rojo o tráfico.

Dos peatones que coinciden de pie en el andén, cerca del jugador, a veces se ponen a conversar (nunca alguien sentado, pidiendo o con el celular): se acercan a un metro, se miran, quien habla gesticula y quien escucha cruza los brazos o cambia el peso, y se turnan para hablar. Cada línea busca una grabación de la voz asignada a esa persona. Si falta una toma compatible, el turno continúa con su gesto y su subtítulo. Las parejas fijas del prado, el Portal y la plaza son las primeras en ponerle voz y, sin ella, también se turnan los gestos (`public/audio/conversaciones/`, generadas con TTS local), nunca en la calzada ni en un cruce; un susto o alejarse corta la charla, y comparten con las demás voces la regla de una sola a la vez. Solo empiezan con el jugador a menos de 8 metros; se oyen claras al lado, como un murmullo a 6 u 8 metros y callan a 12. Las frases de la calle, que van dirigidas al jugador, también empiezan a menos de 8 metros y se oyen hasta 15. Además, al caminar entre la gente, de vez en cuando alguien a menos de 6 metros dice algo con su voz habitual y el texto aparece sobre él: la primera a los 4 segundos y luego cada 7 a 14, sin repetir frase hasta agotar las de esa voz. El banco de `public/audio/voces/` reúne las tomas de calle, de auxilio y del protagonista. Las frases originales de biblioteca se grabaron con ElevenLabs. Las dos tomas nuevas de El Cartucho se hicieron con Qwen3-TTS. `src/data/vocesCalle.js` registra el reparto y los textos. El reciclador tiene su propia voz. Ninguna se descarga al empezar: se piden las de la persona más cercana, a menos de 6 metros, y una frase solo arranca cuando su audio ya está cargado; si un audio no carga, la frase sale solo en la burbuja.

Cada persona saluda y reacciona con su propia voz. En un robo o una pelea se puede oír al testigo llamar a la Policía, grabar con el celular, colgar o dar la voz de alarma. El juego pide las grabaciones cuando aparece el aviso de robo junto a una persona o cuando alguien presencia la escena. Si falta una toma lista para esa acción y esa voz, el texto aparece en la burbuja. Quien presencia una caída puede alertar y pedir auxilio con una toma propia para esa situación. La frase y su burbuja siguen al hablante mientras se mueve. El protagonista tiene su propia voz al recibir un golpe. Lo que grita un testigo corta lo que dice la gente al pasar, las frases de la calle, las conversaciones y a los conductores, y espera al reclamo por robo. Cuando el canal lo tiene otra voz que pesa más (la víctima del robo, la Policía), el testigo espera su turno hasta 6 segundos y lo dice entero, con su burbuja, en cuanto esa voz acaba: en un robo con testigo se oye primero a la víctima y enseguida al testigo. A la voz que otra corta se le quita la burbuja. La víctima de un cosquilleo pillado (`E`) o de un raponazo (`Q`) grita con su voz una de 13 frases que cuadre con lo que le pasó (pillada con la mano adentro no dice «me robó el celular», y «mi bolso» solo lo grita quien carga un bolso); pesa más que todo lo demás de la calle y lo corta, y sin frase que cuadre o sin audio listo sale su grito de siempre en el aviso. Al terminar un show de malabares en el semáforo, uno de los conductores contesta desde su carro con una de 8 frases y su burbuja encima del carro: el que da, el que se excusa o, si cambió la luz a medio show, el que arranca; en la buseta contesta el busetero. La Policía también tiene voz (`src/systems/voces/VocesDelMundo.js`): la patrulla que persigue a menos de 26 metros grita cada 5 a 9 segundos y, de lejos, a veces por el megáfono; por la radio de la patrulla más cercana (hasta 35 metros) se oye a la operadora al empezar una persecución, cuando un testigo termina de llamar y sale una patrulla, y cuando el jugador se les vuela, y al agente que pide apoyo cuando se bajan a seguirlo a pie; al arrestarlo, la patrulla lo dice aunque otra voz esté sonando. A quien le cae un popó lo grita con su voz, y quien se tapa la nariz por el olor del jugador lo dice con la suya poco más de la mitad de las veces. El conductor que pita porque no puede pasar y aquel al que le arrancan el espejo en marcha a veces lo dicen con la voz de quien maneja (conductor, conductora o busetero), con la burbuja encima del carro: esas grabaciones entran al mismo sorteo que las doce y las cinco de siempre, con sus mismos alcances. De noche, el jíbaro le susurra a quien pasa a menos de 7 metros, cada 11 a 20 segundos y solo si nadie más habla. El bus que para en su estación con el jugador a menos de 20 metros vocea una vez por parada. El ñero viejo y el reciclador gritan con su voz cuando el jugador les pega. Cuando dos quieren hablar a la vez manda la tabla de pesos de `src/systems/voces/prioridad.js`: el arresto, lo que el jugador le hace a alguien, lo que le gritan por lo que hizo, lo que le contestan y, al final, el ambiente. Las burbujas de quien habla desde un vehículo salen encima de su techo. Todo lo que las voces sortean sale de un azar propio (`src/systems/voces/azar.js`): con voces o sin ellas el azar del juego es el mismo. Todas las voces quedan a la misma sonoridad (-18 LUFS): las frases de la calle vienen grabadas muy dispares y cada una lleva su compensación en `STREET_VOICES`. Menús, sueño y pestaña oculta pausan el audio; un clic o una tecla desbloquea el sonido si el navegador lo exige.

En el prado del Parque Tercer Milenio, al lado del cambuche, la señora y su vecino mayor tienen dos voces fijas para hablar de una caja de cartón. El texto sale sobre cada hablante y sigue su turno. En El Cartucho, a pie y a menos de 6 m del vecino de la esquina, puede oírse «¿Qué más, parcero? ¿Todo bien?». Si el mismo vecino vuelve a hablar y sigue quieto, cuenta que está esperando a un amigo. Pasan al menos 45 segundos entre las dos intervenciones. [Procedencia de las voces](docs/modelos-importados.md#voces-de-barrio).

## Compilación y pruebas

Para medir el rendimiento en cinco vistas del juego con Playwright y un navegador aislado, deja Vite activo y ejecuta `npm run benchmark:performance`. Genera un informe JSON y capturas en `work/performance/`. Consulta el método, los requisitos y los resultados en [rendimiento y medición](docs/rendimiento.md).

Para generar la versión de producción y verla localmente:

```sh
npm run build
npm run preview
```

La compilación se genera en `dist/`. Abre la dirección que muestre el comando de previsualización.

Las pruebas de navegador con Playwright y su instalación se explican en [docs/testing.md](docs/testing.md). Incluyen creación del personaje, fabricación, ayuda, inventario y pausa. Antes de ejecutarlas, instala Chromium como indica esa guía.

Para revisar una animación del jugador cuadro a cuadro, `tools/animacion/tiras.mjs` toma tiras de fotogramas en la sala con un Vite ya abierto y mide tirones y patinaje de los pies; el uso está en [salto, caída y aterrizaje](docs/animacion-salto.md#medir).

Para ejecutar las pruebas con el runner de Node.js:

```sh
npm test
```

Las pruebas automatizadas cubren colisiones, cámaras, visibilidad de edificios, suelos, navegación de peatones, tráfico, bus, supervivencia, migración de partidas guardadas, ampliación de la ciudad, rendimiento y carga inicial. Los carros circulan a 10–14 m/s en rectas libres (el doble que antes); el bus conserva sus 5 m/s y los semáforos completan su ciclo en 36 segundos, con 14 segundos de verde por eje, 3 de amarillo y 1 de despeje. El tráfico permite cruces simultáneos compatibles, mantiene la prioridad entre giros que se cortan y usa aceleración, frenado y reacción progresivos. Se comprueba su circulación durante diez minutos simulados y, con la flota montada como en una partida, en cinco semillas de cinco minutos, además del paso compartido con el bus y la carrocería dentro de la calzada al girar. La flota sigue el reloj de la ciudad (pico de mañana y tarde, mediodía ocupado y madrugada floja) y las pruebas la corren en la densidad normal y en la máxima, ambas a la hora pico. Las pruebas de arranque verifican que la partida espere modelos, shaders y GPU, que un fallo impida comenzar una partida incompleta y que la espera no contamine las estadísticas de FPS. Las pruebas de modelos importados comprueban las dimensiones de los nueve GLB reales, el uso compartido de recursos, el desvanecimiento del bus y los estados de construcción del cambuche. La reserva de materiales se comprueba contra todas las recetas, también tras reponerse las bolsas, con protección de objetos cuando el costal está lleno.

## Estructura

El archivo [AGENTS.md](AGENTS.md) reúne el contexto técnico, los comandos de trabajo, los puntos de entrada y las decisiones que deben conservarse al continuar el desarrollo. La procedencia de las integraciones está documentada en [modelos importados](docs/modelos-importados.md) e [integración de funcionalidades](docs/integracion-cristian.md). Los iconos de objetos de la mesa de fabricación, el inventario y la barra rápida, con sus autores, se detallan en [iconos de objetos](docs/iconos.md).

```text
src/
  core/        Bucle del juego, renderizado, cámara y entrada
  entities/    Jugador y objetos interactivos
  systems/     Supervivencia, inventario, tráfico, guardado y colisiones
  world/       Distrito, edificios, terreno y navegación
  character/   Modelos y apariencia del personaje
  ui/          Interfaz, menús y creador de personaje
  data/        Objetos, talentos y construcción
public/        Modelos y audio
tests/         Pruebas automatizadas
docs/images/   Capturas del juego
```

## Tecnologías

JavaScript con módulos ES, Three.js para el mundo 3D, Vite para desarrollo y compilación y Howler para el audio.

## Recursos de terceros

El personaje realista usa assets de [MakeHuman Community](https://static.makehumancommunity.org/assets/assetpacks/index.html), en su mayoría CC0. El gorro de lana es *knitted hat 01* de **Mindfront**, publicado bajo CC-BY en el pack [Hats 03](https://static.makehumancommunity.org/assets/assetpacks/hats03.html). Ver `docs/personaje-piezas.md`.

## Integración del original (21 de octubre de 2026)

Integra los cambios de `juanagogo/bazuko` hasta `77f66bd`: radio AM/FM sintetizada con pilas y guardado, movimiento con inercia, ajustes de cámara al correr, humedad del asfalto y nuevas mecánicas de abstinencia, alucinaciones y reacción de peatones a proyectiles. Conserva el tráfico, los modelos, el cambuche, los sonidos y las optimizaciones de esta versión. La radio respeta volumen general, silencio y pausa; el asfalto húmedo se desactiva en calidad baja. Véase [la nota de integración](docs/integracion-upstream.md).

### Animaciones del personaje

El personaje realista usa movimientos de Quaternius exportados con ActionForge para buscar, pedir, consumir, agacharse y lanzar. Andar, correr y estar de pie se hornean una vez por cuerpo mezclando un andar erguido con Sad Walk y Running de Mixamo, en varias familias de paso. Encima va una capa de postura y forma de llevar el cuerpo, en el modelo completo y en el liviano: manos en los bolsillos, sentarse, hablar por teléfono, una caída con brazos y piernas. Quien no la usa no paga nada. La mezcla caminar/correr mantiene una fase compartida y ajusta la cadencia a la zancada real, con movimiento secundario de torso y peso. Salto, aterrizaje, puñetazo, reacción y natación se articulan sobre cada esqueleto sin modificar los clips compartidos. El salto sigue el vuelo físico, incluso mientras se corre: parado se agacha antes de subir, corriendo la zancada sigue en el aire hasta la próxima pisada, y el aterrizaje es más hondo cuanto más alto se cae; desde unos 2,3 m de caída (del todo desde unos 3 m) es un golpe fuerte que frena la marcha y deja al personaje un instante en sentadilla, con una mano hacia el piso. La cámara acompaña el salto y la caída con resortes, y el arco y el golpe son los mismos a cualquier FPS. Ver [salto, caída y aterrizaje](docs/animacion-salto.md). Cada arma y paso del combo define su preparación, impacto y recuperación; el contacto respeta distancia, orientación, altura y obstáculos. Un peatón puede devolver el golpe o huir mientras le quede salud. A cero, su caída termina en una pose que también conserva el modelo lejano. El banco base de gestos tiene ocho clips. Un segundo banco aporta la guardia, el cruzado y la reacción del torso. [Procedencia y adaptación](docs/animaciones-actionforge.md).

La sala tiene un banco de revisión independiente con nueve clips de **Mixamo preparados en Blender**, incluidos Old Man Idle y Sad Walk para una postura cansada y contenida. Se abre con `sala.html?prueba=personaje&animaciones=mixamo-preview` o con el selector **Mixamo + Blender**. Conserva las duraciones originales de los gestos y permite comparar con el banco actual. Para probarlos en la ciudad, abrir `/?animaciones=mixamo-preview`; comer y agacharse se complementan con ActionForge. La entrada habitual del juego usa solo tres de esos clips, recortados. Consulta la [selección de clips, dónde se usa Mixamo y el proceso de Blender](tools/personaje/MIXAMO.md).

Jugador y peatones usan los mismos materiales de calle, con su modelo completo y con el liviano: piel curtida por el sol, mugre y barba de días según el desgaste, y ropa de un color propio por persona (`look.real.tonos`), lisa, a rayas o de franela. Con lluvia todos se oscurecen y brillan algo. Es una aproximación global, sin distinguir quién está bajo techo. En la sala, **Ver rostro** y **Cuerpo completo** acercan la cámara para revisar piel, barba y ropa, y **Mojar con lluvia** alterna seco y mojado. `&aspecto=realista` solo fuerza el modelo realista en esos enlaces. Consulta [materiales, recurso editable y coste](tools/personaje/MATERIALES_CALLE.md).

### Parque del Lago y viaducto

La ampliación al sur, desde Z 222, añade un lago de unos 100 × 52 metros, senderos, bancas y arbolado. Su orilla baja gradualmente hasta un fondo de 6 m. El jugador puede entrar andando, saltar al agua, nadar con **WASD** y regresar a tierra por cualquier orilla gradual; **Shift** acelera el nado y consume energía. Sin energía sigue siendo posible nadar normalmente. Las ondas, salpicaduras, brazadas y flotación se detienen en pausa y modo foto. Los peatones y el GPS conservan sus rutas terrestres. El fondo coincide con las consultas físicas y los pilares llegan hasta él. Un único puente de asfalto cruza el lago y rodea la Torre Colpatria por el oriente, desde Z 15,43 hasta Z 318. Alcanza 7,82 metros de altura en Z 39 y conserva esa cota hasta Z 280, donde comienza la rampa sur.

El puente mantiene 14 metros de ancho real en todo el recorrido, medidos perpendicularmente a su eje. Sus curvas tienen un radio más amplio y bordes paralelos, sin ensanchamientos locales. La llegada norte está centrada en X 75. El concreto queda bajo el asfalto, sin superficies superpuestas. Los buses ajustan altura e inclinación al tablero y sus colisiones siguen la carrocería. El jugador puede caminar sobre el puente o por las calles inferiores.

### Avenida, comercios y Torre Colpatria

La Caracas alterna edificios de dos a seis pisos y tiene una pasarela en Z 8, con 6,4 metros libres sobre la calzada. La gasolinera en X 154, Z 102 incluye marquesina roja, cuatro surtidores, tienda y tótem. El mercado Doña Inés, junto a X 53, Z 162, tiene fachada blanca, franjas verdes y vitrinas. En la gasolinera puedes reparar un carro bajo la marquesina. Los interiores de ambos locales son decorativos.

La Torre Colpatria estilizada mide 112 metros de alto y tiene una planta de 24 × 26 metros en X 81, Z 168. La acompaña un anexo gris de 22 metros de alto, con columnas y locales. Sus franjas amarillas, azules y rojas se iluminan de noche sin añadir luces dinámicas. El viaducto rodea el conjunto y deja libres los edificios.

Cada entrada a la partida comienza a las 22:00 y con llovizna, también al continuar un guardado. Se conserva el día y el progreso; después el reloj y el clima siguen sus ciclos normales.

### Estación Portal del Centro

La avenida se prolonga 74 metros hacia el norte, sin desplazar las coordenadas anteriores. La nueva estación Portal del Centro ocupa una isla central de 4 × 40 metros, centrada en X 75, Z −30, con rampas de acceso de 8 metros en ambos extremos. Su diseño propio incluye estructura metálica gris, paneles de vidrio, cubierta, bancas, señalización y accesos laterales de embarque. Se puede recorrer a pie y localizar su entrada en el radar; sustituye el modelo anterior de estación.

Dos buses recorren la troncal en sentidos opuestos, cada uno en su carril. Ambos paran cuatro segundos en la estación y comparten el viaducto, con carriles paralelos en las curvas. Mantienen colisiones, motores y estados de marcha independientes.

El rodeo de Colpatria usa un eje con transiciones de curvatura suaves entre Z 80 y Z 260. Las barandas, el asfalto y el tablero comparten bordes a distancia perpendicular constante del eje. Los carriles de ambos sentidos siguen ese mismo trazado; el corredor del lago y sus consultas de altura acompañan la curva.

### Ilustraciones de la pantalla de carga

La pantalla no da cifras: BAZUKO se va escribiendo con cada etapa terminada, y el lector de pantalla recibe la etapa y el avance. El avance representa trabajo completado, no bytes descargados ni tiempo restante. Personajes, vehículos y mobiliario avanzan en una cola compartida de hasta seis tareas; las instancias siguen reutilizando los modelos descargados. El cuerpo y las prendas del personaje se solicitan en paralelo. Las actualizaciones de progreso y la subida de texturas a la GPU ceden fotogramas por presupuesto de tiempo, evitando pausas fijas por cada instancia o lote de texturas. La partida y los FPS empiezan después de preparar texturas, shaders y GPU.

La carga imprime una pareja de fondo y personaje, elegida al azar sin repetir la anterior, en semitono de una sola tinta sobre cartón. Se imprime una vez, sin cambio de pareja ni movimiento, y solo se reimprime si cambia el tamaño de la pantalla. Si una imagen falla, queda el cartón con la palabra. Las ilustraciones se solicitan con prioridad baja para favorecer los recursos del juego y nunca retrasan la partida; al cerrar la carga o abrir el creador se cancela la espera pendiente.

Las imágenes WebP están en `public/images/pantalla-carga/`: `fondo_pantalla_carga_N.webp` y `personaje_pantalla_carga_N.webp`, con transparencia en el personaje. Los números disponibles se declaran en `src/ui/loading-artwork.json`; al añadir otra pareja, añadir allí su número.

Un edificio de cinco pisos, con planta de 12 × 12 metros y 16,6 metros de alto, ocupa X 75, Z 125, junto al viaducto: fachada de ladrillo, ventanas, puerta y azotea, con colisión sólida y sin acceso interior.

Las antiguas franjas rojas a nivel del suelo bajo el viaducto se convierten en pasto; se conservan las calles transversales, las rampas, los edificios y el lago. Las marcas de cruce no se pintan sobre el césped.

### Variedad de edificios

Veinte solares de casas genéricas se sustituyen por edificios de 3 a 30 pisos, repartidos entre los sectores de la ciudad. Se conservan las casas bajas y los hitos existentes. Los cinco diseños combinan ladrillo con balcones, concreto con bandas horizontales, marcos verticales, coronaciones retranqueadas y esquinas acristaladas, con iluminación nocturna en ventanas. Las torres de mayor altura ocupan solares de al menos 12 × 12 metros; no invaden calles, parques ni el viaducto.

La distribución es determinista. Sus colisiones llegan a la altura de cada edificio y conservan el sistema de ocultación de paredes, la agrupación por sectores y texturas pequeñas compartidas, sin nuevas luces dinámicas.
