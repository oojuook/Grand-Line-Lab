# Grand Line Lab — Build. Shuffle. Test.

A browser-only One Piece Card Game deck builder and target-acquisition simulator. The default Blue Buggy preset uses Hope (EB02-031) x2 instead of I Pray For Your Success. x2.

## What's included

- 2,950 unique card numbers from all 62 series in the official Bandai English card-list selector, fetched December 1, 2026. Includes OP01–OP18, EB01–EB05, ST01–ST36, promotional cards and reprints. Alternate art is deduplicated by card number; it does not create additional deck copies. See `src/data/catalog-meta.json` for exact provenance and coverage.
- Search by card number, name, type or effect; filters for color, category, set code and printed cost. Browse Leaders, Characters, Events and Stages.
- Choose a Leader, add/remove cards and edit counts. Preserve incompatible cards in drafts while warning before simulation. Main deck must be 50 cards with compatible colors and printing copy limits. Printed “any number of this card” exceptions are recognized. This is not a complete regional ban/rotation/special-Leader legality checker.
- Card details show source effect/Trigger text and whether the simulator implements the effect.
- Import/export plain deck lists (`1 OP09-042`, `4 OP09-056`, or `OP09-056 x4`). Invalid IDs, conflicting/negative quantities, multiple Leaders and over-limit printings are rejected without partial changes.
- Deck, Leader, target, model, keep rule, keep threshold and custom keep cards auto-save to localStorage. Corrupted drafts fall back safely to the Buggy preset. Browser storage failures show an export reminder. There is no account, cloud sync or backend.
- Choose any main-deck card as the target; either Alvida printing remains supported as a combined target. Choose own turn 1–6 or at-least-DON milestone 1–10, first/second player, checkpoint, one full-hand redraw and adjustable keep rule, seed and 100–1,000,000 simulations. Runs use an inline Web Worker with cancellation and progress; changed settings mark old results stale.

The card-count keep rule has four built-in card groups, including duplicate copies: Mr.3, Cross Guild and Hope (search effects) plus Emptee Bluffs Island (Stage). Keep the opening hand when it contains the selected target or at least the configured threshold (default two) of those built-in keep cards. You can also add any other non-Leader catalog card by exact card number or unique name as a custom always-keep card; built-in keep cards and the selected target are already handled, so the picker does not add them again. Any selected custom card in the opening hand keeps that hand even when the built-in threshold is not met. Otherwise the simulator performs the one allowed full-hand redraw. This rule can be used in either simulation model: in natural-only mode, keep cards are used only as an opening-hand heuristic and their effects are not resolved. Replay's opening-hand review records the count, names and the explicit keep-or-redraw decision. A custom card with zero copies in the current deck cannot appear, so it never counts.

## Multiple saved decks

The Saved decks panel stores multiple named lists in `grand-line-lab-saved-decks-v1` in localStorage, separately from the existing auto-saved working draft. Save as new, load, update, rename, delete and export individual lists. Each slot stores the Leader, card quantities, target, simulation model, Buggy-reserve setting, keep rule, keep threshold and custom keep-card IDs; other experiment settings stay unchanged when loading. Slots saved before the keep-rule feature migrate to the target rule, threshold two and no custom cards. Incomplete or color-incompatible drafts may be saved, but simulations still require a valid deck.

Loading a different list, updating a saved list and deleting require confirmation. Duplicate names are rejected. Storage errors do not report success or overwrite corrupted data, and concurrent tab changes are checked before writing. This is browser/device-local storage, not account or cloud sync. Export important lists as backups; import them in the card library and save under a name to restore them.

## Replay and randomness

Fresh randomness is enabled by default: each run receives a new browser-crypto seed. Every trial uses a Fisher–Yates shuffle, and a mulligan returns all five cards before a full reshuffle. Repeatedly shuffling an already uniformly shuffled deck does not improve its randomness. Search leftovers follow the rules by going to the deck bottom, not being shuffled.

Turn off fresh randomness and enter the recorded run seed to reproduce a run. Per-trial RNG states allow direct replay of any trial, including beyond the first six. Use playback, the step slider or the action log to inspect hand, field, Stage, DON, Life and trash. Hidden Life/deck order are concealed by default; inspection and JSON export can reveal them. Optional turns through turn six are a solo projection and do not affect checkpoint statistics. This is not a full two-player match or an all-card-effects engine.

## Run locally

