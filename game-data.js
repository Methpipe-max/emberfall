// Emberfall game data: towns, skills, tools, items, training spots.
// Levels are unlimited. Past each skill's top spot, Mastery tiers keep
// generating forever at higher and higher level requirements.
'use strict';

const SKILLS = ['Woodcutting', 'Mining', 'Fishing', 'Cooking', 'Combat', 'Thieving', 'Farming', 'Smithing', 'Alchemy'];
// Each skill has its own base timer (seconds) before level/gear/member reductions. Floor is 5s.
const SKILL_BASE_TIMER = {
  Woodcutting: 100, Mining: 110, Fishing: 95, Cooking: 80, Combat: 90,
  Thieving: 105, Farming: 115, Smithing: 100, Alchemy: 85,
};

const TOWNS = {
  emberfall: { name: 'Emberfall Market Town', desc: 'The market town. Old Tam buys almost anything, the jail is never empty, and the road to everywhere starts here.', skills: ['Thieving', 'Combat'], scene: ['#3a2b18', '#14100a', 'Market stalls and lantern light'] },
  oakmere: { name: 'Oakmere', desc: 'Tall oaks and tilled fields. Woodcutters and farmers work side by side.', skills: ['Woodcutting', 'Farming'], scene: ['#1e3a1e', '#0a140a', 'Oak trees and farmland'] },
  irondeep: { name: 'Irondeep', desc: 'Mines below, forges above. The whole town rings like a bell.', skills: ['Mining', 'Smithing'], scene: ['#33333d', '#101014', 'Mine shafts and forge smoke'] },
  willowfen: { name: 'Willowfen', desc: 'Quiet water under willow trees. Rod or net, the fish are waiting.', skills: ['Fishing'], scene: ['#16303a', '#08141a', 'Still water and willows'] },
  hearthmere: { name: 'Hearthmere', desc: 'Cookfires and herb gardens. Everything here smells like supper.', skills: ['Cooking', 'Alchemy'], scene: ['#3d2417', '#170d08', 'Cookfires and herb gardens'] },
  ashen: { name: 'Ashen Heights', desc: 'Burned hills where things with teeth still hunt. Bring food.', skills: ['Combat'], scene: ['#3d1a1a', '#170808', 'Ash, rock, and danger'] },
  sanctum: { name: 'Ember Sanctum', desc: 'Members only. Every skill can be trained in this one place, no travelling town to town.', skills: SKILLS.slice(), membersOnly: true, scene: ['#4a3208', '#1a1204', 'Golden ember light'] },
};
// Travel minutes between towns (before mount/member reductions). Sanctum is off Emberfall.
const ROADS = {
  emberfall: { oakmere: 3, irondeep: 4, willowfen: 3, hearthmere: 2, ashen: 5, sanctum: 1 },
  oakmere: { emberfall: 3, willowfen: 4, hearthmere: 4 },
  irondeep: { emberfall: 4, ashen: 4, hearthmere: 5 },
  willowfen: { emberfall: 3, oakmere: 4 },
  hearthmere: { emberfall: 2, oakmere: 4, irondeep: 5 },
  ashen: { emberfall: 5, irondeep: 4 },
  sanctum: { emberfall: 1 },
};

// Tool tiers. tier 0 = wooden starter. Emberforged (tier 5) is members-only.
const TIERS = ['Wooden', 'Bronze', 'Iron', 'Steel', 'Mithril', 'Emberforged'];
const TIER_LEVEL = [1, 5, 12, 25, 40, 1]; // level needed to hold (Emberforged needs membership instead)
const TOOL_KINDS = {
  axe: 'Woodcutting', pickaxe: 'Mining', rod: 'Fishing', net: 'Fishing',
  skillet: 'Cooking', blade: 'Combat', gloves: 'Thieving', hoe: 'Farming', hammer: 'Smithing',
};
const KIND_NAMES = { axe: 'Axe', pickaxe: 'Pickaxe', rod: 'Fishing Rod', net: 'Fishing Net', skillet: 'Skillet', blade: 'Blade', gloves: 'Gloves', hoe: 'Hoe', hammer: 'Hammer' };

// Items: value = base worth in gold. Old Tam buys at 1/4 (members 1/2), sells at 3x.
const ITEMS = {};
function defItem(id, name, value, extra = {}) { ITEMS[id] = Object.assign({ id, name, value }, extra); }

