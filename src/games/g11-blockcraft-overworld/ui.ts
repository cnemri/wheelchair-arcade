import {
  CRAFT_RECIPES,
  HOTBAR_SLOTS,
  PICKAXE_TIERS,
  QUEST_DIAMONDS_REQUIRED,
  QUEST_REDSTONE_REQUIRED,
  type CraftRecipe,
  type Inventory,
  type ResourceKey,
} from './constants';
import type { VoxelTexturePack } from './textures';

export interface VoxelUiState {
  selectedSlot: number;
  pickaxeTier: 0 | 1 | 2;
  hp: number;
  maxHp: number;
  inventory: Inventory;
  portalIgnited: boolean;
  promptText: string;
  timeLabel: string;
  timeIcon: 'sun' | 'sunset' | 'moon';
  craftOpen: boolean;
}

export interface VoxelUiCallbacks {
  onSelectSlot: (slotIndex: number) => void;
  onToggleCraft: () => void;
  onCraftRecipe: (recipeId: string) => void;
  onCycleTime: () => void;
}

export interface VoxelUi {
  update(state: VoxelUiState): void;
  dispose(): void;
}

const STYLE_ID = 'mc-blockcraft-hud-styles';

const STYLES = /* css */ `
.mc-hud-wrap {
  position: absolute;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  z-index: 16;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  max-width: calc(100vw - 24px);
}

.mc-prompt-pill {
  padding: 5px 14px;
  border-radius: 999px;
  background: rgba(14, 18, 16, 0.84);
  border: 1px solid rgba(124, 214, 96, 0.42);
  color: #f4f7ec;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.36);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  white-space: nowrap;
  transition: opacity 0.16s ease;
}

.mc-prompt-pill.is-empty {
  opacity: 0;
  visibility: hidden;
}

.mc-craft-drawer {
  pointer-events: auto;
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 14px;
  background: rgba(17, 20, 18, 0.92);
  border: 2px solid rgba(206, 172, 108, 0.45);
  box-shadow: 0 18px 42px rgba(0, 0, 0, 0.56);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  max-width: 660px;
}

.mc-craft-drawer.is-hidden {
  display: none;
}

.mc-craft-header {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 2px;
  padding: 0 2px;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #e6c67e;
}

.mc-craft-close {
  border: none;
  background: rgba(255, 255, 255, 0.08);
  color: #f4f1ea;
  border-radius: 6px;
  padding: 2px 8px;
  font-size: 10.5px;
  font-weight: 600;
}

.mc-craft-close:hover {
  background: rgba(255, 255, 255, 0.16);
}

.mc-recipe-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-width: 146px;
  padding: 7px 10px;
  border-radius: 9px;
  border: 1px solid rgba(244, 241, 234, 0.14);
  background: rgba(255, 255, 255, 0.04);
  color: #f5f2ea;
  text-align: left;
  transition: transform 0.12s ease, border-color 0.14s ease, background 0.14s ease;
}

.mc-recipe-btn.can-craft {
  border-color: color-mix(in srgb, var(--rec-accent, #7cd660) 68%, white 18%);
  background: color-mix(in srgb, var(--rec-accent, #7cd660) 15%, rgba(20, 26, 22, 0.8));
}

.mc-recipe-btn.can-craft:hover {
  transform: translateY(-2px);
  background: color-mix(in srgb, var(--rec-accent, #7cd660) 24%, rgba(20, 26, 22, 0.85));
}

.mc-recipe-btn:disabled {
  opacity: 0.48;
  cursor: default;
}

.mc-recipe-title {
  font-size: 12px;
  font-weight: 700;
  color: #fbf8f1;
}

.mc-recipe-sub {
  font-size: 10px;
  color: rgba(244, 241, 234, 0.68);
}

.mc-recipe-cost {
  margin-top: 2px;
  font-family: var(--font-mono, monospace);
  font-size: 10px;
  color: var(--rec-accent, #e6c67e);
}

.mc-status-strip {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 4px;
}

.mc-hearts {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 9px;
  border-radius: 9px;
  background: rgba(14, 17, 16, 0.74);
  border: 1px solid rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(12px);
}

.mc-heart-svg {
  width: 16px;
  height: 16px;
  image-rendering: pixelated;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.65));
}

.mc-pouch {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 4px 11px;
  border-radius: 9px;
  background: rgba(14, 17, 16, 0.76);
  border: 1px solid rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(12px);
  font-family: var(--font-mono, monospace);
  font-size: 11px;
  color: #f4f1ea;
}

.mc-pouch-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.mc-swatch {
  width: 9px;
  height: 9px;
  border-radius: 2px;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4), 0 1px 2px rgba(0, 0, 0, 0.6);
}

.mc-hotbar-row {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px;
  border-radius: 12px;
  background: rgba(18, 21, 20, 0.84);
  border: 2px solid rgba(226, 232, 220, 0.22);
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}

.mc-slot {
  position: relative;
  width: 50px;
  height: 50px;
  padding: 0;
  border-radius: 7px;
  border: 2px solid rgba(255, 255, 255, 0.12);
  background: linear-gradient(180deg, rgba(44, 48, 46, 0.76) 0%, rgba(24, 27, 26, 0.88) 100%);
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.1s ease, border-color 0.12s ease, box-shadow 0.12s ease;
}

.mc-slot:hover {
  border-color: rgba(255, 255, 255, 0.36);
  transform: translateY(-2px);
}

.mc-slot.is-active {
  border-color: #f7f4eb;
  box-shadow: 0 0 0 2px rgba(96, 198, 78, 0.68), 0 6px 16px rgba(0, 0, 0, 0.45);
  background: linear-gradient(180deg, rgba(66, 82, 64, 0.9) 0%, rgba(30, 38, 30, 0.95) 100%);
  transform: translateY(-3px);
}

.mc-slot.is-empty {
  opacity: 0.46;
}

.mc-slot-icon {
  width: 34px;
  height: 34px;
  image-rendering: pixelated;
  pointer-events: none;
}

.mc-slot-key {
  position: absolute;
  top: 2px;
  left: 4px;
  font-family: var(--font-mono, monospace);
  font-size: 9px;
  font-weight: 700;
  color: rgba(244, 241, 234, 0.64);
  text-shadow: 0 1px 2px #000;
}

.mc-slot-count {
  position: absolute;
  right: 4px;
  bottom: 2px;
  font-family: var(--font-mono, monospace);
  font-size: 10.5px;
  font-weight: 700;
  color: #ffffff;
  text-shadow: 0 1px 2px #000, 1px 1px 0 #000;
}

.mc-slot-tier {
  position: absolute;
  bottom: 2px;
  left: 50%;
  transform: translateX(-50%);
  font-family: var(--font-mono, monospace);
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  padding: 0 4px;
  border-radius: 3px;
  background: rgba(0, 0, 0, 0.65);
  color: #eafcff;
  white-space: nowrap;
}

.mc-divider {
  width: 1px;
  height: 36px;
  background: rgba(244, 241, 234, 0.14);
  margin: 0 2px;
}

.mc-util-btn {
  position: relative;
  height: 50px;
  min-width: 54px;
  padding: 0 9px;
  border-radius: 7px;
  border: 2px solid rgba(244, 241, 234, 0.16);
  background: rgba(34, 38, 36, 0.82);
  color: #f4f1ea;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  font-size: 10px;
  font-weight: 700;
  transition: transform 0.12s ease, border-color 0.14s ease, background 0.14s ease;
}

.mc-util-btn:hover {
  border-color: rgba(244, 241, 234, 0.42);
  transform: translateY(-2px);
}

.mc-util-btn.has-upgrade {
  border-color: #ffd85c;
  background: linear-gradient(180deg, rgba(112, 84, 26, 0.85) 0%, rgba(56, 42, 16, 0.92) 100%);
  box-shadow: 0 0 18px rgba(255, 214, 72, 0.35);
}

.mc-util-glyph {
  font-size: 15px;
  line-height: 1;
}

.mc-util-key {
  font-family: var(--font-mono, monospace);
  font-size: 8.5px;
  opacity: 0.72;
}

.mc-upgrade-dot {
  position: absolute;
  top: 4px;
  right: 4px;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #ffe05c;
  box-shadow: 0 0 8px #ffe05c;
}

@media (max-width: 900px) {
  .mc-slot {
    width: 40px;
    height: 40px;
  }
  .mc-slot-icon {
    width: 26px;
    height: 26px;
  }
  .mc-util-btn {
    height: 40px;
    min-width: 44px;
    padding: 0 6px;
  }
}
`;

