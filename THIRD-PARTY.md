# Third-party components

Everything below is served from this repository; nothing loads from a CDN. Each keeps its own licence, a copy of which sits next to it in `vendor/`.

| Component | Path | Licence |
|---|---|---|
| ONNX Runtime Web (Microsoft) | `vendor/ort-1.31.0-dev/` | MIT |
| Transformers.js (Hugging Face) | `vendor/transformers-4.3.2/` (`transformers.min.js` is fetched by `tools/fetch_vendor.py` from the npm package, SHA-256 pinned) | Apache-2.0 |
| PDF.js (Mozilla) | `vendor/pdfjs-6.5.438/` | Apache-2.0 |
| KaTeX 0.19.1 (Khan Academy and other contributors), from the npm package `katex@0.19.1`; the CSS keeps only the woff2 fonts | `vendor/katex-0.19.1/` (`katex.min.js` SHA-256 `fa140498…bf9a74bc`) | MIT |
| Whisper base.en, ONNX (OpenAI; onnx-community conversion) | `vendor/models/onnx-community/whisper-base.en/` | MIT |
| all-MiniLM-L6-v2, ONNX (sentence-transformers; Xenova conversion) | `vendor/models/Xenova/all-MiniLM-L6-v2/` | Apache-2.0 |
| Silero VAD | `vendor/models/silero-vad-v6.3/` | MIT |
| Fonts: Bricolage Grotesque, Libre Franklin, JetBrains Mono, Noto Kufi Arabic | `vendor/fonts/` | SIL Open Font License 1.1 |
| Fonts: Playpen Sans and Playpen Sans Arabic 2.000 (TypeTogether; from github.com/google/fonts `ofl/playpensans`, `ofl/playpensansarabic`), unmodified apart from the file names, used on the whiteboard under the CSS name "K101 Hand" | `vendor/fonts/playpen/` (`PlaypenSans-wght.ttf` SHA-256 `e083f9da…e881ec4a`, `PlaypenSansArabic-wght.ttf` SHA-256 `31122f11…0942a226`) | SIL Open Font License 1.1, Copyright 2023 The Playpen Sans Project Authors (https://github.com/TypeTogether/Playpen-Sans); no Reserved Font Name; see `vendor/fonts/playpen/OFL.txt` |
