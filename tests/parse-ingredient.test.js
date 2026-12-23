// Regression tests for issue #67 — parseIngredientLine Unicode fraction handling.
// Verifies that real Unicode fraction characters (½ ¼ ¾ ⅓ ⅔) are correctly parsed
// after the PR #65 regex fix. parse-utils.js is a pure module (no AWS deps) so no
// mocking is needed.

import { describe, it, expect } from 'vitest';
import { parseIngredientLine } from '../lambda/lib/parse-utils.js';

describe('parseIngredientLine — Unicode fraction quantities', () => {
  it('parses "½ cup flour"', () => {
    expect(parseIngredientLine('½ cup flour')).toMatchObject({
      quantity: '½',
      unit: 'cup',
      name: 'flour',
    });
  });

  it('parses "¼ tsp salt"', () => {
    expect(parseIngredientLine('¼ tsp salt')).toMatchObject({
      quantity: '¼',
      unit: 'tsp',
      name: 'salt',
    });
  });

  it('parses "⅓ cup sugar"', () => {
    expect(parseIngredientLine('⅓ cup sugar')).toMatchObject({
      quantity: '⅓',
      unit: 'cup',
      name: 'sugar',
    });
  });

  it('parses "¾ cup milk"', () => {
    expect(parseIngredientLine('¾ cup milk')).toMatchObject({
      quantity: '¾',
      unit: 'cup',
      name: 'milk',
    });
  });

  it('parses "⅔ cup buttermilk"', () => {
    expect(parseIngredientLine('⅔ cup buttermilk')).toMatchObject({
      quantity: '⅔',
      unit: 'cup',
      name: 'buttermilk',
    });
  });
});

describe('parseIngredientLine — numeric quantity without unit', () => {
  it('extracts quantity from "2 cloves garlic"', () => {
    expect(parseIngredientLine('2 cloves garlic')).toMatchObject({
      quantity: '2',
      unit: 'clove',
      name: 'garlic',
    });
  });

  it('extracts quantity from unitless line "2 eggs"', () => {
    expect(parseIngredientLine('2 eggs')).toMatchObject({
      quantity: '2',
      unit: '',
      name: 'eggs',
    });
  });

  it('returns empty quantity for bare ingredient "salt"', () => {
    expect(parseIngredientLine('salt')).toMatchObject({
      quantity: '',
      unit: '',
      name: 'salt',
    });
  });
});

describe('parseIngredientLine — unit normalization', () => {
  it('normalizes "tablespoons" to "tbsp"', () => {
    expect(parseIngredientLine('2 tablespoons butter')).toMatchObject({ unit: 'tbsp' });
  });
  it('normalizes "teaspoon" to "tsp"', () => {
    expect(parseIngredientLine('1 teaspoon vanilla')).toMatchObject({ unit: 'tsp' });
  });
  it('normalizes "pounds" to "lb"', () => {
    expect(parseIngredientLine('1 pounds chicken')).toMatchObject({ unit: 'lb' });
  });
  it('normalizes "ounces" to "oz"', () => {
    expect(parseIngredientLine('4 ounces cream cheese')).toMatchObject({ unit: 'oz' });
  });
  it('normalizes "fluid ounces" to "fl oz"', () => {
    expect(parseIngredientLine('8 fluid ounces stock')).toMatchObject({ unit: 'fl oz' });
  });
});

describe('parseIngredientLine — preparation extraction', () => {
  it('splits comma-separated preparation from "1 cup onions, chopped"', () => {
    expect(parseIngredientLine('1 cup onions, chopped')).toMatchObject({
      quantity: '1',
      unit: 'cup',
      name: 'onions',
      preparation: 'chopped',
    });
  });

  it('strips filler prep phrases like "to taste"', () => {
    expect(parseIngredientLine('1 tsp salt, to taste')).toMatchObject({
      name: 'salt',
      preparation: '',
    });
  });
});

