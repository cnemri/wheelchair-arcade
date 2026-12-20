import type { GameMeta } from '../../engine/types';

export const GAME_META: GameMeta = {
  id: 'blockcraft-overworld',
  number: 11,
  title: 'Blockcraft Overworld',
  subtitle: 'Voxel Mining & Portal Quest',
  genre: 'Voxel Adventure',
  style: 'Voxel Overworld',
  accentColor: '#56A64B',
  controls: [
    { keys: 'WASD / Arrows', action: 'Drive & Auto-Step Terrain' },
    { keys: 'Space / Shift', action: 'Piston Jump / Redstone Dash' },
    { keys: 'L-Click / F', action: 'Mine Block / Swing Pickaxe' },
    { keys: 'R-Click / E', action: 'Place Block / Interact' },
    { keys: '1–8 / C / T', action: 'Hotbar · Craft · Day/Night' },
  ],
  objective:
    'Explore a living voxel Overworld, mine ores to forge a Diamond Pickaxe, build bridges & shelters, fend off Creepers, and ignite the Obsidian Portal.',
};

// World grid dimensions: 64 x 32 x 64 voxels, chunked into 4 x 4 chunks of 16 x 32 x 16
export const WORLD_X = 64;
export const WORLD_Y = 32;
export const WORLD_Z = 64;
export const CHUNK_SIZE = 16;
export const CHUNKS_X = WORLD_X / CHUNK_SIZE;
export const CHUNKS_Z = WORLD_Z / CHUNK_SIZE;
export const HALF_X = WORLD_X / 2;
export const HALF_Z = WORLD_Z / 2;
export const WATER_LEVEL = 4;

// Key Landmark Grid Coordinates
export const SPAWN_GRID = { x: 32, y: 7, z: 37 };
export const PORTAL_CENTER_GRID = { x: 32, y: 8, z: 21 }; // 5x6 obsidian frame facing +Z
export const CRAFTING_TABLE_GRID = { x: 25, y: 7, z: 31 };

// Quest targets
export const QUEST_DIAMONDS_REQUIRED = 6;
export const QUEST_REDSTONE_REQUIRED = 4;

export const enum BlockType {
  AIR = 0,
  GRASS = 1,
  DIRT = 2,
  STONE = 3,
  COBBLESTONE = 4,
  OAK_LOG = 5,
  OAK_PLANKS = 6,
  OAK_LEAVES = 7,
  BIRCH_LOG = 8,
  BIRCH_LEAVES = 9,
  SAND = 10,
  SANDSTONE = 11,
  WATER = 12,
  COAL_ORE = 13,
  IRON_ORE = 14,
  GOLD_ORE = 15,
  DIAMOND_ORE = 16,
  REDSTONE_ORE = 17,
  OBSIDIAN = 18,
  GLOWSTONE = 19,
  CRAFTING_TABLE = 20,
  TNT = 21,
  SLIME = 22,
  BRICK = 23,
  MOSSY_COBBLE = 24,
  BEDROCK = 25,
  GOLD_BLOCK = 26,
  TORCH = 27,
  FLOWER_RED = 28,
  FLOWER_YELLOW = 29,
  CHEST = 30,
  PORTAL_FRAME = 31,
}

export type BlockMaterialSound = 'dirt' | 'stone' | 'wood' | 'ore' | 'leaves' | 'slime';

export type ResourceKey =
  | 'wood'
  | 'cobble'
  | 'grass'
  | 'planks'
  | 'sand'
  | 'coal'
  | 'iron'
  | 'gold'
  | 'redstone'
  | 'diamond'
  | 'obsidian'
  | 'torch'
  | 'glowstone'
  | 'slime'
  | 'tnt';

export interface BlockFaceTiles {
  top: number;
  bottom: number;
  side: number;
  front?: number;
}

