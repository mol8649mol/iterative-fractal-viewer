# 迭代可视化 · 任意精度分形浏览器

一个单文件 HTML 工具：输入迭代式 z<sub>n+1</sub> = f(z, c, n)，在复平面上按逃逸快慢或周期环着色。视图坐标用任意精度保存，可以一直放大看细节；不产生分形的迭代式也能画出收敛结构。

## 使用

双击 `dist/迭代可视化.html`（需要支持 WebGL2 的浏览器，如 Chrome）。单文件、离线、免安装。

**公式**：变量 `z`、`c`、`n`（第几步），常数 `i`、`pi`、`e`；运算 `+ - * / ^`，乘号可省略（`2z`）；函数 `sqrt cbrt exp log ln log10 log2 pow sin cos tan asin acos atan sinh cosh tanh asinh acosh atanh sec csc cot abs arg re im conj floor ceil round sign frac`。

**预设**：曼德勃罗集、z³+c、燃烧船、共轭平方、sin(z)+c、exp(z)+c、逻辑斯蒂映射、牛顿迭代、朱利亚集、收缩映射（没有分形）、带步数 n 的迭代，以及放大 10¹²、10¹⁸、10³⁰ 的深缩放示例。

**操作**

| 操作 | 作用 |
| --- | --- |
| 滚轮 | 以鼠标为中心缩放 |
| 拖动 | 平移 |
| Shift+拖动 或 右键拖动 | 框选放大 |
| 单击 | 用任意精度计算该点的轨道 |
| 双击 | 放大 4 倍 |
| `+` `-` `R` `S` `H`、方向键 | 缩放、复位、存 PNG、帮助、平移 |

**面板**：画 c（参数平面）或 z₀（朱利亚模式）；最大迭代次数填 0 表示按缩放深度自动；未逃逸点可按周期、辐角着色或纯黑；调色板和循环长度可调；渲染方式可选自动、尽量用 GPU、CPU 精确模式。

## 精度与速度

| 放大倍数 | 渲染方式 | 特点 |
| --- | --- | --- |
| 10³ 以内 | GPU，float32 直算 | 最快 |
| 约 10³ 到 10²⁵ | GPU 摄动法 | 快，有少量像素级噪声 |
| 更深 | CPU 任意精度摄动法 | 慢，坐标与参考轨道按需算到几十、几百位 |

默认自动切换。深缩放用摄动法：参考轨道用任意精度计算，每个像素只算相对参考点的微小偏差；偏差过大的像素自动换参考点重算，状态栏显示轮数。本机参考耗时：10¹² 约 4 秒，10¹⁸ 约 6 秒（GPU），10³⁰ 约 13 秒（CPU）。

## 目录

- `dist/迭代可视化.html`：成品，由 `build.mjs` 生成，不要手改
- `src/`：源码。`template.html` 页面骨架；`core-parse.js` 公式转语法树和中间表示；`core-gen.js` 中间表示转 JS 代码；`core-glsl.js` 中间表示转 GLSL；`core-num.js` 参考轨道、摄动迭代、周期检测、着色；`gpu.js` WebGL2 渲染；`worker.js` CPU 渲染的 Worker；`app.js` 视图与调度；`ui.js` 界面与交互
- `vendor/decimal.js/`：decimal.js 10.6.0
- `test/`：测试；截图由 `browser.test.mjs` 运行时写到 `shots/`（不入库）
- `tools/`：无头 Chrome 驱动 `headless.mjs`、离线着色器编译器 `glslang/`（仅 Windows 二进制）

## 构建与测试

需要 Node 22 以上。`cmp.mjs` 和 `browser.test.mjs` 还需要本机装有 Chrome，`tools/headless.mjs` 会自动在常见安装位置查找，也可以用环境变量 `CHROME` 指定路径。

```
node build.mjs
node test/core.test.js
node --test test/glsl.test.js
node test/cmp.mjs
node test/browser.test.mjs
```

`cmp.mjs` 对比 GPU 与 CPU 的结果；`browser.test.mjs` 跑完整的界面流程，截图写到 `shots/`。

## 已知限制

- 周期检测只认周期 1 到 8。
- GPU 摄动法大约到 10²⁵，且有少量像素级噪声；更深会自动改用 CPU。
- 深缩放预设的中心坐标只有 59 位有效数字，放大超过约 10⁵⁵ 后中心不再精确。

## 许可

本项目以 [MIT + NO CLAUDE License（MITNC-1.0）](LICENSE) 发布，条款见根目录 `LICENSE`（SPDX 标识符 `LicenseRef-MITNC-1.0`）。它是在 MIT 许可基础上加入对 Anthropic, PBC 及其关联方的排除，不属于 OSI 认可的开源许可。第三方组件各自保留原许可，见下节。

## 第三方代码

- `vendor/decimal.js/`：decimal.js 10.6.0，MIT 许可，见 `vendor/decimal.js/LICENCE.md`；单独保留原许可，不受本项目许可影响。
- `tools/glslang/`：glslang-validator-prebuilt-predownloaded 0.0.2，MIT 许可，仅用于离线着色器校验，不进入成品。仓库只带 Windows 版可执行文件；其它平台可从该 npm 包取对应二进制或把路径写进 `GLSLANG` 环境变量，找不到时该项测试会明确提示并跳过。

其余均为自己编写。
