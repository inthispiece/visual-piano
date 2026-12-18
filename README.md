# Pianora · 虚拟钢琴演奏室

[**打开演奏室**](https://inthispiece.github.io/visual-piano/)　·　[新旧指法慢放对比](https://inthispiece.github.io/visual-piano/samples/fingering-study.mp4)　·　[快速换指 · 60 帧视频](https://inthispiece.github.io/visual-piano/samples/etude-hands.mp4)　·　[自动运镜样片](https://inthispiece.github.io/visual-piano/samples/elise-opening.mp4)　·　[手部特写视频](https://inthispiece.github.io/visual-piano/samples/elise-hands.mp4)　·　[Blender 源文件](blender/Pianora.blend)

将 MIDI、钢琴独奏 MP4 或 PDF 五线谱变成三维钢琴演奏。人物、服饰、手部和三角钢琴用 Blender 建模。实时播放和视频导出共用一份音符事件和指法计划。所有导入文件都留在当前浏览器中。

[![Pianora 演奏室截图](docs/studio.jpg)](https://inthispiece.github.io/visual-piano/)

## 开始演奏

首次打开时，Pianora 按浏览器的语言偏好依次匹配简体中文、繁體中文、English、日本語和 한국어，均不匹配时使用英文。在 **演奏设置 → 语言** 中切换即可立即生效，播放进度和已导入的曲目都会保留。浏览器会记住手动选择。选回 **跟随系统** 可恢复自动匹配。

想看快速跑动，可打开[《流光练习曲》的半速特写](https://inthispiece.github.io/visual-piano/?piece=etude&view=hands&labels=1&rate=0.5&t=0.28)，点击播放，跟着指号观察穿指。开头是双手音阶，随后是[分解和弦](https://inthispiece.github.io/visual-piano/?piece=etude&view=hands&t=3.44)、[半音阶](https://inthispiece.github.io/visual-piano/?piece=etude&view=hands&t=6.6)和[同音轮指](https://inthispiece.github.io/visual-piano/?piece=etude&view=hands&t=9.74)。示范曲只有乐谱和左右手分工，指法与动作均由程序计算。

也可打开《致爱丽丝》的[自动运镜](https://inthispiece.github.io/visual-piano/?view=auto)或[第 36 秒的手部特写](https://inthispiece.github.io/visual-piano/?view=hands&t=36)。链接中的 `view` 可用 `side`、`hands`、`overhead`、`wide`、`auto`，`t` 为起始秒数。链接只定位示范曲。

1. 点 **导入曲目** 或把一个文件拖入页面。也可以选《致爱丽丝》《C 大调前奏曲》《海湾夜曲》或《流光练习曲》。
2. 选择演奏者、场景和机位。**自动运镜** 跟随乐句切换侧面、手部、人物近景、越肩和舞台全景。用鼠标拖动画面改变观察角度，滚轮或双指缩放。双击画面恢复默认视角。
3. 在 **手部特写** 或 **键盘俯视** 中开启 **指法标记**。蓝色 L 代表左手，紫色 R 代表右手，1 至 5 表示拇指至小指。**下方键盘高亮** 只控制独立的实时键盘。三维钢琴的琴键通过下压、回弹与投影表现演奏，不随音符发光或变色。按播放按钮两侧的按钮可逐组定位音符。
4. 通过 **校对音符** 查看每个音的手指分配，点击相邻的指号逐音试听。可修改音高、起音、时值、力度、优先用手和优先指法，查看整句重新分配的结果。点 **待检查** 可跳到超出跨度、提前松键、指法冲突或重合的音符。支持撤销、增删和另存 MIDI。手动指定的指号以自定义事件保存在 MIDI 中，可由本站重新读取，其他软件可能忽略。
5. 点 **导出视频**，指定起止秒数、720p、1080p 或 4K（2160p），以及每秒 24、30 或 60 帧。**标准** 适合逐帧查看指法，**精细** 对每帧采样五次，减少琴弦边缘闪烁，保留快速动作的轻微运动模糊。4K 自动使用精细模式，对显存和编码器要求较高，建议先试导出一小段。视频包含当前机位、可选的景深与指法标记、播放倍速和所选音源。控制面板与下方键盘不会进入成片。

空格播放或暂停，左右键跳转 5 秒，F 切换全屏。按键盘上的逗号或句号可暂停并向前或向后微调 1/60 秒，便于检查指腹与琴键的接触。实时键盘可单独试听。刷新页面前请先下载想保留的 MIDI 或视频。

## 选择输入

| 格式 | 处理方式 | 建议 |
| --- | --- | --- |
| MIDI / MID | 直接读取格式 0、1，合并变速轨道并分离松键与延音踏板事件。多乐器文件优先钢琴，跳过鼓轨 | 要求逐音准确时优先使用。上限 32 MB、约两小时、10 万音符 |
| MP4 | 精细识别使用钢琴专用模型，快速识别使用 Basic Pitch。两者都会尝试跟随画面中的钢琴谱分手，也支持固定的双色 88 键键盘。默认保留原声 | 每段最长 15 分钟。长视频可填写起止时间，如 `0` 至 `1:56.8`。混音、人声和踏板混响可能带来错音或漏音 |
| PDF | 读取内嵌 MIDI、[矢量谱面](src/input/engraving.ts)或 homr 图像识别结果，优先按谱面声部分手。支持指定起止页和强制图像识别 | 上限 128 MB。BPM 留空时尝试读取开头的四分音符速度记号，未标注或图像识别时默认 80。手动指定的速度优先。适合清晰正向的印刷五线谱，按谱面顺序播放，反复段落需要自行展开。手写谱、简谱、歪斜和密集多声部识别有限 |

网页版首先加载约 4.45 MB 的三维模型，另需下载配套贴图。另两位演奏者的模型约为 1.50 MB、1.90 MB，首次选择时再加载。同一页面内切换会复用下载结果。

**音源** 在演奏室中切换，预览与导出共用。MIDI、PDF 和示范曲默认选择「三角钢琴」。[钢琴采样](public/grand/README.txt) 包括 30 个基准音，每个音有八种击弦力度，另有松键声与琴弦共鸣。整套 MP3 约 27.6 MB，播放时分段载入。网络较慢时可选「轻量钢琴」。原本有力度变化的演奏型 MIDI 保留录入的力度。对于等力度的音序和印刷乐谱，[演奏处理](src/music/instrument.ts) 根据重拍、旋律与休止调整触键和衰减。三段演奏样片也采用三角钢琴音源。

**谱面分手** 默认开启。清晰、正向、按页切换的钢琴大谱表可以是黑白的，无需彩色键盘或跟谱光标。程序按谱表位置、连续音型和伴奏判断声部，尽量让同一只手弹完整段跑动，越过中央 C 也不自动换手。导入结果会显示与录音对齐的谱行数，以及根据单个符头、连续符梁和音轨八度关系排除的疑似泛音数。想对照纯听音版本，可同时关闭跟谱和双色键盘。仅有单行旋律、连续滚动、画面过小或音画不合时，未对齐的部分仍依靠听音估计。实际演奏者的交叉手、换手和指号无法仅凭乐谱确定。可在「校对音符」查看与建议用手冲突的音符。

**MP4 原声** 随本次导入保留。只改用手或指法仍会播放原声。修改音高、时值、力度或增删音符后，自动切到三角钢琴，仍可手动选回原声。另存的 MIDI 仅包含音符和演奏标记。画面有分色键盘时，按两种亮键各自的平均音区推断用手，并用音轨补充同键连打。若颜色代表其他含义，可关闭「用固定的双色 88 键键盘辅助分手」，仍可独立跟随谱面。

**PDF** 直读模式会在部分矢量谱中读取调号、附点、连音、八度线等信息。小字倚音按所在谱表放在主音前，识别出的颤音根据调号在主音和上方邻音间交替。装饰音的时值和力度是估计值。默认在确实超出两手可达范围、且前方有足够间隔时，将和弦低音提前最多 106 毫秒，保留共鸣。可在导入时取消勾选，保持所有同时起音。此项不作用于内嵌的 MIDI。建议用页码范围和 BPM 先核对一段，再导入整曲。若某一页缺少制谱信息，可切换图像识别。

首次精细识别 MP4 时按需下载约 21 MB 权重，快速模式约 230 KB，扫描谱的图像识别约 87 MB。三种模型共用 WebAssembly 运行库。数字谱面直读不需要这些模型，支持有对应字符映射和谱线的部分 MuseScore、Sibelius 和 SMuFL 乐谱。后续优先读取浏览器缓存。处理长曲可能超过原曲时长，可随时取消。演奏 MIDI 无需下载这些模型。

推荐使用支持 WebGL 2 的桌面版 Chrome 或 Edge。无 WebGL 2 时仍可播放键盘、校对音符，或打开三段预先录制的演奏样片。视频导出依赖浏览器支持的 WebCodecs 编码器，自动检测 MP4（H.264 + AAC）和 WebM（VP9 + Opus）。长视频占用更多内存，建议分段导出。播放音量仅用于监听，导出使用所选音源的双声道音轨。

## 录制画面

[胡桃木录音厅](public/gallery/room0.webp) 有一对可见的话筒和独立琴弦，另可选择晨光客厅或古典剧院。钢琴漆面实时反射手指、琴键与内部弦列。演奏者的呼吸、视线、眨眼、肩颈和腕部姿态由音符与时间共同驱动。相同曲目和时刻支持拖动复现。暂停后会在当前时刻补做五次亚像素采样，改善琴弦、发丝和指尖轮廓。

网页使用实时 WebGL 2 渲染，人物是虚构的三维角色，皮肤散射、布料与指法有近似。需要在 Blender 调材质、重打灯或逐帧渲染时，参阅 [Cycles 渲染说明](docs/cycles.md) 和 [建模与摄影参考](docs/art-direction.md)。

## 手指是如何对应琴键的

- [Blender 钢琴](blender/grand.py) 有 52 个带缺口的白键、36 个独立黑键。琴键的横坐标、键面高度和转轴由建模代码写入 [keyboard.json](src/music/keyboard.json)。
- [左右手分配](src/music/fingering.ts) 考虑和弦跨度、已按下的键、后续需要保留的音和用手偏好。[声部跟踪](src/music/voices.ts) 在连续乐句中评估手腕移动和谱表交替。[画面分析](src/input/keyboard.ts) 通过黑键分组定位键盘，核对两种颜色与音轨的音高和时间。[乐句指法](src/music/sequence.ts) 在多个连续起音之间比较整组方案，区分音阶穿指、琶音、颤音与轮指。快速换到不同的键时优先换指，同一键上的轮指则错开前后落点。
- [手腕轨迹](src/music/trajectory.ts) 同时考虑前后的乐句、腾空时间和持键约束。手腕先预备，大指从掌下通过，其余手指随掌弓收放。[手指求解](src/stage/fingers.ts) 区分拇指和长指的弯曲方向，在落键前调整掌位，限制空闲手指的延伸距离，给按住的手指让位。
- [动作求解](src/stage/rig.ts) 根据实际键面转角求接触点，变形手臂和指节，再把指腹最低点贴合键面。十指和指甲有独立网格。每只手通过 [手掌网格](src/stage/palm.ts) 的 172 对连接点衔接手腕和五指，位置、法线与肤色一起过渡。声音、三维键面和实时键盘都以同一 MIDI 音高索引。
- 指法由程序估算。真人手指安排可能不同。跨距过大或同时按下的音过多时，未分配到手指的音仍会播放，并在下方键盘显示。上方实体琴键只随手指动作下压，松键时指腹跟随键面，在 16 毫秒内完成回弹，踏板延音独立保留。导入后可查看未分配或提前松键的数量。快速跨手仍可能出现不自然的姿势。
- [模型测试](tests/rig.test.ts) 从发布的 GLB 读取手指顶点，反变换到按下的琴键坐标系，检验指腹与键面是否相接。包括 88 键、黑白键和弦、三个造型和两首古典 MIDI 中的 1,454 个音。
- 详见[验证记录](docs/validation.md)，包括跨手时的间距检查、整份五线谱以及钢琴视频与 MIDI 的逐音对照。

## 本地运行

使用 Node.js 24 与 npm。模型生成工具和网站运行环境相互独立，运行网站无需安装 Blender。

```sh
npm ci
npm run models
npm run dev
```

`npm run models` 校验仓库内的两份听音模型，从官方发布页获取两份未修改的识谱权重，校验 SHA-256 后放到 `public/models/`。仅使用内置曲目、MIDI、MP4 或可直接读取的矢量 PDF 时可以跳过下载。浏览器需通过 localhost 或 HTTPS 访问。

```sh
npm test
npm run build
npm run preview
```

浏览器测试加载本地构建产物。Windows 默认使用 Edge，其他系统请先运行 `npx playwright install chromium`。设置 `PIANORA_URL` 可检查远端部署，请包含末尾的斜杠。

```sh
npm run test:browser
node tools/check-input.mjs tests/fixtures/chords.mp4 tests/fixtures/bwv846.pdf
node tools/check-input.mjs --quick tests/fixtures/chords.mp4
```

[测试输入](tests/fixtures) 有一组 16 音的 MIDI 和对应的 MP4，还有一页含 48 音的巴赫乐谱节选。完整谱面对照可使用 Mutopia 的[《致爱丽丝》](https://www.mutopiaproject.org/ftp/BeethovenLv/WoO59/fur_Elise_WoO59/fur_Elise_WoO59-a4.pdf)与[巴赫前奏曲](https://www.mutopiaproject.org/ftp/BachJS/BWV846/wtk1-prelude1/wtk1-prelude1-a4.pdf)。识别结果输出到本地忽略的 `tmp/recognized/`。

## 重新生成三维资源

模型由 Blender 4.5 LTS 生成。先在仓库根目录执行 `npm ci`，以便复用网页的动作求解器。可用 Blender 的后台模式运行，或者在安装官方 `bpy` 4.5 的 Python 环境运行 `python blender/build.py`。

```sh
blender --background --factory-startup --python blender/build.py
node tools/gallery.mjs --publish
```

重建会覆盖 [Pianora.blend](blender/Pianora.blend)、[网页模型](public/stage/concert.glb.gz)、键位和手部参数。自行编辑 .blend 后请先另存副本。为支持运行时变形，导出时要保留对象名称与 `_LOFT`、`_LINK`、`_BLINK`、`_POINT`、`_DERMIS` 等属性。[Blender 工程](blender/Pianora.blend) 已打包材质并保存示范曲 3.38 秒的实际姿势。动画在网页或本地渲染脚本中根据乐曲生成。

开发服务器直接读取完整模型。运行 `npm run build` 时，[打包工具](tools/stage-pack.ts) 自动从同一文件拆出两套人物头部和发型，使用 `EXT_meshopt_compression` 无损编码各个缓冲区。最终的模型名称含内容校验值。保留 Blender 导出物即可，无需手动维护分包。

## 发布与署名

[Pages 工作流](.github/workflows/pages.yml) 在 main 更新后运行测试、校验模型、构建并部署 `dist/`。GitHub Pages 的发布来源使用 GitHub Actions。

音乐、钢琴采样、模型和运行库信息见 [CREDITS.md](CREDITS.md)。三张远景贴图及制作方式见[场景美术](docs/art-direction.md)。
