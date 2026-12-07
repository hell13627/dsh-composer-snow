# DSH Composer Snow

[中文](#中文) | [English](#english)

![DSH Composer Snow](assets/screenshot-1.png)

## 中文

为 DeepSeek Harness 的对话输入框添加一套受 Google Antigravity 季节特效启发的飘雪与结霜效果。

### 功能

- 雪花落在输入框上沿，逐渐堆积成雪堤
- 雪花碰撞雪堤后会让雪堤增厚
- 输入和清空文字时会溅起雪雾
- 输入框右上与左下逐渐结霜
- 暗色主题下使用反重力风格的背景与输入框层次
- 自动适配明暗主题、窗口尺寸与系统“减少动态效果”设置
- 离屏或页面隐藏时暂停动画

### 安装

在 DSH 的插件页面选择 **添加插件**，输入：

```text
https://github.com/hell13627/dsh-composer-snow
```

如果本机已配置 DSH CLI，也可以运行：

```sh
dsh plugin add https://github.com/hell13627/dsh-composer-snow
```

### 兼容性

- DeepSeek Harness `>=0.2.2-rc.1 <0.3.0`
- Web 客户端

### 季节窗口

与参考效果一致，插件在 **2026 年 12 月** 和 **2027 年 1 月 1 日** 启用。其他日期不会显示飘雪。

### 开关

在 **插件 → 输入框飘雪** 中启用或禁用。输入框上方没有常驻按钮。

### 开发

`client.js` 由 `client.template.js` 与 `snow-engine.js` 生成：

```sh
node build-client.mjs
node --check client.js
node --check snow-engine.js
```

### 说明

本项目是独立实现，视觉行为受 Google Antigravity 的季节输入框特效启发，与 Google 无隶属关系，也不使用其代码或素材。

## English

Adds an Antigravity-inspired seasonal snowdrift, typing snow puffs, and frost effect to the DeepSeek Harness conversation composer.

### Features

- Snow accumulates on a drift above the composer
- Colliding flakes gradually thicken the drift
- Typing and clearing the input kick up snow puffs
- Frost grows in the upper-right and lower-left corners
- Dark-theme colors follow Antigravity's near-black visual hierarchy
- Adapts to light/dark themes, resizing, and reduced-motion preferences
- Pauses when offscreen or when the page is hidden

### Install

In the DSH **Plugins** page, choose **Add plugin** and enter:

```text
https://github.com/hell13627/dsh-composer-snow
```

Or, when the DSH CLI is available:

```sh
dsh plugin add https://github.com/hell13627/dsh-composer-snow
```

### Compatibility

- DeepSeek Harness `>=0.2.2-rc.1 <0.3.0`
- Web client

### Seasonal window

The effect is active during **December 2026** and on **January 1, 2027**, matching the reference behavior.

### Toggle

Enable or disable it from **Plugins → Composer snow**. There is no persistent button above the input.

### Development

`client.js` is generated from `client.template.js` and `snow-engine.js`:

```sh
node build-client.mjs
node --check client.js
node --check snow-engine.js
```

### Note

This is an independent implementation inspired by the seasonal composer effect in Google Antigravity. It is not affiliated with Google and does not include Google's code or assets.

## License

MIT © 2026 hell13627
