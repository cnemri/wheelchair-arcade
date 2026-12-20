import * as THREE from 'three';
import { BLOCK_DEFS, BlockType, TILE } from './constants';

export const ATLAS_COLS = 8;
export const ATLAS_ROWS = 6;
export const TILE_PX = 16;

export interface VoxelTexturePack {
  atlasMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  waterMap: THREE.CanvasTexture;
  crackMaps: THREE.CanvasTexture[];
  creeperFaceMap: THREE.CanvasTexture;
  creeperBodyMap: THREE.CanvasTexture;
  sheepFaceMap: THREE.CanvasTexture;
  sheepWoolMap: THREE.CanvasTexture;
  pigFaceMap: THREE.CanvasTexture;
  chickenFaceMap: THREE.CanvasTexture;
  slimeFaceMap: THREE.CanvasTexture;
  sunMap: THREE.CanvasTexture;
  moonMap: THREE.CanvasTexture;
  /** Pre-rendered isometric block & tool icons for the hotbar */
  hotbarBlockIcons: Partial<Record<BlockType, string>>;
  pickaxeIcons: [string, string, string];
  dispose: () => void;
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

function tileOrigin(tileIndex: number): [number, number] {
  const col = tileIndex % ATLAS_COLS;
  const row = Math.floor(tileIndex / ATLAS_COLS);
  return [col * TILE_PX, row * TILE_PX];
}

function px(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  x: number,
  y: number,
  color: string,
  w = 1,
  h = 1,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(ox + x, oy + y, w, h);
}

function fillNoiseTile(
  ctx: CanvasRenderingContext2D,
  tileIndex: number,
  palette: readonly string[],
  seed: number,
): void {
  const [ox, oy] = tileOrigin(tileIndex);
  const rand = makeSeededRand(seed);
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      const idx = Math.floor(rand() * palette.length);
      px(ctx, ox, oy, x, y, palette[idx]);
    }
  }
}

function paintOreTile(
  ctx: CanvasRenderingContext2D,
  emCtx: CanvasRenderingContext2D,
  tileIndex: number,
  orePalette: readonly string[],
  emissiveColor: string | null,
  seed: number,
): void {
  // Base stone texture
  const [ox, oy] = tileOrigin(tileIndex);
  const rand = makeSeededRand(seed);
  const stonePal = ['#7d8289', '#757a80', '#868b92', '#6d7278', '#8e939a'];
  for (let y = 0; y < TILE_PX; y++) {
    for (let x = 0; x < TILE_PX; x++) {
      const streak = (y % 4 === 1 && rand() > 0.55) ? '#666b72' : stonePal[Math.floor(rand() * stonePal.length)];
      px(ctx, ox, oy, x, y, streak);
    }
  }
  // Distinct pixel ore clusters (hand-composed centers so every ore looks unmistakably like Minecraft!)
  const clusters: Array<[number, number]> = [
    [3, 3],
    [10, 4],
    [6, 9],
    [12, 11],
    [3, 12],
  ];
  for (const [cx, cy] of clusters) {
    const offsets: Array<[number, number]> = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
      [rand() > 0.5 ? -1 : 2, rand() > 0.5 ? 0 : 1],
    ];
    for (let i = 0; i < offsets.length; i++) {
      const nx = cx + offsets[i][0];
      const ny = cy + offsets[i][1];
      if (nx < 1 || nx >= 15 || ny < 1 || ny >= 15) continue;
      const col = orePalette[i % orePalette.length];
      px(ctx, ox, oy, nx, ny, col);
      if (emissiveColor && i < 3) {
        px(emCtx, ox, oy, nx, ny, emissiveColor);
      }
    }
  }
}

