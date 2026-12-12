import * as THREE from 'three';
import { createBuildingShell } from './BuildingVisibility.js';
import { neighborhoodAt } from './NeighborhoodIdentity.js';
import { addBuildingDetails } from './BuildingDetails.js';
import { BASE_CITY_WIDTH } from './EastZones.js';
import { BALDOSA, uvDeTorre } from './fachadaTorres.js';
import { armarPorteria } from './PorteriaTorre.js';
import { Batch, NO_BACK } from './ZoneGeometry.js';
import { atlasDeVentanas, MARCO_OSCURO } from './WindowAtlas.js';

const hash=(x,z)=>((Math.imul(x+17,73856093)^Math.imul(z+31,19349663))>>>0);
const FLOOR_SEQUENCE=[3,5,8,12,4,18,6,24,10,30,7,16];
export const URBAN_DESIGNS=['ladrillo-balcones','concreto-bandas','marcos-verticales','torre-retranqueada','esquina-acristalada'];
const neighborhoodPalettes = new WeakMap();
// Un vidrio de metal oscuro refleja oscuro: el de la entrada y los vanos lisos parte de un gris azulado claro.
const VIDRIO = new THREE.Color('#8d9ea3');

// Una variante por barrio y paleta de ciudad, nunca una por edificio. Las
// texturas siguen compartidas; BuildingVisibility conserva su propio fundido.
function paletteForNeighborhood(base, profile) {
  let variants = neighborhoodPalettes.get(base);
  if (!variants) { variants = new Map(); neighborhoodPalettes.set(base, variants); }
  if (variants.has(profile.id)) return variants.get(profile.id);
  const colors = profile.palette;
  const override = base.neighborhoods?.[profile.id] ?? {};
  const tinted = (source, color, label) => {
    const material = source.clone();
    material.color.set(color);
    material.name = `${profile.id} · ${label}`;
    return material;
  };
  const palette = {
    ...base, ...override,
    facades: base.facades.map((material, i) => override.facades?.[i]
      ?? tinted(material, colors.facadeBase, URBAN_DESIGNS[i])),
    concrete: override.concrete ?? tinted(base.concrete, colors.plinth, 'zócalo'),
    trim: override.trim ?? tinted(base.trim, colors.trim, 'cornisas'),
    accent: override.accent ?? tinted(base.trim, colors.facadeAccent, 'dintel'),
    rail: override.rail ?? tinted(base.rail, colors.metal, 'metal'),
    glass: override.glass ?? tinted(base.glass, VIDRIO.clone().lerp(new THREE.Color(colors.metal), .3), 'entrada')
  };
  // Entrada, franjas y ventanas comparten un lote de vidrio por barrio, igual
  // que en la ciudad sin vestir. El atlas se aplica sólo al material propio.
  const atlas = atlasDeVentanas();
  if (atlas && !override.glass) {
    palette.glass.map = atlas.color;
    palette.glass.emissiveMap = atlas.luz;
    palette.glass.emissiveIntensity = 0;
    palette.glass.emissive.setScalar(.9);
  }
  variants.set(profile.id, palette);
  return palette;
}

/** Solo sustituye solares de casas genéricas; nunca calles, ruinas o hitos. */
export function planUrbanBuildings(map) {
  const lots=[],occupied=new Set();
  // Los barrios del oriente tienen su propia arquitectura; la secuencia de pisos y diseños
  // depende del orden de los lotes, así que el recorrido se detiene donde terminaba el mapa.
  const xEnd=Math.min(map[0].length,BASE_CITY_WIDTH)-6;
  for(let z=3;z<map.length-6;z+=3) for(let x=3;x<xEnd;x+=3) {
    const seed=hash(x,z);
    if(seed%100>54)continue;
    let size=6;
    const fits=n=>Array.from({length:n*n},(_,i)=>[x+i%n,z+Math.floor(i/n)]).every(([tx,tz])=>map[tz]?.[tx]==='building'&&!occupied.has(`${tx},${tz}`));
    if(!fits(size)){size=4;if(!fits(size))continue;}
    // Evitar torres adosadas: una franja libre de otras sustituciones en cada lote.
    if(lots.some(p=>x<=p.tileX+p.tiles+2&&x+size+2>=p.tileX&&z<=p.tileZ+p.tiles+2&&z+size+2>=p.tileZ))continue;
    let floors=FLOOR_SEQUENCE[lots.length%FLOOR_SEQUENCE.length];
    if(size<6&&floors>12)floors=8+seed%5;
    const plan={tileX:x,tileZ:z,tiles:size,x:x*2+size-1,z:z*2+size-1,width:size*2,depth:size*2,floors,height:floors*3.2,design:URBAN_DESIGNS[lots.length%URBAN_DESIGNS.length],seed};
    lots.push(plan);
    for(let dz=0;dz<size;dz++)for(let dx=0;dx<size;dx++)occupied.add(`${x+dx},${z+dz}`);
  }
  const towerSites=lots.filter(p=>p.tiles>=6).sort((a,b)=>a.seed-b.seed);
  for(let i=0;i<Math.min(towerSites.length,4);i++){const p=towerSites[i];p.floors=[30,24,18,12][i];p.height=p.floors*3.2;}
  return lots;
}

// En ocho metros caben tres vanos de 2,67 m. La baldosa, los perfiles y el vidrio
// en volumen usan esa misma división para no cortar la última ventana en la esquina.
const bays = length => Math.max(1, Math.round(length / BALDOSA.vano));

