# Quiztractor

<img src="store/icon.svg" alt="" width="96" align="right">

Extension for **Firefox and Chrome** that exports a Moodle™ quiz attempt to
**Markdown, JSON and images** (in a ZIP) and **autofills answers** from a plain
text list. **It never submits the attempt**: you always do the final submission yourself.

> **Local.** Everything happens in your browser with your Moodle session. The extension
> does not send your quizzes or your answers to any server
> ([privacy policy](PRIVACY.md)).

Independent project: it is **not an official Moodle product** and is not affiliated with,
sponsored or endorsed by Moodle Pty Ltd. Moodle™ is a trademark of Moodle Pty Ltd or its
associated entities.

## Install

[Quiztractor in the Chrome Web Store](https://chromewebstore.google.com/detail/fjommcoibagimcmfnbbjloibfabcbhpc),
for Chrome and other browsers that can install from the Chrome Web Store.

To build it yourself and load it by hand, in Firefox or in Chrome, see [Development](#development).

## What it does

- **Export** (button *Download ZIP*): it reads the open attempt and, if it has several pages
  with free navigation, also the other ones. It downloads `<course-unit-title>.zip` with:
  - `quiz.md`: the quiz in readable form;
  - `quiz.json`: the same data in a structured format;
  - `quiz/`: the images of the question text and of the options.
- **Export the review**: in the review of a finished attempt (`review.php`) the same button
  downloads `<course-unit-title>-review.zip` with what you answered, whether each question and
  option was correct (✅ ◐ ❌ ➖), the score, the summary of the attempt and, when Moodle shows
  them, the correct answer and the feedback. If the review has several pages, it includes all the
  questions. There is no autofill in the review.
- **Detailed mode** (checkbox): the Markdown marks with `- [x]` what is already selected and adds
  technical data (source, pages, Moodle type, instruction, images, warnings).
- **Autofill**: you paste your answers, click *Check* to see what will be applied and *Apply on
  this page* to select them. In an attempt with several pages, go to each page and click *Apply
  on this page* again; the list is kept for as long as the browser session lasts.

Supported types: single choice (includes true/false) and multiple choice. The other questions
are exported with their text and a warning, and are not autofilled.

With **sequential** navigation Moodle does not allow going back, so only the page you are
viewing is exported.

In **Firefox for Android** it opens from the Firefox menu → *Extensions* → *Quiztractor*. When
you tap *Download ZIP*, Firefox asks you to confirm the download. Tested with Firefox 162 on
Android 16.

## Language

The extension is in **English and Spanish**. It follows the language of your browser: Spanish if
the browser is in Spanish, from any country, and English otherwise. To change it, use the
*Language* selector at the top of its window: *Automatic*, *English* or *Español*. Your choice is
remembered.

The language also applies to our part of `quiz.md` and of the file names: in Spanish, the ZIP of a
review ends in `-revision.zip`. What comes from Moodle (titles, questions, options, grades,
feedback…) is never translated, and `quiz.json` is the same in both languages.

## Format of the answer list

One answer per line: number, optional separator and one or more letters.

```text
1. a
2) c
3. a, c
4 b d
5. False
# lines that start with # or // are ignored
```

**True/false.** Moodle does not put letters on these questions: the extension labels them `a`
(true) and `b` (false), in that order. You can also write the answer as text, in English or in
Spanish whatever the language of the extension is; case does not matter: `True`, `T`,
`Verdadero` or `V`, and `False`, `F` or `Falso`. As `F` and `T` are also letters, a letter that
exists in the question wins: `F` is "False" only in a true/false question (which never has an
option `f`), and in any other question it is still the letter `f`.

If an answer cannot be applied, *Check* says so and suggests the options of the question,
for example:

```text
Line 2: format not recognized (“2. 0”). Options for question 2: a. True · b. False. Example: “2. a”.
Question 3: option “e” does not exist. Options: a. Volatile · b. Permanent · c. Optical.
```

## Format of the Markdown

Designed to look good in GitHub, Obsidian or VS Code: visible images, options as checkboxes
and the data of each question collapsed. In *Detailed mode* the selected options are marked
with `- [x]` and technical data is added.

```markdown
# Parts of a computer

**Course:** Introduction to computing · **Unit:** Unit 1

---

### 1. Match each part with its job:

![Two columns: parts and jobs](./quiz/parts-and-jobs.png)

Select one:
- [ ] a. 1A, 2C, 3B
- [ ] b. 1C, 2A, 3B
- [ ] c. 1B, 2A, 3C

<details><summary>Data</summary>

- **Type:** single choice
- Marked out of 10.00
- Not yet answered

</details>

---

### 2. Which of these are input devices?

Select one or more:
- [ ] a. Keyboard
- [ ] b. Screen
- [ ] c. Mouse

<details><summary>Data</summary>

- **Type:** multiple choice
- Marked out of 10.00
- Not yet answered

</details>

> Generated by Quiztractor v0.3.0 — 2026-12-23T18:00:00.000Z
```

## Permissions

| Permission | What for |
|---|---|
| `activeTab` + `scripting` | Read the Moodle tab **only when you click the icon**. |
| `downloads` | Save the ZIP. |
| `storage` | Remember your answer list during the browser session (`storage.session`) and, if you choose a language, that choice (`storage.local`). |

It does not ask for access to all sites or for cookies, and it does not collect data.

## Development

Requirements: Node.js 24 or later and pnpm 12.

```bash
pnpm install
pnpm exec wxt prepare
pnpm compile          # strict TypeScript
pnpm test             # Vitest + jsdom
pnpm build:firefox    # .output/firefox-mv3
pnpm build:chrome     # .output/chrome-mv3
pnpm smoke:chrome     # smoke test with Chromium and a fake local Moodle
pnpm smoke:firefox    # smoke test with Firefox (WebDriver BiDi)
pnpm smoke:lab        # Chromium against the Moodle lab (see below)
pnpm smoke:lab:firefox # Firefox against the lab, with real clicks (see below)
pnpm smoke:lab:chrome  # the same in Chromium
```

Load it in Firefox: `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on…* →
`.output/firefox-mv3/manifest.json`.
Load it in Chrome: `chrome://extensions` → *Developer mode* → *Load unpacked* →
`.output/chrome-mv3`.

### Texts and languages

All the texts of the extension are in `src/i18n/en.ts` and `src/i18n/es.ts`: a key that is missing
in Spanish does not compile. `public/_locales/` only has the name and the description of the
manifest; its `es_419` is a copy of `es` for the Chrome Web Store in Latin America, and a test keeps
them identical. The smoke tests start the browser in English, whatever the language of the computer
is, and the Chromium one also starts it in Spanish.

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

`pnpm check:sources` checks all this, also in CI: it builds the source ZIP in an empty folder
and compares the result.

### Publish a version

Pushing a signed tag `vX.Y.Z` starts `.github/workflows/release.yml`: it checks the tag,
repeats the whole CI and creates a [GitHub Release](https://github.com/airvzxf/quiztractor/releases)
with the Firefox, Chrome and source ZIPs, their checksums (`SHA256SUMS`) and an *attestation*
that says which commit they came from. Then, if you approve it, it submits the version to
[AMO](https://addons.mozilla.org/firefox/addon/quiztractor/) with those same ZIPs.

1. In a PR: raise `version` in `package.json` and add to [`CHANGELOG.md`](CHANGELOG.md) the
   section `## [X.Y.Z] - YYYY-MM-DD`. That section will be the text of the Release.
2. With the PR merged and the CI of `main` green, sign the tag, check it and push it:

   ```bash
   git switch main && git pull
   git tag -s v0.2.0 -m 'Quiztractor 0.2.0'
   tools/release/verify-tag.sh v0.2.0   # the same checks that GitHub will do
   git push origin v0.2.0
   ```

To rehearse, first use a tag `vX.Y.Z-rc.N` on the same commit: it publishes the same packages,
with the same version, as a *prerelease*. If a release fails for a reason unrelated to the code
before the Release is created, repeat it with `gh workflow run release.yml --ref vX.Y.Z`; if the
Release already exists, that command fails.

The release stops before building if the tag is not signed with a PGP key of
`.github/trusted-signers.asc` (the one in `main` is read), if its commit is not in `main`, if the
version is not the one in `package.json` or if the notes are missing.

The submission to AMO (job *Submit to AMO*) waits for your approval in GitHub: Actions → the
run → *Review deployments*. Do it within 14 days, which is when the packages of the CI expire. In
an `-rc.N`, when you approve it, only the Firefox ZIP is uploaded so that AMO validates it: no
version is created, and the job fails if the validation has errors.

If only the submission fails, repeat that job with `gh run rerun <id> --failed`. AMO does not
accept the same version number twice and receives the sources in another request: if it answers
that the version already exists, open it in [its dashboard](https://addons.mozilla.org/developers/),
check that it was submitted, and upload `quiztractor-X.Y.Z-sources.zip` there if it is missing.

The job *Submit to the Chrome Web Store* sends the Chrome ZIP to
[its item](https://chromewebstore.google.com/detail/fjommcoibagimcmfnbbjloibfabcbhpc). It waits
for your approval in GitHub like the AMO one, within the same 14 days, but it runs apart: neither
of them waits for the other. The version goes public as soon as Google approves it. In an
`-rc.N`, it only checks the login and the item: nothing is uploaded.

If only that job fails, repeat it with `gh run rerun <id> --failed`. The API refuses a version
number that is not higher than the last uploaded one: if the upload worked and the submission did
not, submit it from the [developer dashboard](https://chrome.google.com/webstore/devconsole).
While a review is still in progress, Google refuses the upload (400, reason `NOT_UPDATEABLE`) and
the version number is not used up. Either wait for the review, or cancel it in the dashboard
(*Store listing* → *⋮* → *Cancel review*, offered only while the status is *Pending review*), which
leaves the version in review unpublished; then rerun the job. After the 14 days the ZIPs of the CI
have expired and the job cannot be rerun: upload the Chrome ZIP of the GitHub Release by hand in
the dashboard.

The API cannot edit the listing: change the texts, the screenshots and the privacy tab by hand in
the dashboard, which only lets you edit them when no review is in progress. What you save there goes
out with the next version that the job submits. All this also applies to the demo password of the
"Test instructions": before approving the job, check that the one in
[`store/README.md`](store/README.md) is still the one on the demo's login page, and if it changed,
update it there and in the dashboard.

The environment `chrome-web-store` of the repository needs three variables and no secrets:

- `CWS_PUBLISHER_ID`: the id of the publisher account that owns the item, from the dashboard.
- `CWS_SERVICE_ACCOUNT`: the e-mail of the Google Cloud service account that the publisher
  account allows to use the API.
- `CWS_WORKLOAD_IDENTITY_PROVIDER`: the full resource name of the Google Cloud provider that
  trusts the login of this workflow (`projects/…/providers/…`).

To check a downloaded package, in the folder where it is:

```bash
sha256sum --check --ignore-missing SHA256SUMS
gh attestation verify quiztractor-0.2.0-firefox.zip --repo airvzxf/quiztractor
```

v0.1.0 came out with the previous name, Quiz Extractor (`moodle-quiz-extractor`), and with another
identifier in Firefox: a new version does not replace it, so you have to remove it first. Its
*attestation* can only be checked with the old path of the repository:

```bash
gh attestation verify moodle-quiz-extractor-0.1.0-firefox.zip --repo airvzxf/moodle-quiz-extractor
```

### Publish in the stores

The texts, the screenshots and the answers to the forms are in [`store/`](store/README.md).

### Moodle lab

A real Moodle 5.3 on your machine, with made-up quizzes that cover all the cases: one page,
several pages with free and sequential navigation, images, multiple choice, unsupported types and
finished attempts for the review. This way there is no need to use real exams, and no questions,
answers or sessions leak.

Requirements: `podman`, about 2 GB of disk and ~8 minutes the first time.

```bash
tools/moodle-lab/lab.sh up        # downloads, installs and seeds → http://127.0.0.1:8765
pnpm smoke:lab                    # Chromium against the lab, with the popup as a tab
pnpm smoke:lab:firefox            # the normal extension in Firefox, on a virtual screen
pnpm smoke:lab:chrome             # the normal extension in Chromium, on a virtual screen
pnpm lab:capture                  # captures tests/fixtures/lab/ again
tools/moodle-lab/lab.sh seed      # recreates the course and the attempts
tools/moodle-lab/lab.sh stop      # stops it (keeps the data)
tools/moodle-lab/lab.sh destroy   # deletes everything
```

Users: `estudiante1` / `Estudiante-lab-1` and `admin` / `Admin-lab-1` (local only; the pod listens
only on `127.0.0.1`). The questions are in `tools/moodle-lab/questions.xml` (Moodle XML), with
both languages side by side; `seed.php` creates the course, the quizzes and the attempts. The
versions of Moodle and of the images are pinned in `lab.sh`. The data lives in
`~/.cache/mqx-moodle-lab` (change it with `MQX_LAB_DIR`). If port 8765 is in use, choose another
one: `MQX_LAB_PORT=8775 tools/moodle-lab/lab.sh up`.

The lab is in one language at a time, with the interface and all the content in it: Spanish, or
English with `MQX_LAB_LANG=en`. Every command that seeds it reads the variable (`lab.sh up`,
`lab.sh seed`, `pnpm smoke:lab:firefox` and `pnpm smoke:lab:chrome`): without it, the lab goes back
to Spanish.

- **Lab in either language:** `pnpm smoke:lab:firefox` and `pnpm smoke:lab:chrome`, with the extension
  in the same language as Moodle.
- **Lab in Spanish:** `pnpm smoke:lab`, with the extension in English over a Moodle in Spanish, and
  `pnpm lab:capture`. If the lab is in English, they stop and say how to change it.

### Real clicks on a virtual screen

`pnpm smoke:lab:firefox` and `pnpm smoke:lab:chrome` go through the checklist M1–M8 (issue #4)
unattended, in the language of the lab, and then change the extension to the other one. They use
the **normal** extension, the same one that is packaged: they open the popup with a real click on
its icon, so they also test the `activeTab` permission. The other smoke tests open the popup as a
tab and do not cover it.

Everything happens in a `podman` container (`tools/browser-box/`) with its own screen, mouse and
keyboard: it does not touch your desktop or your browser. The popup is read through accessibility,
as a screen reader would do. At the end the captures are in `.output-smoke/firefox-box/` or
`.output-smoke/chrome-box/`, in the folder of the language (`en/` or `es/`): a run in one language
does not delete those of the other. If something fails, `failure.png` and `failure.json` show what
was on the screen. Each test takes about a minute and a half; the first time it also builds the
image (a few minutes and more than 1 GB per browser).

The Chromium browser is *Chrome for Testing*, because normal Chrome no longer allows loading an
extension from the command line. It keeps its own isolation (*sandbox*) inside the container: the
computer must allow unprivileged user namespaces.

Both tests use the same attempt: run them one after the other, not at the same time. They seed the
lab again at the start and leave answers saved in the "libre" quiz: run
`tools/moodle-lab/lab.sh seed` before `pnpm lab:capture`.

### Test fixtures

- `tests/fixtures/lab/`: pages of the lab (`pnpm lab:capture`). They are the reference for new
  cases.
- `tests/fixtures/*.html`: real pages of the UnADM, **reduced and without personal data**, and
  synthetic fixtures. No more pages of the UnADM are added: new cases come from the lab.

## License

[GNU AGPL v3](LICENSE).
