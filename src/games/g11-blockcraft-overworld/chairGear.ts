import * as THREE from 'three';
import { PICKAXE_TIERS } from './constants';
import type { VoxelTexturePack } from './textures';

export interface ChairMinecraftGear {
  /** Attach directly to `rig.model` */
  pickaxeRig: THREE.Group;
  /** Attach directly to `rig.model` */
  torchRig: THREE.Group;
  /** Attach directly to `rig.rearMount` */
  rearPack: THREE.Group;
  /** Add directly to scene */
  selectionGroup: THREE.Group;
  /** Dynamic light on chair's mounted torch */
  chairTorchLight: THREE.PointLight;
  setPickaxeTier(tier: 0 | 1 | 2): void;
  triggerSwing(): void;
  setTargetBlock(
    gx: number,
    gy: number,
    gz: number,
    crackProgress: number,
    placePos?: { gx: number; gy: number; gz: number } | null,
  ): void;
  clearTargetBlock(): void;
  update(
    dt: number,
    elapsed: number,
    opts: {
      speed: number;
      boost: boolean;
      mining: boolean;
      nightFactor: number;
      inCave: boolean;
    },
  ): void;
  dispose(): void;
}

export function createChairMinecraftGear(textures: VoxelTexturePack): ChairMinecraftGear {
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
  // 1. Articulated 3D Voxel Pickaxe Arm (mounted cleanly outside left armrest)
  // =========================================================================
  const pickaxeRig = new THREE.Group();
  pickaxeRig.name = 'VoxelPickaxeRig';
  pickaxeRig.position.set(-0.56, 0.86, -0.14);

  // Dark iron clamp bracket connecting to armrest
  const bracketMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#2b2e33', roughness: 0.45, metalness: 0.72 }),
  );
  const bracketMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 0.08, 0.12)), bracketMat);
  bracketMesh.position.set(0.06, -0.02, 0.02);
  pickaxeRig.add(bracketMesh);

  const pickaxePivot = new THREE.Group();
  pickaxeRig.add(pickaxePivot);

  const handleMat = trackMat(new THREE.MeshStandardMaterial({ color: '#7a5229', roughness: 0.85 }));
  const headMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PICKAXE_TIERS[0].headHex,
      emissive: '#000000',
      emissiveIntensity: 0,
      roughness: 0.42,
      metalness: 0.28,
    }),
  );
  const tipMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: PICKAXE_TIERS[0].accentHex,
      emissive: '#000000',
      emissiveIntensity: 0,
      roughness: 0.3,
      metalness: 0.36,
    }),
  );

  // Build genuine stepped voxel Pickaxe geometry pointing forward-upward (-Z, +Y)
  // Slightly canted outward so its iconic curved silhouette reads cleanly from both rear & 3/4 views!
  const voxGeo = trackGeo(new THREE.BoxGeometry(0.072, 0.072, 0.072));
  const pickGroup = new THREE.Group();
  // Diagonal handle (8 voxel cubes)
  for (let i = 0; i < 8; i++) {
    const seg = new THREE.Mesh(voxGeo, handleMat);
    seg.position.set(0, i * 0.058, -i * 0.058);
    seg.castShadow = true;
    pickGroup.add(seg);
  }
  // Iconic curved voxel Pickaxe head (symmetric arc across the forward tip)
  const headCoords: Array<[number, number, boolean]> = [
    [7, -7, false], // collar center
    [8, -6, false],
    [9, -5, true],
    [9, -4, true],
    [8, -3, true],
    [6, -8, false],
    [5, -9, true],
    [4, -9, true],
    [3, -8, true],
    [8, -7, true],
    [7, -8, true],
  ];
  for (const [uy, uz, isTip] of headCoords) {
    const cube = new THREE.Mesh(voxGeo, isTip ? tipMat : headMat);
    cube.position.set(0, uy * 0.058, uz * 0.058);
    cube.castShadow = true;
    pickGroup.add(cube);
  }
  pickGroup.rotation.x = 0.22;
  pickGroup.rotation.y = 0.36;
  pickGroup.rotation.z = 0.22;
  pickaxePivot.add(pickGroup);

  // =========================================================================
  // 2. Mounted Flickering Voxel Torch Lantern (upper-right rear frame)
  // =========================================================================
  const torchRig = new THREE.Group();
  torchRig.name = 'ChairTorchRig';
  torchRig.position.set(0.47, 1.18, 0.14);

  const armMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.16, 0.05, 0.05)), bracketMat);
  armMesh.position.set(-0.08, 0, 0);
  torchRig.add(armMesh);

  const torchBody = new THREE.Group();
  torchBody.rotation.z = -0.18;
  const tStick = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.085, 0.36, 0.085)), handleMat);
  tStick.position.y = 0.16;
  tStick.castShadow = true;
  const tFlameMat = trackMat(new THREE.MeshBasicMaterial({ color: '#ffd454' }));
  const tFlame = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.11, 0.12, 0.11)), tFlameMat);
  tFlame.position.y = 0.39;
  const tCoreMat = trackMat(new THREE.MeshBasicMaterial({ color: '#fff7cf' }));
  const tCore = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.065, 0.075, 0.065)), tCoreMat);
  tCore.position.y = 0.39;
  torchBody.add(tStick, tFlame, tCore);
  torchRig.add(torchBody);

  const chairTorchLight = new THREE.PointLight('#ffae48', 1.4, 15, 1.6);
  chairTorchLight.position.set(0.08, 0.45, -0.05);
  torchRig.add(chairTorchLight);

  // =========================================================================
  // 3. Rear Mini-Chest & Twin Redstone Crystal Boost Pack
  // =========================================================================
  const rearPack = new THREE.Group();
  rearPack.name = 'RedstoneRearPack';
  rearPack.position.set(0, 0.44, -0.02);

  const chestWoodMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#a87231', roughness: 0.78 }),
  );
  const chestLatchMat = trackMat(
    new THREE.MeshStandardMaterial({ color: '#f2d36b', roughness: 0.32, metalness: 0.72 }),
  );
  const miniChest = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 0.32, 0.24)), chestWoodMat);
  miniChest.castShadow = true;
  const chestBand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.48, 0.045, 0.26)), bracketMat);
  chestBand.position.y = 0.04;
  const chestLatch = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.07, 0.09, 0.04)), chestLatchMat);
  chestLatch.position.set(0, 0.03, 0.13);
  rearPack.add(miniChest, chestBand, chestLatch);

  // Twin Redstone Thruster Crystals
  const redstoneCrystalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: '#ff3b30',
      emissive: '#e62222',
      emissiveIntensity: 0.85,
      roughness: 0.22,
      metalness: 0.25,
    }),
  );
  const crystalGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.18, 0.11));
  const leftCrystal = new THREE.Mesh(crystalGeo, redstoneCrystalMat);
  leftCrystal.position.set(-0.29, -0.02, 0.02);
  const rightCrystal = new THREE.Mesh(crystalGeo, redstoneCrystalMat);
  rightCrystal.position.set(0.29, -0.02, 0.02);
  rearPack.add(leftCrystal, rightCrystal);

  // =========================================================================
  // 4. Crisp 3D Minecraft Block Wireframe Outline, Mining Cracks & Place Preview
  // =========================================================================
  const selectionGroup = new THREE.Group();
  selectionGroup.name = 'VoxelSelectionOverlay';

  const outlineGeo = trackGeo(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.012, 1.012, 1.012)));
  const outlineMat = trackMat(
    new THREE.LineBasicMaterial({ color: '#14171c', transparent: true, opacity: 0.9 }),
  );
  const outlineMesh = new THREE.LineSegments(outlineGeo, outlineMat);
  outlineMesh.visible = false;
  selectionGroup.add(outlineMesh);

  const crackGeo = trackGeo(new THREE.BoxGeometry(1.018, 1.018, 1.018));
  const crackMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: textures.crackMaps[0],
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  const crackMesh = new THREE.Mesh(crackGeo, crackMat);
  crackMesh.visible = false;
  selectionGroup.add(crackMesh);

  const placeOutlineGeo = trackGeo(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(0.98, 0.98, 0.98)),
  );
  const placeOutlineMat = trackMat(
    new THREE.LineBasicMaterial({ color: '#9dff87', transparent: true, opacity: 0.55 }),
  );
  const placeOutlineMesh = new THREE.LineSegments(placeOutlineGeo, placeOutlineMat);
  placeOutlineMesh.visible = false;
  selectionGroup.add(placeOutlineMesh);

  // Animation state
  let swingPhase = 0; // > 0 means active swing animation
  let currentTier: 0 | 1 | 2 = 0;

  const setPickaxeTier = (tier: 0 | 1 | 2) => {
    currentTier = tier;
    const info = PICKAXE_TIERS[tier];
    headMat.color.set(info.headHex);
    tipMat.color.set(info.accentHex);

    if (tier === 2) {
      // Diamond Pickaxe shimmers with icy cyan magic!
      headMat.emissive.set('#1499a8');
      headMat.emissiveIntensity = 0.42;
      tipMat.emissive.set('#4ff3ff');
      tipMat.emissiveIntensity = 0.6;
      headMat.metalness = 0.55;
      headMat.roughness = 0.18;
      redstoneCrystalMat.color.set('#3ce8f5');
      redstoneCrystalMat.emissive.set('#1cc8e8');
    } else if (tier === 1) {
      headMat.emissive.set('#000000');
      headMat.emissiveIntensity = 0;
      tipMat.emissive.set('#000000');
      tipMat.emissiveIntensity = 0;
      headMat.metalness = 0.68;
      headMat.roughness = 0.28;
      redstoneCrystalMat.color.set('#ff4536');
      redstoneCrystalMat.emissive.set('#e62222');
    } else {
      headMat.emissive.set('#000000');
      headMat.emissiveIntensity = 0;
      tipMat.emissive.set('#000000');
      tipMat.emissiveIntensity = 0;
      headMat.metalness = 0.1;
      headMat.roughness = 0.72;
      redstoneCrystalMat.color.set('#ff3b30');
      redstoneCrystalMat.emissive.set('#d92020');
    }
  };

  const triggerSwing = () => {
    if (swingPhase <= 0.15) {
      swingPhase = 1.0;
    }
  };

  const setTargetBlock = (
    gx: number,
    gy: number,
    gz: number,
    crackProgress: number,
    placePos?: { gx: number; gy: number; gz: number } | null,
  ) => {
    const wx = gx - 32 + 0.5;
    const wy = gy + 0.5;
    const wz = gz - 32 + 0.5;
    outlineMesh.position.set(wx, wy, wz);
    outlineMesh.visible = true;

    if (crackProgress > 0.02) {
      const stage = Math.min(9, Math.max(0, Math.floor(crackProgress * 10)));
      crackMat.map = textures.crackMaps[stage];
      crackMat.needsUpdate = true;
      crackMesh.position.set(wx, wy, wz);
      crackMesh.visible = true;
    } else {
      crackMesh.visible = false;
    }

    if (placePos) {
      placeOutlineMesh.position.set(
        placePos.gx - 32 + 0.5,
        placePos.gy + 0.5,
        placePos.gz - 32 + 0.5,
      );
      placeOutlineMesh.visible = true;
    } else {
      placeOutlineMesh.visible = false;
    }
  };

  const clearTargetBlock = () => {
    outlineMesh.visible = false;
    crackMesh.visible = false;
    placeOutlineMesh.visible = false;
  };

  const update = (
    dt: number,
    elapsed: number,
    opts: {
      speed: number;
      boost: boolean;
      mining: boolean;
      nightFactor: number;
      inCave: boolean;
    },
  ) => {
    // 1. Pickaxe lively chop swing or idle gentle bob
    if (opts.mining && swingPhase <= 0.08) {
      swingPhase = 1.0;
    }
    if (swingPhase > 0) {
      const swingRate = currentTier === 2 ? 5.6 : currentTier === 1 ? 4.8 : 4.0;
      swingPhase = Math.max(0, swingPhase - dt * swingRate);
      // Punchy downward chop curve!
      const s = Math.sin(swingPhase * Math.PI);
      pickaxePivot.rotation.x = -s * 1.18;
      pickaxePivot.rotation.z = s * 0.24;
      pickaxePivot.position.z = -s * 0.16;
    } else {
      const bob = Math.sin(elapsed * 2.8 + opts.speed * 0.4) * 0.04;
      pickaxePivot.rotation.x = THREE.MathUtils.lerp(pickaxePivot.rotation.x, bob, 1 - Math.exp(-12 * dt));
      pickaxePivot.rotation.z = THREE.MathUtils.lerp(pickaxePivot.rotation.z, 0, 1 - Math.exp(-12 * dt));
      pickaxePivot.position.z = THREE.MathUtils.lerp(pickaxePivot.position.z, 0, 1 - Math.exp(-12 * dt));
    }

    // 2. Mounted Torch lively flicker & adaptive night/cave glow
    const flick = 0.88 + Math.sin(elapsed * 15.5) * 0.12 + Math.cos(elapsed * 27) * 0.07;
    tFlame.scale.set(flick, 0.92 + Math.sin(elapsed * 21) * 0.16, flick);
    const targetLight = (opts.inCave ? 3.8 : 1.0 + opts.nightFactor * 3.6) * flick;
    chairTorchLight.intensity = THREE.MathUtils.lerp(
      chairTorchLight.intensity,
      targetLight,
      1 - Math.exp(-8 * dt),
    );

    // 3. Redstone crystal thruster pulse during boost
    const targetEm = opts.boost ? 2.8 : 0.65 + Math.sin(elapsed * 3.5) * 0.2;
    redstoneCrystalMat.emissiveIntensity = THREE.MathUtils.lerp(
      redstoneCrystalMat.emissiveIntensity,
      targetEm,
      1 - Math.exp(-10 * dt),
    );
    const crystalScale = opts.boost ? 1.25 : 1.0;
    leftCrystal.scale.setScalar(crystalScale);
    rightCrystal.scale.setScalar(crystalScale);
  };

  setPickaxeTier(0);

  return {
    pickaxeRig,
    torchRig,
    rearPack,
    selectionGroup,
    chairTorchLight,
    setPickaxeTier,
    triggerSwing,
    setTargetBlock,
    clearTargetBlock,
    update,
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
    },
  };
}