function tiledBox(w,h,d,seed=0,unitW=6,unitH=9.6) {
  const geometry=new THREE.BoxGeometry(w,h,d),uv=geometry.attributes.uv;
  for(let i=0;i<uv.count;i++) {
    const face=Math.floor(i/4);
    if(face===2||face===3)uv.setXY(i,uv.getX(i)*w/unitW,uv.getY(i)*d/unitH);
  }
  return uvDeTorre(geometry,bays(w)*BALDOSA.vano,h,bays(d)*BALDOSA.vano,seed);
}

/** Fachadas y detalles comparten materiales y se ocultan junto a cada pared. */
export function buildUrbanBuilding(plan,palette) {
  const {x,z,width:w,depth:d,height:h,design}=plan;
  const cityPalette = palette;
  const neighborhood = neighborhoodAt(x,z);
  palette = paletteForNeighborhood(palette, neighborhood);
  const material=palette.facades[URBAN_DESIGNS.indexOf(design)];
  const setback=design==='torre-retranqueada'&&plan.floors>=8;
  const bodyHeight=setback?h-6.4:h;
  const shell=createBuildingShell(tiledBox(w,bodyHeight,d,plan.seed),[material,material,palette.roof,palette.roof,material,material],{
    x,z,height:bodyHeight,interiorMaterial:palette.interior
  });
  shell.root.name=`Edificio ${plan.floors} pisos · ${design}`;
  shell.root.userData.urbanBuilding={...plan};
  shell.root.userData.neighborhood=neighborhood.id;
  shell.height=h;
  const add=(parent,w,h,d,x,y,z,mat,name)=>{
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);mesh.position.set(x,y,z);mesh.name=name;
    if(mat===palette.glass && mat.map) {
      const uv=mesh.geometry.attributes.uv, [u0,v0,u1,v1]=MARCO_OSCURO;
      for(let i=0;i<uv.count;i++) uv.setXY(i,u0+uv.getX(i)*(u1-u0),v0+uv.getY(i)*(v1-v0));
    }
    mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);return mesh;
  };
  for(const [face,length,depth] of [[0,d,w],[1,d,w],[4,w,d],[5,w,d]]) {
    const wall=shell.walls.get(face),side=face===0||face===4?1:-1;
    const detail=(a,y,width,height,projection,mat,name,offset=-.06)=>{
      const plane=side*(depth/2+offset);
      if(face<2)return add(wall,projection,height,width,plane,y,a,mat,name);
      return add(wall,width,height,projection,a,y,plane,mat,name);
    };
    detail(0,.325,length,.65,.12,palette.concrete,'Zócalo',-.04);
    detail(0,3.045,length,.23,.22,palette.accent,'Dintel',-.016);
    if(design==='marcos-verticales'||design==='esquina-acristalada') {
      // Los marcos siguen los machones entre vanos. En las esquinas
      // el vidrio vuelve hasta el machón sin cortar las ventanas de los apartamentos.
      const y = (bodyHeight+3.16)/2, alto = bodyHeight-3.16;
      const count = bays(length);
      for(let a=1;a<count;a++) {
        detail((a/count-.5)*length,y,.29,alto,.26,palette.trim,'Marco vertical',-.038);
      }
      // Si sólo hay dos machones, el tercero envuelve una esquina. Una por
      // fachada, en el sentido de las agujas del reloj para no solaparlas.
      if(count===3) detail((face<2?-side:side)*(length/2-.05),y,.28,alto,.28,palette.trim,'Pilar de esquina',-.05);
      if(design==='esquina-acristalada') {
        for(const s of [-1,1]) detail(s*(length/2-.39),y,.32,alto,.18,palette.glass,'Franja acristalada de esquina',-.054);
      }
    } else {
      const step=design==='concreto-bandas'?1:3;
      for(let floor=2;floor<Math.floor(bodyHeight/3.2);floor+=step) {
        detail(0,floor*3.2,length-.2,.16,.22,palette.trim,'Banda entre pisos');
      }
    }
    detail(0,.344,2.76,.585,.11,palette.glass,'Entrada',-.02);
    armarPorteria(wall,face,plan,bodyHeight,cityPalette);
  }
  if(setback) {
    const top=new THREE.Mesh(tiledBox(w*.76,6.4,d*.76,plan.seed+(Math.round(bodyHeight/3.2)<<3)),material);
    top.position.set(0,bodyHeight+3.2,0);top.castShadow=top.receiveShadow=true;shell.roof.add(top);
  }
  // Un borde hueco deja ver la placa y el tanque desde arriba.
  const rim = new Batch(), roofWidth=setback?w*.76:w, roofDepth=setback?d*.76:d;
  for (const face of [0,1,4,5]) {
    const length=face<2?roofDepth:roofWidth, depth=face<2?roofWidth:roofDepth;
    rim.frame(face,depth/2).box(palette.trim,0,h-.19,.031,length+(face<2?-.016:.14),.18,.078,null,NO_BACK);
  }
  rim.finish(shell.roof,{name:setback?'Cornisa de coronación':'Remate de azotea'});
  for (const face of [0,1,4,5]) addBuildingDetails({
    shell, width:w, depth:d, height:h, floors:plan.floors, face, seed:plan.seed,
    neighborhood, balconies:design==='ladrillo-balcones', facadeHeight:bodyHeight,
    windowBayWidth:face<2?d/bays(d):w/bays(w),
    roof:face===0, roofWidth, roofDepth,
    materials:{trim:palette.trim,metal:palette.rail,glass:palette.glass,concrete:palette.concrete}
  });
  return shell;
}
