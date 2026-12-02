# Grand Line Lab — Build. Shuffle. Test.

Vite + React + TypeScript One Piece TCG deck builder, probability simulator and replay. Optional Firebase Google login and **UID-private Firestore named decks**; guests retain browser-local saving. No analytics, sharing, master data bypass, game server or framework migration.

## Run and validate (Node 22, public npm)

```sh
npm ci --include=dev --registry=https://registry.npmjs.org/
npm run dev
npm test -- --pool=threads --maxWorkers=1 --minWorkers=1
npm run rules:check
npm run test:rules
npm run build
git diff --check
```

Rules tests require Java 17+ with pinned Firebase CLI 14.22 (future CLI 15 requires Java 21). They explicitly use **demo-grand-line-lab**, localhost `127.0.0.1:8080`, never production. The first emulator run downloads the public emulator JAR. They refuse non-local emulator hosts. No live Firebase credentials are necessary. Single-worker Vitest avoids this sandbox's parallel worker teardown timeout.

`.npmrc` and lockfile use the public npm registry. Firebase Web SDK 12.6 and Admin tooling 13.6 remain Node 22 compatible; Admin SDK is a dev-only trusted provisioning tool, never imported by browser code. Do not expose development/test servers to untrusted networks. Existing toolchain advisories are not addressed by unrelated major upgrades in this task.

## Operator activation — keep production locked until reviewed rules

Google login on `https://grandlinelab.vercel.app/` was confirmed by the user. This sandbox does **not** contain the operator's real Web API key or Firebase/Vercel credentials; no live rules/claims/data were changed here.

1. Firebase Console → project **grand-line-lab** → Firestore Database → Create database → **Production mode**, default `(default)` database, choose the intended region. If already created, keep locked defaults until the packaged rules are reviewed and deployed. Never select test mode or permissive public rules.
2. On a **trusted operator machine**, extract this source package, review `firestore.rules`, run the commands above, and authenticate Firebase CLI using your approved project identity. Then explicitly deploy **only Firestore rules**:
   ```sh
   npx firebase deploy --only firestore:rules --project grand-line-lab
   ```
   Do not run this command in an agent sandbox, public CI, or with credentials bundled in the repository. `firebase.json` maps the packaged rules. Catalog changes require `npm run rules:generate`, review, and emulator tests before deploying rules again. Database creation and rule publication are separate steps.
3. Upload the package's **root source files** to the existing repository root. Do not overwrite the 789-byte source `index.html` with a compiled `dist/index.html`. No remote push is performed by this task.
4. Existing Vercel project: Framework **Vite**, Node **22.x**, Install `npm ci --include=dev`, Build `npm run build`, Output `dist`.
5. Set `VITE_FIREBASE_API_KEY` to the real Web configuration key obtained by the operator from Firebase Project settings → Your apps. Keep `.env.example` blank. Set **`VITE_FIRESTORE_ENABLED=true` only after private rules are published**. Select Production and any intended Preview environments, then **rebuild/redeploy**: Vite reads these at build time. A Web key is public client configuration, not Admin authorization; it must never be mistaken for a service-account credential.
6. Keep Google provider enabled, authorized domains configured for `grandlinelab.vercel.app` and each actual preview hostname, and allow the relevant Firebase APIs/referrers if the Web key is restricted. Cloud Firestore API must be enabled. Missing key disables login but not simulation. A false/missing cloud gate reports Not enabled while preserving guest simulation.
7. Live acceptance on operator devices: account A saves and loads a named deck on two devices; update on one observes a live revision on the other; stale update/rename/delete rejects, reload and explicitly load the latest revision before retrying. Account B must see only B's decks. Sign out restores the unchanged guest draft. Test permission/offline failures without marking unacknowledged writes Saved.

**Verification boundary:** local tests, mocks, real localhost rules emulator, compiled build, and unauthenticated preview checks are not live Google/Firestore/cross-device acceptance. This implementation does not claim those live checks were performed.

## Persistence and account isolation