// Tools
for (const [kind, skill] of Object.entries(TOOL_KINDS)) {
  TIERS.forEach((tierName, tier) => {
    defItem(`${tierName.toLowerCase()}-${kind}`, `${tierName} ${KIND_NAMES[kind]}`, [15, 60, 180, 500, 1500, 4000][tier],
      { tool: kind, skill, tier, membersOnly: tier === 5 });
  });
}
// Gathered / made goods
const GOODS = [
  ['logs', 'Logs', 8], ['oak-logs', 'Oak Logs', 20], ['willow-logs', 'Willow Logs', 45], ['emberwood', 'Emberwood', 120],
  ['copper-ore', 'Copper Ore', 10], ['iron-ore', 'Iron Ore', 25], ['coal', 'Coal', 30], ['mithril-ore', 'Mithril Ore', 140],
  ['bronze-bar', 'Bronze Bar', 35], ['iron-bar', 'Iron Bar', 80], ['steel-bar', 'Steel Bar', 160], ['mithril-bar', 'Mithril Bar', 450],
  ['shrimp', 'Raw Shrimp', 6], ['anchovy', 'Raw Anchovy', 12], ['crab', 'Raw Crab', 25], ['trout', 'Raw Trout', 18], ['salmon', 'Raw Salmon', 40], ['shark', 'Raw Shark', 110],
  ['cooked-shrimp', 'Cooked Shrimp', 15], ['cooked-anchovy', 'Cooked Anchovy', 28], ['cooked-crab', 'Cooked Crab', 55],
  ['cooked-trout', 'Cooked Trout', 42], ['cooked-salmon', 'Cooked Salmon', 90], ['cooked-shark', 'Cooked Shark', 240],
  ['potato', 'Potato', 7], ['wheat', 'Wheat', 12], ['herbs', 'Herbs', 20], ['berries', 'Berries', 16],
  ['rat-tail', 'Rat Tail', 5], ['wolf-pelt', 'Wolf Pelt', 35], ['bear-claw', 'Bear Claw', 90], ['dragon-scale', 'Dragon Scale', 400],
  ['minor-tonic', 'Minor Tonic', 60], ['greater-tonic', 'Greater Tonic', 200], ['ember-elixir', 'Ember Elixir', 600],
];
for (const [id, name, value] of GOODS) defItem(id, name, value);
// Food heals
Object.assign(ITEMS['cooked-shrimp'], { heal: 4 }); Object.assign(ITEMS['cooked-anchovy'], { heal: 6 });
Object.assign(ITEMS['cooked-crab'], { heal: 10 }); Object.assign(ITEMS['cooked-trout'], { heal: 8 });
Object.assign(ITEMS['cooked-salmon'], { heal: 14 }); Object.assign(ITEMS['cooked-shark'], { heal: 26 });
Object.assign(ITEMS['potato'], { heal: 2 }); Object.assign(ITEMS['berries'], { heal: 3 });
Object.assign(ITEMS['minor-tonic'], { heal: 20, membersOnly: true });
Object.assign(ITEMS['greater-tonic'], { heal: 45, membersOnly: true });
Object.assign(ITEMS['ember-elixir'], { heal: 100, membersOnly: true });
// Armor (worn, separate from the one held item)
defItem('cloth-armor', 'Cloth Armor', 40, { armor: 1 });
defItem('leather-armor', 'Leather Armor', 160, { armor: 3 });
defItem('iron-armor', 'Iron Armor', 600, { armor: 6 });
defItem('steel-armor', 'Steel Armor', 1800, { armor: 10 });
defItem('mithril-armor', 'Mithril Armor', 5000, { armor: 16 });
defItem('emberforged-armor', 'Emberforged Armor', 12000, { armor: 24, membersOnly: true });
// Mounts (travel faster)
defItem('pony', 'Pony', 800, { mount: 0.75 });
defItem('horse', 'Horse', 2500, { mount: 0.55 });
defItem('ember-steed', 'Ember Steed', 9000, { mount: 0.35, membersOnly: true });

