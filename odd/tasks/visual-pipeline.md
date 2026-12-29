# Visual Pipeline Upgrade — TurboDash

Objective: replace the procedural Canvas-only look with a real PBR pipeline (procedural noise baseline + drop-in Poly Haven/Blender/ComfyUI asset overrides), plus instancing, soft shadows, bloom and kart/driver detail.
Branch: `feat/visual-pipeline` · Delivery: ask-on-risk · Tests: `npx tsx --test src/game/*.test.ts` · Typecheck: `npx tsc --noEmit` · Build: `npx vite build`

## Specs

- S1 — "Fase 0 y 1": pipeline de texturas con registry, cache y fallback (Fase 0) + integración PBR en pista, terreno, agua y entorno por bioma (Fase 1). Aceptación: `src/game/textures.ts` expone sets PBR por bioma; `sceneBuilder.ts` usa map/normalMap/roughnessMap en deck, terreno, agua, arena e islas; el entorno (cielo + envmap) es un equirect procedural por bioma; si un asset existe en `src/assets/textures/<biome>/<kind>_{albedo,normal,roughness}.{webp,png,jpg}` se usa en reemplazo del procedural; con `isSoftwareGl` se degrada resolución.
- S2 — "PBR materials, instancing, normal maps, soft shadows, bloom, procedural noise": materiales PBR reales; mapas de normales derivados de height fields; ruido procedural tileable (value/fbm/worley) en `src/game/textureNoise.ts` con tests deterministas; instanciación de props repetidos (palmeras, boost pads/gates, focos del gantry, autos de la noria; los ya instanciados se mantienen); `VSMShadowMap` con radius/blurSamples + shadow map 2048 en GPU real; bloom (`EffectComposer` + `UnrealBloomPass` + `OutputPass`) compatible con vista única y split-screen; sin bloom y con render directo en `isSoftwareGl`.
- S3 — "mejorar el nivel de detalle de los carros y personajes": karts y pilotos con texturas PBR propias (fibra de carbono, banda de rodamiento con normal map, micro-flake de pintura, traje) y geometría extra (discos/pinzas de freno, tuercas, detalle de llanta, casco/cuello/arnés/guantes). Aceptación: `kartBuilder.ts` usa `getKartMaps()` y suma piezas sin superar ~+35% de mallas por kart.
- S4 — "si es muy pesado para esta tarea agregarlo en otra fase sea acorde": lo que exceda esta entrega queda listado en `## Log` como fase siguiente (p. ej. modelos GLB de karts, props importados de BlenderKit, HDRI de Poly Haven, GDD de assets).
- S5 — "necesitas tenga el MCP de blender o Comfyui iniciado?": no bloquea estas fases; se responde en la entrega. El pipeline acepta assets externos por carpeta cuando existan.

## Assumptions

- Baseline de texturas 100% procedural en código (sin binarios nuevos en git); los overrides de Poly Haven/Blender/ComfyUI se activan al soltar archivos en `src/assets/textures/`.
- Se preserva el layout UV de la pista (U = ancho 0..1, V repite cada 10u) y el repeat 22× del terreno y 16× del agua.

## Tasks

- T1 [S2] Ruido procedural tileable + normales + tests (`src/game/textureNoise.ts`, `src/game/textureNoise.test.ts`) — inline — DONE commit c77ae06 (RED→GREEN 9 tests) + helpers rectangulares en commit de fix (11 tests en textureNoise, 44 en total)
- T2 [S1,S2] Pipeline de texturas PBR + entorno equirect + overrides (`src/game/textures.ts`) — inline — DONE commit 6be7e21 (tsc OK, 42 tests green)
- T0 [S1] Overrides en runtime: los sets vienen con `repeat` ya aplicado; `normalScale` es `number` (el material debe usar `new THREE.Vector2(s, s)`); no empujar texturas cacheadas a `disposables`.
- T3 [S1,S2] Integración en `sceneBuilder.ts` (PBR deck/terrain/water/sand/island, instancing palmeras/noria/focos gantry/arcos boost) — delegado (writer paralelo, superficie `src/game/sceneBuilder.ts`) — DONE commit fd741c4 (tsc OK, 42 tests; props repetidos: ~57 meshes → 8 InstancedMesh draws)
- T4 [S2] `RaceCanvas.tsx`: envmap por bioma, VSM soft shadows 2048, bloom con split-screen (`EffectComposer` + `SplitSceneRenderPass` + `UnrealBloomPass` + `OutputPass`), animación del normalMap de agua, fallback software GL — delegado (writer paralelo, superficie `src/components/RaceCanvas.tsx`) — DONE commit 6c24aef (tsc OK, 42 tests)
- T5 [S3] `kartBuilder.ts`: PBR maps + detalle de kart y piloto — delegado (writer paralelo, superficie `src/game/kartBuilder.ts`) — DONE commit be84a48 (tsc OK, 42 tests; +32–33% mallas por kart, dentro del ~+35%)
- T6 [S1-S5] Verificación de feature: tsc, tests, vite build, revisión de seams, verificador independiente — inline + verificador — tsc OK / 44 tests / vite build OK (1,045 kB bundle, warning de tamaño preexistente) — veredicto del verificador: PASS, S1–S5 cumplidos, 0 blockers, 1 defecto corregido (mapas de neumático 2:1 con helpers cuadrados) + 1 call site corregido (opts de karts en software GL)

