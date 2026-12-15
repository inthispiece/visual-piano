# 素材与第三方组件

## 钢琴音源

[Salamander Grand Piano](https://github.com/Tonejs/audio/tree/master/salamander) 由 Alexander Holm 录制，采用 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) 授权。保留了[原始说明](public/piano/README.txt)。项目使用 30 个 MP3 采样，以相邻采样变调、包络、滤波和声像控制合成演奏。测试录音和演奏示例均包含这些音源的混音，导出时会写入音源署名。

公开分享导出的视频时，可以在作品说明里保留以下署名，并补充你所使用的曲目和编曲信息。

> Piano samples from [Salamander Grand Piano](https://github.com/Tonejs/audio/tree/master/salamander) by Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Pitched and mixed in Pianora.

## 曲目和测试数据

- [L. van Beethoven · Für Elise, WoO 59](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=931&lang=en) 由 Stelios Samelis 排版，Mutopia Project 标注为公有领域。[MIDI](public/scores/elise.mid) 用于演奏示例，网页回放额外调整了力度与衰减。
- [J. S. Bach · Das Wohltemperierte Clavier I, Praeludium I, BWV 846](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=5) 由 Tobias Erbsland 排版，Mutopia Project 标注为公有领域。使用了 [MIDI](public/scores/prelude.mid) 和出版谱前 3 小节的 [PDF 节选](tests/fixtures/bwv846.pdf)。
- 《海湾夜曲》《流光练习曲》由项目中的 [waltz 和 etude 函数](src/music/library.ts) 生成。测试音型 [chords.mid](tests/fixtures/chords.mid) 包含 8 个单音及两个四音和弦，[同名视频](tests/fixtures/chords.mp4) 以纯色画面和钢琴采样混音检验音频识别。

## 识别模型

- MP4 精细识别使用 Qiuqiang Kong 发布的 [High-resolution Piano Transcription with Pedals by Regressing Onsets and Offsets Times](https://doi.org/10.5281/zenodo.4034264)（2020），权重采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 授权。[转换脚本](tools/convert-piano.py) 从原始检查点选取音符网络及梅尔滤波器，省略独立踏板网络，将卷积与归一化合并，量化较大的权重并转为 ONNX。频谱分析、分段处理和音符判定使用 TypeScript 实现。参见[权重署名和复现说明](public/models/piano-license.md)及[原始项目](https://github.com/bytedance/piano_transcription)。
- MP4 快速识别使用 Spotify 的 [Basic Pitch](https://github.com/spotify/basic-pitch) ONNX 模型，原始授权见 [Apache 2.0](public/models/Basic-Pitch-LICENSE.txt)。权重文件 SHA-256 为 `2c3c1d144bfa61ad236e92e169c13535c880469a12a047d4e73451f2c059a0ec`。
- homr model weights by the homr contributors, https://github.com/liebharc/homr, licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). 使用 [617 版编码与解码权重](https://github.com/liebharc/homr/releases/tag/onnx_checkpoints)，由 [下载脚本](tools/models.mjs) 校验两个原始 ONNX 压缩包。权重保持原样，分发名称缩短。谱行定位、模型调用和音符解释在本项目的 TypeScript 代码中实现。参阅[权重许可说明](public/models/homr-license.md)和[训练数据来源说明](https://github.com/liebharc/homr/blob/main/LICENSE_FAQ.md#model-weights)。
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime/tree/v1.23.2/js/web) 由 Microsoft 和项目贡献者提供，附 [MIT 许可](public/models/ONNX-Runtime-LICENSE.txt)和[第三方声明](public/models/ONNX-Runtime-ThirdPartyNotices.txt)。

## 运行环境和美术

矢量读谱参考 [W3C SMuFL 字符表](https://www.w3.org/2021/03/smufl14/tables/noteheads.html)。网站附带 PDF.js 的字符映射、标准字体和图像解码器，许可说明保留在构建产物的 `pdf/` 相应目录中。

Three.js、Lucide、fflate、midi-file、PDF.js、Mediabunny 的版本由 [package-lock.json](package-lock.json) 固定，构建时生成[第三方许可文件](https://inthispiece.github.io/visual-piano/third-party-notices.txt)。[Mediabunny 源代码](https://www.npmjs.com/package/mediabunny/v/1.66.7?activeTab=code) 随其 npm 包以 MPL 2.0 提供。

[meshoptimizer 0.22](https://github.com/zeux/meshoptimizer/tree/v0.22) 由 Arseny Kapoulkine 开发，采用 [MIT 许可](public/meshoptimizer-license.txt)。构建时使用编码器无损打包几何数据，浏览器使用 Three.js 附带的同版本解码器。播放预览还使用网格简化器为部分衣物、发束和手臂生成较低面数的索引。暂停和导出恢复完整网格。

钢琴、服装、指节、造型、眼球表面、睫毛、发束、饰品和话筒由 [Blender 建模脚本](blender) 构造。头像和手掌在以下 CC0 数据基础上修改。摄影构图、远景生成与参考资料见[场景美术说明](docs/art-direction.md)。选择器的缩略图和视频均由实际网页舞台渲染。

### 人物素材

- MakeHuman Community 的 [MPFB 2 数据目录](https://github.com/makehumancommunity/mpfb2/tree/0bf1118c5918b60c6f86c7ad7f05fa3cf1012613/src/mpfb/data) 提供基础拓扑、关节标记和形态数据。使用的是资产数据，按[上游授权 C、D 节](https://github.com/makehumancommunity/mpfb2/blob/0bf1118c5918b60c6f86c7ad7f05fa3cf1012613/LICENSE.md)采用 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。项目未打包插件代码。
- [Skins 01](https://static.makehumancommunity.org/assets/assetpacks/skins01.html) 中的 `onlytheghosts_young_eurasian_female` 来自 OnlyTheGhosts，`toigo_light_skin_female_freckles` 来自 MargaretToigo。[Skins 02](https://static.makehumancommunity.org/assets/assetpacks/skins02.html) 中的 `mindfront_aksel_skin` 来自 Mindfront。这三份素材在列表中均标为 CC0。项目烘焙面部、耳朵和颈部的可见纹理，并在手掌与手指表面采样相对肤色变化，归一化后写入网格。
- [basics.py](blender/basics.py) 调整比例和五官、重排 UV 并调用 Cycles 烘焙。[anatomy.py](blender/anatomy.py) 沿关节环切出手掌，细分曲面、拟合掌骨和肌腱，并写入腕部及手指边界。重建数据所用的上游包为 [mpfb-data.zip](https://codeload.github.com/makehumancommunity/mpfb2/zip/0bf1118c5918b60c6f86c7ad7f05fa3cf1012613)、[skins01.zip](https://files.makehumancommunity.org/asset_packs/skins01/skins01_cc0.zip) 和 [skins02.zip](https://files.makehumancommunity.org/asset_packs/skins02/skins02_cc0.zip)。校验值固定在脚本中。日常构建和网站访问均不需要下载这些包。

### 环境光与材质

使用 [Poly Haven 的 CC0 资产](https://polyhaven.com/license)。两张 HDR 环境图为 1K 版本。木材的颜色、法线和地板粗糙度通道已转换成 WebP。

| 来源 | 作者 | 网页资产 |
| --- | --- | --- |
| [Studio Small 09](https://polyhaven.com/a/studio_small_09) | Sergej Majboroda | `softbox.hdr` |
| [Brown Photostudio 07](https://polyhaven.com/a/brown_photostudio_07) | Sergej Majboroda | `daylight.hdr` |
| [Wood Floor](https://polyhaven.com/a/wood_floor) | Dimitrios Savva | `floor.webp`、`floor-n.webp`、`floor-r.webp` |
| [Walnut Veneer](https://polyhaven.com/a/walnut_veneer) | Jenelle van Heerden | `veneer.webp`、`veneer-n.webp` |
