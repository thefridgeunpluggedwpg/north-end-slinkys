# North End Slinkys

Prototype v0.1.1. A simple arcade first-person shooter.

- WASD: move
- Mouse: look
- Left click: fire
- Right click: aim
- R: reload
- 1–4, Q or mouse wheel: change weapon
- Shift: sprint
- Space: jump
- F: full screen
- Esc: pause

Serve this folder with any static web server. Phone controls appear on touch devices.

Collect floating first-aid kits (green rings) and ammunition (amber rings). Pickups return after 25 seconds.

## Shared modules
- Map: src/world.js, src/block.js, src/neighbourhood.js, src/sky.js, src/vista.js, src/boundary.js
- Estate: src/blackcard-mansion.js, src/estate-forest.js, src/mansion-site.js
- Player and collision: src/player.js, src/walk.js
- Weapons: src/weapons.js
- Enemies: src/enemies.js, src/slinkys.js, src/zombies.js
- Props and pickups: src/props.js
- Shooter entry point: src/main.js
