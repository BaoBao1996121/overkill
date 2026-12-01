# Contributing to overkill

欢迎贡献组件、关卡和可复现的问题。讨论架构时，请说明业务要求、证据和增加组件的具体收益。

## 组件

- 编辑 `app/data/catalog.json`。沿用版本化、唯一的 `id`，填写 `category`、`placements`、`capabilities`、`triggers`、复杂度和正反使用场景。
- 在 `evidence` 中给出官方资料、核验日期和能用来支持能力的证据。已知仓库、许可证、发布及星数填对应字段，待核时用 `null`。能力尚未证实时，将 `verified` 标为 `false`。
- 互补和冲突关系引用已存在的组件 ID。为中文组件名或关卡标题在 `app/src/i18n.ts` 补英文，并翻译公开关卡的业务事实与约束。
- 雷达提出的仓库属于待审候选。收录前按上述规则独立查证。仓库热度和 release 数据可辅助调研，组件证据仍需人工检视。

## 关卡

- 在 `app/data/levels.json` 添加本体包、带权重和来源的规则及复杂度上限。只有业务要求能证明需要某种拓扑时，才添加结构检查。
- 为 `plans` 写至少两套可通过的骨架，并提供 `excess` 和 `bypass`。用现有 [关卡测试](app/src/core/levels.test.ts) 校验满分、复杂度排序和约束冲突。
- 如有必要，给出业务要求发生什么变化时才值得加组件的解释。

## 验证

```sh
cd app
npm ci
npm test
npm run build
```

UI 改动请在桌面和窄屏试放积木，并提供截图或短录屏。提交前请确认分享卡和示例资料可公开。

## 雷达与 Pages

在仓库根目录运行 `node scripts/radar.mjs --dry-run` 即可查询并预览报告。完整扫描建议通过环境变量 `GH_TOKEN` 提供有公共仓库只读权限的凭据，以满足 GitHub API 限额。添加 `--releases-only` 可跳过本周候选搜索。dry-run 只读本地文件和 GitHub 数据。

仓库启用 Actions 后，雷达按 UTC 每四天核验组件元数据，每周一搜索新候选并补做一轮核验。只在有数据变化时创建或更新机器人分支上的 PR。仓库设置须允许 GitHub Actions 创建拉取请求。Pages 在 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions** 后，由默认分支构建部署。
