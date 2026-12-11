/**
 * Bot call signs. Most are puns on biases, fallacies and models, so the kill
 * feed doubles as a stream of vocabulary ("AnchorAnna eliminated SunkCostSam
 * with 🔃 Inversion"). No real people.
 */

const HANDLES = [
  'SunkCostSam', 'AnchorAnna', 'HindsightHal', 'GamblersGus', 'HaloHank', 'StrawmanStu', 'FOMO_Fiona',
  'OverfitOlly', 'BaseRateBea', 'RecencyRex', 'HerdingHolly', 'PriorPete', 'PosteriorPia', 'TailRiskTom',
  'ConfirmCarl', 'NarrativeNell', 'FramingFred', 'DecoyDora', 'EndowedEd', 'StatusQuoSue', 'OptimistOtto',
  'PlanningPaula', 'SurvivorSid', 'CherryPickCher', 'SlipperySlim', 'BandwagonBo', 'GoodhartGreta',
  'MarginMarco', 'InverseIvy', 'OccamOscar', 'HanlonHugo', 'KellyKai', 'ErgodicErin', 'BayesBenji',
  'NashNadia', 'PrisonersPaz', 'TitForTatTim', 'RedQueenRia', 'CommonsCora', 'LemonLarry', 'SignalSofi',
  'CascadeCass', 'FeedbackFinn', 'StockFlowStan', 'LeverLeo', 'EntropyEmi', 'CompoundCole', 'MoatMila',
  'NicheNico', 'MutantMax', 'FitnessFaye', 'HormesisHal', 'EmergentEmma', 'QueueQuinn', 'ScaleScott',
  'JensenJade', 'SimpsonSly', 'SampleSize_n', 'RegressRoy', 'FatTailFlo', 'PowerLawPax', 'CriticalCarmen',
  'ChaosCodi', 'xX_Prior_Xx', 'noise_trader', 'p_hacker99', 'Type2Tess', 'falsePositive', 'meanReverter',
  'dunning_kid', 'biasblind', 'just_vibes', 'gut_feeling', 'motivated_mo', 'echochamber', 'availability_al',
  'heuristic_hen', 'satisficer', 'system1_sy', 'system2_zee', 'premortem_pat', 'red_team_ray', 'devil_adv',
  'steelman_sky', 'first_princ', 'map_not_terr', 'circle_comp', 'opp_cost_oz', 'second_order', 'via_negativa',
  'antifragile_A', 'optionality', 'asym_bet', 'latticework', 'lollapalooza', 'loss_averse', 'calibrated_cal',
  'overconfident', 'base_rate_bo', 'regret_min', 'pascal_mugger', 'winners_curse', 'secretary_42', 'adverse_sel',
  'mechanism_md', 'commitment_ck', 'focal_point', 'schelling_pt', 'pareto_pip', 'goodhart_gil', 'cobra_effect',
];

const HANDLES_ES = [
  'SesgoSergio', 'AnclaAna', 'CostoHundidoCarlos', 'RetrospectivaRita', 'JugadorJuan', 'HaloHilda',
  'PajaPaco', 'ManadaManu', 'PriorPili', 'ColaGruesaGabi', 'ConfirmaConchi', 'MarcoMarta', 'SupervivienteSoto',
  'BayesBea', 'NashNerea', 'ReinaRojaRocío', 'ComunesCarmela', 'LimonLuis', 'SeñalSol', 'CascadaCris',
];

/** 32-bit LCG so names are reproducible from a seed. */
export function lcg(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** `count` distinct bot names (never the player's call sign). */
export function botNames(count: number, rand: () => number, lang: string, exclude: string): string[] {
  const pool = (lang === 'es' ? [...HANDLES_ES, ...HANDLES] : HANDLES.slice()).filter((n) => n !== exclude);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const out = pool.slice(0, count);
  let n = 1;
  while (out.length < count) out.push(`${pool[out.length % pool.length]}${++n}`);
  return out;
}

const ADJ = ['Swift', 'Quiet', 'Bayesian', 'Lateral', 'Stoic', 'Curious', 'Calibrated', 'Robust', 'Nimble', 'Lucid'];
const NOUN = ['Fox', 'Owl', 'Raven', 'Lynx', 'Otter', 'Hawk', 'Wolf', 'Heron', 'Mantis', 'Badger'];

/** Suggested call sign for a new player. */
export function suggestCallsign(rand: () => number = Math.random): string {
  const a = ADJ[Math.floor(rand() * ADJ.length)];
  const b = NOUN[Math.floor(rand() * NOUN.length)];
  return `${a}${b}${Math.floor(rand() * 90 + 10)}`;
}
