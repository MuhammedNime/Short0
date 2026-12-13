import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  EXPORT_QUALITY_TIERS,
  computeScaledDimensions,
  formatExportErrorMessage,
  getPreferredMediaRecorderMimeTypes,
  probeExportCapabilities,
  resetExportCapabilitiesCache,
  resolveExportDimensionPlans,
} from '../src/canvas/exportCapabilities';
import {
  estimateRemainingMs,
  exportSessionManager,
  formatDurationCompact,
} from '../src/canvas/exportSession';
import {
  PPTX_MIME_TYPE,
  encodeAudioSliceToWavBytes,
  exportProjectToPptx,
} from '../src/canvas/pptxExporter';
import { __exporterInternals, exportQuizVideo, exportStoryVideo } from '../src/canvas/videoExporter';
import {
  ensureMatchingFileName,
  normalizeExportMime,
  saveOrDownloadBlob,
  shareBlobNatively,
} from '../src/utils/nativeDownload';
import { soundEngine } from '../src/audio/soundEngine';
import { createDefaultStoryProject, normalizeLoadedProject } from '../src/storage/projectStore';
import {
  buildEffectiveSelectionTemplate,
  mergeQuizProjectsForCombinedExport,
  resolveDefaultSelectedSlideIndices,
  resolveSelectedSlides,
} from '../src/utils/exportSelection';
import {
  applyStudioThemePreset,
  AudioSettings,
  computeProjectTimeline,
  computeSlideSchedule,
  computeStoryTimeline,
  DEFAULT_AUDIO,
  DEFAULT_TEMPLATE,
  DEFAULT_TIMING,
  getProjectTotalDuration,
  QuestionSlide,
  TemplateSettings,
  TimingSettings,
} from '../src/types/quiz';

// ============================================================================
// Lightweight Web APIs Simulation Harness for Node / TSX
// ============================================================================

interface MockMetrics {
  videoFramesCreated: number;
  videoFramesClosed: number;
  audioDataCreated: number;
  audioDataClosed: number;
  videoEncodersCreated: number;
  videoEncodersClosed: number;
  audioEncodersCreated: number;
  audioEncodersClosed: number;
  backpressureHits: number;
  postCloseCalls: number;
  flushBeforeFinalizeOrder: string[];
  mediaRecordersCreated: number;
  mediaRecorderStoppedTracks: number;
  mediaRecorderTotalTracks: number;
  oscillatorsStarted: number;
  oscillatorsStopped: number;
  canvasesCreated: number;
  canvasesZeroed: number;
  domNodesAdded: number;
  domNodesRemoved: number;
  offlineContextsRendered: number;
}

function createFreshMetrics(): MockMetrics {
  return {
    videoFramesCreated: 0,
    videoFramesClosed: 0,
    audioDataCreated: 0,
    audioDataClosed: 0,
    videoEncodersCreated: 0,
    videoEncodersClosed: 0,
    audioEncodersCreated: 0,
    audioEncodersClosed: 0,
    backpressureHits: 0,
    postCloseCalls: 0,
    flushBeforeFinalizeOrder: [],
    mediaRecordersCreated: 0,
    mediaRecorderStoppedTracks: 0,
    mediaRecorderTotalTracks: 0,
    oscillatorsStarted: 0,
    oscillatorsStopped: 0,
    canvasesCreated: 0,
    canvasesZeroed: 0,
    domNodesAdded: 0,
    domNodesRemoved: 0,
    offlineContextsRendered: 0,
  };
}

class MockCanvasCtx2D {
  public font = '24px sans-serif';
  public fillStyle: string | object = '#000000';
  public strokeStyle: string | object = '#000000';
  public lineWidth = 1;
  public lineCap: CanvasLineCap = 'butt';
  public lineJoin: CanvasLineJoin = 'miter';
  public textAlign: CanvasTextAlign = 'start';
  public textBaseline: CanvasTextBaseline = 'alphabetic';
  public globalAlpha = 1;
  public shadowColor = 'transparent';
  public shadowBlur = 0;
  public shadowOffsetX = 0;
  public shadowOffsetY = 0;
  public imageSmoothingEnabled = true;
  public imageSmoothingQuality: ImageSmoothingQuality = 'high';
  public direction: CanvasDirection = 'rtl';

  save() {}
  restore() {}
  beginPath() {}
  closePath() {}
  moveTo() {}
  lineTo() {}
  arc() {}
  arcTo() {}
  quadraticCurveTo() {}
  bezierCurveTo() {}
  rect() {}
  roundRect() {}
  fill() {}
  stroke() {}
  clip() {}
  fillRect() {}
  strokeRect() {}
  clearRect() {}
  fillText() {}
  strokeText() {}
  translate() {}
  rotate() {}
  scale() {}
  setTransform() {}
  resetTransform() {}
  setLineDash() {}
  drawImage() {}
  measureText(text: string) {
    return {
      width: Math.max(10, (text || '').length * 14),
      actualBoundingBoxAscent: 18,
      actualBoundingBoxDescent: 6,
    };
  }
  createLinearGradient() {
    return { addColorStop() {} };
  }
  createRadialGradient() {
    return { addColorStop() {} };
  }
}

function makeSampleBuffer(sampleRate: number, durationSec: number, channels = 2): AudioBuffer {
  const length = Math.max(1, Math.ceil(sampleRate * durationSec));
  const data: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) {
    const arr = new Float32Array(length);
    for (let i = 0; i < Math.min(length, 256); i++) {
      arr[i] = Math.sin((i / sampleRate) * Math.PI * 2 * 440) * 0.1;
    }
    data.push(arr);
  }
  return {
    sampleRate,
    length,
    duration: durationSec,
    numberOfChannels: channels,
    getChannelData: (c: number) => data[Math.min(c, data.length - 1)],
    copyFromChannel: (dest: Float32Array, c: number, offset = 0) => {
      dest.set(data[Math.min(c, data.length - 1)].subarray(offset, offset + dest.length));
    },
    copyToChannel: (src: Float32Array, c: number, offset = 0) => {
      data[Math.min(c, data.length - 1)].set(src, offset);
    },
  } as unknown as AudioBuffer;
}

interface EnvOptions {
  failWebCodecsOnConfigure?: boolean;
  failWebCodecs1080pOnly?: boolean;
  simulateBackpressureEveryNFrames?: number;
  webCodecsDelayMs?: number;
  audioSampleRate?: number;
  supportedContainers?: { mp4: boolean; webm: boolean };
  audioContextState?: 'running' | 'suspended';
  keepAudioContextSuspended?: boolean;
  offlineRenderMaxSamples?: number;
  mediaRecorderThrowWithBitrate?: boolean;
  mediaRecorderMimes?: string[];
}

