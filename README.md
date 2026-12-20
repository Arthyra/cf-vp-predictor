# Codeforces VP Rating Simulator

**简体中文** · [English](README_EN.md)

[在线体验](https://cfvp.arthyra.cn/)

![Codeforces VP Rating 模拟器预览，展示 Rating 走势图、VP 管理器和单场预测详情](assets/cf-vp-predictor-banner.png)

一个基于 **React + TypeScript** 的 Codeforces Rating 模拟工具：读取用户的正式比赛记录和虚拟参赛（VP）提交，重建 VP 成绩，并估算将这些 VP 计入 Rated 历史之后的 Rating 走势。

> [!IMPORTANT]
> **本项目不是 Codeforces 官方 Rating 计算器。** VP 排名和 Rating 变化均为估算结果；历史比赛的特殊规则、Hack、Rated 资格及 API 数据缺失都可能导致偏差。

## 功能

- **自动整理历史比赛**：读取 `user.rating` 与 `user.status`，优先按正式比赛和 VP 各自的**开始时间**排序，而非使用较晚的 Rating 更新时间。
- **可交互的 VP 管理**：表格按每次 VP 会话展示比赛、日期、估计排名、预估内部 Delta、AC 数及 Codeforces 链接。勾选某行的 `Unrated` 即可重新计算，无需重新下载数据。同一比赛的多次 VP 可以单独管理。
- **单场预测详情**：查看 VP 的估计排名、得分、解出题目、ICPC 罚时（如适用），以及预测 Delta 使用的最多五名真实参考选手：Handle、主页、赛前 Rating、排名、实际 Delta 与调整后 Delta。
- **对比两种模拟路径**：同时绘制“仅正式比赛”和“正式比赛 + VP”的模拟曲线，并可叠加官方实际 Rating。两种模拟最终值之差显示为 **VP 模拟贡献**；另外显示模型相对于官方 Rating 的偏差，避免将估算误差误称为 VP 收益。
- **自动应用新人显示规则**：适用新版规则的账号使用内部起始 Rating 1400、初始显示分 0；前六场有效 Rated 比赛依次使用 500、350、250、150、100、50 的显示分补偿。无需手动勾选新账号选项。旧账号与规则过渡期采用近似处理。
- **浏览器保存使用偏好**：最近使用的 Handle 和每次 VP 的 Unrated 设置分别存储在当前浏览器的 `localStorage`；切换 Handle 不会混淆不同账号的设置。清除网站数据后可能丢失。

**注意：** 可在 VP 管理区逐场设置 Unrated，勾选后直接重新模拟。宽屏显示表格，窄屏自动显示卡片。Unrated 状态仅保存在当前浏览器，不会跨设备同步；未排除的 VP 不代表一定符合官方 Rated 资格。

## 预测方法

1. 从 `user.rating` 取得正式 Rated 比赛历史；从 `user.status` 识别 VP 提交。
2. 优先使用 `author.startTimeSeconds` 区分同一比赛的不同 VP，会话内按比赛时长过滤有效提交，并利用 `contest.standings` 估计名次。主要支持 CF 和 ICPC 计分；未支持的模式不会冒充 CF 计分。
3. 通过 `contest.ratingChanges` 获取同场真实选手的赛前 Rating、名次和实际 Delta，使用近邻成本
   `cost = 0.8 × |R_i − R| + 1.5 × |rank_i − rank|`
   选取最多五名参考选手；当至少有三名参考选手时，去掉调整后 Delta 的最大、最小值，再对其余值取均值。
4. 按比赛开始时间顺序模拟两条 Rating 路径。**VP 模拟贡献 = 含 VP 模拟末尾 Rating − 仅正式比赛模拟末尾 Rating**。它是两种模型情景的差值，**不是** Codeforces 官方会授予的分数。
5. 如果比赛开始时间、榜单或 Rating 变化记录不可用，页面会提供警告。部分缺失数据可能使结果不完整。

**真实回测：** 已在 10 场比赛、250 位官方 Rated 选手上进行留一法验证，MAE 16.57 Rating、P90 绝对误差 51、平均有符号误差 +0.08。详细方法和逐场结果见 [回测报告](BACKTEST.md)；可运行 `python backtest.py` 复现。这些指标只覆盖**单场真实参赛 Delta**，不能直接等同于 VP 连续模拟的误差。五邻居算法和参数尚未更换。

## 本地运行与缓存

使用 Node.js 24，依次运行 `npm ci`、`npm test` 和 `npm run build`。用 `wrangler pages dev dist` 启动包含 API 代理的本地站点。详见[部署说明](DEPLOY.md)。

浏览器在 Web Worker 中重建比赛和模拟分数。单次分析未命中缓存的请求间隔至少 2.1 秒。个人数据优先直连 Codeforces，公共比赛优先使用 Cloudflare 只读代理，失败时重试。浏览器 Cache Storage 对用户 Rating 和虚拟提交复用 5 分钟，对比赛列表复用 1 天，对榜单和分数变化复用 30 天。清除账号缓存不影响 Unrated 标记。

Python 代码保留为对照实现。可用 `python -m pip install -r requirements.txt` 和 `streamlit run app.py` 启动原版。另见[回测结果](BACKTEST.md)。

## 致谢与来源

本项目 Fork 自 [vividStareium/cf-vp-predictor](https://github.com/vividStareium/cf-vp-predictor)。保留其基于同场参考选手估算 Rating Delta 的核心思路，在此基础上改进了数据处理、交互管理和预测结果解释。