function heartSvg(fillMode: 'full' | 'half' | 'empty'): string {
  const fullCol = '#e63244';
  const hiCol = '#ff8b96';
  const emptyCol = '#2a2225';
  const rightCol = fillMode === 'full' ? fullCol : emptyCol;
  const leftCol = fillMode === 'empty' ? emptyCol : fullCol;
  return `<svg class="mc-heart-svg" viewBox="0 0 9 9" xmlns="http://www.w3.org/2000/svg">
    <path d="M1 1h2v1h1v1h1V2h1V1h2v1h1v3H8v1H7v1H6v1H5v1H4V8H3V7H2V6H1V5H0V2h1V1z" fill="#130d10"/>
    <path d="M1 2h2v1h1v1h1v4H4V7H3V6H2V5H1V2z" fill="${leftCol}"/>
    <path d="M5 4h0V3h1V2h2v3H7v1H6v1H5V4z" fill="${rightCol}"/>
    ${fillMode !== 'empty' ? `<rect x="2" y="2" width="1" height="1" fill="${hiCol}"/>` : ''}
  </svg>`;
}

export function canCraftRecipe(
  recipe: CraftRecipe,
  inventory: Inventory,
  pickaxeTier: number,
): boolean {
  if (recipe.requiresPickaxeTier !== undefined && pickaxeTier < recipe.requiresPickaxeTier) {
    return false;
  }
  if (recipe.maxPickaxeTier !== undefined && pickaxeTier > recipe.maxPickaxeTier) {
    return false;
  }
  for (const [k, qty] of Object.entries(recipe.cost)) {
    if ((inventory[k as ResourceKey] ?? 0) < (qty ?? 0)) return false;
  }
  return true;
}