function installMockEnvironment(metrics: MockMetrics, opts: EnvOptions = {}) {
  const g = globalThis as Record<string, unknown>;
  const supportedContainers = opts.supportedContainers ?? { mp4: true, webm: true };
  const sampleRate = opts.audioSampleRate ?? 48000;

  const domChildren = new Set<unknown>();
  const body = {
    appendChild(node: { parentNode?: unknown }) {
      metrics.domNodesAdded += 1;
      node.parentNode = body;
      domChildren.add(node);
      return node;
    },
    removeChild(node: { parentNode?: unknown }) {
      if (domChildren.has(node)) {
        metrics.domNodesRemoved += 1;
        domChildren.delete(node);
        node.parentNode = null;
      }
      return node;
    },
  };

  class MockCanvas {
    private _w = 300;
    private _h = 150;
    public parentNode: unknown = null;
    public style: Record<string, string> = {};
    public isConnected = false;

    constructor() {
      metrics.canvasesCreated += 1;
    }

    get width() {
      return this._w;
    }
    set width(v: number) {
      this._w = v;
      if (v === 0 && this._h === 0) {
        metrics.canvasesZeroed += 1;
      }
    }
    get height() {
      return this._h;
    }
    set height(v: number) {
      this._h = v;
      if (this._w === 0 && v === 0) {
        metrics.canvasesZeroed += 1;
      }
    }
    getContext() {
      return new MockCanvasCtx2D();
    }
    captureStream() {
      metrics.mediaRecorderTotalTracks += 1;
      const track = {
        kind: 'video',
        readyState: 'live',
        stop() {
          if (this.readyState !== 'ended') {
            this.readyState = 'ended';
            metrics.mediaRecorderStoppedTracks += 1;
          }
        },
      };
      return {
        getVideoTracks: () => [track],
        getAudioTracks: () => [],
        getTracks: () => [track],
      };
    }
    remove() {
      body.removeChild(this);
    }
  }

  const fakeWin = g;
  fakeWin.setTimeout = globalThis.setTimeout.bind(globalThis);
  fakeWin.clearTimeout = globalThis.clearTimeout.bind(globalThis);
  fakeWin.setInterval = globalThis.setInterval.bind(globalThis);
  fakeWin.clearInterval = globalThis.clearInterval.bind(globalThis);
  fakeWin.requestAnimationFrame = (cb: FrameRequestCallback) =>
    globalThis.setTimeout(() => cb(performance.now()), 4) as unknown as number;
  fakeWin.cancelAnimationFrame = (id: number) => globalThis.clearTimeout(id);

  class MockAudioContext {
    public state: 'running' | 'suspended' | 'closed' = opts.audioContextState ?? 'running';
    public sampleRate = sampleRate;
    private startWall = performance.now();
    public destination = { kind: 'destination' };

    get currentTime() {
      if (this.state !== 'running') return 0;
      return (performance.now() - this.startWall) / 1000;
    }
    async resume() {
      if (!opts.keepAudioContextSuspended) {
        this.state = 'running';
      }
    }
    createMediaStreamDestination() {
      metrics.mediaRecorderTotalTracks += 1;
      const track = {
        kind: 'audio',
        readyState: 'live',
        stop() {
          if (this.readyState !== 'ended') {
            this.readyState = 'ended';
            metrics.mediaRecorderStoppedTracks += 1;
          }
        },
      };
      return {
        disconnect() {},
        stream: {
          getAudioTracks: () => [track],
          getTracks: () => [track],
        },
      };
    }
    createOscillator() {
      let stopped = false;
      return {
        type: 'sine',
        frequency: {
          value: 440,
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
        },
        connect() {},
        disconnect() {},
        start() {
          metrics.oscillatorsStarted += 1;
        },
        stop() {
          if (!stopped) {
            stopped = true;
            metrics.oscillatorsStopped += 1;
          }
        },
      };
    }
    createGain() {
      return {
        gain: {
          value: 1,
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          exponentialRampToValueAtTime() {},
          cancelScheduledValues() {},
        },
        connect() {},
        disconnect() {},
      };
    }
    createBuffer(channels: number, length: number, sr: number) {
      return makeSampleBuffer(sr, length / sr, channels);
    }
    createBufferSource() {
      return {
        buffer: null,
        loop: false,
        onended: null,
        connect() {},
        disconnect() {},
        start() {},
        stop() {},
      };
    }
    createBiquadFilter() {
      return {
        type: 'bandpass',
        Q: { setValueAtTime() {} },
        frequency: { value: 440, setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        disconnect() {},
      };
    }
    async close() {
      this.state = 'closed';
    }
  }

  class MockOfflineAudioContext extends MockAudioContext {
    private len: number;
    constructor(_ch: number, length: number, sr: number) {
      super();
      this.len = length;
      this.sampleRate = sr;
    }
    createDynamicsCompressor() {
      return {
        threshold: { setValueAtTime() {} },
        knee: { setValueAtTime() {} },
        ratio: { setValueAtTime() {} },
        attack: { setValueAtTime() {} },
        release: { setValueAtTime() {} },
        connect() {},
      };
    }
    async startRendering() {
      if (opts.offlineRenderMaxSamples && this.len > opts.offlineRenderMaxSamples) {
        throw new RangeError('Array buffer allocation failed (simulated monolithic OOM)');
      }
      metrics.offlineContextsRendered += 1;
      return makeSampleBuffer(this.sampleRate, this.len / this.sampleRate, 2);
    }
  }

  class MockVideoFrame {
    public timestamp: number;
    public duration: number;
    public closed = false;
    constructor(_source: unknown, init: { timestamp: number; duration?: number }) {
      this.timestamp = init.timestamp;
      this.duration = init.duration ?? 33333;
      metrics.videoFramesCreated += 1;
    }
    close() {
      if (!this.closed) {
        this.closed = true;
        metrics.videoFramesClosed += 1;
      }
    }
  }

  class MockAudioData {
    public timestamp: number;
    public numberOfFrames: number;
    public sampleRate: number;
    public closed = false;
    constructor(init: {
      timestamp: number;
      numberOfFrames: number;
      sampleRate: number;
    }) {
      this.timestamp = init.timestamp;
      this.numberOfFrames = init.numberOfFrames;
      this.sampleRate = init.sampleRate;
      metrics.audioDataCreated += 1;
    }
    close() {
      if (!this.closed) {
        this.closed = true;
        metrics.audioDataClosed += 1;
      }
    }
  }

  class MockEncodedVideoChunk {
    public type: 'key' | 'delta';
    public timestamp: number;
    public duration: number;
    private bytes: Uint8Array;
    constructor(init: {
      type: 'key' | 'delta';
      timestamp: number;
      duration: number;
      data: Uint8Array;
    }) {
      this.type = init.type;
      this.timestamp = init.timestamp;
      this.duration = init.duration;
      this.bytes = init.data;
    }
    get byteLength() {
      return this.bytes.byteLength;
    }
    copyTo(dest: BufferSource) {
      const target =
        dest instanceof ArrayBuffer
          ? new Uint8Array(dest)
          : new Uint8Array(dest.buffer, dest.byteOffset, dest.byteLength);
      target.set(this.bytes);
    }
  }

  class MockEncodedAudioChunk {
    public type: 'key' | 'delta';
    public timestamp: number;
    public duration: number;
    private bytes: Uint8Array;
    constructor(init: {
      type: 'key' | 'delta';
      timestamp: number;
      duration: number;
      data: Uint8Array;
    }) {
      this.type = init.type;
      this.timestamp = init.timestamp;
      this.duration = init.duration;
      this.bytes = init.data;
    }
    get byteLength() {
      return this.bytes.byteLength;
    }
    copyTo(dest: BufferSource) {
      const target =
        dest instanceof ArrayBuffer
          ? new Uint8Array(dest)
          : new Uint8Array(dest.buffer, dest.byteOffset, dest.byteLength);
      target.set(this.bytes);
    }
  }

  class MockVideoEncoder {
    public state: 'unconfigured' | 'configured' | 'closed' = 'unconfigured';
    public encodeQueueSize = 0;
    private cfg: VideoEncoderConfig | null = null;
    private init: {
      output: (chunk: MockEncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void;
      error: (err: Error) => void;
    };
    private pendingPromises: Promise<void>[] = [];
    private frameCounter = 0;

    static async isConfigSupported(cfg: VideoEncoderConfig) {
      const isAvc = cfg.codec.startsWith('avc1');
      const isWebm = cfg.codec.startsWith('vp8') || cfg.codec.startsWith('vp09');
      const supported =
        (isAvc && supportedContainers.mp4) || (isWebm && supportedContainers.webm);
      return { supported, config: cfg };
    }

    constructor(init: {
      output: (chunk: MockEncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void;
      error: (err: Error) => void;
    }) {
      this.init = init;
      metrics.videoEncodersCreated += 1;
    }

    configure(cfg: VideoEncoderConfig) {
      if (this.state === 'closed') {
        metrics.postCloseCalls += 1;
        throw new Error('Cannot configure closed VideoEncoder');
      }
      if (opts.failWebCodecsOnConfigure) {
        throw new Error('NotSupportedError: simulated hardware encoder reject');
      }
      if (opts.failWebCodecs1080pOnly && cfg.width >= 1080 && cfg.height >= 1920) {
        throw new Error('NotSupportedError: 1080p reject');
      }
      this.cfg = cfg;
      this.state = 'configured';
    }

    encode(frame: MockVideoFrame, encodeOpts?: { keyFrame?: boolean }) {
      if (this.state !== 'configured') {
        metrics.postCloseCalls += 1;
        throw new Error('VideoEncoder used after close or unconfigured');
      }
      this.frameCounter += 1;
      const isFirst = this.frameCounter === 1;
      const isKey = Boolean(encodeOpts?.keyFrame || isFirst);
      const ts = frame.timestamp;
      const dur = frame.duration;
      const delay = opts.webCodecsDelayMs ?? 0;

      const emitChunk = () => {
        if (this.state !== 'configured') return;
        const payload = isKey
          ? new Uint8Array([0x00, 0x00, 0x00, 0x05, 0x65, 0x88, 0x84, 0x21, 0xa0])
          : new Uint8Array([0x00, 0x00, 0x00, 0x04, 0x41, 0x9a, 0x22, 0x11]);
        const chunk = new MockEncodedVideoChunk({
          type: isKey ? 'key' : 'delta',
          timestamp: ts,
          duration: dur,
          data: payload,
        });
        const codecStr = this.cfg?.codec ?? 'avc1.42E01F';
        const meta: EncodedVideoChunkMetadata | undefined = isFirst
          ? {
              decoderConfig: {
                codec: codecStr,
                codedWidth: this.cfg?.width ?? 720,
                codedHeight: this.cfg?.height ?? 1280,
                description: codecStr.startsWith('avc1')
                  ? new Uint8Array([
                      1, 0x42, 0xe0, 0x1f, 0xff, 0xe1, 0, 4, 0x67, 0x42, 0xe0, 0x1f, 1, 0, 4,
                      0x68, 0xce, 0x3c, 0x80,
                    ])
                  : undefined,
              },
            }
          : undefined;
        this.init.output(chunk, meta);
      };

      const triggerBp =
        Boolean(opts.simulateBackpressureEveryNFrames) &&
        this.frameCounter % (opts.simulateBackpressureEveryNFrames || 999999) === 0;

      if (triggerBp || delay > 0) {
        this.encodeQueueSize += triggerBp ? 6 : 1;
        if (this.encodeQueueSize > 3) {
          metrics.backpressureHits += 1;
        }
        const p = new Promise<void>((resolve) => {
          globalThis.setTimeout(() => {
            this.encodeQueueSize = Math.max(0, this.encodeQueueSize - (triggerBp ? 6 : 1));
            emitChunk();
            resolve();
          }, Math.max(10, delay));
        });
        this.pendingPromises.push(p);
      } else {
        emitChunk();
      }
    }

    async flush() {
      if (this.state === 'closed') {
        metrics.postCloseCalls += 1;
        throw new Error('flush called on closed VideoEncoder');
      }
      await Promise.all(this.pendingPromises);
      this.pendingPromises.length = 0;
      metrics.flushBeforeFinalizeOrder.push('videoFlush');
    }

    close() {
      if (this.state !== 'closed') {
        this.state = 'closed';
        metrics.videoEncodersClosed += 1;
      }
    }
  }

  class MockAudioEncoder {
    public state: 'unconfigured' | 'configured' | 'closed' = 'unconfigured';
    public encodeQueueSize = 0;
    private cfg: AudioEncoderConfig | null = null;
    private init: {
      output: (chunk: MockEncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void;
      error: (err: Error) => void;
    };
    private chunkCounter = 0;

    static async isConfigSupported(cfg: AudioEncoderConfig) {
      const isAac = cfg.codec.startsWith('mp4a');
      const isOpus = cfg.codec === 'opus';
      const validOpusRate = [48000, 24000, 16000, 12000, 8000].includes(cfg.sampleRate);
      const supported =
        (isAac && supportedContainers.mp4) ||
        (isOpus && supportedContainers.webm && validOpusRate);
      return { supported, config: cfg };
    }

    constructor(init: {
      output: (chunk: MockEncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void;
      error: (err: Error) => void;
    }) {
      this.init = init;
      metrics.audioEncodersCreated += 1;
    }

    configure(cfg: AudioEncoderConfig) {
      if (this.state === 'closed') {
        metrics.postCloseCalls += 1;
        throw new Error('Cannot configure closed AudioEncoder');
      }
      this.cfg = cfg;
      this.state = 'configured';
    }

    encode(data: MockAudioData) {
      if (this.state !== 'configured') {
        metrics.postCloseCalls += 1;
        throw new Error('AudioEncoder used after close');
      }
      this.chunkCounter += 1;
      const isFirst = this.chunkCounter === 1;
      const chunk = new MockEncodedAudioChunk({
        type: 'key',
        timestamp: data.timestamp,
        duration: Math.round((data.numberOfFrames / data.sampleRate) * 1_000_000),
        data: new Uint8Array([0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03, 0x04]),
      });
      const meta: EncodedAudioChunkMetadata | undefined = isFirst
        ? {
            decoderConfig: {
              codec: this.cfg?.codec ?? 'mp4a.40.2',
              sampleRate: this.cfg?.sampleRate ?? 48000,
              numberOfChannels: this.cfg?.numberOfChannels ?? 2,
              description:
                this.cfg?.codec === 'opus'
                  ? new Uint8Array([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64])
                  : new Uint8Array([0x11, 0x90]),
            },
          }
        : undefined;
      this.init.output(chunk, meta);
    }

    async flush() {
      if (this.state === 'closed') {
        metrics.postCloseCalls += 1;
        throw new Error('flush called on closed AudioEncoder');
      }
      metrics.flushBeforeFinalizeOrder.push('audioFlush');
    }

    close() {
      if (this.state !== 'closed') {
        this.state = 'closed';
        metrics.audioEncodersClosed += 1;
      }
    }
  }

  class MockMediaStream {
    private tracks: MediaStreamTrack[];
    constructor(tracks: MediaStreamTrack[]) {
      this.tracks = tracks;
    }
    getTracks() {
      return this.tracks;
    }
    getVideoTracks() {
      return this.tracks.filter((t) => t.kind === 'video');
    }
    getAudioTracks() {
      return this.tracks.filter((t) => t.kind === 'audio');
    }
  }

  class MockMediaRecorder {
    public state: 'inactive' | 'recording' | 'paused' = 'inactive';
    public mimeType: string;
    public ondataavailable: ((ev: { data: Blob }) => void) | null = null;
    public onstart: (() => void) | null = null;
    public onstop: (() => void) | null = null;
    public onerror: ((ev: unknown) => void) | null = null;
    private intervalId: ReturnType<typeof setInterval> | null = null;

    static isTypeSupported(mime: string) {
      const mimes = opts.mediaRecorderMimes ?? [
        'video/webm;codecs=vp8,opus',
        'video/webm',
        'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      ];
      return mimes.includes(mime);
    }

    constructor(_stream: unknown, mrOpts?: MediaRecorderOptions) {
      if (opts.mediaRecorderThrowWithBitrate && mrOpts?.videoBitsPerSecond) {
        throw new Error('Bitrate hint rejected');
      }
      metrics.mediaRecordersCreated += 1;
      this.mimeType = mrOpts?.mimeType || 'video/webm';
    }

    start() {
      this.state = 'recording';
      globalThis.setTimeout(() => {
        this.onstart?.();
      }, 5);
      this.intervalId = globalThis.setInterval(() => {
        if (this.state === 'recording') {
          this.ondataavailable?.({
            data: new Blob([new Uint8Array(1024).fill(0x55)], { type: this.mimeType }),
          });
        }
      }, 150);
    }

    requestData() {
      if (this.state === 'recording') {
        this.ondataavailable?.({
          data: new Blob([new Uint8Array(768).fill(0x77)], { type: this.mimeType }),
        });
      }
    }

    stop() {
      if (this.state === 'inactive') return;
      this.state = 'inactive';
      if (this.intervalId) {
        globalThis.clearInterval(this.intervalId);
        this.intervalId = null;
      }
      this.ondataavailable?.({
        data: new Blob([new Uint8Array(1024).fill(0x99)], { type: this.mimeType }),
      });
      globalThis.setTimeout(() => {
        this.onstop?.();
      }, 5);
    }
  }

  g.window = fakeWin;
  g.document = {
    body,
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
    fonts: { ready: Promise.resolve(), load: async () => [] },
    createElement(tag: string) {
      if (tag === 'canvas') return new MockCanvas();
      if (tag === 'a') {
        return {
          href: '',
          download: '',
          click() {},
          remove() {},
        };
      }
      return {};
    },
  };
  Object.defineProperty(g, 'navigator', {
    configurable: true,
    value: {
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      hardwareConcurrency: 8,
    },
  });
  g.AudioContext = MockAudioContext;
  g.OfflineAudioContext = MockOfflineAudioContext;
  g.VideoFrame = MockVideoFrame;
  g.AudioData = MockAudioData;
  g.EncodedVideoChunk = MockEncodedVideoChunk;
  g.EncodedAudioChunk = MockEncodedAudioChunk;
  g.VideoEncoder = MockVideoEncoder;
  g.AudioEncoder = MockAudioEncoder;
  class MockImage {
    public crossOrigin = '';
    public onload: (() => void) | null = null;
    public onerror: (() => void) | null = null;
    public complete = false;
    public naturalWidth = 0;
    public naturalHeight = 0;
    private _src = '';
    get src() {
      return this._src;
    }
    set src(val: string) {
      this._src = val;
      globalThis.setTimeout(() => {
        this.complete = true;
        this.naturalWidth = 1024;
        this.naturalHeight = 1024;
        this.onload?.();
      }, 0);
    }
  }

  g.Image = MockImage;
  g.MediaStream = MockMediaStream;
  g.MediaRecorder = MockMediaRecorder;

  resetExportCapabilitiesCache();
}

function buildQuizSlides(count: number): QuestionSlide[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `slide-${idx + 1}`,
    badgeText: `سؤال ${idx + 1}`,
    question: `ما هي عاصمة الدولة رقم ${idx + 1} في المسابقة السريعة؟`,
    options: ['الرياض', 'القاهرة', 'عمّان', 'الرباط'] as [string, string, string, string],
    correctIndex: (idx % 4) as 0 | 1 | 2 | 3,
    explanationText: 'إجابة تعليمية واضحة ومباشرة.',
  }));
}

function buildTiming(thinkingDuration: number, revealDuration = 2, stagger = 0.25): TimingSettings {
  return {
    ...DEFAULT_TIMING,
    questionReadDelay: 0.4,
    optionStaggerDelay: stagger,
    thinkingDuration,
    suspenseDuration: 0.8,
    revealHoldDuration: revealDuration,
    transitionGap: 0.2,
  };
}

function buildTemplate(aspectRatio: '9:16' | '16:9' = '9:16'): TemplateSettings {
  return {
    ...DEFAULT_TEMPLATE,
    aspectRatio,
    showIntroHook: false,
    backgroundType: 'color',
    solidBgColor: '#0f172a',
  };
}

async function readBlobHead(blob: Blob, bytes = 12): Promise<Uint8Array> {
  const buf = await blob.slice(0, bytes).arrayBuffer();
  return new Uint8Array(buf);
}

// ============================================================================
// Run All 14 Scenarios
// ============================================================================

async function runAllTests() {
  console.log('▶ Starting Shorts Quiz Studio Phase 1 Export Hardening Verification...');

  // --------------------------------------------------------------------------
  // Test 0: Pure Capability Helpers, Dimensions, MIME, Error Formatting
  // --------------------------------------------------------------------------
  {
    const m = createFreshMetrics();
    installMockEnvironment(m);
    const d720p = computeScaledDimensions(1080, 1920, '720p');
    assert.deepEqual(d720p, { width: 720, height: 1280 });
    const d720Land = computeScaledDimensions(1920, 1080, '720p');
    assert.deepEqual(d720Land, { width: 1280, height: 720 });
    const d1080p = computeScaledDimensions(1080, 1920, '1080p');
    assert.deepEqual(d1080p, { width: 1080, height: 1920 });

    assert.equal(EXPORT_QUALITY_TIERS.economy.preferredResolution, '720p');
    assert.equal(EXPORT_QUALITY_TIERS.economy.fps, 24);
    assert.equal(EXPORT_QUALITY_TIERS.balanced.preferredResolution, '1080p');
    assert.equal(EXPORT_QUALITY_TIERS.max.preferredResolution, '1080p');

    const plansMax = resolveExportDimensionPlans(1080, 1920, 'auto', 'max', {
      isMobile: true,
      supports1080pWebCodecs: true,
    });
    assert.equal(plansMax[0].label, '1080p');
    assert.equal(plansMax[1].label, '720p');

    const plansLongDesktop = resolveExportDimensionPlans(
      1080,
      1920,
      'auto',
      'balanced',
      { isMobile: false, supports1080pWebCodecs: true },
      600
    );
    assert.equal(plansLongDesktop[0].label, '720p');

    const plansEcon = resolveExportDimensionPlans(1080, 1920, 'auto', 'economy', {
      isMobile: true,
      supports1080pWebCodecs: true,
    });
    assert.equal(plansEcon.length, 1);
    assert.equal(plansEcon[0].label, '720p');
    assert.equal(plansEcon[0].fps, 24);

    const caps = await probeExportCapabilities(true);
    assert.equal(caps.isAndroid, true);
    assert.equal(caps.supportsMp4WebCodecs, true);
    assert.equal(caps.supportsWebmWebCodecs, true);
    assert.equal(caps.supports1080pWebCodecs, true);

    assert.match(formatExportErrorMessage(new Error('Out of memory OOM')), /ذاكرة الجهاز/);
    assert.match(formatExportErrorMessage(new Error('AbortError: cancelled')), /إلغاء/);

    // Timer/ETA helpers
    assert.equal(estimateRemainingMs(5000, 0.5, 'rendering'), 5000);
    assert.equal(estimateRemainingMs(100, 0.02, 'rendering'), null);
    assert.equal(formatDurationCompact(65_000), '1:05 د');
    console.log('✓ Test 0: Capability Probing, Quality Tiers & Helpers');
  }

  // --------------------------------------------------------------------------
  // Test 1 & 4 & 8: 15s Video (MP4, 1080p, With Audio, Valid ftyp Header)
  // --------------------------------------------------------------------------
  {
    const m = createFreshMetrics();
    installMockEnvironment(m);
    const slides = buildQuizSlides(3); // ~15.45s
    const timing = buildTiming(2, 1.5, 0.2);
    const template = buildTemplate('9:16');
    const audio: AudioSettings = { ...DEFAULT_AUDIO };
    const ac = new AbortController();

    const res = await exportQuizVideo(slides, template, timing, audio, () => {}, ac.signal, {
      formatPreference: 'mp4',
      resolutionPreference: '1080p',
      qualityTier: 'balanced',
      includeAudio: true,
    });

    assert.equal(res.extension, 'mp4');
    assert.equal(res.mimeType, 'video/mp4');
    assert.equal(res.engine, 'webcodecs');
    assert.equal(res.width, 1080);
    assert.equal(res.height, 1920);
    assert.equal(res.hasAudio, true);
    assert.equal(res.usedFallback, false);
    assert.ok(res.blob.size > 1000, 'MP4 blob should be non-empty');

    const head = await readBlobHead(res.blob, 12);
    const boxType = String.fromCharCode(head[4], head[5], head[6], head[7]);
    assert.equal(boxType, 'ftyp', 'MP4 output must begin with ISO BMFF ftyp box');

    assert.equal(m.videoFramesCreated, m.videoFramesClosed, 'Every VideoFrame must be closed');
    assert.equal(m.audioDataCreated, m.audioDataClosed, 'Every AudioData must be closed');
    assert.equal(m.videoEncodersCreated, m.videoEncodersClosed, 'VideoEncoder must be closed');
    assert.equal(m.audioEncodersCreated, m.audioEncodersClosed, 'AudioEncoder must be closed');
    assert.equal(m.postCloseCalls, 0, 'Never call encoders after closing');
    assert.ok(m.flushBeforeFinalizeOrder.includes('videoFlush'));
    assert.ok(m.flushBeforeFinalizeOrder.includes('audioFlush'));
    console.log(
      `✓ Test 1 & 4 & 8: 15s MP4 1080p w/ Audio (${res.blob.size} bytes, ${m.videoFramesCreated} frames, 0 leaks)`
    );
  }

  // --------------------------------------------------------------------------
  // Test 2 & 5: 60s (1 minute) WebM Export + 44.1kHz -> 48kHz Opus Resampling + Backpressure
  // --------------------------------------------------------------------------
  {
    const m = createFreshMetrics();
    installMockEnvironment(m, {
      audioSampleRate: 44100, // Force Opus resampling path!
      simulateBackpressureEveryNFrames: 250,
    });
    const slides = buildQuizSlides(6); // ~60s
    const timing = buildTiming(7, 1.5, 0.2);
    const template = buildTemplate('9:16');
    const audio: AudioSettings = { ...DEFAULT_AUDIO };
    const ac = new AbortController();

    const res = await exportQuizVideo(slides, template, timing, audio, () => {}, ac.signal, {
      formatPreference: 'webm',
      resolutionPreference: '720p',
      qualityTier: 'economy',
      includeAudio: true,
    });

    assert.equal(res.extension, 'webm');
    assert.equal(res.mimeType, 'video/webm');
    assert.equal(res.engine, 'webcodecs');
    assert.equal(res.width, 720);
    assert.equal(res.height, 1280);
    assert.equal(res.hasAudio, true);

    const head = await readBlobHead(res.blob, 4);
    assert.deepEqual(Array.from(head), [0x1a, 0x45, 0xdf, 0xa3], 'WebM must start with EBML header');
    assert.ok(m.backpressureHits > 0, 'Backpressure monitor must trigger on high encodeQueueSize');
    assert.equal(m.videoFramesCreated, m.videoFramesClosed);
    assert.equal(m.audioDataCreated, m.audioDataClosed);
    assert.equal(m.postCloseCalls, 0);
    console.log(
      `✓ Test 2 & 5 & 6: 60s WebM 720p w/ Opus Resampling + Backpressure (${res.blob.size} bytes, bp hits=${m.backpressureHits})`
    );
  }

  // --------------------------------------------------------------------------
  // Test 3: 300s (5 minutes) Export Stability & Memory Hygiene (9000 frames @ 30fps)
  // --------------------------------------------------------------------------
  {
    const m = createFreshMetrics();
    installMockEnvironment(m);
    const slides = buildQuizSlides(15); // ~300s (5 minutes)
    const timing = buildTiming(16, 2.0, 0.3);
    const template = buildTemplate('16:9');
    const audio: AudioSettings = { ...DEFAULT_AUDIO };
    const ac = new AbortController();

    let maxProgressSeen = 0;
    const res = await exportQuizVideo(
      slides,
      template,
      timing,
      audio,
      (p) => {
        maxProgressSeen = Math.max(maxProgressSeen, p.progress);
      },
      ac.signal,
      {
        formatPreference: 'mp4',
        resolutionPreference: '1080p',
        qualityTier: 'max',
        includeAudio: true,
      }
    );

    assert.equal(res.extension, 'mp4');
    assert.equal(res.width, 1920);
    assert.equal(res.height, 1080);
    assert.ok(res.durationSec >= 295, `Expected ~300s duration, got ${res.durationSec}`);
    assert.ok(m.videoFramesCreated >= 8800, `Expected >=8800 frames, got ${m.videoFramesCreated}`);
    assert.equal(m.videoFramesCreated, m.videoFramesClosed);
    assert.equal(m.audioDataCreated, m.audioDataClosed);
    assert.equal(m.videoEncodersCreated, m.videoEncodersClosed);
    assert.equal(m.audioEncodersCreated, m.audioEncodersClosed);
    assert.equal(m.postCloseCalls, 0);
    assert.ok(maxProgressSeen >= 0.9);
    console.log(
      `✓ Test 3 & 7: 300s (5 min) 1080p 16:9 MP4 (${m.videoFramesCreated} frames, ${res.blob.size} bytes, 0 leaks)`
    );
  }

  // --------------------------------------------------------------------------
  // Test 9: Without Audio (includeAudio: false)
  // --------------------------------------------------------------------------
  {
    const m = createFreshMetrics();
    installMockEnvironment(m);
    const slides = buildQuizSlides(1);
    const timing = buildTiming(2, 1.5, 0.2);
    const template = buildTemplate('9:16');
    const ac = new AbortController();

    const res = await exportQuizVideo(
      slides,
      template,
      timing,
      DEFAULT_AUDIO,
      () => {},
      ac.signal,
      {
        formatPreference: 'mp4',
        resolutionPreference: '720p',
        includeAudio: false,
      }
    );

    assert.equal(res.hasAudio, false);
    assert.equal(m.audioEncodersCreated, 0);
    assert.equal(m.audioDataCreated, 0);
    assert.equal(m.videoFramesCreated, m.videoFramesClosed);
    console.log('✓ Test 9: Export Without Audio (video-only MP4, 0 audio encoder instances)');
  }

  // --------------------------------------------------------------------------
  // Test 10: Safe Cancellation Mid-Export (AbortController + Session Manager)
  // --------------------------------------------------------------------------
  {
    const m = createFreshMetrics();
    installMockEnvironment(m, { webCodecsDelayMs: 12 });
    const slides = buildQuizSlides(2);
    const timing = buildTiming(4, 1.5, 0.2);
    const template = buildTemplate('9:16');

    const sess = exportSessionManager.beginSession('proj-cancel');
    assert.equal(exportSessionManager.hasActiveSession('proj-cancel'), true);

    globalThis.setTimeout(() => {
      exportSessionManager.cancelSession('proj-cancel', sess.sessionId);
    }, 60);

    await assert.rejects(
      () =>
        exportQuizVideo(
          slides,
          template,
          timing,
          DEFAULT_AUDIO,
          () => {},
          sess.controller.signal,
          { formatPreference: 'mp4', resolutionPreference: '720p', includeAudio: true }
        ),
      /إلغاء/
    );

    assert.equal(exportSessionManager.hasActiveSession('proj-cancel'), false);
    assert.equal(m.videoFramesCreated, m.videoFramesClosed);
    assert.equal(m.audioDataCreated, m.audioDataClosed);
    assert.equal(m.videoEncodersCreated, m.videoEncodersClosed);
    assert.equal(m.audioEncodersCreated, m.audioEncodersClosed);
    assert.equal(m.postCloseCalls, 0);
    console.log('✓ Test 10: Safe Mid-Export Cancellation & Complete Cleanup');
  }

  // --------------------------------------------------------------------------
  // Test 11: WebCodecs Failure -> Hardened MediaRecorder Fallback (incl. suspended AudioContext)
  // --------------------------------------------------------------------------
  {
    const m = createFreshMetrics();
    installMockEnvironment(m, {
      failWebCodecsOnConfigure: true,
      audioContextState: 'suspended',
      mediaRecorderThrowWithBitrate: true, // Also verifies bitrate-free retry in MediaRecorder!
    });
    const slides = buildQuizSlides(1);
    const timing = buildTiming(0.5, 0.4, 0.1);
    const template = buildTemplate('9:16');
    const ac = new AbortController();

    const res = await exportQuizVideo(
      slides,
      template,
      timing,
      DEFAULT_AUDIO,
      () => {},
      ac.signal,
      {
        formatPreference: 'auto',
        resolutionPreference: '720p',
        qualityTier: 'economy',
        includeAudio: true,
      }
    );

    assert.equal(res.engine, 'mediarecorder');
    assert.equal(res.usedFallback, true);
    assert.ok(Boolean(res.fallbackReason), 'Fallback reason should be disclosed');
    assert.ok(res.blob.size >= 512);
    assert.equal(
      m.mediaRecorderStoppedTracks,
      m.mediaRecorderTotalTracks,
      'All MediaStreamTracks must be stopped'
    );
    assert.equal(m.oscillatorsStarted, m.oscillatorsStopped, 'Keep-alive oscillator must stop');
    assert.equal(m.domNodesAdded, m.domNodesRemoved, 'Temporary capture canvas must be removed');
    soundEngine.stopAllSfxAndVoice();
    console.log(
      `✓ Test 11: WebCodecs Failure -> MediaRecorder Fallback + Suspended AudioContext Recovery (${res.blob.size} bytes)`
    );
  }

  // --------------------------------------------------------------------------
  // Test 12 & 14: Android Chunked Save Bridge, Failure Abort, and Native Share
  // --------------------------------------------------------------------------
  {
    const m = createFreshMetrics();
    installMockEnvironment(m);
    const g = globalThis as Record<string, unknown>;

    const uploadState = new Map<
      string,
      { fileName: string; mimeType: string; bytes: number; aborted: boolean }
    >();
    let seq = 0;
    let failOnChunkIndex = -1;
    let lastShareText = '';

    g.AndroidNativeBridge = {
      beginSaveFile(fileName: string, mimeType: string) {
        seq += 1;
        const id = `up_${seq}`;
        uploadState.set(id, { fileName, mimeType, bytes: 0, aborted: false });
        return id;
      },
      appendSaveChunk(uploadId: string, base64Chunk: string) {
        const entry = uploadState.get(uploadId);
        if (!entry) return false;
        if (failOnChunkIndex >= 0) {
          failOnChunkIndex -= 1;
          if (failOnChunkIndex === 0) return false;
        }
        entry.bytes += Buffer.from(base64Chunk, 'base64').length;
        return true;
      },
      abortSaveFile(uploadId: string) {
        const entry = uploadState.get(uploadId);
        if (entry) entry.aborted = true;
      },
      finishSaveFile(uploadId: string) {
        const entry = uploadState.get(uploadId);
        if (!entry || entry.aborted) {
          return JSON.stringify({ ok: false, error: 'aborted' });
        }
        return JSON.stringify({
          ok: true,
          fileName: entry.fileName,
          savedLocation: 'Movies/ShortsQuizStudio',
          contentUri: 'content://media/external/video/media/991',
        });
      },
      finishShareFileWithText(uploadId: string, extraText: string) {
        const entry = uploadState.get(uploadId);
        if (!entry || entry.aborted) {
          return JSON.stringify({ ok: false, error: 'share aborted' });
        }
        lastShareText = extraText;
        return JSON.stringify({ ok: true });
      },
    };

    // MIME & Extension matching
    assert.equal(normalizeExportMime('', 'clip.MP4'), 'video/mp4');
    assert.equal(ensureMatchingFileName('quiz.webm', 'video/mp4'), 'quiz.mp4');
    assert.equal(ensureMatchingFileName('cover.png', 'image/jpeg'), 'cover.jpg');

    // Large 1.2 MB blob -> multi-chunk transfer (5 chunks of <=256KB)
    const largeBytes = new Uint8Array(1_200_000).fill(0x41);
    const largeBlob = new Blob([largeBytes], { type: 'video/mp4' });
    let progressCalls = 0;
    const saveOk = await saveOrDownloadBlob(largeBlob, 'test-video.webm', 'video/mp4', {
      onProgress: () => {
        progressCalls += 1;
      },
    });
    assert.equal(saveOk.ok, true);
    assert.equal(saveOk.savedNatively, true);
    assert.equal(saveOk.fileName, 'test-video.mp4');
    assert.equal(saveOk.savedLocation, 'Movies/ShortsQuizStudio');
    assert.equal(saveOk.contentUri, 'content://media/external/video/media/991');
    assert.equal(uploadState.get('up_1')?.bytes, 1_200_000);
    assert.ok(progressCalls >= 4);

    // Simulated chunk write failure -> must invoke abortSaveFile & report error
    failOnChunkIndex = 2;
    const saveFail = await saveOrDownloadBlob(largeBlob, 'broken.mp4', 'video/mp4');
    assert.equal(saveFail.ok, false);
    assert.equal(uploadState.get('up_2')?.aborted, true, 'abortSaveFile must clean up failed upload');

    // Native share
    failOnChunkIndex = -1;
    const shared = await shareBlobNatively(
      largeBlob,
      'share-quiz.mp4',
      'video/mp4',
      'Quiz Title',
      'وصف الاختبار'
    );
    assert.equal(shared, true);
    assert.equal(lastShareText, 'وصف الاختبار');
    assert.equal(uploadState.get('up_3')?.bytes, 1_200_000);
    delete g.AndroidNativeBridge;
    console.log('✓ Test 12 & 14: Android Chunked Save, Failure Abort Cleanup & Native Share');
  }

  // --------------------------------------------------------------------------
  // Test 13: Concurrent Session Prevention + Retry After Failure
  // --------------------------------------------------------------------------
  {
    const m = createFreshMetrics();
    installMockEnvironment(m, { failWebCodecsOnConfigure: true });
    // Force MediaRecorder unavailable too for first failing attempt
    const g = globalThis as Record<string, unknown>;
    const savedMR = g.MediaRecorder;
    g.MediaRecorder = undefined;

    const slides = buildQuizSlides(1);
    const timing = buildTiming(1, 1, 0.2);
    const template = buildTemplate('9:16');

    const s1 = exportSessionManager.beginSession('proj-retry');
    const s2 = exportSessionManager.beginSession('proj-retry'); // Must abort s1 cleanly!
    assert.equal(s1.controller.signal.aborted, true, 'New session must abort older project session');
    assert.equal(s1.isCurrent(), false);
    assert.equal(s2.isCurrent(), true);

    await assert.rejects(() =>
      exportQuizVideo(
        slides,
        template,
        timing,
        DEFAULT_AUDIO,
        () => {},
        s2.controller.signal
      )
    );
    exportSessionManager.finishSession('proj-retry', s2.sessionId);
    assert.equal(exportSessionManager.hasActiveSession('proj-retry'), false);

    // Now retry with working WebCodecs
    g.MediaRecorder = savedMR;
    installMockEnvironment(m); // resets failure flags
    const s3 = exportSessionManager.beginSession('proj-retry');
    const okRetry = await exportQuizVideo(
      slides,
      template,
      timing,
      DEFAULT_AUDIO,
      () => {},
      s3.controller.signal
    );
    exportSessionManager.finishSession('proj-retry', s3.sessionId);
    assert.equal(okRetry.extension, 'mp4');
    assert.equal(exportSessionManager.hasActiveSession('proj-retry'), false);
    console.log('✓ Test 13: Concurrent Session Lock & Clean Retry After Failure');
  }

  // --------------------------------------------------------------------------
  // Test 1080p -> 720p automatic fallback inside WebCodecs
  // --------------------------------------------------------------------------
  {
    const m = createFreshMetrics();
    installMockEnvironment(m, { failWebCodecs1080pOnly: true });
    const slides = buildQuizSlides(1);
    const timing = buildTiming(1, 1, 0.2);
    const template = buildTemplate('9:16');
    const ac = new AbortController();

    const res = await exportQuizVideo(
      slides,
      template,
      timing,
      DEFAULT_AUDIO,
      () => {},
      ac.signal,
      {
        formatPreference: 'mp4',
        resolutionPreference: '1080p',
        qualityTier: 'balanced',
        includeAudio: false,
      }
    );

    assert.equal(res.engine, 'webcodecs');
    assert.equal(res.width, 720);
    assert.equal(res.height, 1280);
    assert.equal(res.usedFallback, true);
    assert.match(res.fallbackReason || '', /720p/);
    console.log('✓ Test Extra: WebCodecs 1080p -> 720p Graceful Resolution Fallback');
  }

  // --------------------------------------------------------------------------
  // Test Phase 2: Interactive Modes (storyScene, clues, versus) & Studio Presets
  // --------------------------------------------------------------------------
  {
    const timing = buildTiming(5, 2.0, 0.4);
    const storySlide: QuestionSlide = {
      id: 'story-1',
      slideType: 'storyScene',
      badgeText: 'مشهد 1',
      question: 'حقائق مذهلة عن الفضاء',
      options: ['الشمس أكبر من الأرض بمليون مرة', 'الفضاء صامت تماماً', 'اليوم على الزهرة أطول من سنته', ''],
      correctIndex: 0,
      explanationText: 'ملخص المشهد',
    };
    const storySched = computeSlideSchedule(storySlide, 0, 0, timing, DEFAULT_AUDIO, {
      optionsAppearMode: 'allAtOnce',
    });
    assert.equal(storySched.tThinkingStart, storySched.tTimerExitStart, 'Story mode skips countdown timer');
    assert.equal(storySched.tSuspenseStart, storySched.tRevealStart, 'Story mode skips suspense phase');
    assert.ok(storySched.tOptionStarts[1] > storySched.tOptionStarts[0], 'Story points appear sequentially');
    assert.ok(storySched.tOptionStarts[2] > storySched.tOptionStarts[1], 'Third story point advances sequentially');

    const cluesSlide: QuestionSlide = {
      id: 'clues-1',
      slideType: 'clues',
      badgeText: '3 تلميحات',
      question: 'ما هو الكوكب الملقب بالأحمر؟',
      options: ['قريب من الأرض', 'به أعلى بركان في المجموعة الشمسية', 'المريخ', ''],
      correctIndex: 2,
    };
    const versusSlide: QuestionSlide = {
      id: 'versus-1',
      slideType: 'versus',
      badgeText: 'مقارنة VS',
      question: 'أي مدينة أكبر مساحة؟',
      options: ['طوكيو', 'نيويورك', '', ''],
      correctIndex: 0,
    };
    const timeline = computeProjectTimeline([storySlide, cluesSlide, versusSlide], timing, DEFAULT_AUDIO, {
      ...DEFAULT_TEMPLATE,
      showIntroHook: false,
    });
    assert.equal(timeline.length, 3);
    assert.ok(timeline[1].tTimerExitStart - timeline[1].tThinkingStart >= 5, 'Clues slide keeps countdown');
    assert.ok(timeline[2].tRevealStart - timeline[2].tSuspenseStart >= 0.75, 'Versus slide keeps suspense');

    assert.equal(DEFAULT_TEMPLATE.bgMotion, 'none');
    assert.equal(DEFAULT_TEMPLATE.showDynamicCaptions, false);

    const millionaire = applyStudioThemePreset(DEFAULT_TEMPLATE, 'millionaire');
    assert.equal(millionaire.presetId, 'millionaire');
    assert.equal(millionaire.boxStyle, 'millionaireHex');

    const podcast = applyStudioThemePreset(DEFAULT_TEMPLATE, 'podcastStudio');
    assert.equal(podcast.presetId, 'podcastStudio');

    const noir = applyStudioThemePreset(DEFAULT_TEMPLATE, 'documentaryNoir');
    assert.equal(noir.presetId, 'documentaryNoir');

    const islamic = applyStudioThemePreset(DEFAULT_TEMPLATE, 'islamicAndalusian');
    assert.equal(islamic.presetId, 'islamicAndalusian');

    console.log('✓ Test Phase 2: storyScene/clues/versus Schedules & Studio Presets');
  }

  // --------------------------------------------------------------------------
  // Test Phase 3: Dedicated 3D Storytelling & Dialogue Cinema Export + Store
  // --------------------------------------------------------------------------
  {
    const m = createFreshMetrics();
    installMockEnvironment(m);
    const storyProj = createDefaultStoryProject('قصة ميزان الأمانة 3D');
    assert.equal(storyProj.studioMode, 'storyStudio');
    assert.ok((storyProj.storyScenes?.length ?? 0) >= 3);
    assert.ok((storyProj.storyCharacters?.length ?? 0) >= 5);

    const normalized = normalizeLoadedProject(storyProj);
    assert.equal(normalized.studioMode, 'storyStudio');
    assert.equal(normalized.storyTitle, 'قصة ميزان الأمانة 3D');

    const storySchedules = computeStoryTimeline(
      normalized.storyScenes!,
      normalized.timing,
      normalized.storySettings,
      normalized.template
    );
    assert.equal(storySchedules.length, normalized.storyScenes!.length);
    const totalDur = getProjectTotalDuration(normalized);
    assert.ok(totalDur > 10, `Story duration should exceed 10s, got ${totalDur}`);

    const ac = new AbortController();
    const res = await exportStoryVideo(normalized, () => {}, ac.signal, {
      formatPreference: 'mp4',
      resolutionPreference: '720p',
      qualityTier: 'balanced',
      includeAudio: true,
    });

    assert.equal(res.extension, 'mp4');
    assert.equal(res.engine, 'webcodecs');
    assert.equal(res.width, 720);
    assert.equal(res.height, 1280);
    assert.equal(res.hasAudio, true);
    assert.ok(res.blob.size > 1000);
    const head = await readBlobHead(res.blob, 12);
    const boxType = String.fromCharCode(head[4], head[5], head[6], head[7]);
    assert.equal(boxType, 'ftyp');
    assert.equal(m.videoFramesCreated, m.videoFramesClosed);
    assert.equal(m.audioDataCreated, m.audioDataClosed);
    assert.equal(m.videoEncodersCreated, m.videoEncodersClosed);
    assert.equal(m.audioEncodersCreated, m.audioEncodersClosed);
    assert.equal(m.postCloseCalls, 0);
    console.log(
      `✓ Test Phase 3: 3D Story Cinema MP4 Export (${res.blob.size} bytes, ${m.videoFramesCreated} frames, 0 leaks)`
    );
  }

  // --------------------------------------------------------------------------
  // Test Phase 4: Long Video (600s / 22 Questions), Segmented Offline Audio & Fail-Loud Audio
  // --------------------------------------------------------------------------
  {
    assert.match(formatExportErrorMessage(new RangeError('Array buffer allocation failed')), /ذاكرة الجهاز/);
    assert.match(formatExportErrorMessage(new Error('EncodingError: mux chunk invalid')), /ترميز الفيديو/);

    // 4A: 600s+ (23 questions, 10+ minutes) with forced monolithic OOM limit -> segmented 60s mix + StreamTarget MP4
    const m = createFreshMetrics();
    installMockEnvironment(m, {
      offlineRenderMaxSamples: 48000 * 90, // Any single OfflineAudioContext > 90s throws RangeError
    });
    const slides = buildQuizSlides(23); // ~612s (10+ minutes)
    const timing = buildTiming(22, 2.0, 0.3);
    const template = buildTemplate('9:16');
    const audio: AudioSettings = { ...DEFAULT_AUDIO };
    const ac = new AbortController();

    const res = await exportQuizVideo(slides, template, timing, audio, () => {}, ac.signal, {
      formatPreference: 'mp4',
      resolutionPreference: '720p',
      qualityTier: 'economy',
      includeAudio: true,
    });

    assert.equal(res.extension, 'mp4');
    assert.equal(res.engine, 'webcodecs');
    assert.equal(res.fps, 24);
    assert.equal(res.hasAudio, true, 'Long 10-min export must preserve audio via segmented mixdown');
    assert.ok(res.durationSec >= 600, `Expected >=600s long video duration, got ${res.durationSec}`);
    assert.ok(m.offlineContextsRendered >= 10, `Expected >=10 segmented offline audio chunks, got ${m.offlineContextsRendered}`);
    assert.ok(res.blob.size > 50_000, '600s streamed MP4 blob should be substantial');

    const head = await readBlobHead(res.blob, 12);
    const boxType = String.fromCharCode(head[4], head[5], head[6], head[7]);
    assert.equal(boxType, 'ftyp', 'Streamed long MP4 must start with valid ftyp box');
    assert.equal(m.videoFramesCreated, m.videoFramesClosed);
    assert.equal(m.audioDataCreated, m.audioDataClosed);
    assert.equal(m.videoEncodersCreated, m.videoEncodersClosed);
    assert.equal(m.audioEncodersCreated, m.audioEncodersClosed);
    assert.equal(m.postCloseCalls, 0);
    console.log(
      `✓ Test Phase 4A: 600s+ (23 Questions, ${Math.round(res.durationSec)}s) Segmented Audio (${m.offlineContextsRendered} chunks) + Streamed MP4 (${res.blob.size} bytes, 0 leaks)`
    );
  }

  {
    // 4B: Fail-Loud Audio Guarantee — MediaRecorder fallback MUST reject when includeAudio=true & AudioContext stays suspended
    await soundEngine.getContext().close().catch(() => undefined);
    const m = createFreshMetrics();
    installMockEnvironment(m, {
      failWebCodecsOnConfigure: true,
      audioContextState: 'suspended',
      keepAudioContextSuspended: true,
    });
    const slides = buildQuizSlides(1);
    const timing = buildTiming(0.5, 0.4, 0.1);
    const template = buildTemplate('9:16');
    const ac = new AbortController();

    await assert.rejects(
      () =>
        exportQuizVideo(slides, template, timing, DEFAULT_AUDIO, () => {}, ac.signal, {
          formatPreference: 'auto',
          resolutionPreference: '720p',
          qualityTier: 'economy',
          includeAudio: true,
        }),
      /الصوت|تفعيل/
    );
    soundEngine.stopAllSfxAndVoice();
    await soundEngine.getContext().close().catch(() => undefined);
    assert.equal(m.mediaRecorderStoppedTracks, m.mediaRecorderTotalTracks);
    assert.equal(m.domNodesAdded, m.domNodesRemoved);
    console.log('✓ Test Phase 4B: Fail-Loud Audio Guarantee (never silently strips audio when AudioContext is blocked)');
  }

  // --------------------------------------------------------------------------
  // Test Phase 5: PowerPoint (.pptx) Export with Embedded Audio & Auto-Play Timing
  // --------------------------------------------------------------------------
  {
    const m = createFreshMetrics();
    installMockEnvironment(m);
    assert.equal(normalizeExportMime('', 'deck.PPTX'), PPTX_MIME_TYPE);
    assert.equal(ensureMatchingFileName('quiz.mp4', PPTX_MIME_TYPE), 'quiz.pptx');

    const slides = buildQuizSlides(3);
    const timing = buildTiming(3, 1.5, 0.25);
    const template: TemplateSettings = {
      ...buildTemplate('9:16'),
      showIntroHook: true,
      introHookStyle: 'card',
      introHookText: 'اختبر معلوماتك!',
      showEndCard: true,
      endCardText: 'شكراً للمتابعة',
    };
    const quizProject = normalizeLoadedProject({
      id: 'pptx-quiz-test',
      schemaVersion: 20,
      name: 'اختبار البوربوينت',
      slides,
      template,
      timing,
      audio: { ...DEFAULT_AUDIO },
      updatedAt: Date.now(),
    });

    const ac = new AbortController();
    const res = await exportProjectToPptx(quizProject, () => {}, ac.signal, {
      includeAudio: true,
      resolutionPreference: '720p',
    });

    assert.equal(res.extension, 'pptx');
    assert.equal(res.mimeType, PPTX_MIME_TYPE);
    assert.equal(res.slideCount, 8); // 1 intro + 3*(question+answer) + 1 endCard
    assert.equal(res.hasAudio, true);
    assert.equal(res.audioSlideCount, 8);
    assert.ok(res.blob.size > 20_000, 'PPTX archive with embedded WAVs should be substantial');

    const zip = await JSZip.loadAsync(await res.blob.arrayBuffer());
    const contentTypes = await zip.file('[Content_Types].xml')?.async('string');
    assert.ok(contentTypes && contentTypes.includes('/ppt/slides/slide8.xml'));
    const slide1Xml = await zip.file('ppt/slides/slide1.xml')?.async('string');
    assert.ok(slide1Xml);
    assert.match(slide1Xml, /<p:timing>/);
    assert.match(slide1Xml, /playFrom\(0\)/);
    assert.match(slide1Xml, /<p:cMediaNode/);
    assert.match(slide1Xml, /advTm="\d+"/);
    const slide1Rels = await zip.file('ppt/slides/_rels/slide1.xml.rels')?.async('string');
    assert.ok(slide1Rels && slide1Rels.includes('audio_1.wav') && slide1Rels.includes('slide_1.jpg'));

    const jpgBytes = await zip.file('ppt/media/slide_1.jpg')?.async('uint8array');
    assert.ok(jpgBytes && jpgBytes[0] === 0xff && jpgBytes[1] === 0xd8, 'Slide visual must be JPEG');

    const wavBytes = await zip.file('ppt/media/audio_1.wav')?.async('uint8array');
    assert.ok(wavBytes && wavBytes.byteLength > 44);
    assert.equal(String.fromCharCode(wavBytes[0], wavBytes[1], wavBytes[2], wavBytes[3]), 'RIFF');
    assert.equal(String.fromCharCode(wavBytes[8], wavBytes[9], wavBytes[10], wavBytes[11]), 'WAVE');

    // Also verify standalone slice encoder produces valid PCM WAV header
    const directSlice = encodeAudioSliceToWavBytes(makeSampleBuffer(48000, 3, 2), 0.5, 2.0);
    assert.ok(directSlice && directSlice.byteLength > 44);

    // Story 3D PPTX export
    const storyProj = createDefaultStoryProject('قصة بوربوينت 3D');
    const storyRes = await exportProjectToPptx(storyProj, () => {}, ac.signal, {
      includeAudio: true,
      resolutionPreference: '720p',
    });
    assert.equal(storyRes.extension, 'pptx');
    assert.equal(storyRes.hasAudio, true);
    assert.ok(storyRes.slideCount >= 4);
    const storyZip = await JSZip.loadAsync(await storyRes.blob.arrayBuffer());
    assert.ok(storyZip.file('ppt/media/audio_1.wav'));

    console.log(
      `✓ Test Phase 5: PowerPoint (.pptx) w/ Embedded Audio & Auto-Play Timing (Quiz ${res.slideCount} slides, Story ${storyRes.slideCount} slides)`
    );
  }

  // --------------------------------------------------------------------------
  // Test Phase 6: Export Fixes, Multi-Question Selection & Multi-Project Merge
  // --------------------------------------------------------------------------
  {
    // 6A: 1080p H.264 codec probing must reject Level 3.1 (..1f) and use Level 4.0+
    const m6a = createFreshMetrics();
    installMockEnvironment(m6a);
    const plans1080 = await __exporterInternals.probeWebCodecsPlans(
      ['mp4'],
      {
        width: 1080,
        height: 1920,
        fps: 30,
        videoBitrate: 6_000_000,
        label: '1080p',
      },
      null,
      false
    );
    assert.ok(plans1080.length > 0, '1080p should yield valid MP4 WebCodecs plans');
    for (const p of plans1080) {
      const codecLower = p.videoConfig.codec.toLowerCase();
      assert.ok(
        !codecLower.endsWith('1f'),
        `1080p H.264 codec must not use Level 3.1 (${p.videoConfig.codec})`
      );
    }

    // 6B: MediaRecorder fallback recovers cleanly when prior AudioContext was closed
    await soundEngine.getContext().close().catch(() => undefined);
    const m6b = createFreshMetrics();
    installMockEnvironment(m6b, {
      failWebCodecsOnConfigure: true,
      audioContextState: 'suspended',
      keepAudioContextSuspended: false,
    });
    const mrSlides = buildQuizSlides(1);
    const mrTiming = buildTiming(0.6, 0.5, 0.1);
    const mrRes = await exportQuizVideo(
      mrSlides,
      buildTemplate('9:16'),
      mrTiming,
      { ...DEFAULT_AUDIO },
      () => {},
      new AbortController().signal,
      {
        formatPreference: 'auto',
        resolutionPreference: '720p',
        qualityTier: 'economy',
        includeAudio: true,
      }
    );
    assert.equal(mrRes.engine, 'mediarecorder');
    assert.equal(mrRes.hasAudio, true, 'MediaRecorder fallback must schedule audio on activeAudioCtx');
    assert.ok(m6b.oscillatorsStarted > 0, 'MediaRecorder fallback must actually trigger SFX on activeAudioCtx');
    assert.equal(m6b.mediaRecorderStoppedTracks, m6b.mediaRecorderTotalTracks);
    soundEngine.stopAllSfxAndVoice();
    await soundEngine.getContext().close().catch(() => undefined);

    // 6C: Long video adaptive mixdown (>180s) drops directly to 24000 Hz cleanly when 48kHz OOMs
    const m6c = createFreshMetrics();
    installMockEnvironment(m6c, {
      // 62.5s window: 48kHz = 3.0M (OOM), 24kHz = 1.5M (fits cleanly!)
      offlineRenderMaxSamples: 1_800_000,
    });
    const longSlides = buildQuizSlides(8); // ~210s
    const longTiming = buildTiming(22, 2.0, 0.3);
    const longTemplate = buildTemplate('9:16');
    const longTimeline = computeProjectTimeline(longSlides, longTiming, DEFAULT_AUDIO, longTemplate);
    const longTotalDur = longTimeline[longTimeline.length - 1].endTime;
    assert.ok(longTotalDur > 180, `Expected >180s duration for 24kHz OOM fallback test, got ${longTotalDur}`);
    const adaptiveRes = await soundEngine.renderOfflineExportMix(
      longSlides,
      longTemplate,
      longTiming,
      { ...DEFAULT_AUDIO },
      48000
    );
    assert.ok(adaptiveRes, 'Adaptive mixdown must succeed at 24kHz fallback');
    assert.equal(adaptiveRes!.buffer.sampleRate, 24000, 'Long video OOM fallback must drop directly to 24000 Hz');

    // 6D: Multi-question subset selection (2 or 3 slides) -> MP4 + PPTX
    const m6d = createFreshMetrics();
    installMockEnvironment(m6d);
    const all6 = buildQuizSlides(6).map((s, idx) =>
      idx === 4 ? { ...s, disabled: true } : s
    );
    const defaultPair = resolveDefaultSelectedSlideIndices(all6);
    assert.deepEqual(defaultPair, [0, 1]);
    const picked3 = resolveSelectedSlides(all6, [4, 1, 3]);
    assert.equal(picked3.length, 3);
    assert.equal(picked3[2].disabled, false, 'Explicitly checked slide must be enabled for export');
    const effTemplate = buildEffectiveSelectionTemplate(
      {
        ...buildTemplate('9:16'),
        showIntroHook: true,
        showEndCard: true,
      },
      false
    );
    assert.equal(effTemplate.showIntroHook, false);
    assert.equal(effTemplate.showEndCard, false);

    const subTiming = buildTiming(1.0, 1.0, 0.2);
    const subVideo = await exportQuizVideo(
      picked3,
      effTemplate,
      subTiming,
      { ...DEFAULT_AUDIO },
      () => {},
      new AbortController().signal,
      { formatPreference: 'mp4', resolutionPreference: '720p', qualityTier: 'economy', includeAudio: true }
    );
    assert.equal(subVideo.extension, 'mp4');
    assert.equal(subVideo.hasAudio, true);

    const subProject = normalizeLoadedProject({
      id: 'subset-proj',
      schemaVersion: 20,
      name: 'اختبار مجموعة أسئلة',
      slides: picked3,
      template: effTemplate,
      timing: subTiming,
      audio: { ...DEFAULT_AUDIO },
      updatedAt: Date.now(),
    });
    const subPptx = await exportProjectToPptx(
      subProject,
      () => {},
      new AbortController().signal,
      { includeAudio: true, resolutionPreference: '720p' }
    );
    assert.equal(subPptx.slideCount, 6, '3 selected questions without intro/end must create 6 PPTX slides');

    // 6E: Combined Multi-Project Merge (2 Quiz + 1 Story skipped) -> MP4 + PPTX
    const projA = normalizeLoadedProject({
      id: 'merge-a',
      schemaVersion: 20,
      name: 'الجولة الأولى',
      slides: buildQuizSlides(2),
      template: buildTemplate('9:16'),
      timing: buildTiming(1.0, 1.0, 0.2),
      audio: { ...DEFAULT_AUDIO },
      updatedAt: Date.now(),
    });
    const projB = normalizeLoadedProject({
      id: 'merge-b',
      schemaVersion: 20,
      name: 'الجولة الثانية',
      slides: buildQuizSlides(2),
      template: buildTemplate('9:16'),
      timing: buildTiming(1.0, 1.0, 0.2),
      audio: { ...DEFAULT_AUDIO },
      updatedAt: Date.now(),
    });
    const storyProj = createDefaultStoryProject('قصة جانبية');

    const { mergedProject, includedProjectCount, skippedStoryCount } =
      mergeQuizProjectsForCombinedExport([projA, storyProj, projB], {
        title: 'التحدي الشامل',
        includeRoundDividers: true,
      });
    assert.equal(includedProjectCount, 2);
    assert.equal(skippedStoryCount, 1);
    assert.equal(mergedProject.name, 'التحدي الشامل');
    assert.equal(mergedProject.slides.length, 6, '2 projects * (1 divider + 2 slides) = 6 slides');

    const mergedMp4 = await exportQuizVideo(
      mergedProject.slides,
      mergedProject.template,
      mergedProject.timing,
      mergedProject.audio,
      () => {},
      new AbortController().signal,
      { formatPreference: 'mp4', resolutionPreference: '720p', qualityTier: 'economy', includeAudio: true }
    );
    assert.equal(mergedMp4.extension, 'mp4');
    assert.equal(mergedMp4.hasAudio, true);

    const mergedPptx = await exportProjectToPptx(
      mergedProject,
      () => {},
      new AbortController().signal,
      { includeAudio: true, resolutionPreference: '720p' }
    );
    assert.equal(mergedPptx.extension, 'pptx');
    assert.equal(mergedPptx.hasAudio, true);
    assert.ok(mergedPptx.slideCount >= 10);

    soundEngine.stopAllSfxAndVoice();
    await soundEngine.getContext().close().catch(() => undefined);

    console.log(
      `✓ Test Phase 6: Export Hardening Fixes (1080p L4.0, MediaRecorder audio recovery, 24kHz OOM fallback) + Multi-Question (${subPptx.slideCount} PPTX slides) & Merged Projects (${mergedProject.slides.length} scenes)`
    );
  }

  console.log('\n✅ All Phase 1, Phase 2, Phase 3, Phase 4, Phase 5 & Phase 6 automated scenarios passed!');
}

if (typeof process !== 'undefined' && process.env?.VITEST) {
  const { describe, it } = await import('vitest');
  describe('Export Hardening & Story Studio 3D Pipeline', () => {
    it('passes all WebCodecs, MediaRecorder fallback, long-video, session lock, and Story 3D MP4 scenarios', async () => {
      await runAllTests();
    }, 120_000);
  });
} else {
  runAllTests()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      console.error('❌ Verification failed:', err);
      process.exit(1);
    });
}
