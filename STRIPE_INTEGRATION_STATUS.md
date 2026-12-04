# Stripe 集成交付状态

**仅供沙盒部署验收，非正式上线版本；尚未配置真实后端。** 源码实现与本地验证完成，真实 sandbox 端到端验收待操作员完成；未启用实时收费。

静态预览已部署成功：[打开预览](https://79a4e92e1160.aime-site.tiktok-row.net)。仅包含静态构建，无后端或环境变量；页面布局、图片与四档价格已通过静态检查。Google 登录显示缺少配置，登录、支付、服务端模拟及回放未通过真实环境验收；现有提示中的 “The simulator remains available” 不代表服务端模拟可用。

工作分支 `aime/1796089642-draw-lab`，基线 `971084f`。沿用现有应用、固定 SGD 目录及卡组/策略/config/deck UI。Owner 只由已验证 Google 身份与必填服务端 `OWNER_EMAIL` 决定，模板留空，任意 `master` 不提供授权。

## 已实现的安全边界

- **身份与收费顺序**：持久 Customer reservation、稳定幂等 key、分页恢复；收费前原子双向 UID ↔ 主 Customer 绑定，无 alias，不信任 `metadata.uid`。超过23小时的模糊创建需人工对账。
- **Checkout 并发**：UID-wide 锁、完整冻结参数、同方案 reuse、跨方案409、fresh Stripe 恢复与订阅防重叠。完成付款必须 `payment_status=paid`；异步 unpaid 保持 pending，`no_payment_required` 返回409/alert并保留可对账锁，不自动重建收费。
- **付款与风险**：每张 invoice/session 独立 receipt 去重，不受 UID-wide stale 时间戳吞掉；PI 风险、grant、授权、镜像和 event 同事务。未知收据保持 pending/503，不在第五次重试丢弃。旧订阅迟到收据照记，但不覆盖当前有效新订阅。
- **恢复幂等**：仅 fresh won-dispute、未退款且 charge 无 fraud 标记可经 owner 审计恢复；逐一检查账号全部风险，不因新 PI 或 note 清除其他警告。恢复事务保留风险证据并最终标记原风险 event；原事件重放不撤销恢复。风险先于收据的未交付预付时长可在验证后补回。
- **预付账本**：UTC 日历月/年与月末钳位。重排以 `max(previousEnd, purchasedAt)` 为下界，保留实际购买间隔；旧记录无购买时间时保守使用原始 from。部分退款保留时长待审，完整退款不重复移除。ledger 硬限400、Checkout399提前阻断，无切片丢失。
- **invoice / Portal**：严格 SGD、完整 paid、精确1000/10000、单价格 quantity1，无trial/coupon/credit/proration；新版 parent/payment graph + subscription item period。不支持的已付 invoice 保留 review receipt/alert/quarantine/503。Portal 每次验证到期取消与付款更新均 enabled、切价 disabled、proration none。
- **服务端模拟**：固定公开 seed 经 server-only、UID/seed/version 域分离 HMAC-SHA256 派生内部 seed；同账户可复现，不返回内部 seed/chunks。公开 config 保持用户 seed 用于 stale/CSV。run config 用 JSON 存储嵌套组合规则，兼容旧对象读取。过期与跨 UID 回放拒绝。
- **账户切换与 UX**：entitlement refresh 在调用前/异步完成后验证 UID 与 generation，旧回调不能提交新账户状态；切换即 fail-closed。审核账号禁止四种购买入口，显示联系 owner，保留安全账单管理。浏览器与服务端校验共享无秘密的固定价格常量。
- **配置与 Node**：APP_ORIGIN 为精确 HTTPS origin，无 credentials/path/query/hash；配置异常503。JSON 流按 bytes 限额并一次 UTF-8 解码，中文/emoji 跨 chunk 不损坏。签名 webhook 优先原始流，避免 lazy parsed body。api 仅7入口，helpers在 src/server/lib，Firebase Admin/Stripe 为运行时依赖；Node22真实 bundle/import/模拟回放无 DOM/WebP/CSS/Vite loader。

## 已实际运行的验证

| 命令 | 结果 |
|---|---|
| `npm test -- --run` | **339/339，29文件，退出0** |
| `npm run typecheck:api` | 通过，退出0 |
| `npm run build` | TypeScript + Vite 通过，退出0 |
| `npm run test:rules` | **57/57，真实 localhost Firestore rules emulator，退出0** |
| `npm run test:backend` | **62/62，真实 localhost Firestore transaction、mock Stripe、签名 webhook 与真实路由，退出0** |
| `npm run test:node-api` | **7 Node API bundles真实导入，33 source inputs；100次模拟与确定性回放执行，退出0** |
| `git diff --check` | 通过 |

本次额度配置小修正将示例及服务端默认 `RUNS_PER_HOUR` 对齐为 200，补充默认值与显式覆盖断言；重新运行 `npm run test:backend`（62/62）、`npm run typecheck:api` 和 `git diff --check`，均退出0。上表其他验证为此前完整验证结果，本次未重新部署静态预览。

测试仅使用合成凭据/身份，Firestore 限 `demo-grand-line-lab` 的 `127.0.0.1:8080`，不使用外部 ADC/真实支付凭据。后端 Date 冻结至2026-12-03，gRPC/事务 retry timers 保持真实，避免到期测试依赖执行日期。Node smoke 自动清理临时构建。mock 与本地构建不替代真实环境验收。

## 依赖审计（2026-12-03）

- `npm audit --omit=dev --json`：**8 moderate / 0 high / 0 critical**，主要为 Firebase Admin、Google Firestore/Storage/gax 等传递依赖；包含 uuid advisory `GHSA-w5hq-g745-h8pq`。
- `npm audit --json`（含开发依赖）：**30 项，20 moderate / 7 high / 3 critical**。
- 两个审计命令因存在 advisories 退出1；没有做仓促 major 升级或不相关 lockfile 改动。需独立评估升级兼容性与实际影响；不得声称无漏洞。

## 操作员真实 sandbox 验收清单

1. 配置敏感环境变量、Google/Firebase 授权域与私有规则；实际 Vercel 验证 popup/CSP、跨设备云卡组、函数耗时与负载。静态预览不是后端验收。
2. 修正已有 Portal：开启到期取消/付款更新、关闭切价、proration none；验证 restricted key 权限、API版本和固定目录。
3. 验证四种 Checkout、异步支付、续费/取消/重购、重复乱序事件、退款/争议/EFW、风险先于收据、恢复后重放、两个 UID 及 owner grant/revoke/recover；核对 Stripe 对象与 Firestore 收据/授权。
4. 风险隔离**不会自动取消续费**；操作员须及时决定取消/退款/补偿。refund/fraud/异常invoice 无万能恢复按钮；超过23小时模糊创建、容量阈值与 pending/alerts 需审计对账，禁止盲删锁/直接写false。
5. automatic_tax 未开启；税码、Price tax_behavior、Tax Settings 与有效 registrations 尚待税务顾问和操作员验证。不得由 `STRIPE_TAX_REVIEWED=true` 或本地测试推断税务/live ready。

Stripe CLI 授权已过期，本次没有读取凭据文件、登录、创建 sandbox 或修改远端设置。配置与具体操作见 [STRIPE_SETUP.md](STRIPE_SETUP.md)、空白敏感值模板见 [.env.example](.env.example)。
