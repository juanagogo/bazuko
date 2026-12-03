const ANGULO_PARQUEO = .55;       // radianes en las ruedas delanteras
const ACELERACION_LATERAL = 12;   // m/s², limita la curvatura que pide el teclado al ganar velocidad
const TIEMPO_CAMBIO = .22;        // segundos detenido antes de empujar en el sentido contrario
const VELOCIDAD_PARADA = .025;    // m/s, tolerancia de los neumáticos al detenerse

/** Volante y pedales del jugador, compartidos durante la carga y los subpasos del chasis. */
export class MandosCarro {
  constructor(batalla) {
    this.batalla = batalla;
    this.giro = 0;
    this.motor = 0;
    this.freno = 0;
    this._cambio = 0;
    this._espera = 0;
  }

  actualizar(dt, velocidad, acelerador, direccion, frenoMano) {
    // La tecla recorre el volante en unos 0,3 s. Al soltar vuelve al centro un poco más deprisa.
    const radio = this.batalla / Math.tan(ANGULO_PARQUEO) + velocidad * velocidad / ACELERACION_LATERAL;
    const limite = Math.atan(this.batalla / radio);
    const paso = (direccion ? 3.2 : 5.5) * Math.max(limite, Math.abs(this.giro)) * dt;
    this.giro += Math.max(-paso, Math.min(paso, direccion * limite - this.giro));

    const sentido = Math.sign(acelerador);
    const velocidadEnEseSentido = sentido * velocidad;
    if (velocidadEnEseSentido < -VELOCIDAD_PARADA) {
      this._cambio = sentido;
      this._espera = TIEMPO_CAMBIO;
    } else if (sentido !== this._cambio || velocidadEnEseSentido > VELOCIDAD_PARADA) {
      this._cambio = 0;
    } else if (this._cambio) {
      this._espera -= dt;
      if (this._espera <= 0) this._cambio = 0;
    }
    this.freno = this._cambio ? Math.abs(acelerador) : 0;
    this.motor = this.freno || frenoMano ? 0 : acelerador;
    return this;
  }
}
