# Quiztractor

<img src="store/icon.svg" alt="" width="96" align="right">

Extensión para **Firefox y Chrome** que exporta un intento de cuestionario de Moodle™ a
**Markdown, JSON e imágenes** (en un ZIP) y que **autollena respuestas** a partir de una
lista en texto plano. **Nunca envía el intento**: el envío final siempre lo haces tú.

> **Local.** Todo ocurre en tu navegador con tu sesión de Moodle. La extensión no
> manda tus cuestionarios ni tus respuestas a ningún servidor
> ([política de privacidad](PRIVACY.md)).

Proyecto independiente: **no es oficial de Moodle** ni está afiliado, patrocinado o
avalado por Moodle Pty Ltd. Moodle™ es una marca de Moodle Pty Ltd o de sus entidades
asociadas.

## Qué hace

- **Exportar** (botón *Descargar ZIP*): lee el intento abierto y, si tiene varias páginas
  con navegación libre, también las demás. Descarga `<curso-unidad-titulo>.zip` con:
  - `quiz.md`: el cuestionario legible;
  - `quiz.json`: los mismos datos en formato estructurado;
  - `quiz/`: las imágenes del enunciado y de las opciones.
- **Exportar la revisión**: en la revisión de un intento terminado (`review.php`) el mismo
  botón descarga `<curso-unidad-titulo>-revision.zip` con lo que contestaste, si cada
  pregunta y opción fue correcta (✅ ◐ ❌ ➖), la puntuación, el resumen del intento y,
  cuando Moodle los muestra, la respuesta correcta y la retroalimentación. Si la revisión
  está paginada, incluye todas las preguntas. En la revisión no hay autollenado.
- **Modo detallado** (casilla): el Markdown marca con `- [x]` lo que ya está seleccionado y
  añade datos técnicos (origen, páginas, tipo Moodle, instrucción, imágenes, avisos).
- **Autollenar**: pegas tus respuestas, pulsas *Revisar* para ver qué se aplicará y
  *Aplicar en esta página* para marcarlas. En un intento de varias páginas, ve a cada
  página y vuelve a pulsar *Aplicar*; la lista se conserva mientras dure la sesión del
  navegador.

Tipos soportados: opción única (incluye verdadero/falso) y opción múltiple. Las demás
preguntas se exportan con su enunciado y un aviso, y no se autollenan.

Con navegación **secuencial** Moodle no permite volver atrás, así que sólo se exporta la
página que estás viendo.

En **Firefox para Android** se abre en el menú de Firefox → *Extensiones* → *Quiztractor*. Al
pulsar *Descargar ZIP*, Firefox pide confirmar la descarga. Probado con Firefox 162 en
Android 16.

## Formato de la lista de respuestas

Una respuesta por línea: número, separador opcional y una o varias letras.

```text
1. a
2) c
3. a, c
4 b d
5. Falso
# las líneas que empiezan por # o // se ignoran
```

**Verdadero/falso.** Moodle no pone letras en estas preguntas: la extensión las numera
`a` (Verdadero) y `b` (Falso), en ese orden. También puedes escribir la respuesta como
texto, sin distinguir mayúsculas: `Verdadero`, `V`, `True` o `T`, y `Falso`, `F` o
`False`. Como `F` y `T` también son letras, una letra que existe en la pregunta gana:
`F` es «Falso» sólo en una pregunta de verdadero/falso (que nunca tiene opción `f`), y
en cualquier otra pregunta sigue siendo la letra `f`.

Si una respuesta no se puede aplicar, *Revisar* lo dice y sugiere las opciones de la
pregunta, por ejemplo:

```text
Pregunta 3: la opción «e» no existe. Opciones: a. Volátil · b. Permanente · c. Óptica.
Línea 2: formato no reconocido («2. 0»). Opciones de la pregunta 2: a. Verdadero · b. Falso. Ejemplo: «2. a».
```

## Formato del Markdown