function formatRecipeCost(cost: Partial<Record<ResourceKey, number>>): string {
  const labels: Record<ResourceKey, string> = {
    wood: 'Wood',
    cobble: 'Cobble',
    grass: 'Grass',
    planks: 'Planks',
    sand: 'Sand',
    coal: 'Coal',
    iron: 'Iron',
    gold: 'Gold',
    redstone: 'Redstone',
    diamond: 'Diamond',
    obsidian: 'Obsidian',
    torch: 'Torch',
    glowstone: 'Glow',
    slime: 'Slime',
    tnt: 'TNT',
  };
  return Object.entries(cost)
    .map(([k, v]) => `${v} ${labels[k as ResourceKey] ?? k}`)
    .join(' + ');
}

export function createVoxelUi(
  container: HTMLElement,
  textures: VoxelTexturePack,
  callbacks: VoxelUiCallbacks,
): VoxelUi {
  let styleEl = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  const createdStyle = !styleEl;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = STYLE_ID;
    styleEl.textContent = STYLES;
    document.head.appendChild(styleEl);
  }

  const wrap = document.createElement('div');
  wrap.className = 'mc-hud-wrap';

  const promptEl = document.createElement('div');
  promptEl.className = 'mc-prompt-pill is-empty';

  const craftDrawer = document.createElement('div');
  craftDrawer.className = 'mc-craft-drawer is-hidden';

  const statusStrip = document.createElement('div');
  statusStrip.className = 'mc-status-strip';

  const heartsEl = document.createElement('div');
  heartsEl.className = 'mc-hearts';

  const pouchEl = document.createElement('div');
  pouchEl.className = 'mc-pouch';
  statusStrip.append(heartsEl, pouchEl);

  const hotbarRow = document.createElement('div');
  hotbarRow.className = 'mc-hotbar-row';

  const slotButtons: HTMLButtonElement[] = [];
  const slotIcons: HTMLImageElement[] = [];
  const slotCounts: HTMLSpanElement[] = [];
  let pickaxeTierBadge: HTMLSpanElement | null = null;

  for (const slot of HOTBAR_SLOTS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mc-slot';
    btn.title = `[${slot.keyLabel}] ${slot.label}`;

    const keySpan = document.createElement('span');
    keySpan.className = 'mc-slot-key';
    keySpan.textContent = slot.keyLabel;

    const img = document.createElement('img');
    img.className = 'mc-slot-icon';
    img.alt = slot.label;
    img.src =
      slot.kind === 'pickaxe'
        ? textures.pickaxeIcons[0]
        : (slot.blockType !== undefined ? textures.hotbarBlockIcons[slot.blockType] : '') ?? '';

    const countSpan = document.createElement('span');
    countSpan.className = 'mc-slot-count';

    btn.append(keySpan, img, countSpan);

    if (slot.kind === 'pickaxe') {
      const tierSpan = document.createElement('span');
      tierSpan.className = 'mc-slot-tier';
      tierSpan.textContent = 'Wood';
      btn.appendChild(tierSpan);
      pickaxeTierBadge = tierSpan;
      countSpan.style.display = 'none';
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onSelectSlot(slot.slotIndex);
    });

    slotButtons.push(btn);
    slotIcons.push(img);
    slotCounts.push(countSpan);
    hotbarRow.appendChild(btn);
  }

  const divider = document.createElement('div');
  divider.className = 'mc-divider';
  hotbarRow.appendChild(divider);

  const craftBtn = document.createElement('button');
  craftBtn.type = 'button';
  craftBtn.className = 'mc-util-btn';
  craftBtn.title = 'Open Crafting Bench [C]';
  craftBtn.innerHTML = `<span class="mc-util-glyph">⚒</span><span>Craft</span><span class="mc-util-key">C</span>`;
  craftBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onToggleCraft();
  });

  const timeBtn = document.createElement('button');
  timeBtn.type = 'button';
  timeBtn.className = 'mc-util-btn';
  timeBtn.title = 'Switch Time of Day [T]';
  timeBtn.innerHTML = `<span class="mc-util-glyph">☀</span><span class="mc-time-txt">Day</span><span class="mc-util-key">T</span>`;
  timeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    callbacks.onCycleTime();
  });

  hotbarRow.append(craftBtn, timeBtn);
  wrap.append(promptEl, craftDrawer, statusStrip, hotbarRow);
  container.appendChild(wrap);

  // Event delegation for craft drawer buttons
  craftDrawer.addEventListener('click', (e) => {
    e.stopPropagation();
    const closeBtn = (e.target as HTMLElement).closest('.mc-craft-close');
    if (closeBtn) {
      callbacks.onToggleCraft();
      return;
    }
    const recBtn = (e.target as HTMLElement).closest('button[data-recipe]') as HTMLButtonElement | null;
    if (recBtn && !recBtn.disabled && recBtn.dataset.recipe) {
      callbacks.onCraftRecipe(recBtn.dataset.recipe);
    }
  });

  let lastCraftSig = '';
  let lastHeartsSig = '';

  const update = (state: VoxelUiState) => {
    // 1. Prompt pill
    if (state.promptText) {
      promptEl.textContent = state.promptText;
      promptEl.classList.remove('is-empty');
    } else {
      promptEl.classList.add('is-empty');
    }

    // 2. Pixel Heart Bar (5 hearts = 10 HP)
    const heartSig = `${state.hp}/${state.maxHp}`;
    if (heartSig !== lastHeartsSig) {
      lastHeartsSig = heartSig;
      const totalHearts = Math.ceil(state.maxHp / 2);
      let html = '';
      for (let i = 0; i < totalHearts; i++) {
        const hpForHeart = state.hp - i * 2;
        const mode = hpForHeart >= 2 ? 'full' : hpForHeart === 1 ? 'half' : 'empty';
        html += heartSvg(mode);
      }
      heartsEl.innerHTML = html;
    }

    // 3. Compact Ore Pouch
    const inv = state.inventory;
    pouchEl.innerHTML = `
      <span class="mc-pouch-item" title="Wood"><span class="mc-swatch" style="background:#8a6239"></span>${inv.wood}</span>
      <span class="mc-pouch-item" title="Iron Ore"><span class="mc-swatch" style="background:#dbb99b"></span>${inv.iron}</span>
      <span class="mc-pouch-item" title="Redstone (Need ${QUEST_REDSTONE_REQUIRED})"><span class="mc-swatch" style="background:#ef3535"></span>${inv.redstone}/${QUEST_REDSTONE_REQUIRED}</span>
      <span class="mc-pouch-item" title="Diamonds (Need ${QUEST_DIAMONDS_REQUIRED})"><span class="mc-swatch" style="background:#41ecf5"></span>${inv.diamond}/${QUEST_DIAMONDS_REQUIRED}</span>
      <span class="mc-pouch-item" title="Gold"><span class="mc-swatch" style="background:#ffd43b"></span>${inv.gold}</span>
    `;

    // 4. Hotbar slots
    for (let i = 0; i < HOTBAR_SLOTS.length; i++) {
      const slot = HOTBAR_SLOTS[i];
      const btn = slotButtons[i];
      btn.classList.toggle('is-active', state.selectedSlot === i);
      if (slot.kind === 'pickaxe') {
        const tierInfo = PICKAXE_TIERS[state.pickaxeTier];
        slotIcons[i].src = textures.pickaxeIcons[state.pickaxeTier];
        if (pickaxeTierBadge) {
          pickaxeTierBadge.textContent = tierInfo.shortName;
          pickaxeTierBadge.style.color = tierInfo.accentHex;
        }
        btn.classList.remove('is-empty');
      } else if (slot.resourceKey) {
        const qty = inv[slot.resourceKey] ?? 0;
        slotCounts[i].textContent = String(qty);
        btn.classList.toggle('is-empty', qty <= 0);
      }
    }

    // 5. Craft button highlight when a pickaxe upgrade is ready!
    const upgradeAvailable = CRAFT_RECIPES.some(
      (r) => r.upgradesPickaxeTo !== undefined && canCraftRecipe(r, inv, state.pickaxeTier),
    );
    craftBtn.classList.toggle('has-upgrade', upgradeAvailable);
    const existingDot = craftBtn.querySelector('.mc-upgrade-dot');
    if (upgradeAvailable && !existingDot) {
      const dot = document.createElement('span');
      dot.className = 'mc-upgrade-dot';
      craftBtn.appendChild(dot);
    } else if (!upgradeAvailable && existingDot) {
      existingDot.remove();
    }

    // 6. Time of Day toggle button
    const glyphEl = timeBtn.querySelector('.mc-util-glyph');
    const txtEl = timeBtn.querySelector('.mc-time-txt');
    if (glyphEl) {
      glyphEl.textContent =
        state.timeIcon === 'sun' ? '☀' : state.timeIcon === 'sunset' ? '🌇' : '🌙';
    }
    if (txtEl) txtEl.textContent = state.timeLabel;

    // 7. Crafting Bench Drawer
    craftDrawer.classList.toggle('is-hidden', !state.craftOpen);
    if (state.craftOpen) {
      const sig = `${state.pickaxeTier}:${inv.wood}:${inv.iron}:${inv.diamond}:${inv.coal}:${inv.gold}:${inv.sand}:${inv.redstone}:${inv.grass}`;
      if (sig !== lastCraftSig) {
        lastCraftSig = sig;
        const visibleRecipes = CRAFT_RECIPES.filter((r) => {
          if (r.maxPickaxeTier !== undefined && state.pickaxeTier > r.maxPickaxeTier) return false;
          return true;
        });
        craftDrawer.innerHTML = `
          <div class="mc-craft-header">
            <span>Crafting Bench · ${PICKAXE_TIERS[state.pickaxeTier].name}</span>
            <button type="button" class="mc-craft-close">Close [C]</button>
          </div>
          ${visibleRecipes
            .map((r) => {
              const ok = canCraftRecipe(r, inv, state.pickaxeTier);
              return `
                <button
                  type="button"
                  class="mc-recipe-btn${ok ? ' can-craft' : ''}"
                  style="--rec-accent:${r.accent}"
                  data-recipe="${r.id}"
                  ${ok ? '' : 'disabled'}
                >
                  <span class="mc-recipe-title">${r.title}</span>
                  <span class="mc-recipe-sub">${r.subtitle}</span>
                  <span class="mc-recipe-cost">${formatRecipeCost(r.cost)}</span>
                </button>
              `;
            })
            .join('')}
        `;
      }
    } else {
      lastCraftSig = '';
    }
  };

  return {
    update,
    dispose() {
      wrap.remove();
      if (createdStyle && styleEl && styleEl.parentNode) {
        styleEl.remove();
      }
    },
  };
}
