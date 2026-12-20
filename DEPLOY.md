# cfvp.arthyra.cn 部署

Cloudflare Pages 项目 cfvp 使用 Direct Upload，生产分支为 main。GitHub 推送不会自动更新 Pages。新版使用 React、TypeScript、浏览器 Web Worker 和 Pages 高级模式 Worker。生产运行无需 Streamlit。

## 发布

在仓库根目录使用 Node.js 24 和已登录的 Wrangler。先完成验证，再使用同一份 dist 发布。不要用仪表板直接上传 ZIP，须同时部署 _worker.js 与 _routes.json。

~~~sh
npm ci
npm test
npm run build
wrangler pages deploy dist --project-name cfvp --branch migration
# 检查预览地址后发布
wrangler pages deploy dist --project-name cfvp --branch main
~~~

预览时检查真实账号、进度、取消、图表、Unrated 切换及刷新恢复。生产入口为 https://cfvp.arthyra.cn 。浏览器沿用 cf-vp-predictor:v1，预览域名不共享生产数据。上次完整结果保存在同一浏览器的 cf-vp-predictor:last-result:v1。回访时先恢复结果，再重新获取个人数据，失败时保留快照。清除对应账号缓存也会移除快照，但保留 Unrated 选择。发布后确认 /v2 和 /v2/ 均以 301 指向 /。

仅 /api/* 触发 Cloudflare Worker。代理限定五个公开只读接口，个人记录不做边缘缓存。浏览器按账号清理个人缓存，历史比赛缓存按比赛编号共享。首次加载长历史需要逐场获取数据，遇到缺失需重试或确认对应 VP 为 Unrated。

## 回滚

在 Cloudflare Pages 的 cfvp 项目 Deployments 中选择上一份正常生产部署并执行 Rollback。迁移前版本 ID 为 e41e1bb0-4250-410b-a1ed-7a51587cbb60。无需改动域名或 DNS。旧页面依赖 https://ashrise-cf-vp-predictor.streamlit.app/ ，可能需要手动唤醒。web/ 目录仅供旧版使用，vp_settings.py 仍读取 web/storage.js。
