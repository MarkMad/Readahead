# Third-party models and licenses

This plugin is licensed under the repository's GNU General Public License v3.0 or later (`GPL-3.0-or-later`), and is compatible with the Mozilla Public License 2.0 (MPL-2.0) components it loads at runtime.

## Mozilla Firefox Translations models (MPL-2.0)

Offline language packs downloaded on demand (or imported locally by the reader) are official neural machine translation models published by Mozilla for Firefox Translations (`mozilla/firefox-translations-models`), licensed under the **Mozilla Public License Version 2.0 (MPL-2.0)**:

- Source repository: https://github.com/mozilla/firefox-translations-models
- License text: https://www.mozilla.org/en-US/MPL/2.0/

No model weights are bundled in this plugin package. Each model file (`.intgemm.alphas.bin`, `.spm`, and `.s2t.bin`) is downloaded directly from Mozilla's official CDN (`firefox-settings-attachments.cdn.mozilla.net`) with SHA-256 verification and stored locally on the reader's device.

## Marian NMT & SentencePiece binary formats

`engine/marian.js`, `engine/shortlist.js`, and `engine/spm.js` are clean, pure-JavaScript inference and parser implementations written specifically for this plugin to read:

- **Marian / Bergamot** binary model and lexical shortlist formats (`browsermt/marian-dev`, MIT / MPL-2.0).
- **SentencePiece** ModelProto `.spm` vocabulary files (`google/sentencepiece`, Apache License 2.0).

No compiled C++ or WebAssembly code from Marian, Bergamot, or SentencePiece is included.
