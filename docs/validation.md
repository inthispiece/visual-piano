# Pianora 验证记录

演奏是否准确取决于两个环节。先检查导入的音符与参考曲目是否相符，再检查指腹、琴键和声音是否使用相同的音符事件。以下数据来自本项目的固定样例，其他乐曲的表现会随复杂度和录音质量变化。

## 琴键与手指

[几何测试](../tests/rig.test.ts) 直接加载网页分发的 [Blender 模型](../public/stage/concert.glb.gz)，驱动实际手指网格与琴键。检查覆盖 A0–C8 的 52 个白键和 36 个黑键，按下瞬间、保持状态、和弦、换指和三种人物造型。测试将指腹顶点变换回所按琴键的局部坐标系，核对最低点高度、横向位置和键面范围。

《致爱丽丝》905 个音和巴赫《C 大调前奏曲》549 个音都分配到了手指。程序逐个起音检查指腹是否落在正确的键上，并检查同一手指是否在同一时刻分配给两个键。指法由算法推算，同一曲子可以有多种合理指法。

常规测试还覆盖黑白键交接和跨八度等容易穿模的时段。将环境变量 `PIANORA_ALL_FRAMES` 设为 `1` 可用每秒 20 个时间点复测两首古典曲、原创圆舞曲、全键音阶和测试和弦。共检查 6,937 个时间点，未发现指面低于邻键平面超过 0.5 mm 的情况。该检查近似键面轮廓和指尖间距，无法排除所有姿势中的网格交叠。

[发布包测试](../tests/packing.test.ts) 从完整 GLB 生成首页舞台和两个按需人物模型。首屏模型由 10,386,376 字节减至约 4,219,000 字节。将三个压缩分包分别解码并装回原位，比较静态模型与三种人物的四个动态时刻。所有网格的顶点属性、索引逐字节相同，材质名称和世界变换矩阵一致。

## 画面与录制

- 用 `PIANORA_ALL_FRAMES=1` 运行 28 项自动测试。每手腕部和五根手指共有 172 个边界连接点。检查五个不同姿势时，两侧顶点的位置及法线一一重合。切换人物、经过眨眼再跳回原时刻，抽查的头部、手掌、指节和手臂变形数据逐字节相同。
- 读取 Blender 导出的所有琴键材质，确认没有自发光。在 Edge 分别开关下方键盘高亮，确认下方颜色改变的同时，上方静止演奏画布的 PNG 字节保持一致。反复切换机位再跳回原时间时，另外按原始像素检查，允许个别通道有最多 2 级的舍入差异。
- 三首示范曲在 16∶9、1.42∶1 与 2.15∶1 画幅下逐个检查起音。对于键盘俯视、手部特写和自动运镜中的触键近景，接触点都在画面内。检查每个自动切镜点前后，五次快门采样不跨镜头。
- 两段仓库内的演奏视频均由网页精细模式生成，分辨率 1920 × 1080，每秒 30 帧，音轨为 48 kHz 双声道 AAC。在本机 Edge 另导出第 7.53 至 8.78 秒的 4K 片段，解码确认 H.264 视频为 3840 × 2160，逐帧检查了自动切镜。可用编码器取决于浏览器与设备。
- [Cycles 样张](cycles.png) 用 Blender 4.5.17 离线渲染，另在 7.90 秒起按 24 帧率输出两幅连续静帧，验证从演奏视角切到手部近景时，三维姿势能随镜头更新。

