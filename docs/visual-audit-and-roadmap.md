# Auditoría visual y hoja de ruta gráfica — Turbo Dash

Fecha de revisión: 30 de diciembre de 2026  
Referencia visual: artifact de Playwright del PR #1, commit `9dca3e9cbcd66d027770277b601c49deeeb21a3a`.

## Alcance y límites

La inspección utilizó las cinco capturas PNG del artifact `turbo-dash-visual-evidence`: menú, vista Fórmula, vista GT, vista Buggy y una captura de carrera. La ejecución de Chromium de GitHub Actions terminó con **2 pruebas aprobadas**: renderizado/selección de karts/inicio de carrera y flujo móvil a 390 × 844.

La evidencia no equivale todavía a una revisión de todos los escenarios: el flujo automatizado arranca la pista costera predeterminada, usa Chromium con SwiftShader y no compara píxeles contra referencias doradas. La captura llamada `race-in-progress` se tomó durante la cuenta regresiva inicial, por lo que no demuestra todavía una vuelta conducida de forma autónoma por el test. No se inspeccionó una sesión WebGL en GPU física ni se midió FPS en móviles reales.

## Hallazgos visuales

| Área | Hallazgo | Impacto |
|---|---|---|
| Menú | El fondo 3D (pórtico y pista) compite con el logotipo y el texto; a 1280 × 720 el CTA queda por debajo del primer encuadre del panel desplazable. | Alto: la primera impresión parece congestionada y el comienzo no es evidente. |
| Carrocerías | Las capturas de los tres modelos muestran grandes superficies negras o muy oscuras, aunque la carga GLB se informa como correcta. | Crítico: se pierde la lectura del color y de la silueta del piloto. La captura demuestra el síntoma, no su causa exacta. |
| Pista | La superficie plástica tiene una variación de color/grano demasiado fuerte y repetitiva; el acabado se ve lavado en ciertas zonas. | Alto: baja la legibilidad de carriles, bordes y cambios de rasante. |
| Terreno | En la pista costera el horizonte y las superficies exteriores tienen poca jerarquía de escala; faltan masas de relieve y elementos intermedios para dar profundidad. | Alto: el circuito parece flotar sobre un plano. |
| Biomas | El código ya contiene cinco biomas y nueve perfiles de paisaje, pero el artifact revisado sólo enseña el circuito costero. | Alto: no hay evidencia comparativa de que cada bioma se distinga en juego. |
| E2E | El test toma capturas y revisa errores/activos, pero no realiza regresión de imagen ni conduce durante una vuelta completa. | Medio-alto: una salida verde puede coexistir con defectos artísticos o de jugabilidad visual. |

## Cambios incorporados en esta rama

Rama: `visual/biomes-track-polish` (parte de `expansion/etapa-1-controles`; no modifica `main`).

1. **Marco geométrico estable de la pista.** El generador usa `CatmullRomCurve3.computeFrenetFrames(sampleCount, true)` y aplica el peralte sobre el marco transportado. Se elimina el cálculo de la dirección lateral mediante el producto cruzado con el eje vertical global, que puede degenerar cuando la tangente se aproxima a vertical en subidas, bajadas, bucles o espirales.
2. **Muestreo adaptativo.** La pista pasa de 360 muestras fijas a una densidad proporcional a la longitud, con límites entre 360 y 720. El objetivo es reducir cambios bruscos entre secciones en circuitos largos sin disparar sin límite el coste.
3. **Más detalle de terreno.** La malla de terreno usa 32/16/8 segmentos para LOD alto/medio/bajo (16/8/4 en calidad reducida), frente a 24/12/6. El perfil de valle costero gana algo más de amplitud y una transición de relieve más ancha.
4. **Regresión geométrica.** Se añadió una prueba que comprueba que los vectores tangente/lateral/normal de un trazado pronunciado sean finitos, unitarios, ortogonales y que no inviertan repentinamente la dirección lateral. Se actualizaron las expectativas de LOD.

Estos cambios son una corrección estructural y una mejora inicial de densidad, no la prueba definitiva de que cada irregularidad concreta del circuito haya desaparecido. La CI debe ejecutar la nueva regresión antes de aceptar la rama.

## Dirección artística propuesta por bioma

El juego ya tiene estas cinco identidades de bioma. La propuesta es aumentar sus diferencias de silueta, color, material, clima y objetos de referencia; no limitarse a cambiar el color del suelo.

