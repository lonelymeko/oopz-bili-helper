# OOPZ B站放映室助手 (`oopz-bili-helper`)

一键解析并复制 B 站视频**直链、视频信息与弹幕包**（`OOPZ_BILI_V1`）的 Tampermonkey / Violentmonkey 油猴脚本，配合 [OOPZ 放映室](https://oopz.lonelymeko.top/)（开源仓库：[lonelymeko/Xi_Oopz](https://github.com/lonelymeko/Xi_Oopz)）实现多端同步观影与同步弹幕展示。

## 功能特性

- **一键复制 OOPZ 放映包**：同时打包视频直链、BV/CID/分P、标题、UP主、封面、时长、清晰度与弹幕列表。
- **视频页悬浮控制条**：播放页右下角提供主按钮与展开菜单（支持单独复制直链 / 视频信息 JSON / 弹幕 JSON / 一键打开 OOPZ 放映室）。
- **视频卡片快捷按钮**：在 B 站首页、搜索页、动态页、空间页悬停视频卡片时，左上角弹出 `OOPZ` 按钮，无需点开视频即可复制。
- **UPOS 镜像节点优选**：默认优先选择 `upos-*.bilivideo.com` / `upos-*.akamaized.net` 节点，降低 `mcdn` IP 绑定导致他人或服务器代理播放失败的概率。
- **弹幕均匀采样**：调用 `comment.bilibili.com/{cid}.xml`（备选 `x/v1/dm/list.so`），超 6000 条时按时间轴均匀采样，兼顾剪贴板体积与全片弹幕密度。
- **SPA 路由兼容**：自动适配 B 站无刷新切换视频。

## 安装

先在浏览器安装 [Tampermonkey（篡改猴）](https://www.tampermonkey.net/) 或 [Violentmonkey（暴力猴）](https://violentmonkey.github.io/)，然后任选一个地址点击即可一键安装：

- **GitHub Raw（支持自动更新）**：
  https://raw.githubusercontent.com/lonelymeko/oopz-bili-helper/main/oopz-bili-helper.user.js
- **OOPZ 站点镜像**：
  https://oopz.lonelymeko.top/oopz-bili-helper.user.js

## 使用方法

1. 在 B 站视频播放页点击右下角 **`一键复制 OOPZ 放映包`**（或在列表页悬停视频卡片点击左上角 **`OOPZ`**）。
2. 打开 [OOPZ](https://oopz.lonelymeko.top/) 并双击进入放映室频道。
3. 在放映室输入框中直接 `Ctrl/⌘ + V` 粘贴，或点击 **`粘贴B站包`** 按钮。
4. 页面自动识别视频信息与弹幕数量，点击 **`替换并播放`** 或 **`添加到播放列表`**，房间内所有观众即可同步观看视频并看到同步弹幕。

## 扩展菜单设置

点击浏览器 Tampermonkey 图标 → 本脚本菜单，可配置：

- **一键复制当前视频 OOPZ 放映包**
- **设置 OOPZ 网站地址**（默认 `https://oopz.lonelymeko.top/`，可改为自建域名）
- **切换画质偏好**（`1080P` / `720P`）
- **切换 UPOS 镜像优选**（开 / 关）

## 剪贴板协议 (`OOPZ_BILI_V1`)

脚本输出的文本格式如下：

```text
OOPZ_BILI_V1:{"v":1,"source":"bilibili","bvid":"BV...","cid":123456,"p":1,"title":"...","partTitle":"...","author":"...","cover":"https://...","duration":180,"quality":80,"qualityLabel":"1080P","url":"https://upos-...","backupUrls":[],"danmakuCount":256,"danmaku":[[12.5,1,16777215,25,"弹幕文本"]]}
```

其中 `danmaku` 每项为紧凑五元组：`[时间秒, 模式(1-3滚动/4底/5顶), 十进制RGB颜色, 字号, 文本]`。

## 致谢

- 解析交互思路参考了 [mmyo456/BiliAnalysis](https://github.com/mmyo456/BiliAnalysis)。
- 本项目为独立重写实现，仅使用用户浏览器本地会话请求 B 站官方公开接口，不包含任何第三方解析接口。

## 协议

[MIT License](./LICENSE)
