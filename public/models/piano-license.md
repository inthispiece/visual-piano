# Piano transcription weights

Qiuqiang Kong (2020). [High-resolution Piano Transcription with Pedals by Regressing Onsets and Offsets Times](https://doi.org/10.5281/zenodo.4034264). Zenodo. Licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Pianora adapted the note network to run in the browser. The separate pedal network and the dense short-time Fourier transform kernels are omitted. The audio front end uses a radix-2 FFT and the original triangular mel filters in sparse form. The ONNX graph folds batch normalization into model parameters, rearranges recurrent gates and stores large weights as signed 8-bit integers with per-channel scales. The model files and filter data retain the attribution above.

## Rebuild the adaptation

The [Python converter](https://github.com/inthispiece/visual-piano/blob/main/tools/convert-piano.py) reads the original CRNN checkpoint in the linked Zenodo record. The checkpoint is only needed when rebuilding these assets. Run from the project root in a separate Python 3.12 environment.

```sh
python -m pip install numpy==2.5.5 onnx==1.20.1
python tools/convert-piano.py "CRNN_note_F1=0.9677_pedal_F1=0.9186.pth"
```

| Artifact | SHA-256 |
| --- | --- |
| Original checkpoint | `c3fa9730725bf4a762f1c14bc80cd5986eacda01b026f5a4a2525cd607876141` |
| `piano-3c0d3779.onnx` | `3c0d3779ed5db448cfe99c815d54bee771476e3d478b5d31dc9035ded6db0cf9` |

The converter also emits `src/input/mel.json`. If rebuilding with different versions of the tools, verify the generated data before updating the filenames, byte counts and checksums.
