# 用 Blender Cycles 渲染演奏

网页可直接导出带钢琴声的 MP4 或 WebM。需要自己调整布光、材质或渲染分辨率时，可以使用本地的 [Blender 工程](../blender/Pianora.blend) 和 [渲染脚本](../blender/render.py)。以下操作只在电脑上运行，GitHub Pages 不运行 Blender。

## 查看工程

用 Blender 4.5 LTS 打开 `blender/Pianora.blend`。工程内已打包材质，打开时停在示范曲《致爱丽丝》第 3.38 秒的姿势，可直接按 F12 渲染。工程里没有预先烘焙一整首乐曲的关键帧。脚本会按乐谱时间逐帧计算姿势。

![Cycles 离线样张，1920 × 1080，48 个采样](cycles.png)

网页中的[实时画面](studio.jpg)与 Cycles 有差异。离线脚本使用胡桃木录音厅、物理相机和 Cycles 光线追踪，支持三个角色。它不绘制指法标签、下方键盘或网页精细模式的五次快门采样。

## 另选时间、相机和曲目

安装 Node.js 24，在仓库根目录执行 `npm ci`。以下命令假设 `node`、`blender` 在 PATH 中。若 Blender 找不到 Node，可把环境变量 `NODE_BINARY` 设为 Node 可执行文件的完整路径。也可用已安装官方 `bpy` 4.5 的 Python 运行，项目实测版本为 4.5.17。

先渲染一帧。用新的输出目录可避免误用之前的帧。

```sh
blender --background --factory-startup --python-exit-code 1 --python blender/render.py -- --time 3.38 --view 0 --width 1920 --samples 48 --out output/portrait
```

要看《致爱丽丝》中换位幅度较大的一处，可把相机切换到手部特写。

```sh
python blender/render.py --time 36.25 --view 1 --width 1920 --samples 64 --out output/closeup
```

![第 36.25 秒手部特写，1920 × 1080，64 个采样](cycles-hands.png)

下面用 Python 输出自动运镜切点前后的两帧，方便快速验证两种机位。命令行中 `--` 后面的参数与 Python 版相同。

```sh
python blender/render.py --time 7.9 --frames 2 --fps 24 --view 4 --width 1008 --samples 12 --out output/cut
```

要处理自己的 PDF 或 MP4，先在网站校对音符并另存 MIDI。将下例中的 `piece.mid` 改为该 MIDI 的路径。示例渲染开头 5 秒，并在输出目录中保存最后一帧的可编辑工程。

```sh
blender --background --factory-startup --python-exit-code 1 --python blender/render.py -- --midi piece.mid --time 0 --frames 150 --fps 30 --view 4 --artist 0 --width 1920 --samples 64 --out output/recital --save
```

| 参数 | 用法 |
| --- | --- |
| `--midi` | 省略时采用网页中带乐句处理的第一首示范曲。直接传入 MIDI 时按文件的速度和力度播放 |
| `--time`、`--frames`、`--fps` | 起始秒数、帧数、每秒帧数，默认值依次为 3.38、1、30 |
| `--view` | 0 演奏视角，1 手部特写，2 键盘俯视，3 舞台全景，4 自动运镜 |
| `--artist` | 0 星澜，1 景辰，2 雪音 |
| `--width`、`--samples` | 16∶9 图像的宽度及 Cycles 采样数，默认 1920 和 64。提高采样会延长渲染时间 |
| `--threads` | 限制 CPU 渲染线程。默认为 Blender 自动选择 |
| `--out`、`--replace` | 默认写入 `output/cycles`。重复运行会跳过同名 PNG，可用 `--replace` 重新渲染。更换曲目、时间或机位时请使用新目录 |
| `--save` | 另存最后姿势至输出目录的 `Recital.blend`。再次使用会覆盖这个工程副本 |

## 合成有声视频

输出为从 `000000.png` 起编号的静帧。可以用网站导出相同曲目、相同起始时间、1× 速度的有声视频，保存为 `website.mp4`。再用 FFmpeg 将它的音轨和静帧合并，输入帧率应与渲染时的 `--fps` 一致。

```sh
ffmpeg -framerate 30 -i output/recital/%06d.png -i website.mp4 -map 0:v:0 -map 1:a:0 -c:v libx264 -crf 16 -pix_fmt yuv420p -c:a aac -b:a 192k -shortest output/recital.mp4
```

同步依赖同一份演奏数据。若在网页中修改过音符，建议把保存的 MIDI 重新导入网站再导出音轨，确保两边读取的 MIDI 一致。

## 保持模型和动作同步

[动作桥接脚本](../tools/pose.ts) 调用网页中的指法计算、手掌和手指变形、琴键、表情与自动运镜代码。[motion.py](../blender/motion.py) 按原始顶点编号恢复坐标并变换到 Blender 坐标系。手部的肤色变化和关节细节使用同一份顶点属性与程序纹理。桥接脚本将 `_TINT` 与 `_DETAIL` 对应的颜色和纹理坐标传给 Blender，光照和皮肤着色则由各自的渲染器计算。更换拓扑、对象名称或自定义顶点属性后，必须同步更新网页模型和工程。建议先备份自己的改动，再按照 [README](../README.md#重新生成三维资源) 重建。

仓库已包含 `blender/assets/` 内的人体数据和 `public/stage/` 内的面部纹理，通常无需重新烘焙。若要从原始数据修改造型，在 `.dev/` 中放入[署名页列出的三个压缩包](../CREDITS.md)，按文件名保存为 `mpfb-data.zip`、`skins01.zip` 和 `skins02.zip`。使用上述 bpy 环境运行 `python blender/basics.py` 和 `python blender/anatomy.py`。将 `tmp/face-0.png` 至 `tmp/face-2.png` 转成同名 WebP 存到 `public/stage/`，例如 `ffmpeg -i tmp/face-0.png -c:v libwebp -quality 94 public/stage/face-0.webp`，再重建场景。