Pensado para verse bien en GitHub, Obsidian o VS Code: imágenes visibles, opciones como
casillas y los datos de cada pregunta plegados. Con *Modo detallado* se marcan con
`- [x]` las opciones seleccionadas y se añaden datos técnicos.

```markdown
# Actividad 1. Cuestionario

**Curso:** 02 – Sistemas operativos – DSOP · **Unidad:** Unidad 1

---

### 2. Relaciona las siguientes columnas:

![Unir elementos segun corresponda la descripción](./quiz/A2_Examen_U1.png)

Selecciona una opción:
- [ ] a. 1A, 2C, 3D, 4B
- [ ] b. 1C, 2A, 3D, 4B
- [ ] c. 1D, 2B, 3A, 4C
- [ ] d. 1B, 2A, 3C, 4D

<details><summary>Datos</summary>

- **Tipo:** opción única
- Puntaje de 10.00
- Sin responder aún

</details>
```

## Permisos

| Permiso | Para qué |
|---|---|
| `activeTab` + `scripting` | Leer la pestaña de Moodle **sólo cuando pulsas el icono**. |
| `downloads` | Guardar el ZIP. |
| `storage` | Recordar tu lista de respuestas durante la sesión del navegador (`storage.session`). |

No pide acceso a todos los sitios, ni cookies, ni recoge datos.

## Desarrollo

Requisitos: Node.js 24 o superior y pnpm 12.

```bash
pnpm install
pnpm exec wxt prepare
pnpm compile          # TypeScript estricto
pnpm test             # Vitest + jsdom
pnpm build:firefox    # .output/firefox-mv3
pnpm build:chrome     # .output/chrome-mv3
pnpm smoke:chrome     # prueba de humo con Chromium y un Moodle falso local
pnpm smoke:firefox    # prueba de humo con Firefox (WebDriver BiDi)
pnpm smoke:lab        # Chromium contra el laboratorio Moodle (ver abajo)
pnpm smoke:lab:firefox # Firefox contra el laboratorio, con clics reales (ver abajo)
pnpm smoke:lab:chrome  # lo mismo en Chromium
```

Cargar en Firefox: `about:debugging#/runtime/this-firefox` → *Cargar complemento
temporal…* → `.output/firefox-mv3/manifest.json`.
Cargar en Chrome: `chrome://extensions` → *Modo de desarrollador* → *Cargar
descomprimida* → `.output/chrome-mv3`.

### Build from the source ZIP

For add-on reviewers. `pnpm zip:firefox` also creates
`quiztractor-<version>-sources.zip`, which contains only what is needed to
build. Tested on Linux with **Node.js 24**, which brings the only tool you need (`npx`).
From the folder where you extracted it:

```bash
npx --yes pnpm@12.6.0 install --frozen-lockfile
npx --yes pnpm@12.6.0 zip:firefox
```

