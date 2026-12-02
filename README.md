# Grand Line Lab — Build. Shuffle. Test.

A browser-only One Piece Card Game deck builder and target-acquisition simulator. The default Blue Buggy preset uses Hope (EB02-031) x2 instead of I Pray For Your Success. x2.

## What's included

- 2,950 unique card numbers from all 62 series in the official Bandai English card-list selector, fetched December 1, 2026. Includes OP01–OP18, EB01–EB05, ST01–ST36, promotional cards and reprints. Alternate art is deduplicated by card number; it does not create additional deck copies. See `src/data/catalog-meta.json` for exact provenance and coverage.
- Search by card number, name, type or effect; filters for color, category, set code and printed cost. Browse Leaders, Characters, Events and Stages.
- Choose a Leader, add/remove cards and edit counts. Preserve incompatible cards in drafts while warning before simulation. Main deck must be 50 cards with compatible colors and printing copy limits. Printed “any number of this card” exceptions are recognized. This is not a complete regional ban/rotation/special-Leader legality checker.
- Card details show source effect/Trigger text and whether the simulator implements the effect.
- Import/export plain deck lists (`1 OP09-042`, `4 OP09-056`, or `OP09-056 x4`). Invalid IDs, conflicting/negative quantities, multiple Leaders and over-limit printings are rejected without partial changes.
- Deck, Leader, target, model, keep rule, keep threshold and custom keep cards auto-save to localStorage. Corrupted drafts fall back safely to the Buggy preset. Browser storage failures show an export reminder. Google login is optional; there is no cloud sync or application backend.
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

## Google 登录与部署配置

原 Vite/React 项目保留，登录完全可选。卡库、模拟器、工作草稿与 saved decks 的 localStorage 结构不变。登录/退出不会上传、迁移、删除或按账户隔离本地卡组；同一浏览器的使用者仍共享该浏览器本地卡组。需要备份时请导出。没有 Firestore、云同步、Analytics 或管理 API。

### Vercel（由操作者完成）

1. 将完整源码 ZIP 解压后，把**根文件**上传至原项目仓库根目录，不要上传 `dist/index.html` 覆盖源码入口。使用原 `grandlinelab` Vercel 项目；本次代理只部署 Aime 预览，未推送 GitHub/Vercel，原生产网址尚未更新。
2. Vercel → Project → Settings → Environment Variables：添加 `VITE_FIREBASE_API_KEY`，值只能由操作者从 Firebase `grand-line-lab` → Project settings → Your apps → 对应 Web app 配置中取得。选中 Production，以及需要的 Preview/Development 环境，然后重新部署。Vite 在**构建时**读取，单独修改变量不重新构建不会生效。不要把任何提供文本中的 key 或凭据放进源码；`.env.example` 的 key 留空。Web key 会公开在构建产物中，它不是 Admin 凭据。
3. Vercel 配置：Framework = Vite；Build = `npm run build`；Output = `dist`；Install = `npm ci --include=dev`；Node.js = 22.x。`.npmrc` 和 lockfile 使用公共 npm registry。SDK 的兼容性 overrides 保持 Firebase 12.6 / Node 22 兼容，并修补 gRPC 传递依赖；Admin SDK 仅为工具 devDependency，不参与浏览器打包。
4. Firebase Console → Authentication → Sign-in method → Google：Enable，选择项目 support email 并保存。
5. Authentication → Settings → Authorized domains：添加 `grandlinelab.vercel.app`；若测试预览，添加**实际部署返回的预览 hostname**；原预览为 `79a4e92e1160.aime-site.tiktok-row.net`。域名填写不含 `https://`、路径或 `#`；`localhost` 若需要本地测试也需显式添加。保留 `grand-line-lab.firebaseapp.com`。每个不同 Vercel preview hostname 都需授权，不能凭空假定已授权。
6. 若 Google Cloud → APIs & Services → OAuth consent screen 仍是 Testing，将测试者加入 Test users（或按项目要求发布）；若维护自定义 OAuth client，确认 Authorized redirect URI 包含 `https://grand-line-lab.firebaseapp.com/__/auth/handler`。若 Web key 有 HTTP referrer 限制，将生产/实际预览 origins 加入允许列表，并保证 Firebase Authentication 所需 API 没有被 key 的 API restrictions 禁用。
7. 实际验收：允许本站弹窗，点击 Sign in with Google，核对账户/Member 状态，退出并确认本地卡组仍可用。配置错误会给出 popup-blocked、unauthorized-domain、operation-not-allowed、invalid-api-key 等引导。未配置 key 时按钮禁用、显示 setup-required，模拟器继续工作。

