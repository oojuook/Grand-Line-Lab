# Grand Line Lab — Build. Shuffle. Test.

Vite + React + TypeScript 的 One Piece TCG 卡组构建、概率模拟与回放工具。**当前为已验证 Google 登录 + 服务端付费授权设计**：公开 landing 展示方案；owner 永久免费、owner 可管理 free-email allowlist；普通用户需要 sandbox 订阅或预付访问才能进入实验室及调用服务端模拟/回放。任意 `master` claim 不是 owner，也不提供免费付费权限或跨 UID 数据绕过。

本交付为源码与本地测试验证，**真实 sandbox 端到端验收仍待完成，未启用实时收费**。配置、操作政策和真实环境验收见 [STRIPE_SETUP.md](STRIPE_SETUP.md)；验证状态及限制见 [STRIPE_INTEGRATION_STATUS.md](STRIPE_INTEGRATION_STATUS.md)。

## 本地验证（Node 22 / Java 17+）

```sh
npm ci --include=dev
npm test -- --run
npx tsc -p tsconfig.api.json
npm run build
npm run test:rules
npm run test:backend
npm run test:node-api
git diff --check
```

`test:rules` 与 `test:backend` 分别使用真实 **demo-grand-line-lab / 127.0.0.1:8080** Firestore emulator，必须顺序运行，不能竞争端口。CLI 固定 14.22.0；未来 CLI 15 需要 Java 21。后端测试使用合成 token/Stripe mock 和真实 Firestore transaction，不访问实际 Firebase/Stripe、无需真实凭据。应用测试固定单 worker，避免此环境多 worker teardown 超时。

`test:node-api` 使用 esbuild `platform=node` 打包全部 7 个 API handler，保留 firebase-admin/stripe 为运行时外部依赖，真实导入并执行模拟/回放。禁止 DOM/WebP/CSS 或 Vite 资源 loader 混入服务端。自动删除 smoke build 产物。

## 运行与部署边界

- `npm run dev` 启动 Vite；`/api` 代理到本机 `vercel dev` 的 3000 端口。**纯 Vite/静态 AIME 预览没有 billing 后端**，不能用于 API setup 或端到端验收。实际服务端需要操作员已配置的 HTTPS origin / Vercel Node 环境；缺少配置明确 503，不以静态成功页面伪装完成。
- 浏览器仅使用 `VITE_FIREBASE_API_KEY` 与云卡组开关；所有服务端密钥、OWNER_EMAIL、Price/Portal 选择、UID 映射在服务端控制。模板 [.env.example](.env.example) 的敏感值和 owner 保持空白。不得提交凭据文件或将 Stripe 服务端 key 放到任何 `VITE_*` 变量。
- `firebase-admin`、`stripe` 是 Node **运行时 dependencies**；所有 helper 位于 `src/server/lib`，`api` 下只有公开 handler。
- Vercel Node 22、构建 `npm run build`、输出 `dist`，各 API 最大 60 秒。模拟上限 100000，额度按每 1000 次计费，超限/超额度明确拒绝。负载、真实函数超时及实际 CSP/Google popup 仍须操作员验收。
- 操作员先创建/保持 Firestore **Production mode**，审核并发布 `firestore.rules`，再启用 `VITE_FIRESTORE_ENABLED=true`。云卡组与 billing collection 默认拒绝不授权路径；未在本任务更改远端规则/claims/数据。

## 计费与安全架构

`api/{checkout,portal,stripe-webhook,entitlement,owner-access,simulate,replay}.ts` 是 HTTP 入口。Firebase Admin 校验 revoked token、已验证邮箱与 Google provider；POST 校验 `APP_ORIGIN`；原始流 webhook 验签后才处理。

