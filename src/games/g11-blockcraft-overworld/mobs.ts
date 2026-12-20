import * as THREE from 'three';
import {
  BLOCK_DEFS,
  BlockType,
  CRAFTING_TABLE_GRID,
  PORTAL_CENTER_GRID,
  WATER_LEVEL,
  WORLD_X,
  WORLD_Z,
  gridToWorldX,
  gridToWorldZ,
  type ResourceKey,
} from './constants';
import type { VoxelTexturePack } from './textures';
import type { VoxelWorld } from './world';

export type MobKind = 'sheep' | 'pig' | 'chicken' | 'creeper' | 'slime';

export interface MobEntity {
  id: number;
  kind: MobKind;
  hostile: boolean;
  group: THREE.Group;
  bodyGroup: THREE.Group;
  head?: THREE.Object3D;
  legs: THREE.Object3D[];
  materials: THREE.MeshStandardMaterial[];
  baseColors: THREE.Color[];
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  radius: number;
  wanderTimer: number;
  wanderAngle: number;
  animPhase: number;
  hurtTimer: number;
  fuseTimer: number; // > 0 when Creeper is hissing!
  hissPlayed: boolean;
  hopCooldown: number;
  chirpCooldown: number;
  alive: boolean;
}

export interface DroppedItem {
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  resource: ResourceKey;
  count: number;
  scoreValue: number;
  isRare: boolean;
  age: number;
  phase: number;
}

export interface PrimedTnt {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fuse: number;
}

export interface SkyAndLightRig {
  group: THREE.Group;
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  fillLight: THREE.DirectionalLight;
  update(dt: number, elapsed: number, timeOfDay: number, playerPos: THREE.Vector3): { nightFactor: number };
  dispose(): void;
}

export interface VoxelWorldEntities {
  group: THREE.Group;
  mobs: MobEntity[];
  sky: SkyAndLightRig;
  setPortalIgnited(ignited: boolean): void;
  setCraftingHighlight(active: boolean): void;
  spawnDrop(
    pos: THREE.Vector3,
    resource: ResourceKey,
    count: number,
    colorHex: number,
    scoreValue: number,
    isRare?: boolean,
  ): void;
  spawnDebrisBurst(
    pos: THREE.Vector3,
    colorHex: number,
    count: number,
    speed?: number,
    upBias?: number,
    scale?: number,
  ): void;
  spawnPrimedTnt(pos: THREE.Vector3, fuseSec?: number): void;
  hitMobInCone(
    playerPos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    range: number,
    damage: number,
    knockback: number,
  ): { hit: boolean; killed: boolean; mob?: MobEntity };
  damageMob(mob: MobEntity, damage: number, knockDir: THREE.Vector3, knockback: number): boolean;
  petNearbyFriendlyMobs(playerPos: THREE.Vector3): { count: number; healed: boolean };
  update(
    dt: number,
    elapsed: number,
    timeOfDay: number,
    playerPos: THREE.Vector3,
    world: VoxelWorld,
    callbacks: {
      onPickup: (item: DroppedItem) => void;
      onExplosion: (pos: THREE.Vector3, radius: number, isCreeper: boolean) => void;
      onCreeperHiss: () => void;
      onSlimeBounce: () => void;
      onAnimalChirp: (kind: 'sheep' | 'pig' | 'chicken') => void;
      onPlayerMobBump: (damage: number, knockDir: THREE.Vector3) => void;
    },
  ): { nightFactor: number };
  reset(world: VoxelWorld): void;
  dispose(): void;
}

interface DebrisParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  color: THREE.Color;
  scale: number;
  life: number;
  maxLife: number;
}

const PORTAL_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PORTAL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    // Pixelated Minecraft vortex swirl!
    vec2 p = floor(vUv * vec2(24.0, 32.0)) / vec2(24.0, 32.0);
    vec2 centered = p - 0.5;
    float dist = length(centered);
    float angle = atan(centered.y, centered.x);
    float swirl = sin(dist * 18.0 - uTime * 4.2 + angle * 3.0) * 0.5 + 0.5;
    float ripple = cos((p.x * 11.0 + p.y * 9.0) - uTime * 3.1) * 0.5 + 0.5;
    float mixVal = swirl * 0.65 + ripple * 0.35;
    vec3 deepPurple = vec3(0.32, 0.06, 0.58);
    vec3 brightMagenta = vec3(0.76, 0.28, 0.98);
    vec3 coreWhite = vec3(0.95, 0.72, 1.0);
    vec3 col = mix(deepPurple, brightMagenta, mixVal);
    col = mix(col, coreWhite, smoothstep(0.78, 0.98, mixVal));
    float edgeFade = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x) *
                     smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.95, vUv.y);
    gl_FragColor = vec4(col, uOpacity * (0.72 + 0.22 * mixVal) * (0.65 + 0.35 * edgeFade));
  }
