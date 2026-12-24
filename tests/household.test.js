// Only a household's own members may change its recipes or plan its menu.
import Module, { createRequire } from 'node:module';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const GROUP = '11111111-2222-4333-8444-555555555555';

let objects;
let puts;
class GetObjectCommand { constructor(input) { this.input = input; } }
class PutObjectCommand { constructor(input) { this.input = input; } }
class S3Client {
  async send(cmd) {
    if (cmd instanceof PutObjectCommand) {
      puts.push(cmd.input.Key);
      objects[cmd.input.Key] = JSON.parse(cmd.input.Body);
      return {};
    }
    const value = objects[cmd.input.Key];
    if (value instanceof Error) throw value;
    if (value === undefined) throw Object.assign(new Error('missing'), { name: 'NoSuchKey' });
    return { Body: { transformToString: async () => JSON.stringify(value) } };
  }
}
const stubs = {
  '@aws-sdk/client-s3': { S3Client, GetObjectCommand, PutObjectCommand },
  '@aws-sdk/client-secrets-manager': {
    SecretsManagerClient: class { async send() { return { SecretString: '{}' }; } },
    GetSecretValueCommand: class {},
  },
  './lib/sentry': { Sentry: { wrapHandler: (h) => h } },
};
const load = Module._load;
Module._load = (id, ...rest) => stubs[id] ?? load(id, ...rest);
let save, plan, groups;
try {
  save = require('../lambda/save.js').handler;
  plan = require('../lambda/plan.js').handler;
  groups = require('../lambda/groups.js').handler;
} finally {
  Module._load = load;
}

const call = (handler, path, userId, body, cognitoGroups = 'meal-planner-users') => handler({
  httpMethod: 'POST',
  path,
  requestContext: { authorizer: { claims: { 'cognito:username': userId, 'cognito:groups': cognitoGroups } } },
  body: JSON.stringify(body),
});
const saveAs = (userId, over) => call(save, '/save', userId, { key: 'recipes.json', data: [], groupId: GROUP, ...over });