function paintAtlas(
  ctx: CanvasRenderingContext2D,
  emCtx: CanvasRenderingContext2D,
): void {
  // Clear emissive atlas to solid black
  emCtx.fillStyle = '#000000';
  emCtx.fillRect(0, 0, ATLAS_COLS * TILE_PX, ATLAS_ROWS * TILE_PX);

  // 0: GRASS_TOP — lush vibrant sunlit meadow grass
  fillNoiseTile(
    ctx,
    TILE.GRASS_TOP,
    ['#5ca839', '#67b542', '#529c32', '#70bf49', '#60ae3d', '#4d922d'],
    101,
  );

  // 1: GRASS_SIDE — warm dirt with iconic jagged dripping emerald grass lip
  {
    const [ox, oy] = tileOrigin(TILE.GRASS_SIDE);
    const rand = makeSeededRand(102);
    const dirtPal = ['#876042', '#7a5539', '#946b4b', '#6d4a30', '#805a3d'];
    const grassPal = ['#5ca839', '#69b844', '#509a30', '#74c24d'];
    const dropDepth = [4, 5, 3, 4, 6, 4, 3, 5, 5, 4, 3, 5, 6, 4, 3, 4];
    for (let x = 0; x < 16; x++) {
      const d = dropDepth[x];
      for (let y = 0; y < 16; y++) {
        if (y < d) {
          px(ctx, ox, oy, x, y, grassPal[Math.floor(rand() * grassPal.length)]);
        } else if (y === d) {
          // subtle contact shadow right under grass overhang
          px(ctx, ox, oy, x, y, '#5e4028');
        } else {
          const isPebble = rand() > 0.91;
          px(ctx, ox, oy, x, y, isPebble ? '#9b968e' : dirtPal[Math.floor(rand() * dirtPal.length)]);
        }
      }
    }
  }

  // 2: DIRT
  {
    const [ox, oy] = tileOrigin(TILE.DIRT);
    const rand = makeSeededRand(103);
    const dirtPal = ['#876042', '#7a5539', '#946b4b', '#6d4a30', '#815b3e'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const isPebble = rand() > 0.93;
        px(ctx, ox, oy, x, y, isPebble ? '#9e978e' : dirtPal[Math.floor(rand() * dirtPal.length)]);
      }
    }
  }

  // 3: STONE — layered horizontal strata with subtle fractures
  {
    const [ox, oy] = tileOrigin(TILE.STONE);
    const rand = makeSeededRand(104);
    const pal = ['#7f848c', '#767b82', '#8a8f96', '#6e737a', '#9398a0'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const crack = ((y === 4 || y === 11) && x > 2 && x < 12 && rand() > 0.45);
        px(ctx, ox, oy, x, y, crack ? '#60656d' : pal[Math.floor(rand() * pal.length)]);
      }
    }
  }

  // 4 & 5: COBBLESTONE & MOSSY_COBBLE
  for (const mossy of [false, true]) {
    const tileIdx = mossy ? TILE.MOSSY_COBBLE : TILE.COBBLESTONE;
    const [ox, oy] = tileOrigin(tileIdx);
    const rand = makeSeededRand(mossy ? 106 : 105);
    // Dark mortar base
    px(ctx, ox, oy, 0, 0, '#4f5359', 16, 16);
    const stones: Array<[number, number, number, number]> = [
      [1, 1, 6, 4],
      [8, 1, 7, 4],
      [0, 6, 4, 4],
      [5, 6, 6, 4],
      [12, 6, 4, 4],
      [1, 11, 7, 4],
      [9, 11, 6, 4],
    ];
    for (const [sx, sy, sw, sh] of stones) {
      for (let dy = 0; dy < sh; dy++) {
        for (let dx = 0; dx < sw; dx++) {
          const isTop = dy === 0;
          const isBot = dy === sh - 1;
          let col = isTop ? '#999ea6' : isBot ? '#656a71' : rand() > 0.5 ? '#82878f' : '#767b82';
          if (mossy && rand() > 0.63) {
            col = rand() > 0.45 ? '#4c883a' : '#61a149';
          }
          px(ctx, ox, oy, sx + dx, sy + dy, col);
        }
      }
    }
  }

  // 6: BEDROCK
  fillNoiseTile(ctx, TILE.BEDROCK, ['#26282c', '#3c3f45', '#1d1f22', '#52565e', '#2f3136'], 107);

  // 7: BRICK — warm terracotta bricks with pale mortar
  {
    const [ox, oy] = tileOrigin(TILE.BRICK);
    const rand = makeSeededRand(108);
    px(ctx, ox, oy, 0, 0, '#c8c0b4', 16, 16);
    const brickPal = ['#a3483b', '#963f33', '#b15345', '#8c3a2e'];
    for (let row = 0; row < 4; row++) {
      const y0 = row * 4;
      const shift = (row % 2) * 4;
      for (let b = -1; b < 3; b++) {
        const bx = b * 8 + shift;
        for (let dy = 0; dy < 3; dy++) {
          for (let dx = 0; dx < 7; dx++) {
            const xx = (bx + dx + 16) % 16;
            const col = dy === 0 ? '#bc5d4f' : brickPal[Math.floor(rand() * brickPal.length)];
            px(ctx, ox, oy, xx, y0 + dy, col);
          }
        }
      }
    }
  }

  // 8: OAK_LOG_SIDE — vertical fibrous oak bark
  {
    const [ox, oy] = tileOrigin(TILE.OAK_LOG_SIDE);
    const rand = makeSeededRand(109);
    const barkPal = ['#6a4f33', '#5a4128', '#785a3a', '#4d3620', '#63482d'];
    for (let x = 0; x < 16; x++) {
      const colShade = x % 3 === 0 ? 0 : 1;
      for (let y = 0; y < 16; y++) {
        const c = colShade === 0 && rand() > 0.35 ? '#4c351f' : barkPal[Math.floor(rand() * barkPal.length)];
        px(ctx, ox, oy, x, y, c);
      }
    }
  }

  // 9: OAK_LOG_TOP — concentric rings inside dark bark rim
  {
    const [ox, oy] = tileOrigin(TILE.OAK_LOG_TOP);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const edge = x === 0 || x === 15 || y === 0 || y === 15;
        const innerEdge = x === 1 || x === 14 || y === 1 || y === 14;
        const ring = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
        let col = '#b89460';
        if (edge) col = '#533b23';
        else if (innerEdge) col = '#715335';
        else if (ring < 2.2) col = '#8c6940';
        else if (ring > 3.6 && ring < 4.7) col = '#9c784c';
        else if (ring > 5.4) col = '#c9a672';
        px(ctx, ox, oy, x, y, col);
      }
    }
  }

  // 10: OAK_PLANKS — 4 horizontal wooden planks with dark seams
  {
    const [ox, oy] = tileOrigin(TILE.OAK_PLANKS);
    const rand = makeSeededRand(111);
    const pal = ['#bc9056', '#b1854c', '#c69a60', '#a67a42'];
    for (let y = 0; y < 16; y++) {
      const seamH = y % 4 === 3;
      const hiH = y % 4 === 0;
      const plankRow = Math.floor(y / 4);
      const vJoint = (plankRow * 5 + 3) % 16;
      for (let x = 0; x < 16; x++) {
        if (seamH || x === vJoint) {
          px(ctx, ox, oy, x, y, '#79572e');
        } else if (hiH && rand() > 0.35) {
          px(ctx, ox, oy, x, y, '#d1a76e');
        } else {
          px(ctx, ox, oy, x, y, pal[Math.floor(rand() * pal.length)]);
        }
      }
    }
  }

  // 11: OAK_LEAVES — lush dappled emerald pixel foliage
  {
    const [ox, oy] = tileOrigin(TILE.OAK_LEAVES);
    const rand = makeSeededRand(112);
    const pal = ['#2d6b24', '#39802e', '#469438', '#23541c', '#53a642'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const checker = (x + y) % 2 === 0;
        const c = checker && rand() > 0.6 ? '#204a19' : pal[Math.floor(rand() * pal.length)];
        px(ctx, ox, oy, x, y, c);
      }
    }
  }

  // 12: BIRCH_LOG_SIDE — crisp white birch bark with dark charcoal horizontal marks
  {
    const [ox, oy] = tileOrigin(TILE.BIRCH_LOG_SIDE);
    const rand = makeSeededRand(113);
    const whitePal = ['#e5e1d8', '#dbd6cc', '#edeae2', '#cfcac0'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        px(ctx, ox, oy, x, y, whitePal[Math.floor(rand() * whitePal.length)]);
      }
    }
    const marks: Array<[number, number, number]> = [
      [2, 2, 4],
      [9, 4, 5],
      [1, 7, 3],
      [7, 9, 4],
      [3, 12, 5],
      [11, 14, 3],
    ];
    for (const [mx, my, mw] of marks) {
      px(ctx, ox, oy, mx, my, '#383634', mw, 1);
      if (mw > 3) px(ctx, ox, oy, mx + 1, my + 1, '#585551', mw - 2, 1);
    }
  }

  // 13: BIRCH_LOG_TOP
  {
    const [ox, oy] = tileOrigin(TILE.BIRCH_LOG_TOP);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const edge = x === 0 || x === 15 || y === 0 || y === 15;
        const ring = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
        let col = '#d5c299';
        if (edge) col = '#dcd7ce';
        else if (ring < 2.2) col = '#a99166';
        else if (ring > 4.1 && ring < 5.2) col = '#bfa97e';
        px(ctx, ox, oy, x, y, col);
      }
    }
  }

  // 14: BIRCH_LEAVES — bright sunlit spring-green foliage
  fillNoiseTile(
    ctx,
    TILE.BIRCH_LEAVES,
    ['#549e40', '#63b04c', '#458a33', '#72bf58', '#3c7a2c'],
    115,
  );

  // 15: SAND
  fillNoiseTile(
    ctx,
    TILE.SAND,
    ['#e5d39a', '#dcc88d', '#ede0ae', '#d4be81', '#e8d79f'],
    116,
  );

  // 16: SANDSTONE_TOP
  fillNoiseTile(ctx, TILE.SANDSTONE_TOP, ['#dfd098', '#d5c488', '#e6d8a6', '#cbb87b'], 117);

  // 17: SANDSTONE_SIDE
  {
    const [ox, oy] = tileOrigin(TILE.SANDSTONE_SIDE);
    const rand = makeSeededRand(118);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        let col = rand() > 0.5 ? '#d9c68a' : '#cfbb7d';
        if (y < 3) col = '#e6d7a1';
        else if (y === 3 || y === 12) col = '#b39d62';
        else if (y > 4 && y < 11 && (x % 4 === 0)) col = '#c2ad70';
        px(ctx, ox, oy, x, y, col);
      }
    }
  }

  // 18: WATER
  fillNoiseTile(
    ctx,
    TILE.WATER,
    ['#2a84d6', '#3392e6', '#2476c4', '#46a8f5', '#2e8adc'],
    119,
  );

  // 19..23: ORES (Coal, Iron, Gold, Diamond, Redstone)
  paintOreTile(ctx, emCtx, TILE.COAL_ORE, ['#222529', '#191b1f', '#353940'], null, 120);
  paintOreTile(ctx, emCtx, TILE.IRON_ORE, ['#d8b596', '#e8cbb0', '#b89072'], null, 121);
  paintOreTile(ctx, emCtx, TILE.GOLD_ORE, ['#ffd638', '#ffea75', '#d9a416'], '#554208', 122);
  paintOreTile(ctx, emCtx, TILE.DIAMOND_ORE, ['#3ee9f5', '#99fbff', '#1ac4d6'], '#25e4f5', 123);
  paintOreTile(ctx, emCtx, TILE.REDSTONE_ORE, ['#f02e2e', '#ff6e5e', '#b81818'], '#e82626', 124);

  // 24: OBSIDIAN — glossy cosmic indigo-violet black
  {
    const [ox, oy] = tileOrigin(TILE.OBSIDIAN);
    const rand = makeSeededRand(125);
    const pal = ['#161224', '#1d1630', '#120f1c', '#2a1d47', '#3f286b'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const r = rand();
        const col = r > 0.9 ? '#56368f' : r > 0.78 ? '#2f1f52' : pal[Math.floor(rand() * 3)];
        px(ctx, ox, oy, x, y, col);
      }
    }
  }

  // 25: GLOWSTONE — luminous amber crystal lamp (emissive!)
  {
    const [ox, oy] = tileOrigin(TILE.GLOWSTONE);
    const rand = makeSeededRand(126);
    const pal = ['#ffdc6e', '#ffe999', '#e8a838', '#fff4c2', '#c78122'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const border = x === 0 || x === 15 || y === 0 || y === 15;
        const c = border ? '#9e621c' : pal[Math.floor(rand() * pal.length)];
        px(ctx, ox, oy, x, y, c);
        px(emCtx, ox, oy, x, y, border ? '#4d2d0a' : '#ffcf5c');
      }
    }
  }

  // 26: CRAFTING_TOP — iconic 3x3 grid
  {
    const [ox, oy] = tileOrigin(TILE.CRAFTING_TOP);
    px(ctx, ox, oy, 0, 0, '#784c27', 16, 16);
    px(ctx, ox, oy, 1, 1, '#c99357', 14, 14);
    // 3x3 inner grid lines
    for (const g of [5, 10]) {
      px(ctx, ox, oy, g, 1, '#633c1c', 1, 14);
      px(ctx, ox, oy, 1, g, '#633c1c', 14, 1);
    }
    // Slight warm highlight in each cell
    for (const cy of [2, 7, 12]) {
      for (const cx of [2, 7, 12]) {
        px(ctx, ox, oy, cx, cy, '#dbb074', 2, 2);
      }
    }
  }

  // 27: CRAFTING_SIDE — oak wood with pixel saw & hammer
  {
    const [ox, oy] = tileOrigin(TILE.CRAFTING_SIDE);
    px(ctx, ox, oy, 0, 0, '#744924', 16, 16);
    px(ctx, ox, oy, 1, 1, '#b88850', 14, 14);
    px(ctx, ox, oy, 0, 0, '#5a3619', 16, 2);
    px(ctx, ox, oy, 0, 14, '#5a3619', 16, 2);
    // Pixel hammer on left
    px(ctx, ox, oy, 3, 4, '#6d7580', 4, 2);
    px(ctx, ox, oy, 4, 6, '#5c3c1e', 1, 6);
    // Pixel saw on right
    px(ctx, ox, oy, 10, 4, '#5c3c1e', 3, 2);
    px(ctx, ox, oy, 11, 6, '#b8c3ce', 2, 6);
  }

  // 28, 29, 30: TNT_TOP, TNT_SIDE, TNT_BOTTOM
  {
    const [ox, oy] = tileOrigin(TILE.TNT_TOP);
    px(ctx, ox, oy, 0, 0, '#c23428', 16, 16);
    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        px(ctx, ox, oy, gx * 4 + 1, gy * 4 + 1, '#df4b3c', 2, 2);
        px(ctx, ox, oy, gx * 4 + 2, gy * 4 + 2, '#2a2a2e', 1, 1);
      }
    }
    px(ctx, ox, oy, 6, 6, '#e8e2d5', 4, 4);
    px(ctx, ox, oy, 7, 7, '#222428', 2, 2);
  }
  {
    const [ox, oy] = tileOrigin(TILE.TNT_SIDE);
    // Vertical dynamite bundles
    for (let x = 0; x < 16; x++) {
      const shade = x % 4 === 0 ? '#a1251b' : x % 4 === 2 ? '#e3493b' : '#c93326';
      px(ctx, ox, oy, x, 0, shade, 1, 16);
    }
    // White label band
    px(ctx, ox, oy, 0, 5, '#f2eee6', 16, 6);
    px(ctx, ox, oy, 0, 5, '#d6d0c4', 16, 1);
    px(ctx, ox, oy, 0, 10, '#d6d0c4', 16, 1);
    // Pixel letters "TNT"
    // T
    px(ctx, ox, oy, 2, 6, '#1a1b1f', 3, 1);
    px(ctx, ox, oy, 3, 7, '#1a1b1f', 1, 3);
    // N
    px(ctx, ox, oy, 6, 6, '#1a1b1f', 1, 4);
    px(ctx, ox, oy, 7, 7, '#1a1b1f', 1, 1);
    px(ctx, ox, oy, 8, 8, '#1a1b1f', 1, 1);
    px(ctx, ox, oy, 9, 6, '#1a1b1f', 1, 4);
    // T
    px(ctx, ox, oy, 11, 6, '#1a1b1f', 3, 1);
    px(ctx, ox, oy, 12, 7, '#1a1b1f', 1, 3);
  }
  {
    const [ox, oy] = tileOrigin(TILE.TNT_BOTTOM);
    px(ctx, ox, oy, 0, 0, '#9e261c', 16, 16);
    for (let gy = 0; gy < 4; gy++) {
      for (let gx = 0; gx < 4; gx++) {
        px(ctx, ox, oy, gx * 4 + 1, gy * 4 + 1, '#c9382a', 2, 2);
      }
    }
  }

  // 31: SLIME — bright bouncy translucent-looking jelly cube with darker inner core
  {
    const [ox, oy] = tileOrigin(TILE.SLIME);
    px(ctx, ox, oy, 0, 0, '#6ed450', 16, 16);
    px(ctx, ox, oy, 1, 1, '#84e864', 14, 14);
    px(ctx, ox, oy, 3, 3, '#4fb336', 10, 10);
    px(ctx, ox, oy, 4, 4, '#5cc742', 8, 8);
    // Glossy specular pixel bubbles
    px(ctx, ox, oy, 2, 2, '#c8ffad', 3, 2);
    px(ctx, ox, oy, 11, 11, '#a9f589', 2, 2);
    px(emCtx, ox, oy, 4, 4, '#1b4712', 8, 8);
  }

  // 32: GOLD_BLOCK — gleaming beveled gold bullion
  {
    const [ox, oy] = tileOrigin(TILE.GOLD_BLOCK);
    px(ctx, ox, oy, 0, 0, '#d69918', 16, 16);
    px(ctx, ox, oy, 1, 1, '#ffd942', 14, 14);
    px(ctx, ox, oy, 1, 1, '#fff39e', 13, 1);
    px(ctx, ox, oy, 1, 1, '#fff39e', 1, 13);
    px(ctx, ox, oy, 3, 3, '#f5c22c', 10, 10);
    px(ctx, ox, oy, 4, 4, '#ffe97a', 4, 2);
    px(emCtx, ox, oy, 4, 4, '#59420a', 8, 8);
  }

  // 33, 34, 35: CHEST_TOP, CHEST_SIDE, CHEST_FRONT
  for (const tid of [TILE.CHEST_TOP, TILE.CHEST_SIDE, TILE.CHEST_FRONT]) {
    const [ox, oy] = tileOrigin(tid);
    px(ctx, ox, oy, 0, 0, '#3f2b16', 16, 16);
    px(ctx, ox, oy, 1, 1, '#b87d32', 14, 14);
    px(ctx, ox, oy, 2, 2, '#c98e3e', 12, 12);
    if (tid !== TILE.CHEST_TOP) {
      // Lid horizontal iron band
      px(ctx, ox, oy, 0, 5, '#3b3733', 16, 2);
      px(ctx, ox, oy, 1, 4, '#9a6525', 14, 1);
    }
    if (tid === TILE.CHEST_FRONT) {
      // Gleaming gold-silver latch
      px(ctx, ox, oy, 6, 4, '#e6e8ec', 4, 4);
      px(ctx, ox, oy, 7, 5, '#ffd74f', 2, 2);
      px(emCtx, ox, oy, 7, 5, '#997b1c', 2, 2);
    }
  }

  // 36 & 37: PORTAL_FRAME & PORTAL_TOP — obsidian carved with glowing amethyst runes!
  for (const tid of [TILE.PORTAL_FRAME, TILE.PORTAL_TOP]) {
    const [ox, oy] = tileOrigin(tid);
    const rand = makeSeededRand(tid === TILE.PORTAL_FRAME ? 140 : 141);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const border = x === 0 || x === 15 || y === 0 || y === 15;
        const c = border ? '#2e1d4a' : rand() > 0.72 ? '#23163b' : '#140e24';
        px(ctx, ox, oy, x, y, c);
      }
    }
    // Glowing violet crystal border inlay
    px(ctx, ox, oy, 2, 2, '#9e54ff', 12, 1);
    px(ctx, ox, oy, 2, 13, '#9e54ff', 12, 1);
    px(ctx, ox, oy, 2, 2, '#9e54ff', 1, 12);
    px(ctx, ox, oy, 13, 2, '#9e54ff', 1, 12);
    px(ctx, ox, oy, 6, 6, '#c77dff', 4, 4);
    px(emCtx, ox, oy, 2, 2, '#7d34eb', 12, 1);
    px(emCtx, ox, oy, 2, 13, '#7d34eb', 12, 1);
    px(emCtx, ox, oy, 6, 6, '#ba6bff', 4, 4);
  }
}

