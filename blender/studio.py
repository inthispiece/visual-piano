"""Cycles companion to the browser concert room. All image data is packed."""
from form import *


def load(assets,name,linear=False):
    img=bpy.data.images.load(str(assets/name),check_existing=True)
    if linear:img.colorspace_settings.name='Non-Color'
    if not img.packed_file:img.pack()
    return img


def texture(m,img,vector=None):
    tree=m.node_tree
    node=tree.nodes.new('ShaderNodeTexImage')
    node.image=img
    node.location=(-540,240)
    if vector:tree.links.new(vector,node.inputs[0])
    return node


def fine_relief(m,scale,amount,strength):
    tree=m.node_tree
    uv=tree.nodes.new('ShaderNodeTexCoord')
    uv.location=(-1080,-305)
    noise=tree.nodes.new('ShaderNodeTexNoise')
    noise.location=(-860,-305)
    noise.inputs['Scale'].default_value=scale
    noise.inputs['Detail'].default_value=2
    bump=tree.nodes.new('ShaderNodeBump')
    bump.inputs['Distance'].default_value=amount
    bump.inputs['Strength'].default_value=strength
    bump.location=(-515,-305)
    tree.links.new(uv.outputs['Object'],noise.inputs['Vector'])
    tree.links.new(noise.outputs['Fac'],bump.inputs['Height'])
    tree.links.new(bump.outputs['Normal'],tree.nodes['Principled BSDF'].inputs['Normal'])


def hand_relief(m,atlas):
    # _DETAIL comes from the same rest-frame coordinates as WebGL.
    # Pigmentation and relief stay attached to each finger while it bends.
    tree=m.node_tree
    bsdf=tree.nodes['Principled BSDF']
    bsdf.location=(550,245)
    for output in tree.nodes:
        if output.type=='OUTPUT_MATERIAL':output.location=(920,245)
    def op(kind,x,y):
        n=tree.nodes.new('ShaderNode'+kind)
        n.location=(x,y)
        return n
    def math(action,a,b,x,y):
        n=op('Math',x,y)
        n.operation=action
        tree.links.new(a,n.inputs[0])
        if isinstance(b,float):n.inputs[1].default_value=b
        else:tree.links.new(b,n.inputs[1])
        return n.outputs[0]
    uv=op('Attribute',-1590,590)
    uv.attribute_name='_DETAIL'
    values=op('SeparateXYZ',-1320,640)
    tree.links.new(uv.outputs['Vector'],values.inputs[0])
    img=texture(m,atlas,uv.outputs['Vector'])
    img.location=(-1370,405)
    img.extension='EXTEND'
    rgb=op('SeparateColor',-1060,315)
    tree.links.new(img.outputs['Color'],rgb.inputs[0])
    mask=values.outputs['Z']
    fold=math('MULTIPLY',rgb.outputs[0],mask,-814,707)
    vein=math('MULTIPLY',rgb.outputs[1],mask,-814,490)
    base=tree.nodes['Performance colour'].outputs[0]
    for i,(source,factor) in enumerate(((fold,(.845,.795,.815,1)),(vein,(.835,.957,.994,1)))):
        mix=op('MixRGB',-45+237*i,490)
        mix.blend_type='MULTIPLY'
        tree.links.new(source,mix.inputs[0])
        tree.links.new(base,mix.inputs[1])
        mix.inputs[2].default_value=factor
        base=mix.outputs[0]
    tree.links.new(base,bsdf.inputs['Base Color'])
    relief=math('SUBTRACT',rgb.outputs[2],.5,-845,135)
    relief=math('MULTIPLY',relief,mask,-647,22)
    # Layer the height field over the finer pore noise.
    bump=op('Bump',173,-30)
    bump.inputs['Distance'].default_value=.00076
    bump.inputs['Strength'].default_value=.92
    tree.links.new(relief,bump.inputs['Height'])
    normal=bsdf.inputs['Normal']
    tree.links.new(normal.links[0].from_socket,bump.inputs['Normal'])
    tree.links.new(bump.outputs[0],normal)