export interface BlockDefinition {
  id: BlockType;
  name: string;
  solid: boolean;
  /** True for full opaque 1x1x1 cubes meshed into the chunk geometry */
  opaqueCube: boolean;
  /** True for translucent water blocks */
  isWater?: boolean;
  /** True for custom 3D prop meshes (torch, flowers) */
  isProp?: boolean;
  /** Mining time in seconds with tier 0 Wooden Pickaxe (0 = instant, Infinity = unbreakable) */
  hardness: number;
  /** Minimum pickaxe tier needed to collect ore drops (0 = Wood, 1 = Iron, 2 = Diamond) */
  minTier: number;
  sound: BlockMaterialSound;
  /** Atlas tile indices (col + row * 8) */
  tiles: BlockFaceTiles;
  /** Debris particle color */
  particleColor: number;
  /** Resource granted when mined */
  dropResource?: ResourceKey;
  dropCount?: number;
  /** Bonus score when mined */
  scoreValue?: number;
  /** Bouncy slime launch velocity if stood on */
  bouncy?: boolean;
}

// Tile index layout in 8x6 atlas (tileIdx = row * 8 + col)
export const TILE = {
  GRASS_TOP: 0,
  GRASS_SIDE: 1,
  DIRT: 2,
  STONE: 3,
  COBBLESTONE: 4,
  MOSSY_COBBLE: 5,
  BEDROCK: 6,
  BRICK: 7,

  OAK_LOG_SIDE: 8,
  OAK_LOG_TOP: 9,
  OAK_PLANKS: 10,
  OAK_LEAVES: 11,
  BIRCH_LOG_SIDE: 12,
  BIRCH_LOG_TOP: 13,
  BIRCH_LEAVES: 14,
  SAND: 15,

  SANDSTONE_TOP: 16,
  SANDSTONE_SIDE: 17,
  WATER: 18,
  COAL_ORE: 19,
  IRON_ORE: 20,
  GOLD_ORE: 21,
  DIAMOND_ORE: 22,
  REDSTONE_ORE: 23,

  OBSIDIAN: 24,
  GLOWSTONE: 25,
  CRAFTING_TOP: 26,
  CRAFTING_SIDE: 27,
  TNT_TOP: 28,
  TNT_SIDE: 29,
  TNT_BOTTOM: 30,
  SLIME: 31,

  GOLD_BLOCK: 32,
  CHEST_TOP: 33,
  CHEST_SIDE: 34,
  CHEST_FRONT: 35,
  PORTAL_FRAME: 36,
  PORTAL_TOP: 37,
  TORCH_FACE: 38,
  FLOWER_RED: 39,
} as const;

