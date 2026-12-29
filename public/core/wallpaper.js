/**
 * Desktop background. mountWallpaper(el, { user, surface }) → cleanup.
 * The scenery goes in `el`; the clickable plants of the Garden go in `surface`, above it.
 */
import { bus } from './bus.js';
import { settings } from './state.js';
import { createScene } from './garden-scene.js';
import { createGarden } from './garden-plants.js';

export function mountWallpaper(el, { user, surface } = {}) {
  const scene = createScene(el, { seed: user?.id, weather: settings.get('wallpaper', 'forest') });
  let garden = null;
  const apply = () => {
    scene.update({ weather: settings.get('wallpaper', 'forest') });
    const wanted = settings.get('garden', true) !== false;
    if (wanted && !garden && surface) garden = createGarden(surface);
    else if (!wanted && garden) {
      garden.destroy();
      garden = null;
    }
  };
  apply();
  const off = bus.on('settings:changed', apply);
  return () => {
    off();
    garden?.destroy();
    scene.destroy();
  };
}
