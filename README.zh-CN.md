# token-launch-radar

**哪些还没发币的 DeFi 协议，如果今天发币会最值钱？发币之前你又该做些什么？**

token-launch-radar 从 [DefiLlama 免费 API](https://api.llama.fi/protocols)
拉取全部协议数据，找出**尚未记录代币**、且不是已交易代币的包装/质押/跨链
衍生产品的协议，按**隐含发币价值**排名，并生成一个静态 dashboard，
每个协议附一份具体的交互（farm）计划。榜单由 GitHub Actions 每天自动刷新。

**在线 dashboard：** https://xunruixin.github.io/token-launch-radar/
*（仓库开启 GitHub Pages 后生效）*

[English README](README.md)

## 价值怎么算

所有数字都来自 DefiLlama 自身数据，不对任何协议名做特殊处理，也没有手工维护的名单：

```
隐含价值 = TVL × 同类倍数 × 动量 × 资历 × 链覆盖
```

- **同类倍数** — 同一类别中已发币协议的市值/TVL 中位数；类别内样本少时
  向全局中位数收缩。它代表市场愿意为这类协议的每 1 美元 TVL 付多少钱。
- **动量** — 7 日 TVL 变化，钳制在 −50%..+100%，权重 0.6。
- **资历** — 新协议 0.70，运行满 3 年仍未发币升至 1.00（上市时间未知按 0.85）。
- **链覆盖** — 每多一条链 +3%，最多计 5 条。

排名只看隐含价值；另有一个 0–100 的发币就绪度分数仅用于展示分层。
已发币协议单独列在 dashboard 的对照组里，绝不混入榜单。

### 过滤与数据处理

- 只有 DefiLlama 同时没有记录 `gecko_id`、市值和代币符号时，才算未发币
  （DefiLlama 的 `"-"` 占位符视为无符号）。
- 包装/质押/跨链产品、流动性质押与再质押产品、CEX 条目、版本化部署
  （如 `Acme V3`）都会被排除——它们是已交易代币的衍生产品，不是独立的发币候选。
- 子部署（带 `parentProtocol`）会被剔除，避免与父协议重复计算 TVL。
- 只有 TVL 高于门槛（默认 100 万美元，`--min-tvl` 可调）的协议能上榜，
  榜单保留隐含价值前 300 名（`--limit` 可调）。
- 缺失字段绝不编造：没有 7 日变化就用中性动量，没有上市日期就用未知资历系数；
  若完全没有已发币对照样本，同类倍数回退为 1.0。

## 快速开始

需要 Node.js 22.18+，零依赖，无需安装任何包。

```sh
git clone https://github.com/xunruixin/token-launch-radar.git
cd token-launch-radar

# 实时模式：拉取 DefiLlama 数据，把站点生成到 out/
npm start
# 然后用浏览器打开 out/index.html

# 离线模式：对快照文件打分（可复现，不联网）
node main.ts --input test/fixtures/snapshot.json --output out

# 只生成数据文件（每日 CI 刷新提交的就是这个）
node main.ts --data-only --output data

# 用仓库里已提交的数据组装站点（GitHub Pages 部署的就是这个）
node main.ts --from-data data --output site
```

可选参数：`--output <目录>`、`--min-tvl <美元>`、`--limit <数量>`（0 = 全部）。
如果 DefiLlama API 连不上，实时模式会明确报错并提示改用离线 `--input` 模式，
绝不悄悄拿旧数据冒充。

### 快照格式

`--input` 接受一个带 `protocols` 数组的 JSON 文件。每个协议包含：
`slug`、`name`、`category`、`chains`、`tvl_usd`、`change_7d`、`mcap_usd`、
`listed_at`（`YYYY-MM-DD`）、`gecko_id`、`symbol`，未知字段可为 null。
顶层可选字段：`as_of`、`source`、`floor_usd`、`watchlist`（要在榜单上标记的 slug）。
示例见 [`test/fixtures/snapshot.json`](test/fixtures/snapshot.json)。

## 开发

```sh
npm test   # 模型与 DefiLlama 字段映射的单元测试
```

目录结构：

- `main.ts` — 入口程序（实时 / 快照 / 只生成数据 / 组装站点四种模式）
- `lib/model.ts` — 估值模型、过滤规则、交互计划、榜单校验
- `lib/defillama.ts` — 实时 API 客户端与字段映射
- `dashboard/` — 静态页面（榜单、详情、筛选）
- `data/` — 已发布的榜单（`board.json`、`data.js`），由
  [`.github/workflows/refresh.yml`](.github/workflows/refresh.yml) 每日刷新
- `test/` — 单元测试与样本快照

欢迎贡献，见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 数据来源与免责声明

全部协议数据来自 [DefiLlama](https://defillama.com) 公开 API。
“未记录代币”只是对 DefiLlama 记录的描述，不证明代币不存在；隐含价值是本项目
的模型估算，不是发币预测，也**不构成投资建议**。交互计划描述的是通用使用
方式及大致成本；投入资金前请自行核实协议的官方渠道。

## 许可证

[MIT](LICENSE) © 2026 xunruixin