export const BLOCK_DEFS: Record<BlockType, BlockDefinition> = {
  [BlockType.AIR]: {
    id: BlockType.AIR,
    name: 'Air',
    solid: false,
    opaqueCube: false,
    hardness: 0,
    minTier: 0,
    sound: 'dirt',
    tiles: { top: 0, bottom: 0, side: 0 },
    particleColor: 0xffffff,
  },
  [BlockType.GRASS]: {
    id: BlockType.GRASS,
    name: 'Grass Block',
    solid: true,
    opaqueCube: true,
    hardness: 0.42,
    minTier: 0,
    sound: 'dirt',
    tiles: { top: TILE.GRASS_TOP, bottom: TILE.DIRT, side: TILE.GRASS_SIDE },
    particleColor: 0x5ea83a,
    dropResource: 'grass',
    dropCount: 1,
    scoreValue: 10,
  },
  [BlockType.DIRT]: {
    id: BlockType.DIRT,
    name: 'Dirt',
    solid: true,
    opaqueCube: true,
    hardness: 0.36,
    minTier: 0,
    sound: 'dirt',
    tiles: { top: TILE.DIRT, bottom: TILE.DIRT, side: TILE.DIRT },
    particleColor: 0x866043,
    dropResource: 'grass',
    dropCount: 1,
    scoreValue: 8,
  },
  [BlockType.STONE]: {
    id: BlockType.STONE,
    name: 'Stone',
    solid: true,
    opaqueCube: true,
    hardness: 0.78,
    minTier: 0,
    sound: 'stone',
    tiles: { top: TILE.STONE, bottom: TILE.STONE, side: TILE.STONE },
    particleColor: 0x888c92,
    dropResource: 'cobble',
    dropCount: 1,
    scoreValue: 15,
  },
  [BlockType.COBBLESTONE]: {
    id: BlockType.COBBLESTONE,
    name: 'Cobblestone',
    solid: true,
    opaqueCube: true,
    hardness: 0.72,
    minTier: 0,
    sound: 'stone',
    tiles: { top: TILE.COBBLESTONE, bottom: TILE.COBBLESTONE, side: TILE.COBBLESTONE },
    particleColor: 0x7b7f86,
    dropResource: 'cobble',
    dropCount: 1,
    scoreValue: 12,
  },
  [BlockType.OAK_LOG]: {
    id: BlockType.OAK_LOG,
    name: 'Oak Log',
    solid: true,
    opaqueCube: true,
    hardness: 0.56,
    minTier: 0,
    sound: 'wood',
    tiles: { top: TILE.OAK_LOG_TOP, bottom: TILE.OAK_LOG_TOP, side: TILE.OAK_LOG_SIDE },
    particleColor: 0x7a5c3a,
    dropResource: 'wood',
    dropCount: 1,
    scoreValue: 20,
  },
  [BlockType.OAK_PLANKS]: {
    id: BlockType.OAK_PLANKS,
    name: 'Oak Planks',
    solid: true,
    opaqueCube: true,
    hardness: 0.48,
    minTier: 0,
    sound: 'wood',
    tiles: { top: TILE.OAK_PLANKS, bottom: TILE.OAK_PLANKS, side: TILE.OAK_PLANKS },
    particleColor: 0xb78b56,
    dropResource: 'planks',
    dropCount: 1,
    scoreValue: 12,
  },
  [BlockType.OAK_LEAVES]: {
    id: BlockType.OAK_LEAVES,
    name: 'Oak Leaves',
    solid: true,
    opaqueCube: true,
    hardness: 0.22,
    minTier: 0,
    sound: 'leaves',
    tiles: { top: TILE.OAK_LEAVES, bottom: TILE.OAK_LEAVES, side: TILE.OAK_LEAVES },
    particleColor: 0x3e8932,
    scoreValue: 6,
  },
  [BlockType.BIRCH_LOG]: {
    id: BlockType.BIRCH_LOG,
    name: 'Birch Log',
    solid: true,
    opaqueCube: true,
    hardness: 0.54,
    minTier: 0,
    sound: 'wood',
    tiles: { top: TILE.BIRCH_LOG_TOP, bottom: TILE.BIRCH_LOG_TOP, side: TILE.BIRCH_LOG_SIDE },
    particleColor: 0xd9d2c5,
    dropResource: 'wood',
    dropCount: 1,
    scoreValue: 22,
  },
  [BlockType.BIRCH_LEAVES]: {
    id: BlockType.BIRCH_LEAVES,
    name: 'Birch Leaves',
    solid: true,
    opaqueCube: true,
    hardness: 0.2,
    minTier: 0,
    sound: 'leaves',
    tiles: { top: TILE.BIRCH_LEAVES, bottom: TILE.BIRCH_LEAVES, side: TILE.BIRCH_LEAVES },
    particleColor: 0x62a84a,
    scoreValue: 6,
  },
  [BlockType.SAND]: {
    id: BlockType.SAND,
    name: 'Sand',
    solid: true,
    opaqueCube: true,
    hardness: 0.34,
    minTier: 0,
    sound: 'dirt',
    tiles: { top: TILE.SAND, bottom: TILE.SAND, side: TILE.SAND },
    particleColor: 0xe3cf94,
    dropResource: 'sand',
    dropCount: 1,
    scoreValue: 10,
  },
  [BlockType.SANDSTONE]: {
    id: BlockType.SANDSTONE,
    name: 'Sandstone',
    solid: true,
    opaqueCube: true,
    hardness: 0.68,
    minTier: 0,
    sound: 'stone',
    tiles: { top: TILE.SANDSTONE_TOP, bottom: TILE.SANDSTONE_TOP, side: TILE.SANDSTONE_SIDE },
    particleColor: 0xd8c284,
    dropResource: 'sand',
    dropCount: 1,
    scoreValue: 14,
  },
  [BlockType.WATER]: {
    id: BlockType.WATER,
    name: 'Water',
    solid: false,
    opaqueCube: false,
    isWater: true,
    hardness: Infinity,
    minTier: 99,
    sound: 'dirt',
    tiles: { top: TILE.WATER, bottom: TILE.WATER, side: TILE.WATER },
    particleColor: 0x3b9be8,
  },
  [BlockType.COAL_ORE]: {
    id: BlockType.COAL_ORE,
    name: 'Coal Ore',
    solid: true,
    opaqueCube: true,
    hardness: 0.85,
    minTier: 0,
    sound: 'ore',
    tiles: { top: TILE.COAL_ORE, bottom: TILE.COAL_ORE, side: TILE.COAL_ORE },
    particleColor: 0x2c2f34,
    dropResource: 'coal',
    dropCount: 2,
    scoreValue: 40,
  },
  [BlockType.IRON_ORE]: {
    id: BlockType.IRON_ORE,
    name: 'Iron Ore',
    solid: true,
    opaqueCube: true,
    hardness: 0.96,
    minTier: 0,
    sound: 'ore',
    tiles: { top: TILE.IRON_ORE, bottom: TILE.IRON_ORE, side: TILE.IRON_ORE },
    particleColor: 0xd7b398,
    dropResource: 'iron',
    dropCount: 1,
    scoreValue: 65,
  },
  [BlockType.GOLD_ORE]: {
    id: BlockType.GOLD_ORE,
    name: 'Gold Ore',
    solid: true,
    opaqueCube: true,
    hardness: 1.15,
    minTier: 1,
    sound: 'ore',
    tiles: { top: TILE.GOLD_ORE, bottom: TILE.GOLD_ORE, side: TILE.GOLD_ORE },
    particleColor: 0xf7cf47,
    dropResource: 'gold',
    dropCount: 1,
    scoreValue: 110,
  },
  [BlockType.DIAMOND_ORE]: {
    id: BlockType.DIAMOND_ORE,
    name: 'Diamond Ore',
    solid: true,
    opaqueCube: true,
    hardness: 1.45,
    minTier: 1,
    sound: 'ore',
    tiles: { top: TILE.DIAMOND_ORE, bottom: TILE.DIAMOND_ORE, side: TILE.DIAMOND_ORE },
    particleColor: 0x4deef2,
    dropResource: 'diamond',
    dropCount: 1,
    scoreValue: 220,
  },
  [BlockType.REDSTONE_ORE]: {
    id: BlockType.REDSTONE_ORE,
    name: 'Redstone Ore',
    solid: true,
    opaqueCube: true,
    hardness: 1.2,
    minTier: 1,
    sound: 'ore',
    tiles: { top: TILE.REDSTONE_ORE, bottom: TILE.REDSTONE_ORE, side: TILE.REDSTONE_ORE },
    particleColor: 0xe83232,
    dropResource: 'redstone',
    dropCount: 1,
    scoreValue: 140,
  },
  [BlockType.OBSIDIAN]: {
    id: BlockType.OBSIDIAN,
    name: 'Obsidian',
    solid: true,
    opaqueCube: true,
    hardness: 2.2,
    minTier: 2,
    sound: 'stone',
    tiles: { top: TILE.OBSIDIAN, bottom: TILE.OBSIDIAN, side: TILE.OBSIDIAN },
    particleColor: 0x3b2459,
    dropResource: 'obsidian',
    dropCount: 1,
    scoreValue: 180,
  },
  [BlockType.GLOWSTONE]: {
    id: BlockType.GLOWSTONE,
    name: 'Glowstone',
    solid: true,
    opaqueCube: true,
    hardness: 0.45,
    minTier: 0,
    sound: 'ore',
    tiles: { top: TILE.GLOWSTONE, bottom: TILE.GLOWSTONE, side: TILE.GLOWSTONE },
    particleColor: 0xffd76b,
    dropResource: 'glowstone',
    dropCount: 1,
    scoreValue: 45,
  },
  [BlockType.CRAFTING_TABLE]: {
    id: BlockType.CRAFTING_TABLE,
    name: 'Crafting Table',
    solid: true,
    opaqueCube: true,
    hardness: Infinity,
    minTier: 99,
    sound: 'wood',
    tiles: { top: TILE.CRAFTING_TOP, bottom: TILE.OAK_PLANKS, side: TILE.CRAFTING_SIDE },
    particleColor: 0xa67443,
  },
  [BlockType.TNT]: {
    id: BlockType.TNT,
    name: 'TNT',
    solid: true,
    opaqueCube: true,
    hardness: 0.05,
    minTier: 0,
    sound: 'dirt',
    tiles: { top: TILE.TNT_TOP, bottom: TILE.TNT_BOTTOM, side: TILE.TNT_SIDE },
    particleColor: 0xd93a2b,
    scoreValue: 50,
  },
  [BlockType.SLIME]: {
    id: BlockType.SLIME,
    name: 'Slime Block',
    solid: true,
    opaqueCube: true,
    hardness: 0.3,
    minTier: 0,
    sound: 'slime',
    tiles: { top: TILE.SLIME, bottom: TILE.SLIME, side: TILE.SLIME },
    particleColor: 0x76d658,
    dropResource: 'slime',
    dropCount: 1,
    scoreValue: 30,
    bouncy: true,
  },
  [BlockType.BRICK]: {
    id: BlockType.BRICK,
    name: 'Bricks',
    solid: true,
    opaqueCube: true,
    hardness: 0.85,
    minTier: 0,
    sound: 'stone',
    tiles: { top: TILE.BRICK, bottom: TILE.BRICK, side: TILE.BRICK },
    particleColor: 0xa84c3d,
    dropResource: 'cobble',
    dropCount: 1,
    scoreValue: 18,
  },
  [BlockType.MOSSY_COBBLE]: {
    id: BlockType.MOSSY_COBBLE,
    name: 'Mossy Cobble',
    solid: true,
    opaqueCube: true,
    hardness: 0.78,
    minTier: 0,
    sound: 'stone',
    tiles: { top: TILE.MOSSY_COBBLE, bottom: TILE.MOSSY_COBBLE, side: TILE.MOSSY_COBBLE },
    particleColor: 0x5c8552,
    dropResource: 'cobble',
    dropCount: 1,
    scoreValue: 16,
  },
  [BlockType.BEDROCK]: {
    id: BlockType.BEDROCK,
    name: 'Bedrock',
    solid: true,
    opaqueCube: true,
    hardness: Infinity,
    minTier: 99,
    sound: 'stone',
    tiles: { top: TILE.BEDROCK, bottom: TILE.BEDROCK, side: TILE.BEDROCK },
    particleColor: 0x35373b,
  },
  [BlockType.GOLD_BLOCK]: {
    id: BlockType.GOLD_BLOCK,
    name: 'Gold Block',
    solid: true,
    opaqueCube: true,
    hardness: 1.05,
    minTier: 1,
    sound: 'ore',
    tiles: { top: TILE.GOLD_BLOCK, bottom: TILE.GOLD_BLOCK, side: TILE.GOLD_BLOCK },
    particleColor: 0xffd740,
    dropResource: 'gold',
    dropCount: 3,
    scoreValue: 260,
  },
  [BlockType.TORCH]: {
    id: BlockType.TORCH,
    name: 'Torch',
    solid: false,
    opaqueCube: false,
    isProp: true,
    hardness: 0.12,
    minTier: 0,
    sound: 'wood',
    tiles: { top: TILE.TORCH_FACE, bottom: TILE.TORCH_FACE, side: TILE.TORCH_FACE },
    particleColor: 0xffb845,
    dropResource: 'torch',
    dropCount: 1,
    scoreValue: 5,
  },
  [BlockType.FLOWER_RED]: {
    id: BlockType.FLOWER_RED,
    name: 'Poppy',
    solid: false,
    opaqueCube: false,
    isProp: true,
    hardness: 0.1,
    minTier: 0,
    sound: 'leaves',
    tiles: { top: TILE.FLOWER_RED, bottom: TILE.FLOWER_RED, side: TILE.FLOWER_RED },
    particleColor: 0xe33d3d,
    scoreValue: 12,
  },
  [BlockType.FLOWER_YELLOW]: {
    id: BlockType.FLOWER_YELLOW,
    name: 'Dandelion',
    solid: false,
    opaqueCube: false,
    isProp: true,
    hardness: 0.1,
    minTier: 0,
    sound: 'leaves',
    tiles: { top: TILE.FLOWER_RED, bottom: TILE.FLOWER_RED, side: TILE.FLOWER_RED },
    particleColor: 0xf7d840,
    scoreValue: 12,
  },
  [BlockType.CHEST]: {
    id: BlockType.CHEST,
    name: 'Treasure Chest',
    solid: true,
    opaqueCube: true,
    hardness: Infinity,
    minTier: 99,
    sound: 'wood',
    tiles: { top: TILE.CHEST_TOP, bottom: TILE.CHEST_TOP, side: TILE.CHEST_SIDE, front: TILE.CHEST_FRONT },
    particleColor: 0xc28a3e,
  },
  [BlockType.PORTAL_FRAME]: {
    id: BlockType.PORTAL_FRAME,
    name: 'Obsidian Portal',
    solid: true,
    opaqueCube: true,
    hardness: Infinity,
    minTier: 99,
    sound: 'stone',
    tiles: { top: TILE.PORTAL_TOP, bottom: TILE.OBSIDIAN, side: TILE.PORTAL_FRAME },
    particleColor: 0x8f4df2,
  },
};

