# Question review (December 2026)

Every one of the 1,407 questions, and every changed-number version, was reviewed by one model and each problem it found was checked by a second model. 584 problems were reported; 114 were rejected by the checker and 470 confirmed, in 346 questions (99 wrong, 216 unclear, 155 weak).

## What changed here
- **Main questions** (282): the corrections are in `data/overrides.json`, because the questions come from khutwa101.com and the sync would otherwise put the old text back. `tools/apply_overrides.py` writes them into the app (`interview-prep/data.json`, `q-ar.json`, `q-eg.json`) and `data/questions.json`; `tools/sync_from_khutwa101.py` runs it after every sync. When the English wording of a question changed, its Arabic and Egyptian text were rewritten too.
- **Versions** (276 in `data/variants/`): corrected in place.
- **Recorded clips**: 123 clips say the old wording. They are listed in `audio/interview/stale.json` and kept off the clip list, so the app reads the new text with the browser's voice until they are recorded again.
- **Hints**: every question has its own hint in English, Arabic and Egyptian (`data/notes.json`), shown first by the Hint button, before the general tip for its type.
- **References**: 1,335 of the 1,349 technical questions have one outside reference (a textbook, standard or paper), shown as a line under the lesson links after an answer. Every one was checked: papers against Crossref, dblp or the venue; books against library records and the edition's table of contents; standards against the spec itself (3GPP, ETSI, IEEE, ISO). Wrong details were corrected, and chapter or section numbers that could not be confirmed were removed. None of the references the review wrote turned out to be made up. References to a company's own documents were removed. Questions with no confirmed reference: dsp_performance-012, embedded-031, embedded-033, embedded-034, embedded-044, fpga_asic-013, fpga_asic-017, fpga_asic-024, fpga_asic-025, fpga_asic-026, fpga_asic-029, sdr-006, sdr-008, sdr-012.
- **Lesson links**: 516 questions whose links do not cover the answer are listed in `docs/lesson-links-to-fix.md`, for the site.

## Still open (seen by the checker, no fix written)
- [ ] mimo-024: points 2 and 3 give the one-receive-antenna combiner, but the question asks about two receive antennas (the versions are right).
- [ ] multirate-017: versions 1 and 2 ("N MHz-wide") need the same complex-baseband wording the main question got.
- [ ] system_design-037 version 1: the 1.5× LBRM figure holds only if the 120 kbit transport block is the largest the device supports; the question does not say so.
- [ ] system_design-039 versions 1 and 2: no point says where the link is most likely to fail (the main question was fixed).
- [ ] system_design-040 version 2: same hidden jitter assumption as version 1 (white jitter gives 59.9 and 77.1 dB, the points say 59.9 and 76.1 dB).