// Training spots. tool = held item kind required. minTier = tool tier needed.
// gives: [itemId, qty] (qty multiplied for net fishing / mastery). uses: consumed item.
// combat: enemy damage per fight. thieving: gold range + success chance.
const SPOTS = [
  // Woodcutting (Oakmere)
  { id: 'chop-pine', skill: 'Woodcutting', town: 'oakmere', name: 'Chop Pine', level: 1, tool: 'axe', minTier: 0, xp: 25, gives: ['logs', 2] },
  { id: 'chop-oak', skill: 'Woodcutting', town: 'oakmere', name: 'Chop Oak', level: 10, tool: 'axe', minTier: 1, xp: 55, gives: ['oak-logs', 2] },
  { id: 'chop-willow', skill: 'Woodcutting', town: 'oakmere', name: 'Chop Willow', level: 22, tool: 'axe', minTier: 2, xp: 110, gives: ['willow-logs', 2] },
  { id: 'chop-emberwood', skill: 'Woodcutting', town: 'oakmere', name: 'Chop Emberwood', level: 38, tool: 'axe', minTier: 4, xp: 240, gives: ['emberwood', 2] },
  // Farming (Oakmere)
  { id: 'dig-potatoes', skill: 'Farming', town: 'oakmere', name: 'Dig Potatoes', level: 1, tool: 'hoe', minTier: 0, xp: 22, gives: ['potato', 3] },
  { id: 'harvest-wheat', skill: 'Farming', town: 'oakmere', name: 'Harvest Wheat', level: 8, tool: 'hoe', minTier: 1, xp: 48, gives: ['wheat', 3] },
  { id: 'pick-berries', skill: 'Farming', town: 'oakmere', name: 'Pick Berries', level: 16, tool: 'hoe', minTier: 2, xp: 85, gives: ['berries', 3] },
  { id: 'gather-herbs', skill: 'Farming', town: 'oakmere', name: 'Gather Herbs', level: 28, tool: 'hoe', minTier: 3, xp: 160, gives: ['herbs', 3] },
  // Mining (Irondeep)
  { id: 'mine-copper', skill: 'Mining', town: 'irondeep', name: 'Mine Copper', level: 1, tool: 'pickaxe', minTier: 0, xp: 25, gives: ['copper-ore', 2] },
  { id: 'mine-iron', skill: 'Mining', town: 'irondeep', name: 'Mine Iron', level: 10, tool: 'pickaxe', minTier: 1, xp: 58, gives: ['iron-ore', 2] },
  { id: 'mine-coal', skill: 'Mining', town: 'irondeep', name: 'Mine Coal', level: 20, tool: 'pickaxe', minTier: 2, xp: 105, gives: ['coal', 2] },
  { id: 'mine-mithril', skill: 'Mining', town: 'irondeep', name: 'Mine Mithril', level: 38, tool: 'pickaxe', minTier: 4, xp: 250, gives: ['mithril-ore', 2] },
  // Smithing (Irondeep) — smelting consumes ore
  { id: 'smelt-bronze', skill: 'Smithing', town: 'irondeep', name: 'Smelt Bronze Bar', level: 1, tool: 'hammer', minTier: 0, xp: 30, uses: ['copper-ore', 2], gives: ['bronze-bar', 1] },
  { id: 'smelt-iron', skill: 'Smithing', town: 'irondeep', name: 'Smelt Iron Bar', level: 12, tool: 'hammer', minTier: 1, xp: 70, uses: ['iron-ore', 2], gives: ['iron-bar', 1] },
  { id: 'smelt-steel', skill: 'Smithing', town: 'irondeep', name: 'Smelt Steel Bar', level: 24, tool: 'hammer', minTier: 2, xp: 135, uses: ['coal', 2], gives: ['steel-bar', 1] },
  { id: 'smelt-mithril', skill: 'Smithing', town: 'irondeep', name: 'Smelt Mithril Bar', level: 40, tool: 'hammer', minTier: 4, xp: 280, uses: ['mithril-ore', 2], gives: ['mithril-bar', 1] },
  // Fishing (Willowfen) — rod lands one big fish, net hauls several small ones
  { id: 'net-shrimp', skill: 'Fishing', town: 'willowfen', name: 'Shrimp Netting', level: 1, tool: 'net', minTier: 0, xp: 24, gives: ['shrimp', 3] },
  { id: 'net-anchovy', skill: 'Fishing', town: 'willowfen', name: 'Anchovy Shoal', level: 8, tool: 'net', minTier: 1, xp: 50, gives: ['anchovy', 2] },
  { id: 'net-crab', skill: 'Fishing', town: 'willowfen', name: 'Crab Shallows', level: 18, tool: 'net', minTier: 2, xp: 95, gives: ['crab', 2] },
  { id: 'rod-trout', skill: 'Fishing', town: 'willowfen', name: 'Rod Fish Trout', level: 5, tool: 'rod', minTier: 0, xp: 40, gives: ['trout', 1] },
  { id: 'rod-salmon', skill: 'Fishing', town: 'willowfen', name: 'Rod Fish Salmon', level: 16, tool: 'rod', minTier: 2, xp: 95, gives: ['salmon', 1] },
  { id: 'rod-shark', skill: 'Fishing', town: 'willowfen', name: 'Rod Fish Shark', level: 32, tool: 'rod', minTier: 3, xp: 210, gives: ['shark', 1] },
  // Cooking (Hearthmere)
  { id: 'cook-shrimp', skill: 'Cooking', town: 'hearthmere', name: 'Cook Shrimp', level: 1, tool: 'skillet', minTier: 0, xp: 26, uses: ['shrimp', 1], gives: ['cooked-shrimp', 1] },
  { id: 'cook-trout', skill: 'Cooking', town: 'hearthmere', name: 'Cook Trout', level: 6, tool: 'skillet', minTier: 0, xp: 48, uses: ['trout', 1], gives: ['cooked-trout', 1] },
  { id: 'cook-crab', skill: 'Cooking', town: 'hearthmere', name: 'Cook Crab', level: 14, tool: 'skillet', minTier: 1, xp: 85, uses: ['crab', 1], gives: ['cooked-crab', 1] },
  { id: 'cook-salmon', skill: 'Cooking', town: 'hearthmere', name: 'Cook Salmon', level: 20, tool: 'skillet', minTier: 2, xp: 130, uses: ['salmon', 1], gives: ['cooked-salmon', 1] },
  { id: 'cook-shark', skill: 'Cooking', town: 'hearthmere', name: 'Cook Shark', level: 34, tool: 'skillet', minTier: 3, xp: 260, uses: ['shark', 1], gives: ['cooked-shark', 1] },
  // Alchemy (Hearthmere, members only)
  { id: 'brew-minor', skill: 'Alchemy', town: 'hearthmere', name: 'Brew Minor Tonic', level: 1, tool: 'skillet', minTier: 0, xp: 40, uses: ['herbs', 2], gives: ['minor-tonic', 1], membersOnly: true },
  { id: 'brew-greater', skill: 'Alchemy', town: 'hearthmere', name: 'Brew Greater Tonic', level: 18, tool: 'skillet', minTier: 2, xp: 120, uses: ['herbs', 4], gives: ['greater-tonic', 1], membersOnly: true },
  { id: 'brew-elixir', skill: 'Alchemy', town: 'hearthmere', name: 'Brew Ember Elixir', level: 36, tool: 'skillet', minTier: 4, xp: 300, uses: ['herbs', 6], gives: ['ember-elixir', 1], membersOnly: true },
  // Combat (Emberfall sewers + Ashen Heights)
  { id: 'fight-rat', skill: 'Combat', town: 'emberfall', name: 'Fight Sewer Rat', level: 1, tool: 'blade', minTier: 0, xp: 30, gives: ['rat-tail', 1], enemyDmg: 3, gold: [2, 8] },
  { id: 'fight-wolf', skill: 'Combat', town: 'ashen', name: 'Fight Ash Wolf', level: 10, tool: 'blade', minTier: 1, xp: 75, gives: ['wolf-pelt', 1], enemyDmg: 8, gold: [10, 30] },
  { id: 'fight-bear', skill: 'Combat', town: 'ashen', name: 'Fight Cinder Bear', level: 22, tool: 'blade', minTier: 2, xp: 160, gives: ['bear-claw', 1], enemyDmg: 15, gold: [30, 80] },
  { id: 'fight-dragon', skill: 'Combat', town: 'ashen', name: 'Fight Ember Dragon', level: 38, tool: 'blade', minTier: 4, xp: 380, gives: ['dragon-scale', 1], enemyDmg: 28, gold: [120, 300] },
  // Thieving (Emberfall)
  { id: 'pickpocket-farmer', skill: 'Thieving', town: 'emberfall', name: 'Pickpocket Farmer', level: 1, tool: 'gloves', minTier: 0, xp: 28, gold: [5, 20], success: 0.85 },
  { id: 'pickpocket-merchant', skill: 'Thieving', town: 'emberfall', name: 'Pickpocket Merchant', level: 5, tool: 'gloves', minTier: 1, xp: 60, gold: [35, 80], success: 0.75 },
  { id: 'pickpocket-guard', skill: 'Thieving', town: 'emberfall', name: 'Pickpocket Guard', level: 12, tool: 'gloves', minTier: 2, xp: 120, gold: [90, 190], success: 0.65 },
  { id: 'pickpocket-noble', skill: 'Thieving', town: 'emberfall', name: 'Pickpocket Noble', level: 25, tool: 'gloves', minTier: 3, xp: 240, gold: [220, 520], success: 0.55 },
];

