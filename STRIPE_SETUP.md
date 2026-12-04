# Stripe 测试环境配置与操作边界

**仅用于 sandbox 验证，不启用实时收费。** Stripe CLI 授权已过期，本次未读取任何凭据文件、未登录或创建 sandbox、未修改 Stripe 远端配置。真实 sandbox Checkout、Portal、续费及 Google 登录端到端验收仍由操作员完成。

## 1. 已接受的测试目录

同一访问方案的月/年订阅及预付变体；金额单位为 SGD 最小货币单位。

| 用途 | 测试 Price ID | 金额 | 类型 |
|---|---|---:|---|
| monthly | price_1UiPaPHijS2oMMsHDNVsiger | 1000（SGD 10） | 每月订阅 |
| yearly | price_1UiPaQHijS2oMMsH38Ykm6kX | 10000（SGD 100） | 每年订阅 |
| prepaid_month | price_1UiPaPHijS2oMMsHhyk9w0Hj | 1000（SGD 10） | 一次性、一个日历月 |
| prepaid_year | price_1UiPaQHijS2oMMsHWijOkddX | 10000（SGD 100） | 一次性、一个日历年 |

Product：grand_line_lab_access。Portal Configuration：bpc_1UiPacHijS2oMMsHuxlg494r。这些 ID 是公开测试配置，不是密钥。预付月份/年份使用 UTC 日历加法，月末钳位并从 `max(now, 当前预付截止时间)` 连续叠加；不是固定 30/365 天。

## 2. 精确环境变量

完整模板见 [.env.example](.env.example)。不要提交实际 `.env` 或服务账号文件；Vercel 使用 **Sensitive Environment Variables**（或平台密钥库同步），不要在聊天中发送密钥。

| 变量 | 配置要求 |
|---|---|
| `VITE_FIREBASE_API_KEY` | 操作员提供 Firebase Web 公开 key，仅构建时使用 |
| `VITE_FIRESTORE_ENABLED` | 发布私有规则后设为 `true`；只控制云卡组，不授予付费权限 |
| `FIREBASE_PROJECT_ID` | `grand-line-lab`，服务账号项目必须匹配 |
| `FIREBASE_SERVICE_ACCOUNT` | 服务账号完整 JSON 或其 base64；服务端运行时使用 |
| `STRIPE_SECRET_KEY` | 仅对应已有 sandbox 的 restricted key（优先 `rk_test_`），或测试 secret key；模板留空 |
| `STRIPE_WEBHOOK_SECRET` | 对应该 endpoint 的签名 secret；模板留空 |
| `OWNER_EMAIL` | 操作员配置已确认 owner 的真实 Google 邮箱；模板留空、运行时必填，无客户端参数或默认 owner。任务中的 owner 标识为 ngtzewei96@gmail.com |
| `EMAIL_HASH_PEPPER` | 至少 32 字符、不可泄露的随机服务端值；同时用于域分离的固定 seed HMAC。变更需要规划 allowlist 哈希迁移，并改变后续固定运行的内部 seed；旧 run 依靠已存 seed/chunks 仍可回放 |
| `APP_ORIGIN` | 实际应用唯一 HTTPS origin，无 credentials/path/query/hash；允许一个末尾 `/`，配置异常返回 setup503；用于同源 POST 精确校验和 Stripe 返回地址 |
| `STRIPE_EXPECTED_LIVEMODE` | 本次固定 `sandbox`；省略默认 sandbox，模式不符拒绝 |
| `STRIPE_TAX_REVIEWED` | 本次 `false`；不得切换 live。代码额外阻止未经显式税务审核的 live 配置，但此标志不是上线验收证明 |
| `STRIPE_PRICE_MONTHLY` / `STRIPE_PRICE_YEARLY` | 表中订阅 Price ID |
| `STRIPE_PRICE_PREPAID_MONTH` / `STRIPE_PRICE_PREPAID_YEAR` | 表中一次性 Price ID |
| `STRIPE_PORTAL_CONFIGURATION_ID` | 表中配置 ID；须先按下一节调整 |
| `SERVER_MAX_RUNS` | 默认 100000，允许 100..100000；超出请求明确拒绝，不静默截断 |
| `RUNS_PER_HOUR` | 默认及示例均为 200，允许 1..10000；每用户每小时模拟预算，单次消耗 `ceil(模拟次数 / 1000)` 个额度单位 |
| `RUN_TTL_DAYS` | 默认 7，允许 1..90；回放超过期限返回 410 |

