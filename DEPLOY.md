# 自有域名部署

1. 保持 Streamlit Community Cloud 的入口为 app.py，部署时包含 web/storage.js。应用需公开可访问。如果更换 Streamlit 地址，同步修改 web/index.html 中的直达链接，iframe 和消息来源校验共用该地址。
2. 在 Cloudflare Pages 连接同一仓库，构建命令留空，输出目录填 web。绑定自有域名并启用 HTTPS。
3. 默认可信来源为 https://cfvp.arthyra.cn，无需设置 Secrets。如需更改，可在 Streamlit Secrets 顶层设置 VP_PARENT_ORIGIN 并重启应用。示例

       VP_PARENT_ORIGIN = "https://cfvp.arthyra.cn"

4. 先用 Pages 预览域名测试时，将上面的值设为预览来源。切换正式域名后重新验证。每次只信任一个来源。不同域名的数据相互独立。
5. 在新入口输入 Handle，运行预测，勾选一条 Unrated VP。刷新后检查 Handle，再次运行预测检查标记。切换账号后检查隔离，取消标记后再次刷新确认。遇到存储提示时检查来源配置和浏览器权限。

浏览器在入口域名下保存 cf-vp-predictor:v1。清理网站数据会删除设置。直接访问 Streamlit 时使用原站自己的存储。旧版数据不迁移。回滚时可将入口临时 302 跳转到原站，保留新域名的数据。

本地验证可运行 python -m unittest test_unrated_storage test_app_startup 和 node --test test_storage.cjs。生产运行不依赖 Node。
