# 建模、灯光与摄影

[网页演奏室](https://inthispiece.github.io/visual-piano/)　·　[自动运镜样片](elise-opening.mp4)　·　[手部特写](elise-hands.mp4)　·　[快速换指](etude-hands.mp4)　·　[离线 Cycles 渲染](cycles.md)

![录音厅实时画面](../public/gallery/cover.webp)

## 参考和取舍

| 观察对象 | 资料 | 用在画面中的细节 |
| --- | --- | --- |
| 录音厅与现场照片 | [Teldex Berlin](https://teldexstudio.de/studios/)、[Delphian Records](https://www.delphianrecords.com/products/dcd34141) | 木质扩散墙、近景乐器与背景分离、暖色实景灯、人物侧面留出键盘空间 |
| 三角钢琴 | [Steinway Model D 产品图](https://www.steinway.com/pianos/steinway/grand/model-d) | 观察黑漆琴身上的长条反光、金属板筋、交叉弦列、制音器和独立琴键。模型使用 Pianora 自己的比例与标志 |
| 录音话筒 | [DPA 钢琴拾音示例](https://www.dpamicrophones.com/mic-university/how-to-mic/how-to-mic-a-piano/) | 在琴弦上方放置两支小振膜话筒，建出音头、插头、转轴与引线。话筒是场景道具，声音来自本地钢琴采样 |
| 演奏动作 | [Hand kinematics of piano playing](https://pmc.ncbi.nlm.nih.gov/articles/PMC3234081/)、[Temporal control and hand movement efficiency in skilled music performance](https://pubmed.ncbi.nlm.nih.gov/23300946/) | 联动手指的屈伸，未击键的邻指随手腕和相邻手指收拢或抬起。指法由乐谱估计，没有复制特定演奏者的动作 |
| 人物材质 | [Epic Digital Humans](https://dev.epicgames.com/documentation/en-us/unreal-engine/digital-humans?application_version=4.27) | 将皮肤、角膜、眼睑、眉毛、发丝和服装分材质处理，结合不同空间尺度的底色、微表面和高光 |

以上参考图用于观察。三位演奏者均为虚构成年人。用于建模和渲染的实际第三方资产及许可见 [CREDITS.md](../CREDITS.md)。

## 场景结构

1. 前景由 Blender 建模。琴键保持各自的物理材质，仅绕转轴下压和回弹。琴盖与键盘上方的亮漆面用两台虚拟相机分别采集弦列与手指的实时倒影。指腹的投影由实际网格位置决定。
2. 演奏者有独立的指节、指甲、手掌、衣袖、头部和眼睑。肩颈跟随重音与横向大跳，手腕预备下一次触键。眨眼、视线、表情与呼吸可以按乐谱时间重放。模型会在极端姿态下出现局部变形，衣服和长发使用约束近似。
3. 圆柱墙承载远景，木地板独立接受阴影。室内光照采用 HDR 环境图和主光、补光、轮廓光。相机按深度计算景深和接触遮蔽，应用轻微暗角。关闭景深后仍保留实际光影。上方钢琴没有发光材质或粒子。下方独立实时键盘负责左右手提示。
4. 自动运镜根据节拍、音符强度、和弦与乐句空隙选择切点。标准导出保留清晰定格。精细模式在同一帧中心附近计算五份不同时间和亚像素位置的画面，在线性空间合成后再做色调映射。相邻镜头之间禁止混合，指法标记只按中心时刻叠加一次。
5. 鼠标拖动和播放期间实时预览。画面停稳后自动在同一个时间点采样五次，保持触键姿态清晰。4K 导出以 3840 × 2160 原生分辨率进行五次采样。为节省显存，此时省去单次子画面额外的多重采样缓冲。

## 近景中的手

从正上方看，拇指穿过掌下时，手腕会先转向下一组音。斜侧面更容易观察抬指的高度、指腹接触和未弹奏手指的弯曲。制作时用不同机位的演奏片段交叉检查这些动作。参考视频、截取的画面和手部追踪点均未打包到项目中。

[Blender 手部](../blender/anatomy.py) 分别测量五指截面、关节粗细和皮肤颜色。[拇指模型](../blender/limbs.py)有较宽的指腹、向侧面偏转的甲床和一个指间关节。弹八度时，第一掌骨向外转动，虎口和大鱼际随之展开。穿指时，拇指向掌下收拢，食指抬高让路。长指深弯时，末节可以朝掌心收回，给指节与黑键之间留出空间。

[触键过程](../src/stage/fingers.ts)按手指的接触时间安排。指腹先落到键面，再随键下压。放开时，手指跟着琴键回弹，随后离开。快速换位会压缩按键和回弹的时间，给下一次触键留出移动时间。

指法参考了西佛罗里达大学的[音阶与琶音指法表](https://uwf.edu/media/university-of-west-florida/colleges/cassh/departments/music/pdfs/PianoProficiencyRequirements_06052020.pdf#page=3)及阿什兰大学的[钢琴分级材料](https://www.ashland.edu/sites/default/files/2022-10/pianoplacement211-212_revised2017.pdf#page=3)。程序把常见的转指位置作为偏好，保留持键、跨度和人工指法约束。可在[半速练习曲](https://inthispiece.github.io/visual-piano/?piece=etude&view=hands&rate=0.5&labels=1&t=0.28)里对照手型与实际分配。

## 远景底图

三张空房间底图由 OpenAI 图像生成工具为本项目生成，再转换成 WebP。它们只绘制远处建筑和陈设。人物、乐器、手部动作、琴键、话筒、琴凳和地面全部在三维场景中渲染。以下是各图的构图要求摘要。

- [胡桃木录音厅](../public/stage/studio.webp) 使用木质扩散墙、吸音帘、控制室玻璃、暖色立灯和低反差环境光。
- [湖畔晨光](../public/stage/salon.webp) 使用侧窗、薄帘、明亮室内墙面与窗外远景。
- [古典剧院](../public/stage/auditorium.webp) 使用深色帷幕、暖金色实景灯和暗部观众席。

网页中的效果以[网页实测截图](studio.jpg)和三段视频为准。Blender 中可使用同一个乐谱和机位另行渲染，Cycles 与 WebGL 的光照模型不同。