def shading(maps):
    for name,m in M.items():
        tree=m.node_tree
        node=tree.nodes['Principled BSDF']
        inputs=node.inputs
        if name in ('Skin','Nail'):
            attr=tree.nodes.new('ShaderNodeAttribute')
            attr.attribute_name='_TINT'
            attr.location=(-530,250)
            mix=tree.nodes.new('ShaderNodeMixRGB')
            mix.name='Performance colour'
            mix.location=(-270,280)
            mix.blend_type='MULTIPLY'
            mix.inputs[0].default_value=1
            mix.inputs[1].default_value=m.diffuse_color
            tree.links.new(attr.outputs['Color'],mix.inputs[2])
            tree.links.new(mix.outputs[0],inputs['Base Color'])
        if name.startswith(('Complexion','Skin')):
            inputs['Subsurface Weight'].default_value=.089
            inputs['Subsurface Scale'].default_value=.0037
            inputs['Specular IOR Level'].default_value=.245
            if name.startswith('Complexion'):
                tex=next(n for n in tree.nodes if n.type=='TEX_IMAGE')
                multiply=tree.nodes.new('ShaderNodeMixRGB')
                multiply.location=(-260,311)
                multiply.blend_type='MULTIPLY'
                multiply.inputs[0].default_value=1
                multiply.inputs[2].default_value=color('e8cbb7')
                tree.links.new(tex.outputs[0],multiply.inputs[1])
                tree.links.new(multiply.outputs[0],inputs['Base Color'])
            fine_relief(m,1750,.00014,.21)
            if name=='Skin':
                hand_relief(m,maps['Hand relief'])
        if name in ['Lacquer','Ebony','Ivory','Nail','Mahogany']:
            inputs['Coat Weight'].default_value=.43 if name=='Lacquer' else .205
            inputs['Coat Roughness'].default_value=.104 if name=='Lacquer' else .217
        if name=='Lacquer':
            inputs['Base Color'].default_value=color('0b0909')
            inputs['Metallic'].default_value=.03
            inputs['Roughness'].default_value=.151
        if name in ('Dress','Satin','Suit','Shirt','Lapels','Leather'):
            fine_relief(m,1320 if name!='Leather' else 485,.00031,.31)
            inputs['Roughness'].default_value=.51 if name in ('Satin','Lapels','Leather') else .69
            inputs['Sheen Weight'].default_value=.051 if name=='Satin' else .015
            inputs['Sheen Tint'].default_value=color('80634b')
            inputs['Specular IOR Level'].default_value=.148
        if name.startswith('Hair'):
            tex=texture(m,maps['Strand pigment'])
            tint=tree.nodes.new('ShaderNodeMixRGB')
            tint.blend_type='MULTIPLY'
            tint.inputs[0].default_value=.83
            tint.inputs[1].default_value=m.diffuse_color
            tint.location=(-280,225)
            tree.links.new(tex.outputs[0],tint.inputs[2])
            tree.links.new(tint.outputs[0],inputs['Base Color'])
            inputs['Anisotropic'].default_value=.67
            inputs['Roughness'].default_value=.508
            inputs['Specular IOR Level'].default_value=.21
            bump=tree.nodes.new('ShaderNodeBump')
            bump.inputs['Strength'].default_value=.31
            bump.inputs['Distance'].default_value=.00019
            bump.location=(-385,-125)
            tree.links.new(tex.outputs[0],bump.inputs['Height'])
            tree.links.new(bump.outputs[0],inputs['Normal'])
        if name=='Cornea':
            uv=tree.nodes.new('ShaderNodeTexCoord')
            uv.location=(-1105,272)
            shift=tree.nodes.new('ShaderNodeVectorMath')
            shift.name='Look ahead'
            shift.operation='ADD'
            shift.location=(-834,283)
            tree.links.new(uv.outputs['UV'],shift.inputs[0])
            tex=texture(m,maps['Corneal pigment'],shift.outputs[0])
            tree.links.new(tex.outputs[0],inputs['Base Color'])
            inputs['Coat Weight'].default_value=.7
            inputs['Coat Roughness'].default_value=.053


