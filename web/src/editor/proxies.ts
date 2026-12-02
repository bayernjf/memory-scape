import * as THREE from "three";
import type { ProxyKind, SceneObject, Transform3D } from "./types";

const DEG = Math.PI / 180;

interface ProxySize {
  width: number;
  height: number;
  depth: number;
}

const SIZES: Record<ProxyKind, ProxySize> = {
  box: { width: 0.42, height: 0.42, depth: 0.42 },
  cylinder: { width: 0.3, height: 0.52, depth: 0.3 },
  plane: { width: 0.6, height: 0.6, depth: 0.04 },
  sphere: { width: 0.44, height: 0.44, depth: 0.44 },
};

export function proxySize(kind: ProxyKind): ProxySize {
  return SIZES[kind];
}

export interface ProxyVisual {
  group: THREE.Group;
  body: THREE.Mesh;
  edges: THREE.LineSegments;
  selection: THREE.Mesh;
  label: THREE.Sprite;
  labelTexture: THREE.CanvasTexture;
  labelCanvas: HTMLCanvasElement;
}

function geometryFor(kind: ProxyKind): THREE.BufferGeometry {
  const size = SIZES[kind];
  if (kind === "cylinder") {
    return new THREE.CylinderGeometry(size.width / 2, size.width / 2, size.height, 20);
  }
  if (kind === "plane") {
    return new THREE.PlaneGeometry(size.width, size.height);
  }
  if (kind === "sphere") {
    return new THREE.SphereGeometry(size.width / 2, 20, 14);
  }
  return new THREE.BoxGeometry(size.width, size.height, size.depth);
}

function createLabelCanvas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  return canvas;
}

function drawLabel(canvas: HTMLCanvasElement, text: string): void {
  const context = canvas.getContext("2d");
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "rgba(8, 14, 20, 0.78)";
  context.strokeStyle = "rgba(143, 211, 255, 0.65)";
  context.lineWidth = 4;
  const radius = 28;
  const width = canvas.width - 8;
  const height = canvas.height - 8;
  context.beginPath();
  context.roundRect(4, 4, width, height, radius);
  context.fill();
  context.stroke();
  context.fillStyle = "#e8eef3";
  context.font = '52px "PingFang SC", "Hiragino Sans GB", sans-serif';
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, canvas.width / 2, canvas.height / 2 + 2, width - 32);
}

export function createProxyVisual(object: SceneObject, upSign = 1): ProxyVisual {
  const size = SIZES[object.kind];
  const geometry = geometryFor(object.kind);

  const body = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(object.color),
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  body.userData.objectId = object.id;
  body.userData.pickable = true;

  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(geometry),
    new THREE.LineBasicMaterial({
      color: new THREE.Color(object.color),
      transparent: true,
      opacity: 0.9,
    }),
  );

  const labelCanvas = createLabelCanvas();
  drawLabel(labelCanvas, object.name);
  const labelTexture = new THREE.CanvasTexture(labelCanvas);
  labelTexture.colorSpace = THREE.SRGBColorSpace;
  const label = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: labelTexture,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    }),
  );
  label.scale.set(0.62, 0.155, 1);
  label.position.set(0, upSign * (size.height / 2 + 0.12), 0);
  label.renderOrder = 20;

  const selection = new THREE.Mesh(
    new THREE.BoxGeometry(size.width * 1.08, size.height * 1.08, Math.max(size.depth, 0.04) * 1.08),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      wireframe: true,
      transparent: true,
      opacity: 0.55,
      depthTest: false,
    }),
  );
  selection.visible = false;
  selection.renderOrder = 15;

  const group = new THREE.Group();
  group.userData.objectId = object.id;
  group.add(body, edges, selection, label);
  applyProxyTransform(group, object.transform);

  return { group, body, edges, selection, label, labelTexture, labelCanvas };
}

export function applyProxyTransform(group: THREE.Group, transform: Transform3D): void {
  const [x, y, z] = transform.position;
  group.position.set(x, y, z);
  group.rotation.set(
    transform.rotation[0] * DEG,
    transform.rotation[1] * DEG,
    transform.rotation[2] * DEG,
    "YXZ",
  );
  group.scale.set(transform.scale[0], transform.scale[1], transform.scale[2]);
  group.updateMatrixWorld(true);
}

export function setProxySelected(visual: ProxyVisual, selected: boolean): void {
  visual.selection.visible = selected;
  const material = visual.body.material;
  if (material instanceof THREE.MeshBasicMaterial) {
    material.opacity = selected ? 0.6 : 0.42;
  }
}

export function setProxyLabel(visual: ProxyVisual, text: string): void {
  drawLabel(visual.labelCanvas, text);
  visual.labelTexture.needsUpdate = true;
}

export function disposeProxyVisual(visual: ProxyVisual): void {
  visual.group.removeFromParent();
  visual.group.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.LineSegments) {
      child.geometry.dispose();
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      for (const material of materials) material.dispose();
    }
    if (child instanceof THREE.Sprite) {
      child.material.map?.dispose();
      child.material.dispose();
    }
  });
}
