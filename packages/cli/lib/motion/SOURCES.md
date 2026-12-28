# Annual movie assets

The player is an offline, self-contained Canvas and Web Audio composition. It uses the Context Wrapped mascot from the existing pinned reader (see ../vendor/context-wrapped/LICENSE and SOURCE.txt). The paper calendar, cue scheduler, layouts, export controls and sound design are original to this production. The sliding scale and reactive motion were inspired by the public Vibe Motion skills and Dance projects. No assets or code from those projects are bundled.

- Three original instrumentals were created with Sound for this project. Each 32-second recording has its own 60 Hz motion envelope and tempo. Longer cuts repeat eight bars with an equal-power crossfade. The public gallery offers short listening excerpts.
  - music.mp3 / meter.json — 星光手账 (starlight), light rhythmic instrumental, 112 BPM. This remains the default.
  - stroll.mp3 / stroll.json — 晴天散步 (stroll), fingerpicked guitar, 120 BPM.
  - night.mp3 / night.json — 夜班电台 (night), electric piano, 90 BPM.
- Selecting none mutes the instrumental independently of the day and interface effects.
- ui.mp3 is an original synthesized track of key clicks, transitions, counters and stamps. It contains no user audio or personalized date sequence. sound.js adds individual chirps and peak accents from the selected year's day counts. cues.json is the shared animation clock.
- The two browser muxers below are unmodified MIT-licensed builds. Only their container writers are used, with WebCodecs handling actual audio and video encoding. Each license is included in the offline HTML. No third-party scripts are fetched at runtime.

| Upstream npm package | Included file | Tarball integrity |
| --- | --- | --- |
| mp4-muxer@5.2.2 | build/mp4-muxer.js | sha512-dhozjTywI0h2qFzeShagt8YYw811fh1XlwiDCE2f6Aeqf6xG2CyuShoSa5E0AZDO8pPF0JOZ3wOmWBNWIGdSpQ== |
| webm-muxer@5.1.4 | build/webm-muxer.js | sha512-ditzgFVFbfqPaugkIr4mGhAdob5K9HY6Rzlh7TRsA368yA1sp/m5O7nQCcMLdgFDeNGtFPg8B+MeXLtpzKWX6Q== |

To verify, run npm pack with --ignore-scripts and each exact package version, compare the integrity value, then compare the bytes of build/*.js and LICENSE. The upstream author superseded both packages with Mediabunny. Recheck muxing, timing and the offline release allowlist before changing versions.

## Ranking artwork

The exporter in `../movie-artwork.mjs` can retrieve a fixed set of 22 PNGs when generating a movie. It checks byte counts and SHA-256, then matches the verified files to 23 product names locally. It embeds only visible rows. The player never requests remote artwork. A disabled, unavailable or unknown image leaves the product label and counts intact.

The catalog includes 18 Lobe Icons PNGs from @lobehub/icons-static-png@2.13.0, images from the Kimi Code and Bot Studio repositories, the ZCode site icon and a ChatGPT App Store icon. See the [inventory, upstream links and sharing notes](https://github.com/Harzva/ContextStudio/blob/main/docs/MOVIE-ARTWORK.md). Copies of the LobeHub, Moonshot AI and OpenBot contributor MIT notices are in vendor/ and travel with automatic artwork in exported HTML. The installer does not bundle the PNGs. Trademarks belong to their owners. Product names describe activity and imply no sponsorship.

Manual selections take precedence. Choose images you have permission to use and share. Reports and remote clients cannot specify an artwork URL. Downloaded HTML retains the images in the original export even when they are hidden in a later cut.
