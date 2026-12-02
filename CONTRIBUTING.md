# Contributing to overkill

欢迎贡献题目、做法和开源项目。请说明业务要求、可复现的场景和选型证据。

## 加一道题

1. 编辑 [puzzles.v2.json](app/data/puzzles.v2.json)。写唯一 ID、业务事实、输入和回执示例、峰值请求量、P95 上限、单次预算及资料更新频率。普通题面描述业务事实，教学题可以说出做法名称。进阶题填写 `previous` 和 `change`。
2. 写 5～8 个验收样例。流量占比 `share` 合计为 100。用 `requires`、`forbids` 和 `before` 表达能力和先后要求。需要分流时，用 `routeFields` 定义可用字段，让未匹配或缺失的值走兜底。
3. 列出 `candidates` 和 `priorities`。候选做法要有明确的容量。做法的公开费用、延迟或服务数没有依据时，填写题内假设。方案最多 5 步，同层最多 3 路，分组最多嵌套 2 层。
4. 为 `examples` 增加可通过但过度设计的 `overdesign` 和会因为缺项失败的 `missing`。减法题还要有待玩家精简的 `starter`。在 `en` 翻译题名、行业、变化、事实、示例、更新频率和假设，在每个样例添加 `labelEn`。条件字段和值的显示译名放在 [i18n.ts](app/src/i18n.ts)，评分继续使用原始键和值。
5. 按 [求解回归](app/src/core/v2.test.ts) 的方式给出独立推导的预期最小成本。构建后查看 `app/dist/puzzle-solutions-v2.json`，人工核对最优解和只差一步的落选方案。发现评分与业务目标不一致时，修正题面、样例或候选数据。

## 加一个项目或一种做法

- 在 [projects.v2.json](app/data/projects.v2.json) 添加唯一 ID、公开仓库、许可证及来源、发布版本、星数和证据核验日期。未核实的字段可留 `null`，资料仍待核时用 `verified: false`。
- 在 [approaches.v2.json](app/data/approaches.v2.json) 现有做法的 `projectIds` 引用项目。只有项目差异会改变一道题的表现时，才在该题候选中填 `projectId`。
- 新做法应归入六类之一，描述它实际做什么、什么时候会吃亏，并在 `en` 中提供名称和两条说明。公开分档使用可复查的依据和日期，无依据时使用未测格式。分档说明若有新增，也在 [i18n.ts](app/src/i18n.ts) 补英文。

## 本地验证

```sh
cd app
npm ci
npm test
npm run build
```

界面改动请用桌面和窄屏实际搭建并交卷，检查中英文、分支落点和判卷解释。题目和项目改动都要跑求解回归。

## 雷达和 Pages

在仓库根目录运行：

```sh
node scripts/radar.mjs --dry-run
node scripts/radar.mjs --dry-run --releases-only
```

完整扫描可通过 `GH_TOKEN` 或 `GITHUB_TOKEN` 提供公共仓库查询凭据，以满足 GitHub API 限额。dry-run 读取 GitHub 和本地数据，打印变更预览。`--releases-only` 跳过新项目发现。

Actions 每四天检查一次项目的发布、许可证、星数和仓库归档状态，每周一还扫描新候选。特殊许可证、非 GitHub 发布源和不同子项目的版本保留人工核验。候选先进入待审清单。发生变化时，工作流先对更新后的数据跑 `npm test` 和 `npm run build`，两项通过后才提交并创建或更新 PR。

仓库设置须允许 GitHub Actions 创建拉取请求。Pages 在 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions** 后，由默认分支构建部署。
