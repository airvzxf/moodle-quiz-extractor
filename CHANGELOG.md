# Cambios

Los cambios que nota quien usa la extensión, por versión. El formato sigue
[Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones,
[SemVer](https://semver.org/lang/es/).

## [Sin publicar]

## [0.2.2] - 2026-12-23

### Corregido

- El popup ya no dice «Listo» si la descarga del ZIP se interrumpe, se cancela o el navegador
  la rechaza: dice que no se pudo descargar y que puedes volver a intentarlo.
- Si la descarga tarda más de un minuto, el popup dice que sigue en curso, en vez de darla
  por terminada.
- En Firefox para Android, *Revisar* y *Aplicar en esta página* están encima de la lista de
  respuestas: antes los tapaba el teclado. La lista es más corta, para que se vea entera al
  escribir.

## [0.2.1] - 2026-12-22

### Cambiado

- Con el navegador en un idioma distinto del español y del inglés, la descripción de la
  extensión sale en inglés (antes, en español). La interfaz sigue en español.

### Corregido

- En Firefox para Android ya se descarga el ZIP: antes el popup se quedaba en «Exportando…».
  Al pulsar *Descargar ZIP*, Firefox pide confirmar la descarga.
- En el celular el popup ocupa todo el ancho de la pantalla.

## [0.2.0] - 2026-12-22

### Cambiado

- La extensión se llama Quiztractor (antes Quiz Extractor), también en la firma del Markdown
  exportado y en el nombre de los paquetes.
- El popup dice, debajo del nombre, para qué sirve: «Exportador de cuestionarios para
  Moodle™».

### Cómo pasar desde la 0.1.0

- **Firefox:** la extensión tiene otro identificador, así que no sustituye a la 0.1.0. Si
  cargaste la antigua como complemento temporal, desaparece al reiniciar Firefox; si la
  instalaste de otra forma, quítala en `about:addons` o quedarán las dos.
- **Chrome:** quita la antigua en `chrome://extensions` y carga la nueva.
- No hay ajustes que pasar de una a otra.

## [0.1.0] - 2026-12-21

Primera versión, para Firefox 140 o superior y para Chrome.

### Añadido

- Exportar un intento de cuestionario de Moodle a un ZIP con `quiz.md`, `quiz.json` y las
  imágenes. Con navegación libre incluye todas las páginas del intento; con navegación
  secuencial, sólo la que estás viendo.
- Exportar la revisión de un intento terminado: lo que contestaste, qué fue correcto, la
  puntuación y, cuando Moodle los muestra, la respuesta correcta y la retroalimentación.
- Modo detallado: el Markdown marca las opciones seleccionadas y añade datos técnicos.
- Autollenar opción única, opción múltiple y verdadero/falso a partir de una lista en texto
  plano. *Revisar* muestra antes qué se aplicará y sugiere las opciones válidas cuando una
  respuesta no encaja. La extensión nunca envía el intento.
- Permisos mínimos: sólo lee la pestaña de Moodle cuando pulsas el icono, no pide acceso a
  todos los sitios y no manda datos a ningún servidor.

[Sin publicar]: https://github.com/airvzxf/quiztractor/compare/v0.2.2...HEAD
[0.2.2]: https://github.com/airvzxf/quiztractor/releases/tag/v0.2.2
[0.2.1]: https://github.com/airvzxf/quiztractor/releases/tag/v0.2.1
[0.2.0]: https://github.com/airvzxf/quiztractor/releases/tag/v0.2.0
[0.1.0]: https://github.com/airvzxf/quiztractor/releases/tag/v0.1.0
