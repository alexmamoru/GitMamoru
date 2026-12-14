# Interface translations

GitMamoru ships with English, Russian and Ukrainian. Other languages can be added without
rebuilding the application.

## Adding a language

1. Open **Settings → Appearance**. The text under *Interface language* shows the
   directory where translation files are read from, normally
   `~/.config/io.github.alexmamoru.GitMamoru/locales/`. Create it if it does not exist.
2. Copy [`src/i18n/locales/en.json`](../src/i18n/locales/en.json) into that directory
   and name the copy after the language code: `de.json`, `fr.json`, `pt-BR.json`.
3. Translate the values. Keep the keys and the `{{placeholders}}` unchanged.
4. Restart GitMamoru and choose the language in the settings.

## Rules

- The file name is a language tag: two or three lowercase letters, optionally followed
  by subtags (`pt-BR`, `zh-Hant`). Files with other names are ignored.
- The file is a JSON object whose values are strings or nested objects of strings.
  Anything else (numbers, arrays, `null`) makes the whole file invalid.
- Maximum size is 1 MiB.
- A translation may be partial. Missing texts are shown in English.
- Translations are displayed as plain text. HTML or other markup in a translation is
  shown literally and never interpreted.
- The bundled languages (`en`, `ru`) cannot be replaced by a file.

Ignored and invalid files are listed in a notification when the application starts.
