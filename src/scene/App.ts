import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Physics, FLOOR_RADIUS, type Pose } from './physics';
import { createShapeMesh, SHAPE_DEFINITIONS, type Shape, type ShapeDefinition } from './shapes';

const HOVER_EMISSIVE = new THREE.Color('#333333');
const MAX_SHAPES = 60;
/**
 * Límite de densidad de píxeles. El ejemplo oficial usa `devicePixelRatio` sin límite;
 * en pantallas 3x eso son 9 veces los píxeles de 1x para una mejora apenas visible.
 */
const MAX_PIXEL_RATIO = 2;

/** Posición aleatoria en el aire, con rotación aleatoria para que caigan dando vueltas. */
function randomDrop(): Pose {
  const angle = Math.random() * Math.PI * 2;
  const radius = Math.random() * 3.5;
  return {
    position: new THREE.Vector3(Math.cos(angle) * radius, 6 + Math.random() * 4, Math.sin(angle) * radius),
    rotation: randomRotation(),
  };
}

function randomRotation(): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2),
  );
}

/** Posiciones iniciales: en círculo y a distintas alturas. */
function initialPose(index: number, total: number): Pose {
  const angle = (index / total) * Math.PI * 2;
  return {
    position: new THREE.Vector3(Math.cos(angle) * 3.2, 3 + index * 1.2, Math.sin(angle) * 3.2),
    rotation: randomRotation(),
  };
}

function poseOf(object: THREE.Object3D): Pose {
  return { position: object.position.clone(), rotation: object.quaternion.clone() };
}

/**
 * Encapsula toda la escena: renderer, cámara, luces, controles, física,
 * bucle de animación e interacción con el ratón y el teclado.
 *
 * La escena se pinta en cuanto se construye. La física (Rapier, ~1,2 MB de WASM)
 * se carga en segundo plano: mientras tanto las figuras levitan, y al llegar
 * caen desde donde estén.
 */
export class App {
  /** Se resuelve cuando la física está activa; se rechaza si no se pudo cargar. */
  readonly physicsReady: Promise<void>;

  private readonly container: HTMLElement;
  private readonly onSelect: (shape: Shape) => void;
  private physics: Physics | null = null;
  private disposed = false;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly timer = new THREE.Timer();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2(Infinity, Infinity);
  private readonly shapes: Shape[] = [];
  private hovered: Shape | null = null;

  constructor(container: HTMLElement, onSelect: (shape: Shape) => void) {
    this.container = container;
    this.onSelect = onSelect;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    this.camera.position.set(0, 6, 11);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1, 0);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI / 2.1;

    this.scene.background = new THREE.Color('#0f1115');
    this.scene.fog = new THREE.Fog('#0f1115', 14, 32);

    this.addLights();
    this.addFloor();

    SHAPE_DEFINITIONS.forEach((def, i) => this.addShape(def, initialPose(i, SHAPE_DEFINITIONS.length)));

    this.timer.connect(document);
    this.resizeToDisplaySize();
    window.addEventListener('keydown', this.onKeyDown);
    this.renderer.domElement.addEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.addEventListener('pointerleave', this.onPointerLeave);
    this.renderer.domElement.addEventListener('click', this.onClick);

