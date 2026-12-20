export function createDrinkSteam(T) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  const glow = context.createRadialGradient(32, 32, 0, 32, 32, 31);
  glow.addColorStop(0, "rgba(255,255,255,.85)");
  glow.addColorStop(0.35, "rgba(255,255,255,.55)");
  glow.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = glow;
  context.fillRect(0, 0, 64, 64);
  const texture = new T.CanvasTexture(canvas);
  const origin = new T.Vector3();

  function update(character, dt, foodTip) {
    const model = character.model;
    for (const steam of model.drinkSteam?.values() ?? []) steam.visible = false;
    for (const held of character.hands) {
      if (!held.item.hot || held.item.kind !== "drink") continue;
      const food = model.food[held.side], cup = food.anchor.children[0];
      if (!cup) continue;
      const broth = held.item.id === "eomuk-soup";
      const puffCount = broth ? 16 : 10;
      model.drinkSteam ??= new Map();
      let steam = model.drinkSteam.get(held.side);
      if (!steam) {
        steam = new T.Group();
        steam.name = "drink-steam";
        steam.userData.time = 0;
        for (let i = 0; i < 16; i++) {
          const material = new T.SpriteMaterial({
            map: texture, transparent: true, opacity: 0, depthWrite: false,
            color: 0xfff9ed, toneMapped: false,
          });
          const sprite = new T.Sprite(material);
          sprite.renderOrder = 4;
          steam.add(sprite);
        }
        model.root.add(steam);
        model.drinkSteam.set(held.side, steam);
      }
      steam.visible = true;
      steam.userData.time += dt;
      // 컵이 손 사이로 옮겨지고 손목 배율이 보정된 뒤 실제 테두리 위치를 잰다.
      const shown = food.shown;
      const rim = foodTip(held.item.id, shown?.stage ?? held.stage, shown?.sub ?? 0) + 0.008;
      if (cup.isSprite) {
        cup.getWorldPosition(origin);
        origin.y += rim;
      } else {
        cup.localToWorld(origin.set(0, rim, 0));
      }
      steam.position.copy(model.root.worldToLocal(origin));
      steam.children.forEach((sprite, i) => {
        sprite.visible = i < puffCount;
        const age = (steam.userData.time / (broth ? 2.1 : 1.8) + i / puffCount) % 1;
        const strand = i % 2 ? 1 : -1;
        sprite.position.set(
          strand * 0.025 + Math.sin(age * 6 + strand) * 0.016 * age,
          0.008 + age * (broth ? 0.28 : 0.23),
          Math.sin(age * 4 + i) * 0.012,
        );
        sprite.scale.set(0.045 + age * 0.07, 0.065 + age * 0.10, 1);
        sprite.material.opacity = (broth ? 0.54 : 0.34) * Math.sin(Math.PI * age) ** 1.5;
      });
    }
  }

  function dispose(model) {
    for (const steam of model.drinkSteam?.values() ?? []) {
      for (const sprite of steam.children) sprite.material.dispose();
      steam.parent?.remove(steam);
    }
    model.drinkSteam?.clear();
  }

  return { update, dispose };
}