function makeNearestTexture(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createWaterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d')!;
  const rand = makeSeededRand(901);
  const pal = ['#2888dd', '#3498eb', '#1f74c4', '#4db4f7', '#2e90e3'];
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const wave = Math.sin((x + y * 0.6) * 0.5) > 0.72;
      ctx.fillStyle = wave ? '#7bd1ff' : pal[Math.floor(rand() * pal.length)];
      ctx.fillRect(x, y, 1, 1);
    }
  }
  const tex = makeNearestTexture(c, true);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCrackTextures(): THREE.CanvasTexture[] {
  const maps: THREE.CanvasTexture[] = [];
  const crackSegments: Array<[number, number, number, number]> = [
    [8, 8, 5, 5],
    [8, 8, 12, 6],
    [8, 8, 6, 12],
    [5, 5, 2, 3],
    [12, 6, 14, 2],
    [6, 12, 10, 14],
    [5, 5, 2, 9],
    [12, 6, 14, 11],
    [10, 14, 14, 14],
    [2, 9, 2, 14],
  ];

  for (let stage = 0; stage < 10; stage++) {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 16, 16);
    ctx.strokeStyle = 'rgba(12, 12, 14, 0.85)';
    ctx.lineWidth = stage > 6 ? 1.6 : 1.1;
    for (let s = 0; s <= stage; s++) {
      const [x0, y0, x1, y1] = crackSegments[s];
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
    }
    if (stage >= 4) {
      ctx.fillStyle = 'rgba(10, 10, 12, 0.22)';
      ctx.fillRect(6, 6, 4, 4);
    }
    maps.push(makeNearestTexture(c, true));
  }
  return maps;
}

