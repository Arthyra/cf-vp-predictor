# 自有域名部署

1. 保持 Streamlit Community Cloud 的入口为 app.py，部署时包含 web/storage.js。应用需公开可访问。如果更换 Streamlit 地址，同步修改 web/index.html 中的直达链接，iframe 和消息来源校验共用该地址。
2. Cloudflare Pages 项目 cfvp 使用 Direct Upload。修改 web 时，将 web 内的 index.html 和 storage.js 直接放在 ZIP 根目录，在项目中创建生产部署并上传。推送 GitHub 不会自动更新 Pages。正式入口为 https://cfvp.arthyra.cn 。
3. 默认可信来源为 https://cfvp.arthyra.cn，无需设置 Secrets。如需更改，可在 Streamlit Secrets 顶层设置 VP_PARENT_ORIGIN 并重启应用。示例

       VP_PARENT_ORIGIN = "https://cfvp.arthyra.cn"

4. Pages 默认地址仅用于检查静态文件。请在正式入口测试存储，避免为预览切换生产环境的可信来源。每次只信任一个来源。不同域名的数据相互独立。
5. 在新入口输入 Handle，运行预测，勾选一条 Unrated VP。刷新后检查 Handle，再次运行预测检查标记。切换账号后检查隔离，取消标记后再次刷新确认。遇到存储提示时检查来源配置和浏览器权限。

浏览器在入口域名下保存 cf-vp-predictor:v1。清理网站数据会删除设置。直接访问 Streamlit 时使用原站自己的存储。旧版数据不迁移。回滚时可将入口临时 302 跳转到原站，保留新域名的数据。

本地验证可运行 python -m unittest test_unrated_storage test_app_startup 和 node --test test_storage.cjs。生产运行不依赖 Node。

正式入口直接嵌入 Streamlit 当前的 /~/+/?embed=true 渲染路径，以避免中间页面拦截通信。此路径由平台管理。若平台变更路径或应用休眠后无法打开，请先通过 Open directly 唤醒原站，再核对嵌入地址并刷新入口。