另用精细模式导出自动运镜的完整《致爱丽丝》。1080p 成片共 3,937 帧，约 131.24 秒。按相邻帧内容差异检出 17 次明显切换，全部与乐谱计算所得的首帧序号一致。4K 样片截取开头 21.666 秒，共 650 帧。FFmpeg 检查两份文件，未检出持续 0.13 秒的黑场、0.5 秒的定格或 1.25 秒的静音。两份长样片保存在本地，仓库中的两份短片可[直接播放](https://inthispiece.github.io/visual-piano/samples/elise-opening.mp4)。

## MIDI 与 PDF

在桌面版 Edge 中直接导入 Mutopia 的两份完整 PDF 及各自的 MIDI，按起音时间和音高排序。两份 PDF 都经过五线谱定位和光学识谱。按相同 BPM 换算，起音误差最大不到 1 ms。

| 参考曲目 | PDF 页数 | 音高顺序与参考 MIDI 一致 |
| --- | ---: | ---: |
| [Für Elise, WoO 59](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=931&lang=en) | 3 | 905 / 905 |
| [Praeludium I, BWV 846](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=5) | 2 | 549 / 549 |

这里比较音高和起音。PDF 的演奏速度由用户指定，力度、踏板和指法不一定与参考演奏相同。复杂连线、多声部、手写谱、扫描模糊或须往返跳转的反复段落应另行复核。

## MP4 音轨

在 Edge 中从视频主音轨转录。同一音高且起音相差不超过 50 ms 算作匹配，每个参考音只可匹配一次。没有用视频画面、文件名或参考 MIDI 帮助模型推断。下表只衡量音高与起音。

| 精细识别的测试片段 | 参考音符数 | 匹配 | 额外识别 | 漏音 |
| --- | ---: | ---: | ---: | ---: |
| [单音和两组四音和弦](../tests/fixtures/chords.mp4) | 16 | 16 | 0 | 0 |
| [《致爱丽丝》开头 13 秒](elise-opening.mp4) | 71 | 71 | 1 | 0 |
| [《致爱丽丝》第 36–44 秒](elise-hands.mp4) | 106 | 106 | 0 | 0 |
| 《致爱丽丝》完整 1080p 视频 | 905 | 903 | 15 | 2 |
| Scarlatti K. 525，2008 | 240 | 224 | 2 | 16 |
| Scarlatti K. 9，2008 | 179 | 176 | 3 | 3 |
| Chopin Op. 10 No. 12，2015 | 330 | 315 | 1 | 15 |

重新导入两段网页录制的《致爱丽丝》，一对一匹配音符的平均起音误差分别为 11.34 ms 和 11.79 ms。开头第 4.60 秒附近多识别了一个 A4。整曲回读时，903 个匹配音符的平均起音误差为 11.44 ms，最大为 16.75 ms，漏识别的两个音为 29.79 秒处的 G4 和 82.29 秒处的 A2。这些数据衡量再次听音转谱的误差，指尖与原始 MIDI 的同步通过几何测试另行验证。

最后三段是真人演奏，取 [MAESTRO v3.0.0](https://magenta.withgoogle.com/datasets/maestro) 的 test 分组中按时长升序排列的第 1、2、8 首。使用各曲前 20 秒的声音，编码为 160 kbps AAC 并封装进 MP4，仅在本地与对应参考 MIDI 对照。数据集由 Google LLC 按 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) 提供，录音与对应的 MIDI 未收入仓库。这些片段也用于检查泛音过滤和确定参数，结果仅供功能验证。

## 在本地复测

按 [README](../README.md) 安装依赖和识谱权重。运行下列命令。Windows 使用 Edge，其他平台请先安装 Playwright Chromium。

```sh
npm test
npm run build
npm run test:browser
node tools/check-input.mjs tests/fixtures/chords.mid tests/fixtures/chords.mp4 tests/fixtures/bwv846.pdf public/scores/elise.mid docs/elise-opening.mp4 docs/elise-hands.mp4
node tools/compare-notes.mjs chords.mid chords.mp4 0 7
node tools/compare-notes.mjs elise.mid elise-opening.mp4 0 13
node tools/compare-notes.mjs elise.mid elise-hands.mp4 36 8
```

`check-input.mjs` 将识别结果保存到 `tmp/recognized`，可以对照 JSON 中每个音的 MIDI 音高、起音和松键时间。使用 `--quick` 可切换到快速识别。`compare-notes.mjs` 的最后两个参数为片段在参考曲目中的起点和时长，单位均为秒。
