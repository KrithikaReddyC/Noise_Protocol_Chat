import {expect} from '@playwright/test';

export const password = 'Synthetic-browser-password-123';
export function unique(prefix = 'qa') {return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;}

export async function mutate(request, url, data = {}, method = 'POST') {
  const session = await request.get('/api/session');
  const {csrf_token} = await session.json();
  const result = await request.fetch(url, {method, data, headers: {'X-CSRF-Token': csrf_token}});
  expect(result.ok(), `${method} ${url}: ${await result.text()}`).toBeTruthy();
  return result.json();
}

export async function register(page, prefix = 'qa') {
  const username = unique(prefix);
  const result = await mutate(page.request, '/api/auth/signup', {username, password});
  return {...result, username};
}

export async function openWorkspace(page, room = 'main') {
  await page.goto('/app' + (room === 'main' ? '' : '?room=' + encodeURIComponent(room)));
  await expect(page.locator('#message-input')).toBeEnabled();
}

export async function createRoom(page, name, visibility = 'private') {
  return (await mutate(page.request, '/api/rooms', {name, description: 'Synthetic E2E test room', visibility})).room;
}

export async function sendMessage(page, room, content) {
  return (await mutate(page.request, `/api/rooms/${room}/messages`, {content, client_id: unique('message')})).message;
}
