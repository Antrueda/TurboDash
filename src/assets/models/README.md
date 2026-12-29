# Modelos 3D y procedencia de assets

El escenario combina geometría procedural local con algunos modelos CC0 opcionales de Poly Haven.
Los modelos externos se cargan de forma asíncrona con `GLTFLoader`, se guardan en caché y se
omiten si el CDN no responde. El juego debe seguir renderizando con la vegetación, rocas y
formaciones procedurales cuando esos recursos no están disponibles.

## Poly Haven — usados por el escenario

Todos los assets de Poly Haven se publican bajo CC0, por lo que pueden utilizarse y modificarse
también en proyectos comerciales. Se incluye crédito visible en el menú como reconocimiento.

| Asset | Bioma / uso | Página | Formato configurado |
|---|---|---|---|
| Fern 02 | Selva tropical, helechos de sotobosque | https://polyhaven.com/a/fern_02 | glTF 1K |
| Anthurium Botany 01 | Selva tropical, hojas grandes | https://polyhaven.com/a/anthurium_botany_01 | glTF 1K |
| Boulder 01 | Rocas de costa, volcanes y cumbres | https://polyhaven.com/a/boulder_01 | glTF 1K |

Los modelos se solicitan desde el CDN público de Poly Haven. Esto requiere conexión de red
y que el navegador pueda acceder a `dl.polyhaven.org`. Si falla la descarga, se utiliza la
decoración procedural de respaldo. La licencia CC0 corresponde a los archivos descargados;
si en el futuro el juego consume el API en vivo de Poly Haven, deberá mantenerse además el
crédito visible solicitado para el uso de ese API.


## Karts y materiales PBR

Las carrocerías principales ahora se entregan como tres modelos GLB originales y optimizados,
creados para Turbo Dash y guardados comprimidos en gzip:

| Modelo | Archivo | Características |
|---|---|---|
| Fórmula | `src/assets/models/karts/formula.glb.gz` | Nariz afilada, alerones de dos planos, halo y cockpit |
| Deportivo GT | `src/assets/models/karts/sport.glb.gz` | Carrocería ancha, canopy envolvente, faldones y parrilla |
| Buggy | `src/assets/models/karts/buggy.glb.gz` | Jaula tubular, despeje alto, focos de rally y neumáticos grandes |

Cada GLB tiene cuatro nodos de rueda independientes: `Wheel_FL`, `Wheel_FR`, `Wheel_RL` y
`Wheel_RR`. El rig los conecta al sistema existente de dirección, giro, suspensión y caída de
rueda. Los materiales están nombrados (`Paint`, `Accent`, `Carbon`, `Glass`, `Rubber`,
`Rim`, `Brake`, etc.) para que el juego pueda sustituirlos por los materiales del jugador y
mantener la personalización de colores, pintura metalizada, carbono y neumáticos PBR.

Los GLB se descomprimen de forma asíncrona con la API gzip del navegador. La geometría
procedural permanece visible hasta que el modelo termina de cargar y también sirve como respaldo
si falla la descarga, el navegador no admite descompresión gzip o falta un nodo de rueda.
El piloto, sus brazos, manos, volante, animaciones de conducción y efectos siguen gestionados
por el rig existente, sin quedar bloqueados dentro de una malla estática.

### Poly Haven — Rubberized Track

| Asset | Uso | Página | Mapas opcionales |
|---|---|---|---|
| Rubberized Track | Grano fino de caucho para los neumáticos | https://polyhaven.com/a/rubberized_track | Diffuse, Normal GL y Roughness, 1K |

Este asset es CC0. Los tres mapas se solicitan de manera opcional al CDN de Poly Haven. Mientras
se descargan —o si la red no está disponible— se mantienen visibles los mapas PBR generados
localmente. En equipos de bajo rendimiento la resolución local se reduce automáticamente.

## Blendkit (antes BlenderKit) — flujo para nuevos assets

Blendkit ofrece modelos gratuitos y de pago. Antes de incluir un modelo en el juego:

1. Descárgalo desde el plan Free de Blendkit y comprueba su ficha individual.
2. Conserva el nombre del autor, URL del modelo y licencia indicada en su ficha.
3. Para assets `Royalty Free`, el modelo puede incorporarse a un juego/proyecto comercial,
   pero no debe redistribuirse por separado como modelo o paquete de assets.
4. Prioriza modelos CC0 o modelos optimizados y con LOD para vegetación repetida.
5. Convierte/exporta el modelo a glTF/GLB, valida texturas y escala, y añade el archivo final
   a `src/assets/models/<biome>/`. No cargues directamente archivos .blend en el navegador.

Los assets de Blendkit no se descargan automáticamente desde el sitio. Solo se integran al
repositorio después de verificar el archivo y su licencia específica.

### Candidato revisado (no integrado todavía)

- **Low Poly JDM Sports Car (Skyline)**, Sachin H: https://www.blendkit.com/asset-gallery-detail/ab0b231a-8351-422f-b55f-108faa77641d/
- Figura como recurso gratuito con licencia **Royalty Free**. La ficha indica 3.803 polígonos y 598 KiB.
- No forma parte del build actual: para integrarlo habría que descargarlo desde Blendkit, exportar una versión GLB optimizada y verificar materiales, UV, orientación y derechos de redistribución del archivo final.


## Reglas visuales de los biomas

- **Costa:** río, mar abierto, playa, faro, islas y rueda panorámica.
- **Noche estelar:** cielo nocturno, cristales luminosos, observatorios y planeta con anillo.
- **Volcánico:** caldera, cráter incandescente, chimeneas de lava, basalto y rocas.
- **Alpino:** pinos con nieve, crestas rocosas, picos nevados y cristales de hielo.
- **Selva tropical:** terreno interior sin mar costero, palmeras, copas de hoja ancha,
  helechos, anturios y ruinas cubiertas por vegetación.

La geometría procedural permanece como respaldo para mantener la compatibilidad con móviles,
GPU de software y conexiones lentas.
