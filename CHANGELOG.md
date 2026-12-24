# Changelog

The changes that people who use the extension will notice, by version. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the versions follow
[SemVer](https://semver.org/).

## [Unreleased]

## [0.3.1] - 2026-12-24

### Fixed

- The page of the extension in the Chrome Web Store is now in Spanish also if the browser is in
  Spanish of Latin America (before, in English). The extension itself works the same as 0.3.0.

## [0.3.0] - 2026-12-23

### Added

- The extension is now also in English. It follows the language of the browser: Spanish if the
  browser is in Spanish, from any country, and English otherwise.
- A *Language* selector at the top of the popup: *Automatic*, *English* or *Español*. It changes
  everything on the screen at once, and the choice is remembered on that device.

### Changed

- If your browser is not in Spanish, the popup and our part of `quiz.md` are now in English (before,
  in Spanish). To have them in Spanish, choose *Español* in the selector. What comes from Moodle is
  never translated, and `quiz.json` is the same in both languages.
- In English, the ZIP of a review ends in `-review.zip`. In Spanish it still ends in `-revision.zip`.
- If Moodle does not give a title to the quiz, `quiz.json` leaves it empty instead of writing
  "Cuestionario" (quiz).

### Fixed

- The messages agree with the number: "1 pregunta" and no longer "1 preguntas" (1 questions), and
  "Aplicada" instead of "Aplicadas" (applied) when there is only one.
- With a very large font, *Check* and *Apply on this page* go on two lines, and long addresses in the
  messages are split, instead of going off the screen.

## [0.2.2] - 2026-12-23

### Fixed

- The popup no longer says "Listo" (done) if the download of the ZIP is interrupted, is canceled or
  the browser refuses it: it says that it could not be downloaded and that you can try again.
- If the download takes more than one minute, the popup says that it is still in progress, instead
  of reporting it as finished.
- In Firefox for Android, *Revisar* (check) and *Aplicar en esta página* (apply on this page) are
  above the list of answers: before, the keyboard covered them. The list is shorter, so that all of
  it is visible while you type.

## [0.2.1] - 2026-12-22

### Changed

- With the browser in a language other than Spanish and English, the description of the extension
  is in English (before, in Spanish). The interface is still in Spanish.

### Fixed

- The ZIP is now downloaded in Firefox for Android: before, the popup got stuck on "Exportando…"
  (exporting). When you tap *Descargar ZIP* (download ZIP), Firefox asks you to confirm the download.
- On a phone, the popup takes the full width of the screen.

## [0.2.0] - 2026-12-22

### Changed

- The extension is now called Quiztractor (before, Quiz Extractor), also in the signature of the
  exported Markdown and in the names of the packages.
- The popup says what it is for, below the name: "Exportador de cuestionarios para Moodle™" (quiz
  exporter for Moodle™).

### How to upgrade from 0.1.0

- **Firefox:** the extension has a different identifier, so it does not replace 0.1.0. If you loaded
  the old one as a temporary add-on, it disappears when you restart Firefox; if you installed it some
  other way, remove it in `about:addons` or you will have both.
- **Chrome:** remove the old one in `chrome://extensions` and load the new one.
- There are no settings to move from one to the other.

## [0.1.0] - 2026-12-21

First version, for Firefox 140 or later and for Chrome.

### Added

- Export a Moodle quiz attempt to a ZIP with `quiz.md`, `quiz.json` and the images. With free
  navigation it includes all the pages of the attempt; with sequential navigation, only the one you
  are viewing.
- Export the review of a finished attempt: what you answered, what was correct, the score and, when
  Moodle shows them, the correct answer and the feedback.
- Detailed mode: the Markdown marks the selected options and adds technical data.
- Autofill single choice, multiple choice and true/false questions from a plain text list. *Revisar*
  (check) shows beforehand what will be applied, and suggests the valid options when an answer does
  not fit. The extension never submits the attempt.
- Minimal permissions: it only reads the Moodle tab when you click the icon, it does not ask for
  access to all sites and it does not send data to any server.

[Unreleased]: https://github.com/airvzxf/quiztractor/compare/v0.3.1...HEAD
[0.3.1]: https://github.com/airvzxf/quiztractor/releases/tag/v0.3.1
[0.3.0]: https://github.com/airvzxf/quiztractor/releases/tag/v0.3.0
[0.2.2]: https://github.com/airvzxf/quiztractor/releases/tag/v0.2.2
[0.2.1]: https://github.com/airvzxf/quiztractor/releases/tag/v0.2.1
[0.2.0]: https://github.com/airvzxf/quiztractor/releases/tag/v0.2.0
[0.1.0]: https://github.com/airvzxf/quiztractor/releases/tag/v0.1.0
