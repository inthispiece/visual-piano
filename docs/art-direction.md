# Pianora 场景美术

人物、服装、头发、手部、琴体、琴键、踏板和琴凳均由本项目的 [Blender 脚本](../blender) 建模。室内窗框、地面、帘布、反射和光照由 [Three.js 场景](../src/stage/room.ts) 生成。相机在三维空间拍摄，手指曲面由音符和关节位置驱动。

三张远景贴图使用内置 ImageGen 生成，转为 WebP 用于舞台远处的背景。下列文字是生成提示词。贴图不包含人物或钢琴。

## 月夜海湾

[public/stage/night.webp](../public/stage/night.webp)

> Use case: stylized-concept. Asset type: high-fidelity 3D sky backdrop texture, 2048x1152 wide landscape, full bleed. Paint the actual distant view across a calm bay at the very end of twilight in an elegant animated feature film. Distant sparkling Japanese coastal city skyline wrapping around a bay below layered mountain ridges in mist, seen from high up on a hillside, tiny out-of-focus amber window lights and shore lights with long subtle reflections in the water. Beautiful luminous, atmospheric nocturne. Horizon at 57% height from top. Upper portion filled with a breathtaking gradient from deep midnight indigo at top through ultramarine, iris purple and lavender with a very narrow last band of apricot-pink near the horizon, long streaks and wisps of richly painted clouds lit pink from below, a few pinprick stars. A single glowing small bright full moon (diameter 5 percent of image width) around 64% from left and 29% from top with a pearly glow. Deep shadows, refined color, dreamy cinematic light and rich subtle environment detail but soft enough for placing a foreground 3D musician later. High budget anime movie background painting, excellent lighting. No people, no instruments, no text, no signs, no framing, absolutely NO interior, no windows, no structures in foreground, no vegetation in foreground, no border, only an unobstructed distant open view of sky water and lights.

## 湖畔晨光

[public/stage/day.webp](../public/stage/day.webp)

> Use case: stylized-concept. Asset: an original 2048x1152 wide landscape background texture for the distant environment outside a sunlit summer music room in a high-end animated movie. Unobstructed view overlooking a tranquil beautiful European alpine lake, lush green tree covered hills to the left and right, a distant tiny lakeside village with terracotta roofs and an elegant bell tower at the right, layered soft atmospheric turquoise mountains and a single snowy peak, reflected in shimmering teal water, bright sky with long cumulus clouds lit on the edges by creamy golden early morning light. A few small branches with fresh leaves and delicate white blossoms at the extreme upper left edge only. Horizon at 56% of frame from top. Rich cinematic illustration with nuanced paint strokes, detailed bright landscape in an animated feature film, sun-dappled, pale azure and sage hues. Dreamlike, peaceful and luminous, a sense of air and depth. Full bleed, no objects in foreground, no instruments, no people, no frame, no text or logo, no buildings or architecture in foreground, no window frames, absolutely no interior.

## 古典剧院

[public/stage/hall.webp](../public/stage/hall.webp)

> Use case: stylized-concept. 2048x1152 wide landscape, edge to edge cinema background painting for an animated 3D pianist, looking OUT from ON a concert stage towards the softly defocused DISTANT audience balconies. Elegant warm grand nineteenth-century Parisian opera hall, symmetrical curved tiers with glinting gold relief filigree and rows of deep wine red opera boxes, tiny soft glowing round warm amber sconces forming lines of bokeh, one hanging chandelier high up near top center partly cropped, dark velvety shadows, dark unoccupied seats dissolving to near black in bottom third. Golden honey, glowing caramel and deep mahogany colors, low-key moody golden light. Refined cinematic animation, impression of subtle haze in air, exceptional artistic detail and soft bloom on glints, as though painted by a feature film background artist. Completely unobstructed distant backdrop, no foreground objects whatsoever, no stage visible, no instruments, no musicians, no people, no text, no border.