function createMobTexture(
  drawFn: (ctx: CanvasRenderingContext2D) => void,
  size = 16,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  drawFn(ctx);
  return makeNearestTexture(c, true);
}

function createCelestialTexture(isSun: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d')!;
  if (isSun) {
    ctx.fillStyle = '#ffdf6b';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#fff3a8';
    ctx.fillRect(2, 2, 12, 12);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(4, 4, 8, 8);
  } else {
    ctx.fillStyle = '#d8e2f0';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#eef4ff';
    ctx.fillRect(2, 2, 12, 12);
    // Pixel moon craters
    ctx.fillStyle = '#b4c1d4';
    ctx.fillRect(3, 4, 3, 3);
    ctx.fillRect(9, 8, 4, 3);
    ctx.fillRect(5, 11, 2, 2);
  }
  return makeNearestTexture(c, true);
}

/**
 * Renders a crisp isometric 3D mini-block icon (top, left, right faces sampled from atlas)
 * onto a 40x40 data URL for the Minecraft hotbar!
 */
function renderIsoBlockIcon(atlasCanvas: HTMLCanvasElement, blockType: BlockType): string {
  const c = document.createElement('canvas');
  c.width = 44;
  c.height = 44;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  if (blockType === BlockType.TORCH) {
    // Crisp upright pixel torch icon
    ctx.fillStyle = '#73502b';
    ctx.fillRect(19, 17, 6, 22);
    ctx.fillStyle = '#9a6e3e';
    ctx.fillRect(20, 17, 2, 22);
    ctx.fillStyle = '#ff9d1c';
    ctx.fillRect(17, 9, 10, 10);
    ctx.fillStyle = '#ffe55c';
    ctx.fillRect(19, 10, 6, 7);
    ctx.fillStyle = '#fff9d6';
    ctx.fillRect(20, 12, 4, 4);
    return c.toDataURL();
  }

  const def = BLOCK_DEFS[blockType];
  const [topX, topY] = tileOrigin(def.tiles.top);
  const [sideX, sideY] = tileOrigin(def.tiles.side);

  // Top rhombus
  ctx.save();
  ctx.setTransform(1, 0.5, -1, 0.5, 22, 6);
  ctx.drawImage(atlasCanvas, topX, topY, TILE_PX, TILE_PX, 0, 0, 16, 16);
  ctx.restore();

  // Left face
  ctx.save();
  ctx.setTransform(1, 0.5, 0, 1.08, 6, 14);
  ctx.drawImage(atlasCanvas, sideX, sideY, TILE_PX, TILE_PX, 0, 0, 16, 16);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  ctx.fillRect(0, 0, 16, 16);
  ctx.restore();

  // Right face
  ctx.save();
  ctx.setTransform(1, -0.5, 0, 1.08, 22, 22);
  ctx.drawImage(atlasCanvas, sideX, sideY, TILE_PX, TILE_PX, 0, 0, 16, 16);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.30)';
  ctx.fillRect(0, 0, 16, 16);
  ctx.restore();

  return c.toDataURL();
}

