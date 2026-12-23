'use strict';

const HTML_ENTITIES = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'",
  '&nbsp;': ' ', '&frac12;': '½', '&frac14;': '¼', '&frac34;': '¾',
  '&deg;': '°', '&mdash;': '—', '&ndash;': '–', '&hellip;': '…',
  '&rsquo;': "'", '&lsquo;': "'", '&rdquo;': '"', '&ldquo;': '"',
};

function decodeHtml(str) {
  if (!str) return str;
  return str
    .replace(/&[a-z0-9#]+;/gi, e => HTML_ENTITIES[e.toLowerCase()] ?? e)
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

// Returns { min, max? } in seconds, or null. max is only set for range expressions.
function parseDurationFromText(text) {
  if (!text) return null;
  const rangeMin  = text.match(/(\d+)\s*(?:[-–]|to)\s*(\d+)\s*(?:minute|min)s?/i);
  const rangeHour = text.match(/(\d+)\s*(?:[-–]|to)\s*(\d+)\s*(?:hour|hr)s?/i);
  const rangeSec  = text.match(/(\d+)\s*(?:[-–]|to)\s*(\d+)\s*(?:second|sec)s?/i);
  if (rangeMin)  return { min: parseInt(rangeMin[1])  * 60,   max: parseInt(rangeMin[2])  * 60 };
  if (rangeHour) return { min: parseInt(rangeHour[1]) * 3600, max: parseInt(rangeHour[2]) * 3600 };
  if (rangeSec)  return { min: parseInt(rangeSec[1]),          max: parseInt(rangeSec[2]) };
  const hourMin = text.match(/(\d+)\s*(?:hour|hr)s?\s*(?:and\s*)?(\d+)\s*(?:minute|min)s?/i);
  if (hourMin) return { min: parseInt(hourMin[1]) * 3600 + parseInt(hourMin[2]) * 60 };
  const hour = text.match(/\b(?:for|about)\s+(\d+)\s*(?:hour|hr)s?|(\d+)\s*(?:hour|hr)s?/i);
  if (hour) return { min: parseInt(hour[1] || hour[2]) * 3600 };
  const min = text.match(/\b(?:for|about)\s+(\d+)\s*(?:minute|min)s?|(\d+)\s*(?:minute|min)s?/i);
  if (min) return { min: parseInt(min[1] || min[2]) * 60 };
  const sec = text.match(/\b(?:for|about)\s+(\d+)\s*(?:second|sec)s?|(\d+)\s*(?:second|sec)s?/i);
  if (sec) return { min: parseInt(sec[1] || sec[2]) };
  return null;
}

const UNITS = [
  'teaspoons','teaspoon','tsp',
  'tablespoons','tablespoon','tbsp',
  'cups','cup','c',
  'fluid ounces','fluid ounce','fl oz',
  'ounces','ounce','oz',
  'pounds','pound','lb','lbs',
  'grams','gram','g',
  'kilograms','kilogram','kg',
  'milliliters','milliliter','ml',
  'liters','liter','l',
  'pinches','pinch',
  'dashes','dash',
  'cans','can',
  'packages','package','pkg',
  'slices','slice',
  'pieces','piece',
  'cloves','clove',
  'sprigs','sprig',
  'bunches','bunch',
  'stalks','stalk',
  'heads','head',
  'inches','inch',
];

const UNIT_NORMALIZE = {
  'teaspoons': 'tsp',  'teaspoon': 'tsp',
  'tablespoons': 'tbsp', 'tablespoon': 'tbsp',
  'cups': 'cup',
  'fluid ounces': 'fl oz', 'fluid ounce': 'fl oz',
  'ounces': 'oz', 'ounce': 'oz',
  'pounds': 'lb', 'pound': 'lb', 'lbs': 'lb',
  'grams': 'g', 'gram': 'g',
  'kilograms': 'kg', 'kilogram': 'kg',
  'milliliters': 'ml', 'milliliter': 'ml',
  'liters': 'l', 'liter': 'l',
  'pinches': 'pinch',
  'dashes': 'dash',
  'cans': 'can',
  'packages': 'pkg', 'package': 'pkg',
  'slices': 'slice',
  'pieces': 'piece',
  'cloves': 'clove',
  'sprigs': 'sprig',
  'bunches': 'bunch',
  'stalks': 'stalk',
  'heads': 'head',
  'inches': 'inch',
};

// All Unicode vulgar fractions used in cooking
const FRAC = '½¼¾⅓⅔⅛⅜⅝⅞⅙⅚⅕⅖⅗⅘';

// Sort longest first so "tablespoons" matches before "tablespoon"
const UNITS_SORTED = [...UNITS].sort((a, b) => b.length - a.length);
const UNITS_PATTERN = UNITS_SORTED.map(u => u.replace(/\s/g, '\\s')).join('|');

// Quantity character class: digits, Unicode fractions, whitespace, slash, period, hyphen
const QTY_CHARS = `\\d${FRAC}\\s\\/\\.\\-`;

const ING_REGEX = new RegExp(
  // Optional qty · optional (annotation) · unit · optional name
  `^([${QTY_CHARS}]+)?\\s*(?:\\([^)]*\\)\\s*)?\\s*(${UNITS_PATTERN})\\.?(?:\\s+(.+))?$`, 'i'
);

// Normalize "X to Y unit name" → "X unit name" (keeps minimum of a range)
const RANGE_RE = new RegExp(`^([${QTY_CHARS}]+?)\\s+to\\s+[${QTY_CHARS}]+\\s+`, 'i');

// Strip qualifier prefixes ("about 2 cups" → "2 cups")
const QUALIFIER_RE = /^(?:about|approximately|around|roughly|at\s+least|at\s+most)\s+/i;

// Fallback numeric quantity extraction
const NUM_REGEX = new RegExp(`^([${QTY_CHARS}]+)\\s+(.+)$`);

// "1 14-ounce can tomatoes" / "2 6-inch tortillas": the hyphenated number is a
// size, not part of the quantity.
const SIZED_RE = new RegExp(`^(\\d+)\\s+(\\d+(?:\\.\\d+)?-(?:${UNITS_PATTERN})\\.?)\\s+(.+)$`, 'i');

function parseIngredientLine(line) {
  // Decode HTML entities first — JSON-LD on some sites contains &frac12;, &nbsp;, etc.
  line = decodeHtml(String(line || '').trim());
  // Strip qualifier prefixes
  line = line.replace(QUALIFIER_RE, '');
  // Normalize "X to Y unit" ranges: strip the upper bound, keep minimum
  line = line.replace(RANGE_RE, '$1 ');

  // Treat a hyphenated size like a "(14-ounce)" annotation. When no container
  // unit follows it ("2 6-inch tortillas"), the size stays in the name.
  const sized = line.match(SIZED_RE);
  const match = (sized ? `${sized[1]} (${sized[2]}) ${sized[3]}` : line).match(ING_REGEX);
  let quantity = '', unit = '', rest = line.trim();

  if (match) {
    quantity = (match[1] || '').trim().replace(/-+$/, '');
    const rawUnit = (match[2] || '').trim();
    unit     = UNIT_NORMALIZE[rawUnit.toLowerCase()] || rawUnit;
    rest     = (match[3] || '').trim();
  } else {
    // No unit — try to grab leading number as quantity
    const numMatch = line.match(NUM_REGEX);
    if (numMatch) {
      quantity = numMatch[1].trim().replace(/-+$/, '');
      rest     = numMatch[2].trim();
    }
  }

  // Split preparation at comma: "onions, chopped" → name="onions", preparation="chopped"
  const commaIdx = rest.indexOf(',');
  let name = rest, preparation = '';
  if (commaIdx > 0) {
    name        = rest.slice(0, commaIdx).trim();
    preparation = rest.slice(commaIdx + 1).trim();
  }

  // Strip filler phrases that aren't real preparation instructions
  const PREP_NOISE = /^(or more as needed|as needed|or to taste|to taste|or more|if needed)$/i;
  if (PREP_NOISE.test(preparation)) preparation = '';

  return {
    id: crypto.randomUUID(),
    quantity, unit, name, preparation,
    packageSize: '',
    calories: null, protein: null, fat: null, carbs: null,
  };
}

module.exports = { decodeHtml, parseDurationFromText, parseIngredientLine };
