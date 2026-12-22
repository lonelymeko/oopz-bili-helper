# OOPZ B站放映室助手 (`oopz-bili-helper`)

一键解析并复制 B 站**视频或直播**直链、房间信息与弹幕包（`OOPZ_BILI_V1`）的 Tampermonkey / Violentmonkey 油猴脚本，配合 [OOPZ 放映室](https://oopz.lonelymeko.top/)（开源仓库：[lonelymeko/Xi_Oopz](https://github.com/lonelymeko/Xi_Oopz)）实现多端同步观影、同步看直播与同步弹幕展示。

## 功能特性

- **点播视频**：一键打包直链、BV/CID/分P、标题、UP主、封面、时长、清晰度与弹幕列表（超 6000 条按时间轴均匀采样）。
- **B站直播（v1.1.0 新增）**：在 `live.bilibili.com/<房间号>` 页面一键复制直播包（优先 `http_hls` `.m3u8` + `avc`，兼容 Vidstack / `hls.js` 播放），并携带当前直播间的**只读**实时弹幕流 token（绝不读取或上传 `SESSDATA`），供 OOPZ 后端维护单连接并向房间内观众轮询分发实时弹幕。
- **视频/直播卡片快捷按钮**：在 B 站首页、搜索页、动态页、空间页悬停卡片时左上角弹出快捷按钮。
- **UPOS 镜像节点优选**：默认优先选择 `upos-*.bilivideo.com` / `upos-*.akamaized.net` 节点，降低 `mcdn` IP 绑定概率。
- **SPA 路由兼容**：自动适配 B 站无刷新切换页面。

## 安装

先在浏览器安装 [Tampermonkey（篡改猴）](https://www.tampermonkey.net/) 或 [Violentmonkey（暴力猴）](https://violentmonkey.github.io/)，然后点击任一地址一键安装：

- **GitHub Raw（支持自动更新）**：
  https://raw.githubusercontent.com/lonelymeko/oopz-bili-helper/main/oopz-bili-helper.user.js
- **OOPZ 站点镜像**：
  https://oopz.lonelymeko.top/oopz-bili-helper.user.js

## 使用方法

1. 在 B 站视频页点击右下角 **`一键复制 OOPZ 放映包`**，或在直播间点击 **`一键复制 OOPZ 直播包`**。
2. 打开 [OOPZ](https://oopz.lonelymeko.top/) 并双击进入放映室频道。
3. 在放映室输入框直接 `Ctrl/⌘ + V` 粘贴，或点击 **`粘贴B站包`** 按钮。
4. 点击 **`替换并播放`** 或 **`添加到播放列表`**，房间内所有观众即可同步观看画面并接收弹幕。

## 扩展菜单设置

点击浏览器 Tampermonkey 图标 → 本脚本菜单，可配置：

- **一键复制当前视频/直播 OOPZ 包**
- **设置 OOPZ 网站地址**（默认 `https://oopz.lonelymeko.top/`）
- **切换画质偏好**（`1080P` / `720P`）
- **切换 UPOS 镜像优选**（开 / 关）

## 剪贴板协议 (`OOPZ_BILI_V1`)

- 点播包：`source: "bilibili"`，含 `bvid`、`cid`、`p`、`title`、`author`、`url`、`danmaku`（紧凑五元组 `[秒, 模式, 十进制RGB, 字号, 文本]`）。
- 直播包：`source: "bilibili-live"`、`isLive: true`，含 `roomId`、`title`、`author`、`url`（HLS `.m3u8`）、`danmuAuth`（`{ token, host, port, buvid, uid }`，仅限该直播间只读弹幕流）。

## 致谢

- 解析交互思路参考了 [mmyo456/BiliAnalysis](https://github.com/mmyo456/BiliAnalysis)。
- 本项目为独立重写实现，仅使用用户浏览器本地会话请求 B 站官方接口，不包含任何第三方解析接口。

## 协议

[MIT License](./LICENSE)