| Bioma | Paleta y atmósfera | Formas de terreno | Elementos que deberían hacerlo reconocible |
|---|---|---|---|
| Costa diurna | Turquesa, arena cálida, vegetación verde y plástico naranja. | Acantilados erosionados, playas escalonadas, terrazas junto al río, pequeñas calas. | Faro, muelle, islas, espuma costera, palmeras, embarcaciones decorativas. |
| Noche estelar | Índigo, azul eléctrico, violeta y cian bioluminiscente. | Mesetas oscuras, crestas recortadas y cuencas de observación. | Observatorios, constelaciones, cristales emisivos, planetas y caminos de luz. |
| Volcánico | Basalto oscuro, carbón, naranja magma y rojo profundo. | Caldera, tubos de lava, columnas, ceniza y terrazas fracturadas. | Cascadas de lava decorativas fuera de la calzada, fumarolas, roca negra y grietas emisivas. |
| Alpino | Azul hielo, nieve blanca, pizarra y pinos azul verdoso. | Picos con capas, cornisas, valles glaciares y paredes de roca. | Glaciares, puentes, túneles de hielo, abetos nevados y partículas de nieve discretas. |
| Selva tropical | Verdes profundos, jade, flores cálidas y agua turquesa. | Lomas húmedas, barrancos, raíces expuestas y claros. | Hojas grandes, helechos, lianas, ruinas cubiertas de musgo, cascadas y fauna ambiental no interactiva. |

Regla de composición recomendada: conservar la pista como foco primario, crear una capa de siluetas lejanas, otra de elementos medios y una tercera de detalles cercanos. Ningún decorado debe invadir el volumen de conducción, la zona de colisión o los saltos.

## Opciones tecnológicas para decidir

### Opción A — Procedural estilizado sobre WebGL (menor riesgo)

- Mantener `WebGLRenderer`, la geometría procedural, los mapas PBR y los LOD existentes.
- Añadir perfiles de alturas más expresivos, máscaras por pendiente/altura/humedad, rocas y vegetación instanciadas, y detalles específicos de cada bioma.
- Pulir materiales de pista para reducir el grano excesivo y mejorar bordes, marcas, juntas y bandas de agarre.
- Reforzar sombras de contacto y niebla atmosférica con límites de calidad por dispositivo.

**Ventajas:** se integra con el código actual, mantiene el fallback de móviles/GPU modesta y permite iteraciones pequeñas.  
**Coste/riesgo:** menos margen para efectos de escena completos y carga de trabajo de CPU en terreno muy complejo.

### Opción B — Pipeline híbrido WebGL + PBR/CC0 comprimido (recomendación)

- Conservar el renderizador actual y usar materiales PBR consistentes por bioma: albedo, normal, roughness y AO cuando la geometría disponga de UV2.
- Incorporar assets CC0 seleccionados de Poly Haven para roca, nieve, suelo volcánico, arena, hojas y madera; evitar repetir el mismo asset de forma reconocible.
- Convertir texturas pesadas a KTX2/Basis Universal y usar `KTX2Loader.detectSupport(renderer)` con fallback procedural cuando un dispositivo no pueda decodificarlas.
- Añadir variantes de LOD a objetos complejos y `InstancedMesh` para vegetación, piedras, cristales y luces repetidas.
- Diseñar el clima como capas baratas: niebla, lluvia/nieve selectiva, charcos locales y partículas limitadas por distancia.

**Ventajas:** mejor identidad de materiales y variedad sin reemplazar toda la arquitectura. KTX2 permite transcodificar texturas Basis Universal a formatos GPU compatibles con el dispositivo.  
**Coste/riesgo:** requiere controlar peso de descarga, VRAM, procedencia/licencia, UV y consistencia de mapas. Debe medirse en Android/iOS de gama baja.

### Opción C — Migración progresiva a WebGPU + TSL (mayor alcance)

- Crear una rama experimental con `WebGPURenderer` y un fallback explícito a WebGL2.
- Portar primero el shader custom del terreno (actualmente `onBeforeCompile`) a Node Materials/TSL.
- Sustituir el pipeline de `EffectComposer` por el sistema de postprocesado por nodos compatible con WebGPU.
- Evaluar SSGI/AO, reflejos, niebla volumétrica y efectos de partículas sólo tras medir el coste por GPU.