## Log

- L1 (user): "Fase 0 y 1, ademas agregar PBR materials, instancing, normal maps, soft shadows, bloom, procedural noise, mejorar el nivel de detalle de los carros y personajes, si es muy pesado para esta tarea agregarlo en otra fase sea acorde, necesitas tenga el MCP de blender o Comfyui iniciado?"
- L2 (context): turno previo = análisis + plan de texturas; usuario aprobó Fase 0 + Fase 1 y agregó los extras.
- L3 (baseline): `npx tsc --noEmit` OK; 33 tests pasan; `npm install --legacy-peer-deps --no-package-lock` instaló deps (no se versiona lock).
- L4 (diseño API): `textures.ts` exporta `getTrackSurfaceMaps(biome, opts)`, `getTerrainMaps(biome, opts)`, `getSurfaceMaps(kind, biome, opts)`, `getWaterMaps(biome, opts)`, `getEnvironmentTexture(biome)`, `getKartMaps(opts)`, `disposeTextureCache()`. `PbrTextureSet = { map, normalMap, roughnessMap, normalScale, repeat? }`. Overrides vía `import.meta.glob('../assets/textures/**/*.{webp,png,jpg,jpeg}', { eager: true, query: '?url', import: 'default' })`.
- L5 (tooling): no hay MCP de Blender/ComfyUI en la sesión; no hace falta para T1-T6. Blender 5.3 CLI detectado en el sistema para fases futuras.
- L6 (integración): T3/T4/T5 completados en commits fd741c4, 6c24aef, be84a48. tsc OK, 42 tests verdes, `npx vite build` OK. Riesgos residuales: tuning visual de VSM (bias 0, normalBias 0.03, radius 3, blurSamples 12), bloom (0.35/0.45/0.82) y environmentIntensity (0.55/0.85) sin smoke visual; MSAA desactivado en el composer (el resolve de multisample invalida el buffer y rompería el split-screen; candidato a FXAA en fase futura); limpiadores de `deckMat` en RaceCanvas (L570-574) siguen pisando roughness/clearcoat por clima y el roughnessMap multiplica debajo; conductor ahora usa materials de tela (paintMat.emissive del modo estrella ya no tiñe las extremidades, sí el cuerpo del kart).
- L7 (fases futuras, S4): F2 cielo/biomas con HDRIs de Poly Haven + poleas de assets; F3 modelos GLB de karts/props (Blender 5.3 CLI / Blender MCP); F4 escenografía importada (BlenderKit) + bake; F5 VFX/decals (ComfyUI), FXAA/AA en composer, KTX2; documentar pipeline de overrides en `src/assets/textures/README.md`.
- L8 (verificador independiente, PASS con 0 blockers): encontró que `buildTireTreadMaps` (campo 2:1) se pasaba a `heightFieldToNormal/Gray` cuadrados → lectura fuera de rango y filas 0/última en cero en el normal/roughness del neumático. Corregido: helpers con `width`/`heightPx` explícitos (test 2:1 agregado, RED→GREEN) y call sites de `textures.ts` actualizados; además `createAllKartRigs` ahora recibe `{ anisotropy: maxAnisotropy, lowQuality: isSoftwareGl }` (maxAnisotropy movido antes de `rebuildKartRigs`). No bloqueantes aceptados: `disposeTextureCache` sin llamar (caché de por vida de la app), clave de caché de karts ignora anisotropy (un solo call site), sin smoke visual de VSM/bloom/env en GPU real (requiere navegador).
