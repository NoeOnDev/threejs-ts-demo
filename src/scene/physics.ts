import * as THREE from 'three';
import type { ColliderDesc, RigidBody, World } from '@dimforge/rapier3d';

/**
 * El módulo de Rapier completo. Se carga con `import()` dinámico: así su JS va en
 * un chunk aparte y el .wasm se descarga como archivo propio (cacheable y compilado
 * en streaming), sin bloquear la carga de la página.
 */
export type Rapier = typeof import('@dimforge/rapier3d');

/** Paso fijo de la simulación: 60 Hz, independiente de los FPS del monitor. */
const STEP = 1 / 60;
/** Máximo de pasos por frame, para no entrar en espiral si una pestaña se congela. */
const MAX_STEPS_PER_FRAME = 5;

export const FLOOR_RADIUS = 12;

/** Si un cuerpo cae por debajo de esta altura (se salió del suelo), se reaparece. */
const FALL_LIMIT = -15;

export interface Pose {
  position: THREE.Vector3;
  rotation: THREE.Quaternion;
}

/**
 * Envuelve el mundo de Rapier y mantiene cada malla de Three.js
 * sincronizada con su cuerpo rígido.
 */
export class Physics {
  /** El módulo de Rapier, para crear formas de colisión (`physics.rapier.ColliderDesc...`). */
  readonly rapier: Rapier;
  private readonly world: World;
  private readonly bodies = new Map<THREE.Object3D, RigidBody>();
  private readonly respawn: () => Pose;
  private accumulator = 0;

  /** Rapier es WASM: el módulo queda listo en cuanto se resuelve el `import()`. */
  static async create(respawn: () => Pose): Promise<Physics> {
    const rapier = await import('@dimforge/rapier3d');
    return new Physics(rapier, respawn);
  }

  private constructor(rapier: Rapier, respawn: () => Pose) {
    this.rapier = rapier;
    this.respawn = respawn;
    this.world = new rapier.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = STEP;

    // Suelo: un cilindro fijo cuya cara superior queda en y = 0,
    // del mismo radio que el suelo visible (las figuras pueden caerse por el borde).
    const ground = this.world.createRigidBody(rapier.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0));
    this.world.createCollider(
      rapier.ColliderDesc.cylinder(0.5, FLOOR_RADIUS).setFriction(0.8).setRestitution(0.2),
      ground,
    );
  }

  /** Crea un cuerpo dinámico para `mesh` con la forma de colisión indicada. */
  add(mesh: THREE.Object3D, collider: ColliderDesc, pose: Pose): RigidBody {
    const body = this.world.createRigidBody(
      this.rapier.RigidBodyDesc.dynamic()
        .setTranslation(pose.position.x, pose.position.y, pose.position.z)
        .setRotation(pose.rotation)
        .setCcdEnabled(true),
    );
    this.world.createCollider(collider.setFriction(0.6).setRestitution(0.35).setDensity(1), body);
    this.bodies.set(mesh, body);
    this.syncMesh(mesh, body);
    return body;
  }

  bodyOf(mesh: THREE.Object3D): RigidBody | undefined {
    return this.bodies.get(mesh);
  }

  /** Recoloca un cuerpo y anula su velocidad. */
  place(body: RigidBody, pose: Pose): void {
    body.setTranslation(pose.position, true);
    body.setRotation(pose.rotation, true);
    body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** Avanza la simulación el tiempo real transcurrido y actualiza las mallas. */
  step(delta: number): void {
    this.accumulator = Math.min(this.accumulator + delta, STEP * MAX_STEPS_PER_FRAME);
    while (this.accumulator >= STEP) {
      this.world.step();
      this.accumulator -= STEP;
    }

    for (const [mesh, body] of this.bodies) {
      if (body.translation().y < FALL_LIMIT) this.place(body, this.respawn());
      this.syncMesh(mesh, body);
    }
  }

  /** Libera la memoria WASM del mundo (y con ella todos sus cuerpos). */
  dispose(): void {
    this.bodies.clear();
    this.world.free();
  }

  private syncMesh(mesh: THREE.Object3D, body: RigidBody): void {
    const t = body.translation();
    const r = body.rotation();
    mesh.position.set(t.x, t.y, t.z);
    mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
}
