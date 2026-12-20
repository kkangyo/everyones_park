import { TOOTHPICK } from './meshy-trays.js';
// Hand-held food containers and picked bites use Meshy-generated assets.
export function createFoodModels(T, peanuts, trays) {
  const phase = (stage, sub) => {
    if (!Number.isInteger(stage) || stage < 0 || stage > 2) throw Error('Invalid 3D food stage');
    return Math.min(5, Math.max(0, Math.floor(sub) || 0));
  };
  return {
    has: id => id === 'ttangkongppang' || trays.has(id),
    build: (id, stage = 0, sub = 0) => id === 'ttangkongppang' ? peanuts.build(stage, phase(stage, sub)) : trays.build(id, stage, sub),
    picked: (id, half = 0) => id === 'ttangkongppang' ? peanuts.picked(half) : trays.picked(id),
    pickedHeight: id => trays.has(id) ? TOOTHPICK.food : .115,
    pickedReach: id => trays.has(id) ? .04 + TOOTHPICK.food * Math.SQRT1_2 : .13,
    tip: (id, stage, sub = 0) => id === 'ttangkongppang' ? peanuts.build(stage, phase(stage, sub)).userData.tip : trays.build(id, stage, sub).userData.tip,
  };
}