`SERVER_MAX_RUNS` 是单次请求上限，不是每小时可用预算。单次 100000 次模拟消耗 100 个额度单位；默认 200 在同一小时内无其他模拟消耗时可支持两次此类请求。较小请求也按千次向上取整计费（例如 1001 次消耗 2 个单位）。预算不足返回 429，不截断请求；若操作员显式设为 60，即使单次上限仍为 100000，也无法接受一次 100000 次请求。额度约束用于控制计算成本，不代表实际函数耗时或负载已验收。

restricted key 所需权限：Customers 读/写（包括分页恢复）、Checkout Sessions 读/写、Prices 读、Subscriptions 读、Invoices/Invoice Payments 读、PaymentIntents 读、Charges 读、Disputes 读、Billing Portal Configurations 读及 Sessions 写。具体权限映射须在操作员已有 sandbox 验证；代码不创建退款、不取消订阅、不修改 catalog/portal 配置。不记录密钥、完整 SDK 错误或 token。

## 3. Portal 与账单策略：启用测试前必须配置

现有已接受 Portal 先前允许切价及 `create_prorations`，**本次没有远端修改权限**。操作员在已有 sandbox Dashboard 调整为：

- 禁用 `features.subscription_update.enabled`，不提供切换价格/数量。
- 必须启用 `features.subscription_cancel.enabled=true`，取消设置为 `mode=at_period_end`、`proration_behavior=none`。
- 必须启用 `features.payment_method_update.enabled=true`；必要时允许账单历史查看。

Portal route 每次读取配置，不符合即 503，绝不创建不安全的 Portal session。Checkout 不启用 promo codes、coupon、trial 或自动税；动态付款方式由 Stripe 管理，不传 `payment_method_types`。

当前 invoice policy：单条允许价格、数量 1、SGD、已完全 paid、`amount_remaining=0`，支付金额/总额/应付额均须精确匹配 1000 或 10000；仅 `subscription_create` / `subscription_cycle`，不支持试用、折扣、余额抵扣、proration 或多 PaymentIntent 拆分付款。校验新版 `invoice.parent.subscription_details.subscription`、line price/period 及 `payments.data.payment.payment_intent`，读取 fresh Subscription item 的 `current_period_end`。

合法但不支持的已付 proration/金额例外进入 `paidReviewReceipts` 和 alerts，账号隔离、webhook 返回 503 等待人工对账，**不标记为永久 ignored/unpaid，不擅自授予访问**。操作员须确定退款或单独经审核的补偿/授权政策并记录审计；本交付不提供任意金额自动授权或万能清除按钮。不能把异常付款反复重试当作对账完成。

## 4. 必须配置的 Webhook

真实后端 URL：`https://<实际应用域名>/api/stripe-webhook`；API 版本 `2026-11-18.endive`。必需事件：

- `checkout.session.completed`、`checkout.session.async_payment_succeeded`、`checkout.session.async_payment_failed`、`checkout.session.expired`
- `invoice.paid`、`invoice.payment_succeeded`、`invoice.payment_failed`
- `customer.subscription.created`、`customer.subscription.updated`、`customer.subscription.deleted`
- `charge.refunded`、`charge.dispute.created`、`radar.early_fraud_warning.created`