- Guests: working draft in `draw-lab-deck-v2`, named lists in `grand-line-lab-saved-decks-v1`. Existing local CRUD, confirmations, duplicate-name rejection, storage error handling and cross-tab stale-write checks remain.
- Signed in: named decks at **`/users/{immutable Firebase UID}/decks/{deckId}`**. Ownership never uses email. Rules require `email_verified === true` and Google sign-in provider; `master` is deliberately irrelevant. Default-deny rules also reject unknown collections/subcollections and unauthorized list/read/write requests.
- A named deck includes **all** settings: Leader/counts/target/model, reserve, mulligan/keep settings/groups, action order, first/second, turn/DON endpoint, checkpoint, runs, seed/fresh randomness and extra draws. Legacy browser lists get safe defaults for missing settings, never another account's draft settings. Invalid old action permutations fall back to the default four-action order.
- Account working drafts auto-save in **`grand-line-lab-account-draft-v1:{encoded UID}`** localStorage, separately from guest drafts and named lists. Sign-in/sign-out/UID switch resets mounted results/worker and loads only that identity's draft; returning to the same UID restores its local draft. This is device-local, unencrypted browser storage, not cloud synchronization or protection from someone with access to the same browser. Clearing browser data removes it. Storage/read failures have explicit warnings; an unreadable existing account draft is not overwritten until the user edits/loads. Export important drafts as backups.
- Guest data is not silently published on login. Use the explicit Read guest lists → select → name → confirm copy flow. Copies leave guest originals untouched. Account drafts are saved locally even when cloud is disabled or the session is not verified Google.
- Every cloud scope has a disposable Firebase app with memory-only auth and Firestore cache. Sign-out/switch unmounts the session, unsubscribes, blocks old results and disables network before terminating/deleting the scoped app. **Cancellation is best-effort**: an already committed/dispatched write may finish under the old UID; it cannot be retracted, never changes the new UID's path, and its completion is never presented as new-account success. No Firestore disk cache is enabled; UID-local working drafts are distinct from cloud caches.
- UI distinguishes Loading, Saving, server-acknowledged named-deck Saved, Error, Permission denied and Not enabled. The separate draft status is never inferred from a healthy library subscription. Cached/pending snapshots never count as Saved. Temporary subscription failures preserve last acknowledged same-UID decks for loading/export, with writes disabled until recovery/reload. Permission denial, successful claims that fail verification, or UID change clear cloud records. Write/CAS errors remain explicit until reload; a successful server snapshot clears subscription-only errors.
- A token read failure is an error, not proof of an unverified session. Last successfully checked same-UID verification/role are retained with an error, two bounded retries (1s then 3s) and manual Refresh role. A new UID or signed-out state starts unverified; successful claims that fail the Google/verification predicate revoke eligibility. Firestore rules remain the authority on every request; cached role display never grants cloud privilege.
- New document IDs use SHA-256 of **NFC-normalized, trimmed, lower-case** names. Same-canonical-name Rename is disabled/rejected without changing revision; use Update for draft changes. Rename atomically creates/resurrects the destination and tombstones the source, copying the source's server deck, never the working draft. Same-document updates freeze the exact stored name in rules.
- **Name/ID enforcement boundary:** Firestore rules can validate an ID's shape and freeze the stored name, but cannot compute SHA-256 or enforce cross-document canonical uniqueness. Ordinary current-client names share one transactional ID; a server preflight refuses known legacy/conflicting names but is not a transactional cross-document constraint. Direct owner SDK creation can still produce a mismatched hash/name; the client quarantines it instead of silently overwriting it. Stronger authority would require a deliberately designed trusted backend, not a redundant `nameKey` field. Ownership is still server-enforced.
- Records decode independently. Corrupt/name-ID-mismatched records and canonically conflicting active records are excluded from editing with per-record ID warnings; healthy records stay usable. Historical non-NFC hashes are accepted only when they match the stored raw name: readable, warned, never silently rewritten. Update/delete retain the raw immutable name; explicit Rename to the normalized name migrates to the new ID atomically. Conflicts require trusted-operator review/repair; the app never automatically deletes or overwrites corrupt data.
- Every update/rename/delete compares the user's pinned **revision + generation** inside a transaction. Rules require exactly revision+1 and immutable generation/name on all updates, including tombstoning/resurrection; **client hard deletes are denied**. Deleted records retain the full validated schema with `deleted: true`; active records use false (absent flag means active for legacy v2). Resurrection increments the tombstone revision and keeps generation/name rather than resetting either, so old active versions cannot pass CAS (ABA). No TTL/automatic purge is configured: removing tombstones would remove this monotonic-version protection. Live snapshots do not silently advance a draft's pinned version. Reload, select/load and review latest data before retrying.
- Cloud schema v2 uses map-keyed normal card quantities (1–4) and a separate allowlisted unlimited-copy map (1–50), up to 50 distinct printings total; 50 custom keep IDs; 80-character names; bounded numeric settings. Groups use map-wrapped lists of compact validated `S:min`, `H:min`, `C:cardId:min` strings to avoid nested arrays and Firestore's 1,000-expression limit. Catalog regexes are generated exact allowlists with delimiter-injection guards, not broad card-number patterns.
- Drafts may be incomplete or color-incompatible. Saving is not tournament legality approval: simulation still requires exactly 50 cards, legal printed copy counts, compatible Leader colors and a target in the deck. Export important lists as backups.

## Custom mulligan combinations

Select **Custom combinations** for AND conditions inside each group and OR across groups. Target in hand **always keeps**. Each condition has minimum 1–5, counting duplicate physical copies:

