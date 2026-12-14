# 素材与第三方组件

## 钢琴音源

[Salamander Grand Piano](https://github.com/Tonejs/audio/tree/master/salamander) 由 Alexander Holm 录制，采用 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) 授权。保留了[原始说明](public/piano/README.txt)。项目使用 30 个 MP3 采样，以相邻采样变调、包络、滤波和声像控制合成演奏。测试录音和演奏示例均包含这些音源的混音，导出时会写入音源署名。

公开分享导出的视频时，可以在作品说明里保留以下署名，并补充你所使用的曲目和编曲信息。

> Piano samples from [Salamander Grand Piano](https://github.com/Tonejs/audio/tree/master/salamander) by Alexander Holm, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Pitched and mixed in Pianora.

## 曲目和测试数据

- [L. van Beethoven · Für Elise, WoO 59](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=931&lang=en) 由 Stelios Samelis 排版，Mutopia Project 标注为公有领域。[MIDI](public/scores/elise.mid) 用于演奏示例，网页回放额外调整了力度与衰减。
- [J. S. Bach · Das Wohltemperierte Clavier I, Praeludium I, BWV 846](https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=5) 由 Tobias Erbsland 排版，Mutopia Project 标注为公有领域。使用了 [MIDI](public/scores/prelude.mid) 和出版谱前 3 小节的 [PDF 节选](tests/fixtures/bwv846.pdf)。
- 《海湾夜曲》由项目中的 [waltz 函数](src/music/library.ts) 生成。测试音型 [chords.mid](tests/fixtures/chords.mid) 包含 8 个单音及两个四音和弦，[同名视频](tests/fixtures/chords.mp4) 以纯色画面和钢琴采样混音检验音频识别。

## 识别模型

- MP4 精细识别使用 Qiuqiang Kong 发布的 [High-resolution Piano Transcription with Pedals by Regressing Onsets and Offsets Times](https://doi.org/10.5281/zenodo.4034264)（2020），权重采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 授权。[转换脚本](tools/convert-piano.py) 从原始检查点选取音符网络及梅尔滤波器，省略独立踏板网络，将卷积与归一化合并，量化较大的权重并转为 ONNX。频谱分析、分段处理和音符判定使用 TypeScript 实现。参见[权重署名和复现说明](public/models/piano-license.md)及[原始项目](https://github.com/bytedance/piano_transcription)。
- MP4 快速识别使用 Spotify 的 [Basic Pitch](https://github.com/spotify/basic-pitch) ONNX 模型，原始授权见 [Apache 2.0](public/models/Basic-Pitch-LICENSE.txt)。权重文件 SHA-256 为 `2c3c1d144bfa61ad236e92e169c13535c880469a12a047d4e73451f2c059a0ec`。
- homr model weights by the homr contributors, https://github.com/liebharc/homr, licensed under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). 使用 [617 版编码与解码权重](https://github.com/liebharc/homr/releases/tag/onnx_checkpoints)，由 [下载脚本](tools/models.mjs) 校验两个原始 ONNX 压缩包。权重保持原样，分发名称缩短。谱行定位、模型调用和音符解释在本项目的 TypeScript 代码中实现。参阅[权重许可说明](public/models/homr-license.md)和[训练数据来源说明](https://github.com/liebharc/homr/blob/main/LICENSE_FAQ.md#model-weights)。
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime/tree/v1.23.2/js/web) 由 Microsoft 和项目贡献者提供，附 [MIT 许可](public/models/ONNX-Runtime-LICENSE.txt)和[第三方声明](public/models/ONNX-Runtime-ThirdPartyNotices.txt)。

## 运行环境和美术

Three.js、Lucide、fflate、midi-file、PDF.js、Mediabunny 的版本由 [package-lock.json](package-lock.json) 固定，构建时生成[第三方许可文件](https://inthispiece.github.io/visual-piano/third-party-notices.txt)。[Mediabunny 源代码](https://www.npmjs.com/package/mediabunny/v/1.66.7?activeTab=code) 随其 npm 包以 MPL 2.0 提供。

项目中的钢琴、人物和服装由 [Blender 建模脚本](blender) 生成。远景画面与生成过程见[场景美术说明](docs/art-direction.md)。人物与场景选择器的缩略图由 [WebGL 舞台](tools/gallery.mjs) 渲染。
