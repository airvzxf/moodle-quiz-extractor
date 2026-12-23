# Material para las tiendas

Todo lo que piden los formularios de [AMO](https://addons.mozilla.org/developers/) y de
[Chrome Web Store](https://chrome.google.com/webstore/devconsole), listo para copiar.

| Qué | Dónde |
|---|---|
| Nombre, resumen, descripción y textos de las capturas | [`ficha-es.md`](ficha-es.md), [`ficha-en.md`](ficha-en.md) |
| Capturas (1280×800) y mosaico de Chrome (440×280) | [`images/`](images) |
| Icono original | [`icon.svg`](icon.svg); los tamaños están en `public/icon/` |
| Política de privacidad | <https://github.com/airvzxf/quiztractor/blob/main/PRIVACY.md> |

**Marca.** «Moodle» no va en el nombre: su
[política de marca](https://github.com/moodle/moodle/blob/main/TRADEMARK.txt) lo prohíbe
sin permiso, pero permite decir que un programa se integra con Moodle™. El icono no
imita su logo y las dos fichas aclaran que la extensión no es oficial.

## Datos comunes

- **Idioma por defecto:** en AMO, inglés, con español añadido (es-ES, es-MX, es-AR y es-CL).
  En Chrome Web Store lo decide el paquete (`default_locale`): también inglés.
- **Página del proyecto:** <https://github.com/airvzxf/quiztractor>
- **Ayuda:** <https://github.com/airvzxf/quiztractor/issues>
- **Licencia:** GNU AGPL v3, sólo esa versión (`AGPL-3.0-only`, está en la lista de AMO).
- **Categoría:** *Education* en Chrome Web Store; *Other* en AMO, que no tiene educación.
- **Textos de las capturas:** sólo para AMO. Chrome Web Store no los pide.

## Chrome Web Store: pestaña de privacidad

El formulario se rellena en inglés para quien revisa.

**Single purpose**

```text
Move the Moodle quiz open in the current tab to and from local text: save its questions to a local file, and select on the page the answers that the user typed.
```

**Justificación de cada permiso**

`activeTab`

```text
Gives access to the Moodle quiz in the current tab only when the user clicks the extension icon. It replaces host permissions: Moodle runs on thousands of different domains and the extension never needs access to a site the user did not click on.
```

`scripting`

```text
Injects the packaged script (moodle.js) into the current tab after the click. That script reads the quiz to export it and selects the answers typed by the user. No remote code is injected.
```

`storage`

```text
Keeps the list of answers typed by the user in storage.session, so it is not lost when moving to another page of the quiz. It stays in memory and is erased when the browser closes.
```

`downloads`

```text
Saves the ZIP file with the exported quiz to the user's downloads folder when the user clicks "Descargar ZIP".
```

**Remote code:** «No, I am not using remote code».

**Data usage.** La extensión no transmite nada, pero Google considera que leer el contenido
de una página es tratar datos del usuario
[aunque se quede en el equipo](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq).
Por eso se marca **Website content** y ninguna otra casilla, y se aceptan las tres
certificaciones (no vender, no usar para otros fines, no usar para solvencia).

**Test instructions** (pestaña propia del panel)

The dashboard has its own fields for the user and the password. They are public: the demo prints
them on its [login page](https://school.moodledemo.net/login/index.php). The password changes
about once a year: check it on that page before each submission. If the demo disappears, use the
local lab (`tools/moodle-lab/lab.sh up`).

- Username: `student`
- Password: `moodle26`

```text
Public Moodle demo, not ours. It resets every hour on the hour: if you get logged out, start again. The current "Student" password is on its login page.
1. Log in at https://school.moodledemo.net/mod/quiz/view.php?id=678&lang=en and start or continue the attempt.
2. Click the extension icon, then "Descargar ZIP": quiz.md has every question (this quiz has no images).
3. Type "1. a" in the text box ("1. b" if a is already selected) and click "Aplicar en esta página". Nothing is submitted.
```

**Lo que sólo puede rellenar el dueño de la cuenta:** el correo de contacto verificado y la
declaración de comerciante o no comerciante, que Google
[exige a toda cuenta](https://developer.chrome.com/docs/webstore/program-policies/trader-disclosure).

## AMO

- **Datos recogidos:** ninguno; ya lo declara el manifiesto
  (`data_collection_permissions: none`), porque nada sale del equipo.
- **Firefox para Android:** compatible. Probado el 2026-12-22 con Firefox 162 en Android 16; el
  manifiesto admite desde Firefox 142, que no se ha probado. AMO lo marca solo, porque el
  manifiesto lleva `gecko_android`.
- **Código fuente:** sí, el código va empaquetado (Vite). Se sube
  `quiztractor-<versión>-sources.zip`.

**Notas para quien revisa:** [`amo-notas-revisores.txt`](amo-notas-revisores.txt), en inglés.
AMO no las copia de una versión a otra, así que el workflow del release las envía con cada una.

## Antes de cada envío

```bash
pnpm zip:firefox && pnpm zip:chrome
pnpm check:sources    # el ZIP de fuentes sólo trae lo necesario y reproduce la extensión
```

## Regenerar las imágenes

Las capturas salen del laboratorio Moodle, con cuestionarios inventados: no hay datos de
ningún curso real.

```bash
pnpm store:images icons         # tras cambiar icon.svg
pnpm smoke:lab:firefox          # recorre la extensión y guarda las capturas
pnpm store:images screenshots   # las recorta para las tiendas
```