describe('parseIngredientLine — HTML entity decoding (#166)', () => {
  it('decodes &frac12; fraction entity in quantity', () => {
    expect(parseIngredientLine('1 &frac12; cups chicken broth')).toMatchObject({
      unit: 'cup',
      name: 'chicken broth',
    });
  });

  it('decodes &nbsp; between quantity and unit', () => {
    expect(parseIngredientLine('3&nbsp;cups chicken broth')).toMatchObject({
      quantity: '3',
      unit: 'cup',
      name: 'chicken broth',
    });
  });

  it('decodes &nbsp; between unit and ingredient name', () => {
    expect(parseIngredientLine('1 cup&nbsp;heavy cream')).toMatchObject({
      quantity: '1',
      unit: 'cup',
      name: 'heavy cream',
    });
  });
});

describe('parseIngredientLine — range quantities (#166)', () => {
  it('normalizes "X to Y unit name" range, keeping minimum', () => {
    expect(parseIngredientLine('2 to 3 cups chicken broth')).toMatchObject({
      quantity: '2',
      unit: 'cup',
      name: 'chicken broth',
    });
  });

  it('preserves "X-Y" hyphenated range as quantity string', () => {
    expect(parseIngredientLine('2-3 cups chicken broth')).toMatchObject({
      quantity: '2-3',
      unit: 'cup',
      name: 'chicken broth',
    });
  });
});

describe('parseIngredientLine — qualifier prefixes (#166)', () => {
  it('strips "about" prefix before parsing', () => {
    expect(parseIngredientLine('about 2 cups chicken broth')).toMatchObject({
      quantity: '2',
      unit: 'cup',
      name: 'chicken broth',
    });
  });

  it('strips "approximately" prefix before parsing', () => {
    expect(parseIngredientLine('approximately 1 teaspoon salt')).toMatchObject({
      quantity: '1',
      unit: 'tsp',
      name: 'salt',
    });
  });
});

describe('parseIngredientLine — annotation before unit (#166)', () => {
  it('skips parenthetical annotation between quantity and unit', () => {
    expect(parseIngredientLine('1 (10-oz) can diced green chiles')).toMatchObject({
      quantity: '1',
      unit: 'can',
      name: 'diced green chiles',
    });
  });

  it('skips annotation for plural cans with preparation', () => {
    expect(parseIngredientLine('2 (15-oz) cans Great Northern beans, drained')).toMatchObject({
      quantity: '2',
      unit: 'can',
      name: 'Great Northern beans',
      preparation: 'drained',
    });
  });
});

describe('parseIngredientLine — additional Unicode fractions (#166)', () => {
  it('parses ⅛ tsp', () => {
    expect(parseIngredientLine('⅛ tsp cayenne pepper')).toMatchObject({
      quantity: '⅛',
      unit: 'tsp',
      name: 'cayenne pepper',
    });
  });

  it('parses ⅜ cup', () => {
    expect(parseIngredientLine('⅜ cup flour')).toMatchObject({
      quantity: '⅜',
      unit: 'cup',
    });
  });
});

describe('parseIngredientLine — unit with no ingredient name (#166)', () => {
  it('parses "2 cups" with no trailing ingredient', () => {
    expect(parseIngredientLine('2 cups')).toMatchObject({
      quantity: '2',
      unit: 'cup',
      name: '',
    });
  });
});

describe('parseIngredientLine — package sizes (#168)', () => {
  it.each([
    ['1 14-ounce can diced tomatoes', '1', 'can', 'diced tomatoes'],
    ['2 14.5-oz cans tomatoes', '2', 'can', 'tomatoes'],
    ['2 (15-oz.) cans white beans', '2', 'can', 'white beans'],
    ['2 6-inch tortillas', '2', '', '6-inch tortillas'],
    ['1 1/2-inch piece ginger', '1 1/2', 'inch', 'piece ginger'],
  ])('%s', (line, quantity, unit, name) => {
    expect(parseIngredientLine(line)).toMatchObject({ quantity, unit, name });
  });
});