function renderPickaxeIcon(headHex: string, accentHex: string): string {
  const c = document.createElement('canvas');
  c.width = 44;
  c.height = 44;
  const ctx = c.getContext('2d')!;
  const s = 3;
  const ox = 4;
  const oy = 4;
  const cell = (gx: number, gy: number, col: string) => {
    ctx.fillStyle = col;
    ctx.fillRect(ox + gx * s, oy + gy * s, s, s);
  };
  // Wooden handle diagonal
  const handle: Array<[number, number]> = [
    [1, 10],
    [2, 9],
    [3, 8],
    [4, 7],
    [5, 6],
    [6, 5],
    [7, 4],
    [8, 3],
  ];
  for (const [x, y] of handle) {
    cell(x, y, '#6e4924');
    cell(x + 0.3, y - 0.3, '#8f6336');
  }
  // Curved pixel pickaxe head
  const head: Array<[number, number]> = [
    [3, 1],
    [4, 1],
    [5, 1],
    [6, 1],
    [7, 1],
    [8, 2],
    [9, 2],
    [9, 3],
    [10, 4],
    [10, 5],
    [10, 6],
    [10, 7],
    [9, 8],
  ];
  for (const [x, y] of head) {
    cell(x, y, headHex);
  }
  const hi: Array<[number, number]> = [
    [4, 1],
    [5, 1],
    [6, 1],
    [8, 2],
    [9, 3],
    [10, 5],
  ];
  for (const [x, y] of hi) {
    cell(x, y, accentHex);
  }
  return c.toDataURL();
}

