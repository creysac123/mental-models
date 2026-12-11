/**
 * Some lesson questions only make sense next to their lesson: "Using the table
 * above…", "On the workshop card…", "What is C's wait?", "What follows?". In a
 * timed fight they read as nonsense, so the game's question bank leaves them out.
 *
 * Heuristic, tuned on the English bank (it drops about one question in six,
 * mostly ones that point at a widget, a card, a table or a scenario defined
 * elsewhere). The Spanish bank reuses the English verdict for the same question
 * and only falls back to the smaller Spanish pattern set when a lesson's
 * questions don't line up one-to-one.
 */

const words = (s: string) => new Set(s.trim().split(/\s+/));

/** Things that live on the lesson page, not in the question. */
const ARTIFACT =
  '(?:table|chart|figure|diagram|graph|plot|card|cards|calculator|simulator|simulation|slider|sliders|widget|sandbox|panel|dashboard|display|grid|matrix|ledger|census|explorer|playground|visuali[sz]er|lab|workshop|tracker|spreadsheet|readout|canvas|deck|demo|toy|builder|meter|gauge|histogram|timeline|map above|worked example|example|scenario|exercise|puzzle|walkthrough|drill|transfer|setup|listing|list above|data above)';
const ARTIFACT_RE = new RegExp(String.raw`\b(?:the|this|that|these|those|your|its)\s+(?:[\w’'-]+\s+){0,2}${ARTIFACT}(?:[’']s)?\b`, 'gi');
/** "This is an example of…" is not a reference. */
const ARTIFACT_STOP = words('is are was were be an a of to in on for with as and or but it its this that these those than');
/** "The table shows…" is; "the example arguments" (an adjective use) is not. */
const ARTIFACT_NEXT = words(`above below is are was were shows show showed shown says say said gives give gave lists list
  predicts predict suggests suggest implies imply has have had uses use used tells reports report puts put sets set makes
  make made of in on at for to from with by and or but that which where when what who how why does do did can could would
  will should may might must`);

const RULES: [string, RegExp][] = [
  ['above-below', /\b(?:shown|listed|described|given|displayed|defined|stated|computed|plotted|drawn|printed|set out|laid out|from|in|on|of|the \w+) (?:above|below)\b/i],
  ['earlier-item', /\b(?:previous|last|earlier) (?:question|card|exercise|example|screen)\b/i],
  [
    'setup-adjective',
    /\b(?:the|this|that|its|their|these|two|three|both)\s+(?:stated|derived|displayed|reversed|changed|baseline|revised|modified|altered|stipulated|constructed|specified|numerical|trusted|accessible|listed|allowed|recorded|given|labell?ed)\s+[\w-]+/i,
  ],
  ['what-follows', /\bwhat follows\b|\bwhich (?:\w+ ){0,2}follows\b|\bpredict before calculating\b|\bwhat (?:does|do|did) (?:[\w-]+ ){1,4}establish\b|\bwhat has been established\b/i],
  ['caps-name', /\b(?:In|Under|Use|Using|For|With|From)\s+[A-Z]{3,}\b|\b(?:MAIN|TRANSFER|CROSSING|SUPPORT|STRICT)\b/],
  [
    'setup-reference',
    /\b(?:the|this|that)\s+(?:original|reference|updated|initial|shared|default|main|opening|later|earlier|paired)\s+(?:[\w-]+\s+){0,2}?(?:rule|rules|threshold|contract|case|offer|offers|value|values|replacement|schedule|estimate|benchmark|version|plan|plans|template|game|reference|target|counter|numbers|data|weights|prices|payoffs|menu|settings|conditions|parameters|inputs|split|allocation|cost|costs|endpoint|record|instance|example|scenario|situation|setup|configuration|matrix|table|card|shift|cell|comparison|requirement|prediction|budget|quote|quotation|frame|control|station|stage|line|process|objective|standard|fee|charge|counts|census|trace|task|list|calculation|contribution|index|gap|move|state|sequence|history|histories|report|reports|input|output)\b/i,
  ],
  [
    'which-fits',
    /^(?:\w+\s+){0,6}?which (?:sequence|continuation|comparison|prediction|row|column|cell|branch|entry|pair|combination|step|ending|statement|change|choice|move|reading|record|value|option|result|outcome)s? (?:fits|follows|gives|matches|best fits|is justified|is supported|reproduces)\b/i,
  ],
  ['under-the-rule', /\b(?:follows|holds|fits|changes) (?:for|from|under|in) (?:the|this|that)\b|\bunder the (?:stated|given|same|new|original|reversed|changed|main|shared)\b/i],
  ['named-setup', /\b(?:Under|With|In|For|Use|Using) (?!the\b|a\b|an\b)[A-Z][a-z]+(?:\s[A-Z][a-z]+)?\s*(?:,|with|the|what|which|how)/],
];

