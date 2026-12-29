// Redraws server/demo/pictures/*.png from art.js. Run after changing a drawing: node server/demo/render.mjs
import { chromium } from 'playwright';
import * as art from './art.js';

const pictures = {
  'Wood-map': [art.woodMap, 960, 640],
  'Brook-at-dawn': [art.brookAtDawn, 960, 600],
  'Grandmother-oak': [art.grandmotherOak, 960, 600],
  'Bluebell-bank': [art.bluebellBank, 960, 600],
  'Tawny-owl': [art.tawnyOwl, 720, 720],
  'Winter-treeline': [art.winterTreeline, 960, 600],
};
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const page = await browser.newPage();
for (const [name, [draw, width, height]] of Object.entries(pictures)) {
  await page.setViewportSize({ width, height });
  await page.setContent(`<body style="margin:0">${draw()}</body>`);
  await page.screenshot({ path: new URL(`./pictures/${name}.png`, import.meta.url).pathname });
}
await browser.close();
