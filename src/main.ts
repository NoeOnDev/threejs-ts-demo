import './style.css';
import { App } from './scene/App';

const container = document.querySelector<HTMLDivElement>('#app');
if (!container) throw new Error('No se encontró el elemento #app');

const hud = document.createElement('div');
hud.className = 'hud';
hud.innerHTML = `
  <h1>Three.js + TypeScript</h1>
  <p>Arrastra para orbitar · rueda para zoom.</p>
  <p><strong>Clic</strong> en una figura: salta y cambia de color.</p>
  <p><strong>Espacio</strong>: soltar otra figura · <strong>R</strong>: reiniciar.</p>
  <p id="physics-status" class="status">Cargando física…</p>
  <p id="selection"></p>
`;
document.body.appendChild(hud);
const selection = hud.querySelector<HTMLParagraphElement>('#selection')!;
const physicsStatus = hud.querySelector<HTMLParagraphElement>('#physics-status')!;

// La escena se pinta ya; la física llega después (ver App.physicsReady).
const app = new App(container, (shape) => {
  selection.innerHTML = `Seleccionado: <strong>${shape.userData.name}</strong>`;
});
app.start();

app.physicsReady.then(
  () => physicsStatus.remove(),
  (error: unknown) => {
    console.error('No se pudo cargar la física', error);
    physicsStatus.textContent = 'No se pudo cargar la física.';
    physicsStatus.classList.add('error');
  },
);

// Con HMR de Vite, libera la escena anterior antes de crear la nueva.
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    app.dispose();
    hud.remove();
  });
}