export interface PickaxeTierInfo {
  tier: 0 | 1 | 2;
  name: string;
  shortName: string;
  mineSpeed: number;
  damage: number;
  knockback: number;
  headHex: string;
  accentHex: string;
}

export const PICKAXE_TIERS: readonly PickaxeTierInfo[] = [
  {
    tier: 0,
    name: 'Wooden Pickaxe',
    shortName: 'Wood',
    mineSpeed: 1.0,
    damage: 28,
    knockback: 7.5,
    headHex: '#b3834a',
    accentHex: '#d4a66a',
  },
  {
    tier: 1,
    name: 'Iron Pickaxe',
    shortName: 'Iron',
    mineSpeed: 1.9,
    damage: 48,
    knockback: 10.5,
    headHex: '#d6dde4',
    accentHex: '#f0f5fa',
  },
  {
    tier: 2,
    name: 'Diamond Pickaxe',
    shortName: 'Diamond',
    mineSpeed: 3.1,
    damage: 80,
    knockback: 13.5,
    headHex: '#3de6ee',
    accentHex: '#92fbff',
  },
];

export interface HotbarSlotDef {
  slotIndex: number;
  keyLabel: string;
  label: string;
  kind: 'pickaxe' | 'block';
  blockType?: BlockType;
  resourceKey?: ResourceKey;
}

