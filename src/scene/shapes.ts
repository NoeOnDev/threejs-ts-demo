import * as THREE from 'three';
import type { ColliderDesc } from '@dimforge/rapier3d';
import type { Rapier } from './physics';

/** Datos propios que guardamos en cada figura (tipados, en lugar de `userData` suelto). */
export interface ShapeInfo {
  name: string;
  /** Definición de origen: hace falta para crear su collider cuando llegue la física. */
  definition: ShapeDefinition;
}

/** Una malla de figura con su información asociada. */
export type Shape = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> & {
  userData: ShapeInfo;
};

export interface ShapeDefinition {
  name: string;
  color: THREE.ColorRepresentation;
  geometry: () => THREE.BufferGeometry;
  /** Forma de colisión para Rapier, a partir de la geometría visible. */
  collider: (rapier: Rapier, geometry: THREE.BufferGeometry) => ColliderDesc;
}

/**
 * Envoltura convexa de los vértices. Para el toro y el nudo es una aproximación
 * (rellena el agujero), pero es estable y barata, que es lo que importa aquí.
 */
function convexHull(rapier: Rapier, geometry: THREE.BufferGeometry): ColliderDesc {
  const points = geometry.getAttribute('position').array as Float32Array;
  const desc = rapier.ColliderDesc.convexHull(points);
  if (!desc) throw new Error('No se pudo calcular la envoltura convexa');
  return desc;
}

export const SHAPE_DEFINITIONS: readonly ShapeDefinition[] = [
  {
    name: 'Cubo',
    color: '#4f8cff',
    geometry: () => new THREE.BoxGeometry(1.2, 1.2, 1.2),
    collider: (rapier) => rapier.ColliderDesc.cuboid(0.6, 0.6, 0.6),
  },
  {
    name: 'Esfera',
    color: '#ff6b6b',
    geometry: () => new THREE.SphereGeometry(0.8, 48, 32),
    collider: (rapier) => rapier.ColliderDesc.ball(0.8),
  },
  {
    name: 'Toro',
    color: '#ffd166',
    geometry: () => new THREE.TorusGeometry(0.65, 0.25, 32, 96),
    collider: convexHull,
  },
  {
    name: 'Cono',
    color: '#06d6a0',
    geometry: () => new THREE.ConeGeometry(0.75, 1.5, 48),
    collider: (rapier) => rapier.ColliderDesc.cone(0.75, 0.75),
  },
  {
    name: 'Nudo',
    color: '#c77dff',
    geometry: () => new THREE.TorusKnotGeometry(0.55, 0.18, 160, 24),
    collider: convexHull,
  },
];

/** Crea la malla de una figura (sin física). */
export function createShapeMesh(def: ShapeDefinition): Shape {
  const material = new THREE.MeshStandardMaterial({
    color: def.color,
    roughness: 0.35,
    metalness: 0.2,
  });
  const mesh = new THREE.Mesh(def.geometry(), material) as Shape;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { name: def.name, definition: def };
  return mesh;
}