```sh
npm ci
npm run dev
npm test -- --pool=threads --maxWorkers=1 --minWorkers=1
npm run build
```

Dependencies use the public npm registry (`https://registry.npmjs.org/`) in both `.npmrc` and `package-lock.json`, so public GitHub/Vercel builds do not need access to a private registry. Upload `package.json`, `package-lock.json`, `index.html`, all source/configuration files and `.npmrc` at the repository root. In Vercel use the Vite preset, build command `npm run build`, output `dist`, and install command `npm ci --include=dev`.

Vite prints the development URL. `dist/index.html` is a self-contained upload-safe build: JavaScript, CSS, worker code and 30 compact image atlases containing all 2,950 thumbnails are embedded. No separate image requests are required. Google Fonts have sans-serif fallbacks. Thumbnail artwork is optimized for browsing; printed effects are also available as readable text.

All card thumbnails are locally cached, so they do not depend on cross-site embedding from Bandai's image host. The official host's `Cross-Origin-Resource-Policy: same-site` blocks direct third-party image embedding. Official full-size card-reference links still use Bandai's website.

## Simulation scope

1. Shuffle 50 cards, draw five, optionally return all five and reshuffle all 50 for one new hand when the target is absent.
2. Set the selected Leader's **printed starting Life** after the final opening hand. Leader effects that modify starting Life are not applied. Life remains hidden/unavailable; no damage or automatic Triggers.
3. Normal own-turn draw; first player skips turn one's draw. DON totals are 1/3/5/7/9/10 going first and 2/4/6/8/10 going second.
4. Natural mode supports any basic color-compatible deck and only draws normally.
5. Search mode implements **only** OP09-056 Mr.3, OP09-057 Cross Guild, EB02-031 Hope and OP09-060 Emptee Bluffs Island. Stage activation requires a Cross Guild Leader. Other searchers, draw-engine Characters, Leader effects, combat and opponent actions are not implemented.
6. Fixed target-first policy: stop actions once the target is in hand. Otherwise use Stage first, then affordable Mr.3, Cross Guild, Hope, Stage. Search choices prioritize target, then support rank; remainder goes to the bottom rather than a reshuffle. Mr.3 excludes all printings with its name. Stage does not get replaced in this policy. When the field fills, the oldest Character is removed to respect five Characters.
7. For OP09-042 Buggy only, the save-five-DON setting reserves five once total DON reaches five. Leader play is not executed. An after-draw checkpoint omits the goal turn's Main Phase only; earlier turns still have supported actions.

Success means **target in hand**, not a win, guaranteed play, or optimal strategy. Listing a card in the catalog does **not** imply its gameplay effects are simulated.

## Statistics

With K target copies and n = 5 + normal draws:

- No mulligan: `1 - C(50-K,n)/C(50,n)`.
- Target-focused full-hand mulligan: `1 - [C(50-K,5)/C(50,5)] * [C(50-K,n)/C(50,n)]`.
- Card-count full-hand mulligan: split target-absent opening hands into kept and redrawn cases. A hand is kept when either the built-in searcher/Stage count reaches T or at least one selected custom always-keep card is present; otherwise it is redrawn. A kept hand then draws from its 45-card remainder; a redrawn hand is treated as n draws from a fresh 50-card deck.

Hidden Life positions do not alter this unconditional natural-draw formula. Observing specific Life contents would change conditional probabilities. Monte Carlo results use a Wilson 95% sampling interval, describing sampling uncertainty only, not missing gameplay effects. Six sample trials are retained without filtering for wins. The internal extraDraws parameter stays zero in the UI.

## Refresh the catalog and artwork

```sh
python3 -m pip install requests beautifulsoup4 Pillow
python3 scripts/fetch-catalog.py
python3 scripts/cache-artwork.py --workers 24
python3 scripts/pack-artwork.py
python3 scripts/inline-artwork.py
npm run build
```

The catalog is a bundled snapshot, not an automatically live-updating database. Verify the new metadata and test after refreshing; card availability does not establish regional release or tournament legality.

## Sources

- Official catalog: https://en.onepiece-cardgame.com/cardlist/
- Official rules: https://en.onepiece-cardgame.com/rules/
- Supplied Buggy preset: https://gumgum.gg/one-piece/decklists/deck/east/op18/9946846a-339b-45c5-bc3f-15453851bc6c

Independent fan tool. Check official rules and card text before tournament play.
