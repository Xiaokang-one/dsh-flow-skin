# 流光皮肤 · dsh-flow-skin

给 DeepSeek Harness 换一套冷调的外观：深色玻璃面板，和一层缓慢流动的蓝色光影。

[![npm version](https://img.shields.io/npm/v/dsh-flow-skin)](https://www.npmjs.com/package/dsh-flow-skin)
[![License](https://img.shields.io/npm/l/dsh-flow-skin)](./LICENSE)

![DSH 主界面上套用流光皮肤：半透明玻璃面板，背后一层缓慢流动的蓝色光影](docs/images/preview.webp)

## 这是什么？

`dsh-flow-skin` 是一个给 DeepSeek Harness 使用的第三方皮肤插件，视觉参考了 DeepSeek 官网的冷调蓝色风格。

安装后，DSH 的「设置 → 通用 → 外观」里会多出一项 **「流光」**。选中它，界面就会切换成深色玻璃质感：面板变得半透明，底层的蓝色光影会缓慢流动。

它只改变界面外观，不会改动聊天功能、模型或工作区布局。

## 安装

### DSH 桌面端

1. 打开左侧的 **「插件」** 页面。
2. 点击 **「添加插件」**。

   ![左侧导航里的「插件」页面，右上角是「添加插件」按钮](docs/images/plugins-page.webp)

3. 输入 npm 包名：

   ```text
   dsh-flow-skin
   ```

4. 点击安装，等待安装完成。

   ![在「插件 → 添加插件」里输入包名 dsh-flow-skin](docs/images/install.webp)

5. 安装后刷新 DSH 页面（或按界面提示重新加载）。

### 命令行安装

如果你使用的是 DSH Web 版，并且通过 `web` profile 启动，也可以在终端执行：

```bash
dsh plugin --profile web add dsh-flow-skin
```

安装后重新启动对应的 DSH Web profile。

如果你使用的是其他 profile，把命令里的 `web` 换成自己的 profile 名称。

## 启用皮肤

**安装完成后，还需要手动选择「流光」，皮肤才会生效。**

打开：

**设置 → 通用 → 外观 → 流光**

点击「流光」卡片即可切换。它和「浅色」「深色」「跟随系统」并列显示。

![设置 → 通用 → 外观：四张卡片里的「流光」处于选中状态](docs/images/appearance.webp)

## 想切回原来的外观？

还是在 **「设置 → 通用 → 外观」** 里，选择「浅色」「深色」或「跟随系统」即可。插件不用卸载，之后想用时再选「流光」就行。

## 常见问题

### 安装成功了，为什么界面没变化？

插件安装后不会自动启用。请到「设置 → 通用 → 外观」里手动选择「流光」。如果已经选择但没有变化，先刷新 DSH 页面再试一次。

### 会影响聊天记录或模型配置吗？

不会。这个插件只处理界面样式，不读取或修改聊天内容、模型配置和工作区文件。外观选择会保存在本地浏览器存储中。

### 插件会向外发送数据吗？

插件运行时不会发起网络请求，也不会连接外部服务。你选择的外观保存在本地浏览器存储中。安装插件时，DSH 仍需要从 npm 下载安装包。

### 会不会影响运行速度？

背景光影使用 WebGL 绘制。窗口切到后台时会暂停绘制；系统开启「减少动态效果」时，动画会放慢。如果你的设备在使用时出现明显卡顿，可以切回 DSH 自带的深色或浅色外观。

### 怎么更新？

桌面端可以在 DSH 的插件管理页面检查插件是否有更新。通过命令行安装到 `web` profile 的用户，可以执行：

```bash
dsh plugin --profile web update dsh-flow-skin
```

### 怎么卸载？

在 DSH 的「插件」页面找到 `dsh-flow-skin` 并卸载。卸载后，插件添加的「流光」外观和相关样式会一并移除。如果界面没有立即恢复，刷新一次 DSH。

### 其他插件也会变成玻璃风格吗？

皮肤主要适配 DSH 自带界面。第三方插件的界面各不相同，目前不保证每个插件都能正确显示。

## 兼容性

- DeepSeek Harness：`0.2.2-rc.5` 或更新版本（插件清单中声明的最低版本）。
- Node.js：`20` 或更新版本（插件清单声明的运行环境要求）。
- 当前开发验证版本：DSH Desktop `0.2.2-rc.5`。

DSH 仍在持续更新，界面结构调整后，个别区域可能暂时无法套用皮肤。如果遇到问题，欢迎在 [GitHub Issues](https://github.com/Xiaokang-one/dsh-flow-skin/issues) 留下 DSH 版本和截图。

## 项目地址

- npm：[dsh-flow-skin](https://www.npmjs.com/package/dsh-flow-skin)
- GitHub：[Xiaokang-one/dsh-flow-skin](https://github.com/Xiaokang-one/dsh-flow-skin)
- License：MIT