export const HOTBAR_SLOTS: readonly HotbarSlotDef[] = [
  { slotIndex: 0, keyLabel: '1', label: 'Pickaxe', kind: 'pickaxe' },
  { slotIndex: 1, keyLabel: '2', label: 'Grass', kind: 'block', blockType: BlockType.GRASS, resourceKey: 'grass' },
  { slotIndex: 2, keyLabel: '3', label: 'Planks', kind: 'block', blockType: BlockType.OAK_PLANKS, resourceKey: 'planks' },
  { slotIndex: 3, keyLabel: '4', label: 'Cobble', kind: 'block', blockType: BlockType.COBBLESTONE, resourceKey: 'cobble' },
  { slotIndex: 4, keyLabel: '5', label: 'Torch', kind: 'block', blockType: BlockType.TORCH, resourceKey: 'torch' },
  { slotIndex: 5, keyLabel: '6', label: 'Glowstone', kind: 'block', blockType: BlockType.GLOWSTONE, resourceKey: 'glowstone' },
  { slotIndex: 6, keyLabel: '7', label: 'Slime Pad', kind: 'block', blockType: BlockType.SLIME, resourceKey: 'slime' },
  { slotIndex: 7, keyLabel: '8', label: 'TNT', kind: 'block', blockType: BlockType.TNT, resourceKey: 'tnt' },
];

