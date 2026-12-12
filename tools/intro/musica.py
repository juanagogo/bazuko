"""La primera ruta. Música y ambiente originales para los 26,4 segundos de la intro.

Ejecutar `python3 tools/intro/musica.py` con NumPy y FFmpeg en PATH.
Los únicos audios preexistentes son las cuatro tomas Opus de public/audio.
El máster es intermedio y se genera en work/intro/musica.wav.
"""

from pathlib import Path
from os import environ
import re
import subprocess

import numpy as np


ROOT = Path(__file__).resolve().parents[2]
OUTPUT = ROOT / environ.get("ENTREGA", "work/intro") / "musica.wav"
SR = 48_000
METRO, TRANSMI, LAGO, MERCADO, PLAZA, BUSETA, CHATO = 2.4, 6, 9.6, 12.6, 16.2, 19.8, 22.2
DURATION = 26.4
N = round(DURATION * SR)
TAU = np.pi * 2
random = np.random.default_rng(1991)
mix = np.zeros((N, 2))
send = np.zeros(N)


def clock(duration):
    return np.arange(round(SR * duration)) / SR


def smooth(x):
    y = np.clip(x, 0, 1)
    return y * y * (3 - 2 * y)


def gate(t, attack, release):
    return smooth(t / attack) * smooth((t[-1] - t) / release)


