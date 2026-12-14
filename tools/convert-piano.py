"""Rebuild the browser note model. See CREDITS.md for changes and attribution.

Original weights by Qiuqiang Kong (CC BY 4.0), Zenodo record 4034264.
Usage: python tools/convert-piano.py path/to/the/original.pth
Requires Python 3.11+, numpy and onnx. PyTorch is not required.
"""
import collections
import hashlib
import json
import math
import pickle
import struct
import sys
from pathlib import Path

import numpy as np
import onnx
from onnx import helper as h, numpy_helper as nh, TensorProto as T

SHA256 = 'c3fa9730725bf4a762f1c14bc80cd5986eacda01b026f5a4a2525cd607876141'


def unpack(path):
    stores = {}
    class Reader(pickle.Unpickler):
        def find_class(self, module, name):
            # Metadata and numeric storage only. Never import checkpoint classes.
            return {
                ('collections','OrderedDict'): collections.OrderedDict,
                ('torch','FloatStorage'): '<f4',
                ('torch','LongStorage'): '<i8',
                ('torch._utils','_rebuild_tensor_v2'): lambda key,offset,shape,stride,*_: (key,offset,shape,stride),
            }[(module,name)]

        def persistent_load(self, obj):
            tag, dtype, key, location, size, view = obj
            if tag != 'storage' or location != 'cpu' or view is not None:
                raise ValueError('Unexpected tensor storage',obj)
            stores[key] = size, dtype
            return key

    with open(path, "rb") as f:
        if hashlib.file_digest(f, 'sha256').hexdigest() != SHA256:
            raise ValueError('Expected the original 4034264 CRNN checkpoint')
        f.seek(0)
        for _ in range(3):
            Reader(f).load()
        metadata = Reader(f).load()
        weights = metadata['model']['note_model']
        keys = Reader(f).load()
        arrays = {}
        for key in keys:
            size, dtype = stores[key]
            if struct.unpack('<q',f.read(8))[0] != size:
                raise ValueError('Unexpected tensor length',key)
            arrays[key] = np.fromfile(f, dtype, count=size)
        result = {}
        for name, (key,offset,shape,stride) in weights.items():
            a = arrays[key][offset:offset+math.prod(shape)].reshape(shape)
            if list(a.strides) != [n*a.itemsize for n in stride]:
                raise ValueError('Noncontiguous tensor', name)
            result[name] = a
        return result