The extension is in `.output/firefox-mv3/`, and packaged in
`.output/quiztractor-<version>-firefox.zip`. Every file inside is identical to
the submitted package; the ZIP itself may differ in size, because its compression depends
on the Node.js version. The tests are not in the source ZIP; they are in the
[repository](https://github.com/airvzxf/quiztractor).

`pnpm check:sources` comprueba todo esto, también en CI: compila el ZIP de fuentes en una
carpeta vacía y compara el resultado.

### Publicar una versión

Empujar un tag firmado `vX.Y.Z` lanza `.github/workflows/release.yml`: comprueba el tag,
repite todo el CI y crea una [GitHub Release](https://github.com/airvzxf/quiztractor/releases)
con los ZIP de Firefox, de Chrome y de fuentes, sus sumas (`SHA256SUMS`) y una
*attestation* que dice de qué commit salieron. Después, si lo apruebas, envía la versión a
[AMO](https://addons.mozilla.org/firefox/addon/quiztractor/) con esos mismos ZIP.

1. En una PR: sube `version` en `package.json` y pon en [`CHANGELOG.md`](CHANGELOG.md) la
   sección `## [X.Y.Z] - AAAA-MM-DD`. Esa sección será el texto de la Release.
2. Con la PR fusionada y el CI de `main` en verde, firma el tag, compruébalo y empújalo:

   ```bash
   git switch main && git pull
   git tag -s v0.2.0 -m 'Quiztractor 0.2.0'
   tools/release/verify-tag.sh v0.2.0   # lo mismo que comprobará GitHub
   git push origin v0.2.0
   ```

Para ensayar, usa antes un tag `vX.Y.Z-rc.N` sobre el mismo commit: publica los mismos
paquetes, con la misma versión, como *prerelease*. Si un release falla por algo ajeno al
código antes de crear la Release, repítelo con `gh workflow run release.yml --ref vX.Y.Z`;
si la Release ya existe, esa orden falla.

El release se detiene antes de compilar si el tag no está firmado con una clave PGP de
`.github/trusted-signers.asc` (se lee la de `main`), si su commit no está en `main`, si la
versión no es la de `package.json` o si faltan las notas.

El envío a AMO (job *Enviar a AMO*) espera tu aprobación en GitHub: Actions → la ejecución →
*Review deployments*. Hazlo antes de 14 días, cuando caducan los paquetes del CI. En un
`-rc.N`, al aprobarlo, sólo se sube el ZIP de Firefox para que AMO lo valide: no se crea
ninguna versión, y el job falla si la validación tiene errores.

Si sólo falla el envío, repite ese job con `gh run rerun <id> --failed`. AMO no acepta dos
veces el mismo número de versión y recibe las fuentes en otra petición: si responde que la
versión ya existe, ábrela en [su panel](https://addons.mozilla.org/developers/), comprueba que
está enviada y sube allí `quiztractor-X.Y.Z-sources.zip` si falta.

The job *Submit to the Chrome Web Store* sends the Chrome ZIP to
[its item](https://chromewebstore.google.com/detail/fjommcoibagimcmfnbbjloibfabcbhpc). It waits
for your approval in GitHub like the AMO one, within the same 14 days, but it runs apart: neither
of them waits for the other. The version goes public as soon as Google approves it. In an
`-rc.N`, it only checks the login and the item: nothing is uploaded.

If only that job fails, repeat it with `gh run rerun <id> --failed`. The API refuses a version
number that is not higher than the last uploaded one: if the upload worked and the submission did
not, submit it from the [developer dashboard](https://chrome.google.com/webstore/devconsole).
Google does not document what happens when the previous version is still in review: if the upload
is refused for that reason, wait for the review and rerun the job. After the 14 days the ZIPs of
the CI have expired and the job cannot be rerun: upload the Chrome ZIP of the GitHub Release by
hand in the dashboard.

The API cannot edit the listing: change the texts, the screenshots and the privacy tab by hand in
the dashboard. The same goes for the demo password of the «Test instructions»: before approving
the job, check that the one in [`store/README.md`](store/README.md) is still the one on the demo's
login page, and if it changed, update it there and in the dashboard.

The environment `chrome-web-store` of the repository needs three variables and no secrets:

- `CWS_PUBLISHER_ID`: the id of the publisher account that owns the item, from the dashboard.
- `CWS_SERVICE_ACCOUNT`: the e-mail of the Google Cloud service account that the publisher
  account allows to use the API.
- `CWS_WORKLOAD_IDENTITY_PROVIDER`: the full resource name of the Google Cloud provider that
  trusts the login of this workflow (`projects/…/providers/…`).

Para comprobar un paquete descargado, en la carpeta donde está:

```bash
sha256sum --check --ignore-missing SHA256SUMS
gh attestation verify quiztractor-0.2.0-firefox.zip --repo airvzxf/quiztractor
```

La v0.1.0 salió con el nombre anterior, Quiz Extractor (`moodle-quiz-extractor`), y con otro
identificador en Firefox: una versión nueva no la sustituye, así que hay que quitarla antes.
Su *attestation* sólo se comprueba con la ruta antigua del repositorio:

```bash
gh attestation verify moodle-quiz-extractor-0.1.0-firefox.zip --repo airvzxf/moodle-quiz-extractor
```

### Publicar en las tiendas

Los textos, las capturas y las respuestas de los formularios están en
[`store/`](store/README.md).

### Laboratorio Moodle

Un Moodle 5.3 real en tu máquina, con cuestionarios inventados que cubren todos los
casos: una página, varias páginas con navegación libre y secuencial, imágenes, opción
múltiple, tipos no soportados e intentos terminados para la revisión. Así no hace falta
usar exámenes reales ni se filtran preguntas, respuestas ni sesiones.

Requisitos: `podman`, unos 2 GB de disco y ~8 minutos la primera vez.

```bash
tools/moodle-lab/lab.sh up        # descarga, instala y siembra → http://127.0.0.1:8765
pnpm smoke:lab                    # Chromium contra el laboratorio, con el popup como pestaña
pnpm smoke:lab:firefox            # la extensión normal en Firefox, en una pantalla virtual
pnpm smoke:lab:chrome             # la extensión normal en Chromium, en una pantalla virtual
pnpm lab:capture                  # vuelve a capturar tests/fixtures/lab/
tools/moodle-lab/lab.sh seed      # recrea el curso y los intentos
tools/moodle-lab/lab.sh stop      # lo detiene (conserva datos)
tools/moodle-lab/lab.sh destroy   # lo borra todo
```

Usuarios: `estudiante1` / `Estudiante-lab-1` y `admin` / `Admin-lab-1` (sólo locales;
el pod escucha únicamente en `127.0.0.1`). Las preguntas están en
`tools/moodle-lab/questions.xml` (Moodle XML); `seed.php` crea el curso, los
cuestionarios y los intentos. Las versiones de Moodle y de las imágenes están fijadas en
`lab.sh`. Los datos viven en `~/.cache/mqx-moodle-lab` (cámbialo con `MQX_LAB_DIR`). Si
el puerto 8765 está ocupado, usa otro: `MQX_LAB_PORT=8775 tools/moodle-lab/lab.sh up`.

### Clics reales en una pantalla virtual

`pnpm smoke:lab:firefox` y `pnpm smoke:lab:chrome` recorren la lista de comprobación
M1–M8 (issue #4) sin nadie delante. Usan la extensión **normal**, la misma que se
empaqueta: abren el popup con un clic real en su icono, así que también prueban el permiso
`activeTab`. Las demás pruebas de humo abren el popup como pestaña y no lo cubren.

Todo ocurre en un contenedor de `podman` (`tools/browser-box/`) con su propia pantalla,
ratón y teclado: no toca tu escritorio ni tu navegador. El popup se lee por accesibilidad,
como lo haría un lector de pantalla. Al terminar quedan las capturas en
`.output-smoke/firefox-box/` o `.output-smoke/chrome-box/`; si algo falla, `fallo.png` y
`fallo.json` muestran lo que había en pantalla. Cada prueba tarda alrededor de un minuto y medio; la
primera vez construye además la imagen (unos minutos y más de 1 GB por navegador).

El navegador de Chromium es *Chrome for Testing*, porque el Chrome normal ya no deja cargar
una extensión desde la línea de órdenes. Conserva su propio aislamiento (*sandbox*) dentro
del contenedor: el equipo debe permitir espacios de nombres de usuario sin privilegios.

Las dos pruebas usan el mismo intento: ejecútalas una después de otra, no a la vez. Vuelven
a sembrar el laboratorio al empezar y dejan respuestas guardadas en el cuestionario
«libre»: ejecuta `tools/moodle-lab/lab.sh seed` antes de `pnpm lab:capture`.

### Fixtures de prueba

- `tests/fixtures/lab/`: páginas del laboratorio (`pnpm lab:capture`). Son la referencia
  para casos nuevos.
- `tests/fixtures/*.html`: páginas reales de la UnADM **reducidas y sin datos
  personales**, y fixtures sintéticas. No se añaden más páginas de la UnADM: los casos
  nuevos salen del laboratorio.

## Licencia

[GNU AGPL v3](LICENSE).