- Customer 首先使用持久 reservation 创建并原子绑定 UID；一个 UID 一个主 Customer，不接受 metadata.uid 抢占或 alias。
- UID 级持久 Checkout 锁冻结参数，同方案重用 session，跨方案并发 409；fresh Stripe subscription 检查防止重叠订阅；已付款预付须收据提交后再允许下一次收费。
- `billing/sandbox/...` 服务端私有数据包括 entitlement、付款收据、Customer 映射、事件 ledger、pendingRisk、预付 ledger、allowlist/audit、run/seedChunks。sandbox 数据不能作为 live 授权使用。
- 服务端事务原子提交收据/PI 风险/授权/事件。订阅必须有严格验证的完整已付款 invoice 才授予周期；生命周期事件或成功回跳本身不授予访问。
- 风险保持隔离，新付款不自动清除；owner 的 won-dispute 恢复读取 fresh Stripe 证据并写审计。Refund/fraud/异常 invoice 由操作员对账，部分退款不静默删除时长。**隔离不自动取消 Stripe 续费**，操作员须明确决定取消/退款，详见配置文档。
- 预付保留全部购买时长，ledger 400 硬限、Checkout 399 条提前拒绝；没有静默切片或自动归档。

## 卡组、策略与回放保持

保留 2,950 个官方英文基础卡 ID、62 系列（OP01–OP18、EB01–EB05、ST01–ST36、promos；元数据日期 2026-12-01）、浏览/筛选/卡文、Leader 颜色兼容校验、数量/50 张校验、导入/导出与 Buggy preset。印刷/异画不额外增加数量。

保留全部 config/deck UI：目标、natural/search、起手 mulligan、内置/自选 keep-card、Custom combinations（组内 AND / 组间 OR、目标在手强制 keep）、action priority、Leader reserve、先后手、turn/DON endpoint、checkpoint、runs/seed/extra draws。

支持效果保持 OP09-060 Stage、OP09-056 Mr.3、OP09-057 Cross Guild、EB02-031 Hope 及原有已实现的抽牌/出场逻辑。Replay 保留指定任意 trial、每步手牌/场地/墓地、隐藏 Life/deck 默认遮挡、揭示按钮、播放暂停和最多己方 turn 6 投影。服务端存储 per-trial RNG chunks，不返回 RNG seed；已验证 owner/付费用户仍可复现真实 run，跨 UID 请求拒绝，过期 run 410。

natural exact reference 与 Wilson 95% 区间继续展示；search 的自然基线不是 search 概率精确解。此模型不模拟对手、完整战斗、自动 Life Trigger 或所有官方卡文，成功定义为目标在手，不是获胜。

## 持久化与账户隔离

- 既有浏览器卡组保存/导入/导出和 config 保留；工作草稿按 UID 保存在本地，guest 草稿不会自动上传，登录/退出/换 UID 重置结果与当前会话。
- 已登录命名卡组仍为 `/users/{immutable UID}/decks/{deckId}`。每次云写入要求 verified Google token，master 不绕过 UID 所有权。
- 命名卡组存完整策略，canonical 名称哈希 ID、revision + generation 事务 CAS、tombstone/原子 rename、拒绝 hard delete 与 stale ABA。损坏/冲突记录独立警告，不自动删除或覆盖。
- 云缓存 memory-only，退出/换账户清理订阅与网络；已提交的旧账户写入只能 best-effort 取消，不在新账户显示成功。服务端确认前不显示 Saved。本地草稿不是加密存储或跨设备同步。
- 真实 Google/Firestore 跨设备及命名卡组验收由操作员执行，本地 mock/emulator 不是线上验收证明。

## 既有可信 master provisioning

`scripts/provision-master.mjs` 保持可信操作员机器、外部 ADC、显式 `MASTER_EMAIL` / UID、默认 dry-run。master badge 只作原有身份展示，不赋予 billing owner/free 权限。未执行 claims 修改。

## 交付状态

最新精确测试数量、实测边界及无法验证的内容以 [STRIPE_INTEGRATION_STATUS.md](STRIPE_INTEGRATION_STATUS.md) 为准。依赖审计：生产依赖8项 moderate（0 high / 0 critical）；包含开发依赖共30项（20 moderate / 7 high / 3 critical）。未做仓促 major 升级；不能据编译或测试通过声称零漏洞或 live-ready。

来源：https://en.onepiece-cardgame.com/cardlist/ · https://en.onepiece-cardgame.com/rules/ · [提供的 GumGum preset](https://gumgum.gg/one-piece/decklists/deck/east/op18/9946846a-339b-45c5-bc3f-15453851bc6c)。独立 fan tool，比赛请以官方卡文与规则为准。