**当前验证边界：没有提供有效的 build key，也未检查 Firebase 控制台/provider/domain/consent 授权，不能声称 Google OAuth 端到端成功。** SDK mock 测试不替代真实 Google 登录。

### Master 角色：尚未激活，必须由可信操作者授权

浏览器仅在 Firebase 用户 emailVerified、Google linked provider、ID token `email_verified === true`、`firebase.sign_in_provider === 'google.com'`，以及服务器颁发 custom claim `master === true` 同时成立时显示 Master。绝不通过客户端邮箱匹配授权，未验证、非 Google、没有 claim 或字符串 `"true"` 都不成立。Member 不代表额外数据权限；Master badge 也不代表已经存在管理功能或读取其他用户数据的权限。将来新增受保护服务必须在服务端验证 ID token 并执行授权，不能相信 UI 状态。

可信操作者先让目标用户在正确项目中完成一次 Google 登录，在 Firebase Authentication → Users 核对 UID、精确邮箱、验证状态及 Google provider，再在**操作者可信机器**上执行项目里的脚本。不要在公开 CI、浏览器、此沙箱或远程代理环境执行；本次实现没有访问远程凭据或实际修改任何 claim。

- 仅使用操作者外部提供的 Application Default Credentials，例如已由组织批准的 ADC/身份模拟配置或通过外部 `GOOGLE_APPLICATION_CREDENTIALS` 指向仓库外的受控凭据文件；不给 ZIP/仓库放 service account JSON，不创建/下载凭据。ADC 主体需有 `grand-line-lab` 的 Firebase Authentication 用户读取/更新权限，按最小权限配置。
- `MASTER_EMAIL` **必须由操作者显式设置为唯一授权账户的精确邮箱**，不内置邮箱，不 trim/大小写归一化；`--uid` 必须为核对的同一个 Firebase UID。脚本通过 UID 和 email 两次读取核对身份，拒绝 disabled、未验证或 Google linked email 不一致账户。
- 默认 dry-run 只读取并显示变更计划；只有显式 `--apply` 会写入。写前再次读取身份及最新 claims，保留无关 claims。Firebase custom claims 没有 compare-and-set，执行时必须与其他授权操作者串行协调，避免并发覆盖。计划输出含账户信息，请不要公开日志。

以下命令通过交互输入避免猜测授权邮箱/UID；先在可信机器上配置外部 ADC，再从项目根目录运行：

```sh
npm ci --include=dev
printf 'Exact authorized master email: '
read -r MASTER_EMAIL
export MASTER_EMAIL
printf 'Verified Firebase Google user UID: '
read -r MASTER_UID
node scripts/provision-master.mjs --uid "$MASTER_UID"
# 仔细核对 dry-run 的项目、UID、精确邮箱与 claims；确认后才执行：
node scripts/provision-master.mjs --uid "$MASTER_UID" --apply
unset MASTER_EMAIL MASTER_UID
```

授权后用户用 Google 重新登录或点击 **Refresh role** 强制刷新 token；现有 token 不会即时带上新 claim，自动 token 更新也会重新检查。未完成上述可信授权步骤前，master 激活**未完成**。撤销或改变 claim 需同样由可信管理员操作，客户端没有授予/撤销按钮。

### 验证与源码包

```sh
npm test -- --pool=threads --maxWorkers=1 --minWorkers=1
npm run build
git diff --check
```

测试涵盖既有模拟器/卡组回归、纯角色模型、浏览器缺失配置/SSR 安全、mock Firebase 的登录/错误/账户/退出/token 刷新与清理，以及不访问 SDK/网络的 provisioning 校验。ZIP 为最新完整源文件，根 `index.html` 是原 789 字节 Vite 入口；不包含 `dist`、`node_modules`、`.git`、环境文件或凭据（空 key 的 `.env.example` 除外）。

依赖审计：本次 `npm audit --omit=dev` 为 0 漏洞；完整审计仍报告 14 项开发/工具依赖问题（11 moderate、1 high、2 critical），包括既有 Vitest 工具链。没有为此进行无关框架/测试框架主版本迁移。仅运行受信任源码测试，不对外开放 Vite/Vitest 开发服务器或测试 UI；对工具链升级应单独评估。
