/** Nombre fixe, ou liste [année, valeur] interpolée. */
export type Num = number | number[][];
export interface PlantDef { id: string; name: string; short: string; sprite?: string; family: string; tech: string; minYear: number; site?: 'land' | 'river'; nearWaterPx?: number; cost: number; mw: number; buildWeeks: number; maintenancePerWeek: number; fuelCostPerMWh: number; flowNominal?: number; damLoss?: number; flowRequired?: number; flowScram?: number; withdraw?: number; variable?: 'wind' | 'solar'; /** batterie : semaines à pleine puissance, part du courant rendue */ storage?: { weeks: number; efficiency: number }; needs: string[]; /** paliers d'agrandissement */ upgrades?: { mw: number; minYear: number; cost?: number; sprite?: string }[] }
export interface LineType { id: string; name: string; short: string; tech: string; minYear: number; capacityMW: number; baseCost: number; costPerCell: number; maintenancePerCell: number; y: number }
export interface SubType { id: string; name: string; short: string; tech: string; minYear: number; throughputMW: number; cost: number; buildWeeks: number; maintenancePerWeek: number }
export interface Tech { id: string; icon?: string; name: string; branch: string; col: number; cost: number; minYear: number; requires: string[]; effects?: Record<string, number>; text: string }
export type Mods = Record<string, Num>;
export interface Choice { title: string; text: string; cost: number; satisfaction?: number; mods?: Mods; needs?: string; give?: string; rp?: number }
export interface EventDef { id: string; name: string; fx: string; minor?: boolean; months: number[]; perYear: Num; weeks: [number, number]; text: string; mods: Mods; choices?: Choice[] }
/** Crise historique : même mécanique qu'un événement, mais à date fixe. */
export interface HistoryDef { id: string; name: string; fx: string; year: number; month: number; weeks: [number, number]; text: string; mods: Mods; choices?: Choice[]; minor?: boolean }
export interface Level { id: string; name: string; text: string; budget: number; price: number; cost: number; calm: number; failures: number; fraud: number; debt: number }
/** Mission courte. n = paliers successifs ; grow ou step = objectif calculé d'après la situation. */
export interface MissionDef { id: string; icon: string; one?: string; many: string; n?: number[]; grow?: number; step?: number; weeks: number; rp: number; minYear: number }
export interface BoosterDef { id: string; icon: string; name: string; text: string; start: number; power?: number; weeks?: number; satisfaction?: number }
export interface Goal { id: number; kind: string; target: number; base: number; since: number; done: boolean }
/** Ligne du journal : ce que le joueur a décidé, et quand. */
export interface LogEntry { tick: number; kind: 'choix' | 'chantier' | 'recherche' | 'coup' | 'crise'; title: string; text: string }
/** Progression du joueur : missions, série, coups de pouce, journal, nouveautés déjà vues. */
export interface Play { stars: number; turn: number; goals: Goal[]; streak: number; best: number; step: number; boosters: Record<string, number>; relief: number; seen: string[]; log: LogEntry[]; count: Record<string, number>; /** identifie la partie, pour les points de reprise */ gid?: number; /** niveau le plus facile joué, pour les records */ easy?: number; /** modernisation automatique déjà proposée */ offered?: boolean; /** seconde chance déjà utilisée */ second?: boolean; /** achats en boutique dans cette partie */ bought?: Record<string, number>; /** pièces d'or déjà versées pour cette partie */ paid?: number; mode?: Mode; projects?: string[]; /** semaines restantes de pointe de consommation */ surge?: number }
export interface Milestone { year: number; population: number; minSatisfaction: number; subsidyWeeks: number }
export interface ShopItem { id: string; name: string; text: string; price: number; perGame: number; booster?: boolean; rp?: number; weeks?: number; chance?: boolean }
export interface Shop { earn: { perScore: number; achievement: number; daily: number; rank: number }; login: number[]; items: ShopItem[]; ads: { mode: string; rewarded: string; perDay: { double: number; login: number; chance: number; coins: number }; coins: number; interstitial: { enabled: boolean; id: string; everyGames: number } } }
export interface Balance {
  maps: { id: string; name: string; text: string; wind: number; sun: number; growth: number; popCap: number; lines: number }[];
  scenarios: Scenario[]; daily: { starts: number[]; years: number; districts: number[]; budget: number; goal?: number };
  tension: { demand: Num; surge: { perYear: number; weeks: number; demand: number } };
  projects: Project[]; achievements: Achievement[]; shop: Shop;
  version: number; levels: Level[]; history: HistoryDef[];
  time: { startYear: number; endYear: number; weeksPerYear: number; ticksPerSecond: number[]; dayNightWeeks: number; windTurnWeeks: number };
  eras: { from: number; label: string; theme: string }[];
  economy: { currency: string; startBudget: number; kwhPrice: { ref: number; refGrowthPerYear: number; min: number; max: number; step: number }; loadFactor: number; overheadShare: Num; treasuryTax: { freeWeeks: number; ratePerYear: number }; demolishRefund: number; costInflationPerYear: number; modernizeShare: number; plantGrowth: { costShare: number; weeksShare: number; maintenance: number; water: number }; fuelDeal: { seconds: number; years: number; swing: number; late: number }; moveShare: number; renewYears: number; renewReserveWeeks: number; bankruptcyDebtWeeks: number; bankruptcyDebtMin: number };
  plants: PlantDef[]; lineTypes: LineType[]; substationTypes: SubType[];
  branches: { id: string; name: string }[]; techs: Tech[]; events: EventDef[]; minWeeksBetween: number;
  network: { reachCells: { direct: number; poste: number; hub: number }; maxCircuits: number; circuitShare: number; lineBuildWeeks: number; maxLines: Record<Kind, number>; overloadWearPerWeek: number; cascadeWeeks: number; recoverPerWeek: number; warnLoad: number };
  failures: { basePerYear: { line: number; substation: number; plant: number }; ageRefYears: number; wearPerYear: number; wearFloor: number; fireChance: number; teams: number; assetsPerTeam: number; rushMarkup: number; calmBroken: number; repairWeeks: { line: number; substation: number; plant: number }; repairCostShare: number; fireExtraShare: number; autoRepairMarkup: number };
  districts: { maxCount: Num; perYear: number; minWeeksBetween: number; maxWaiting: number; farShare: number; near: number[]; far: number[]; buildWeeks: number; maintenancePerWeek: number; startPopulation: number; maxPopulation: Num; visualLevels: number[]; names: string[] };
  demand: { kwPerCapita: Num; winterPeak: Num; summerPeak: Num; dataCenters: Num };
  blackout: { warnLoad: number; graceWeeks: number; durationWeeks: number; reconnectLoad: number };
  population: { growthPerWeek: number; unconnectedGrowthPerWeek: number; declinePerWeekWhenDark: number; minSatisfactionToGrow: number };
  satisfaction: { start: number; unconnected: number; angerPerYear: number; adjustPerWeek: number; reliabilityMemoryWeeks: number; priceSensitivity: number };
  river: { seasonAmplitude: number; noise: number; release: { weeks: number; flow: number; power: number; cooldownWeeks: number } };
  nuclear: { scramWeeks: number; towerFlow: number; towerCost: number; boost: { mwShare: number; weeks: number; cost: number; meltdownPerWeek: number }; emergency: { cost: number; weeks: number; flowBonus: number }; fuelWeeks: number; refuelWeeks: number };
  research: { startRP: number; basePerYear: number; reliablePerYear: number; perYearPerPercent: number; budgetShare: { start: number; max: number; step: number }; fundPrice: number };
  fraud: { startYear: number; perYearPerDistrict: number; priceEffect: number; share: number[]; agents: number; maxAgents: number; agentCost: number; agentWagePerWeek: number; searchWeeks: number; fineWeeks: number; rp: number; hunt: { seconds: number; probes: number; cols: number; rows: number } };
  crisis: { minPopShare: number; minWeeksBetween: number; startYear: number; seconds: number; faults: number[]; gaugePerSecond: number; faultPenalty: number; repairSeconds: number; importShare: number; importPriceFactor: number; failSatisfaction: number; winSatisfaction: number; shedSatisfaction: number };
  missions: { slots: number; expireWeeks: number; list: MissionDef[]; ranks: { stars: number; name: string }[]; streak: { steps: number[]; satisfaction: number; boosterFrom: number }; boosters: BoosterDef[] };
  milestones: Milestone[];
  report: { everyYears: number };
  grade: { A: number; B: number; C: number; D: number; sat: number; covered: number; reliable: number; reserve: number; money: number };
  score: { popMax: number; pop: number; milestone: number; quality: number; missions: number; starsMax: number; projects: number };
  secondChanceYears: number;
}

