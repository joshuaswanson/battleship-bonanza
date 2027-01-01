import { launch, wait, check } from '../lib.mjs';

const { browser, page } = await launch({ width: 1280, height: 800 });
await page.evaluate(() => {
  localStorage.clear();
  localStorage.setItem('bb-setup', JSON.stringify({ ...window.__bb.setup, map: 'retired', mode: 'old', arena: 'old' }));
});
await page.reload({ waitUntil: 'networkidle0' });
if (process.env.CI) await page.evaluate(() => { window.__bb.skipRender = true; });
check('retired settings fall back to a race', await page.evaluate(() => {
  const { setup } = window.__bb;
  return setup.map === 'random' && !('mode' in setup) && !('arena' in setup);
}));
await wait(1500);
await page.screenshot({ path: 'tools/shots/screen-title.png' });
await page.click('#btn-howto');
await wait(500);
await page.screenshot({ path: 'tools/shots/screen-howto.png' });
await page.click('#btn-howto-close');
await page.click('#btn-settings');
await wait(500);
await page.screenshot({ path: 'tools/shots/screen-settings.png' });
await page.click('#toggle-music');
check('music toggle saves', await page.evaluate(() => localStorage.getItem('bb-music') === '0'));
await page.click('#toggle-music');
await page.click('#btn-settings-close');
await page.click('#btn-play');
await wait(1600);
await page.screenshot({ path: 'tools/shots/screen-shipyard.png' });
check('one button leads on from a ready boat', await page.evaluate(() =>
  !document.getElementById('btn-start').disabled && getComputedStyle(document.getElementById('picker')).visibility === 'hidden'));
const pick = (slot, id) => page.evaluate((slot, id) => {
  const card = document.querySelector(`.slot-card[data-slot="${slot}"]`);
  if (card.getAttribute('aria-expanded') !== 'true') card.click();
  document.querySelector(`.tile[data-id="${id}"]`)?.click();
  return window.__bb.setup.items.join(',');
}, slot, id);
check('a pick replaces what was in the slot', (await pick(0, 'laser')) === 'laser,jetpack');
check('jet pack is not offered in the front', (await pick(0, 'jetpack')) === 'laser,jetpack');
check('an item that cannot trade places stays put', (await pick(1, 'laser')) === 'laser,jetpack');
check('back slot takes a new item', (await pick(1, 'saw')) === 'laser,saw');
check('picking the other slot\'s item swaps them', (await pick(0, 'saw')) === 'saw,laser');
await page.keyboard.press('Escape');
check('escape closes the picker', await page.evaluate(() => !document.getElementById('picker').classList.contains('on')));
await page.click('#btn-start');
await wait(1600);
await page.screenshot({ path: 'tools/shots/screen-courses.png' });
check('courses and online play are available directly', await page.evaluate(() =>
  document.querySelectorAll('.map-card').length === 10 && document.getElementById('btn-online').offsetWidth > 0));
await page.click('.map-card[data-map="jungle"]');
await page.click('#btn-go');
await page.waitForFunction(() => window.__bb.race && !window.__bb.race.attract, { timeout: 60000 });
check('chosen course is raced', await page.evaluate(() => window.__bb.race.track.map.id === 'jungle'));
check('no page errors', page.errors.length === 0, page.errors[0]);
await browser.close();
