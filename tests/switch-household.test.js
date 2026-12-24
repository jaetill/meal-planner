import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from '../src/js/data/index.js';

const HOME = 'aaaaaaaa-1111-4111-8111-111111111111';
const NEW = 'bbbbbbbb-2222-4222-8222-222222222222';
const HTML = '<!DOCTYPE html>';

let files;
let broken;

const reply = (body, type = 'application/json') =>
  new Response(type === 'text/html' ? body : JSON.stringify(body), {
    headers: { 'content-type': type },
  });

beforeEach(async () => {
  broken = null;
  files = {
    [`groups/${HOME}/staples.json`]: ['salt'],
    [`groups/${HOME}/aisle-orders.json`]: { store: ['1'] },
    [`groups/${NEW}/staples.json`]: ['rice'],
  };
  localStorage.setItem('mp.id.token', `x.${btoa('{"cognito:username":"me"}')}.y`);
  localStorage.setItem('mp.expires.at', String(Date.now() + 3_600_000));
  localStorage.setItem('activeGroupId', HOME);
  vi.stubGlobal('fetch', async (url) => {
    if (url.endsWith('/groups')) {
      return reply({ groups: [HOME, NEW].map((groupId) => ({ groupId, name: groupId })) });
    }
    if (broken && url.endsWith(broken)) return new Response('', { status: 503 });
    const key = Object.keys(files).find((k) => url.endsWith(k));
    return key ? reply(files[key]) : reply(HTML, 'text/html');
  });
  await data.loadActiveGroup();
  await data.loadHousehold();
});
afterEach(() => vi.unstubAllGlobals());

describe('switching households', () => {
  it("replaces all of the old household's data", async () => {
    await data.switchGroup(NEW);
    expect(data.activeGroup.groupId).toBe(NEW);
    expect(data.staples).toEqual(['rice']);
    expect(data.aisleOrders).toEqual({});
  });

  it('stays where it was when the new data cannot be loaded', async () => {
    broken = `${NEW}/staples.json`;
    await expect(data.switchGroup(NEW)).rejects.toThrow('503');
    expect(data.activeGroup.groupId).toBe(HOME);
    expect(data.staples).toEqual(['salt']);
    expect(localStorage.getItem('activeGroupId')).toBe(HOME);
  });
});
