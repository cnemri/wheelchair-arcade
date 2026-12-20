import * as THREE from 'three';
import { createFigurineRig } from '../../engine/character';
import { InputController } from '../../engine/input';
import { createSceneHost } from '../../engine/sceneHost';
import type { GameContext, GameInstance, GameModule, HudMeter } from '../../engine/types';
import { createChairMinecraftGear } from './chairGear';
import {
  BLOCK_DEFS,
  BlockType,
  CRAFTING_TABLE_GRID,
  CRAFT_RECIPES,
  GAME_META,
  HALF_X,
  HALF_Z,
  HOTBAR_SLOTS,
  PICKAXE_TIERS,
  PORTAL_CENTER_GRID,
  QUEST_DIAMONDS_REQUIRED,
  QUEST_REDSTONE_REQUIRED,
  SPAWN_GRID,
  WATER_LEVEL,
  WORLD_X,
  WORLD_Y,
  WORLD_Z,
  createStartingInventory,
  gridToWorldX,
  gridToWorldZ,
  type Inventory,
  type ResourceKey,
} from './constants';
import { createVoxelEntities } from './mobs';
import { createVoxelTexturePack } from './textures';
import { canCraftRecipe, createVoxelUi } from './ui';
import { VoxelAudioController } from './voxelAudio';
import { createVoxelWorld, type VoxelRaycastHit } from './world';

const PLAYER_RADIUS = 0.44;
const PLAYER_HEIGHT = 1.75;
const MAX_HP = 10; // 5 full Minecraft hearts

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

