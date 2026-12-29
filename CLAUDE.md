# Rio Paradise

Browser 3D game built with three.js, TypeScript and Vite.

## Commands

- `npm run dev` — start the dev server
- `npm run check` — type check (`tsc`) + unit tests (`vitest run`)
- `npm run build` — type check and production build
- `npm run test:watch` — tests in watch mode
- `npm run model:export` — re-export `public/models/boy.glb` from `assets/character/boy.blend`
- `npm run model:build` — regenerate the character from scratch (refuses to overwrite the
  `.blend` unless run as `npm run model:build -- --force`)

Blender is expected at `/Applications/Blender.app`; set `BLENDER=/path/to/blender` otherwise.

**Always run `npm run check` before reporting a change as done.** It must pass with no errors.

## Structure

- `src/main.ts` — entry point, mounts `Game` into `#app`
- `src/game/Game.ts` — scene, camera, renderer and the animation loop
- `src/game/scenario.ts` — pure layout data (no three.js): ocean, sand, beach sidewalk,
  avenue, city blocks, buildings, props, colliders, walkable bounds and spawn point.
  Seeded, so the layout is the same on every load. Change the map here.
- `src/game/World.ts` — turns the scenario into meshes and lights; the sun follows the character
- `src/game/collision.ts` — `AABB` type and overlap helpers
- `src/game/Character.ts` — player movement, collision, facing and Walk/Idle animation.
  `root` is the ground-level anchor; the loaded model (or a placeholder box) sits inside it.
- `public/models/boy.glb` — rigged character the game loads (exported, don't edit directly)
- `assets/character/boy.blend` — character source for manual refining in Blender
- `tools/blender/` — Blender Python scripts that build and export the character
- `src/game/InputController.ts` — keyboard (WASD/arrows) to normalized `MoveVector`
- `*.test.ts` — Vitest unit tests, next to the file they test

## Conventions

- TypeScript in strict mode; no `any`. Import local files with the `.ts` extension.
- Use `import type` for type-only imports (`verbatimModuleSyntax` is on).
- Private members use `#private` fields; public fields are `readonly` unless reassigned.
- Tests run in Node with no DOM or WebGL. three.js objects like `Scene` and `Mesh` work
  there, but `WebGLRenderer` does not, so keep game logic testable without rendering
  (e.g. `InputController` takes an injectable `EventTarget`).
- When adding gameplay logic, add or update tests for it.

## Character model

- The `.blend` is the source of truth once it exists. After editing it in Blender, run
  `npm run model:export`. Never run `model:build -- --force` on it unless asked, since that
  discards manual edits.
- Blender space: Z up, the boy faces -Y, left side is +X, about 1.75 m tall. In three.js he
  faces +Z and `Character` scales him with `MODEL_SCALE`.
- The game plays actions named exactly `Walk` and `Idle`; each action is exported as a clip.
  Bones use `.L`/`.R` suffixes (three.js strips the dot, so `Thigh.L` becomes `ThighL`).
- `characterModel.test.ts` validates the exported GLB (clips, skeleton, size).

## Known limitations

- Movement is resolved with a single step per frame and no sweep, so a very large
  `delta` (e.g. after the tab was in the background) can let the character pass
  through thin buildings.
