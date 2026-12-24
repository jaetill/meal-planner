import { test, expect } from '@playwright/test';

// The app only reads the token's claims; the servers check the signature, and
// there are no servers here.
function fakeToken(groups) {
  const claims = {
    'cognito:username': 'tester',
    email: 'tester@example.com',
    'cognito:groups': groups,
  };
  return `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x`;
}

function signIn(page, groups) {
  return page.addInitScript((token) => {
    localStorage.setItem('mp.id.token', token);
    localStorage.setItem('mp.access.token', token);
    localStorage.setItem('mp.expires.at', String(Date.now() + 3_600_000));
  }, fakeToken(groups));
}

// Collects uncaught errors and answers every request that leaves localhost.
// `answer(url, request)` returns the JSON to send, or undefined to refuse.
async function setUp(page, answer = () => undefined) {
  const problems = [];
  page.on('pageerror', (err) => problems.push(`uncaught: ${err.message}`));
  await page.route(
    (url) => url.hostname !== 'localhost',
    (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === 'just.jaetill.com') {
        return route.fulfill({ contentType: 'text/html', body: '<title>Sign-in page</title>' });
      }
      const json = answer(url, route.request());
      if (json === undefined) {
        problems.push(`unexpected request: ${route.request().method()} ${url.href}`);
        return route.abort();
      }
      const status = json?.status ?? 200;
      return route.fulfill({
        status,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(json?.body ?? json),
      });
    },
  );
  return problems;
}

const GROUPS = ['meal-planner-users'];

// The app keys days by UTC date, so keep the browser on UTC too.
test.use({ timezoneId: 'UTC' });
const TODAY = new Date().toISOString().slice(0, 10);

const FILES = {
  '/groups/home/recipes.json': [
    {
      id: 'r1',
      name: 'Test Chili',
      servings: 4,
      tags: ['dinner'],
      ingredients: [{ name: 'beans', amount: '2', unit: 'cans' }],
      directions: [{ text: 'Simmer for 20 minutes.', duration: 1200 }],
    },
  ],
  '/groups/home/meal-plans.json': [{ id: 'p1', date: TODAY, meal: 'Dinner', recipeId: 'r1' }],
  '/groups/home/staples.json': [],
  '/groups/home/aisle-orders.json': {},
};

function backend(files) {
  return (url) => {
    if (url.pathname === '/prod/groups') {
      if (url.searchParams.get('action') === 'incoming') return { shares: [] };
      if (url.searchParams.get('action') === 'members') return { members: [] };
      return { groups: [{ groupId: 'home', name: 'Test Kitchen', role: 'admin' }] };
    }
    if (url.hostname === 'meals.jaetill.com') return files[url.pathname];
    return undefined;
  };
}

test('sends a signed-out visitor to the sign-in page', async ({ page }) => {
  const problems = await setUp(page);
  await page.goto('/');
  await page.waitForURL('https://just.jaetill.com/oauth2/authorize?**');
  expect(new URL(page.url()).searchParams.get('client_id')).toBe('2g8kng7thvouq1ami8cm336gbb');
  expect(problems).toEqual([]);
});

test('the sign-in return page reports a failure instead of hanging', async ({ page }) => {
  const problems = await setUp(page);
  await page.goto('/callback.html?error=access_denied');
  await expect(page.locator('#status')).toContainText('Sign-in failed');
  expect(problems).toEqual([]);
});

test('opens the recipe book, a recipe and every tab', async ({ page }) => {
  const problems = await setUp(page, backend(FILES));
  await signIn(page, GROUPS);
  await page.goto('/');

  await page.getByText('Test Chili').click();
  await expect(page.getByText('Simmer for 20 minutes.')).toBeVisible();

  const nav = page.getByRole('navigation');
  const content = page.locator('#app-content');
  await nav.getByRole('button', { name: 'Meal Plan' }).click();
  await expect(content.getByText('Test Chili')).toBeVisible();
  await nav.getByRole('button', { name: 'Grocery' }).click();
  await expect(content.getByText('beans')).toBeVisible();
  await nav.getByRole('button', { name: 'Household' }).click();
  await expect(content.getByText('Test Kitchen')).toBeVisible();
  await nav.getByRole('button', { name: 'Recipes' }).click();
  await expect(page.getByText('Test Chili')).toBeVisible();

  expect(problems).toEqual([]);
});

// Every save replaces a whole file, so editing after a failed load would
// overwrite the real recipe book or staples.
test('blocks editing when part of the household fails to load', async ({ page }) => {
  await setUp(page, backend({ ...FILES, '/groups/home/staples.json': { status: 503, body: {} } }));
  await signIn(page, GROUPS);
  await page.goto('/');

  await expect(page.getByText('Could not load your household.')).toBeVisible();
  for (const name of ['Recipes', 'Meal Plan', 'Grocery', 'Household']) {
    await expect(page.getByRole('navigation').getByRole('button', { name })).toBeDisabled();
  }
});
