import * as THREE from 'three';
import { BRICK_TILE, rng } from './textures.js';
import { atlasDeVentanas, celdaDelVano, celdaVentana, FILA, LUZ_LISA, MARCO_OSCURO } from './WindowAtlas.js';
import { Batch, FACES, NO_BACK, SKIN } from './ZoneGeometry.js';
import { MeshKit, rgb, shade } from './MeshKit.js';
import { matera } from './MaterasTorre.js';
import { withVisualRandom } from './VisualRandom.js';

export const SMALL_BUILDING = Object.freeze({ x: 75, z: 125, width: 12, depth: 12, floors: 5, height: 16.6 });

export function paintSmallBuilding(map) {
  for(let z=60;z<=65;z++) for(let x=35;x<=40;x++) map[z][x]='smallBuilding';
}

/**
 * Celda del atlas [columna, fila] de una ventana del edificio. A ras de calle llevan barrotes; arriba van sin reja,
 * con marco claro u oscuro. De noche queda encendida cerca de una de cada tres. No gasta azar.
 */
export function celdaDeVentana(piso,lado,puesto) {
  let h=(Math.imul(piso+1,73856093)^Math.imul(lado+26,19349663)^Math.imul(Math.round(puesto*10)+97,83492791))>>>0;
  h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;h=Math.imul(h,0x846ca68b);h^=h>>>16;h>>>=0;
  const suerte=h%100,[,fila]=celdaDelVano(suerte<30?'luz':suerte<50?'cortina':'vidrio',h);
  return [(piso===0?0:3)+((h>>>9)&1)*4,fila];
}

function toalla(lote, x, y, tono) {
  // La pieza cae sobre el pasamanos y se recoge en pliegues, a pocos cm del antepecho.
  const tela = rgb(tono), orillo = rgb('#f7ead4');
  const punto = (i, t) => [x + i * .134, y + .052 - t * (.71 + .016 * i), .793 + Math.sin(i * 2) * .027 + t * .064];
  for (let i = 0; i < 5; i++) {
    for (const [a, b, color] of [[0, .76, tela], [.76, .85, orillo], [.85, 1, tela]]) {
      lote.quad(punto(i,b), punto(i+1,b), punto(i+1,a), punto(i,a), i % 2 ? shade(color,.7) : color);
    }
    lote.quad(punto(i,0), punto(i+1,0), [x + (i+1)*.134, y+.052, .642], [x + i*.134, y+.052, .642], tela);
  }
}

function habitarBalcones(group, plaster) {
  const { x, z, depth } = SMALL_BUILDING, lote = new MeshKit();
  const r = rng(75481);
  for (const lado of [-1, 1]) {
    const giro = new THREE.Matrix4().makeRotationY(lado < 0 ? Math.PI : 0);
    lote.matrix = giro.multiply(new THREE.Matrix4().makeTranslation(0, 0, depth / 2));
    for (const [piso, u] of [[1,3.8],[2,-3.8],[3,3.8],[4,-3.8]]) {
      const centro = lado < 0 ? u : -u;
      const y = piso * 3.2;
      if (piso === 2 || piso === 4) toalla(lote, centro - .49, y + 1.71, piso === 2 ? '#8cb8c1' : '#ba4336');
      else {
        lote.box(centro + .56, y + 1.38, .861, .74, .05, .47, rgb('#48453d'));
        matera(lote, centro + .56, y + 1.405, .94, .68, .55, r, true);
        matera(lote, centro - .57, y + .94, .39, .34, 1.26, r);
      }
    }
  }
  const mesh = withVisualRandom(() => new THREE.Mesh(lote.geometry(), plaster));
  mesh.castShadow = mesh.receiveShadow = mesh.userData.visualOnly = true;
  mesh.name = 'Materas y ropa al sol';
  mesh.position.set(x, 0, z);
  group.add(mesh);
}