Webhook 验证未解析的原始流签名和 livemode；成功返回页面绝不授权。Customer ID ↔ UID 是所有事件的所有权边界，不使用 session metadata.uid 绑定账号。未知绑定/风险无收据始终 retry 503，pendingRisk 不在第五次重试后丢弃。Stripe 自动重试有限：操作员必须监控 alerts/pendingRisk，并在解决绑定后从 Dashboard 重送仍 pending 的事件。

## 5. 并发、风险、恢复和容量操作

- 首次 Customer 使用持久创建 reservation + 确定性 idempotency key；只允许一个主 Customer，禁止 alias。Stripe 成功但数据库回写丢失可分页找回。超过 23 小时仍无法确认的 Customer 创建返回 503，操作员按 reservation 对账，不能盲删锁或重建 Customer。
- UID 级 Checkout 锁冻结所有参数（包括 8 字母标识后缀/到期时间）；同方案复用 session，跨方案并发 409。到期时 fresh Stripe 检查后再重建；已完成异步付款待确认、预付收据未提交时禁止新的收费。已存在非 canceled/incomplete_expired 订阅返回 409/Portal，避免重叠订阅；预付与订阅可并存。
- 完成 Checkout 必须 `payment_status=paid`。异步 unpaid 保持 pending；`no_payment_required` 等意外状态返回409/alert，保留锁供操作员 fresh Stripe 对账，不把零付款当成成功，不盲删锁或自动重建收费。
- 每笔预付记录持久化 `purchasedAt`；退款重排从 `max(previousEnd, purchasedAt)` 开始，保留购买间隔。旧记录缺购买时间时保守保留原始 from 下界。月份与年份继续月末钳位。
- 收据、PI 风险、预付 ledger、授权、镜像和事件提交在真实 Firestore transaction 内完成。每个 invoice/session 单独去重；订阅生命周期 watermark 只作用于该 subscription，旧收据不能被 UID 时间戳吞掉。
- 所有 refund/dispute/fraud 信号都隔离账号；部分退款保留原时长并进入人工审核，完整预付退款只撤销对应时长且不重复重排。隔离保留原 subscription 参考和全部付款/风险信号，新 PI 不会自动清除隔离。
- Owner UI 的恢复只支持 **fresh Stripe Dispute=won、保留付款且未退款** 的验证策略，逐一校验账号风险并审计；订阅恢复还须 fresh 当前 invoice 完整验证。Refund、fraud、invoice-policy 例外 **不通过该按钮解除**，需要操作员明确的人工对账/补偿政策。不能直接写 `quarantined=false` 冒充已恢复付款。
- 恢复事务保留所有风险证据并最终标记原始 event。风险先于收据的原事件、同争议重放不会重新隔离；新的退款/fraud/其他争议仍阻断恢复。Fresh prepaid charge 的 fraud_details 也必须干净，不能因单笔争议 won 清除整账号其他风险。旧 subscription 的迟到 paid invoice 照记收据，但不替换当前有效的新 subscription。
- **隔离不会自动取消 Stripe 自动续费。** 操作员收到风险警告后必须查看 Stripe 账单、主动决定取消/退款；此代码不代替授权决定。Portal 符合配置时仍允许用户取消。尤其不能让隔离账号不断被续费而无人处理。
- ledger 硬上限 400，Checkout 在 399 条时提前 409 留出一条安全容量；不切片、不遗漏任何 active purchased duration。达到阈值必须先经审核归档到期/已撤销历史（保留独立付款记录和审计），再允许购买。自动归档工具不在本次范围内；Webhook 容量异常返回 503，不能标记已处理后丢时长。

## 6. Vercel/Firebase 与验收

Node 22、构建 `npm run build`、输出 `dist`；`firebase-admin` 和 `stripe` 是运行时 dependencies。`api` 只有 7 个 handler，所有 helper 在 `src/server/lib`。`npm run test:node-api` 使用 esbuild Node 平台打包并真实导入全部入口，执行 100 次模拟和确定性回放；禁止 WebP/CSS/浏览器资源模块进入 Node graph。这不是实际 Vercel 部署验收。