    // Se lanza la carga sin esperarla: la escena ya se puede pintar.
    this.physicsReady = Physics.create(randomDrop).then((physics) => this.attachPhysics(physics));
  }

  start(): void {
    this.renderer.setAnimationLoop(this.tick);
  }

  /** Libera recursos de GPU, memoria WASM y listeners (útil con HMR o al desmontar). */
  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('keydown', this.onKeyDown);
    this.renderer.domElement.removeEventListener('pointermove', this.onPointerMove);
    this.renderer.domElement.removeEventListener('pointerleave', this.onPointerLeave);
    this.renderer.domElement.removeEventListener('click', this.onClick);
    this.controls.dispose();
    this.timer.dispose();
    this.physics?.dispose();
    this.physics = null;

    // Mesh, Line (incluye LineSegments/GridHelper) y Points tienen geometría y material
    // en GPU; las luces con sombra tienen además su propio render target.
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        const materials: THREE.Material[] = Array.isArray(obj.material) ? obj.material : [obj.material];
        materials.forEach((m) => m.dispose());
      } else if (obj instanceof THREE.DirectionalLight) {
        obj.shadow.dispose();
      }
    });

    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Activa la física: cada figura que ya existe recibe su cuerpo en la pose que tenga ahora. */
  private attachPhysics(physics: Physics): void {
    // Si la escena se desmontó mientras cargaba (p. ej. con HMR), se descarta.
    if (this.disposed) {
      physics.dispose();
      return;
    }
    this.physics = physics;
    for (const shape of this.shapes) this.addBody(shape, poseOf(shape));
  }

  private addBody(shape: Shape, pose: Pose): void {
    if (!this.physics) return;
    const { definition } = shape.userData;
    this.physics.add(shape, definition.collider(this.physics.rapier, shape.geometry), pose);
  }

  private addShape(def: ShapeDefinition, pose: Pose): void {
    const mesh = createShapeMesh(def);
    mesh.position.copy(pose.position);
    mesh.quaternion.copy(pose.rotation);
    this.addBody(mesh, pose);
    this.shapes.push(mesh);
    this.scene.add(mesh);
  }

  /** Mientras no hay física, las figuras giran despacio y flotan en su sitio. */
  private levitate(delta: number, elapsed: number): void {
    this.shapes.forEach((shape, i) => {
      shape.rotation.x += delta * 0.3;
      shape.rotation.y += delta * (0.4 + i * 0.05);
      shape.position.y += Math.cos(elapsed * 1.5 + i) * 0.15 * 1.5 * delta;
    });
  }

  /** Suelta una figura aleatoria desde arriba. */
  private dropRandomShape(): void {
    if (this.shapes.length >= MAX_SHAPES) return;
    const def = SHAPE_DEFINITIONS[Math.floor(Math.random() * SHAPE_DEFINITIONS.length)];
    this.addShape(def, randomDrop());
  }

  /** Vuelve a colocar todas las figuras en el aire. */
  private resetShapes(): void {
    for (const shape of this.shapes) {
      const pose = randomDrop();
      const body = this.physics?.bodyOf(shape);
      if (body) {
        this.physics?.place(body, pose);
      } else {
        shape.position.copy(pose.position);
        shape.quaternion.copy(pose.rotation);
      }
    }
  }

  private addLights(): void {
    this.scene.add(new THREE.HemisphereLight('#bcd2ff', '#20232b', 0.8));

    const sun = new THREE.DirectionalLight('#ffffff', 2.2);
    sun.position.set(5, 10, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -FLOOR_RADIUS;
    sun.shadow.camera.right = FLOOR_RADIUS;
    sun.shadow.camera.top = FLOOR_RADIUS;
    sun.shadow.camera.bottom = -FLOOR_RADIUS;
    // Ajustar near/far al tamaño real de la escena (como el ejemplo oficial
    // physics_rapier_basic) da más precisión al mapa de sombras que el 0,5–500 por defecto.
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 40;
    this.scene.add(sun);
  }

  private addFloor(): void {
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(FLOOR_RADIUS, 64),
      new THREE.MeshStandardMaterial({ color: '#1b1f27', roughness: 0.9 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const grid = new THREE.GridHelper(FLOOR_RADIUS * 2, 24, '#3a4150', '#262b35');
    grid.position.y = 0.001;
    this.scene.add(grid);
  }

  private readonly tick = (timestamp: number): void => {
    this.timer.update(timestamp);
    const delta = this.timer.getDelta();

    if (this.physics) {
      this.physics.step(delta);
    } else {
      this.levitate(delta, this.timer.getElapsed());
    }
    this.resizeToDisplaySize();
    this.updateHover();
    this.controls.update(delta);
    this.renderer.render(this.scene, this.camera);
  };

  private updateHover(): void {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const [hit] = this.raycaster.intersectObjects<Shape>(this.shapes, false);
    const next = hit?.object ?? null;

    if (next === this.hovered) return;

    this.hovered?.material.emissive.setRGB(0, 0, 0);
    next?.material.emissive.copy(HOVER_EMISSIVE);
    this.renderer.domElement.style.cursor = next ? 'pointer' : '';
    this.hovered = next;
  }

  /**
   * Patrón del manual oficial (responsive-hd-dpi): se comprueba en cada frame si el
   * canvas tiene el tamaño correcto. Así se detectan tanto cambios de tamaño del
   * contenedor como de `devicePixelRatio` (p. ej. al mover la ventana a otro monitor),
   * cosa que el evento `resize` no garantiza. La comprobación es barata.
   */
  private resizeToDisplaySize(): void {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (width === 0 || height === 0) return;

    const pixelRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);
    const canvas = this.renderer.domElement;
    if (canvas.width === Math.floor(width * pixelRatio) && canvas.height === Math.floor(height * pixelRatio)) return;

    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  };

  private readonly onPointerLeave = (): void => {
    this.pointer.set(Infinity, Infinity);
  };

  /** Clic: la figura cambia de color y, si ya hay física, salta (impulso hacia arriba + giro). */
  private readonly onClick = (): void => {
    if (!this.hovered) return;
    const body = this.physics?.bodyOf(this.hovered);
    if (body) {
      const mass = body.mass();
      body.applyImpulse({ x: (Math.random() - 0.5) * 2 * mass, y: 7 * mass, z: (Math.random() - 0.5) * 2 * mass }, true);
      body.applyTorqueImpulse(
        { x: (Math.random() - 0.5) * mass, y: (Math.random() - 0.5) * mass, z: (Math.random() - 0.5) * mass },
        true,
      );
    }
    this.hovered.material.color.setHSL(Math.random(), 0.7, 0.6);
    this.onSelect(this.hovered);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Space') {
      event.preventDefault();
      this.dropRandomShape();
    } else if (event.code === 'KeyR') {
      this.resetShapes();
    }
  };
}