// Las caras de las vías llevan sólo perfiles y alféizares. Los balcones y el
// voladizo de la entrada miran hacia las dos franjas de césped de la avenida.
function carpinteria(group, { plaster, concrete, frame, dark }) {
  const lote = new Batch(), { x, z, width, depth, floors } = SMALL_BUILDING;
  const franja = FACES.front | FACES.top | FACES.bottom;
  for (const face of [0, 1, 4, 5]) {
    const calle = face < 2, f = lote.frame(face, (calle ? width : depth) / 2);
    for (const s of [-1, 1]) {
      // El paño vertical de escalera se distingue de los apartamentos de los lados.
      f.box(plaster, s * 1.31, .22, .06, .27, 15.97, .24, null, SKIN);
      f.box(concrete, s * 1.52, .22, .025, .11, 15.97, .19, null, SKIN);
      f.box(frame, s * 5.69, .24, .041, .085, 15.9, .102, null, SKIN);
    }
    f.box(concrete, 0, 2.98, .037, width, .17, .235, null, NO_BACK);
    f.box(plaster, 0, 15.94, .025, width, .15, .3, null, NO_BACK);
    for (let piso = 0; piso < floors; piso++) {
      const nivel = piso * 3.2;
      for (const u of [-3.8, 0, 3.8]) {
        if (piso === 0 && u === 0 && face === 5) continue;
        const balcon = !calle && u !== 0 && piso > 0;
        const vuelo = balcon ? .76 : .23;
        f.box(concrete, u, nivel + .81, vuelo / 2, balcon ? 2.62 : 2.22, .13, vuelo, null, NO_BACK);
        if (calle) f.box(frame, u, nivel + 1, .11, .045, 1.6, .055, null, SKIN);
        if (u === 0) {
          f.box(plaster, u, nivel + .31, .029, 2.38, .51, .106, null, franja);
          f.box(frame, u, nivel + 2.23, .124, 1.87, .046, .046, null, franja);
        }
        if (!balcon) continue;
        // Antepecho de concreto doblado en los dos extremos. La franja abierta
        // por encima deja pasar la luz y separa visualmente el pasamanos.
        f.box(plaster, u, nivel + .94, .71, 2.62, .46, .13, null, NO_BACK);
        f.box(concrete, u, nivel + 1.373, .71, 2.65, .046, .17, null, NO_BACK);
        f.box(frame, u, nivel + 1.71, .71, 2.61, .055, .066, null, NO_BACK);
        for (const s of [-1, 1]) {
          f.box(plaster, u + s * 1.25, nivel + .94, .325, .12, .46, .64, null, NO_BACK);
          for (const v of [.53, 1.23]) f.box(frame, u + s * v, nivel + 1.39, .71, .039, .33, .041, null, SKIN);
        }
      }
    }
    if (face !== 5) continue;
    // Portón de hierro con dos hojas, mirillas, citófono y una marquesina
    // con luz en el intradós, unida al ritmo de las columnas.
    for (const s of [-1, 1]) {
      f.panel(dark, s * .39, .65, .207, .68, 1.61, celdaVentana(3, FILA.velo));
      f.box(plaster, s * .39, .12, .205, .68, .41, .031, null, NO_BACK);
      f.box(frame, s * .39, .17, .222, .57, .31, .021, null, NO_BACK);
      f.box(plaster, s * .12, .98, .242, .043, .52, .064, null, NO_BACK);
      f.box(plaster, s * .39, 1.89, .219, .68, .039, .021, null, NO_BACK);
      f.box(concrete, s * 1.07, .05, .125, .34, 2.71, .22, null, SKIN);
      f.box(frame, s * 1.07, .38, .24, .078, 2.19, .046, null, SKIN);
      f.box(dark, s * .72, 2.655, .51, .61, .034, .14, LUZ_LISA, NO_BACK);
    }
    f.box(frame, 0, 2.69, .42, 3.55, .08, .85, null, NO_BACK);
    f.box(plaster, 0, 2.77, .42, 3.71, .17, .94, null, NO_BACK);
    f.panel(dark, 1.31, 1.35, .19, .19, .32, MARCO_OSCURO);
    for (let i = 0; i < 4; i++) f.panel(concrete, 1.31, 1.4 + i * .05, .204, .14, .023);
  }
  const antes = group.children.length;
  lote.finish(group, { name: 'Carpintería y balcones del separador', visualOnly: true });
  for (const mesh of group.children.slice(antes)) mesh.position.set(x, 0, z);
  // Las materas y el pañete comparten material y atributos en la fusión estática.
  // La cara inferior de los antepechos se oscurece también en calidad baja.
  for (const mesh of group.children) if (mesh.material === plaster) {
    const { position, normal } = mesh.geometry.attributes;
    const color = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const c = normal.getY(i) < -.5 ? .55 : normal.getY(i) > .5 ? 1 : .75 + (position.getY(i) % 3.2) * .07;
      color.fill(c, i * 3, i * 3 + 3);
    }
    mesh.geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  }
  habitarBalcones(group, plaster);
}

