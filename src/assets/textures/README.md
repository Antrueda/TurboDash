# Optional PBR texture overrides

The renderer has procedural fallbacks for five biomes: coastal day, starry night, volcanic dusk, alpine snow and tropical dawn. Dropping an optional texture in one of the biome folders replaces only that channel; no binary texture is required for the game to run.

## Recommended source: Poly Haven

Poly Haven publishes its HDRIs, textures and models under CC0. For the orange toy-track art direction, keep the generated albedo and initially use only the detail channels from **Asphalt 01**:

- Download the 1K or 2K set from https://polyhaven.com/a/asphalt_01.
- Select **Normal (GL)**, not Normal (DX).
- Rename/copy the maps into the folders below.

Example for both `coastal_day` and `starry_night`:

| Poly Haven channel | Filename expected by TurboDash |
| --- | --- |
| Normal (GL) | `track_normal.png` |
| Rough | `track_roughness.png` |
| AO | `track_ao.png` |

Do not add `track_albedo.webp` unless you intentionally want to replace the orange procedural track colour with the asset's grey asphalt diffuse map. If you do add it, it must be named `track_albedo.webp`.

Supported folders:

- `src/assets/textures/coastal_day/`
- `src/assets/textures/starry_night/`
- `src/assets/textures/volcanic_dusk/`
- `src/assets/textures/alpine_snow/`
- `src/assets/textures/tropical_dawn/`

Supported image extensions: `.webp`, `.png`, `.jpg`, `.jpeg`.

Albedo uses sRGB. Normal, roughness and AO maps are loaded as non-colour data. The road geometry mirrors its UV attribute into `uv2` so the AO channel can be sampled by three.js.

## Terrain layers and river banks

The terrain shader can blend procedural grass with slope-driven rock and riverbank sand. Optional per-biome overrides are supported in the same folders:

| Surface channel | Expected filename |
| --- | --- |
| Rock albedo | `rock_albedo.webp` |
| Rock roughness | `rock_roughness.webp` |
| Sand albedo | `sand_albedo.webp` |
| Sand normal | `sand_normal.webp` |
| Sand roughness | `sand_roughness.webp` |
| Terrain AO | `terrain_ao.webp` |

Rock albedo is blended onto steeper slopes, while sand is used for the damp transition beside the Pista Naranja river. Sand normal and roughness maps are also used by the riverbed material. These are optional; procedural maps remain the fallback. Prefer 1K or 2K textures and verify each asset's licence before adding it.

## Blendkit / former BlenderKit

The site is now branded Blendkit. Check the licence shown on each individual asset before downloading. Its Royalty Free licence permits commercial use but has restrictions on reselling assets and on game assets being easily extractable; for this public-source repository, prefer assets explicitly marked **CC0**. Do not assume every free-library asset is CC0.

## Asset provenance

When an asset is added, record its exact Poly Haven / Blendkit page, asset name, resolution, licence, author (when available), and the local filenames here. Do not commit an asset until its page-level licence has been checked.