CSP 限定 self，保留单文件 inline JS/CSS/font，放行项目 auth iframe、Google popup 的 apis.google.com 和 Firebase identitytoolkit/securetoken/firestore 必需连接；未把 `default-src` 改为通配。操作员仍需在真实 Vercel 浏览器确认 popup/CSP、Firebase 授权域及 Web key API 限制。静态 AIME 预览没有这些后端 API，不能用于 billing setup 验收。

先审核/发布 Firestore production-mode 私有规则，保持 Google provider 和实际域名 allowlist；客户端不能修改 billing/customer/allowlist/run/payment/event，master 不绕过 UID 隔离。操作员在可信机器上发布规则和配置，不在本任务执行部署。

真实 sandbox 验收覆盖：四种 Checkout、失败/异步成功、重复/乱序 webhook、到期续费、取消后重购、Portal 更新/到期取消、refund/partial/dispute/EFW、风险先于收据、两个 UID 隔离、Owner grant/revoke/recover 和非 owner 拒绝。核对 Stripe 客户/订阅/付款与 Firestore 收据和授权，不靠成功页面或 mock 测试声称完成。

**税务提示：** 本次未启用 `automatic_tax`，尚未验证 Tax Settings、产品税码/Price tax_behavior 和当地有效 registration。跨地区销售需操作员及税务顾问确认义务，在已有 sandbox 验证 `taxability_reason`，再另行评审上线；没有有效 registration，开启 automatic tax 也可能收取 0 税。不得把本代码或 `STRIPE_TAX_REVIEWED=true` 当成税务验证。

## 7. 固定 seed 与运行记录

公开 seed 是实验标签。服务端用 HMAC-SHA256（UID + 公开 seed + `grand-line-lab/run-seed/v1`，服务端 `EMAIL_HASH_PEPPER`）派生内部32位 RNG seed；同 UID/配置/版本/secret 重复结果一致，不同 UID 不共用公开可还原的 RNG。响应 config 保留用户公开 seed，不返回内部 seed/trial chunks；CSV 与 stale 判断仍标记用户所选实验。轮换 secret/version 会改变后续运行，不影响已存 run/chunks 的回放。组合策略为嵌套数组，运行 config 以 JSON 保真持久化，兼容旧对象记录。

预付 ledger 保存购买时间下界 `purchasedAt`，退款重排起点为 `max(previousEnd, purchasedAt)`，不会把三月购买塞进一月到期后的空档；旧记录无下界时保守保留原始 from。Won-dispute 恢复会保留完整风险信号并最终标记原风险事件，重复重放不再次撤销访问；fresh charge fraud 标记及其他 PI 风险仍阻断恢复。

完成 Checkout 只把 `payment_status=paid` 当已付款；`unpaid` 继续异步等待；`no_payment_required` 是目录之外的异常，返回409、写alert且保留锁，由操作员核对对象后按审计流程恢复，禁止盲删锁再收费。审核账号 UI 暂停全部购买、提示联系 owner，但配置安全的 Portal 仍可用于到期取消/付款更新；UI 不是服务端授权来源。

## 8. 账户显示验收

固定价格的浏览器展示与服务端 amount/currency 验证共用 `src/billing-plans.ts`，该文件不含环境变量、SDK、服务端秘密或模拟引擎。审核账号应看到联系 owner 的提示，全部订阅/预付购买入口禁用，仍可访问符合安全策略的账单管理。浏览器显示不授予权限，所有付费 API 独立验证。

账户 A 切换到 B 后，已保留的 A refresh 回调应在调用前就无效；A 的迟到成功或失败也不能改变 B 的访问状态。切回 A 也属于新的 generation。JSON 路由用中文/emoji 分散到逐 byte chunk 验证审计 note 完整保留；APP_ORIGIN 错误配置应 setup503，而不是用户403。