`;

function createSkyAndLightRig(
  scene: THREE.Scene,
  textures: VoxelTexturePack,
): SkyAndLightRig {
  const group = new THREE.Group();
  group.name = 'VoxelSkyAndLights';

  const bgColor = new THREE.Color('#7ec8ff');
  const fogColor = new THREE.Color('#b6e0ff');
  scene.background = bgColor;
  const fog = new THREE.FogExp2(fogColor.getHex(), 0.0082);
  scene.fog = fog;

  const sunLight = new THREE.DirectionalLight('#fff6de', 2.4);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 4;
  sunLight.shadow.camera.far = 145;
  const extent = 38;
  sunLight.shadow.camera.left = -extent;
  sunLight.shadow.camera.right = extent;
  sunLight.shadow.camera.top = extent;
  sunLight.shadow.camera.bottom = -extent;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.025;
  group.add(sunLight);
  group.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight('#a8dcff', '#5c7846', 0.92);
  group.add(hemiLight);

  const fillLight = new THREE.DirectionalLight('#b8d4ff', 0.42);
  fillLight.position.set(-28, 18, -22);
  group.add(fillLight);

  // Orbiting Blocky Pixel Sun & Moon
  const celestialPivot = new THREE.Group();
  group.add(celestialPivot);

  const sunGeo = new THREE.PlaneGeometry(16, 16);
  const sunMat = new THREE.MeshBasicMaterial({
    map: textures.sunMap,
    fog: false,
    side: THREE.DoubleSide,
  });
  const sunMesh = new THREE.Mesh(sunGeo, sunMat);
  sunMesh.position.set(0, 56, -72);
  sunMesh.lookAt(0, 0, 0);
  celestialPivot.add(sunMesh);

  const moonGeo = new THREE.PlaneGeometry(13, 13);
  const moonMat = new THREE.MeshBasicMaterial({
    map: textures.moonMap,
    fog: false,
    side: THREE.DoubleSide,
  });
  const moonMesh = new THREE.Mesh(moonGeo, moonMat);
  moonMesh.position.set(0, -56, -72);
  moonMesh.lookAt(0, 0, 0);
  celestialPivot.add(moonMesh);

  // Pixelated Night Starfield dome
  const starCount = 280;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const theta = (i * 2.39996) % (Math.PI * 2);
    const phi = Math.acos(0.08 + ((i * 37) % 100) / 112);
    const r = 98;
    starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    starPositions[i * 3 + 1] = r * Math.cos(phi);
    starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  const starMat = new THREE.PointsMaterial({
    color: '#eef6ff',
    size: 1.65,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0,
    fog: false,
    depthWrite: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  group.add(stars);

  // Iconic flat 3D Minecraft White Voxel Clouds drifting gently overhead (visible in forward vista!)
  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.MeshLambertMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.92,
    fog: true,
  });
  const cloudGeos: THREE.BufferGeometry[] = [];
  const cloudEntries: Array<{ mesh: THREE.Mesh; speed: number; baseX: number }> = [];
  for (let i = 0; i < 28; i++) {
    const w = 5.0 + ((i * 7) % 6) * 1.6;
    const d = 3.2 + ((i * 11) % 5) * 1.2;
    const geo = new THREE.BoxGeometry(w, 1.15, d);
    cloudGeos.push(geo);
    const mesh = new THREE.Mesh(geo, cloudMat);
    const bx = ((i * 19) % 124) - 62;
    const bz = ((i * 29) % 116) - 58;
    const by = 20.5 + (i % 3) * 1.6;
    mesh.position.set(bx, by, bz);
    cloudGroup.add(mesh);
    cloudEntries.push({ mesh, speed: 0.48 + (i % 4) * 0.14, baseX: bx });
  }
  group.add(cloudGroup);

  // Palette colors for smooth Day -> Sunset -> Night -> Dawn transitions
  const cDaySky = new THREE.Color('#78c4ff');
  const cDayFog = new THREE.Color('#bce2ff');
  const cSunsetSky = new THREE.Color('#e68249');
  const cSunsetFog = new THREE.Color('#f7b172');
  const cNightSky = new THREE.Color('#0c142b');
  const cNightFog = new THREE.Color('#131e3b');

  const cDaySun = new THREE.Color('#fff5db');
  const cSunsetSun = new THREE.Color('#ff9a52');
  const cMoonLight = new THREE.Color('#8bb6ff');

  const cCloudDay = new THREE.Color('#ffffff');
  const cCloudSunset = new THREE.Color('#ffd09e');
  const cCloudNight = new THREE.Color('#283657');

  const tmpColor = new THREE.Color();

  const update = (
    dt: number,
    elapsed: number,
    timeOfDay: number, // [0..1): 0.25 = bright noon, 0.50 = golden sunset, 0.75 = starry midnight, 0.0 = rosy dawn
    playerPos: THREE.Vector3,
  ) => {
    const angle = timeOfDay * Math.PI * 2; // sin(angle) = sun elevation (+1 at 0.25 noon, -1 at 0.75 midnight)
    const sunElev = Math.sin(angle);
    const sunHoriz = Math.cos(angle);

    // Rotate blocky sun & moon cleanly across the panoramic north sky window!
    celestialPivot.position.set(playerPos.x, 0, playerPos.z);
    const sunY = sunElev * 17 + 18;
    sunMesh.position.set(sunHoriz * 22, sunY, -74);
    sunMesh.visible = sunY > 5;
    sunMesh.lookAt(playerPos.x, 8, playerPos.z);

    const moonY = -sunElev * 10 + 12.5;
    moonMesh.position.set(-sunHoriz * 22, moonY, -74);
    moonMesh.visible = moonY > 5;
    moonMesh.lookAt(playerPos.x, 8, playerPos.z);

    stars.position.set(playerPos.x, 0, playerPos.z);
    stars.rotation.y = elapsed * 0.006;

    // Smooth day / sunset / night weights
    const nightFactor = THREE.MathUtils.smoothstep(-sunElev, -0.15, 0.35);
    const sunsetFactor = Math.exp(-Math.pow(sunElev / 0.24, 2));

    // Sky & Fog colors
    bgColor.copy(cDaySky).lerp(cNightSky, nightFactor).lerp(cSunsetSky, sunsetFactor * 0.72);
    fogColor.copy(cDayFog).lerp(cNightFog, nightFactor).lerp(cSunsetFog, sunsetFactor * 0.78);
    fog.color.copy(fogColor);
    fog.density = THREE.MathUtils.lerp(0.0076, 0.0135, nightFactor);

    // Stars fade in crisply at night
    starMat.opacity = THREE.MathUtils.smoothstep(nightFactor, 0.35, 0.92) * 0.92;

    // Cloud tint & steady drift
    cloudMat.color
      .copy(cCloudDay)
      .lerp(cCloudNight, nightFactor)
      .lerp(cCloudSunset, sunsetFactor * 0.65);
    for (const c of cloudEntries) {
      c.mesh.position.x += c.speed * dt;
      if (c.mesh.position.x > 64) c.mesh.position.x = -64;
    }

    // Active shadow caster follows Sun during day, Moon during night (kept above horizon for crisp shadows)
    const lightX = sunElev >= -0.08 ? sunHoriz * 54 : -sunHoriz * 54;
    const lightY = Math.max(18, Math.abs(sunElev) * 62);
    const lightZ = sunElev >= -0.08 ? -20 : 20;
    sunLight.position.set(playerPos.x + lightX, lightY, playerPos.z + lightZ);
    sunLight.target.position.set(playerPos.x, 6, playerPos.z);
    sunLight.target.updateMatrixWorld();

    if (sunElev >= -0.08) {
      tmpColor.copy(cDaySun).lerp(cSunsetSun, sunsetFactor * 0.85);
      sunLight.color.copy(tmpColor);
      sunLight.intensity = THREE.MathUtils.lerp(2.45, 1.35, sunsetFactor * 0.7) * (1 - nightFactor * 0.75);
    } else {
      sunLight.color.copy(cMoonLight);
      sunLight.intensity = 0.62;
    }

    hemiLight.color.set('#a8dcff').lerp(new THREE.Color('#2d4170'), nightFactor);
    hemiLight.groundColor.set('#5c7846').lerp(new THREE.Color('#19212e'), nightFactor);
    hemiLight.intensity = THREE.MathUtils.lerp(0.95, 0.44, nightFactor);
    fillLight.intensity = THREE.MathUtils.lerp(0.42, 0.24, nightFactor);

    return { nightFactor };
  };

  return {
    group,
    sunLight,
    hemiLight,
    fillLight,
    update,
    dispose() {
      sunGeo.dispose();
      sunMat.dispose();
      moonGeo.dispose();
      moonMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      cloudMat.dispose();
      for (const g of cloudGeos) g.dispose();
    },
  };
}

export function createVoxelEntities(
  scene: THREE.Scene,
  textures: VoxelTexturePack,
  world: VoxelWorld,
): VoxelWorldEntities {
  const group = new THREE.Group();
  group.name = 'VoxelEntitiesGroup';

  const sky = createSkyAndLightRig(scene, textures);
  group.add(sky.group);

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    ownedGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    ownedMats.push(m);
    return m;
  };

  // =========================================================================
  // 1. Nether Portal Swirling Vortex Curtain & Landmark Markers
  // =========================================================================
  const portalUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
  };
  const portalGeo = trackGeo(new THREE.PlaneGeometry(3.0, 4.0));
  const portalMat = trackMat(
    new THREE.ShaderMaterial({
      vertexShader: PORTAL_VERT,
      fragmentShader: PORTAL_FRAG,
      uniforms: portalUniforms,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const portalMesh = new THREE.Mesh(portalGeo, portalMat);
  portalMesh.position.set(
    gridToWorldX(PORTAL_CENTER_GRID.x),
    PORTAL_CENTER_GRID.y + 2.0,
    gridToWorldZ(PORTAL_CENTER_GRID.z),
  );
  portalMesh.visible = false;
  group.add(portalMesh);

  const portalLight = new THREE.PointLight('#b454ff', 0, 18, 1.5);
  portalLight.position.copy(portalMesh.position);
  group.add(portalLight);

  // Subtle floating Crafting Beacon diamond over the Cottage Crafting Table when upgrades are ready
  const craftMarkerGeo = trackGeo(new THREE.OctahedronGeometry(0.24, 0));
  const craftMarkerMat = trackMat(
    new THREE.MeshBasicMaterial({ color: '#ffe169', transparent: true, opacity: 0.9 }),
  );
  const craftMarker = new THREE.Mesh(craftMarkerGeo, craftMarkerMat);
  craftMarker.position.set(
    gridToWorldX(CRAFTING_TABLE_GRID.x),
    CRAFTING_TABLE_GRID.y + 1.85,
    gridToWorldZ(CRAFTING_TABLE_GRID.z),
  );
  craftMarker.visible = false;
  group.add(craftMarker);

  let portalIgnited = false;
  let portalAlpha = 0;

  // =========================================================================
  // 2. Pooled 3D Voxel Debris Particles (InstancedMesh — zero GC pressure!)
  // =========================================================================
  const MAX_DEBRIS = 260;
  const debrisGeo = trackGeo(new THREE.BoxGeometry(0.16, 0.16, 0.16));
  const debrisMat = trackMat(new THREE.MeshLambertMaterial({ color: '#ffffff' }));
  const debrisInstanced = new THREE.InstancedMesh(debrisGeo, debrisMat, MAX_DEBRIS);
  debrisInstanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  debrisInstanced.frustumCulled = false;
  group.add(debrisInstanced);

  const debrisPool: DebrisParticle[] = [];
  for (let i = 0; i < MAX_DEBRIS; i++) {
    debrisPool.push({
      active: false,
      pos: new THREE.Vector3(0, -100, 0),
      vel: new THREE.Vector3(),
      rot: new THREE.Euler(),
      rotVel: new THREE.Vector3(),
      color: new THREE.Color('#ffffff'),
      scale: 1,
      life: 0,
      maxLife: 1,
    });
  }
  let debrisCursor = 0;
  const dummy = new THREE.Object3D();

  const spawnDebrisBurst = (
    pos: THREE.Vector3,
    colorHex: number,
    count: number,
    speed = 4.6,
    upBias = 3.2,
    scale = 1.0,
  ) => {
    for (let i = 0; i < count; i++) {
      const p = debrisPool[debrisCursor];
      debrisCursor = (debrisCursor + 1) % MAX_DEBRIS;
      p.active = true;
      p.pos.set(
        pos.x + (Math.random() - 0.5) * 0.55,
        pos.y + (Math.random() - 0.5) * 0.55,
        pos.z + (Math.random() - 0.5) * 0.55,
      );
      const a = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.85) * speed;
      p.vel.set(Math.cos(a) * spd, upBias * (0.65 + Math.random() * 0.75), Math.sin(a) * spd);
      p.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      p.rotVel.set((Math.random() - 0.5) * 11, (Math.random() - 0.5) * 11, (Math.random() - 0.5) * 11);
      p.color.setHex(colorHex);
      // Slight per-cube brightness variation for crunchy pixel charm
      p.color.multiplyScalar(0.84 + Math.random() * 0.32);
      p.scale = scale * (0.65 + Math.random() * 0.65);
      p.maxLife = 0.55 + Math.random() * 0.55;
      p.life = p.maxLife;
    }
  };

  // =========================================================================
  // 3. Dropped Rotating 3D Mini-Voxel Pickups & Primed TNT
  // =========================================================================
  const dropGeo = trackGeo(new THREE.BoxGeometry(0.32, 0.32, 0.32));
  const drops: DroppedItem[] = [];
  const primedTnts: PrimedTnt[] = [];
  const tntGeo = trackGeo(new THREE.BoxGeometry(0.98, 0.98, 0.98));

  const spawnDrop = (
    pos: THREE.Vector3,
    resource: ResourceKey,
    count: number,
    colorHex: number,
    scoreValue: number,
    isRare = false,
  ) => {
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: isRare ? new THREE.Color(colorHex) : new THREE.Color('#000000'),
      emissiveIntensity: isRare ? 0.55 : 0,
      roughness: isRare ? 0.25 : 0.75,
      metalness: isRare ? 0.35 : 0.05,
    });
    const mesh = new THREE.Mesh(dropGeo, mat);
    mesh.castShadow = true;
    mesh.position.copy(pos);
    group.add(mesh);
    const a = Math.random() * Math.PI * 2;
    drops.push({
      mesh,
      pos: pos.clone(),
      vel: new THREE.Vector3(Math.cos(a) * 1.8, 3.8 + Math.random() * 1.4, Math.sin(a) * 1.8),
      resource,
      count,
      scoreValue,
      isRare,
      age: 0,
      phase: Math.random() * Math.PI * 2,
    });
  };

  const spawnPrimedTnt = (pos: THREE.Vector3, fuseSec = 2.05) => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#e03c2c',
      emissive: '#ffffff',
      emissiveIntensity: 0,
      roughness: 0.75,
    });
    const mesh = new THREE.Mesh(tntGeo, mat);
    mesh.castShadow = true;
    mesh.position.copy(pos);
    group.add(mesh);
    primedTnts.push({
      mesh,
      mat,
      pos: pos.clone(),
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.8, 4.2, (Math.random() - 0.5) * 1.8),
      fuse: fuseSec,
    });
  };

  // =========================================================================
  // 4. Authentic Blocky Mob Builders (Sheep, Pig, Chicken, Creeper, Slime)
  // =========================================================================
  const mobs: MobEntity[] = [];
  let nextMobId = 1;

  const legGeoSmall = trackGeo(new THREE.BoxGeometry(0.22, 0.42, 0.22));
  const legGeoCreeper = trackGeo(new THREE.BoxGeometry(0.26, 0.42, 0.26));

  const createMob = (kind: MobKind, wx: number, wz: number, pinkSheep = false): MobEntity => {
    const mobGroup = new THREE.Group();
    const bodyGroup = new THREE.Group();
    mobGroup.add(bodyGroup);
    const legs: THREE.Object3D[] = [];
    const mats: THREE.MeshStandardMaterial[] = [];
    const baseColors: THREE.Color[] = [];

    const mkMat = (params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => {
      const m = new THREE.MeshStandardMaterial(params);
      mats.push(m);
      baseColors.push(m.color.clone());
      return m;
    };

    let head: THREE.Object3D | undefined;
    let maxHp = 60;
    let radius = 0.52;
    let hostile = false;

    if (kind === 'sheep') {
      const woolColor = pinkSheep ? '#f7a6c8' : '#ffffff';
      const woolMat = mkMat({ map: textures.sheepWoolMap, color: woolColor, roughness: 0.94 });
      const faceMat = mkMat({ map: textures.sheepFaceMap, roughness: 0.85 });
      const skinMat = mkMat({ color: '#e2bfa0', roughness: 0.88 });

      const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.76, 0.64, 1.06)), woolMat);
      body.position.y = 0.72;
      body.castShadow = true;
      body.receiveShadow = true;
      bodyGroup.add(body);

      const headMats = [skinMat, skinMat, woolMat, skinMat, skinMat, faceMat]; // -Z is forward face!
      head = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.48, 0.46, 0.5)), headMats);
      head.position.set(0, 0.94, -0.64);
      head.castShadow = true;
      bodyGroup.add(head);

      const legOffsets: Array<[number, number]> = [
        [-0.22, -0.34],
        [0.22, -0.34],
        [-0.22, 0.34],
        [0.22, 0.34],
      ];
      for (const [lx, lz] of legOffsets) {
        const leg = new THREE.Mesh(legGeoSmall, skinMat);
        leg.position.set(lx, 0.21, lz);
        leg.castShadow = true;
        bodyGroup.add(leg);
        legs.push(leg);
      }
      maxHp = 50;
      radius = 0.56;
    } else if (kind === 'pig') {
      const pinkMat = mkMat({ color: '#f29ea6', roughness: 0.85 });
      const faceMat = mkMat({ map: textures.pigFaceMap, roughness: 0.85 });
      const snoutMat = mkMat({ color: '#eb8893', roughness: 0.82 });

      const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.68, 0.56, 0.98)), pinkMat);
      body.position.y = 0.62;
      body.castShadow = true;
      bodyGroup.add(body);

      const headGroup = new THREE.Group();
      headGroup.position.set(0, 0.74, -0.58);
      const hBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.5, 0.48, 0.48)), [
        pinkMat, pinkMat, pinkMat, pinkMat, pinkMat, faceMat,
      ]);
      hBox.castShadow = true;
      const snout = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.24, 0.16, 0.1)), snoutMat);
      snout.position.set(0, -0.06, -0.26);
      headGroup.add(hBox, snout);
      bodyGroup.add(headGroup);
      head = headGroup;

      for (const [lx, lz] of [[-0.2, -0.32], [0.2, -0.32], [-0.2, 0.32], [0.2, 0.32]]) {
        const leg = new THREE.Mesh(legGeoSmall, pinkMat);
        leg.position.set(lx, 0.2, lz);
        leg.castShadow = true;
        bodyGroup.add(leg);
        legs.push(leg);
      }
      maxHp = 45;
      radius = 0.5;
    } else if (kind === 'chicken') {
      const whiteMat = mkMat({ color: '#f7f5f0', roughness: 0.88 });
      const faceMat = mkMat({ map: textures.chickenFaceMap, roughness: 0.85 });
      const beakMat = mkMat({ color: '#f2a424', roughness: 0.75 });
      const body = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.38, 0.52)), whiteMat);
      body.position.y = 0.44;
      body.castShadow = true;
      bodyGroup.add(body);

      const hBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.32, 0.26)), [
        whiteMat, whiteMat, whiteMat, whiteMat, whiteMat, faceMat,
      ]);
      hBox.position.set(0, 0.72, -0.28);
      hBox.castShadow = true;
      bodyGroup.add(hBox);
      head = hBox;

      const legGeoChk = trackGeo(new THREE.BoxGeometry(0.08, 0.28, 0.08));
      for (const lx of [-0.11, 0.11]) {
        const leg = new THREE.Mesh(legGeoChk, beakMat);
        leg.position.set(lx, 0.14, 0);
        bodyGroup.add(leg);
        legs.push(leg);
      }
      maxHp = 25;
      radius = 0.36;
    } else if (kind === 'creeper') {
      hostile = true;
      const bodyMat = mkMat({ map: textures.creeperBodyMap, roughness: 0.88 });
      const faceMat = mkMat({ map: textures.creeperFaceMap, roughness: 0.85 });

      const torso = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.56, 0.92, 0.36)), bodyMat);
      torso.position.y = 0.88;
      torso.castShadow = true;
      torso.receiveShadow = true;
      bodyGroup.add(torso);

      const hBox = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.58, 0.58, 0.58)), [
        bodyMat, bodyMat, bodyMat, bodyMat, bodyMat, faceMat,
      ]);
      hBox.position.set(0, 1.63, 0);
      hBox.castShadow = true;
      bodyGroup.add(hBox);
      head = hBox;

      for (const [lx, lz] of [[-0.18, -0.24], [0.18, -0.24], [-0.18, 0.24], [0.18, 0.24]]) {
        const leg = new THREE.Mesh(legGeoCreeper, bodyMat);
        leg.position.set(lx, 0.21, lz);
        leg.castShadow = true;
        bodyGroup.add(leg);
        legs.push(leg);
      }
      maxHp = 75;
      radius = 0.48;
    } else {
      // Bouncy translucent-style Minecraft Slime!
      hostile = true;
      const outerMat = mkMat({
        map: textures.slimeFaceMap,
        color: '#88f268',
        transparent: true,
        opacity: 0.76,
        roughness: 0.24,
      });
      const innerMat = mkMat({ color: '#459e30', roughness: 0.5 });
      const outer = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.95, 0.95, 0.95)), [
        outerMat, outerMat, outerMat, outerMat, outerMat, outerMat,
      ]);
      outer.position.y = 0.48;
      outer.castShadow = true;
      const inner = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.58, 0.58, 0.58)), innerMat);
      inner.position.y = 0.48;
      bodyGroup.add(outer, inner);
      maxHp = 65;
      radius = 0.54;
    }

    const sy = world.getSurfaceY(wx, wz, 22);
    mobGroup.position.set(wx, sy, wz);
    group.add(mobGroup);

    const mob: MobEntity = {
      id: nextMobId++,
      kind,
      hostile,
      group: mobGroup,
      bodyGroup,
      head,
      legs,
      materials: mats,
      baseColors,
      pos: new THREE.Vector3(wx, sy, wz),
      vel: new THREE.Vector3(),
      yaw: Math.random() * Math.PI * 2,
      hp: maxHp,
      maxHp,
      radius,
      wanderTimer: 1 + Math.random() * 3,
      wanderAngle: Math.random() * Math.PI * 2,
      animPhase: Math.random() * Math.PI * 2,
      hurtTimer: 0,
      fuseTimer: 0,
      hissPlayed: false,
      hopCooldown: 0.6 + Math.random() * 1.1,
      chirpCooldown: 4 + Math.random() * 7,
      alive: true,
    };
    mobs.push(mob);
    return mob;
  };

  const destroyMobVisuals = (mob: MobEntity) => {
    group.remove(mob.group);
    for (const m of mob.materials) m.dispose();
  };

  const clearDynamicEntities = () => {
    for (const m of mobs) destroyMobVisuals(m);
    mobs.length = 0;
    for (const d of drops) {
      group.remove(d.mesh);
      (d.mesh.material as THREE.Material).dispose();
    }
    drops.length = 0;
    for (const t of primedTnts) {
      group.remove(t.mesh);
      t.mat.dispose();
    }
    primedTnts.length = 0;
    for (const p of debrisPool) p.active = false;
  };

  const populateInitialMobs = (w: VoxelWorld) => {
    clearDynamicEntities();
    void w;
    // Peaceful meadow sheep (including 1 iconic rare Pink Sheep!)
    createMob('sheep', gridToWorldX(22), gridToWorldZ(38), false);
    createMob('sheep', gridToWorldX(15), gridToWorldZ(34), false);
    createMob('sheep', gridToWorldX(27), gridToWorldZ(44), true); // Rare Pink Sheep!
    createMob('sheep', gridToWorldX(37), gridToWorldZ(42), false);
    createMob('sheep', gridToWorldX(13), gridToWorldZ(23), false);

    // Friendly village pigs & chickens
    createMob('pig', gridToWorldX(27), gridToWorldZ(27), false);
    createMob('pig', gridToWorldX(16), gridToWorldZ(40), false);
    createMob('pig', gridToWorldX(35), gridToWorldZ(16), false);
    createMob('chicken', gridToWorldX(29), gridToWorldZ(33), false);
    createMob('chicken', gridToWorldX(26), gridToWorldZ(35), false);
    createMob('chicken', gridToWorldX(34), gridToWorldZ(29), false);

    // 2 playful bouncing Slimes near the Ruins & Slime Park
    createMob('slime', gridToWorldX(19), gridToWorldZ(48), false);
    createMob('slime', gridToWorldX(14), gridToWorldZ(44), false);

    // 1 patrolling Creeper guarding the deep quarry outskirts so daytime players can spot one too!
    createMob('creeper', gridToWorldX(52), gridToWorldZ(15), false);
  };

  const damageMob = (
    mob: MobEntity,
    damage: number,
    knockDir: THREE.Vector3,
    knockback: number,
  ): boolean => {
    if (!mob.alive) return false;
    mob.hp -= damage;
    mob.hurtTimer = 0.28;
    mob.vel.x = knockDir.x * knockback;
    mob.vel.z = knockDir.z * knockback;
    mob.vel.y = 4.6;
    // Whacking a hissing Creeper interrupts its fuse and knocks it back!
    if (mob.kind === 'creeper') {
      mob.fuseTimer = 0;
      mob.hissPlayed = false;
    }
    spawnDebrisBurst(
      new THREE.Vector3(mob.pos.x, mob.pos.y + 0.9, mob.pos.z),
      mob.kind === 'creeper' ? 0x5ec24c : mob.kind === 'slime' ? 0x7be85d : 0xffffff,
      8,
      4.2,
      2.8,
      0.85,
    );

    if (mob.hp <= 0) {
      mob.alive = false;
      spawnDebrisBurst(
        new THREE.Vector3(mob.pos.x, mob.pos.y + 0.9, mob.pos.z),
        0xe8eef5,
        16,
        5.2,
        3.6,
        1.1,
      );
      if (mob.kind === 'creeper') {
        spawnDrop(
          new THREE.Vector3(mob.pos.x, mob.pos.y + 0.6, mob.pos.z),
          'tnt',
          1,
          0xe03c2c,
          250,
          true,
        );
      } else if (mob.kind === 'slime') {
        spawnDrop(
          new THREE.Vector3(mob.pos.x, mob.pos.y + 0.6, mob.pos.z),
          'slime',
          2,
          0x78e65a,
          180,
          true,
        );
      }
      destroyMobVisuals(mob);
      return true;
    }
    return false;
  };

  const hitMobInCone = (
    playerPos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    range: number,
    damage: number,
    knockback: number,
  ): { hit: boolean; killed: boolean; mob?: MobEntity } => {
    let best: MobEntity | null = null;
    let bestD = range;
    for (const mob of mobs) {
      if (!mob.alive || !mob.hostile) continue;
      const dx = mob.pos.x - playerPos.x;
      const dy = mob.pos.y - playerPos.y;
      const dz = mob.pos.z - playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d > bestD || Math.abs(dy) > 2.6) continue;
      const dot = d > 0.01 ? (dx * forwardDir.x + dz * forwardDir.z) / d : 1;
      if (dot > 0.25 || d < 2.1) {
        bestD = d;
        best = mob;
      }
    }
    if (!best) return { hit: false, killed: false };
    const knockDir = new THREE.Vector3(best.pos.x - playerPos.x, 0, best.pos.z - playerPos.z);
    if (knockDir.lengthSq() < 0.001) knockDir.copy(forwardDir);
    knockDir.normalize();
    const killed = damageMob(best, damage, knockDir, knockback);
    return { hit: true, killed, mob: best };
  };

  const petNearbyFriendlyMobs = (playerPos: THREE.Vector3) => {
    let count = 0;
    for (const mob of mobs) {
      if (!mob.alive || mob.hostile) continue;
      const d = Math.hypot(mob.pos.x - playerPos.x, mob.pos.z - playerPos.z);
      if (d < 4.5) {
        count++;
        mob.vel.y = 4.2;
        spawnDebrisBurst(
          new THREE.Vector3(mob.pos.x, mob.pos.y + 1.2, mob.pos.z),
          0xff5a7a,
          6,
          2.6,
          3.4,
          0.75,
        );
      }
    }
    return { count, healed: count > 0 };
  };

  let creeperSpawnTimer = 5.0;
  let portalSparkTimer = 0;
  const tmpKnock = new THREE.Vector3();

  const update = (
    dt: number,
    elapsed: number,
    timeOfDay: number,
    playerPos: THREE.Vector3,
    w: VoxelWorld,
    callbacks: {
      onPickup: (item: DroppedItem) => void;
      onExplosion: (pos: THREE.Vector3, radius: number, isCreeper: boolean) => void;
      onCreeperHiss: () => void;
      onSlimeBounce: () => void;
      onAnimalChirp: (kind: 'sheep' | 'pig' | 'chicken') => void;
      onPlayerMobBump: (damage: number, knockDir: THREE.Vector3) => void;
    },
  ) => {
    const { nightFactor } = sky.update(dt, elapsed, timeOfDay, playerPos);

    // 1. Update Nether Portal Swirling Vortex & Crafting Beacon
    portalUniforms.uTime.value = elapsed;
    const targetPortalAlpha = portalIgnited ? 1.0 : 0.0;
    portalAlpha += (targetPortalAlpha - portalAlpha) * (1 - Math.exp(-3.5 * dt));
    portalMesh.visible = portalAlpha > 0.02;
    portalUniforms.uOpacity.value = portalAlpha;
    portalLight.intensity = portalAlpha * (3.8 + Math.sin(elapsed * 5.2) * 0.55);

    if (portalIgnited) {
      portalSparkTimer -= dt;
      if (portalSparkTimer <= 0) {
        portalSparkTimer = 0.16;
        spawnDebrisBurst(
          new THREE.Vector3(
            portalMesh.position.x + (Math.random() - 0.5) * 2.6,
            portalMesh.position.y + (Math.random() - 0.5) * 3.4,
            portalMesh.position.z + (Math.random() - 0.5) * 0.6,
          ),
          Math.random() > 0.4 ? 0xb45eff : 0xff75f0,
          2,
          1.4,
          2.1,
          0.7,
        );
      }
    }

    if (craftMarker.visible) {
      craftMarker.rotation.y = elapsed * 2.6;
      craftMarker.position.y = CRAFTING_TABLE_GRID.y + 1.85 + Math.sin(elapsed * 3.4) * 0.18;
    }

    // 2. Nighttime Creeper Spawner (respects player torches so lighting your base keeps Creepers away!)
    if (nightFactor > 0.48) {
      creeperSpawnTimer -= dt;
      if (creeperSpawnTimer <= 0) {
        creeperSpawnTimer = 7.5;
        const activeCreepers = mobs.filter((m) => m.alive && m.kind === 'creeper').length;
        if (activeCreepers < 4) {
          const torches = w.getTorchPositions();
          for (let attempt = 0; attempt < 6; attempt++) {
            const angle = Math.random() * Math.PI * 2;
            const dist = 14 + Math.random() * 12;
            const sx = playerPos.x + Math.cos(angle) * dist;
            const sz = playerPos.z + Math.sin(angle) * dist;
            if (Math.abs(sx) > 27 || Math.abs(sz) > 27) continue;
            const sy = w.getSurfaceY(sx, sz, 20);
            if (sy <= WATER_LEVEL + 1) continue;
            // Don't spawn right next to placed torches!
            const nearTorch = torches.some((t) => Math.hypot(t.x - sx, t.z - sz) < 7.5);
            if (nearTorch) continue;
            createMob('creeper', sx, sz);
            break;
          }
        }
      }
    }

    // 3. Update Mobs (AI, physics, Creeper fuse/hiss, Slime bounce, friendly wander)
    for (let i = mobs.length - 1; i >= 0; i--) {
      const m = mobs[i];
      if (!m.alive) {
        mobs.splice(i, 1);
        continue;
      }

      const dxP = playerPos.x - m.pos.x;
      const dzP = playerPos.z - m.pos.z;
      const distP = Math.hypot(dxP, dzP);

      // Horizontal AI target velocity
      let moveSpeed = 0;
      let targetYaw = m.yaw;

      if (m.kind === 'creeper') {
        if (m.fuseTimer > 0) {
          // Swell & flash white while hissing!
          m.fuseTimer += dt;
          if (!m.hissPlayed) {
            m.hissPlayed = true;
            callbacks.onCreeperHiss();
          }
          if (distP > 5.8) {
            // Player escaped blast zone — defuse!
            m.fuseTimer = 0;
            m.hissPlayed = false;
          } else if (m.fuseTimer >= 1.45) {
            // KABOOM!
            const boomPos = m.pos.clone();
            boomPos.y += 0.7;
            m.alive = false;
            destroyMobVisuals(m);
            mobs.splice(i, 1);
            callbacks.onExplosion(boomPos, 2.7, true);
            continue;
          }
        } else if (distP < 13.5 && Math.abs(playerPos.y - m.pos.y) < 5) {
          targetYaw = Math.atan2(-dxP, -dzP);
          if (distP < 3.1) {
            m.fuseTimer = 0.01;
            m.hissPlayed = false;
          } else {
            moveSpeed = 3.15;
          }
        } else {
          m.wanderTimer -= dt;
          if (m.wanderTimer <= 0) {
            m.wanderTimer = 2.0 + Math.random() * 2.5;
            m.wanderAngle = Math.random() * Math.PI * 2;
          }
          targetYaw = m.wanderAngle;
          moveSpeed = 1.25;
        }
      } else if (m.kind === 'slime') {
        m.hopCooldown -= dt;
        const chase = distP < 12 && Math.abs(playerPos.y - m.pos.y) < 4.5;
        if (chase) targetYaw = Math.atan2(-dxP, -dzP);
        if (m.hopCooldown <= 0 && Math.abs(m.vel.y) < 0.05) {
          m.hopCooldown = chase ? 0.95 : 1.7 + Math.random() * 1.1;
          if (!chase) m.wanderAngle = Math.random() * Math.PI * 2;
          const dirAngle = chase ? targetYaw : m.wanderAngle;
          m.yaw = dirAngle;
          m.vel.x = -Math.sin(dirAngle) * (chase ? 4.4 : 2.4);
          m.vel.z = -Math.cos(dirAngle) * (chase ? 4.4 : 2.4);
          m.vel.y = 6.2;
          if (distP < 16) callbacks.onSlimeBounce();
        }
        // Contact bump damage if Slime lands on player
        if (distP < 1.15 && Math.abs(playerPos.y - m.pos.y) < 1.3 && m.hurtTimer <= 0) {
          tmpKnock.set(dxP, 0, dzP);
          if (tmpKnock.lengthSq() > 0.001) tmpKnock.normalize();
          callbacks.onPlayerMobBump(1, tmpKnock);
          m.vel.x = -tmpKnock.x * 5;
          m.vel.z = -tmpKnock.z * 5;
          m.vel.y = 4.2;
        }
      } else {
        // Peaceful Sheep, Pig, Chicken wandering & happy chirps
        m.wanderTimer -= dt;
        if (m.wanderTimer <= 0) {
          m.wanderTimer = 1.8 + Math.random() * 3.4;
          m.wanderAngle = Math.random() * Math.PI * 2;
        }
        // Gently stay inside scenic grassy zone
        if (Math.hypot(m.pos.x, m.pos.z) > 25) {
          m.wanderAngle = Math.atan2(m.pos.x, m.pos.z);
        }
        targetYaw = m.wanderAngle;
        moveSpeed = m.wanderTimer > 1.2 ? (m.kind === 'chicken' ? 1.55 : 1.15) : 0;

        m.chirpCooldown -= dt;
        if (m.chirpCooldown <= 0 && distP < 13) {
          m.chirpCooldown = 8 + Math.random() * 11;
          callbacks.onAnimalChirp(m.kind as 'sheep' | 'pig' | 'chicken');
        }
      }

      // Smooth yaw & velocity damping
      if (m.kind !== 'slime') {
        let diff = targetYaw - m.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        m.yaw += diff * Math.min(1, dt * 6);
        const desiredVx = -Math.sin(m.yaw) * moveSpeed;
        const desiredVz = -Math.cos(m.yaw) * moveSpeed;
        const damp = 1 - Math.exp(-5.5 * dt);
        m.vel.x += (desiredVx - m.vel.x) * damp;
        m.vel.z += (desiredVz - m.vel.z) * damp;
      } else {
        m.vel.x *= Math.exp(-1.8 * dt);
        m.vel.z *= Math.exp(-1.8 * dt);
      }

      // Gravity & simple solid block collision + 1-block auto-hop
      m.vel.y -= 20.0 * dt;
      const nextX = THREE.MathUtils.clamp(m.pos.x + m.vel.x * dt, -28.5, 28.5);
      const nextZ = THREE.MathUtils.clamp(m.pos.z + m.vel.z * dt, -28.5, 28.5);

      const nextSurfY = w.getSurfaceY(nextX, nextZ, Math.floor(m.pos.y) + 2);
      const stepDelta = nextSurfY - m.pos.y;
      if (stepDelta <= 1.05 && nextSurfY > WATER_LEVEL) {
        m.pos.x = nextX;
        m.pos.z = nextZ;
        if (stepDelta > 0.2 && Math.abs(m.vel.y) < 1.5) {
          m.vel.y = 5.2;
        }
      } else {
        m.wanderAngle += Math.PI * 0.7;
        m.vel.x *= -0.35;
        m.vel.z *= -0.35;
      }

      m.pos.y += m.vel.y * dt;
      const groundY = w.getSurfaceY(m.pos.x, m.pos.z, Math.floor(m.pos.y) + 1);
      if (m.pos.y <= groundY) {
        m.pos.y = groundY;
        if (m.vel.y < 0) m.vel.y = 0;
      }

      m.group.position.copy(m.pos);
      m.group.rotation.y = m.yaw;

      // Leg & head animation
      const horizSpeed = Math.hypot(m.vel.x, m.vel.z);
      m.animPhase += dt * (2.5 + horizSpeed * 2.8);
      for (let li = 0; li < m.legs.length; li++) {
        const sign = li % 2 === 0 ? 1 : -1;
        m.legs[li].rotation.x = Math.sin(m.animPhase) * 0.52 * Math.min(1, horizSpeed * 0.5) * sign;
      }
      if (m.head && !m.hostile) {
        m.head.rotation.x = Math.sin(elapsed * 1.4 + m.id) * 0.14;
      }

      // Creeper swell/flash & Mob hurt red flash
      if (m.hurtTimer > 0) m.hurtTimer = Math.max(0, m.hurtTimer - dt);
      const fuseNorm = m.fuseTimer > 0 ? Math.min(1, m.fuseTimer / 1.45) : 0;
      if (m.kind === 'creeper' && fuseNorm > 0) {
        const swell = 1 + fuseNorm * 0.28 + Math.sin(elapsed * 32) * 0.05;
        m.bodyGroup.scale.set(swell, 1 - fuseNorm * 0.12, swell);
      } else if (m.kind === 'slime') {
        const stretch = m.vel.y > 0.6 ? 1.18 : m.vel.y < -0.6 ? 0.86 : 1;
        m.bodyGroup.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));
      } else {
        m.bodyGroup.scale.setScalar(1);
      }

      const flashWhite = m.kind === 'creeper' && fuseNorm > 0 && Math.floor(elapsed * 16) % 2 === 0;
      for (let mi = 0; mi < m.materials.length; mi++) {
        const mat = m.materials[mi];
        if (m.hurtTimer > 0) {
          mat.emissive.set('#cc2222');
          mat.emissiveIntensity = 0.75;
        } else if (flashWhite) {
          mat.emissive.set('#ffffff');
          mat.emissiveIntensity = 0.9;
        } else {
          mat.emissive.set('#000000');
          mat.emissiveIntensity = 0;
        }
      }
    }

    // 4. Update Primed TNT entities
    for (let i = primedTnts.length - 1; i >= 0; i--) {
      const t = primedTnts[i];
      t.fuse -= dt;
      t.vel.y -= 18 * dt;
      t.pos.addScaledVector(t.vel, dt);
      const gy = w.getSurfaceY(t.pos.x, t.pos.z, Math.floor(t.pos.y) + 1) + 0.49;
      if (t.pos.y < gy) {
        t.pos.y = gy;
        t.vel.y = 0;
        t.vel.x *= 0.65;
        t.vel.z *= 0.65;
      }
      t.mesh.position.copy(t.pos);
      const blink = Math.floor(t.fuse * 14) % 2 === 0;
      t.mat.emissiveIntensity = blink ? 0.95 : 0.05;
      const swell = t.fuse < 0.35 ? 1 + (0.35 - t.fuse) * 0.7 : 1;
      t.mesh.scale.setScalar(swell);

      if (t.fuse <= 0) {
        const boomPos = t.pos.clone();
        group.remove(t.mesh);
        t.mat.dispose();
        primedTnts.splice(i, 1);
        callbacks.onExplosion(boomPos, 3.4, false);
      }
    }

    // 5. Update 3D Dropped Rotating Mini-Voxel Pickups (magnetize to wheelchair!)
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.age += dt;
      d.vel.y -= 16 * dt;
      d.pos.addScaledVector(d.vel, dt);
      const floorY = w.getSurfaceY(d.pos.x, d.pos.z, Math.floor(d.pos.y) + 1) + 0.36;
      if (d.pos.y < floorY) {
        d.pos.y = floorY;
        d.vel.y = Math.abs(d.vel.y) > 1.2 ? -d.vel.y * 0.35 : 0;
        d.vel.x *= 0.72;
        d.vel.z *= 0.72;
      }

      const tx = playerPos.x - d.pos.x;
      const ty = playerPos.y + 0.85 - d.pos.y;
      const tz = playerPos.z - d.pos.z;
      const dist = Math.hypot(tx, ty, tz);

      if (d.age > 0.2 && dist < 4.4) {
        const pull = Math.min(1, dt * (7.5 + (4.4 - dist) * 3.5));
        d.pos.x += tx * pull;
        d.pos.y += ty * pull;
        d.pos.z += tz * pull;
      }

      d.mesh.position.set(d.pos.x, d.pos.y + Math.sin(elapsed * 3.8 + d.phase) * 0.1, d.pos.z);
      d.mesh.rotation.y = elapsed * 2.4 + d.phase;
      d.mesh.rotation.x = Math.sin(elapsed * 1.9 + d.phase) * 0.2;

      if (dist < 1.15 && d.age > 0.15) {
        callbacks.onPickup(d);
        group.remove(d.mesh);
        (d.mesh.material as THREE.Material).dispose();
        drops.splice(i, 1);
      } else if (d.age > 90) {
        group.remove(d.mesh);
        (d.mesh.material as THREE.Material).dispose();
        drops.splice(i, 1);
      }
    }

    // 6. Update Pooled 3D Voxel Debris InstancedMesh
    for (let i = 0; i < MAX_DEBRIS; i++) {
      const p = debrisPool[i];
      if (!p.active) {
        dummy.position.set(0, -120, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        debrisInstanced.setMatrixAt(i, dummy.matrix);
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        dummy.position.set(0, -120, 0);
        dummy.scale.setScalar(0.0001);
        dummy.updateMatrix();
        debrisInstanced.setMatrixAt(i, dummy.matrix);
        continue;
      }
      p.vel.y -= 17.5 * dt;
      p.pos.addScaledVector(p.vel, dt);
      p.rot.x += p.rotVel.x * dt;
      p.rot.y += p.rotVel.y * dt;
      p.rot.z += p.rotVel.z * dt;

      const s = p.scale * Math.min(1, (p.life / p.maxLife) * 2.2);
      dummy.position.copy(p.pos);
      dummy.rotation.copy(p.rot);
      dummy.scale.setScalar(Math.max(0.001, s));
      dummy.updateMatrix();
      debrisInstanced.setMatrixAt(i, dummy.matrix);
      debrisInstanced.setColorAt(i, p.color);
    }
    debrisInstanced.instanceMatrix.needsUpdate = true;
    if (debrisInstanced.instanceColor) debrisInstanced.instanceColor.needsUpdate = true;

    return { nightFactor };
  };

  populateInitialMobs(world);

  return {
    group,
    mobs,
    sky,
    setPortalIgnited(ignited: boolean) {
      portalIgnited = ignited;
    },
    setCraftingHighlight(active: boolean) {
      craftMarker.visible = active;
    },
    spawnDrop,
    spawnDebrisBurst,
    spawnPrimedTnt,
    hitMobInCone,
    damageMob,
    petNearbyFriendlyMobs,
    update,
    reset(w: VoxelWorld) {
      portalIgnited = false;
      portalAlpha = 0;
      portalMesh.visible = false;
      portalLight.intensity = 0;
      populateInitialMobs(w);
    },
    dispose() {
      clearDynamicEntities();
      sky.dispose();
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
    },
  };
}
