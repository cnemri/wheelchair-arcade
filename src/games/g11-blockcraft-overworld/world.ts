import * as THREE from 'three';
import {
  BLOCK_DEFS,
  BlockType,
  CHUNK_SIZE,
  CHUNKS_X,
  CHUNKS_Z,
  CRAFTING_TABLE_GRID,
  HALF_X,
  HALF_Z,
  PORTAL_CENTER_GRID,
  SPAWN_GRID,
  WATER_LEVEL,
  WORLD_X,
  WORLD_Y,
  WORLD_Z,
  gridToWorldX,
  gridToWorldZ,
} from './constants';
import { ATLAS_COLS, ATLAS_ROWS, TILE_PX, type VoxelTexturePack } from './textures';

export interface VoxelRaycastHit {
  hit: true;
  gx: number;
  gy: number;
  gz: number;
  nx: number;
  ny: number;
  nz: number;
  placeGx: number;
  placeGy: number;
  placeGz: number;
  block: BlockType;
  distance: number;
}

export interface ChestState {
  gx: number;
  gy: number;
  gz: number;
  opened: boolean;
  label: string;
  loot: {
    diamond: number;
    redstone: number;
    iron: number;
    gold: number;
    torch: number;
    slime: number;
    tnt: number;
  };
}

export interface TorchProp {
  gx: number;
  gy: number;
  gz: number;
  mesh: THREE.Group;
  flame: THREE.Mesh;
  phase: number;
}

export interface VoxelWorld {
  group: THREE.Group;
  opaqueMaterial: THREE.MeshStandardMaterial;
  waterMaterial: THREE.MeshStandardMaterial;
  chests: ChestState[];
  getBlock(gx: number, gy: number, gz: number): BlockType;
  setBlock(gx: number, gy: number, gz: number, type: BlockType): void;
  isSolid(gx: number, gy: number, gz: number): boolean;
  isWater(gx: number, gy: number, gz: number): boolean;
  isOpaque(gx: number, gy: number, gz: number): boolean;
  getSurfaceY(wx: number, wz: number, maxStartY?: number): number;
  rebuildDirtyChunks(): void;
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): VoxelRaycastHit | null;
  findChestAt(gx: number, gy: number, gz: number): ChestState | undefined;
  findNearestOre(wx: number, wy: number, wz: number, blockType: BlockType): THREE.Vector3 | null;
  getTorchPositions(): Array<{ x: number; y: number; z: number }>;
  update(dt: number, elapsed: number, playerPos: THREE.Vector3, nightFactor: number): void;
  reset(): void;
  dispose(): void;
}

interface ChunkData {
  cx: number;
  cz: number;
  opaqueMesh: THREE.Mesh;
  waterMesh: THREE.Mesh;
  dirty: boolean;
}

function makeSeededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(x: number, z: number): number {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function smoothNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x: number, z: number): number {
  let v = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < 3; i++) {
    v += smoothNoise2D(x * freq, z * freq) * amp;
    freq *= 2.05;
    amp *= 0.48;
  }
  return v;
}

const AO_CURVE = [0.54, 0.72, 0.87, 1.0];

interface FaceDef {
  dir: [number, number, number];
  shade: number;
  faceKind: 'top' | 'bottom' | 'side' | 'front';
  /** 4 vertices in CCW order looking from outside the face, in [0..1] block-local coordinates */
  corners: ReadonlyArray<{
    pos: [number, number, number];
    uv: [number, number]; // 0 or 1 in tile space (v=1 is top of tile!)
    aoAxes: [[number, number, number], [number, number, number]];
  }>;
}

const FACES: readonly FaceDef[] = [
  // +Y Top
  {
    dir: [0, 1, 0],
    shade: 1.0,
    faceKind: 'top',
    corners: [
      { pos: [0, 1, 0], uv: [0, 1], aoAxes: [[-1, 0, 0], [0, 0, -1]] },
      { pos: [0, 1, 1], uv: [0, 0], aoAxes: [[-1, 0, 0], [0, 0, 1]] },
      { pos: [1, 1, 1], uv: [1, 0], aoAxes: [[1, 0, 0], [0, 0, 1]] },
      { pos: [1, 1, 0], uv: [1, 1], aoAxes: [[1, 0, 0], [0, 0, -1]] },
    ],
  },
  // -Y Bottom
  {
    dir: [0, -1, 0],
    shade: 0.58,
    faceKind: 'bottom',
    corners: [
      { pos: [0, 0, 1], uv: [0, 0], aoAxes: [[-1, 0, 0], [0, 0, 1]] },
      { pos: [0, 0, 0], uv: [0, 1], aoAxes: [[-1, 0, 0], [0, 0, -1]] },
      { pos: [1, 0, 0], uv: [1, 1], aoAxes: [[1, 0, 0], [0, 0, -1]] },
      { pos: [1, 0, 1], uv: [1, 0], aoAxes: [[1, 0, 0], [0, 0, 1]] },
    ],
  },
  // +Z South (Front)
  {
    dir: [0, 0, 1],
    shade: 0.87,
    faceKind: 'front',
    corners: [
      { pos: [0, 1, 1], uv: [0, 1], aoAxes: [[-1, 0, 0], [0, 1, 0]] },
      { pos: [0, 0, 1], uv: [0, 0], aoAxes: [[-1, 0, 0], [0, -1, 0]] },
      { pos: [1, 0, 1], uv: [1, 0], aoAxes: [[1, 0, 0], [0, -1, 0]] },
      { pos: [1, 1, 1], uv: [1, 1], aoAxes: [[1, 0, 0], [0, 1, 0]] },
    ],
  },
  // -Z North
  {
    dir: [0, 0, -1],
    shade: 0.85,
    faceKind: 'side',
    corners: [
      { pos: [1, 1, 0], uv: [0, 1], aoAxes: [[1, 0, 0], [0, 1, 0]] },
      { pos: [1, 0, 0], uv: [0, 0], aoAxes: [[1, 0, 0], [0, -1, 0]] },
      { pos: [0, 0, 0], uv: [1, 0], aoAxes: [[-1, 0, 0], [0, -1, 0]] },
      { pos: [0, 1, 0], uv: [1, 1], aoAxes: [[-1, 0, 0], [0, 1, 0]] },
    ],
  },
  // +X East
  {
    dir: [1, 0, 0],
    shade: 0.78,
    faceKind: 'side',
    corners: [
      { pos: [1, 1, 1], uv: [0, 1], aoAxes: [[0, 0, 1], [0, 1, 0]] },
      { pos: [1, 0, 1], uv: [0, 0], aoAxes: [[0, 0, 1], [0, -1, 0]] },
      { pos: [1, 0, 0], uv: [1, 0], aoAxes: [[0, 0, -1], [0, -1, 0]] },
      { pos: [1, 1, 0], uv: [1, 1], aoAxes: [[0, 0, -1], [0, 1, 0]] },
    ],
  },
  // -X West
  {
    dir: [-1, 0, 0],
    shade: 0.76,
    faceKind: 'side',
    corners: [
      { pos: [0, 1, 0], uv: [0, 1], aoAxes: [[0, 0, -1], [0, 1, 0]] },
      { pos: [0, 0, 0], uv: [0, 0], aoAxes: [[0, 0, -1], [0, -1, 0]] },
      { pos: [0, 0, 1], uv: [1, 0], aoAxes: [[0, 0, 1], [0, -1, 0]] },
      { pos: [0, 1, 1], uv: [1, 1], aoAxes: [[0, 0, 1], [0, 1, 0]] },
    ],
  },
];