**Ventajas:** arquitectura moderna, TSL portable entre WGSL y GLSL y postprocesado por nodos.  
**Coste/riesgo:** no es un cambio de renderer de una línea. La documentación de Three.js indica que `onBeforeCompile` y los pases de `EffectComposer` actuales no son compatibles tal cual; el shader de terreno y los efectos deben portarse. WebGPURenderer sigue evolucionando, por lo que no se recomienda sustituir la ruta estable de WebGL de golpe.

## Recomendación por subsistema

| Subsistema | Recomendación | Prioridad |
|---|---|---|
| Geometría de pista | Mantener marcos de Frenet; añadir prueba de ancho/curvatura y escaneo de triángulos degenerados. | P0 |
| Colisiones | Mantener la física basada en `track.samples`; validar que deck visible, barandillas y superficies de salto coincidan con la misma parametrización. | P0 |
| Material de pista | Reducir intensidad de micrograno, comprobar color-space/normal-map/roughness y reforzar el contraste de bordes. | P0 |
| Karts oscuros | Diagnosticar materiales y normales de cada GLB (nombre del material, baseColor, roughness, normal y exposición) antes de cambiar luces globales. | P0 |
| Menú | Separar el fondo de juego del panel, reducir su contraste detrás del título y mantener visible el CTA en pantallas bajas. | P1 |
| Mapas y biomas | Capas de relieve + hitos específicos por bioma + set de texturas PBR propio. | P1 |
| Vegetación/rocas | Instancing, LOD por distancia y límites de densidad en móviles. | P1 |
| Agua | Mantener reflejo planar sólo en costa de alto rendimiento; fallback ligero y reflejos aproximados en móviles. | P2 |
| Oclusión/iluminación | Empezar con AO de contacto, sombras estables y niebla; medir antes de activar SSAO/GTAO global. | P2 |
| Renderer | Mantener WebGL estable; prototipo WebGPU/TSL aislado cuando shaders y postproceso estén portados. | P3 |
| Texturas | Incorporar KTX2 en una prueba A/B por dispositivo y conservar mapas procedurales de respaldo. | P2 |

## Plan por fases

**Fase 1 — Corrección y legibilidad (P0).** Ejecutar tests/lint/build; validar el marco de pista en todas las rutas predefinidas y personalizadas; inspeccionar cada GLB y sus materiales; suavizar la superficie de pista; añadir una vuelta conducida en Playwright y revisar colisiones en saltos/túneles.

**Fase 2 — Biomas con identidad (P1).** Producir una captura estándar por bioma con hora/clima y semilla fija. Añadir capas de relieve, landmark principal y vegetación secundaria. Mantener un presupuesto móvil de instancias y memoria.

**Fase 3 — Materiales y rendimiento (P2).** A/B entre texturas procedurales y PBR CC0 comprimidas. Medir FPS, memoria GPU, tamaño de descarga, tiempo hasta primer render y número de draw calls en al menos un móvil modesto y un equipo de escritorio.

**Fase 4 — Tecnología experimental (P3).** Prototipo aislado WebGPU/TSL; sólo promoverlo cuando el terreno, el agua, las partículas, la pantalla dividida y los pases de postproceso tengan equivalencia funcional y un fallback probado.

## Criterios de aceptación

- No hay picos, pliegues, triángulos degenerados ni discontinuidades visibles en pista, especialmente en crestas, espirales, túneles, puentes y saltos.
- La superficie visual no se separa de la parametrización que utiliza la física; las colisiones se prueban por separado.
- Los tres GLB muestran el color elegido y materiales legibles bajo iluminación diurna y nocturna.
- Cada bioma dispone de captura de menú y carrera con semilla y clima fijos.
- Playwright verifica al menos menú, una vuelta conducida, escritorio, móvil y split-screen; adjunta capturas y diagnósticos.
- Se aprueban `npm test`, `npm run lint` y `npm run build`.
- No se sacrifica la respuesta táctil ni el rendimiento móvil por efectos de postprocesado no esenciales.

## Decisiones que conviene seleccionar

La recomendación equilibrada es **Opción B para la dirección visual inmediata**, manteniendo WebGL como ruta estable; adoptar Opción A para las correcciones geométricas inmediatas y dejar Opción C como experimento posterior. Antes de invertir en WebGPU, conviene resolver los karts oscuros, el material de pista y la silueta de los biomas: son los defectos más visibles en las capturas actuales.
