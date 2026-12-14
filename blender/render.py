"""Optional path-traced stills or numbered frames, driven by the website's rig."""
import argparse
import sys
from pathlib import Path
import bpy

ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'blender'))
import motion


def render(opts):
    if opts.time<0 or opts.frames<1 or opts.fps<=0 or opts.samples<1 or opts.width<16:
        raise ValueError('Check the start time, frame count, frame rate, samples and image width.')
    path=opts.out.resolve()
    path.mkdir(exist_ok=True,parents=True)
    song=str(opts.midi.resolve(strict=True)) if opts.midi else '-'
    bpy.ops.wm.open_mainfile(filepath=str(ROOT/'blender/Pianora.blend'),load_ui=False,use_scripts=False)
    scene=bpy.context.scene
    scene.render.resolution_x=opts.width
    scene.render.resolution_y=round(opts.width*9/16)
    scene.render.resolution_percentage=100
    scene.render.fps=opts.fps
    scene.render.use_persistent_data=True
    scene.render.image_settings.file_format='PNG'
    scene.render.image_settings.color_mode='RGB'
    scene.render.image_settings.compression=18
    scene.cycles.samples=opts.samples
    if opts.threads:
        scene.render.threads_mode='FIXED'
        scene.render.threads=opts.threads
    with motion.stream(midi=song,start=opts.time,frames=opts.frames,fps=opts.fps,view=opts.view,
                       artist=opts.artist) as player:
        for i in range(opts.frames):
            pose=player.next()
            target=path/f'{i:06}.png'
            if target.exists() and not opts.replace:continue
            print('Frame',i,'at',pose['t'],'in',pose['camera']['mode'],flush=True)
            scene.render.filepath=str(target)
            bpy.ops.render.render(write_still=True)
        if opts.save:
            bpy.context.preferences.filepaths.save_version=0
            bpy.ops.wm.save_as_mainfile(filepath=str(path/'Recital.blend'),compress=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--midi',type=Path,help='Input MIDI. Default is the first demo with its phrasing.')
    parser.add_argument('--time',type=float,default=3.38)
    parser.add_argument('--frames',type=int,default=1)
    parser.add_argument('--fps',type=int,default=30)
    parser.add_argument('--view',type=int,choices=range(5),default=0)
    parser.add_argument('--artist',type=int,choices=range(3),default=0)
    parser.add_argument('--width',type=int,default=1920)
    parser.add_argument('--samples',type=int,default=64)
    parser.add_argument('--threads',type=int,default=0)
    parser.add_argument('--out',type=Path,default=ROOT/'output'/'cycles')
    parser.add_argument('--replace',action='store_true',help='Re-render existing numbered frames.')
    parser.add_argument('--save',action='store_true',help='Also save the editable final pose.')
    argv=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:]
    render(parser.parse_args(argv))