function idx3(gx: number, gy: number, gz: number): number {
  return (gy * WORLD_Z + gz) * WORLD_X + gx;
}

export function createVoxelWorld(textures: VoxelTexturePack): VoxelWorld {
  const blocks = new Uint8Array(WORLD_X * WORLD_Y * WORLD_Z);
  const group = new THREE.Group();
  group.name = 'BlockcraftVoxelWorld';

  const opaqueMaterial = new THREE.MeshStandardMaterial({
    map: textures.atlasMap,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: textures.emissiveMap,
    emissiveIntensity: 1.05,
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.04,
  });

  const waterMaterial = new THREE.MeshStandardMaterial({
    map: textures.waterMap,
    color: new THREE.Color('#5bc2ff'),
    transparent: true,
    opacity: 0.74,
    roughness: 0.16,
    metalness: 0.12,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // Shared prop geometries & materials (torches & voxel wildflowers)
  const propGroup = new THREE.Group();
  propGroup.name = 'VoxelProps';
  group.add(propGroup);

  const torchStickGeo = new THREE.BoxGeometry(0.14, 0.56, 0.14);
  const torchStickMat = new THREE.MeshStandardMaterial({ color: '#7c562c', roughness: 0.9 });
  const torchFlameGeo = new THREE.BoxGeometry(0.18, 0.2, 0.18);
  const torchFlameMat = new THREE.MeshBasicMaterial({ color: '#ffd354' });

  const flowerStemGeo = new THREE.BoxGeometry(0.08, 0.38, 0.08);
  const flowerStemMat = new THREE.MeshStandardMaterial({ color: '#3b8c2c', roughness: 0.85 });
  const flowerTopGeo = new THREE.BoxGeometry(0.24, 0.18, 0.24);
  const poppyMat = new THREE.MeshStandardMaterial({ color: '#e63939', roughness: 0.75 });
  const dandelionMat = new THREE.MeshStandardMaterial({ color: '#f7d83b', roughness: 0.75 });

  // Pool of dynamic point lights assigned smoothly to the nearest 7 torches!
  const MAX_TORCH_LIGHTS = 7;
  const torchLights: THREE.PointLight[] = [];
  for (let i = 0; i < MAX_TORCH_LIGHTS; i++) {
    const light = new THREE.PointLight('#ffaa44', 0, 12.5, 1.7);
    light.visible = false;
    group.add(light);
    torchLights.push(light);
  }

  const torchProps = new Map<string, TorchProp>();
  const flowerProps = new Map<string, THREE.Group>();
  const chests: ChestState[] = [];

  // Initialize 4x4 chunk meshes
  const chunks: ChunkData[] = [];
  for (let cz = 0; cz < CHUNKS_Z; cz++) {
    for (let cx = 0; cx < CHUNKS_X; cx++) {
      const opaqueMesh = new THREE.Mesh(new THREE.BufferGeometry(), opaqueMaterial);
      opaqueMesh.castShadow = true;
      opaqueMesh.receiveShadow = true;
      opaqueMesh.frustumCulled = false;

      const waterMesh = new THREE.Mesh(new THREE.BufferGeometry(), waterMaterial);
      waterMesh.receiveShadow = true;
      waterMesh.frustumCulled = false;
      waterMesh.renderOrder = 2;

      group.add(opaqueMesh, waterMesh);
      chunks.push({ cx, cz, opaqueMesh, waterMesh, dirty: true });
    }
  }

  const inBounds = (gx: number, gy: number, gz: number): boolean =>
    gx >= 0 && gx < WORLD_X && gy >= 0 && gy < WORLD_Y && gz >= 0 && gz < WORLD_Z;

  const getBlock = (gx: number, gy: number, gz: number): BlockType => {
    if (!inBounds(gx, gy, gz)) return BlockType.AIR;
    return blocks[idx3(gx, gy, gz)] as BlockType;
  };

  const isOpaque = (gx: number, gy: number, gz: number): boolean => {
    const b = getBlock(gx, gy, gz);
    return BLOCK_DEFS[b]?.opaqueCube ?? false;
  };

  const isSolid = (gx: number, gy: number, gz: number): boolean => {
    const b = getBlock(gx, gy, gz);
    return BLOCK_DEFS[b]?.solid ?? false;
  };

  const isWater = (gx: number, gy: number, gz: number): boolean => getBlock(gx, gy, gz) === BlockType.WATER;

  const propKey = (gx: number, gy: number, gz: number) => `${gx},${gy},${gz}`;

  const removePropAt = (gx: number, gy: number, gz: number) => {
    const k = propKey(gx, gy, gz);
    const t = torchProps.get(k);
    if (t) {
      propGroup.remove(t.mesh);
      torchProps.delete(k);
    }
    const f = flowerProps.get(k);
    if (f) {
      propGroup.remove(f);
      flowerProps.delete(k);
    }
  };

  const syncPropAt = (gx: number, gy: number, gz: number, type: BlockType) => {
    removePropAt(gx, gy, gz);
    const wx = gridToWorldX(gx);
    const wz = gridToWorldZ(gz);
    const k = propKey(gx, gy, gz);

    if (type === BlockType.TORCH) {
      const g = new THREE.Group();
      g.position.set(wx, gy, wz);
      const stick = new THREE.Mesh(torchStickGeo, torchStickMat);
      stick.position.y = 0.28;
      stick.castShadow = true;
      const flame = new THREE.Mesh(torchFlameGeo, torchFlameMat);
      flame.position.y = 0.63;
      g.add(stick, flame);
      propGroup.add(g);
      torchProps.set(k, { gx, gy, gz, mesh: g, flame, phase: (gx * 1.7 + gz * 2.3) % 6.28 });
    } else if (type === BlockType.FLOWER_RED || type === BlockType.FLOWER_YELLOW) {
      const g = new THREE.Group();
      g.position.set(wx + (hash2D(gx, gz) - 0.5) * 0.24, gy, wz + (hash2D(gz, gx) - 0.5) * 0.24);
      const stem = new THREE.Mesh(flowerStemGeo, flowerStemMat);
      stem.position.y = 0.19;
      const top = new THREE.Mesh(
        flowerTopGeo,
        type === BlockType.FLOWER_RED ? poppyMat : dandelionMat,
      );
      top.position.y = 0.42;
      top.rotation.y = hash2D(gx * 3, gz * 5) * Math.PI;
      g.add(stem, top);
      propGroup.add(g);
      flowerProps.set(k, g);
    }
  };

  const markChunkDirtyAt = (gx: number, gz: number) => {
    const cx = Math.floor(gx / CHUNK_SIZE);
    const cz = Math.floor(gz / CHUNK_SIZE);
    const mark = (x: number, z: number) => {
      if (x >= 0 && x < CHUNKS_X && z >= 0 && z < CHUNKS_Z) {
        chunks[z * CHUNKS_X + x].dirty = true;
      }
    };
    mark(cx, cz);
    const lx = gx % CHUNK_SIZE;
    const lz = gz % CHUNK_SIZE;
    if (lx === 0) mark(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) mark(cx + 1, cz);
    if (lz === 0) mark(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) mark(cx, cz + 1);
    // Diagonal AO neighbor chunks
    if (lx === 0 && lz === 0) mark(cx - 1, cz - 1);
    if (lx === CHUNK_SIZE - 1 && lz === 0) mark(cx + 1, cz - 1);
    if (lx === 0 && lz === CHUNK_SIZE - 1) mark(cx - 1, cz + 1);
    if (lx === CHUNK_SIZE - 1 && lz === CHUNK_SIZE - 1) mark(cx + 1, cz + 1);
  };

  const setBlockRaw = (gx: number, gy: number, gz: number, type: BlockType) => {
    if (!inBounds(gx, gy, gz)) return;
    blocks[idx3(gx, gy, gz)] = type;
  };

  const setBlock = (gx: number, gy: number, gz: number, type: BlockType) => {
    if (!inBounds(gx, gy, gz)) return;
    const prev = blocks[idx3(gx, gy, gz)] as BlockType;
    if (prev === type) return;
    blocks[idx3(gx, gy, gz)] = type;
    syncPropAt(gx, gy, gz, type);
    markChunkDirtyAt(gx, gz);
  };

  const buildChunkMesh = (chunk: ChunkData) => {
    chunk.dirty = false;
    const xStart = chunk.cx * CHUNK_SIZE;
    const zStart = chunk.cz * CHUNK_SIZE;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];

    const wPositions: number[] = [];
    const wNormals: number[] = [];
    const wUvs: number[] = [];
    const wIndices: number[] = [];

    const atlasW = ATLAS_COLS * TILE_PX;
    const atlasH = ATLAS_ROWS * TILE_PX;
    const epsU = 0.08 / atlasW;
    const epsV = 0.08 / atlasH;

    let vertCount = 0;
    let wVertCount = 0;

    for (let gy = 0; gy < WORLD_Y; gy++) {
      for (let gz = zStart; gz < zStart + CHUNK_SIZE; gz++) {
        for (let gx = xStart; gx < xStart + CHUNK_SIZE; gx++) {
          const b = blocks[idx3(gx, gy, gz)] as BlockType;
          if (b === BlockType.AIR) continue;
          const def = BLOCK_DEFS[b];

          const wx0 = gx - HALF_X;
          const wz0 = gz - HALF_Z;

          if (def.isWater) {
            // Render exposed water top surface (slightly recessed 0.14 below full block top, authentic Minecraft look!)
            const above = getBlock(gx, gy + 1, gz);
            if (above === BlockType.AIR || BLOCK_DEFS[above]?.isProp) {
              const wy = gy + 0.86;
              wPositions.push(
                wx0, wy, wz0,
                wx0, wy, wz0 + 1,
                wx0 + 1, wy, wz0 + 1,
                wx0 + 1, wy, wz0,
              );
              wNormals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
              wUvs.push(0, 1, 0, 0, 1, 0, 1, 1);
              wIndices.push(
                wVertCount, wVertCount + 1, wVertCount + 2,
                wVertCount, wVertCount + 2, wVertCount + 3,
              );
              wVertCount += 4;
            }
            continue;
          }

          if (!def.opaqueCube) continue;

          for (let f = 0; f < 6; f++) {
            const face = FACES[f];
            const [nx, ny, nz] = face.dir;
            const nbx = gx + nx;
            const nby = gy + ny;
            const nbz = gz + nz;
            if (isOpaque(nbx, nby, nbz)) continue;

            // Resolve tile index for this face
            let tileIdx = def.tiles.side;
            if (face.faceKind === 'top') tileIdx = def.tiles.top;
            else if (face.faceKind === 'bottom') tileIdx = def.tiles.bottom;
            else if (face.faceKind === 'front' && def.tiles.front !== undefined) {
              tileIdx = def.tiles.front;
            }

            const col = tileIdx % ATLAS_COLS;
            const row = Math.floor(tileIdx / ATLAS_COLS);
            const u0 = (col * TILE_PX) / atlasW + epsU;
            const u1 = ((col + 1) * TILE_PX) / atlasW - epsU;
            const vTop = 1 - (row * TILE_PX) / atlasH - epsV;
            const vBot = 1 - ((row + 1) * TILE_PX) / atlasH + epsV;

            const aos: [number, number, number, number] = [1, 1, 1, 1];

            for (let c = 0; c < 4; c++) {
              const corner = face.corners[c];
              positions.push(wx0 + corner.pos[0], gy + corner.pos[1], wz0 + corner.pos[2]);
              normals.push(nx, ny, nz);
              uvs.push(corner.uv[0] === 0 ? u0 : u1, corner.uv[1] === 1 ? vTop : vBot);

              // Per-vertex Smooth Voxel Ambient Occlusion
              const [a1, a2] = corner.aoAxes;
              const s1 = isOpaque(nbx + a1[0], nby + a1[1], nbz + a1[2]) ? 1 : 0;
              const s2 = isOpaque(nbx + a2[0], nby + a2[1], nbz + a2[2]) ? 1 : 0;
              const diag = isOpaque(
                nbx + a1[0] + a2[0],
                nby + a1[1] + a2[1],
                nbz + a1[2] + a2[2],
              )
                ? 1
                : 0;
              const aoLevel = s1 && s2 ? 0 : 3 - (s1 + s2 + diag);
              const ao = AO_CURVE[aoLevel];
              aos[c] = ao;

              const shade = face.shade * ao;
              colors.push(shade, shade, shade);
            }

            // Flip quad triangulation diagonal to eliminate AO interpolation creases
            if (aos[0] + aos[2] < aos[1] + aos[3]) {
              indices.push(
                vertCount + 1, vertCount + 2, vertCount + 3,
                vertCount + 1, vertCount + 3, vertCount + 0,
              );
            } else {
              indices.push(
                vertCount + 0, vertCount + 1, vertCount + 2,
                vertCount + 0, vertCount + 2, vertCount + 3,
              );
            }
            vertCount += 4;
          }
        }
      }
    }

    const oldOpaqueGeo = chunk.opaqueMesh.geometry;
    const nextOpaqueGeo = new THREE.BufferGeometry();
    nextOpaqueGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    nextOpaqueGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    nextOpaqueGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    nextOpaqueGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    nextOpaqueGeo.setIndex(indices);
    nextOpaqueGeo.computeBoundingSphere();
    chunk.opaqueMesh.geometry = nextOpaqueGeo;
    oldOpaqueGeo.dispose();

    const oldWaterGeo = chunk.waterMesh.geometry;
    const nextWaterGeo = new THREE.BufferGeometry();
    nextWaterGeo.setAttribute('position', new THREE.Float32BufferAttribute(wPositions, 3));
    nextWaterGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wNormals, 3));
    nextWaterGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wUvs, 2));
    nextWaterGeo.setIndex(wIndices);
    nextWaterGeo.computeBoundingSphere();
    chunk.waterMesh.geometry = nextWaterGeo;
    oldWaterGeo.dispose();
  };

  const rebuildDirtyChunks = () => {
    for (const ch of chunks) {
      if (ch.dirty) buildChunkMesh(ch);
    }
  };

  // =========================================================================
  // Deterministic Handcrafted + Procedural Minecraft Overworld Generator
  // =========================================================================
  const generateOverworld = () => {
    blocks.fill(BlockType.AIR);
    for (const k of Array.from(torchProps.keys())) {
      const [x, y, z] = k.split(',').map(Number);
      removePropAt(x, y, z);
    }
    for (const k of Array.from(flowerProps.keys())) {
      const [x, y, z] = k.split(',').map(Number);
      removePropAt(x, y, z);
    }
    chests.length = 0;

    const rand = makeSeededRand(202611);
    const heightMap = new Int32Array(WORLD_X * WORLD_Z);

    // 1. Base sculptural voxel terrain heightmap with distinct biome regions
    for (let gz = 0; gz < WORLD_Z; gz++) {
      for (let gx = 0; gx < WORLD_X; gx++) {
        // River channel winding diagonally through South-East
        const riverCenterX = 43 + Math.sin(gz * 0.11) * 4.5 + (gz - 32) * 0.16;
        const distRiver = Math.abs(gx - riverCenterX);
        const inSouthEast = gz > 14;

        // Smooth spawn meadow plateau around center (32, 30)
        const distCenter = Math.hypot(gx - 31, gz - 31);
        const plateauBlend = THREE.MathUtils.clamp(1 - (distCenter - 8) / 9, 0, 1);

        // Rolling hills base
        const n = fbm2D(gx * 0.055 + 4.1, gz * 0.055 - 2.3);
        let h = 6 + (n - 0.45) * 6.0;

        // North-East terraced Crag & Ore Mountain (gx > 42, gz < 30)
        const cragDx = Math.max(0, (gx - 40) / 18);
        const cragDz = Math.max(0, (30 - gz) / 22);
        const cragFactor = cragDx * cragDz;
        h += cragFactor * 10.5;

        // West gentle woodland rolling hills
        if (gx < 22 && gz < 44) {
          h += (1 - gx / 22) * 2.8;
        }

        // Blend central plaza flat to y = 6
        h = THREE.MathUtils.lerp(h, 6.0, plateauBlend);

        // Carve river valley
        if (inSouthEast && distRiver < 5.5) {
          const rBlend = Math.cos((distRiver / 5.5) * (Math.PI / 2));
          h = THREE.MathUtils.lerp(h, 2.2, rBlend * rBlend);
        }

        // Gentle island edge terrace so edges feel framed cleanly
        const edgeDist = Math.min(gx, gz, WORLD_X - 1 - gx, WORLD_Z - 1 - gz);
        if (edgeDist < 3) {
          h = Math.min(h, WATER_LEVEL - 1 + edgeDist * 0.4);
        }

        const topY = Math.max(2, Math.min(20, Math.round(h)));
        heightMap[gz * WORLD_X + gx] = topY;

        for (let gy = 0; gy <= topY; gy++) {
          if (gy === 0) {
            setBlockRaw(gx, gy, gz, BlockType.BEDROCK);
          } else if (gy < topY - 2) {
            setBlockRaw(gx, gy, gz, BlockType.STONE);
          } else if (gy < topY) {
            const isBeach = topY <= WATER_LEVEL + 1 && inSouthEast && distRiver < 7.5;
            setBlockRaw(gx, gy, gz, isBeach ? BlockType.SANDSTONE : BlockType.DIRT);
          } else {
            const isBeach = topY <= WATER_LEVEL + 1 && (inSouthEast && distRiver < 7.5 || edgeDist < 4);
            const isRockyPeak = topY >= 12 && gx > 42 && gz < 28;
            setBlockRaw(
              gx,
              gy,
              gz,
              isBeach ? BlockType.SAND : isRockyPeak ? BlockType.STONE : BlockType.GRASS,
            );
          }
        }

        // Fill river & shoreline water up to WATER_LEVEL
        if (topY < WATER_LEVEL) {
          for (let wy = topY + 1; wy <= WATER_LEVEL; wy++) {
            setBlockRaw(gx, wy, gz, BlockType.WATER);
          }
        }
      }
    }

    const fillBox = (
      x0: number,
      y0: number,
      z0: number,
      x1: number,
      y1: number,
      z1: number,
      b: BlockType,
    ) => {
      for (let y = y0; y <= y1; y++) {
        for (let z = z0; z <= z1; z++) {
          for (let x = x0; x <= x1; x++) {
            setBlockRaw(x, y, z, b);
          }
        }
      }
    };

    // 2. Central Spawn Plaza & Cobblestone Pathway
    fillBox(26, 6, 26, 38, 6, 40, BlockType.GRASS);
    fillBox(26, 7, 26, 38, 13, 40, BlockType.AIR);
    // Warm cobblestone walkway from Spawn -> Crafting Cottage -> Portal -> River Bridge
    for (let z = 25; z <= 38; z++) {
      setBlockRaw(31, 6, z, z % 3 === 0 ? BlockType.MOSSY_COBBLE : BlockType.COBBLESTONE);
      setBlockRaw(32, 6, z, BlockType.COBBLESTONE);
      setBlockRaw(33, 6, z, z % 4 === 0 ? BlockType.MOSSY_COBBLE : BlockType.COBBLESTONE);
    }
    for (let x = 25; x <= 40; x++) {
      setBlockRaw(x, 6, 32, BlockType.COBBLESTONE);
      setBlockRaw(x, 6, 33, x % 3 === 0 ? BlockType.MOSSY_COBBLE : BlockType.COBBLESTONE);
    }

    // 3. Majestic Obsidian Nether Portal Altar (North of Spawn at z = 21)
    const px = PORTAL_CENTER_GRID.x;
    const pz = PORTAL_CENTER_GRID.z;
    // Clear flat stone dais
    fillBox(px - 5, 6, pz - 4, px + 5, 6, pz + 4, BlockType.COBBLESTONE);
    fillBox(px - 5, 7, pz - 4, px + 5, 16, pz + 4, BlockType.AIR);
    // Stepped 1-block smooth dais (accessible from all sides!)
    fillBox(px - 4, 7, pz - 3, px + 4, 7, pz + 3, BlockType.MOSSY_COBBLE);
    fillBox(px - 2, 7, pz - 1, px + 2, 7, pz + 1, BlockType.GOLD_BLOCK);
    // Accessible approach step
    fillBox(px - 2, 6, pz + 4, px + 2, 6, pz + 5, BlockType.COBBLESTONE);
    // 5-wide x 6-tall Obsidian Portal Frame (inner opening 3 wide x 4 tall so wheelchair rolls right through!)
    for (let dx = -2; dx <= 2; dx++) {
      setBlockRaw(px + dx, 7, pz, BlockType.PORTAL_FRAME);
      setBlockRaw(px + dx, 12, pz, BlockType.PORTAL_FRAME);
    }
    for (let dy = 8; dy <= 11; dy++) {
      setBlockRaw(px - 2, dy, pz, BlockType.PORTAL_FRAME);
      setBlockRaw(px + 2, dy, pz, BlockType.PORTAL_FRAME);
    }
    // Flanking glowstone-crowned torch pillars
    for (const side of [-4, 4]) {
      setBlockRaw(px + side, 8, pz + 2, BlockType.MOSSY_COBBLE);
      setBlockRaw(px + side, 9, pz + 2, BlockType.GLOWSTONE);
      setBlockRaw(px + side, 10, pz + 2, BlockType.TORCH);
      setBlockRaw(px + side, 8, pz - 2, BlockType.MOSSY_COBBLE);
      setBlockRaw(px + side, 9, pz - 2, BlockType.TORCH);
    }

    // 4. Cozy Village Cottage & Iconic Crafting Table (West of Spawn)
    const cx0 = 18;
    const cz0 = 26;
    fillBox(cx0 - 1, 6, cz0 - 1, cx0 + 7, 6, cz0 + 7, BlockType.GRASS);
    fillBox(cx0 - 1, 7, cz0 - 1, cx0 + 7, 14, cz0 + 7, BlockType.AIR);
    // Cobblestone foundation
    fillBox(cx0, 6, cz0, cx0 + 6, 6, cz0 + 6, BlockType.COBBLESTONE);
    // Oak plank floor inside
    fillBox(cx0 + 1, 6, cz0 + 1, cx0 + 5, 6, cz0 + 5, BlockType.OAK_PLANKS);
    // Walls (height 3, wide 2-block doorway facing East toward plaza!)
    for (let y = 7; y <= 9; y++) {
      for (let x = cx0; x <= cx0 + 6; x++) {
        setBlockRaw(x, y, cz0, BlockType.OAK_PLANKS);
        setBlockRaw(x, y, cz0 + 6, BlockType.OAK_PLANKS);
      }
      for (let z = cz0; z <= cz0 + 6; z++) {
        setBlockRaw(cx0, y, z, BlockType.OAK_PLANKS);
        setBlockRaw(cx0 + 6, y, z, BlockType.OAK_PLANKS);
      }
      // Corner oak log pillars
      setBlockRaw(cx0, y, cz0, BlockType.OAK_LOG);
      setBlockRaw(cx0 + 6, y, cz0, BlockType.OAK_LOG);
      setBlockRaw(cx0, y, cz0 + 6, BlockType.OAK_LOG);
      setBlockRaw(cx0 + 6, y, cz0 + 6, BlockType.OAK_LOG);
    }
    // Wide 2x3 doorway facing plaza (+X)
    fillBox(cx0 + 6, 7, cz0 + 2, cx0 + 6, 9, cz0 + 3, BlockType.AIR);
    // Glowing cozy cottage windows
    setBlockRaw(cx0 + 3, 8, cz0 + 6, BlockType.GLOWSTONE);
    setBlockRaw(cx0 + 3, 8, cz0, BlockType.GLOWSTONE);
    setBlockRaw(cx0, 8, cz0 + 3, BlockType.GLOWSTONE);
    // Stepped Brick Gabled Roof
    fillBox(cx0 - 1, 10, cz0 - 1, cx0 + 7, 10, cz0 + 7, BlockType.BRICK);
    fillBox(cx0, 11, cz0, cx0 + 6, 11, cz0 + 6, BlockType.BRICK);
    fillBox(cx0 + 1, 12, cz0 + 1, cx0 + 5, 12, cz0 + 5, BlockType.BRICK);
    // Interior cozy torch & Crafting Table right outside the cottage porch!
    setBlockRaw(cx0 + 2, 7, cz0 + 2, BlockType.TORCH);
    setBlockRaw(CRAFTING_TABLE_GRID.x, CRAFTING_TABLE_GRID.y, CRAFTING_TABLE_GRID.z, BlockType.CRAFTING_TABLE);
    setBlockRaw(CRAFTING_TABLE_GRID.x, CRAFTING_TABLE_GRID.y + 1, CRAFTING_TABLE_GRID.z, BlockType.AIR);
    setBlockRaw(cx0 + 7, 7, cz0 + 1, BlockType.TORCH);
    setBlockRaw(cx0 + 7, 7, cz0 + 4, BlockType.TORCH);

    // 5. Wooden Arch Footbridge across the Emerald River (gz = 31..33)
    for (let x = 38; x <= 50; x++) {
      const arch = x >= 41 && x <= 47 ? 1 : 0;
      const by = 6 + arch;
      fillBox(x, by + 1, 30, x, by + 6, 35, BlockType.AIR);
      for (let z = 31; z <= 34; z++) {
        setBlockRaw(x, by, z, BlockType.OAK_PLANKS);
      }
      // Bridge posts & warm lantern torches
      if (x === 40 || x === 44 || x === 48) {
        setBlockRaw(x, by + 1, 30, BlockType.OAK_LOG);
        setBlockRaw(x, by + 2, 30, BlockType.TORCH);
        setBlockRaw(x, by + 1, 35, BlockType.OAK_LOG);
        setBlockRaw(x, by + 2, 35, BlockType.TORCH);
      }
      // Support pilings down into river
      if (x === 41 || x === 47) {
        for (let py = 1; py < by; py++) {
          setBlockRaw(x, py, 31, BlockType.OAK_LOG);
          setBlockRaw(x, py, 34, BlockType.OAK_LOG);
        }
      }
    }

    // 6. Torch-Lit Deep Ore Mine & Crystal Cavern (North-East Crag: gx = 44..58, gz = 9..24)
    // Build imposing crag cliff face with wide timber-framed mine entrance at gx = 44..48, gz = 23 -> tunneling North!
    for (let gz = 8; gz <= 23; gz++) {
      for (let gx = 43; gx <= 59; gx++) {
        const edge = Math.min(WORLD_X - 1 - gx, gz);
        if (edge < 3) continue;
        const targetH = Math.min(18, 12 + Math.floor(Math.sin(gx * 0.25) * 2 + Math.cos(gz * 0.25) * 2));
        for (let y = 1; y <= targetH; y++) {
          setBlockRaw(gx, y, gz, y === targetH ? BlockType.GRASS : BlockType.STONE);
        }
      }
    }
    // Smooth stepped ramp from river bridge north to mine entrance
    fillBox(44, 6, 23, 50, 6, 30, BlockType.COBBLESTONE);
    fillBox(44, 7, 23, 50, 12, 30, BlockType.AIR);

    // Carve grand wheelchair-accessible Mine Tunnel (5 blocks wide x 4 blocks tall!)
    fillBox(46, 7, 12, 50, 10, 24, BlockType.AIR);
    fillBox(46, 6, 12, 50, 6, 24, BlockType.COBBLESTONE);
    // Carve vaulted Crystal Ore Chamber at the back of the mine (gx = 45..56, gz = 10..17, y = 7..12)
    fillBox(45, 7, 10, 56, 11, 17, BlockType.AIR);
    fillBox(45, 6, 10, 56, 6, 17, BlockType.STONE);
    // Timber support arches & warm mine torches
    for (const tz of [22, 18, 14]) {
      for (let ty = 7; ty <= 10; ty++) {
        setBlockRaw(46, ty, tz, BlockType.OAK_LOG);
        setBlockRaw(50, ty, tz, BlockType.OAK_LOG);
      }
      fillBox(46, 10, tz, 50, 10, tz, BlockType.OAK_LOG);
      setBlockRaw(47, 7, tz, BlockType.TORCH);
      setBlockRaw(49, 7, tz, BlockType.TORCH);
    }
    setBlockRaw(53, 7, 13, BlockType.TORCH);
    setBlockRaw(55, 7, 15, BlockType.TORCH);
    setBlockRaw(52, 7, 11, BlockType.TORCH);

    // Rich exposed Ore Veins lining the mine walls & crystal chamber!
    const placeVein = (coords: Array<[number, number, number]>, ore: BlockType) => {
      for (const [x, y, z] of coords) {
        setBlockRaw(x, y, z, ore);
      }
    };
    // Iron Ore right near the mine entrance & crag foothills (accessible immediately with Wooden Pickaxe!)
    placeVein(
      [
        [45, 7, 23], [45, 8, 23], [45, 7, 22], [51, 7, 23], [51, 8, 23],
        [45, 7, 20], [45, 8, 20], [51, 7, 20], [51, 8, 20],
        [45, 7, 19], [51, 7, 19], [43, 7, 25], [43, 8, 25],
        [52, 7, 24], [52, 8, 24],
      ],
      BlockType.IRON_ORE,
    );
    // Natural rocky iron-bearing boulder outcrop near North-East meadow edge (organic silhouette!)
    setBlockRaw(39, 7, 22, BlockType.STONE);
    setBlockRaw(39, 7, 23, BlockType.MOSSY_COBBLE);
    setBlockRaw(38, 7, 22, BlockType.IRON_ORE);
    setBlockRaw(38, 7, 23, BlockType.COBBLESTONE);
    setBlockRaw(39, 8, 22, BlockType.IRON_ORE);
    setBlockRaw(39, 7, 21, BlockType.COAL_ORE);
    // Coal Ore along tunnel sides & cliff face
    placeVein(
      [
        [45, 7, 21], [45, 8, 21], [51, 7, 21], [51, 8, 21],
        [44, 7, 24], [44, 8, 24], [53, 7, 23], [53, 8, 23],
        [44, 7, 16], [44, 8, 16], [56, 7, 16], [56, 8, 16],
      ],
      BlockType.COAL_ORE,
    );
    // Sparkling Diamond Ore inside the cavern walls & crystal pillars!
    placeVein(
      [
        [56, 7, 12], [56, 8, 12], [56, 7, 13],
        [54, 7, 10], [53, 8, 10], [51, 7, 10],
        [45, 7, 11], [45, 8, 11],
        [55, 7, 17], [54, 8, 17],
      ],
      BlockType.DIAMOND_ORE,
    );
    // Pulsing Redstone Ore inside cavern & mine alcoves!
    placeVein(
      [
        [56, 7, 14], [56, 8, 14], [56, 7, 15],
        [48, 7, 10], [49, 8, 10], [50, 7, 10],
        [45, 7, 13], [45, 8, 13], [52, 7, 17], [53, 7, 17],
      ],
      BlockType.REDSTONE_ORE,
    );
    // Gleaming Gold Ore!
    placeVein(
      [
        [45, 7, 15], [45, 8, 15], [56, 7, 11], [55, 8, 10],
        [52, 7, 10], [51, 8, 17], [46, 7, 10],
      ],
      BlockType.GOLD_ORE,
    );
    // A fun TNT block stash inside the side cavern for players to blast open bonus ore!
    setBlockRaw(54, 7, 14, BlockType.TNT);
    setBlockRaw(55, 7, 14, BlockType.TNT);

    // 7. Ancient Mossy Watchtower Ruins & Slime Bounce Park (South-West: gx = 12..23, gz = 43..53)
    const rx = 16;
    const rz = 47;
    fillBox(rx - 4, 6, rz - 4, rx + 4, 6, rz + 4, BlockType.GRASS);
    fillBox(rx - 4, 7, rz - 4, rx + 4, 15, rz + 4, BlockType.AIR);
    // Mossy ruin walls (crumbled gothic Minecraft lookout)
    for (let y = 7; y <= 11; y++) {
      setBlockRaw(rx - 3, y, rz - 3, BlockType.MOSSY_COBBLE);
      setBlockRaw(rx + 3, y, rz - 3, BlockType.MOSSY_COBBLE);
      setBlockRaw(rx - 3, y, rz + 3, BlockType.MOSSY_COBBLE);
      setBlockRaw(rx + 3, y, rz + 3, BlockType.MOSSY_COBBLE);
    }
    fillBox(rx - 3, 7, rz - 3, rx + 3, 7, rz + 3, BlockType.MOSSY_COBBLE);
    setBlockRaw(rx - 3, 12, rz - 3, BlockType.TORCH);
    setBlockRaw(rx + 3, 12, rz + 3, BlockType.TORCH);
    // Exposed ruin ore cluster & Slime Trampoline Bounce Pads!
    setBlockRaw(rx - 2, 8, rz - 2, BlockType.REDSTONE_ORE);
    setBlockRaw(rx - 2, 9, rz - 2, BlockType.DIAMOND_ORE);
    // Bouncy emerald Slime Pad right near the ruins & another launching toward the Sky Island!
    fillBox(22, 6, 42, 24, 6, 44, BlockType.SLIME);
    fillBox(22, 7, 42, 24, 10, 44, BlockType.AIR);
    fillBox(20, 6, 22, 22, 6, 24, BlockType.SLIME);
    fillBox(20, 7, 22, 22, 10, 24, BlockType.AIR);

    // 8. Magical Floating Sky-Island (above North-West meadow at gx = 16..24, gz = 11..19, y = 14..16)
    const sx = 20;
    const sz = 15;
    for (let dz = -4; dz <= 4; dz++) {
      for (let dx = -4; dx <= 4; dx++) {
        const d = Math.hypot(dx, dz);
        if (d <= 4.1) {
          setBlockRaw(sx + dx, 15, sz + dz, BlockType.GRASS);
          if (d <= 3.1) setBlockRaw(sx + dx, 14, sz + dz, BlockType.DIRT);
          if (d <= 1.9) setBlockRaw(sx + dx, 13, sz + dz, BlockType.STONE);
          if (d <= 1.1) setBlockRaw(sx + dx, 12, sz + dz, BlockType.GLOWSTONE);
        }
      }
    }
    // Golden Crown Altar + Diamond Ore + Slime Cushion on the Floating Sky-Island!
    setBlockRaw(sx, 16, sz, BlockType.GOLD_BLOCK);
    setBlockRaw(sx - 1, 16, sz, BlockType.DIAMOND_ORE);
    setBlockRaw(sx + 1, 16, sz, BlockType.DIAMOND_ORE);
    setBlockRaw(sx, 16, sz - 1, BlockType.REDSTONE_ORE);
    setBlockRaw(sx - 2, 16, sz + 2, BlockType.TORCH);
    setBlockRaw(sx + 2, 16, sz + 2, BlockType.TORCH);

    // 9. Four Interactive Treasure Chests across the Overworld!
    const registerChest = (
      gx: number,
      gy: number,
      gz: number,
      label: string,
      loot: ChestState['loot'],
    ) => {
      setBlockRaw(gx, gy, gz, BlockType.CHEST);
      setBlockRaw(gx, gy + 1, gz, BlockType.AIR);
      chests.push({ gx, gy, gz, opened: false, label, loot });
    };

    // Chest 1: Inside the Village Cottage (starter explorer bonus!)
    registerChest(cx0 + 2, 7, cz0 + 4, 'Cottage Supply Chest', {
      diamond: 0,
      redstone: 1,
      iron: 3,
      gold: 1,
      torch: 6,
      slime: 2,
      tnt: 2,
    });
    // Chest 2: Deep inside the Crystal Ore Cavern
    registerChest(54, 7, 12, 'Miner’s Crystal Chest', {
      diamond: 2,
      redstone: 2,
      iron: 3,
      gold: 2,
      torch: 4,
      slime: 0,
      tnt: 3,
    });
    // Chest 3: Mossy Watchtower Ruins
    registerChest(rx, 8, rz, 'Ancient Ruins Chest', {
      diamond: 2,
      redstone: 2,
      iron: 2,
      gold: 2,
      torch: 4,
      slime: 3,
      tnt: 2,
    });
    // Chest 4: Floating Sky-Island Hoard
    registerChest(sx, 16, sz + 2, 'Sky-Island Crown Chest', {
      diamond: 3,
      redstone: 2,
      iron: 0,
      gold: 4,
      torch: 4,
      slime: 2,
      tnt: 3,
    });

    // 10. Lush Minecraft Oak & Birch Trees across the meadows and hills!
    const plantTree = (tx: number, tz: number, birch: boolean) => {
      // Find ground grass block
      let groundY = -1;
      for (let y = 20; y >= WATER_LEVEL + 1; y--) {
        const b = getBlock(tx, y, tz);
        if (b === BlockType.GRASS) {
          groundY = y;
          break;
        }
        if (b !== BlockType.AIR) return;
      }
      if (groundY < 0) return;

      const trunkH = 4 + Math.floor(rand() * 2);
      const logType = birch ? BlockType.BIRCH_LOG : BlockType.OAK_LOG;
      const leafType = birch ? BlockType.BIRCH_LEAVES : BlockType.OAK_LEAVES;

      for (let y = 1; y <= trunkH; y++) {
        setBlockRaw(tx, groundY + y, tz, logType);
      }
      // Classic layered cubic Minecraft tree canopy
      for (let dy = trunkH - 1; dy <= trunkH + 2; dy++) {
        const rad = dy === trunkH + 2 ? 1 : dy === trunkH + 1 ? 1 : 2;
        for (let dz = -rad; dz <= rad; dz++) {
          for (let dx = -rad; dx <= rad; dx++) {
            if (dx === 0 && dz === 0 && dy <= trunkH) continue;
            // Classic corner trim on wide canopy layers
            if (rad === 2 && Math.abs(dx) === 2 && Math.abs(dz) === 2 && rand() > 0.3) continue;
            const lx = tx + dx;
            const ly = groundY + dy;
            const lz = tz + dz;
            if (inBounds(lx, ly, lz) && getBlock(lx, ly, lz) === BlockType.AIR) {
              setBlockRaw(lx, ly, lz, leafType);
            }
          }
        }
      }
    };

    const treeSpots: Array<[number, number, boolean]> = [
      [11, 14, false],
      [14, 21, true],
      [9, 27, false],
      [12, 34, true],
      [9, 41, false],
      [11, 52, false],
      [27, 46, true],
      [34, 48, false],
      [29, 12, false],
      [37, 13, true],
      [25, 19, false],
      [39, 19, false],
      [53, 36, true],
      [55, 44, false],
      [51, 52, true],
      [37, 54, false],
      [18, 55, true],
      [56, 26, false],
    ];
    for (const [tx, tz, birch] of treeSpots) {
      plantTree(tx, tz, birch);
    }

    // 11. Wildflowers (Poppies & Dandelions) dotting the sunlit meadows!
    for (let i = 0; i < 65; i++) {
      const fx = 6 + Math.floor(rand() * (WORLD_X - 12));
      const fz = 6 + Math.floor(rand() * (WORLD_Z - 12));
      // Keep spawn area & pathways crisp
      if (Math.hypot(fx - SPAWN_GRID.x, fz - SPAWN_GRID.z) < 4) continue;
      for (let y = 18; y >= WATER_LEVEL + 1; y--) {
        const b = getBlock(fx, y, fz);
        if (b === BlockType.GRASS && getBlock(fx, y + 1, fz) === BlockType.AIR) {
          setBlockRaw(fx, y + 1, fz, rand() > 0.45 ? BlockType.FLOWER_YELLOW : BlockType.FLOWER_RED);
          break;
        }
        if (b !== BlockType.AIR) break;
      }
    }

    // 12. Ensure spawn point is 100% open & safe
    fillBox(SPAWN_GRID.x - 1, SPAWN_GRID.y, SPAWN_GRID.z - 1, SPAWN_GRID.x + 1, SPAWN_GRID.y + 3, SPAWN_GRID.z + 1, BlockType.AIR);

    // Sync all non-cube 3D props (torches & flowers) into scene graph
    for (let gy = 0; gy < WORLD_Y; gy++) {
      for (let gz = 0; gz < WORLD_Z; gz++) {
        for (let gx = 0; gx < WORLD_X; gx++) {
          const b = getBlock(gx, gy, gz);
          if (BLOCK_DEFS[b]?.isProp) {
            syncPropAt(gx, gy, gz, b);
          }
        }
      }
    }

    for (const ch of chunks) ch.dirty = true;
    rebuildDirtyChunks();
  };

  // =========================================================================
  // Fast Exact 3D DDA Voxel Raycast (Amanatides & Woo)
  // =========================================================================
  const raycast = (
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
  ): VoxelRaycastHit | null => {
    const ox = origin.x + HALF_X;
    const oy = origin.y;
    const oz = origin.z + HALF_Z;

    const dx = dir.x;
    const dy = dir.y;
    const dz = dir.z;

    let gx = Math.floor(ox);
    let gy = Math.floor(oy);
    let gz = Math.floor(oz);

    const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

    const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
    const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dz) : Infinity;

    let tMaxX =
      stepX > 0
        ? (gx + 1 - ox) * tDeltaX
        : stepX < 0
          ? (ox - gx) * tDeltaX
          : Infinity;
    let tMaxY =
      stepY > 0
        ? (gy + 1 - oy) * tDeltaY
        : stepY < 0
          ? (oy - gy) * tDeltaY
          : Infinity;
    let tMaxZ =
      stepZ > 0
        ? (gz + 1 - oz) * tDeltaZ
        : stepZ < 0
          ? (oz - gz) * tDeltaZ
          : Infinity;

    let nx = 0;
    let ny = 1;
    let nz = 0;
    let dist = 0;

    for (let step = 0; step < 96; step++) {
      if (dist > maxDist) return null;
      if (inBounds(gx, gy, gz)) {
        const b = getBlock(gx, gy, gz);
        if (b !== BlockType.AIR && b !== BlockType.WATER) {
          return {
            hit: true,
            gx,
            gy,
            gz,
            nx,
            ny,
            nz,
            placeGx: gx + nx,
            placeGy: gy + ny,
            placeGz: gz + nz,
            block: b,
            distance: dist,
          };
        }
      }

      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        gx += stepX;
        dist = tMaxX;
        tMaxX += tDeltaX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else if (tMaxY < tMaxZ) {
        gy += stepY;
        dist = tMaxY;
        tMaxY += tDeltaY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        gz += stepZ;
        dist = tMaxZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
    return null;
  };

  const getSurfaceY = (wx: number, wz: number, maxStartY = WORLD_Y - 1): number => {
    const gx = Math.max(0, Math.min(WORLD_X - 1, Math.floor(wx + HALF_X)));
    const gz = Math.max(0, Math.min(WORLD_Z - 1, Math.floor(wz + HALF_Z)));
    const startY = Math.min(WORLD_Y - 1, Math.floor(maxStartY));
    for (let y = startY; y >= 0; y--) {
      if (isSolid(gx, y, gz)) return y + 1;
    }
    return 1;
  };

  const findChestAt = (gx: number, gy: number, gz: number) =>
    chests.find((c) => c.gx === gx && c.gy === gy && c.gz === gz);

  const findNearestOre = (
    wx: number,
    wy: number,
    wz: number,
    blockType: BlockType,
  ): THREE.Vector3 | null => {
    let bestD2 = Infinity;
    let bestX = 0;
    let bestY = 0;
    let bestZ = 0;
    for (let gy = 1; gy < WORLD_Y; gy++) {
      for (let gz = 0; gz < WORLD_Z; gz++) {
        for (let gx = 0; gx < WORLD_X; gx++) {
          if (blocks[idx3(gx, gy, gz)] !== blockType) continue;
          const bx = gridToWorldX(gx);
          const by = gy + 0.5;
          const bz = gridToWorldZ(gz);
          const d2 = (bx - wx) ** 2 + (by - wy) ** 2 + (bz - wz) ** 2;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestX = bx;
            bestY = by;
            bestZ = bz;
          }
        }
      }
    }
    return bestD2 < Infinity ? new THREE.Vector3(bestX, bestY, bestZ) : null;
  };

  const getTorchPositions = () => {
    const out: Array<{ x: number; y: number; z: number }> = [];
    for (const t of torchProps.values()) {
      out.push({ x: gridToWorldX(t.gx), y: t.gy + 0.7, z: gridToWorldZ(t.gz) });
    }
    return out;
  };

  // Scratch list for nearest torch sorting
  const torchSortBuf: Array<{ t: TorchProp; d2: number }> = [];

  const update = (dt: number, elapsed: number, playerPos: THREE.Vector3, nightFactor: number) => {
    // Gentle animated pixel water scroll
    textures.waterMap.offset.x = (elapsed * 0.08) % 1;
    textures.waterMap.offset.y = (elapsed * 0.05) % 1;

    // Pulse emissive ores & glowstone softly, stronger at dusk/night
    opaqueMaterial.emissiveIntensity = 0.85 + nightFactor * 0.65 + Math.sin(elapsed * 2.4) * 0.08;

    // Animate torch flames & dynamically assign nearest point lights!
    torchSortBuf.length = 0;
    for (const t of torchProps.values()) {
      const flick = 0.88 + Math.sin(elapsed * 14 + t.phase) * 0.14 + Math.cos(elapsed * 23 + t.phase) * 0.08;
      t.flame.scale.set(flick, 0.92 + Math.sin(elapsed * 19 + t.phase) * 0.16, flick);
      const wx = gridToWorldX(t.gx);
      const wz = gridToWorldZ(t.gz);
      const d2 = (wx - playerPos.x) ** 2 + (t.gy - playerPos.y) ** 2 + (wz - playerPos.z) ** 2;
      if (d2 < 32 * 32) {
        torchSortBuf.push({ t, d2 });
      }
    }
    torchSortBuf.sort((a, b) => a.d2 - b.d2);

    const baseTorchPower = 1.65 + nightFactor * 3.1;
    for (let i = 0; i < MAX_TORCH_LIGHTS; i++) {
      const light = torchLights[i];
      const entry = torchSortBuf[i];
      if (entry) {
        light.visible = true;
        light.position.set(
          gridToWorldX(entry.t.gx),
          entry.t.gy + 0.85,
          gridToWorldZ(entry.t.gz),
        );
        light.intensity =
          baseTorchPower * (0.92 + Math.sin(elapsed * 13 + entry.t.phase) * 0.1);
      } else {
        light.visible = false;
        light.intensity = 0;
      }
    }

    // Ensure any pending chunk edits are flushed
    void dt;
    rebuildDirtyChunks();
  };

  generateOverworld();

  return {
    group,
    opaqueMaterial,
    waterMaterial,
    chests,
    getBlock,
    setBlock,
    isSolid,
    isWater,
    isOpaque,
    getSurfaceY,
    rebuildDirtyChunks,
    raycast,
    findChestAt,
    findNearestOre,
    getTorchPositions,
    update,
    reset: generateOverworld,
    dispose() {
      for (const ch of chunks) {
        ch.opaqueMesh.geometry.dispose();
        ch.waterMesh.geometry.dispose();
      }
      opaqueMaterial.dispose();
      waterMaterial.dispose();
      torchStickGeo.dispose();
      torchStickMat.dispose();
      torchFlameGeo.dispose();
      torchFlameMat.dispose();
      flowerStemGeo.dispose();
      flowerStemMat.dispose();
      flowerTopGeo.dispose();
      poppyMat.dispose();
      dandelionMat.dispose();
    },
  };
}
