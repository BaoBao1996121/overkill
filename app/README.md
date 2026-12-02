# overkill 应用

使用 Node.js 22.13 或更新版本和 npm。

```sh
npm ci
npm run dev
npm test
npm run build
```

打开终端显示的地址。想试英文，在页面右上角选择 **English**。同一道题的草稿保存在浏览器本地，可用分享链接还原流程。

- `data/*.v2.json` 存放做法、项目和题目。[贡献指南](../CONTRIBUTING.md) 说明字段和核验步骤。
- `src/core/v2Score.ts` 评分并检查删去一个部分会影响哪些样例。`src/core/v2Solve.ts` 在构建时搜索题内允许的方案，复用交卷的评分函数。
- `seq` 按顺序运行，`all` 等每一路完成，`route` 按输入字段走一路，未匹配时走兜底。记忆绑定在指定步骤开始前读、结束后写。
- `dist/puzzle-solutions-v2.json` 记录每题的完成状态、并列最优解、单步落选方案和搜索统计。

界面使用 Press Start 2P 拉丁字符子集，许可证见 [public/press-start-2p-OFL.txt](public/press-start-2p-OFL.txt)。
