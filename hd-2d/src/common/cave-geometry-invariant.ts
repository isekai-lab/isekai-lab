import { AbstractMesh, InstancedMesh, Mesh, TransformNode, VertexBuffer } from "@babylonjs/core";

export const CAVE_GEOMETRY_INVARIANT_VERSION = 1;

export type CaveGeometryInvariantProof = Readonly<{
  passed: true;
  version: number;
  beforeHash: string;
  afterHash: string;
  meshCount: number;
  nodeCount: number;
  geometryCount: number;
}>;

type Snapshot = Readonly<{
  hash: string;
  nodes: readonly TransformNode[];
  parents: readonly unknown[];
  meshes: readonly AbstractMesh[];
  geometries: readonly object[];
}>;

class FastHash {
  private first = 0x811c9dc5;
  private second = 0x9e3779b9;
  private readonly numberBytes = new Uint8Array(8);
  private readonly numberView = new DataView(this.numberBytes.buffer);

  byte(value: number): void {
    this.first = Math.imul(this.first ^ value, 0x01000193) >>> 0;
    this.second = Math.imul(this.second ^ value, 0x85ebca6b) >>> 0;
  }

  string(value: string): void {
    this.number(value.length);
    for (let index = 0; index < value.length; index += 1) {
      const code = value.charCodeAt(index);
      this.byte(code & 0xff);
      this.byte(code >>> 8);
    }
  }

  number(value: number): void {
    this.numberView.setFloat64(0, value, true);
    this.bytes(this.numberBytes);
  }

  boolean(value: boolean): void { this.byte(value ? 1 : 0); }
  nullableNumber(value: number | null | undefined): void {
    this.byte(value == null ? 0 : 1);
    if (value != null) this.number(value);
  }

  bytes(values: Uint8Array): void {
    for (let index = 0; index < values.byteLength; index += 1) this.byte(values[index]);
  }

  values(values: ArrayLike<number> | null): void {
    if (!values) { this.byte(0); return; }
    this.byte(1);
    this.string(values.constructor?.name ?? "Array");
    this.number(values.length);
    if (ArrayBuffer.isView(values)) {
      const view = values as unknown as ArrayBufferView;
      this.bytes(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
      return;
    }
    for (let index = 0; index < values.length; index += 1) this.number(values[index]);
  }

  finish(): string {
    return `${this.first.toString(16).padStart(8, "0")}${this.second.toString(16).padStart(8, "0")}`;
  }
}

function meshSource(mesh: AbstractMesh): Mesh | null {
  if (mesh instanceof Mesh) return mesh;
  if (mesh instanceof InstancedMesh) return mesh.sourceMesh;
  return null;
}

function hashVector(hash: FastHash, values: ArrayLike<number>): void {
  for (let index = 0; index < values.length; index += 1) hash.number(values[index]);
}

function takeSnapshot(root: TransformNode): Snapshot {
  const nodes = [root, ...root.getDescendants(false).filter((node): node is TransformNode => node instanceof TransformNode)];
  const meshes = nodes.filter((node): node is AbstractMesh => node instanceof AbstractMesh);
  const parents = nodes.map((node) => node.parent);
  const nodeOrdinals = new Map<TransformNode, number>(nodes.map((node, index) => [node, index] as const));
  const hash = new FastHash();
  hash.string("cave-geometry-invariant");
  hash.number(CAVE_GEOMETRY_INVARIANT_VERSION);
  hash.number(nodes.length);
  hash.number(meshes.length);

  for (const node of nodes) {
    hash.number(nodeOrdinals.get(node.parent as TransformNode) ?? -1);
    hashVector(hash, node.position.asArray());
    hashVector(hash, node.rotation.asArray());
    hashVector(hash, node.scaling.asArray());
    hash.boolean(node.rotationQuaternion !== null);
    if (node.rotationQuaternion) hashVector(hash, node.rotationQuaternion.asArray());
    hashVector(hash, node.getPivotMatrix().asArray());
    hash.number(node.billboardMode);
    hash.boolean(node.isEnabled(false));
    if (!(node instanceof AbstractMesh)) continue;
    hash.boolean(node.isVisible);
    hash.number(node.visibility);
    const material = node.material;
    hash.string(material?.getClassName() ?? "null");
    hash.nullableNumber(material?.alpha);
    hash.boolean(material?.backFaceCulling ?? false);
    hash.boolean(material?.cullBackFaces ?? false);
    hash.nullableNumber(material?.sideOrientation);
    hash.nullableNumber(material?.transparencyMode);
    hash.nullableNumber(material?.alphaMode);
    hash.boolean(material?.disableDepthWrite ?? false);
    hash.boolean(material?.forceDepthWrite ?? false);
    hash.boolean(material?.needDepthPrePass ?? false);
    hash.boolean(material?.separateCullingPass ?? false);
  }

  const geometrySources = new Map<object, Mesh>();
  for (const mesh of meshes) {
    const source = meshSource(mesh);
    if (source?.geometry && !geometrySources.has(source.geometry)) geometrySources.set(source.geometry, source);
  }
  hash.number(geometrySources.size);
  for (const source of geometrySources.values()) {
    hash.values(source.getVerticesData(VertexBuffer.PositionKind));
    hash.values(source.getVerticesData(VertexBuffer.NormalKind));
    hash.values(source.getVerticesData(VertexBuffer.UVKind));
    hash.values(source.getIndices());
  }
  return { hash: hash.finish(), nodes, parents, meshes, geometries: [...geometrySources.keys()] };
}

export function captureCaveGeometryInvariant(root: TransformNode): Snapshot {
  return takeSnapshot(root);
}

export function verifyCaveGeometryInvariant(before: Snapshot, root: TransformNode): CaveGeometryInvariantProof {
  const after = takeSnapshot(root);
  const sameReferences = before.nodes.length === after.nodes.length
    && before.nodes.every((node, index) => after.nodes[index] === node)
    && before.parents.every((parent, index) => after.parents[index] === parent)
    && before.geometries.length === after.geometries.length
    && before.geometries.every((geometry, index) => after.geometries[index] === geometry);
  if (!sameReferences || before.hash !== after.hash) {
    throw new Error(`Cave material binding changed protected geometry or render-presence state (${before.hash} -> ${after.hash})`);
  }
  return {
    passed: true,
    version: CAVE_GEOMETRY_INVARIANT_VERSION,
    beforeHash: before.hash,
    afterHash: after.hash,
    meshCount: after.meshes.length,
    nodeCount: after.nodes.length,
    geometryCount: after.geometries.length,
  };
}

export function guardCaveMaterialBinding<T>(root: TransformNode, bind: () => T): { value: T; proof: CaveGeometryInvariantProof } {
  const before = captureCaveGeometryInvariant(root);
  const value = bind();
  return { value, proof: verifyCaveGeometryInvariant(before, root) };
}