def room(assets):
    scene=bpy.context.scene
    world=scene.world.node_tree
    sky=world.nodes.new('ShaderNodeTexEnvironment')
    sky.image=load(assets,'softbox.hdr')
    sky.location=(-558,289)
    back=world.nodes.get('Background')
    back.inputs['Strength'].default_value=.134
    world.links.new(sky.outputs[0],back.inputs[0])
    mat('Parquet','86512b',0,.53)
    mat('Diffusion','ffffff',0,.94)
    def create(name,material,vs,fs,uv):
        data=bpy.data.meshes.new(name)
        data.from_pydata(vs,[],fs)
        data.materials.append(M[material])
        uv_layer=data.uv_layers.new(name='Plate')
        uv_layer.data.foreach_set('uv',[v for p in data.loops for v in uv[p.vertex_index]])
        return link(bpy.data.objects.new(name,data),None)
    floor=create('Floor','Parquet',[(-5,-5,0),(5,-5,0),(5,5,0),(-5,5,0)],[(0,1,2,3)],
                 [(0,0),(5.834,0),(5.834,5.834),(0,5.834)])
    floor.rotation_euler.z=.24
    m=M['Parquet']
    tree=m.node_tree
    tex=texture(m,load(assets,'floor.webp'))
    tint=tree.nodes.new('ShaderNodeMixRGB')
    tint.blend_type='MULTIPLY'
    tint.inputs[0].default_value=1
    tint.inputs[1].default_value=color('a57e62')
    tint.location=(-262,245)
    tree.links.new(tex.outputs[0],tint.inputs[2])
    shader=tree.nodes['Principled BSDF']
    tree.links.new(tint.outputs[0],shader.inputs['Base Color'])
    shape=texture(m,load(assets,'floor-n.webp',True))
    shape.location=(-598,-175)
    normals=tree.nodes.new('ShaderNodeNormalMap')
    normals.location=(-288,-131)
    normals.inputs['Strength'].default_value=.42
    tree.links.new(shape.outputs[0],normals.inputs['Color'])
    tree.links.new(normals.outputs[0],shader.inputs['Normal'])

    # The same world-space cylindrical projection as the real-time room.
    vs=[];uv=[]
    n=196
    for j in range(n+1):
        a=(j/n-.5)*TAU
        heading=1.254-a
        for z in (0,6):
            vs.append((-4.65*sin(heading),4.65*cos(heading),z))
            uv.append((.5+.585*a,.492+.191*z))
    wall=create('Scoring room','Diffusion',vs,grid_faces(2,n+1,loop=False),uv)
    wall.visible_diffuse=False
    wall.visible_shadow=False
    m=M['Diffusion']
    tex=texture(m,load(assets,'studio.webp'))
    tex.extension='MIRROR'
    tree=m.node_tree
    scatter=tree.nodes.new('ShaderNodeEmission')
    tree.links.new(tex.outputs[0],scatter.inputs[0])
    scatter.inputs['Strength'].default_value=1.12
    tree.links.new(scatter.outputs[0],tree.nodes['Material Output'].inputs['Surface'])
    scene.view_settings.look='AgX - Medium High Contrast'
    scene.view_settings.exposure=-.34
    scene.cycles.use_denoising=True
    scene.cycles.max_bounces=7
    scene.cycles.diffuse_bounces=3
    scene.cycles.glossy_bounces=4
    scene.cycles.sample_clamp_indirect=8
    scene.cycles.use_adaptive_sampling=True
