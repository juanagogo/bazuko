import { Group, MeshStandardMaterial } from 'three';
import { Batch } from '../world/bogota/ZoneGeometry.js';
import { marketCrate, marketRect } from '../world/bogota/MarketFinish.js';
import { MarketProduce } from '../world/bogota/MarketProduce.js';
import { withVisualRandom } from '../world/bogota/VisualRandom.js';

// El origen apoya en el mostrador. Los agarres están debajo del labio superior de los testeros.
export const BASKET_GRIP_HEIGHT = .19;
export const BASKET_GRIP_X = .242;
let original;

function buildBasket() {
  const group = new Group(), batch = new Batch(), frame = batch.frame(4);
  const plastic = new MeshStandardMaterial({ color: '#49765a', roughness: .76, name: 'Plástico de la canasta' });
  marketCrate(frame, plastic, 0, 0, 0, .50, .217, .34, 0, null, 'doorGreen');
  frame.box(plastic, 0, .009, 0, .48, .025, .32, marketRect('doorGreen'));
  batch.finish(group, { name: 'Canasta del favor', visualOnly: true });
  const basket = group.children[0];
  const produce = new MarketProduce();
  produce.tray('tomato', 0, .10, 0, .44, .28, 7623, 0, 'full');
  produce.finish(basket);
  return basket.removeFromParent();
}

/** La canastilla de la plaza y su surtido comparten geometría en el puesto, las manos y el comedor. */
export function createFavorBasket() {
  return withVisualRandom(() => {
    original ??= buildBasket();
    return original.clone();
  });
}
