# souldew: Boundless Black 2 support

This build adds full live tracking for **Pokémon Boundless Black 2** (v1.0.8, English and French), a Black 2 ROM hack with Pokémon from Gen 1 to Gen 9.

## What's new

### Boundless Black 2 is now recognised and tracked live

- The hack was reported as "unsupported". It has its own game code (`IMWE`), so souldew now matches it by its header, in the library and in the live tracker.
- **Pokémon past #649:** the hack numbers its Gen 6–9 species in its own order, not the National Dex's. souldew now reads the ROM's species table and matches each name to the right Pokémon, so Cutiefly, Gholdengo, Skwovet and the rest show up correctly.
- **French ROM:** the translation shortens some names to 9–10 letters (Cupcanail, Frissonil, Bamboisel) and spells one its own way (Blindépik). These are matched too, so the French ROM reads the same as the English one.
- **Types, catch rates and forms:** read from the hack's own personal data, for 1,025 species.
- **Place sign:** the game's 326 place names and 1,268 zones are read from the ROM. Johto and Kanto places (Olivine City, Route 29, Mt. Silver…) work too. The hack stores place numbers on 9 bits, and souldew used to read only 8.
- **Live panels:** party, battle panel and place sign work in the player.

## Fixes

- **Wrong place names in runs:** a Gen 5 hack without a catalog game id was read as a Gen 4 game. A capture on Route 19 was filed as "Iceberg Ruins" (HeartGold's name for that id). Gen 5 is now detected from the game code.
- **SoulLink:** both players now get the same Gen 5 areas, the pair links up, and a Gen 6–9 species is kept. Covered by a test.

## Known limitations

- **Memory addresses:** the live reader starts from Black 2's addresses, which worked in our tests. They have not been checked beyond what we played.
- **Level caps:** no level caps for this hack, because it has no trainer class names to read.
- **No randomizer:** Universal Pokémon Randomizer ZX refuses this ROM and souldew has no randomizer of its own for it. Play it unrandomized.
- **Same ROM for SoulLink:** every player needs exactly the same ROM. The English (CRC32 `52C01A46`) and French (`B9B17A40`) versions don't join each other.
- **Link battles and trades inside souldew** are not available for this hack.

## Windows installer

This installer was built without the 3DS part and the native fast player (`SLS_NO_3DS=1 SLS_NO_NATIVE=1`). DS games run in the browser player, and 3DS games and the fast player are not included.

The installer is unsigned, so Windows SmartScreen may warn. Click "More info", then "Run anyway".

## For developers

- **Changed:** `shared/live/romspecies.mjs` (`dsSpecies`), `shared/live/romloc.mjs` (9-bit place index), `shared/live/parse.mjs`, `shared/live/romtypes.mjs`, `web/lib/data.mjs` and `web/lib/run.mjs` (generation by game code), `web/views/soullink.mjs`.
- **Tests:** `test/dsspecies.test.mjs`, `test/boundless-soullink.test.mjs`. The ROM-based ones skip themselves when the ROMs are not present.
- **Branches:** `feat/boundless-black-2` and `fix/randomizer-boundless-black-2`.
