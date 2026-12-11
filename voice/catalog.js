// The files voice input downloads, pinned by exact address, size and SHA-256. They come only from the projects'
// own sources and are never shipped with her: whisper.cpp (MIT, github.com/ggml-org/whisper.cpp), the Whisper
// models (MIT, huggingface.co/ggerganov/whisper.cpp) and Vosk's small English model (Apache 2.0, alphacephei.com).
// unpack: 'zip' = unzip into the folder named by file; 'none' = keep as is; 'zip-to-targz' = repack as
// <file>\model.tar.gz, the form the wake-word listener loads.

const WHISPER = 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/';
const MODELS = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/';

const VOSK = {
  id: 'vosk-model', label: 'wake-word model', file: 'vosk', unpack: 'zip-to-targz',
  url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip',
  size: 41205931, sha256: '30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498'
};

module.exports = {
  gpu: [
    {
      id: 'whisper-bin-gpu', label: 'speech engine (NVIDIA)', file: 'whisper-gpu', unpack: 'zip',
      url: WHISPER + 'whisper-bin-win-cuda-12.4.0-x64.zip',
      size: 735571214, sha256: '34f872ce724ca1ff0a4afca481853e5ee74250f8cb22153e499f953562846039'
    },
    {
      id: 'whisper-model-gpu', label: 'speech model (large-v3-turbo)', file: 'ggml-large-v3-turbo-q5_0.bin', unpack: 'none',
      url: MODELS + 'ggml-large-v3-turbo-q5_0.bin',
      size: 574041195, sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2'
    },
    VOSK
  ],
  cpu: [
    {
      id: 'whisper-bin-cpu', label: 'speech engine', file: 'whisper-cpu', unpack: 'zip',
      url: WHISPER + 'whisper-bin-x64.zip',
      size: 9168428, sha256: 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b'
    },
    {
      id: 'whisper-model-cpu', label: 'speech model (small.en)', file: 'ggml-small.en-q5_1.bin', unpack: 'none',
      url: MODELS + 'ggml-small.en-q5_1.bin',
      size: 190098681, sha256: 'bfdff4894dcb76bbf647d56263ea2a96645423f1669176f4844a1bf8e478ad30'
    },
    VOSK
  ]
};
