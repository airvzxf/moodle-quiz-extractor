# Material for the stores

Everything that the forms of [AMO](https://addons.mozilla.org/developers/) and the
[Chrome Web Store](https://chrome.google.com/webstore/devconsole) ask for, ready to copy.

| What | Where |
|---|---|
| Name, summary, description and screenshot captions | [`listing-es.md`](listing-es.md), [`listing-en.md`](listing-en.md) |
| Screenshots (1280×800), one set per language | [`images/en/`](images/en), [`images/es/`](images/es) |
| Chrome promo tile (440×280), the same one for both languages | [`images/promo-tile-440x280.png`](images/promo-tile-440x280.png) |
| Original icon | [`icon.svg`](icon.svg); the sizes are in `public/icon/` |
| Privacy policy | <https://github.com/airvzxf/quiztractor/blob/main/PRIVACY.md> |

**Trademark.** "Moodle" is not in the name: its
[trademark policy](https://github.com/moodle/moodle/blob/main/TRADEMARK.txt) forbids it
without permission, but it allows saying that a program integrates with Moodle™. The icon does
not imitate its logo, and both listings make clear that the extension is not official.

## Common data

- **Default language:** on AMO, English, with Spanish added (es-ES, es-MX, es-AR and es-CL).
  On the Chrome Web Store the package decides it (`default_locale`): also English. The other
  languages come from `public/_locales/`, so the listing is in English, Spanish and Spanish (Latin
  America). Both Spanish ones take the same texts, [`listing-es.md`](listing-es.md): the store does
  not use `es` for Latin America.
- **Project page:** <https://github.com/airvzxf/quiztractor>
- **Help:** <https://github.com/airvzxf/quiztractor/issues>
- **License:** GNU AGPL v3, only that version (`AGPL-3.0-only`, it is in the AMO list).
- **Category:** *Education* on the Chrome Web Store; *Other* on AMO, which has no education category.
- **Screenshots:** AMO has one set for all the languages: `images/en/`. The Chrome Web Store has one
  per language (*Localized screenshots*): `images/en/` in English, and `images/es/` both in Spanish
  and in Spanish (Latin America).
- **Screenshot captions:** only for AMO, in both languages. The Chrome Web Store does not ask for them.

## Chrome Web Store: privacy tab

The form is filled in English, for the reviewer.

**Single purpose**

```text
Move the Moodle quiz open in the current tab to and from local text: save its questions to a local file, and select on the page the answers that the user typed.
```

**Justification of each permission**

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
Keeps the list of answers typed by the user in storage.session, so it is not lost when moving to another page of the quiz. It stays in memory and is erased when the browser closes. If the user chooses the language of the extension (English or Spanish), only that choice is saved in storage.local. It is not synced.
```

`downloads`

```text
Saves the ZIP file with the exported quiz to the user's downloads folder when the user clicks "Download ZIP".
```

**Remote code:** "No, I am not using remote code".

**Data usage.** The extension transmits nothing, but Google considers that reading the content
of a page is handling user data
[even if it stays on the computer](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq).
That is why **Website content** is checked, and no other box, and the three certifications are
accepted (not selling, not using for other purposes, not using for creditworthiness).

**Test instructions** (a separate tab of the dashboard)

The dashboard has its own fields for the user and the password. They are public: the demo prints
them on its [login page](https://school.moodledemo.net/login/index.php). The password changes
about once a year: check it on that page before each submission. If the demo disappears, use the
local lab (`tools/moodle-lab/lab.sh up`).

- Username: `student`
- Password: `moodle26`

```text
Public Moodle demo, not ours. It resets every hour on the hour: if you get logged out, start again. The current "Student" password is on its login page.
1. Log in at https://school.moodledemo.net/mod/quiz/view.php?id=678&lang=en and start or continue the attempt.
2. Click the extension icon, then "Download ZIP": quiz.md has every question (this quiz has no images).
3. Type "1. a" in the text box ("1. b" if a is already selected) and click "Apply on this page". Nothing is submitted.
```

**What only the owner of the account can fill in:** the verified contact e-mail and the
trader or non-trader declaration, which Google
[requires from every account](https://developer.chrome.com/docs/webstore/program-policies/trader-disclosure).

## AMO

- **Data collected:** none; the manifest already declares it
  (`data_collection_permissions: none`), because nothing leaves the computer.
- **Firefox for Android:** compatible. Version 0.3.0 was tested on 2026-12-23 with Firefox 162 on
  Android 16; the manifest accepts Firefox 142 and later, and 142 has not been tested. AMO marks it
  by itself, because the manifest has `gecko_android`.
- **Source code:** yes, the code is bundled (Vite). Upload
  `quiztractor-<version>-sources.zip`.

**Notes for the reviewer:** [`amo-reviewer-notes.txt`](amo-reviewer-notes.txt), in English.
AMO does not copy them from one version to the next, so the release workflow sends them with each one.

## Before each submission

```bash
pnpm zip:firefox && pnpm zip:chrome
pnpm check:sources    # the source ZIP only has what is needed and reproduces the extension
```

## Regenerate the images

The screenshots come from the Moodle lab, with made-up quizzes: there is no data from any
real course. In each set everything is in its language: the popup, Moodle, the quiz and `quiz.md`.

```bash
pnpm store:images icons                 # after changing icon.svg
MQX_LAB_LANG=en pnpm smoke:lab:firefox  # goes through the extension in English and saves the captures
pnpm smoke:lab:firefox                  # the same in Spanish
pnpm store:images screenshots           # crops both sets for the stores
```

Run them one after the other: both use the same lab. The lab stays in the language of the last
run; in this order, in Spanish.
