# course-motion

企业微课里的代码动效视频引擎和动效库。画面用 HTML/DOM + GSAP 写，引擎逐帧确定性渲染成 1080p60 视频，配上音效和铺底音乐。

目标是让能力一般的 agent 也能做出“跟着台词走”的动效，而不是会动的 PPT。

仓库本身就是一个 skill：入口是 [SKILL.md](SKILL.md)，按手上有什么分到 `flows/` 里的分镜、制作、完善、审片台、维护五个透镜。

> 开发中，接口和目录随时会变。

## 目录

| 目录 | 内容 |
|---|---|
| `engine/` | 引擎：命令行 `cli/`、运行时 `runtime/`、审片台页面 `desk/`、字体、音效 |
| `props/` | 道具：邮件、表格、对话窗口、区域边界等常见界面物件 |
| `specimens/` | 动效标本：每个是一个可调用的动效亮点，带示范工程、样片和关键帧 |
| `templates/` | 组合示例：整段台词的完整工程 |
| `flows/` | skill 的透镜：分镜、制作、完善、审片台、维护 |
| `bin/` | 命令入口 `cm` |
| `tests/` | 回归测试：改了引擎、道具、标本或机检后运行 `node tests/run.mjs` |

## 准备

- Node.js 22.12 或更高
- Chrome 或 Edge（找不到时用环境变量 `CM_CHROME` 指定路径）
- ffmpeg

```sh
bin/cm doctor                          # 逐项检查环境，缺什么、怎么装（依赖没装时也能跑）
npm install --prefix engine            # 装引擎依赖
```

Windows 的命令提示符里把 `bin/cm` 换成 `bin\cm.cmd`。

## 常用命令

```sh
bin/cm desk                            # 审片台：浏览器里看全部动效、道具、音效、主题色（只读）
bin/cm desk my-proj                    # 审片：用户在浏览器里看这个视频、在画面上标意见，写回 my-proj/审片意见.md
bin/cm feedback my-proj                # 读用户最近交的审片意见，导出意见位置图
bin/cm lib --q 压缩                    # 按台词关键词查动效库
bin/cm lib press-compress              # 看一项的详情和调用写法
bin/cm new my-proj --from lock-frame   # 从示范复制出新工程
bin/cm preview my-proj                 # 浏览器里拖时间轴预览
bin/cm check my-proj                   # 机检：字号、出画、压字、长时间静止等
bin/cm sheet my-proj                   # 帧条：每句台词取几帧拼成一张图
bin/cm sheet 旧课程.mp4                # 看没有工程的成片：均匀抽帧，列出长时间不动的段落
bin/cm rules                           # 机检哪些必须修、哪些可以写理由放行
bin/cm render my-proj                  # 渲染到 my-proj/out/
```

不带参数运行 `bin/cm` 可以看到全部命令。

## 文档

- 怎么用：从 [SKILL.md](SKILL.md) 开始

## 第三方素材

- 字体：Noto Sans SC、Inter，均为 SIL Open Font License 1.1，授权文本在 `engine/fonts/`
- 图标：Lucide，授权文本在 `engine/runtime/icons/LICENSE-lucide.txt`
- 音效和铺底音乐：由 `engine/sfx/synth.py` 合成，没有外部来源
- GSAP：通过 npm 安装，不随仓库分发
