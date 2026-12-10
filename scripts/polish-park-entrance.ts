/** Apply the stone entrance design to the edited map without regenerating the park. */
import { readFileSync, writeFileSync } from "node:fs";

const file = "assets/maps/park.json";
const map = JSON.parse(readFileSync(file, "utf8"));
const layer = (name: string) => map.layers.find((l: { name: string }) => l.name === name);
const spawn = layer("spawns").objects.find((o: { name: string }) => o.name === "entrance");
const cx = Math.floor(spawn.x / 32), gate = Math.floor(spawn.y / 32) - 3;
const ground = layer("ground").data, obstacles = layer("obstacles").data;
const editor = map.editor3d ??= { trees: {}, heights: {}, lamps: [] };
editor.groundStyles ??= {};
// Preserve seats, shops, tables, water and the perimeter; only tidy loose scenery.
const occupied = new Set<number>();
for (const name of ["seats", "trucks", "tables"]) for (const o of layer(name)?.objects ?? []) {
  for (let y = Math.floor(o.y / 32); y < Math.ceil((o.y + o.height) / 32); y++)
    for (let x = Math.floor(o.x / 32); x < Math.ceil((o.x + o.width) / 32); x++) occupied.add(y * map.width + x);
}
function tile(x: number, y: number, surface: number, obstacle = 0) {
  const i = y * map.width + x;
  if (x < 1 || y < 1 || x >= map.width - 1 || y >= map.height - 1 || occupied.has(i) || [5, 6, 15].includes(ground[i]) || obstacles[i] === 10) return false;
  ground[i] = surface; obstacles[i] = obstacle;
  delete editor.trees?.[i]; delete editor.treeScales?.[i];
  delete editor.groundStyles[i]; // Use the park's quiet, pale plaza paving.
  return true;
}
// Clear arrival space and a five-tile-wide approach into the park.
for (let y = gate - 3; y <= gate + 5; y++) for (let x = cx - 5; x <= cx + 5; x++) {
  if (y < gate && Math.abs(x - cx) > 2) continue;
  tile(x, y, 4);
}
// Low planting islands define the threshold; the central five tiles stay open.
for (const side of [-1, 1]) for (let x = cx + side * 4 - 1; x <= cx + side * 4 + 1; x++) {
  tile(x, gate - 1, 1, 14);
  tile(x, gate, 1, side === -1 ? 9 : 14);
}
let entrance = layer("entrance-design");
if (!entrance) {
  entrance = { id: map.nextlayerid++, name: "entrance-design", type: "objectgroup", draworder: "topdown", x: 0, y: 0, opacity: 1, visible: true, objects: [] };
  map.layers.push(entrance);
}
const previous = entrance.objects.find((o: { name: string }) => o.name === "entrance-stone");
entrance.objects = [{ id: previous?.id ?? map.nextobjectid++, name: "entrance-stone", type: "entrance-stone", x: (cx - 5) * 32, y: gate * 32, width: 96, height: 32, rotation: 0, visible: true,
  properties: [{ name: "label", type: "string", value: "EVERYONE's PARK" }, { name: "subtitle", type: "string", value: "공원 입구" }] }];
// Re-running replaces these lamps rather than duplicating them.
editor.lamps = editor.lamps.filter((o: { name?: string }) => !o.name?.startsWith("entrance-lamp-"));
for (const side of [-1, 1]) editor.lamps.push({ name: `entrance-lamp-${side}`, x: (cx + side * 5) * 32, y: (gate - 2) * 32, style: "copper" });
writeFileSync(file, JSON.stringify(map));
console.log(`Stone entrance at (${cx}, ${gate}); spawn preserved at (${spawn.x / 32}, ${spawn.y / 32}).`);