export interface CraftRecipe {
  id: string;
  title: string;
  subtitle: string;
  accent: string;
  cost: Partial<Record<ResourceKey, number>>;
  requiresPickaxeTier?: number;
  maxPickaxeTier?: number;
  upgradesPickaxeTo?: 1 | 2;
  healsFull?: boolean;
  grant?: Partial<Record<ResourceKey, number>>;
  scoreBonus: number;
}

export const CRAFT_RECIPES: readonly CraftRecipe[] = [
  {
    id: 'iron-pickaxe',
    title: 'Iron Pickaxe',
    subtitle: 'Mines Diamond, Gold & Redstone',
    accent: '#dce5ee',
    cost: { wood: 3, iron: 3 },
    maxPickaxeTier: 0,
    upgradesPickaxeTo: 1,
    scoreBonus: 400,
  },
  {
    id: 'diamond-pickaxe',
    title: 'Diamond Pickaxe',
    subtitle: 'Blazing speed + mines Obsidian',
    accent: '#49ecf4',
    cost: { wood: 2, diamond: 3 },
    requiresPickaxeTier: 1,
    maxPickaxeTier: 1,
    upgradesPickaxeTo: 2,
    scoreBonus: 750,
  },
  {
    id: 'craft-planks',
    title: 'Oak Planks ×6',
    subtitle: 'Bridges & ramps',
    accent: '#c99b63',
    cost: { wood: 1 },
    grant: { planks: 6 },
    scoreBonus: 35,
  },
  {
    id: 'craft-torches',
    title: 'Torches ×6',
    subtitle: 'Lights caves & deters Creepers',
    accent: '#ffbd4a',
    cost: { wood: 1, coal: 1 },
    grant: { torch: 6 },
    scoreBonus: 50,
  },
  {
    id: 'craft-glowstone',
    title: 'Glowstone ×3',
    subtitle: 'Radiant building block',
    accent: '#ffe074',
    cost: { gold: 1 },
    grant: { glowstone: 3 },
    scoreBonus: 70,
  },
  {
    id: 'craft-slime',
    title: 'Slime Pad ×2',
    subtitle: 'High-bounce launch block',
    accent: '#76e058',
    cost: { grass: 2, iron: 1 },
    grant: { slime: 2 },
    scoreBonus: 65,
  },
  {
    id: 'craft-tnt',
    title: 'TNT ×2',
    subtitle: 'Blasts craters & reveals ore',
    accent: '#eb4d3d',
    cost: { sand: 2, redstone: 1 },
    grant: { tnt: 2 },
    scoreBonus: 85,
  },
  {
    id: 'golden-apple',
    title: 'Golden Apple',
    subtitle: 'Restores all 5 Hearts',
    accent: '#ffdf4d',
    cost: { gold: 1 },
    healsFull: true,
    scoreBonus: 120,
  },
];

export type Inventory = Record<ResourceKey, number>;

export function createStartingInventory(): Inventory {
  return {
    wood: 2,
    cobble: 14,
    grass: 10,
    planks: 18,
    sand: 4,
    coal: 2,
    iron: 0,
    gold: 0,
    redstone: 0,
    diamond: 0,
    obsidian: 0,
    torch: 8,
    glowstone: 4,
    slime: 3,
    tnt: 2,
  };
}

export function gridToWorldX(gx: number): number {
  return gx - HALF_X + 0.5;
}

export function gridToWorldZ(gz: number): number {
  return gz - HALF_Z + 0.5;
}

export function worldToGridX(wx: number): number {
  return Math.floor(wx + HALF_X);
}

export function worldToGridZ(wz: number): number {
  return Math.floor(wz + HALF_Z);
}
