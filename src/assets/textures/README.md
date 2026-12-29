# Optional PBR texture overrides

The renderer has procedural fallbacks. Dropping an optional texture in one of the biome folders replaces only that channel; no binary texture is required for the game to run.

## Recommended source: Poly Haven

Poly Haven publishes its HDRIs, textures and models under CC0. For the orange toy-track art direction, keep the generated albedo and initially use only the detail channels from **Asphalt 01**:

- Download the 1K or 2K set from https://polyhaven.com/a/asphalt_01.
- Select **Normal (GL)**, not Normal (DX).
- Rename/copy the maps into the folders below.

Example for both `coastal_day` and `starry_night`:

| Poly Haven channel | Filename expected by TurboDash |
| --- | --- |
| Normal (GL) | `track_normal.webp` |
| Rough | `track_roughness.webp` |
| AO | `track_ao.webp` |

Do not add `track_albedo.webp` unless you intentionally want to replace the orange procedural track colour with the asset's grey asphalt diffuse map. If you do add it, it must be named `track_albedo.webp`.

Supported folders:

- `src/assets/textures/coastal_day/`
- `src/assets/textures/starry_night/`

Supported image extensions: `.webp`, `.png`, `.jpg`, `.jpeg`.

Albedo uses sRGB. Normal, roughness and AO maps are loaded as non-colour data. The road geometry mirrors its UV attribute into `uv2` so the AO channel can be sampled by three.js.

## Blendkit / former BlenderKit

The site is now branded Blendkit. Check the licence shown on each individual asset before downloading. Its Royalty Free licence permits commercial use but has restrictions on reselling assets and on game assets being easily extractable; for this public-source repository, prefer assets explicitly marked **CC0**. Do not assume every free-library asset is CC0.

## Asset provenance

When an asset is added, record its exact Poly Haven / Blendkit page, asset name, resolution, licence, author (when available), and the local filenames here. Do not commit an asset until its page-level licence has been checked.
