# Rio Paradise

Browser 3D game built with three.js, TypeScript and Vite.

## Commands

- `npm run dev` — start the dev server
- `npm run check` — type check (`tsc`) + unit tests (`vitest run`)
- `npm run build` — type check and production build
- `npm run test:watch` — tests in watch mode

**Always run `npm run check` before reporting a change as done.** It must pass with no errors.

## Structure

- `src/main.ts` — entry point, mounts `Game` into `#app`
- `src/game/Game.ts` — scene, camera, renderer and the animation loop
- `src/game/World.ts` — ground, lights, buildings and their collision boxes (`AABB`)
- `src/game/Character.ts` — player mesh, movement and collision against buildings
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

## Known limitations

- Movement is resolved with a single step per frame and no sweep, so a very large
  `delta` (e.g. after the tab was in the background) can let the character pass
  through thin buildings.