beforeEach(() => {
  puts = [];
  objects = { [`groups/${GROUP}/info.json`]: { members: [{ userId: 'jason' }, { userId: 'heidi' }] } };
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('household membership', () => {
  it('lets every household member save', async () => {
    for (const user of ['jason', 'heidi']) expect((await saveAs(user)).statusCode).toBe(200);
    expect(puts).toEqual([`groups/${GROUP}/recipes.json`, `groups/${GROUP}/recipes.json`]);
  });

  it.each(['recipes.json', 'meal-plans.json', 'staples.json', 'aisle-orders.json'])(
    'stops an approved user outside the household from writing %s', async (key) => {
      expect((await saveAs('friend', { key })).statusCode).toBe(403);
      expect(puts).toEqual([]);
    },
  );

  it.each([undefined, 'not-a-uuid', '99999999-2222-4333-8444-555555555555'])(
    'rejects a missing, malformed or unknown household (%s)', async (groupId) => {
      expect((await saveAs('jason', { groupId })).statusCode).toBe(403);
      expect(puts).toEqual([]);
    },
  );

  it('reports an S3 failure as an error, not as lost membership', async () => {
    objects[`groups/${GROUP}/info.json`] = Object.assign(new Error('slow down'), { name: 'SlowDown' });
    expect((await saveAs('jason')).statusCode).toBe(500);
    expect(puts).toEqual([]);
  });

  it('keeps menu planning inside the household', async () => {
    const body = { action: 'generate', groupId: GROUP, week: '2026-W52' };
    expect((await call(plan, '/plan', 'friend', body)).statusCode).toBe(403);
    // A member gets past the check and fails later, on the empty recipe book.
    objects[`groups/${GROUP}/recipes.json`] = [];
    const res = await call(plan, '/plan', 'heidi', body);
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain('No recipes found');
  });
});

describe('from first sign-in to a shared kitchen', () => {
  const post = async (user, body) => JSON.parse((await call(groups, '/groups', user, body)).body);
  const get = async (user, action) => JSON.parse((await groups({
    httpMethod: 'GET',
    queryStringParameters: { action },
    requestContext: { authorizer: { claims: { 'cognito:username': user, 'cognito:groups': 'meal-planner-users' } } },
  })).body);
  const recipe = { id: 'r1', name: "Grandma's chili" };

  beforeEach(() => { objects = {}; });

  it('gives a new person an empty start instead of an error', async () => {
    expect(await get('jason')).toEqual({ groups: [] });
    expect(await get('jason', 'incoming')).toEqual({ shares: [] });
  });

  it('lets someone join a household and then plan its menu', async () => {
    const { group } = await post('jason', { action: 'create', name: 'Tilley kitchen' });
    const menu = { key: 'meal-plans.json', data: [{ id: 'm1' }], groupId: group.groupId };
    expect((await saveAs('heidi', menu)).statusCode).toBe(403);

    const { code } = await post('jason', { action: 'invite', groupId: group.groupId });
    await post('heidi', { action: 'join', code });

    expect((await saveAs('heidi', menu)).statusCode).toBe(200);
    expect((await get('heidi')).groups.map((g) => g.groupId)).toEqual([group.groupId]);
  });

  it('gives a friend a copy of a recipe without access to the household', async () => {
    const mine = (await post('jason', { action: 'create', name: 'Mine' })).group.groupId;
    const theirs = (await post('friend', { action: 'create', name: 'Theirs' })).group.groupId;

    await post('jason', { action: 'share', targetUsername: 'friend', recipe });
    const { shares } = await get('friend', 'incoming');
    await post('friend', { action: 'acceptShare', shareId: shares[0].shareId, groupId: theirs });

    const [copy] = objects[`groups/${theirs}/recipes.json`];
    expect(copy.name).toBe(recipe.name);
    expect(copy.id).not.toBe(recipe.id);
    expect((await saveAs('friend', { groupId: mine })).statusCode).toBe(403);
  });
});

describe('adding and removing people', () => {
  const ADMIN = '[admins meal-planner-users]';
  const NEW_ID = 'aaaaaaaa-2222-4333-8444-555555555555';
  const post = (user, body, as) => call(groups, '/groups', user, body, as);
  let groupId;

  beforeEach(async () => {
    objects = {};
    groupId = JSON.parse((await post('jason', { action: 'create', name: 'Kitchen' })).body).group.groupId;
  });
  const add = (over = {}, user = 'jason', as = ADMIN) =>
    post(user, { action: 'addMember', groupId, userId: NEW_ID, email: 'new@example.com', ...over }, as);
  const remove = (userId, user = 'jason') => post(user, { action: 'removeMember', groupId, userId });

  it('puts an invited person straight into the household, once', async () => {
    expect((await add()).statusCode).toBe(200);
    expect((await add()).statusCode).toBe(200);
    expect(objects[`users/${NEW_ID}/groups.json`]).toHaveLength(1);
    expect(objects[`groups/${groupId}/info.json`].members).toMatchObject([
      { userId: 'jason', role: 'owner' }, { userId: NEW_ID, email: 'new@example.com', role: 'member' },
    ]);
    expect((await saveAs(NEW_ID, { groupId })).statusCode).toBe(200);
  });

  it('lets only an admin who belongs to the household add people', async () => {
    expect((await add({}, 'jason', 'meal-planner-users')).statusCode).toBe(403);
    expect((await add({}, 'other-admin')).statusCode).toBe(403);
    expect((await add({ userId: '../jason' })).statusCode).toBe(400);
    expect(objects[`groups/${groupId}/info.json`].members).toHaveLength(1);
  });

  it('cuts off someone the owner removes, including their old invite codes', async () => {
    const { code } = JSON.parse((await post('jason', { action: 'invite', groupId })).body);
    await post(NEW_ID, { action: 'join', code });
    expect((await saveAs(NEW_ID, { groupId })).statusCode).toBe(200);

    expect((await remove(NEW_ID)).statusCode).toBe(200);
    expect((await saveAs(NEW_ID, { groupId })).statusCode).toBe(403);
    expect(objects[`users/${NEW_ID}/groups.json`]).toEqual([]);
    expect((await post(NEW_ID, { action: 'join', code })).statusCode).toBe(410);
  });

  it('lets only the owner remove people, and never the owner', async () => {
    await add();
    expect((await remove('jason', NEW_ID)).statusCode).toBe(403);
    expect((await remove(NEW_ID, 'stranger')).statusCode).toBe(403);
    expect((await remove('jason')).statusCode).toBe(400);
    expect(objects[`groups/${groupId}/info.json`].members).toHaveLength(2);
  });
});