/** "this/these/those + noun" near the start points outside the question… */
const DEMONSTRATIVE = /\b(this|that|these|those)\s+([\w’'-]+)/gi;
/** …unless the next word shows it's a pronoun or conjunction. */
const NOT_A_NOUN = words(`the a an it its they them their he she his her we our you your i me my there is was are were be been
  being can could would will should might may must does do did has have had not no every all some any each both most many more
  less fewer one two three four five six seven eight nine ten if when because so to in on at by for with as of from and or but
  than then also only just even such same other another way kind sort type much little few several first last next approach
  means shows happens explains suggests implies matters works fails helps makes says tells raises creates leads lesson course
  module chapter section`);

/** Single capital letters as names ("C's wait", "card V") are defined elsewhere… */
const LETTER = /(?:^|(?<=[\s(/,;:]))([A-Z])(?=[\s/,.;:)?’']|$)/g;
/** …unless a noun introduces them in the question ("Trader B", "option A"). */
const LETTER_INTRO = words(`option options plan plans trader traders player players strategy strategies group groups team
  teams firm firms company companies store stores drug drugs treatment version candidate candidates bank fund investor
  investors country countries city cities project projects product products person people patient patients site sites route
  routes school schools hospital doctor doctors machine machines factory factories brand brands policy policies type types
  class classes path paths door doors box boxes urn urns coin coins die dice hypothesis event events vitamin species
  population populations region regions bidder bidders seller sellers buyer buyers agent agents model models portfolio
  portfolios asset assets stock stocks bond bonds lottery lotteries gamble gambles bet bets job jobs offer offers house houses
  car cars test tests worker workers manager managers student students shop shops restaurant restaurants clinic clinics
  vaccine vaccines labs`);
const LETTER_TITLE_OK = words('In On For At If When With Under Only Use Using Card Plan');

/** Made-up identifiers like "NoDevice" (real brand names are fine). */
const CAMEL = /\b(?!Mc[A-Z]|Mac[A-Z])[A-Z][a-z]+[A-Z][A-Za-z]*\b/g;
const CAMEL_OK = words(`SaaS YouTube LinkedIn PayPal FedEx GitHub WhatsApp OpenAI DeepMind PowerPoint BlackBerry JavaScript
  TypeScript iPhone eBay McKinsey PageRank AlphaGo AlphaZero MasterCard NetFlix PlayStation StarCraft SpaceX FaceTime TikTok
  MySpace WordPerfect WordStar DuPont DeBeers LaTeX MacBook TurboTax QuickBooks GameStop WeWork AirBnB Airbnb SoftBank
  WalMart ExxonMobil BlackRock JPMorgan GoPro PepsiCo CocaCola DoorDash InBev ChatGPT BigQuery DuckDB PostgreSQL MongoDB
  MySQL OxyContin`);

/**
 * Answers that are all numbers need numbers to work from. When the question
 * gives none ("What is the observed advantage within the low band?" → "Five
 * points"), they live in the lesson's worked example.
 */
const NUM_WORD = String.raw`(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|half|a third|a quarter|double|twice|triple)`;
const NUM_OPTION = new RegExp(
  String.raw`^\s*(?:(?:about|roughly|around|approximately|exactly|only|just|under|over|less than|more than|at least|at most|nearly|almost|also about|also|minus)\s+)?(?:[$€£]\s*)?(?:[-−+]?\d|${NUM_WORD}\b(?!\s+(?:that|who|with|which|where|whose|of the|in which)\b))`,
  'i',
);
const DATA_IN_Q = new RegExp(
  String.raw`\d|%|\b${NUM_WORD}\b|\b(?:halved|halves|halving|doubled|doubles|doubling|tripled|triples|tripling|squared|cubed|percent|percentage|n)\b`,
  'i',
);

/** Spanish counterpart ("un/una" are left out: they are usually articles). */
const ES_END = '(?![\\wáéíóúñü])';
const NUM_WORD_ES = String.raw`(?:cero|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci[a-zé]+|veinte|veinti[a-zé]+|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|doscientos|trescientos|quinientos|mil|millón|millones|medio|media|la mitad|un tercio|un cuarto|el doble|el triple)`;
const NUM_OPTION_ES = new RegExp(
  String.raw`^\s*(?:(?:unos|unas|aproximadamente|alrededor de|cerca de|exactamente|solo|sólo|menos de|más de|al menos|como mucho|casi|también|menos)\s+)?(?:[$€£]\s*)?(?:[-−+]?\d|${NUM_WORD_ES}${ES_END})`,
  'i',
);
const DATA_IN_Q_ES = new RegExp(
  String.raw`\d|%|(?<![\wáéíóúñü])(?:${NUM_WORD_ES}|uno|una|un|doble|triple|mitad|duplica\w*|triplica\w*|cuadrado|cubo|por ciento|porcentaje|n)${ES_END}`,
  'i',
);

function numbersElsewhere(q: string, options: string[] | undefined, option: RegExp, data: RegExp): boolean {
  if (!options || options.length < 2) return false;
  // Percentages are usually conceptual answers ("less than 100%"), not a lesson's arithmetic.
  const numeric = options.filter((o) => option.test(o) && !o.includes('%')).length;
  return numeric >= (options.length >= 4 ? options.length - 1 : options.length) && !data.test(q);
}

function artifactRef(q: string): string | null {
  for (const m of q.matchAll(ARTIFACT_RE)) {
    const mid = m[0].split(/\s+/).slice(1, -1);
    if (mid.some((w) => ARTIFACT_STOP.has(w.toLowerCase()))) continue;
    const next = /^\s+([a-z][\w-]*)/.exec(q.slice(m.index! + m[0].length));
    if (next && !ARTIFACT_NEXT.has(next[1])) continue;
    return m[0];
  }
  return null;
}

function demonstrativeRef(q: string): string | null {
  for (const m of q.matchAll(DEMONSTRATIVE)) {
    const pos = q.slice(0, m.index).split(/\s+/).filter(Boolean).length;
    if (m[1].toLowerCase() === 'that' && pos > 0) continue; // usually "…says that…"
    const next = m[2].toLowerCase().replace(/[’']/g, '');
    if (pos <= 7 && !NOT_A_NOUN.has(next) && !next.endsWith('ly')) return m[0];
  }
  return null;
}

function letterNames(q: string): string {
  let out = '';
  for (const m of q.matchAll(LETTER)) {
    const ch = m[1];
    const at = m.index!;
    if (ch === 'I') continue;
    if (ch === 'A') {
      const before = q.slice(0, at).trimEnd();
      if (!before || /[.?!:"“—]$/.test(before)) continue; // sentence-initial article
      if (/^\s[a-z]/.test(q.slice(at + 1, at + 3))) continue; // "a hospital"
    }
    const prev = (q.slice(0, at).trimEnd().split(/\s+/).pop() ?? '').replace(/^[(“"‘]+/, '');
    if (/^[A-Z][a-z]+$/.test(prev) && !LETTER_TITLE_OK.has(prev)) continue;
    if (LETTER_INTRO.has(prev.toLowerCase())) continue;
    if (/P\([^)]*$/.test(q.slice(0, at))) continue; // P(A|B)
    out += ch;
  }
  return out;
}

/** Why an English question needs its lesson to make sense, or null if it stands alone. */
export function contextReason(q: string, options?: string[]): string | null {
  const a = artifactRef(q);
  if (a) return `artifact: ${a}`;
  for (const [name, re] of RULES) {
    const m = re.exec(q);
    if (m) return `${name}: ${m[0]}`;
  }
  const d = demonstrativeRef(q);
  if (d) return `demonstrative: ${d}`;
  const letters = letterNames(q);
  if (letters && q.split(/\s+/).length < 26) return `letters: ${letters}`;
  for (const m of q.matchAll(CAMEL)) if (!CAMEL_OK.has(m[0])) return `identifier: ${m[0]}`;
  if (numbersElsewhere(q, options, NUM_OPTION, DATA_IN_Q)) return 'numbers-elsewhere';
  return null;
}

/** Spanish fallback for lessons whose questions don't line up with the English ones. */
const ES_RULES: RegExp[] = [
  /\b(?:la|el|esta|este|esa|ese|estas|estos|las|los|tu|su)\s+(?:[\wáéíóúñü’'-]+\s+){0,2}(?:tabla|gráfic[oa]|figura|diagrama|tarjeta|tarjetas|calculadora|simulador|simulación|deslizador|widget|panel|cuadrícula|matriz|censo|explorador|laboratorio|taller|ejemplo|escenario|ejercicio|rompecabezas|transferencia)\b(?!\s+(?:de|del)\b)/i,
  /\b(?:de|en|más) (?:arriba|abajo)\b|\b(?:pregunta|tarjeta|ejercicio|ejemplo) anterior\b/i,
  /\bqu[ée] se (?:sigue|deduce)\b|\bqu[ée] (?:\w+ ){0,3}establece\b|\bse sigue\b/i,
  /\b(?:la|el|las|los|esta|este)\s+(?:[\wáéíóúñü-]+\s+)?(?:indicad[oa]s?|declarad[oa]s?|derivad[oa]s?|mostrad[oa]s?|invertid[oa]s?|modificad[oa]s?|construid[oa]s?|especificad[oa]s?|estipulad[oa]s?|permitid[oa]s?|registrad[oa]s?)\b/i,
  /\b(?:En|Bajo|Usa|Usando|Con|Para)\s+[A-Z]{3,}\b|\b(?:PRINCIPAL|TRANSFERENCIA|CRUCE|SOPORTE|ESTRICTA|ESTRICTO)\b/,
];
const ES_LETTER_INTRO = words(`opción opciones plan planes jugador jugadora jugadores estrategia estrategias grupo grupos equipo
  equipos empresa empresas tienda tiendas fármaco tratamiento versión candidato candidata candidatos banco fondo inversor
  inversora país ciudad proyecto producto persona paciente ruta escuela hospital máquina fábrica marca política tipo clase
  camino puerta caja urna moneda dado hipótesis evento especie población región postor vendedor vendedora comprador
  compradora agente modelo cartera activo acción bono lotería apuesta trabajo oferta casa coche prueba trabajador gerente
  estudiante restaurante clínica vacuna`);

export function contextReasonEs(q: string, options?: string[]): string | null {
  for (const re of ES_RULES) {
    const m = re.exec(q);
    if (m) return m[0];
  }
  let letters = '';
  for (const m of q.matchAll(LETTER)) {
    const ch = m[1];
    const at = m.index!;
    const before = q.slice(0, at).trimEnd();
    if ((ch === 'A' || ch === 'Y' || ch === 'O' || ch === 'E' || ch === 'U') && (!before || /[.?!:"“—¿¡]$/.test(before))) continue;
    const prev = (before.split(/\s+/).pop() ?? '').replace(/^[(“"‘¿¡]+/, '').toLowerCase();
    if (ES_LETTER_INTRO.has(prev)) continue;
    if (/P\([^)]*$/.test(q.slice(0, at))) continue;
    letters += ch;
  }
  if (letters && q.split(/\s+/).length < 28) return `letters: ${letters}`;
  if (numbersElsewhere(q, options, NUM_OPTION_ES, DATA_IN_Q_ES)) return 'numbers-elsewhere';
  return null;
}
