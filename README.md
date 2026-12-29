# 桂林十八中 3D 校园

[进入校园](https://glsbz.org/) · 在线漫游桂林市第十八中学横塘校区的三维校园。

[![网页版校园鸟瞰](.github/campus.webp)](https://glsbz.org/)

在浏览器里步行或飞行，切换第一、第三人称，与其他玩家实时交流、涂鸦、张贴海报和拍照。电脑和手机均可使用。

## 本地运行

使用 Node.js 24 或更新版本，在仓库根目录执行

```sh
npm ci
npm run dev
```

打开 [127.0.0.1:8790](http://127.0.0.1:8790/)。首次启动会自动生成本地密钥、构建前端并启动 Wrangler，无需 Cloudflare 账号。

本地站长可在注册后访问 `/admin/#claim=本地凭据`，将“本地凭据”替换为 `.local/owner-code` 的文件内容。账号、涂鸦、聊天和反馈使用本地数据库。

## 操作

| 功能 | 电脑 | 手机 |
|---|---|---|
| 移动与环顾 | WASD 和鼠标 | 左侧摇杆与滑动 |
| 疾跑 | 双击并按住 W | 摇杆推到底 |
| 跳跃与飞行 | 单击或双击空格 | 单击或双击上箭头 |
| 切换视角 | V 或 F5 | 视角 |
| 地图、拍照、涂鸦、公屏 | M、P、G、T | 底部工具栏 |

## 代码

- [src](src) · Three.js 渲染、场景解码、角色控制、涂鸦与管理界面。
- [assets](assets) · 网页加载的场景分块、校徽和封面。
- [server](server) · Cloudflare Workers、Durable Objects、SQLite 和 WebSocket。
- [tests](tests) · `npm test` 运行单元测试，`npm run test:service` 在一次性本地环境中测试后端。

## 许可

© 2026 bill1895。代码及配套文档采用 [MIT](LICENSE)。场景数据、贴图、校徽和预览图的权利范围见[授权与署名](NOTICE.md)。
