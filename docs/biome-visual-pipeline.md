# Turbo Dash — pipeline visual de biomas (fase híbrida)

## Dirección elegida

- **Tecnología:** WebGL + Three.js, materiales PBR y assets optimizados.
- **Arte:** karts arcade con escenarios naturales y estilizados.
- **Prioridad:** los cinco biomas, antes de migrar de renderer.

La pista naranja sigue siendo el objeto de mayor contraste. El color de terreno, vegetación, rocas, luces y landmarks aporta identidad ambiental, pero la malla de conducción y la simulación física permanecen independientes.

## Arquitectura implementada

### Perfiles de dirección artística

`src/game/biomeScenery.ts` define un perfil por bioma con tint de terreno, color de roca, paleta de vegetación, acento, color emisivo, familia de hito y densidad de detalle. El constructor de escena consume el mismo perfil para tintar sutilmente la base PBR y colorear los marcadores.

### Hitos instanciados

| Bioma | Hito nuevo | Material dominante |
|---|---|---|
| Costa diurna | Boyas de navegación que siguen la línea de costa | Pintura blanca/naranja, acabado satinado |
| Noche estelar | Monolitos astrales y halos orbitales | Mineral PBR frío con emisión cian |
| Volcánico | Rocas irregulares y fisuras incandescentes | Basalto áspero y emisión magma |
| Alpino | Agujas de hielo y acumulaciones de nieve | Hielo físico/translúcido y nieve mate |
| Selva tropical | Hojas anchas por capas y flores de sotobosque | Vegetación doble cara y pétalos coloreados |

Las formas repetidas usan `THREE.InstancedMesh` y comparten geometría/material. Todas las posiciones se filtran con la función de distancia a pista. Estos elementos son solo visuales: no se añaden al sistema de colisiones ni a los arrays de superficies físicas.

### Presupuesto de calidad

`getBiomeSceneryBudget` reduce el número de elementos y desactiva las sombras de la decoración cuando la escena corre por la ruta de calidad reducida (software GL o dispositivo táctil). Los materiales y las geometrías permanecen compartidos para controlar draw calls y memoria.

### Materiales

Se conserva la biblioteca de texturas procedurales de `src/game/textures.ts`: albedo, normal y roughness específicos por bioma. Las carpetas `src/assets/textures/<biome>/` siguen aceptando overrides WebP, PNG y JPEG, con albedo en sRGB y mapas de datos en espacio lineal. Los modelos CC0 opcionales se mantienen con fallback procedural.

**KTX2/Basis no está integrado en esta fase.** Para añadirlo de forma segura se necesita pasar el renderer al pipeline de texturas, inicializar `KTX2Loader.detectSupport(renderer)`, sustituir mapas cuando finalice la carga y probar WebGL/software/mobile. Hasta entonces no se deben incluir archivos KTX2 en las carpetas de overrides.

## Validación

- Prueba unitaria: perfil completo y paletas/hitos únicos para los cinco biomas.
- Prueba unitaria: presupuestos deterministas y menores en calidad reducida.
- Playwright: seleccionar y capturar una escena de cada bioma.
- CI: unit tests, lint/TypeScript, build y Chromium smoke tests.

La captura por bioma es una prueba de selección/renderizado, no un benchmark de FPS. Para cerrar rendimiento hacen falta mediciones en dispositivos físicos de gama baja y media.

## Próxima fase recomendada

1. Revisar las cinco capturas en condiciones iguales de cámara, clima y resolución.
2. Corregir escala/solapamiento de los hitos que aparezcan demasiado cerca de la pista.
3. Incorporar packs CC0 1K/2K dedicados de roca, nieve, suelo volcánico y follaje, registrando licencia y procedencia.
4. Integrar KTX2/Basis con detección de GPU y fallback WebP/procedural.
5. Medir FPS, memoria GPU, descarga inicial y draw calls en escritorio y móvil.