- Any Stage: all Stage printings in the bundled catalog, not just the implemented Stage.
- Supported searcher: **only OP09-056, OP09-057, EB02-031**.
- Specific card: any valid non-Leader catalog ID, including zero-copy requirements (they cannot match). Enter an exact ID or unique exact name; ambiguous names require an ID.

Up to 3 groups, 3 conditions each, 6 total; configured before simulation, never per-trial prompts. Replay records every condition's actual/required counts, match/failure and keep/redraw reason, including target override. Default group is Stage ≥1 AND supported searcher ≥1.

Existing **Keep by card count** is unchanged: target OR built-in Mr.3/Cross Guild/Hope/OP09-060 threshold OR any selected custom always-keep card. Custom always-keep anchors apply to that mode only, not as an implicit override of custom combinations.

### Exact natural reference

Non-target cards are partitioned into **disjoint Boolean predicate-signature buckets**. Enumerate allocations of five with multivariate-hypergeometric weight `product(C(bucketCopies, allocation)) / C(50,5)`. Overlapping conditions and repeated requirements never double-count probability mass. Target-present opening hands are excluded from redraw enumeration. Let R be the probability of a target-absent hand that fails all groups, K target copies, L later draws:

```
openingHit = 1 - C(50-K,5)/C(50,5)
keptWithoutTarget = C(50-K,5)/C(50,5) - R
success = openingHit
        + keptWithoutTarget * [1 - C(45-K,L)/C(45,L)]
        + R * [1 - C(50-K,5+L)/C(50,5+L)]
```

Kept hands draw from the 45-card remainder; a full redraw returns all five before reshuffling all 50. Life positions do not change the unconditional draw-only formula. Natural mode resolves no card effects. Search mode still shows the exact **natural baseline**, not a claimed exact search probability. Sampling uses a Wilson 95% interval, which does not account for missing gameplay mechanics.

## Supported action priority

Accessible Move up/down buttons order **OP09-060 Stage, OP09-056 Mr.3, OP09-057 Cross Guild, EB02-031 Hope**. First eligible action wins at every step; Stage placement **and activation** follow the chosen order. Default is Stage, Mr.3, Cross Guild, Hope. Natural mode saves but ignores this order.

Eligibility, printed DON costs, Buggy five-DON reserve, target stop, Cross Guild Stage Leader restriction, once-per-refresh activation, bottom-not-shuffle search leftovers, and no Stage replacement remain enforced. Other catalog cards/effects, combat, opponent actions, automatic Life Triggers and Leader actions are not simulated. This is neither a full game nor an optimal strategy engine.

## Catalog, simulator and replay preserved

2,950 deduplicated official English card IDs from 62 series (OP01–OP18, EB01–EB05, ST01–ST36, promos), fetched December 1, 2026; metadata in `src/data/catalog-meta.json`. Browse/filter cards and read effect/Trigger text. Printings and alternate art do not create extra copies. Plain deck-list import rejects invalid/conflicting/over-limit input without partial edits. Export appends full strategy JSON as a comment for inspection; plain list import ignores comments, so it restores card composition, not strategy JSON automatically.

Normal own-turn draws (first player skips turn-one draw), printed starting Life, turn 1–6 or DON milestone 1–10, checkpoints, seed/fresh randomness, 100–1,000,000 trials, cancellable inline worker and replay remain. RNG states allow replay of any trial. Hidden Life/deck order are concealed by default. Optional solo projection through turn six does not change checkpoint statistics. Success means target **in hand**, not a win or guaranteed play.

`dist/index.html` is self-contained with embedded JS/CSS/worker and 30 compact thumbnail atlases. Fonts have fallbacks. Official full-size reference links remain external. Refresh bundled catalog/artwork using the existing `scripts/fetch-catalog.py`, `cache-artwork.py`, `pack-artwork.py`, `inline-artwork.py`; install their requests/BeautifulSoup/Pillow prerequisites only when intentionally refreshing, then regenerate rules and retest.

## Master provisioning remains trusted-only

Badge requires verified Firebase user, linked Google identity, verified Google ID token and exact boolean `master === true`; no client email matching. Master has no private-deck bypass or administration UI.

On a trusted operator machine, supply approved **external ADC**, explicitly set `MASTER_EMAIL` to the exact authorized email (no guessed/default normalization), and explicitly pass the verified Firebase UID:

```sh
node scripts/provision-master.mjs --uid "$MASTER_UID"
# Review dry-run identity/project/claim plan; coordinate claim writers serially.
node scripts/provision-master.mjs --uid "$MASTER_UID" --apply
```

