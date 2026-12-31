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


## Biome visual pipeline (hybrid arcade + natural environments)

The scene uses a shared art-direction profile for all five playable biomes. The profile controls a subtle terrain tint, rock palette, foliage variants, accent/emissive colour and the signature landmark family. The orange toy-track remains the focal object; environmental materials and props are layered around it.

| Biome folder | Terrain / rock direction | Environment signature |
| --- | --- | --- |
| `coastal_day` | Warm dune/grass tint, weathered grey coastal rock | Shoreline buoys, beaches, islands, lighthouse and palm silhouettes |
| `starry_night` | Cool blue-violet soil and mineral rock | Bioluminescent monoliths, orbit halos, crystals and observatories |
| `volcanic_dusk` | Charcoal/basalt with warm ash undertones | Jagged volcanic rock, magma fissures, caldera and ember accents |
| `alpine_snow` | Frost-white terrain and blue-grey stone | Ice spires, snowdrifts, firs, glacier peaks and ice crystals |
| `tropical_dawn` | Moist green earth and mossy stone | Layered broad leaves, flower clusters, palms, ferns and jungle ruins |

### Runtime budgets

Signature scenery uses `InstancedMesh` so repeated forms share geometry and material. A quality profile reduces instance counts and disables prop shadows on software/touch-device paths. Scenery placements are tested against the track-clearance function and are decorative only: they do not add collision shapes, item pickups or physics surfaces.

### Adding production assets

The procedural forms are fallbacks and still render when a remote model or local override is unavailable. Before adding a production asset, store its source URL, author (if stated), exact licence and resolution. Prefer CC0 models and 1K/2K PBR sets. Keep albedo in sRGB and normal/roughness/AO in linear data space. Use the normal-GL convention for Three.js normal maps.

The current browser pipeline accepts WebP, PNG and JPEG texture overrides. KTX2/Basis is a candidate follow-up once a renderer-aware loader and a device compatibility test are added; do not place `.ktx2` files in these folders yet because the current image loader does not decode them.