/** Place d'un point le long d'un fleuve : r = fleuve, t = 0 en amont, 1 en aval. */
export interface RiverPos { r: number; t: number; dist: number }
/** Terrain vu par la simulation : ce qu'on peut bâtir et où passent les fleuves. */
export interface Terrain { /** décalage des parties enregistrées avant l'agrandissement de la carte */ legacy?: { i: number; j: number }; rivers: { name: string; flow: number }[]; buildable(i: number, j: number): boolean; river(i: number, j: number): RiverPos; onRiver(i: number, j: number): boolean; /** sens du courant, 0 à 3 */ facing(i: number, j: number): number }

export type Kind = 'plant' | 'district' | 'substation';
export type Shed = 'none' | 'auto' | 'player';
/** Usure et panne, communes aux bâtiments et aux lignes. */
export interface Asset { id: number; readyTick: number; born: number; cost: number; cond: number; broken: boolean; fire: boolean; repair: number; load: number; /** détruit par une surcharge */ weak?: boolean }
/** Un nœud occupe 2 x 2 cases à partir de (i, j). */
export interface GNode extends Asset {
  kind: Kind; type: string; name: string; i: number; j: number; /** sens choisi à la main, 0 à 3 ; absent : celui du courant, ou de face */ rot?: number; /** centrales : paliers d'agrandissement obtenus, puis semaine où les travaux en cours finissent */ size?: number; growTick?: number; /** batteries : énergie stockée, en MW x semaines */ charge?: number;
  prod: number; avail: number;
  pop: number; sat: number; rel: number; demand: number; served: number; shed: Shed; theft: number;
  deficit: number; dark: number;
  /** centrales : rendement 0..1, combustible %, compteurs de semaines */
  eff: number; fuel: number; scram: number; boost: number; cool: number; release: number; releaseCd: number; tower: boolean; flow: number; temp: number; refuel: number;
}
export interface GLine extends Asset { a: number; b: number; len: number; type: string; flow: number; /** circuits */ n: number }
export type NetStatus = 'ok' | 'warn' | 'deficit' | 'blackout' | 'unpowered' | 'idle';
export interface Net { id: number; nodes: number[]; capacity: number; demand: number; served: number; load: number; status: NetStatus; weeksLeft: number }
export interface Weather { id: string; left: number; total: number; mods: Record<string, number>[]; teams: number }
export interface Thief { id: number; node: number; share: number; since: number; found: boolean; cooldown: number; stolen: number }
export interface Agent { id: number; node: number | null; weeks: number }
export interface Fault { id: number; name: string; cost: number; left: number; done: boolean }
export interface Crisis { nodes: number[]; left: number; total: number; gauge: number; importing: boolean; importMW: number; faults: Fault[]; supply: number; need: number }
export interface YearStats { revenue: number; costs: number; mwh: number; peak: number; darkWeeks: number; blackouts: number; failures: number; frauds: number; fines: number; pop0: number; budget0: number; rp: number }
export interface Report extends YearStats { year: number; pop: number; sat: number; budget: number; grade: string; milestone?: { ok: boolean; m: Milestone; subsidy: number }; era?: string }
export type EvType = 'goal' | 'rank' | 'streak' | 'streakEnd' | 'built' | 'town' | 'warn' | 'deficit' | 'blackout' | 'restored' | 'reconnected' | 'era' | 'unlock' | 'weather' | 'weatherEnd' | 'break' | 'repaired' | 'scram' | 'meltdown' | 'fraudClue' | 'fraudFound' | 'fraudNone' | 'crisis' | 'crisisWon' | 'crisisLost' | 'report' | 'bankrupt' | 'final' | 'info' | 'tech';
export interface GameEvent { tick: number; type: EvType; node?: number; ref?: string; text: string }
export interface State {
  v: number; level: string; past: string[]; lastTown: number; seed: number; tick: number; budget: number; tariff: number; devFund: number; rp: number; rdShare: number; techs: string[]; autoRepair: boolean; /** modernise seul les ouvrages âgés */ autoRenew?: boolean;
  /** contrat de combustible : prix par rapport à la moyenne, semaine de fin */ fuelDeal?: { factor: number; until: number };
  nextId: number; nameIdx: number; nodes: GNode[]; lines: GLine[]; nets: Net[]; blackouts: number;
  weather: Weather | null; pending: string | null; lastEvent: number; lastCrisis: number; lastBurn?: number; rivers: { q: number; noise: number }[]; wind: number; sun: number;
  thieves: Thief[]; agents: Agent[]; crisis: Crisis | null;
  last: { revenue: number; fuel: number; maintenance: number; overhead: number; research: number; tax: number; repairs: number };
  play: Play;
  year: YearStats; reports: Report[]; outcome: 'playing' | 'bankrupt' | 'finished'; done: boolean;
}
/** Entretien par groupe : quoi faire, sur quels ouvrages, à quel prix. */
export type CareAct = 'repair' | 'renew' | 'boost';
export interface CareGroup { id: string; kind: 'all' | 'line' | 'substation' | 'plant'; name: string; count: number; cond: number; age: number; broken: number; old: number; hot: number }
export interface CarePlan { act: CareAct; todo: number; cost: number; can: number; canCost: number; ids: number[] }
export type Result = { ok: true; id: number; cost: number } | { ok: false; reason: string };

export interface Scenario { goal?: number; id: string; name: string; text: string; map: string; from: number; to: number; budget: number; forbid: string[]; districts: number; failures: number; debt: number }
export interface Project { id: string; name: string; year: number; base: number; weeks: number; demand: number; sat: number; points: number }
export interface Achievement { id: string; name: string; text: string; metric: string; value: number }
/** Ce qu'on joue : le siècle, un scénario ou le défi du jour. */
export interface Mode { goal?: number; kind: 'century' | 'scenario' | 'daily'; id: string; name: string; from: number; to: number; map: { id: string; seed?: number }; budget: number; forbid: string[]; districts: number; failures: number; debt: number }