Default is dry-run. Script verifies UID and email reads, disabled/verified/linked Google state, rechecks before applying and preserves unrelated claims. Custom claims have no CAS: authorized operators must coordinate writes. Never put ADC/service-account files in source, browser, ZIP, public CI or this sandbox. Re-login/Refresh role obtains the new token. No claim mutations were performed here.

## Source delivery

Deliver only the latest `grand-line-lab-cloud-strategies-source.zip`, containing root Vite source entry, source/assets, public lockfile, Firestore rules/config/tests and this README. Exclude `dist`, dependencies, `.git`, caches/logs, real `.env` files and credentials; blank `.env.example` is included. The preview intentionally builds without the operator Web key/cloud gate. Source ZIP is not a live Firebase setup or a remote Git/Vercel push.

Sources: https://en.onepiece-cardgame.com/cardlist/ · https://en.onepiece-cardgame.com/rules/ · supplied Buggy preset https://gumgum.gg/one-piece/decklists/deck/east/op18/9946846a-339b-45c5-bc3f-15453851bc6c

Independent fan tool; consult official rules and card text before tournament play.

## Current package verification

- `npm test -- --pool=threads --maxWorkers=1 --minWorkers=1`: **320/320 tests, 27 files**, clean exit; existing simulator/strategy regression suites retained.
- `npm run test:rules`: **56/56 real localhost Firestore emulator tests**, clean exit, including maximum schema, ownership, master non-bypass, stale tombstones/resurrection, hard-delete denial, name immutability and malformed/delimiter-injected data.
- `npm run build`: TypeScript and Vite production build passed; `git diff --check` passed.
- Unit/integration tests additionally cover account draft resets, late subscription/write isolation, explicit guest copying, server ACK statuses, stale generation/revision transactions, strategy editors, independent physical-hand enumeration and Monte Carlo, generated catalog membership, action legality/replay and worker parity.
- No repeated dependency installs, audit fixes or unrelated migrations were used to resolve rule failures. The dependency-install audit reported **30 development/toolchain advisories (20 moderate, 7 high, 3 critical)** after adding the required emulator tooling. A fresh runtime-only audit was not performed for this package; do not infer zero vulnerabilities from previous-task results.

## Independent review remediation (baseline 6caf485)

The full read-only review was read before applying changes. These are original baseline references, not current line numbers:

| Finding | Original reference | Resolution / boundary |
| --- | --- | --- |
| H1: blind hard delete | `firestore.rules:55`, `repository.ts:79–84` | Hard deletes denied; transactional revisioned tombstones, atomic rename and monotonic resurrection; emulator stale-delete/CAS tests. |
| H2: token error treated as permission loss | `useGoogleAuth.ts:31–32,43,50`, `useCloudDecks.ts:16–18`, `App.tsx:27` | Preserve last verified same-UID state, bounded retry, revoke on explicit claim/identity facts; integrated auth/cloud continuity test; UID-local drafts. |
| H3: mutable name and client-only ID hash | `model.ts:38–40`, `firestore.rules:53–54` | Rule name immutability, NFC names, verified raw legacy hashes, collision/mismatch warnings. Hash authority remains explicitly client-only; no speculative backend or redundant `nameKey` schema was added. |
| M1: in-flight old-account commit | `repository.ts:26,39` | Best-effort network shutdown and disposal; no promise of retracting committed writes. Tests simulate commit finishing after switch and prove no old-account success leaks. Waiting before switching was not adopted: it could indefinitely block sign-out while offline and still cannot undo a dispatched commit. |
| M2: one corrupt document hides everything | `repository.ts:47–48`, `useCloudDecks.ts:30` | Per-record strict decoding/quarantine warnings, healthy records retained, subscription failures handled separately. |
| M3: signed-in drafts have no persistence | `App.tsx:27`, `useCloudDecks.ts:16–18` | UID-scoped local auto-save, separate guest key, clear local-only/cloud-unsaved messages and storage failure alerts; export draft available without cloud. Local drafts are retained for same-UID return, not deleted on sign-out. |
| L1: no-op rename increments version | `repository.ts:69–76`, `CloudSavedDecks.tsx:44` | Disable/reject canonical no-op, no revision change, Update guidance; explicit legacy NFC migration remains supported. |
| L2: raw updated selection | `CloudSavedDecks.tsx:39` | Pin `snapshotDeck(config)` after successful update; test zero-count/unknown-field removal. |

No dependencies, simulation algorithms, privilege model, provisioning claims, live rules, production database data or Vercel configuration were changed for this remediation. The optional `deleted` flag extends v2 without a destructive migration; existing active v2 records remain compatible with updated rules/client. **Old clients cannot hard-delete after the new rules are published**: deploy the reviewed rules and rebuild/redeploy the updated client together under operator control. Keep production locked before that activation. There is no automatic tombstone TTL or corrupt-record cleanup.
