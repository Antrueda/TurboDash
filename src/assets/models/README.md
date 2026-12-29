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

## Reglas visuales de los biomas

- **Costa:** río, mar abierto, playa, faro, islas y rueda panorámica.
- **Noche estelar:** cielo nocturno, cristales luminosos, observatorios y planeta con anillo.
- **Volcánico:** caldera, cráter incandescente, chimeneas de lava, basalto y rocas.
- **Alpino:** pinos con nieve, crestas rocosas, picos nevados y cristales de hielo.
- **Selva tropical:** terreno interior sin mar costero, palmeras, copas de hoja ancha,
  helechos, anturios y ruinas cubiertas por vegetación.

La geometría procedural permanece como respaldo para mantener la compatibilidad con móviles,
GPU de software y conexiones lentas.
