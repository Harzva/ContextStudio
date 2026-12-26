# Annual movie assets

The player is an offline, self-contained Canvas and Web Audio composition. It uses the Context Wrapped mascot from the existing pinned reader (see ../vendor/context-wrapped/LICENSE and SOURCE.txt). The paper calendar, cue scheduler, layouts, export controls and sound design are original to this production. The sliding scale and reactive motion were inspired by the public Vibe Motion skills and Dance projects. No assets or code from those projects are bundled.

- music.mp3 is the original instrumental “星光手账”, created with Sound for this project. meter.json holds 60 Hz beat strengths for the same score.
- ui.mp3 is an original synthesized track of key clicks, transitions, counters and stamps. It contains no user audio or personalized date sequence. sound.js adds individual chirps and peak accents from the selected year's day counts. cues.json is the shared animation clock.
- The two browser muxers below are unmodified MIT-licensed builds. Only their container writers are used, with WebCodecs handling actual audio and video encoding. Each license is included in the offline HTML. No third-party scripts are fetched at runtime.

| Upstream npm package | Included file | Tarball integrity |
| --- | --- | --- |
| mp4-muxer@5.2.2 | build/mp4-muxer.js | sha512-dhozjTywI0h2qFzeShagt8YYw811fh1XlwiDCE2f6Aeqf6xG2CyuShoSa5E0AZDO8pPF0JOZ3wOmWBNWIGdSpQ== |
| webm-muxer@5.1.4 | build/webm-muxer.js | sha512-ditzgFVFbfqPaugkIr4mGhAdob5K9HY6Rzlh7TRsA368yA1sp/m5O7nQCcMLdgFDeNGtFPg8B+MeXLtpzKWX6Q== |

To verify, run npm pack with --ignore-scripts and each exact package version, compare the integrity value, then compare the bytes of build/*.js and LICENSE. The upstream author superseded both packages with Mediabunny. Recheck muxing, timing and the offline release allowlist before changing versions.

## Ranking artwork

A row without an explicitly selected local image shows its product name and statistics. Artwork is never guessed from initials, a vendor, or another model in the same family. This package contains no third-party product logo files, trademark artwork packs, icon CDN links or icon downloads. The product names are used to describe reported activity. No sponsorship or endorsement is implied.

Images can be chosen explicitly in the editor. Only select images you have permission to use and share. Neither a report nor a URL supplies icons. Selected images are decoded and rasterized locally, then embedded only for rankings included in the export. Images in a downloaded HTML file stay in that original file even if hidden in a subsequent video.
