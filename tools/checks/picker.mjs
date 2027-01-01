import { launch, openShipyard, wait, check } from '../lib.mjs';
for (const [w, h] of [[1280, 760], [844, 390]]) {
  const { browser, page } = await launch({ width: w, height: h });
  await openShipyard(page, ['machinegun', 'jetpack']);
  await wait(500);
  const worst = await page.evaluate(async () => {
    const bar = document.getElementById('yard-bar');
    const picker = document.getElementById('picker');
    const cards = [...document.querySelectorAll('.slot-card')];
    const place = () => [bar.offsetTop, bar.offsetHeight, picker.offsetTop, picker.offsetHeight, picker.offsetLeft];
    const before = place();
    let worst = 0;
    for (const card of [cards[0], cards[1], cards[0], cards[0]]) {
      card.click();
      for (let f = 0; f < 20; f++) {
        await new Promise((r) => requestAnimationFrame(r));
        place().forEach((v, i) => (worst = Math.max(worst, Math.abs(v - before[i]))));
      }
    }
    return worst;
  });
  check(`${w}: shipyard stays still while the picker opens and switches`, worst < 0.5, String(worst));
  await page.screenshot({ path: `tools/shots/picker-${w}.png` });
  await browser.close();
}
