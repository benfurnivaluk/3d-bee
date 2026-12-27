# Scene format

One document describes an experience. The editor, the browser preview and the headset app all read it.

- Definition: `packages/schema/src/schema.ts` (zod). For other languages: `packages/schema/experience.schema.json`.
- Version: `schemaVersion`, now `1.0.0`. A document with another version is refused.

## Conventions

| | |
|---|---|
| Units | Metres. Sizes are at scale 1 |
| Axes | Right-handed, +Y up, −Z forward. A person of 1.6 m stands on y = 0 |
| Rotation | Degrees, applied in the order Y, X, Z |
| Hierarchy | `parentId`. Position, rotation and scale are relative to the parent |
| Colour | sRGB as `#rrggbb` |
| Materials | Metal and roughness, base colour × texture, optional glow |
| Light | `intensity` 1 lights a white wall facing it fully. Point and spot lights fade to zero at `range` |
| Sky | Gradient from `skyBottom` at the horizon to `skyTop` |
| Fog | Exponential: `1 − e^(−density × distance)` |
| Identifiers | Stable, unique in the document, never reused. Interactions, goals and edits refer to them |

## Interactions

Data only: *when* an event happens to a source, *then* do up to ten actions.

- Events: `object_selected`, `object_grabbed`, `object_released`, `button_activated`, `scene_started`, `objective_completed`, `experience_completed`
- Actions: `show_panel`, `hide_panel`, `toggle_panel`, `inspect_object`, `play_sound`, `play_animation`, `teleport_player`, `go_to_scene`, `complete_objective`, `set_visible`

The rules live twice: `packages/schema/src/engine.ts` for the browser and `runtime/scripts/interaction_engine.gd` for the headset. `scripts/build-fixtures.ts` records what the first does, and `npm run test:native` checks that the second does the same.

## Changes

Edits are lists of operations (`packages/schema/src/ops.ts`): add, update, remove, resize a room, change settings and so on. A list applies completely or not at all, and the result is always checked. Hand edits, undo and AI follow-ups all use them. That is why a follow-up prompt cannot touch what it does not name.

## Changing the format

1. Change `schema.ts` and raise `SCHEMA_VERSION`.
2. Convert older documents when projects are read in `apps/server/src/db.ts`. Version 1.0.0 is the first, so there is no conversion yet.
3. Handle the new field in `packages/scene` **and** `runtime/scripts`.
4. Run `npm run schema:json`, `npm test`, `npm run test:native` and `npm run test:e2e`.