def band(x, low, high):
    """Filtro suave sin retardo para la síntesis fuera de línea."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    curve = (1 + (low / (f + 1e-6)) ** 4) * (1 + (f / high) ** 4)
    return np.fft.irfft(np.fft.rfft(x) / np.sqrt(curve), n=len(x))


def rms(x):
    return np.sqrt(np.mean(x * x))


def noise(t, low, high, rng=random):
    x = band(rng.standard_normal(len(t)), low, high)
    return x / rms(x)


def put(start, x, gain, pan=0, room=0):
    i = round(start * SR)
    region = slice(i, i + len(x))
    angle = (pan + 1) * np.pi / 4
    y = x * gain
    mix[region, 0] += (y * np.cos(angle))[:N - i]
    mix[region, 1] += (y * np.sin(angle))[:N - i]
    send[region] += y[:N - i] * room


def string(note, length, metal, cents, bend):
    # La fuerza sobre el puente depende de dónde se pulsa la cuerda. Los parciales
    # agudos se estiran por la rigidez y pierden energía antes que la fundamental.
    f = 440 * 2 ** ((note - 69 + cents / 100) / 12)
    t = clock(length)
    pick = random.uniform(.092, .155) if metal else random.uniform(.104, .198)
    phase = TAU * f * (t + .00032 * (1 - np.exp(-t * 18))
                       - bend * .0019 * (1 - np.exp(-t * 40))
                       + .00004 * smooth(t / .34) * np.sin(t * 31))
    transient = .62 * np.exp(-88 * t)
    y = np.zeros_like(t)
    for h in range(1, min(int(13500 / f), 39) + 1):
        freq = f * h
        body = .55 + sum(amp / (1 + ((freq - center) / width)**2)
                          for center, width, amp in ((105, 20, .67), (198, 29, .7),
                                                     (365, 62, .5), (540, 90, .29),
                                                     (1120, 160, .39), (2560, 390, .46)))
        strength = np.sin(np.pi * h * pick) / (np.sin(np.pi * pick) * h)
        bright = 1 + (freq / (4700 if metal else 1900)) ** 1.5
        decay = 1.63 + freq * .0018 + h ** 1.35 * (.24 if metal else .38)
        stretch = np.sqrt(1 + (h * h - 1) * (.000053 if metal else .000013))
        y += (body * strength * h**(-.44) / bright * random.uniform(.66, 1.24)
              * (1 + h * transient) * np.exp(-decay * t)
              * np.sin(h * stretch * phase + random.uniform(-2, 2)))
    # Púa, uña, y el pequeño golpe de la mano sobre la tapa.
    y /= rms(y[:2400])
    y += (.31 * noise(t, 1600, 6900) + .63 * noise(t, 160, 820)) * np.exp(-t * 95)
    return y * gate(t, .0016, min(.085, length / 3))


def tiple(start, note, length, level, bend=0):
    # Tres cuerdas por orden. En los bordones la del centro suena a la octava baja.
    for pitch, offset, cents, pan, gain in ((note, 0, -3.8, -.22, .72),
                                           (note - 12, .0035, .6, -.04, 1.58),
                                           (note, .0102, 6.5, .19, .56)):
        x = string(pitch, length + .11, True, cents + random.uniform(-1.3, 1.3), bend)
        put(start + offset * random.uniform(.72, 1.53), x, level * gain * .053, pan, .34)


def guitar(start, notes, length, level, delay=.013):
    for i, note in enumerate(notes):
        pos = start + (i + random.uniform(0, .27)) * delay
        x = string(note, length + .02, False, random.uniform(-4, 4), 0)
        put(pos, x, level * random.uniform(.056, .074), .49 if note >= 52 else -.44, .18)


def bass(start, note, length, level):
    t = clock(length)
    f = 440 * 2 ** ((note - 69) / 12)
    p = TAU * f * (t + .0012 * (1 - np.exp(-48 * t)))
    x = np.sin(p) + .46 * np.sin(2 * p) * np.exp(-3 * t) + .17 * np.sin(3 * p) * np.exp(-6 * t)
    put(start, np.tanh(x) * np.exp(-1.85 * t) * gate(t, .012, .095), .328 * level)


def opening_and_return():
    # 6/8 a 100 negras con puntillo por minuto. La pregunta del amanecer vuelve
    # sobre los dos caminantes. La última nota cae al completar la O del título.
    # Mi menor, Do maj7, Sol/Si, Re6, La menor, Si7 y Mi menor con novena.
    starts = (0, 1.2, BUSETA, 21, CHATO, 23.4, 24.6)
    chords = ((40, 47, 54, 55, 59), (48, 52, 55, 59), (47, 55, 59, 62),
              (50, 54, 59, 62), (45, 52, 55, 60), (47, 51, 57, 60), (40, 47, 52, 55, 59, 66))
    for i, (start, chord) in enumerate(zip(starts, chords)):
        guitar(start + .023, chord, 1.69 if i == 6 else .98, .8, .021 if i in (0, 6) else .012)
        if 1 <= i <= 5:
            guitar(start + .40, chord[-3:][::-1], .105, .52, .009)
            guitar(start + .804, chord[-3:], .21 if i != 5 else .12, .62)

    for event in ((.035, 40, 1.09, .56), (1.21, 36, .98, .63),
                  (19.81, 35, .49, .91), (20.41, 43, .32, .78), (20.81, 45, .18, .61),
                  (21.02, 38, .72, .93), (21.83, 42, .35, .71),
                  (22.21, 33, .54, 1), (22.82, 40, .49, .92),
                  (23.41, 35, .69, .98), (24.21, 35, .26, .81), (24.62, 28, 1.68, 1.14)):
        bass(*event)

    # El comienzo Si–Mi–Re vuelve sobre el plano de los dos caminantes.
    for event in ((.11, 71, .56, .94), (.415, 76, .42, 1, 1), (.817, 74, .211, .79),
                  (1.026, 71, .25, .7), (1.216, 67, .56, .93), (1.677, 66, .093, .5),
                  (1.802, 67, .21, .77), (2.017, 64, .35, .69),
                  (19.812, 62, .51, .82), (20.215, 67, .19, .61), (20.418, 71, .36, .82),
                  (20.811, 69, .44, .92, 1), (21.412, 66, .37, .72), (21.836, 69, .17, .66),
                  (22.014, 71, .175, .8), (22.217, 76, .54, 1.03, 1), (22.614, 74, .2, .79),
                  (22.821, 72, .32, .91), (23.208, 69, .21, .76),
                  (23.42, 71, .32, .91), (23.793, 71, .158, .58), (24.007, 69, .165, .78),
                  (24.223, 66, .21, .76), (24.435, 63, .18, .65),
                  (24.636, 64, 1.66, .97), (24.741, 71, 1.52, .95)):
        tiple(*event)
    for event in ((.43, 67, .48, .49), (19.817, 71, .39, .38),
                  (22.238, 72, .35, .43), (24.677, 67, .97, .42)):
        tiple(*event)


def leather(pos, level, rim=False):
    # Parche de dos tamaños con modos inarmónicos y una bajada rápida al soltar.
    t = clock(.28 if rim else .43)
    f = random.uniform(215, 230) if rim else 68
    p = TAU * f * (t + (.002 if rim else .021) * (1 - np.exp(-t * 96)))
    decay = 28 if rim else 12
    x = sum(a * np.sin(r * p) * np.exp(-t * decay * r**.8)
            for a, r in ((1, 1), (.56, 1.59), (.36, 2.14), (.21, 2.93)))
    x += noise(t, 870, 5100) * np.exp(-t * 54) * (.78 if rim else .14)
    x += noise(t, 290, 1190) * np.exp(-t * 27) * .26
    put(pos, np.tanh(x) * gate(t, .002, .05), level * (.195 if rim else .32),
        -.18 if rim else 0, .15 if rim else .06)


def rhythm(start, intensity, double):
    leather(start, intensity)
    leather(start + .607, intensity, True)
    leather(start + .633, intensity * .46, True)
    leather(start + .99, intensity * .45, True)
    if double:
        leather(start + .793, intensity * .72)
    # Guache en seis corcheas por compás, contra los tres acentos de la guitarra.
    for j, accent in enumerate((.68, .31, .46, .83, .42, .52)):
        t = clock(.164)
        seeds = noise(t, 4900, 11500) * (1 + .48 * noise(t, 24, 137))
        pulse = np.exp(-t * random.uniform(26, 37)) * gate(t, .022, .04)
        put(start + j * .20 - random.uniform(.010, .026), seeds * pulse,
            intensity * accent * .049, .46, .11)


def first_and_last_beats():
    for i, start in enumerate((1.2, BUSETA, 21, CHATO, 23.4)):
        rhythm(start, (.42, .88, 1, .95, .85)[i], i in (1, 2, 4))
    leather(24.62, .89)

    # Roce de los dedos contra el entorchado al cambiar de posición.
    for pos, scale in ((1.064, .54), (2.264, .8), (22.045, 1.08), (23.251, .83), (24.46, .51)):
        t = clock(.142)
        pressure = np.sin(np.pi * t / t[-1]) ** 2
        phase = np.cumsum(TAU * (780 + (410 + 67 * noise(t, 43, 140)) * pressure) / SR)
        sound = noise(t, 400, 4300) + .36 * np.sin(phase) + .28 * np.sin(phase * 2)
        put(pos, sound * pressure, .009 * scale, .32, .25)


def flute(start, note, duration, level):
    # Aire en el borde de la embocadura, portamento inicial y vibrato que tarda
    # en aparecer. La misma respiración modula la afinación y la intensidad.
    t = clock(duration)
    f = 440 * 2 ** ((note - 69) / 12)
    breath = noise(t, 1, 14)
    pitch = 1 - .025 * np.exp(-t * 58) + .0018 * breath
    pitch += .0055 * smooth(t / .32) * np.sin(t * 31)
    p = np.cumsum(TAU * f * pitch / SR)
    x = np.sin(p) + .28 * np.sin(2 * p) + .10 * np.sin(3 * p)
    x += .073 * noise(t, 1700, 5100) + .20 * np.exp(-t * 28) * noise(t, 850, 2800)
    put(start, x * (1 + .07 * breath) * gate(t, .06, .135), level * .085, -.21, .49)


def journey():
    # El bajo sube por grados hacia el metro, marca las síncopas del articulado
    # y vuelve a entrar anticipado después del medio compás de aire del lago.
    for beat in ((2.41, 35, .95, .7), (3.61, 36, .51, .8), (4.22, 40, .43, .7),
                 (4.81, 38, .56, .9), (5.43, 42, .38, .66),
                 (6.01, 43, .45, .94), (6.59, 38, .34, .78), (7.02, 43, .15, .62),
                 (7.21, 42, .6, .95), (7.99, 38, .28, .84), (8.41, 40, .57, 1),
                 (9.03, 35, .34, .81), (9.61, 36, 1.17, .65), (10.82, 38, 1.1, .61),
                 (12.02, 42, .54, .65), (12.59, 43, .46, .89), (13.21, 38, .35, .8),
                 (13.61, 35, .16, .63), (13.82, 36, .54, .94), (14.39, 40, .33, .83),
                 (14.81, 43, .16, .64), (15.01, 38, .54, .98), (15.62, 45, .32, .8),
                 (16.21, 40, 1.17, .67), (17.4, 33, .8, .71), (18.23, 40, .34, .65),
                 (18.61, 38, .53, .82), (19.21, 42, .39, .76)):
        bass(*beat)

    for start, chord, pulse in (
        (METRO, (47, 55, 59, 62), .52), (3.6, (48, 52, 55, 59), .68),
        (4.8, (50, 54, 59, 62), .82), (TRANSMI, (43, 50, 55, 59, 64), .97),
        (7.2, (42, 50, 57, 62), .96), (8.4, (40, 47, 55, 59, 66), .88),
        (LAGO, (48, 52, 55, 59, 62), 0), (10.8, (50, 57, 62, 64), 0),
        (MERCADO, (43, 50, 55, 59, 64), .78), (13.8, (48, 52, 55, 59, 62), .94),
        (15, (50, 54, 57, 60), 1), (PLAZA, (40, 47, 55, 59, 62), 0),
        (17.4, (45, 52, 55, 60), .4), (18.6, (50, 54, 57, 62), .65)
    ):
        if not pulse:
            guitar(start + .01, chord, 1.19, .7, .099)
            guitar(start + .827, chord[-2:][::-1], .36, .54, .091)
            continue
        rhythm(start, pulse, start in (3.6, 6, 8.4, 13.8, 15, 18.6))
        guitar(start + .016, chord, .93, .69, .014)
        guitar(start + .397, chord[-3:][::-1], .129, .48, .009)
        guitar(start + .815, chord[-3:], .23, .56)
        if MERCADO <= start < PLAZA:
            guitar(start + 1.013, chord[-3:][::-1], .087, .44, .007)
            leather(start + .416, .39, True)
    guitar(12.006, (42, 50, 57, 62), .57, .75, .031)

    # En el tren se encadenan terceras ascendentes. Un silencio deja pasar la
    # junta de riel. En el articulado el Si–Mi–Re inicial reaparece transportado.
    for section, phrase in (
        (METRO, ((.02, 62, .53, .83), (.39, 67, .32, .71), (.612, 71, .52, .9),
                 (.99, 74, .24, .76), (1.216, 76, .58, .95, 1), (1.63, 74, .25, .74),
                 (2.015, 71, .29, .84), (2.23, 67, .16, .68), (2.43, 66, .37, .86),
                 (2.67, 69, .18, .73), (2.84, 71, .31, .8), (3.43, 74, .24, .78))),
        (TRANSMI, ((.031, 79, .38, .94, 1), (.42, 78, .24, .76), (.629, 74, .41, .95),
                   (1.017, 71, .18, .68), (1.21, 69, .53, .91), (1.78, 66, .22, .71),
                   (2.018, 69, .31, .72), (2.414, 71, .44, .85), (2.73, 76, .36, .91, 1),
                   (3.01, 74, .27, .73), (3.224, 71, .52, .86))),
        (LAGO, ((.82, 67, .52, .57), (1.62, 69, .4, .48), (2.23, 74, .23, .62),
                (2.44, 69, .32, .55), (2.8, 66, .18, .65))),
        (MERCADO, ((.02, 67, .41, .72), (.398, 71, .19, .82), (.608, 74, .33, .92),
                   (.814, 71, .17, .62), (.998, 67, .22, .76), (1.218, 76, .43, 1, 1),
                   (1.612, 74, .23, .77), (1.808, 72, .19, .88), (2.029, 71, .21, .69),
                   (2.234, 67, .15, .6), (2.413, 69, .39, .84), (2.784, 72, .22, .79),
                   (3.01, 74, .39, .98), (3.408, 78, .26, .74))),
        (PLAZA, ((.021, 79, .91, .9, 1), (.835, 76, .64, .72), (1.201, 72, .54, .82),
                 (1.61, 69, .52, .69), (2.401, 74, .58, .89), (2.821, 69, .22, .7),
                 (3.018, 66, .3, .81), (3.404, 64, .19, .67)))
    ):
        for offset, *notes in phrase:
            tiple(section + offset, *notes)
    # La flauta recoge el motivo sobre el lago. En la plaza contesta en contrapunto.
    for line in ((9.68, 71, .55, .93), (10.137, 76, .77, .97), (10.801, 74, .8, .96),
                 (11.525, 69, .5, .77), (11.946, 66, .58, .69),
                 (16.26, 71, .74, .61), (16.89, 67, .55, .6), (17.368, 64, .86, .65),
                 (18.185, 69, .61, .63), (18.727, 66, .66, .54)):
        flute(*line)


def sample(name):
    path = ROOT / "public/audio" / (name + ".opus")
    data = subprocess.check_output(["ffmpeg", "-v", "error", "-i", path,
                                    "-ar", str(SR), "-ac", "2", "-f", "f32le", "-"])
    return np.frombuffer(data, "<f4").reshape((-1, 2))


def street():
    # Una misma toma de la calle abre y cierra el viaje.
    t = clock(9)
    city = sample("city_atmosphere_soun")
    gain = np.interp(t, [0, 1.7, 3.6, 5.1, 7, 8.5], [.25, .13, .21, .24, .11, .19])
    for i in range(2):
        lane = np.interp(t, np.linspace(0, t[-1], len(city)), city[:, i])
        bed = band(lane, 110, 5100) * gain
        mix[:len(t), i] += bed * (1 - smooth((t - METRO) / .9))
        mix[-len(t):, i] += bed * smooth((t - 1.45) / .9)

    # Leer la cinta a tiempo de emisión. El sonido tarda según la distancia y
    # baja de tono al alejarse. El motor pasa frente a cámara a los 21,15 s.
    bus = sample("bus_vehicle_drivin").mean(axis=1)
    t = clock(3.65)
    along = (t - 2.1) * 10.7
    distance = np.hypot(3, along)
    engine = np.interp((1.2 + t - distance / 343) * SR, np.arange(len(bus)), bus)
    tires = noise(t, 400, 3700) * .028
    put(BUSETA - .75, (band(engine, 63, 5900) + tires) * gate(t, .91, .59),
        .47 * (3 / distance)**.87, .8 * along / distance, .12)

    steps = sample("Sounds_of_a_steps").mean(axis=1)
    for i, ms in enumerate((215, 605, 995, 1385, 1785, 2185, 2575)):
        hit = steps[ms * 48:(ms + 270) * 48]
        hit = band(hit, 90, 4900) * gate(clock(.27), .005, .06)
        pan = .32 + .11 * min(i, 2) + .04 * (-1)**i
        put(CHATO + .13 + i * .6, hit / np.abs(hit).max(), .139 - i * .013, pan, .13)


def marker():
    # Variaciones de presión por letra, con un trazo continuo en la U y la O.
    times = (23.10, 23.42, 23.67, 23.91, 24.16, 24.43, 24.75)
    for i, strokes in enumerate((3, 3, 3, 1, 3, 1)):
        t = clock(times[i+1] - times[i] - .027)
        pulse = np.sin(np.pi * strokes * t / t[-1]) ** 2
        rub = noise(t, 900, 4100) + .68 * noise(t, 360, 980)
        rub *= .27 + .73 * pulse + .11 * noise(t, 7, 105)
        squeak = np.cumsum((1330 + 265 * pulse + 156 * noise(t, 7, 44)) * TAU / SR)
        x = rub + .21 * pulse * np.sin(squeak)
        put(times[i], x * gate(t, .012, .022), .0105, -.59 + .095 * i, .045)


def ring(start, duration, freq, modes, gain, pan, room):
    """Resonancias de los objetos golpeados, cada parcial con su propio decaimiento."""
    t = clock(duration)
    y = sum(amp * np.sin(TAU * freq * ratio * t) * np.exp(-t * decay)
            for ratio, amp, decay in modes)
    put(start, y * gate(t, .001, duration * .18), gain, pan, room)


def metro():
    # La cámara acompaña al tren hasta quedar delante de la cabina. La
    # tracción se centra poco a poco y los vagones se extienden a la derecha.
    t = clock(4.01)
    near = smooth(t / 3.66)
    rpm = 73 + 38 * near - 10 * smooth((t - 3.37) / .48) + .4 * noise(t, 1, 8)
    p = np.cumsum(TAU * rpm / SR)
    motor = np.sin(p) + .64 * np.sin(2 * p) + .43 * np.sin(4 * p + .5 * np.sin(p))
    motor += .29 * np.sin(8 * p) + .15 * np.sin(12 * p)
    rail = noise(t, 54, 310) + .52 * noise(t, 420, 2100)
    rail += .24 * np.sin(15 * p + 2 * noise(t, 3, 60)) * (1 + .44 * noise(t, 1, 14))
    rail *= 1 + .28 * np.sin(p / 8.3)
    level = gate(t, 1.34, .32) * (.16 + .84 * near**2)
    put(METRO - .19, motor, .036 * level, -.39 + .24 * near, .13)
    put(METRO - .19, rail, .036 * level, .52 - .29 * near, .13)
    for side in (-1, 1):
        put(METRO - .19, noise(t, 710, 6400), .012 * level**2, side * .84)

    # Dos ejes por conjunto. La junta más cercana se oye a los 5,60 s.
    modes = ((1, 1, 29), (2.46, .82, 34), (5.62, .47, 22), (11.39, .32, 47))
    for n, delay in enumerate((3.02, 3.93, 4.79, 5.60)):
        for offset, weight in ((0, 1), (.139, .72)):
            hit = delay + offset
            pan = .53 - n * .21
            gain = (.22, .37, .65, 1)[n] * weight
            ring(hit, .24, 127, modes, .094 * gain, pan, .19)
            strike = clock(.14)
            x = noise(strike, 490, 4600) * np.exp(-strike * 88) * gate(strike, .001, .02)
            put(hit, x, .087 * gain, pan, .17)
            # El golpe vuelve amortiguado desde el techo del andén.
            put(hit + .048, band(x, 260, 1700), .026 * gain, -.56, .12)

    # En la otra orilla del lago el mismo viaducto se intuye en la distancia.
    far = band((motor + rail)[:SR * 2], 115, 1310)
    put(LAGO + 1.02, far, .010 * gate(clock(2), 1.63, .28), np.linspace(.22, -.38, len(far)), .31)


def articulated():
    # La cámara sigue la cabina del B12 desde el corte y luego sube. Al ganar
    # altura se oye también el segundo articulado desde el carril opuesto.
    diesel = sample("car_idling_at_a_traf_bus").mean(axis=1)
    t = clock(3.95)
    u = (t - .16) / 3.6
    rise, curve, cross = smooth((u - .355) / .725), smooth(u / .52), smooth((u - .59) / .41)
    wide = curve * (1 - rise)
    along = 5.16 + .2 * curve - 5.45 * rise + .93 * wide
    side = 2.4 + 2.4 * curve + 9.7 * rise - .52 * wide
    height = .68 + .37 * curve + 10 * rise + 8.4 * cross
    dist = np.hypot(np.hypot(along, side), height)
    rate = 1.41 - .042 * rise
    engine = np.interp(np.cumsum(rate), np.arange(len(diesel)), diesel)
    exhaust = band(engine, 45, 2600) + .041 * noise(t, 67, 235)
    attenuation = (5.8 / dist)**1.18 * gate(t, .31, .32)
    put(TRANSMI - .16, exhaust, .415 * attenuation, -.16 - .26 * rise, .09)
    # Las llantas sobre asfalto húmedo se distinguen al rodear el frontal.
    spray = noise(t, 760, 4900) * (1 + .29 * np.sin(TAU * 3.2 * t))
    put(TRANSMI - .16, spray, (.014 + .009 * wide) * attenuation, .32 - .61 * rise, .06)
    # Los dos buses circulan a 10,2 y 11 m/s en sentidos opuestos.
    t = clock(1.27)
    along = (t - .73) * (10.2 + 11)
    distance = np.hypot(12, along)
    other = np.interp((1 + t - distance / 343) * SR, np.arange(len(diesel)), diesel)
    other = band(other, 53, 720) + .097 * noise(t, 290, 2700)
    put(TRANSMI + 2.47, other * gate(t, .72, .47), .18, .83 * np.tanh(3.8 * (t - .73)), .12)


def water(start, fountain=False):
    # Oleaje en la orilla, caída continua en la pila. Cada burbuja sube de
    # tono al desprenderse y se apaga más rápido cuanto más pequeña es.
    t = clock(3.34)
    distance = gate(t, .33, 1.35) * np.exp(-t * (.54 if fountain else .23))
    for pan in (-.71, .71):
        wash = noise(t, 570, 6300) * (1 + .33 * noise(t, 2, 81))
        wash += noise(t, 187, 860) * (.46 if fountain else .93)
        movement = 1 if fountain else .66 + .4 * np.sin(t * 6.23 + pan)
        waves = wash * movement * .011
        for _ in range(720 if fountain else 270):
            pitch = random.uniform(22 if not fountain else 29, 64)**2
            i = random.integers(0, len(t) - 3000)
            u = t[:3000]
            pop = np.sin(TAU * pitch * u * (1 + 3.4 * u)) * np.exp(-u * (70 + pitch / 15))
            waves[i:i+len(u)] += pop * random.uniform(.007, .038) * smooth(u / .0006)
        put(start - .16, waves * distance, 1, pan, .13)


def close_up():
    # Semilla aparte para conservar la interpretación y la respuesta de sala.
    rng = np.random.default_rng(276)

    # Dos tinguas a la derecha. El leve chapoteo sigue el cabeceo de lago.mjs.
    for i, pan in enumerate((.43, .71)):
        t = clock(2.38)
        stroke = (.5 + .5 * np.cos(8.4 * t + 2.2 * i))**5
        ripples = noise(t, 340, 1730, rng) + .37 * noise(t, 2200, 5100, rng)
        put(LAGO, ripples * stroke * gate(t, .38, .67), .014 - i * .005, pan, .07)

    # Reclamo corto y respuesta, con una caída áspera al final de cada sílaba.
    for delay, duration, pitch, pan, level in ((.65, .129, 1340, .43, .017),
                                               (.83, .082, 1290, .43, .013),
                                               (1.48, .157, 1080, .71, .012)):
        t = clock(duration)
        u = t / duration
        hz = pitch * (.86 + .24 * smooth(u / .28) - .39 * u**2 + .023 * noise(t, 9, 71, rng))
        p = np.cumsum(hz * TAU / SR)
        voice = np.sin(p) + .53 * np.sin(2 * p) + .24 * np.sin(3 * p)
        voice *= 1 + .24 * noise(t, 24, 96, rng)
        voice += .34 * noise(t, 1320, 4700, rng)
        put(LAGO + delay, voice * gate(t, .017, duration * .5), level, pan, .37)

    # El Chato busca los dedos, olfatea dos veces y retira la cabeza.
    for delay, length, level in ((.95, .138, .019), (1.164, .111, .015)):
        t = clock(length)
        breath = noise(t, 360, 1090, rng) + .59 * noise(t, 1170, 3500, rng)
        breath *= 1 + .21 * noise(t, 18, 64, rng)
        put(CHATO + delay, breath * gate(t, .044, .055), level, .32, .05)
    t = clock(.49)
    brush = noise(t, 170, 750, rng) + .38 * noise(t, 1400, 4900, rng)
    brush *= 1 + .32 * noise(t, 8, 52, rng)
    put(CHATO + 1.32, brush * gate(t, .16, .31), .010, .35, .06)


def market():
    # La naranja llega al platillo y rebota dos veces. Primer golpe en el
    # fotograma 384. Dos familias de modos para el cuerpo y el borde de metal.
    for delay, weight in ((.2, 1), (.31, .55), (.35, .22)):
        hit = MERCADO + delay
        ring(hit, .23, 165, ((1, 1, 43), (2.15, .38, 67)), weight * .13, -.1, .09)
        ring(hit, .59, 982, ((1, .96, 8), (1.68, .64, 10), (2.51, .51, 17), (4.18, .24, 14)),
             weight * .052, -.12, .27)

    # Murmullo de fondo sin palabras ni grabaciones vocales. En cada lado,
    # pulsos de diferente registro atraviesan dos resonancias por sílaba.
    t = clock(3.92)
    for pan in (-.73, .71):
        crowd = np.zeros_like(t)
        for _ in range(9):
            f = random.uniform(111, 218)
            pos = random.uniform(0, .29)
            while pos < 3.59:
                u = clock(random.integers(14, 31) * .01)
                pitch = f * np.linspace(*random.uniform(.79, 1.25, 2), len(u))
                phase = TAU * np.cumsum(pitch) / SR
                buzz = np.exp(9.1 * (np.sin(phase) - 1)) + random.normal(0, .042, len(u))
                a, b = random.uniform(320, 772), random.uniform(1130, 2060)
                hz = np.fft.rfftfreq(len(u), 1 / SR)
                mask = (.13 * np.exp(-((hz - 310) / 220)**2)
                        + np.exp(-((hz - a) / 105)**2)
                        + .67 * np.exp(-((hz - b) / 160)**2))
                vowel = np.fft.irfft(np.fft.rfft(buzz) * mask, n=len(u))
                i = round(pos * SR)
                crowd[i:i+len(u)] += vowel * gate(u, .04, .086) * random.uniform(.35, 1)
                pos += u[-1] * random.uniform(.87, 1.73)
        x = crowd / rms(crowd) + .31 * noise(t, 333, 5300) * (1 + .45 * noise(t, 2, 11))
        put(MERCADO - .148, x * gate(t, .73, .47), .019, pan, .21)
    footsteps = sample("Sounds_of_a_steps").mean(axis=1)
    for i, (at, side) in enumerate(((13.25, -.61), (13.72, -.31), (14.19, .04), (14.37, .62),
                                    (14.63, .29), (14.96, .16), (15.52, -.24))):
        step = footsteps[round((.21 + i * .393) * SR):][:12000]
        put(at, step * gate(clock(.25), .006, .057), .21, side, .14)


def square():
    water(PLAZA, True)
    # Mismas salidas y fases de batido que las diez palomas de plaza.mjs.
    for i, delay in enumerate((.79, .62, .54, .31, .25, .37, .58, .66, .73, .86)):
        t = clock(1.62)
        beat = 1.7 + (34 + 1.83 * np.sin(i)) * t
        down = (.5 - .5 * np.cos(beat))**4
        up = (.5 + .5 * np.cos(beat))**5
        x = noise(t, 137, 470) * (down + .27 * up)
        x += noise(t, 1900, 5200) * (.46 * down + .27 * up)
        x += noise(t, 600, 2900) * down**9 * .65
        pan = -.68 + .099 * i + .88 * smooth(t / 1.22)
        put(PLAZA + delay, x * gate(t, .05, .6) * np.exp(-t * 1.23),
            .034 if i in (3, 5) else .014, np.minimum(.9, pan), .19)
    # La fundamental de la campana anticipa el Re de la guitarra.
    bell = ((.502, .4, 1.4), (1, .51, 1.09), (1.006, .32, 1.41), (1.195, .44, 2.08),
            (1.504, .21, 2.38), (2, .76, 1.65), (2.02, .26, 1.92), (2.671, .39, 2.39),
            (3.11, .45, 3.23), (4.18, .25, 3.72), (5.37, .22, 4.33), (7.35, .11, 7.51))
    ring(18.1, 2.37, 293.66, bell, .077, .22, .72)
    clapper = ((1, 1, 22), (1.69, .8, 24), (2.44, .6, 44), (3.7, .33, 49))
    ring(18.1, .34, 893, clapper, .044, .22, .34)


def reflections():
    # Respuesta estéreo de la sala. Las reflexiones tempranas conservan el ataque,
    # después la cola se oscurece y los dos canales se difunden por separado.
    t = clock(1.9)
    size = 1 << (len(t) + N - 1).bit_length()
    source = np.fft.rfft(send, size)
    for channel in range(2):
        tail = (noise(t, 170, 3100) * np.exp(-5 * t)
                + noise(t, 450, 6500) * np.exp(-11 * t)) * smooth((t - .018) / .065)
        tail *= .77 / np.linalg.norm(tail)
        for i, level in enumerate((.44, -.32, .27, -.19, .16, .12)):
            tail[round(SR * random.uniform(.011, .018)) + 424 * i] = level
        mix[:, channel] += np.fft.irfft(source * np.fft.rfft(tail, size), size)[:N]


def measure(x):
    # R128 integrado y pico real sobremuestreado por FFmpeg.
    analysis = subprocess.run(
        ["ffmpeg", "-hide_banner", "-nostats", "-f", "f32le", "-ar", str(SR), "-ac", "2",
         "-i", "-", "-af", "ebur128=peak=true", "-f", "null", "-"],
        input=x.astype("<f4").tobytes(), check=True, capture_output=True)
    result = analysis.stderr.decode().split("Summary:")[-1]
    return (float(re.search(r"I:\s+(-?[\d.]+) LUFS", result)[1]),
            float(re.search(r"Peak:\s+(-?[\d.]+) dBFS", result)[1]))


def master():
    # Un solo control para ambos canales. La envolvente mira 8 ms por delante.
    square = np.mean(mix * mix, axis=1)
    window, ahead = SR // 10, SR * 8 // 1000
    total = np.cumsum(np.pad(square, (window - ahead, ahead)))
    env = np.sqrt((total[window:] - total[:-window]) / window)
    gain = (1 + (env / .079)**2)**-.3 * gate(clock(DURATION), .061, .81)
    output = np.tanh(mix * gain[:, None] * 2.04)
    integrated, peak = measure(output)
    output *= 10 ** (min(-18 - integrated, -1.9 - peak) / 20)
    integrated, peak = measure(output)
    if not (-19 <= integrated <= -17 and peak <= -1.5):
        raise ValueError(f"Revisar mezcla a {integrated} LUFS y pico {peak} dBTP")
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR),
                    "-ac", "2", "-i", "-", "-c:a", "pcm_s24le", OUTPUT],
                   input=output.astype("<f4").tobytes(), check=True)
    print(f"{OUTPUT.relative_to(ROOT)} · {N} muestras por canal · "
          f"{integrated:.1f} LUFS · {peak:.1f} dBTP")


if __name__ == "__main__":
    opening_and_return()
    first_and_last_beats()
    street()
    marker()
    journey()
    metro()
    articulated()
    water(LAGO)
    market()
    square()
    close_up()
    reflections()
    master()