def convert(w):
    """Construct the graph from scratch for a batch of one, with variable time."""
    params,nodes=[],[]
    def op(name,*inputs,out=None,**attrs):
        out=out or f'n{len(nodes)}'
        nodes.append(h.make_node(name,list(inputs),[out],**attrs))
        return out
    def param(v):
        name=f'p{len(params)}'
        if v.size<8192 or v.dtype!=np.float32:
            params.append(nh.from_array(v,name))
            return name
        # Per-channel or per-gate 8-bit storage. Constant-fold the casts
        # before execution, keeping browser inference in float32.
        axis={2:0,3:2,4:(1,2,3)}[v.ndim]
        scale=np.maximum(1e-8,np.max(np.abs(v),axis=axis,keepdims=True)/127).astype('float32')
        params.append(nh.from_array(np.rint(v/scale).astype(np.int8),name))
        return op('Mul',op('Cast',name,to=T.FLOAT),param(np.array(scale)))
    def reshape(x,*shape):
        return op('Reshape',x,param(np.array(shape,dtype=np.int64)))
    # The training graph's 2D layers pass .01 as the second positional
    # argument (epsilon). The 1D layer has the default epsilon instead.
    def norm(prefix,eps=.01):
        s=w[prefix+'.weight']/np.sqrt(w[prefix+'.running_var']+eps)
        b=w[prefix+'.bias']-s*w[prefix+'.running_mean']
        return s,b
    def recurrent(x,prefix,n=2):
        for layer in range(n):
            def param_pair(k):
                def order(direction):
                    raw=w[f'{prefix}.{k}_l{layer}{direction}']
                    # PyTorch GRU stores reset, update, new. ONNX wants
                    # update, reset, new with reset applied after the affine.
                    r,z,h=np.split(raw,3,axis=0)
                    return np.concatenate([z,r,h],axis=0)
                return np.stack([order(''),order('_reverse')])
            inp=param_pair('weight_ih')
            rec=param_pair('weight_hh')
            bias=np.concatenate([param_pair('bias_ih'),param_pair('bias_hh')],axis=1)
            x=op('GRU',x,param(inp),param(rec),param(bias),
                 hidden_size=256,direction='bidirectional',linear_before_reset=1)
            x=reshape(x,-1,1,512)
        return x
    def fc(x,prefix):
        x=op('MatMul',x,param(w[prefix+'.weight'].T))
        x=op('Add',x,param(w[prefix+'.bias']))
        return op('Sigmoid',reshape(x,-1,88))

    scale,bias=norm('bn0')
    front=op('Add',op('Mul','mel',param(scale)),param(bias))
    def branch(model):
        prefix=model+'_model.'
        x=front
        for k in range(1,5):
            for j in (1,2):
                conv=prefix+f'conv_block{k}.'
                s,b=norm(conv+f'bn{j}')
                weights=w[conv+f'conv{j}.weight']*s[:,None,None,None]
                x=op('Conv',x,param(weights),param(b),pads=[1,1,1,1],kernel_shape=[3,3])
                x=op('Relu',x)
            x=op('AveragePool',x,kernel_shape=[1,2],strides=[1,2])
        x=reshape(op('Transpose',x,perm=[0,2,1,3]),-1,1792)
        s,b=norm(prefix+'bn5',1e-5)
        weights=w[prefix+'fc5.weight'].T*s[None,:]
        x=op('Gemm',x,param(weights),param(b))
        x=reshape(op('Relu',x),-1,1,768)
        return fc(recurrent(x,prefix+'gru'),prefix+'fc')
    results={'onset':branch('reg_onset')}
    results['frame']=branch('frame')
    results['velocity']=branch('velocity')
    x=results['onset']
    x=op('Concat',x,op('Mul',op('Sqrt',x),results['velocity']),axis=1)
    x=recurrent(reshape(x,-1,1,176),'reg_onset_gru',1)
    results['onset']=fc(x,'reg_onset_fc')
    results['offset']=branch('reg_offset')
    x=op('Concat',results['frame'],results['onset'],results['offset'],axis=1)
    x=recurrent(reshape(x,-1,1,264),'frame_gru',1)
    results['frame']=fc(x,'frame_fc')
    for name,x in results.items():
        op('Identity',x,out=name)
    input=h.make_tensor_value_info('mel',T.FLOAT,[1,1,'time',229])
    outputs=[h.make_tensor_value_info(name,T.FLOAT,['time',88]) for name in results]
    graph=h.make_graph(nodes,'Pianora',[input],outputs,initializer=params)
    model=h.make_model(graph,opset_imports=[h.make_opsetid('',17)],ir_version=9,
        producer_name='Pianora',doc_string='Adapted from Qiuqiang Kong, https://doi.org/10.5281/zenodo.4034264 (CC BY 4.0)')
    onnx.checker.check_model(model)
    return model

def bank(w):
    bins=[]
    for band in w['logmel_extractor.melW'].T:
        idx=np.flatnonzero(band)
        start,stop=int(idx[0]),int(idx[-1])+1
        bins.append([start,*[float(f'{x:.8g}') for x in band[start:stop]]])
    return json.dumps(bins,separators=(',',':'))


if __name__ == '__main__':
    root = Path(__file__).resolve().parent.parent
    w = unpack(sys.argv[1])
    content = convert(w).SerializeToString()
    digest = hashlib.sha256(content).hexdigest()
    filename = 'piano-' + digest[:8] + '.onnx'
    (root/'public'/'models'/filename).write_bytes(content)
    (root/'src'/'input'/'mel.json').write_text(bank(w), encoding='utf8')
    print(filename, len(content), digest)