/** Edificio de cinco pisos, con zócalo, ventanales y azotea rematada. */
export function buildSmallBuilding({ brickTextures = {} } = {}) {
  const group=new THREE.Group();group.name='Edificio de cinco pisos junto a Colpatria';
  const brick=new THREE.MeshStandardMaterial({map:brickTextures.map ?? null,bumpMap:brickTextures.bumpMap ?? null,
    roughnessMap:brickTextures.roughnessMap ?? null,bumpScale:.045,color:'#ffffff',roughness:.95});
  const plaster=new THREE.MeshStandardMaterial({color:'#d5cab5',roughness:.9,vertexColors:true});
  const dark=new THREE.MeshStandardMaterial({color:'#263c45',roughness:.4,metalness:.15});
  // Las ventanas toman su celda del atlas de las casas; sin lienzo quedan del color de antes.
  const atlas=atlasDeVentanas();
  if(atlas) {
    dark.map=atlas.color;dark.emissiveMap=atlas.luz;dark.color.set('#ffffff');dark.roughness=.3;dark.metalness=.18;
    dark.emissive.setScalar(1.3);dark.emissiveIntensity=0;
  }
  dark.userData.windowGlow=.9;
  group.userData.ventanas=dark;
  const recorte=(mesh,[u0,v0,u1,v1])=>{
    const uv=mesh.geometry.attributes.uv;
    for(let i=0;i<uv.count;i++)uv.setXY(i,u0+uv.getX(i)*(u1-u0),v0+uv.getY(i)*(v1-v0));
    uv.needsUpdate=true;
  };
  const concrete=new THREE.MeshStandardMaterial({color:'#767b79',roughness:.9});
  const frame=new THREE.MeshStandardMaterial({color:'#3b4949',roughness:.46,metalness:.32});
  const box=(w,h,d,x,y,z,material,name='')=>{
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
    if(material===brick) {
      const uv=mesh.geometry.attributes.uv;
      for(let i=0;i<uv.count;i++) {
        const face=Math.floor(i/4),horizontal=face<2?d:w,vertical=face===2||face===3?d:h;
        uv.setXY(i,uv.getX(i)*horizontal/BRICK_TILE.w,uv.getY(i)*vertical/BRICK_TILE.h);
      }
      uv.needsUpdate=true;
    }
    mesh.position.set(x,y,z);mesh.name=name;mesh.castShadow=mesh.receiveShadow=true;group.add(mesh);
    return mesh;
  };
  const ventana=(mesh,piso,lado,puesto)=>recorte(mesh,celdaVentana(...celdaDeVentana(piso,lado,puesto)));
  const {x,z,width:w,depth:d,floors}=SMALL_BUILDING;
  const storey=3.2,roof=floors*storey;
  box(w,roof,d,x,roof/2,z,brick,'Cuerpo de cinco pisos');
  box(w+.04,.45,d+.04,x,.225,z,concrete,'Zócalo');
  for(let floor=1;floor<floors;floor++) box(w+.08,.22,d+.08,x,floor*storey,z,plaster,'Cornisa entre pisos');
  box(w+.1,.22,d+.1,x,roof+.1,z,concrete,'Azotea');
  for(const side of [-1,1]) {
    box(.25,.36,d,x+side*(w/2-.14),roof+.42,z,plaster);
    box(w,.36,.25,x,roof+.42,z+side*(d/2-.14),plaster);
    for(let floor=0;floor<floors;floor++) {
      const y=1.8+floor*storey;
      for(const offset of [-3.8,0,3.8]) {
        if(!(side===-1&&offset===0&&floor===0)) {
          box(2.05,1.85,.1,x+offset,y,z+side*(d/2+.03),frame);
          ventana(box(1.82,1.62,.036,x+offset,y,z+side*(d/2+.075),dark,'Ventana'),floor,side,offset);
          box(.046,1.7,.062,x+offset,y,z+side*(d/2+.085),frame);
        }
        box(.1,1.85,2.05,x+side*(w/2+.03),y,z+offset,frame);
        ventana(box(.036,1.62,1.82,x+side*(w/2+.075),y,z+offset,dark,'Ventana lateral'),floor,side*2,offset);
      }
    }
  }
  box(1.9,2.7,.14,x,1.35,z-d/2-.06,plaster,'Marco de entrada');
  recorte(box(1.6,2.5,.16,x,1.25,z-d/2-.12,dark,'Puerta'),MARCO_OSCURO);
  box(.06,2.4,.043,x,1.25,z-d/2-.202,frame,'Parteluz de la puerta');
  carpinteria(group, { plaster, concrete, frame, dark });
  return group;
}