// Endless Mastery tiers past a skill's top spot: level 40, 54, 73, 98, 133, ...
function masterySpot(skill, playerLevel) {
  const base = SPOTS.filter(s => s.skill === skill).sort((a, b) => b.level - a.level)[0];
  let tier = 1, req = 40;
  while (Math.round(40 * Math.pow(1.35, tier)) <= Math.max(playerLevel, 40)) tier++;
  req = Math.round(40 * Math.pow(1.35, tier - 1));
  const scale = Math.pow(1.6, tier - 1);
  return {
    id: `mastery-${skill.toLowerCase()}-${tier}`, skill, town: base.town, mastery: tier,
    name: `${base.name} · Mastery ${tier}`, level: req, tool: base.tool, minTier: 4,
    xp: Math.round(base.xp * scale),
    gives: base.gives ? [base.gives[0], Math.max(1, Math.round(base.gives[1] * scale))] : null,
    uses: base.uses || null,
    enemyDmg: base.enemyDmg ? Math.round(base.enemyDmg * Math.pow(1.35, tier - 1)) : undefined,
    gold: base.gold ? [Math.round(base.gold[0] * scale), Math.round(base.gold[1] * scale)] : undefined,
    success: base.success, membersOnly: base.membersOnly,
  };
}
function spotById(id, playerLevel = 1) {
  const found = SPOTS.find(s => s.id === id);
  if (found) return found;
  const m = /^mastery-([a-z]+)-(\d+)$/.exec(id || '');
  if (m) {
    const skill = SKILLS.find(s => s.toLowerCase() === m[1]);
    if (skill) {
      // Rebuild the exact tier requested, not just the next one.
      const base = SPOTS.filter(s => s.skill === skill).sort((a, b) => b.level - a.level)[0];
      const tier = Number(m[2]), scale = Math.pow(1.6, tier - 1);
      return {
        id, skill, town: base.town, mastery: tier, name: `${base.name} · Mastery ${tier}`,
        level: Math.round(40 * Math.pow(1.35, tier - 1)), tool: base.tool, minTier: 4,
        xp: Math.round(base.xp * scale),
        gives: base.gives ? [base.gives[0], Math.max(1, Math.round(base.gives[1] * scale))] : null,
        uses: base.uses || null,
        enemyDmg: base.enemyDmg ? Math.round(base.enemyDmg * Math.pow(1.35, tier - 1)) : undefined,
        gold: base.gold ? [Math.round(base.gold[0] * scale), Math.round(base.gold[1] * scale)] : undefined,
        success: base.success, membersOnly: base.membersOnly,
      };
    }
  }
  return null;
}

// Unlimited levels: XP to reach level L (cumulative). Each level costs more.
function xpForLevel(level) { return Math.floor(50 * Math.pow(level - 1, 2) + 25 * (level - 1)); }
function levelForXp(xp) {
  let lo = 1, hi = 2;
  while (xpForLevel(hi) <= xp) hi *= 2;
  while (lo + 1 < hi) { const mid = (lo + hi) >> 1; if (xpForLevel(mid) <= xp) lo = mid; else hi = mid; }
  return lo;
}

module.exports = { SKILLS, SKILL_BASE_TIMER, TOWNS, ROADS, TIERS, TIER_LEVEL, TOOL_KINDS, ITEMS, SPOTS, masterySpot, spotById, xpForLevel, levelForXp };