const BlockcraftOverworldGame: GameModule = {
  meta: GAME_META,

  async mount(ctx: GameContext): Promise<GameInstance> {
    const host = createSceneHost({
      container: ctx.container,
      fov: 48,
      near: 0.15,
      far: 260,
      exposure: 1.06,
      shadows: true,
    });
    const { scene, camera, canvas } = host;

    const input = new InputController({ target: canvas, axisSmoothing: 14 });
    const textures = createVoxelTexturePack();
    const world = createVoxelWorld(textures);
    scene.add(world.group);

    const entities = createVoxelEntities(scene, textures, world);
    scene.add(entities.group);

    const voxelAudio = new VoxelAudioController(ctx.audio);

    // Load our hero 3D Wheelchair Figurine ("3D me") scaled 1:1 with Minecraft height (~1.82 blocks!)
    const rig = await createFigurineRig({
      targetHeight: 1.82,
      headlights: false,
      boostGlow: true,
      envMapIntensity: 0.92,
      castShadow: true,
      receiveShadow: true,
    });
    scene.add(rig.root);

    // Mount custom 3D Minecraft gear onto the wheelchair figurine!
    const gear = createChairMinecraftGear(textures);
    rig.model.add(gear.pickaxeRig);
    rig.model.add(gear.torchRig);
    rig.rearMount.add(gear.rearPack);
    scene.add(gear.selectionGroup);

    // =========================================================================
    // Core Game State
    // =========================================================================
    let inventory: Inventory = createStartingInventory();
    let pickaxeTier: 0 | 1 | 2 = 0;
    let selectedSlot = 0;
    let hp = MAX_HP;
    let score = 0;
    let blocksMined = 0;
    let blocksPlaced = 0;
    let mobsDefeated = 0;
    let chestsOpened = 0;
    let runTime = 0;
    let timeOfDay = 0.23; // Start in crisp bright Minecraft morning-noon sunlight!
    let portalIgnited = false;
    let victoryShown = false;
    let freeBuildMode = false;
    let gameOver = false;
    let paused = false;
    let craftOpen = false;
    let disposed = false;

    // Player physics state
    const playerPos = new THREE.Vector3(
      gridToWorldX(SPAWN_GRID.x),
      SPAWN_GRID.y,
      gridToWorldZ(SPAWN_GRID.z),
    );
    let playerYaw = 0; // Facing North (-Z) straight toward the Obsidian Portal & Village!
    let forwardSpeed = 0;
    let turnRate = 0;
    let vy = 0;
    let grounded = true;
    let coyoteTimer = 0;
    let jumpBufferTimer = 0;
    let boostEnergy = 1.0;
    let hurtCooldown = 0;
    let regenTimer = 0;
    let wasInWater = false;
    let slimeHintShown = false;
    let cameraShake = 0;
    let groundBumpImpulse = 0;

    // Mining & Interaction state
    let miningKey = '';
    let miningProgress = 0;
    let miningHitSfxTimer = 0;
    let attackCooldown = 0;
    let pointerActive = false;
    let lastPointerActivityTime = 0;
    let rightDown = false;
    let rightDragDist = 0;
    let rightStartX = 0;
    let rightStartY = 0;

    // Smooth 3rd-person orbit/chase camera state
    let camYawOffset = 0;
    let camPitch = 0.36;
    let camDist = 8.4;
    const camPos = new THREE.Vector3(playerPos.x, playerPos.y + 4.5, playerPos.z + 8.5);
    const camLook = new THREE.Vector3(playerPos.x, playerPos.y + 1.4, playerPos.z - 2.0);
    let hudTimer = 0;
    let fireworkTimer = 0;

    // Scratch math objects
    const raycaster = new THREE.Raycaster();
    const tmpNdc = new THREE.Vector2();
    const tmpFwd = new THREE.Vector3();
    const tmpProbeOrigin = new THREE.Vector3();
    const tmpProbeDir = new THREE.Vector3();
    const tmpDesiredCam = new THREE.Vector3();
    const tmpDesiredLook = new THREE.Vector3();

    // =========================================================================
    // Helper Functions: Collisions, Crafting, Explosions, Interactions
    // =========================================================================
    const collidesAt = (wx: number, wy: number, wz: number): boolean => {
      const minGx = Math.floor(wx - PLAYER_RADIUS + HALF_X);
      const maxGx = Math.floor(wx + PLAYER_RADIUS + HALF_X);
      const minGz = Math.floor(wz - PLAYER_RADIUS + HALF_Z);
      const maxGz = Math.floor(wz + PLAYER_RADIUS + HALF_Z);
      const minGy = Math.floor(wy + 0.08);
      const maxGy = Math.floor(wy + PLAYER_HEIGHT);

      for (let gy = minGy; gy <= maxGy; gy++) {
        for (let gz = minGz; gz <= maxGz; gz++) {
          for (let gx = minGx; gx <= maxGx; gx++) {
            if (gx < 1 || gx >= WORLD_X - 1 || gz < 1 || gz >= WORLD_Z - 1) return true;
            if (world.isSolid(gx, gy, gz)) return true;
          }
        }
      }
      return false;
    };

    const getSupportFloor = (wx: number, wy: number, wz: number): { y: number; block: BlockType } => {
      const minGx = Math.floor(wx - PLAYER_RADIUS + HALF_X);
      const maxGx = Math.floor(wx + PLAYER_RADIUS + HALF_X);
      const minGz = Math.floor(wz - PLAYER_RADIUS + HALF_Z);
      const maxGz = Math.floor(wz + PLAYER_RADIUS + HALF_Z);
      const checkMaxY = Math.min(WORLD_Y - 1, Math.floor(wy + 0.22));
      let bestY = -1;
      let bestBlock = BlockType.AIR;

      for (let gz = minGz; gz <= maxGz; gz++) {
        for (let gx = minGx; gx <= maxGx; gx++) {
          for (let gy = checkMaxY; gy >= 0; gy--) {
            const b = world.getBlock(gx, gy, gz);
            if (BLOCK_DEFS[b]?.solid) {
              const topY = gy + 1;
              if (topY > bestY) {
                bestY = topY;
                bestBlock = b;
              }
              break;
            }
          }
        }
      }
      return { y: bestY, block: bestBlock };
    };

    const getTimeLabels = (tod: number): { label: string; icon: 'sun' | 'sunset' | 'moon' } => {
      if (tod >= 0.08 && tod < 0.43) return { label: 'Day', icon: 'sun' };
      if ((tod >= 0.43 && tod < 0.56) || tod < 0.08 || tod >= 0.92) {
        return { label: 'Sunset', icon: 'sunset' };
      }
      return { label: 'Night', icon: 'moon' };
    };

    const cycleTimeOfDay = () => {
      ctx.audio.playClick();
      if (timeOfDay >= 0.08 && timeOfDay < 0.43) {
        timeOfDay = 0.485; // Golden Minecraft Sunset!
        ctx.notify('Golden Sunset — watch out for Creepers at dusk!', 'warning', 2200);
      } else if (timeOfDay >= 0.43 && timeOfDay < 0.58) {
        timeOfDay = 0.75; // Starry Night!
        ctx.notify('Starry Night — place Torches [5] to keep Creepers away!', 'accent', 2400);
      } else {
        timeOfDay = 0.25; // Bright Sunny Noon!
        ctx.notify('Sunny Overworld Morning!', 'info', 1800);
      }
    };

    const canIgnitePortal = (): boolean =>
      !portalIgnited &&
      inventory.diamond >= QUEST_DIAMONDS_REQUIRED &&
      inventory.redstone >= QUEST_REDSTONE_REQUIRED;

    const executeCraft = (recipeId: string) => {
      const recipe = CRAFT_RECIPES.find((r) => r.id === recipeId);
      if (!recipe || !canCraftRecipe(recipe, inventory, pickaxeTier)) return;

      for (const [k, qty] of Object.entries(recipe.cost)) {
        inventory[k as ResourceKey] -= qty ?? 0;
      }

      if (recipe.upgradesPickaxeTo !== undefined) {
        pickaxeTier = recipe.upgradesPickaxeTo;
        gear.setPickaxeTier(pickaxeTier);
        selectedSlot = 0;
        const info = PICKAXE_TIERS[pickaxeTier];
        ctx.notify(`Forged ${info.name}! ${recipe.subtitle}`, 'success', 3200);
        entities.spawnDebrisBurst(
          new THREE.Vector3(playerPos.x, playerPos.y + 1.2, playerPos.z),
          pickaxeTier === 2 ? 0x4df4ff : 0xe4eef7,
          22,
          5.2,
          4.0,
          1.1,
        );
      } else if (recipe.healsFull) {
        hp = MAX_HP;
        ctx.notify('Ate Golden Apple! All 5 Hearts Restored!', 'success', 2400);
        entities.spawnDebrisBurst(
          new THREE.Vector3(playerPos.x, playerPos.y + 1.3, playerPos.z),
          0xffdf4d,
          18,
          4.5,
          3.8,
          0.95,
        );
      } else if (recipe.grant) {
        for (const [k, qty] of Object.entries(recipe.grant)) {
          inventory[k as ResourceKey] += qty ?? 0;
        }
        ctx.notify(`Crafted ${recipe.title}!`, 'success', 2000);
      }

      score += recipe.scoreBonus;
      voxelAudio.playCraft();
      pushHud(true);
    };

    const triggerExplosion = (boomPos: THREE.Vector3, radius: number, isCreeper: boolean) => {
      voxelAudio.playExplosion();
      cameraShake = Math.max(cameraShake, isCreeper ? 0.65 : 0.85);
      entities.spawnDebrisBurst(boomPos, 0xffaa33, 28, 9.5, 6.2, 1.3);
      entities.spawnDebrisBurst(boomPos, 0x767b82, 24, 8.2, 5.4, 1.15);

      const minGx = Math.max(1, Math.floor(boomPos.x + HALF_X - radius));
      const maxGx = Math.min(WORLD_X - 2, Math.ceil(boomPos.x + HALF_X + radius));
      const minGy = Math.max(1, Math.floor(boomPos.y - radius));
      const maxGy = Math.min(WORLD_Y - 2, Math.ceil(boomPos.y + radius));
      const minGz = Math.max(1, Math.floor(boomPos.z + HALF_Z - radius));
      const maxGz = Math.min(WORLD_Z - 2, Math.ceil(boomPos.z + HALF_Z + radius));

      for (let gy = minGy; gy <= maxGy; gy++) {
        for (let gz = minGz; gz <= maxGz; gz++) {
          for (let gx = minGx; gx <= maxGx; gx++) {
            const b = world.getBlock(gx, gy, gz);
            if (
              b === BlockType.AIR ||
              b === BlockType.WATER ||
              b === BlockType.BEDROCK ||
              b === BlockType.PORTAL_FRAME ||
              b === BlockType.CRAFTING_TABLE ||
              b === BlockType.CHEST
            ) {
              continue;
            }
            const wx = gridToWorldX(gx);
            const wy = gy + 0.5;
            const wz = gridToWorldZ(gz);
            const d = Math.hypot(wx - boomPos.x, wy - boomPos.y, wz - boomPos.z);
            if (d > radius) continue;

            world.setBlock(gx, gy, gz, BlockType.AIR);
            blocksMined++;

            if (b === BlockType.TNT) {
              // Chain-reaction TNT!
              entities.spawnPrimedTnt(new THREE.Vector3(wx, wy, wz), 0.42 + Math.random() * 0.25);
            } else {
              const def = BLOCK_DEFS[b];
              const isValuable =
                b === BlockType.DIAMOND_ORE ||
                b === BlockType.REDSTONE_ORE ||
                b === BlockType.GOLD_ORE ||
                b === BlockType.IRON_ORE ||
                b === BlockType.COAL_ORE ||
                b === BlockType.GOLD_BLOCK;
              if (def.dropResource && (isValuable || Math.random() < 0.35)) {
                entities.spawnDrop(
                  new THREE.Vector3(wx, wy, wz),
                  def.dropResource,
                  def.dropCount ?? 1,
                  def.particleColor,
                  def.scoreValue ?? 15,
                  isValuable,
                );
              }
            }
          }
        }
      }
      world.rebuildDirtyChunks();

      // Knock back nearby mobs
      for (const m of [...entities.mobs]) {
        if (!m.alive) continue;
        const d = m.pos.distanceTo(boomPos);
        if (d < radius + 3.2) {
          const dir = m.pos.clone().sub(boomPos);
          dir.y = 0;
          if (dir.lengthSq() < 0.001) dir.set(1, 0, 0);
          dir.normalize();
          const killed = entities.damageMob(m, 90, dir, 14);
          if (killed && m.hostile) {
            mobsDefeated++;
            score += 250;
          }
        }
      }

      // Blast damage & knockback to player if close
      const playerDist = playerPos.distanceTo(boomPos);
      if (playerDist < radius + 2.2) {
        const pushDir = playerPos.clone().sub(boomPos);
        pushDir.y = 0;
        if (pushDir.lengthSq() > 0.001) pushDir.normalize();
        vy = Math.max(vy, 7.6);
        grounded = false;
        if (isCreeper && playerDist < radius + 1.4) {
          damagePlayer(3, pushDir, 'Creeper blast! Dash away or whack them back!');
        } else if (!isCreeper && playerDist < radius + 0.6) {
          damagePlayer(1, pushDir, 'Whoa — stand back from lit TNT!');
        }
      }
    };

    const damagePlayer = (amount: number, knockDir: THREE.Vector3, msg?: string) => {
      if (hurtCooldown > 0 || gameOver) return;
      hp = Math.max(0, hp - amount);
      hurtCooldown = 1.15;
      regenTimer = 6.0;
      cameraShake = Math.max(cameraShake, 0.45);
      voxelAudio.playMobHurt();
      forwardSpeed = -4.2;
      playerPos.x = THREE.MathUtils.clamp(playerPos.x + knockDir.x * 0.6, -29, 29);
      playerPos.z = THREE.MathUtils.clamp(playerPos.z + knockDir.z * 0.6, -29, 29);
      if (msg) ctx.notify(msg, 'warning', 2200);
      pushHud(true);

      if (hp <= 0) {
        gameOver = true;
        voxelAudio.playGameOver();
        const isNewBest = ctx.saveBestScore(score);
        ctx.setHud({
          result: {
            title: 'Out of Hearts!',
            subtitle: 'A sneaky Overworld mob got the jump on your expedition chair.',
            score,
            scoreLabel: 'Overworld Score',
            isNewBest,
            victory: false,
            stats: [
              { label: 'Blocks Mined', value: blocksMined },
              { label: 'Blocks Placed', value: blocksPlaced },
              { label: 'Diamonds', value: inventory.diamond },
              { label: 'Time', value: formatClock(runTime) },
            ],
            onRestart: () => resetGame(),
          },
        });
      }
    };

    const openChest = (gx: number, gy: number, gz: number) => {
      const chest = world.findChestAt(gx, gy, gz);
      if (!chest) return;
      if (chest.opened) {
        ctx.notify(`${chest.label} is already empty.`, 'info', 1400);
        return;
      }
      chest.opened = true;
      chestsOpened++;
      score += 350;
      voxelAudio.playCraft();

      const origin = new THREE.Vector3(gridToWorldX(gx), gy + 1.15, gridToWorldZ(gz));
      entities.spawnDebrisBurst(origin, 0xffd74a, 24, 5.4, 4.6, 1.0);

      const grantDrop = (res: ResourceKey, qty: number, col: number, rare: boolean) => {
        if (qty <= 0) return;
        entities.spawnDrop(origin, res, qty, col, rare ? 120 : 35, rare);
      };
      grantDrop('diamond', chest.loot.diamond, 0x49f0f7, true);
      grantDrop('redstone', chest.loot.redstone, 0xf23434, true);
      grantDrop('iron', chest.loot.iron, 0xe0c0a2, true);
      grantDrop('gold', chest.loot.gold, 0xffd842, true);
      grantDrop('torch', chest.loot.torch, 0xffbd45, false);
      grantDrop('slime', chest.loot.slime, 0x76e058, false);
      grantDrop('tnt', chest.loot.tnt, 0xe03c2c, false);

      // Restore 2 hearts as a Golden Apple chest treat!
      hp = Math.min(MAX_HP, hp + 4);
      ctx.notify(`Opened ${chest.label}! +350 & Hearts Restored!`, 'success', 3200);
      pushHud(true);
    };

    const ignitePortal = () => {
      if (portalIgnited) return;
      if (!canIgnitePortal()) {
        const needD = Math.max(0, QUEST_DIAMONDS_REQUIRED - inventory.diamond);
        const needR = Math.max(0, QUEST_REDSTONE_REQUIRED - inventory.redstone);
        ctx.notify(
          `Portal needs ${needD > 0 ? `${needD} more Diamond` : ''}${needD > 0 && needR > 0 ? ' & ' : ''}${needR > 0 ? `${needR} more Redstone` : ''}!`,
          'warning',
          2600,
        );
        return;
      }

      portalIgnited = true;
      entities.setPortalIgnited(true);
      voxelAudio.playPortalIgnite();
      voxelAudio.playVictory();
      cameraShake = 0.7;

      const timeBonus = Math.max(300, Math.round(2400 - runTime * 4));
      score += 1500 + timeBonus;
      const isNewBest = ctx.saveBestScore(score);

      const portalPos = new THREE.Vector3(
        gridToWorldX(PORTAL_CENTER_GRID.x),
        PORTAL_CENTER_GRID.y + 2.2,
        gridToWorldZ(PORTAL_CENTER_GRID.z),
      );
      entities.spawnDebrisBurst(portalPos, 0xc36eff, 44, 8.8, 6.4, 1.3);
      entities.spawnDebrisBurst(portalPos, 0x52f2ff, 34, 7.6, 5.8, 1.15);
      entities.spawnDebrisBurst(portalPos, 0xffdf59, 32, 7.2, 6.2, 1.1);

      ctx.notify('THE OBSIDIAN PORTAL AWAKENS! +1,500', 'success', 3800);
      fireworkTimer = 0.3;

      // Let the player enjoy 1.6 seconds of the live portal eruption & fireworks before presenting the milestone card!
      window.setTimeout(() => {
        if (disposed || victoryShown) return;
        victoryShown = true;
        ctx.setHud({
          result: {
            title: 'Overworld Portal Ignited!',
            subtitle:
              'Your wheelchair expedition conquered the voxel frontier and lit the swirling Nether Portal.',
            score,
            scoreLabel: 'Blockcraft Score',
            isNewBest,
            victory: true,
            stats: [
              { label: 'Time', value: formatClock(runTime), accent: true },
              { label: 'Blocks Mined', value: blocksMined },
              { label: 'Blocks Placed', value: blocksPlaced },
              { label: 'Chests Found', value: `${chestsOpened} / ${world.chests.length}` },
              { label: 'Mobs Defeated', value: mobsDefeated },
              { label: 'Time Bonus', value: `+${timeBonus}` },
            ],
            continueLabel: 'Keep Building (Free Play)',
            onContinue: () => {
              freeBuildMode = true;
              ctx.setHud({ result: null });
              ctx.notify('Free Build Mode — mine, craft & build across the Overworld!', 'accent', 3000);
            },
            onRestart: () => resetGame(),
          },
        });
      }, 1650);

      pushHud(true);
    };

    const mineBlockComplete = (hit: VoxelRaycastHit) => {
      const def = BLOCK_DEFS[hit.block];
      if (!def || !Number.isFinite(def.hardness)) return;

      const wx = gridToWorldX(hit.gx);
      const wy = hit.gy + 0.5;
      const wz = gridToWorldZ(hit.gz);

      // Hitting TNT ignites it into a hopping live explosive!
      if (hit.block === BlockType.TNT) {
        world.setBlock(hit.gx, hit.gy, hit.gz, BlockType.AIR);
        world.rebuildDirtyChunks();
        entities.spawnPrimedTnt(new THREE.Vector3(wx, wy, wz), 2.1);
        voxelAudio.playCreeperHiss();
        ctx.notify('TNT Lit! Roll back!', 'warning', 1800);
        return;
      }

      if (pickaxeTier < def.minTier) {
        const neededName = PICKAXE_TIERS[def.minTier]?.name ?? 'stronger Pickaxe';
        ctx.notify(`${def.name} requires ${neededName}! Press C to craft.`, 'warning', 2400);
        voxelAudio.playMineHit('stone');
        return;
      }

      world.setBlock(hit.gx, hit.gy, hit.gz, BlockType.AIR);
      world.rebuildDirtyChunks();
      blocksMined++;
      voxelAudio.playBlockBreak(def.sound);
      entities.spawnDebrisBurst(new THREE.Vector3(wx, wy, wz), def.particleColor, 12, 4.6, 3.2, 0.95);

      const isRare =
        hit.block === BlockType.DIAMOND_ORE ||
        hit.block === BlockType.REDSTONE_ORE ||
        hit.block === BlockType.GOLD_ORE ||
        hit.block === BlockType.IRON_ORE ||
        hit.block === BlockType.GOLD_BLOCK;

      if (def.dropResource) {
        entities.spawnDrop(
          new THREE.Vector3(wx, wy, wz),
          def.dropResource,
          def.dropCount ?? 1,
          def.particleColor,
          def.scoreValue ?? 12,
          isRare,
        );
      } else if (def.scoreValue) {
        score += def.scoreValue;
      }
      pushHud(true);
    };

    const tryInteractOrPlace = (hit: VoxelRaycastHit | null) => {
      // 1. Check proximity/target interactions FIRST (Portal, Chest, Crafting Table, Friendly Mobs)
      const portalDist = Math.hypot(
        playerPos.x - gridToWorldX(PORTAL_CENTER_GRID.x),
        playerPos.z - gridToWorldZ(PORTAL_CENTER_GRID.z),
      );
      if (
        (hit && hit.block === BlockType.PORTAL_FRAME) ||
        (portalDist < 5.0 && canIgnitePortal())
      ) {
        if (!portalIgnited) {
          ignitePortal();
          return;
        }
      }

      if (hit && hit.block === BlockType.CHEST) {
        openChest(hit.gx, hit.gy, hit.gz);
        return;
      }
      // Also allow pressing E right beside an unopened chest
      for (const c of world.chests) {
        if (!c.opened) {
          const d = Math.hypot(playerPos.x - gridToWorldX(c.gx), playerPos.z - gridToWorldZ(c.gz));
          if (d < 3.4 && Math.abs(playerPos.y - c.gy) < 2.2) {
            openChest(c.gx, c.gy, c.gz);
            return;
          }
        }
      }

      if (hit && hit.block === BlockType.CRAFTING_TABLE) {
        craftOpen = !craftOpen;
        ctx.audio.playClick();
        pushHud(true);
        return;
      }

      // 2. Place selected block from Hotbar!
      const slot = HOTBAR_SLOTS[selectedSlot];
      if (!slot || slot.kind !== 'block' || slot.blockType === undefined || !slot.resourceKey) {
        // When holding Pickaxe and pressing E, pet nearby friendly animals or open Craft!
        const pet = entities.petNearbyFriendlyMobs(playerPos);
        if (pet.count > 0) {
          hp = Math.min(MAX_HP, hp + 1);
          voxelAudio.playPickup(false);
          ctx.notify('Happy critters! +½ Heart', 'success', 1500);
          pushHud(true);
        } else {
          ctx.notify('Select a block [2–8] to place, or press C to craft!', 'info', 1800);
        }
        return;
      }

      const qty = inventory[slot.resourceKey] ?? 0;
      if (qty <= 0) {
        ctx.notify(`Out of ${slot.label}! Mine more or press C to craft.`, 'warning', 1800);
        return;
      }
      if (!hit) return;

      const { placeGx, placeGy, placeGz } = hit;
      if (
        placeGx < 1 ||
        placeGx >= WORLD_X - 1 ||
        placeGy < 1 ||
        placeGy >= WORLD_Y - 1 ||
        placeGz < 1 ||
        placeGz >= WORLD_Z - 1
      ) {
        return;
      }
      const existing = world.getBlock(placeGx, placeGy, placeGz);
      if (
        existing !== BlockType.AIR &&
        existing !== BlockType.WATER &&
        existing !== BlockType.FLOWER_RED &&
        existing !== BlockType.FLOWER_YELLOW
      ) {
        return;
      }

      // Prevent suffocating the wheelchair inside a newly placed solid block
      const bDef = BLOCK_DEFS[slot.blockType];
      if (bDef.solid) {
        const bx = gridToWorldX(placeGx);
        const bz = gridToWorldZ(placeGz);
        const overlapXZ =
          Math.abs(playerPos.x - bx) < 0.5 + PLAYER_RADIUS * 0.9 &&
          Math.abs(playerPos.z - bz) < 0.5 + PLAYER_RADIUS * 0.9;
        const overlapY = playerPos.y < placeGy + 0.98 && playerPos.y + PLAYER_HEIGHT > placeGy + 0.05;
        if (overlapXZ && overlapY) {
          return;
        }
      }

      world.setBlock(placeGx, placeGy, placeGz, slot.blockType);
      world.rebuildDirtyChunks();
      inventory[slot.resourceKey]--;
      blocksPlaced++;
      score += 18;
      gear.triggerSwing();
      voxelAudio.playBlockPlace(bDef.sound);
      entities.spawnDebrisBurst(
        new THREE.Vector3(gridToWorldX(placeGx), placeGy + 0.5, gridToWorldZ(placeGz)),
        bDef.particleColor,
        5,
        2.4,
        1.8,
        0.65,
      );
      pushHud(true);
    };

    // =========================================================================
    // Custom Pointer Listeners (Right-Drag Camera Orbit vs Quick Right-Click Place!)
    // =========================================================================
    const onPointerMove = () => {
      pointerActive = true;
      lastPointerActivityTime = performance.now();
    };
    const onPointerDown = (e: PointerEvent) => {
      pointerActive = true;
      lastPointerActivityTime = performance.now();
      if (e.button === 2) {
        rightDown = true;
        rightDragDist = 0;
        rightStartX = e.clientX;
        rightStartY = e.clientY;
      }
    };
    const onWindowPointerMove = (e: PointerEvent) => {
      if (!rightDown) return;
      const dx = e.clientX - rightStartX;
      const dy = e.clientY - rightStartY;
      rightDragDist = Math.max(rightDragDist, Math.hypot(dx, dy));
      if (rightDragDist > 6) {
        camYawOffset = THREE.MathUtils.clamp(camYawOffset - e.movementX * 0.006, -Math.PI, Math.PI);
        camPitch = THREE.MathUtils.clamp(camPitch + e.movementY * 0.005, 0.14, 0.92);
      }
    };
    let queuedRightTap = false;
    const onWindowPointerUp = (e: PointerEvent) => {
      if (e.button === 2 && rightDown) {
        if (rightDragDist <= 6) {
          queuedRightTap = true;
        }
        rightDown = false;
      }
    };
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    const onWheel = (e: WheelEvent) => {
      camDist = THREE.MathUtils.clamp(camDist + e.deltaY * 0.0045, 5.2, 14.5);
    };

    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('contextmenu', onContextMenu);
    canvas.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('pointermove', onWindowPointerMove);
    window.addEventListener('pointerup', onWindowPointerUp);

    // =========================================================================
    // Minecraft Bottom Hotbar UI + Atelier Top HUD Sync
    // =========================================================================
    let currentPrompt = '';
    const ui = createVoxelUi(ctx.container, textures, {
      onSelectSlot: (idx) => {
        selectedSlot = idx;
        ctx.audio.playClick();
        pushHud(true);
      },
      onToggleCraft: () => {
        craftOpen = !craftOpen;
        ctx.audio.playClick();
        pushHud(true);
      },
      onCraftRecipe: (recipeId) => {
        executeCraft(recipeId);
      },
      onCycleTime: () => {
        cycleTimeOfDay();
        pushHud(true);
      },
    });

    const pushHud = (force = false) => {
      if (!force && hudTimer < 0.1) return;
      hudTimer = 0;

      const tInfo = getTimeLabels(timeOfDay);
      let statusText = '';
      if (portalIgnited) {
        statusText = freeBuildMode
          ? 'Free Build Mode · Explore, mine, craft & build across your Overworld!'
          : 'The Obsidian Portal is Lit! Welcome to the Overworld Legend!';
      } else if (canIgnitePortal()) {
        statusText = 'Portal Ready! Roll to the Obsidian Portal Altar & press E to Ignite!';
      } else if (pickaxeTier === 0) {
        statusText =
          inventory.wood >= 3 && inventory.iron >= 3
            ? 'Ready! Press C to forge your Iron Pickaxe!'
            : `Mine Wood (${inventory.wood}/3) & Iron Ore (${inventory.iron}/3) near the East Mine · Press C to Craft`;
      } else {
        statusText = `Mine Diamonds (${inventory.diamond}/${QUEST_DIAMONDS_REQUIRED}) & Redstone (${inventory.redstone}/${QUEST_REDSTONE_REQUIRED}) in the Cavern, Ruins & Sky Island`;
      }

      const meters: HudMeter[] = [
        { label: 'Dash', value: boostEnergy, color: pickaxeTier === 2 ? '#42e8f5' : '#e64236' },
      ];
      if (!portalIgnited) {
        const questProg =
          (Math.min(inventory.diamond, QUEST_DIAMONDS_REQUIRED) +
            Math.min(inventory.redstone, QUEST_REDSTONE_REQUIRED)) /
          (QUEST_DIAMONDS_REQUIRED + QUEST_REDSTONE_REQUIRED);
        meters.push({ label: 'Portal', value: questProg, color: '#b45eff' });
      }

      ctx.setHud({
        stats: [
          { label: 'Diamonds', value: `${inventory.diamond}/${QUEST_DIAMONDS_REQUIRED}`, accent: true },
          { label: 'Redstone', value: `${inventory.redstone}/${QUEST_REDSTONE_REQUIRED}` },
          { label: 'Score', value: score },
          { label: 'Time', value: formatClock(runTime) },
        ],
        meters,
        statusText,
        promptText: '', // Rendered cleanly right above the Minecraft Hotbar so there's zero overlap!
      });

      ui.update({
        selectedSlot,
        pickaxeTier,
        hp,
        maxHp: MAX_HP,
        inventory,
        portalIgnited,
        promptText: currentPrompt,
        timeLabel: tInfo.label,
        timeIcon: tInfo.icon,
        craftOpen,
      });
    };

    const resetGame = () => {
      world.reset();
      entities.reset(world);
      inventory = createStartingInventory();
      pickaxeTier = 0;
      gear.setPickaxeTier(0);
      selectedSlot = 0;
      hp = MAX_HP;
      score = 0;
      blocksMined = 0;
      blocksPlaced = 0;
      mobsDefeated = 0;
      chestsOpened = 0;
      runTime = 0;
      timeOfDay = 0.23;
      portalIgnited = false;
      victoryShown = false;
      freeBuildMode = false;
      gameOver = false;
      craftOpen = false;
      paused = false;

      playerPos.set(gridToWorldX(SPAWN_GRID.x), SPAWN_GRID.y, gridToWorldZ(SPAWN_GRID.z));
      playerYaw = 0;
      forwardSpeed = 0;
      turnRate = 0;
      vy = 0;
      grounded = true;
      boostEnergy = 1.0;
      hurtCooldown = 0;
      camYawOffset = 0;
      camPitch = 0.36;
      camDist = 8.4;
      miningKey = '';
      miningProgress = 0;
      currentPrompt = '';

      camPos.set(playerPos.x, playerPos.y + 4.4, playerPos.z + 8.2);
      camLook.set(playerPos.x, playerPos.y + 1.4, playerPos.z - 2.0);
      ctx.setHud({ paused: false, result: null });
      pushHud(true);
    };

    ctx.setRestartHandler?.(() => resetGame());
    pushHud(true);

    // =========================================================================
    // Main Frame Loop
    // =========================================================================
    host.start((dt, elapsed) => {
      if (disposed) return;
      input.update(dt);
      hudTimer += dt;

      // Hotbar keys 1-8
      for (let k = 1; k <= 8; k++) {
        if (input.wasPressed(String(k))) {
          selectedSlot = k - 1;
          ctx.audio.playClick();
          pushHud(true);
        }
      }
      if (input.wasPressed('c')) {
        // Smart craft: if a pickaxe upgrade is ready and drawer is closed, open drawer AND notify, or toggle drawer!
        const nextUpgrade = CRAFT_RECIPES.find(
          (r) => r.upgradesPickaxeTo !== undefined && canCraftRecipe(r, inventory, pickaxeTier),
        );
        if (!craftOpen && nextUpgrade) {
          executeCraft(nextUpgrade.id);
        } else {
          craftOpen = !craftOpen;
          ctx.audio.playClick();
          pushHud(true);
        }
      }
      if (input.wasPressed('t')) {
        cycleTimeOfDay();
        pushHud(true);
      }

      // Advance Day/Night cycle smoothly (~180s full Overworld cycle)
      if (!gameOver) {
        runTime += dt;
        timeOfDay = (timeOfDay + dt / 180) % 1;
      }

      if (hurtCooldown > 0) hurtCooldown = Math.max(0, hurtCooldown - dt);
      if (attackCooldown > 0) attackCooldown = Math.max(0, attackCooldown - dt);
      if (cameraShake > 0) cameraShake = Math.max(0, cameraShake - dt * 1.8);

      // Gentle Minecraft-style natural heart regeneration when out of danger
      if (!gameOver && hp < MAX_HP) {
        regenTimer -= dt;
        if (regenTimer <= 0) {
          hp = Math.min(MAX_HP, hp + 1);
          regenTimer = 7.5;
          pushHud(true);
        }
      }

      // Celebratory fireworks while portal is ignited!
      if (portalIgnited && fireworkTimer > 0) {
        fireworkTimer -= dt;
        if (fireworkTimer <= 0) {
          fireworkTimer = freeBuildMode ? 0 : 1.4;
          const fx = gridToWorldX(PORTAL_CENTER_GRID.x) + (Math.random() - 0.5) * 6;
          const fz = gridToWorldZ(PORTAL_CENTER_GRID.z) + (Math.random() - 0.5) * 4;
          const cols = [0xffdf59, 0x4df4ff, 0xc966ff, 0x76e85d, 0xff6b81];
          entities.spawnDebrisBurst(
            new THREE.Vector3(fx, PORTAL_CENTER_GRID.y + 4.8 + Math.random() * 2, fz),
            cols[Math.floor(Math.random() * cols.length)],
            24,
            7.2,
            3.5,
            1.15,
          );
        }
      }

      // --- 1. Wheelchair Movement & Voxel Physics ---
      const controlsActive = !gameOver;
      const rawFwd = controlsActive ? input.forward : 0;
      const rawTurn = controlsActive ? input.turn : 0;
      const wantsBoost = controlsActive && input.boost && Math.abs(rawFwd) > 0.1 && boostEnergy > 0.08;

      if (wantsBoost) {
        boostEnergy = Math.max(0, boostEnergy - dt * 0.42);
      } else {
        boostEnergy = Math.min(1, boostEnergy + dt * 0.28);
      }
      if (controlsActive && input.wasPressed('shift') && boostEnergy > 0.15) {
        voxelAudio.playBoost();
      }

      // Optional Q / [ / ] camera glance
      const camSpinKey =
        (input.isDown('q') || input.isDown('BracketLeft') ? 1 : 0) -
        (input.isDown('BracketRight') ? 1 : 0);
      if (camSpinKey !== 0) {
        camYawOffset = THREE.MathUtils.clamp(camYawOffset + camSpinKey * dt * 1.8, -Math.PI, Math.PI);
      } else if (!rightDown && (Math.abs(rawFwd) > 0.25 || Math.abs(rawTurn) > 0.25)) {
        camYawOffset *= Math.exp(-dt * 1.6);
      }

      const gxNow = Math.max(0, Math.min(WORLD_X - 1, Math.floor(playerPos.x + HALF_X)));
      const gzNow = Math.max(0, Math.min(WORLD_Z - 1, Math.floor(playerPos.z + HALF_Z)));
      const inWater =
        world.isWater(gxNow, Math.floor(playerPos.y + 0.35), gzNow) ||
        world.isWater(gxNow, Math.floor(playerPos.y), gzNow);

      if (inWater && !wasInWater) {
        voxelAudio.playSplash();
        entities.spawnDebrisBurst(
          new THREE.Vector3(playerPos.x, WATER_LEVEL + 0.8, playerPos.z),
          0x63c8ff,
          12,
          3.4,
          3.2,
          0.8,
        );
      }
      wasInWater = inWater;

      const waterMul = inWater ? 0.72 : 1.0;
      const maxFwd = (wantsBoost ? 11.4 : 7.2) * waterMul;
      const maxRev = 4.4 * waterMul;
      const targetSpd = rawFwd >= 0 ? rawFwd * maxFwd : rawFwd * maxRev;
      const accel = Math.abs(targetSpd) > Math.abs(forwardSpeed) ? 9.0 : 12.0;
      forwardSpeed += (targetSpd - forwardSpeed) * (1 - Math.exp(-accel * dt));
      if (Math.abs(forwardSpeed) < 0.02 && Math.abs(rawFwd) < 0.02) forwardSpeed = 0;

      const turnDir = forwardSpeed < -0.5 ? -1 : 1;
      const targetTurn = rawTurn * turnDir * (wantsBoost ? 2.15 : 2.65);
      turnRate += (targetTurn - turnRate) * (1 - Math.exp(-13 * dt));
      playerYaw += turnRate * dt;

      tmpFwd.set(-Math.sin(playerYaw), 0, -Math.cos(playerYaw));
      const moveDx = tmpFwd.x * forwardSpeed * dt;
      const moveDz = tmpFwd.z * forwardSpeed * dt;

      // Smooth axis-separated voxel collision WITH wheelchair-friendly 1-block auto-step climbing!
      const tryMoveAxis = (dx: number, dz: number) => {
        const nx = playerPos.x + dx;
        const nz = playerPos.z + dz;
        if (!collidesAt(nx, playerPos.y, nz)) {
          playerPos.x = nx;
          playerPos.z = nz;
          return;
        }
        // Check automatic smooth 1-block step up!
        const stepY = Math.floor(playerPos.y) + 1.0;
        if (
          (grounded || vy > -2.5) &&
          stepY - playerPos.y <= 1.06 &&
          !collidesAt(nx, stepY, nz) &&
          !collidesAt(playerPos.x, stepY, playerPos.z)
        ) {
          playerPos.x = nx;
          playerPos.z = nz;
          playerPos.y = stepY;
          vy = Math.max(vy, 0);
          groundBumpImpulse = 0.22;
        } else {
          // Gentle slide stop
          if (dx !== 0 && dz === 0) forwardSpeed *= 0.65;
        }
      };

      tryMoveAxis(moveDx, 0);
      tryMoveAxis(0, moveDz);

      // Jump buffering & coyote time for ultra-responsive Minecraft platforming!
      if (grounded) coyoteTimer = 0.13;
      else coyoteTimer = Math.max(0, coyoteTimer - dt);

      if (controlsActive && input.wasPressed('space')) {
        jumpBufferTimer = 0.14;
      } else {
        jumpBufferTimer = Math.max(0, jumpBufferTimer - dt);
      }

      if (jumpBufferTimer > 0 && (coyoteTimer > 0 || inWater)) {
        vy = inWater ? 8.2 : 10.7; // Easily clears 2+ block ledges!
        grounded = false;
        coyoteTimer = 0;
        jumpBufferTimer = 0;
        voxelAudio.playJump();
        groundBumpImpulse = -0.25;
      }

      // Gravity + gentle water buoyancy
      if (inWater && !grounded) {
        vy -= 9.5 * dt;
        if (playerPos.y < WATER_LEVEL - 0.15) {
          vy = Math.max(vy, 3.2);
        }
      } else {
        vy -= 23.5 * dt;
      }

      const prevY = playerPos.y;
      playerPos.y += vy * dt;

      // Ceiling collision
      if (vy > 0 && collidesAt(playerPos.x, playerPos.y, playerPos.z)) {
        playerPos.y = prevY;
        vy = 0;
      }

      // Floor collision & Slime Block Super-Bounce!
      const floor = getSupportFloor(playerPos.x, playerPos.y, playerPos.z);
      if (floor.y >= 0 && playerPos.y <= floor.y && vy <= 0) {
        const impactSpeed = -vy;
        playerPos.y = floor.y;
        if (floor.block === BlockType.SLIME && (impactSpeed > 2.2 || input.isDown('space'))) {
          vy = 15.6; // Launches ~5.2 blocks high — straight onto ruins & floating sky-island!
          grounded = false;
          voxelAudio.playSlimeBounce();
          entities.spawnDebrisBurst(
            new THREE.Vector3(playerPos.x, playerPos.y + 0.1, playerPos.z),
            0x7ae85c,
            14,
            4.8,
            3.5,
            0.9,
          );
          if (!slimeHintShown) {
            slimeHintShown = true;
            ctx.notify('BOING! Slime Bounce Launch!', 'success', 2000);
          }
        } else {
          if (!grounded && impactSpeed > 4.5) {
            groundBumpImpulse = -Math.min(0.55, impactSpeed * 0.045);
          }
          vy = 0;
          grounded = true;
        }
      } else {
        grounded = false;
      }

      // Keep figurine safely inside world borders
      playerPos.x = THREE.MathUtils.clamp(playerPos.x, -HALF_X + 1.6, HALF_X - 1.6);
      playerPos.z = THREE.MathUtils.clamp(playerPos.z, -HALF_Z + 1.6, HALF_Z - 1.6);
      if (playerPos.y < 1) {
        playerPos.y = world.getSurfaceY(playerPos.x, playerPos.z, 22);
        vy = 0;
        grounded = true;
      }

      // Redstone Turbo Dash ramming into Creepers/Slimes knocks them flying!
      if (wantsBoost && Math.abs(forwardSpeed) > 7.5 && attackCooldown <= 0) {
        const ram = entities.hitMobInCone(
          playerPos,
          tmpFwd,
          2.1,
          PICKAXE_TIERS[pickaxeTier].damage * 0.75,
          14.5,
        );
        if (ram.hit) {
          attackCooldown = 0.4;
          voxelAudio.playMobHurt();
          cameraShake = Math.max(cameraShake, 0.25);
          if (ram.killed) {
            mobsDefeated++;
            score += 250;
            ctx.notify('Redstone Dash KO! +250', 'success', 1800);
            pushHud(true);
          }
        }
      }

      // --- 2. Update 3D Wheelchair Figurine Rig & Camera ---
      rig.root.position.copy(playerPos);
      rig.root.rotation.y = playerYaw;
      rig.update(dt, {
        speed: forwardSpeed,
        turnRate,
        boost: wantsBoost,
        airborne: !grounded,
        groundBump: groundBumpImpulse,
      });
      groundBumpImpulse = 0;

      // Smooth 3rd-person chase camera with gentle terrain elevation tracking & explosion shake
      const totalCamYaw = playerYaw + camYawOffset;
      const cosP = Math.cos(camPitch);
      const sinP = Math.sin(camPitch);
      tmpDesiredLook.set(
        playerPos.x + tmpFwd.x * 1.4,
        playerPos.y + 1.45,
        playerPos.z + tmpFwd.z * 1.4,
      );
      tmpDesiredCam.set(
        playerPos.x + Math.sin(totalCamYaw) * cosP * camDist,
        playerPos.y + 1.55 + sinP * camDist,
        playerPos.z + Math.cos(totalCamYaw) * cosP * camDist,
      );

      // Gently lift camera if solid blocks are directly behind it (e.g. inside mine cavern)
      const camGx = Math.max(0, Math.min(WORLD_X - 1, Math.floor(tmpDesiredCam.x + HALF_X)));
      const camGz = Math.max(0, Math.min(WORLD_Z - 1, Math.floor(tmpDesiredCam.z + HALF_Z)));
      const camGy = Math.max(1, Math.min(WORLD_Y - 1, Math.floor(tmpDesiredCam.y)));
      if (world.isSolid(camGx, camGy, camGz)) {
        // Pull camera closer inside the cavern tunnel so walls never obscure the 3D figurine!
        const innerDist = Math.min(camDist, 4.3);
        tmpDesiredCam.set(
          playerPos.x + Math.sin(totalCamYaw) * Math.cos(0.24) * innerDist,
          playerPos.y + 2.15,
          playerPos.z + Math.cos(totalCamYaw) * Math.cos(0.24) * innerDist,
        );
      }

      const camDamp = 1 - Math.exp(-9.5 * dt);
      camPos.lerp(tmpDesiredCam, camDamp);
      camLook.lerp(tmpDesiredLook, 1 - Math.exp(-12 * dt));

      const shakeX = cameraShake > 0 ? (Math.random() - 0.5) * cameraShake * 0.45 : 0;
      const shakeY = cameraShake > 0 ? (Math.random() - 0.5) * cameraShake * 0.45 : 0;
      camera.position.set(camPos.x + shakeX, camPos.y + shakeY, camPos.z);
      camera.lookAt(camLook);

      // --- 3. Smart Block Targeting (Mouse DDA Raycast + Front Keyboard Fallback) ---
      let targetHit: VoxelRaycastHit | null = null;
      const pointerFresh = pointerActive && performance.now() - lastPointerActivityTime < 2200;
      const preferMouse = pointerFresh || input.pointer.down || rightDown;
      if (preferMouse && !craftOpen) {
        tmpNdc.set(input.pointer.ndcX, input.pointer.ndcY);
        raycaster.setFromCamera(tmpNdc, camera);
        const rawHit = world.raycast(raycaster.ray.origin, raycaster.ray.direction, 24);
        if (rawHit) {
          const hitDistToPlayer = Math.hypot(
            gridToWorldX(rawHit.gx) - playerPos.x,
            rawHit.gy + 0.5 - (playerPos.y + 1.0),
            gridToWorldZ(rawHit.gz) - playerPos.z,
          );
          if (hitDistToPlayer <= 8.5) {
            targetHit = rawHit;
          }
        }
      }
      if (!targetHit && !craftOpen) {
        // Zero-mouse friendly fallback: first check upright blocks/trees/TNT right ahead,
        // then angle down to hit the ground ~2.2 blocks directly in front of the wheelchair!
        tmpProbeOrigin.set(playerPos.x, playerPos.y + 0.9, playerPos.z);
        tmpProbeDir.set(tmpFwd.x, -0.1, tmpFwd.z).normalize();
        targetHit = world.raycast(tmpProbeOrigin, tmpProbeDir, 4.2);
        if (!targetHit) {
          tmpProbeOrigin.set(playerPos.x, playerPos.y + 1.15, playerPos.z);
          tmpProbeDir.set(tmpFwd.x, -0.52, tmpFwd.z).normalize();
          targetHit = world.raycast(tmpProbeOrigin, tmpProbeDir, 4.8);
        }
      }

      // --- 4. Mining, Combat & Block Placement ---
      const wantsMine = controlsActive && !craftOpen && (input.pointer.down || input.isDown('f'));
      const pressedMine = controlsActive && !craftOpen && (input.consumeClick() || input.wasPressed('f'));

      // Instant authentic Minecraft TNT ignition on single tap!
      if (pressedMine && targetHit && targetHit.block === BlockType.TNT) {
        gear.triggerSwing();
        mineBlockComplete(targetHit);
        miningProgress = 0;
        miningKey = '';
      }

      if (pressedMine && attackCooldown <= 0) {
        const tierInfo = PICKAXE_TIERS[pickaxeTier];
        const hitMob = entities.hitMobInCone(
          playerPos,
          tmpFwd,
          4.1,
          tierInfo.damage,
          tierInfo.knockback,
        );
        if (hitMob.hit) {
          attackCooldown = 0.34;
          gear.triggerSwing();
          voxelAudio.playMobHurt();
          if (hitMob.killed) {
            mobsDefeated++;
            score += hitMob.mob?.kind === 'creeper' ? 250 : 180;
            ctx.notify(
              hitMob.mob?.kind === 'creeper'
                ? 'Creeper Vanquished! Dropped TNT! +250'
                : 'Slime Vanquished! Dropped Slime Pads! +180',
              'success',
              2100,
            );
            pushHud(true);
          }
        }
      }

      let isMiningActive = false;
      if (wantsMine && targetHit) {
        const bDef = BLOCK_DEFS[targetHit.block];
        if (bDef && Number.isFinite(bDef.hardness)) {
          isMiningActive = true;
          const k = `${targetHit.gx},${targetHit.gy},${targetHit.gz}`;
          if (k !== miningKey) {
            miningKey = k;
            miningProgress = 0;
            miningHitSfxTimer = 0;
          }
          const mineSpeed = PICKAXE_TIERS[pickaxeTier].mineSpeed;
          const hardness = Math.max(0.12, bDef.hardness);
          miningProgress += (dt * mineSpeed) / hardness;

          miningHitSfxTimer -= dt;
          if (miningHitSfxTimer <= 0) {
            miningHitSfxTimer = 0.22;
            voxelAudio.playMineHit(bDef.sound);
            entities.spawnDebrisBurst(
              new THREE.Vector3(
                gridToWorldX(targetHit.gx) + targetHit.nx * 0.52,
                targetHit.gy + 0.5 + targetHit.ny * 0.52,
                gridToWorldZ(targetHit.gz) + targetHit.nz * 0.52,
              ),
              bDef.particleColor,
              3,
              2.6,
              2.2,
              0.55,
            );
          }

          if (miningProgress >= 1.0) {
            mineBlockComplete(targetHit);
            miningProgress = 0;
            miningKey = '';
          }
        } else {
          miningProgress = 0;
          miningKey = '';
        }
      } else {
        miningProgress = 0;
        miningKey = '';
      }

      if (controlsActive && (queuedRightTap || input.wasPressed('e'))) {
        queuedRightTap = false;
        tryInteractOrPlace(targetHit);
      } else {
        queuedRightTap = false;
      }

      // Update 3D Selection Wireframe & Contextual Prompt
      const slot = HOTBAR_SLOTS[selectedSlot];
      const holdingBlock = slot?.kind === 'block' && slot.resourceKey && (inventory[slot.resourceKey] ?? 0) > 0;
      if (targetHit && !craftOpen) {
        const placePreview = holdingBlock
          ? { gx: targetHit.placeGx, gy: targetHit.placeGy, gz: targetHit.placeGz }
          : null;
        gear.setTargetBlock(targetHit.gx, targetHit.gy, targetHit.gz, miningProgress, placePreview);
      } else {
        gear.clearTargetBlock();
      }

      // Contextual prompt pill above hotbar
      const portalDist = Math.hypot(
        playerPos.x - gridToWorldX(PORTAL_CENTER_GRID.x),
        playerPos.z - gridToWorldZ(PORTAL_CENTER_GRID.z),
      );
      const nearUnopenedChest = world.chests.find(
        (c) =>
          !c.opened &&
          Math.hypot(playerPos.x - gridToWorldX(c.gx), playerPos.z - gridToWorldZ(c.gz)) < 3.4,
      );
      if (canIgnitePortal() && portalDist < 5.5) {
        currentPrompt = 'Press E or Right-Click · Ignite the Obsidian Portal!';
      } else if (nearUnopenedChest) {
        currentPrompt = `Press E or Right-Click · Open ${nearUnopenedChest.label}`;
      } else if (targetHit) {
        const bDef = BLOCK_DEFS[targetHit.block];
        if (targetHit.block === BlockType.CRAFTING_TABLE) {
          currentPrompt = 'Crafting Table · Press E or C to Open Crafting Bench';
        } else if (targetHit.block === BlockType.CHEST) {
          currentPrompt = 'Treasure Chest · Press E or Right-Click to Open';
        } else if (targetHit.block === BlockType.PORTAL_FRAME) {
          currentPrompt = portalIgnited
            ? 'Awakened Obsidian Portal'
            : `Obsidian Portal · Gather ${QUEST_DIAMONDS_REQUIRED} Diamonds & ${QUEST_REDSTONE_REQUIRED} Redstone`;
        } else if (targetHit.block === BlockType.TNT) {
          currentPrompt = 'TNT · Left-Click or F to Ignite!';
        } else if (Number.isFinite(bDef.hardness)) {
          const lockNote =
            pickaxeTier < bDef.minTier
              ? ` (Needs ${PICKAXE_TIERS[bDef.minTier].name})`
              : ' · Hold L-Click / F to Mine';
          currentPrompt = `${bDef.name}${lockNote}${holdingBlock ? ` · R-Click / E: Place ${slot.label}` : ''}`;
        } else {
          currentPrompt = holdingBlock ? `R-Click / E · Place ${slot.label}` : '';
        }
      } else {
        currentPrompt = '';
      }

      // --- 5. Update World, Sky, Mobs, Pickups, Chair Gear & Audio ---
      const inCave = playerPos.x > 12 && playerPos.z < -8 && playerPos.y < 11.5;
      const { nightFactor } = entities.update(dt, elapsed, timeOfDay, playerPos, world, {
        onPickup(item) {
          inventory[item.resource] = (inventory[item.resource] ?? 0) + item.count;
          score += item.scoreValue;
          voxelAudio.playPickup(item.isRare);
          if (item.resource === 'diamond') {
            ctx.notify(
              `+1 Diamond! (${inventory.diamond}/${QUEST_DIAMONDS_REQUIRED})`,
              'accent',
              1900,
            );
          } else if (item.resource === 'redstone') {
            ctx.notify(
              `+1 Redstone! (${inventory.redstone}/${QUEST_REDSTONE_REQUIRED})`,
              'accent',
              1700,
            );
          }
          pushHud(true);
        },
        onExplosion(pos, radius, isCreeper) {
          triggerExplosion(pos, radius, isCreeper);
        },
        onCreeperHiss() {
          voxelAudio.playCreeperHiss();
          ctx.notify('Tsssss... Creeper! Whack [L-Click/F] or Dash [Shift]!', 'warning', 1700);
        },
        onSlimeBounce() {
          voxelAudio.playSlimeBounce();
        },
        onAnimalChirp(kind) {
          voxelAudio.playAnimalChirp(kind);
        },
        onPlayerMobBump(dmg, knockDir) {
          damagePlayer(dmg, knockDir);
        },
      });

      const upgradeReady = CRAFT_RECIPES.some(
        (r) => r.upgradesPickaxeTo !== undefined && canCraftRecipe(r, inventory, pickaxeTier),
      );
      entities.setCraftingHighlight(upgradeReady);

      world.update(dt, elapsed, playerPos, nightFactor);
      gear.update(dt, elapsed, {
        speed: forwardSpeed,
        boost: wantsBoost,
        mining: isMiningActive,
        nightFactor,
        inCave,
      });

      const speedNorm = Math.min(1.3, Math.abs(forwardSpeed) / 9.5);
      voxelAudio.update(dt, speedNorm, wantsBoost, inWater);

      pushHud(false);
      input.endFrame();
    });

    return {
      setPaused(nextPaused: boolean) {
        paused = nextPaused;
        host.setPaused(paused);
        voxelAudio.setPaused(paused);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        canvas.removeEventListener('pointermove', onPointerMove);
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('contextmenu', onContextMenu);
        canvas.removeEventListener('wheel', onWheel);
        window.removeEventListener('pointermove', onWindowPointerMove);
        window.removeEventListener('pointerup', onWindowPointerUp);

        ctx.setRestartHandler?.(null);
        voxelAudio.dispose();
        ui.dispose();
        input.dispose();
        gear.dispose();
        rig.dispose();
        entities.dispose();
        world.dispose();
        textures.dispose();
        host.dispose();
      },
    };
  },
};

export default BlockcraftOverworldGame;