export function createVoxelTexturePack(): VoxelTexturePack {
  const atlasCanvas = document.createElement('canvas');
  atlasCanvas.width = ATLAS_COLS * TILE_PX;
  atlasCanvas.height = ATLAS_ROWS * TILE_PX;
  const atlasCtx = atlasCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = ATLAS_COLS * TILE_PX;
  emCanvas.height = ATLAS_ROWS * TILE_PX;
  const emCtx = emCanvas.getContext('2d')!;

  paintAtlas(atlasCtx, emCtx);

  const atlasMap = makeNearestTexture(atlasCanvas, true);
  const emissiveMap = makeNearestTexture(emCanvas, true);
  const waterMap = createWaterTexture();
  const crackMaps = createCrackTextures();

  // Creeper camo body & iconic pixel face
  const creeperBodyMap = createMobTexture((ctx) => {
    const rand = makeSeededRand(501);
    const pal = ['#4ba83c', '#5ec24c', '#3c8c2f', '#72d45d', '#327827'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        ctx.fillStyle = pal[Math.floor(rand() * pal.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  });

  const creeperFaceMap = createMobTexture((ctx) => {
    const rand = makeSeededRand(502);
    const pal = ['#4ba83c', '#5ec24c', '#3c8c2f', '#72d45d'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        ctx.fillStyle = pal[Math.floor(rand() * pal.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
    // Iconic Creeper eyes & sad blocky frown
    ctx.fillStyle = '#0e120e';
    ctx.fillRect(3, 4, 3, 3);
    ctx.fillRect(10, 4, 3, 3);
    ctx.fillRect(6, 7, 4, 3);
    ctx.fillRect(4, 9, 8, 3);
    ctx.fillRect(4, 12, 2, 2);
    ctx.fillRect(10, 12, 2, 2);
  });

  const sheepWoolMap = createMobTexture((ctx) => {
    const rand = makeSeededRand(503);
    const pal = ['#f4f0e8', '#e8e2d5', '#fcfaf5', '#ded7c8'];
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        ctx.fillStyle = pal[Math.floor(rand() * pal.length)];
        ctx.fillRect(x, y, 1, 1);
      }
    }
  });

  const sheepFaceMap = createMobTexture((ctx) => {
    ctx.fillStyle = '#e8c4a6';
    ctx.fillRect(0, 0, 16, 16);
    // Fluffy wool forehead
    ctx.fillStyle = '#f2ede4';
    ctx.fillRect(0, 0, 16, 4);
    ctx.fillRect(0, 4, 2, 3);
    ctx.fillRect(14, 4, 2, 3);
    // Cute wide-set Minecraft sheep eyes
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(2, 6, 3, 2);
    ctx.fillRect(11, 6, 3, 2);
    ctx.fillStyle = '#1b1c20';
    ctx.fillRect(3, 6, 2, 2);
    ctx.fillRect(11, 6, 2, 2);
    // Rosy snout
    ctx.fillStyle = '#d99a8e';
    ctx.fillRect(5, 11, 6, 3);
  });

  const pigFaceMap = createMobTexture((ctx) => {
    ctx.fillStyle = '#f2a2a8';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(2, 5, 3, 2);
    ctx.fillRect(11, 5, 3, 2);
    ctx.fillStyle = '#18181b';
    ctx.fillRect(2, 5, 2, 2);
    ctx.fillRect(12, 5, 2, 2);
    ctx.fillStyle = '#e88b94';
    ctx.fillRect(4, 9, 8, 5);
    ctx.fillStyle = '#8f4650';
    ctx.fillRect(5, 11, 2, 2);
    ctx.fillRect(9, 11, 2, 2);
  });

  const chickenFaceMap = createMobTexture((ctx) => {
    ctx.fillStyle = '#f7f5f0';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#18181b';
    ctx.fillRect(3, 5, 2, 2);
    ctx.fillRect(11, 5, 2, 2);
    ctx.fillStyle = '#f0a629';
    ctx.fillRect(5, 8, 6, 3);
    ctx.fillStyle = '#d9322c';
    ctx.fillRect(6, 11, 4, 3);
  });

  const slimeFaceMap = createMobTexture((ctx) => {
    ctx.fillStyle = '#63cc49';
    ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#1b3d12';
    ctx.fillRect(3, 5, 3, 3);
    ctx.fillRect(10, 5, 3, 3);
    ctx.fillRect(7, 10, 2, 2);
  });

  const sunMap = createCelestialTexture(true);
  const moonMap = createCelestialTexture(false);

  const hotbarBlockIcons: Partial<Record<BlockType, string>> = {
    [BlockType.GRASS]: renderIsoBlockIcon(atlasCanvas, BlockType.GRASS),
    [BlockType.OAK_PLANKS]: renderIsoBlockIcon(atlasCanvas, BlockType.OAK_PLANKS),
    [BlockType.COBBLESTONE]: renderIsoBlockIcon(atlasCanvas, BlockType.COBBLESTONE),
    [BlockType.TORCH]: renderIsoBlockIcon(atlasCanvas, BlockType.TORCH),
    [BlockType.GLOWSTONE]: renderIsoBlockIcon(atlasCanvas, BlockType.GLOWSTONE),
    [BlockType.SLIME]: renderIsoBlockIcon(atlasCanvas, BlockType.SLIME),
    [BlockType.TNT]: renderIsoBlockIcon(atlasCanvas, BlockType.TNT),
  };

  const pickaxeIcons: [string, string, string] = [
    renderPickaxeIcon('#b3834a', '#dcb176'),
    renderPickaxeIcon('#ccd5de', '#f4f8fc'),
    renderPickaxeIcon('#2fdbe6', '#9ffeff'),
  ];

  const allTextures: THREE.Texture[] = [
    atlasMap,
    emissiveMap,
    waterMap,
    ...crackMaps,
    creeperFaceMap,
    creeperBodyMap,
    sheepFaceMap,
    sheepWoolMap,
    pigFaceMap,
    chickenFaceMap,
    slimeFaceMap,
    sunMap,
    moonMap,
  ];

  return {
    atlasMap,
    emissiveMap,
    waterMap,
    crackMaps,
    creeperFaceMap,
    creeperBodyMap,
    sheepFaceMap,
    sheepWoolMap,
    pigFaceMap,
    chickenFaceMap,
    slimeFaceMap,
    sunMap,
    moonMap,
    hotbarBlockIcons,
    pickaxeIcons,
    dispose() {
      for (const t of allTextures) t.dispose();
    },
  };
}
