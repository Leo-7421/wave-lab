/* Raw microphone capture session. Audio is kept in memory and never uploaded. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.WLCapture = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const MAX_SAMPLE_RATE = 96000;
  const MIN_SAMPLE_RATE = 8000;
  const MAX_CAPTURE_SECONDS = 15;
  const WORKLET_URL = 'src/capture-worklet.js';
  const AUDIO_PROCESSOR_NAME = 'wave-lab-pcm-capture';

  class CaptureBuffer {
    constructor(sampleRate, maxSeconds = MAX_CAPTURE_SECONDS) {
      if (!Number.isInteger(sampleRate) || sampleRate < MIN_SAMPLE_RATE || sampleRate > MAX_SAMPLE_RATE) {
        throw new Error('采集采样率需在 8000–96000 Hz 之间。');
      }
      if (!Number.isFinite(maxSeconds) || maxSeconds <= 0 || maxSeconds > MAX_CAPTURE_SECONDS) {
        throw new Error('录音时长上限必须大于 0 且不超过 15 秒。');
      }
      this.sampleRate = sampleRate;
      this.maxSamples = Math.floor(sampleRate * maxSeconds);
      this.sampleCount = 0;
      this.blocks = [];
      this.disposed = false;
    }
    append(block) {
      if (this.disposed) throw new Error('录音缓冲区已释放。');
      if (!(block instanceof Float32Array)) throw new Error('采集数据块必须是 Float32Array。');
      if (this.sampleCount + block.length > this.maxSamples) throw new Error('录音时长超过 15 秒上限。');
      if (!block.length) return;
      const copy = new Float32Array(block.length);
      copy.set(block);
      this.blocks.push(copy);
      this.sampleCount += copy.length;
    }
    toFloat32Array() {
      if (this.disposed) return new Float32Array(0);
      const output = new Float32Array(this.sampleCount);
      let offset = 0;
      for (const block of this.blocks) {
        output.set(block, offset);
        offset += block.length;
      }
      return output;
    }
    dispose() {
      if (this.disposed) return;
      this.blocks.length = 0;
      this.sampleCount = 0;
      this.disposed = true;
    }
  }

  function deferred() {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    promise.catch(() => {});
    return { promise, resolve, reject };
  }
  function delay(ms) { return new Promise(resolve => setTimeout(resolve, Math.max(0, ms))); }
  function isLocalhost(host) { return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'; }
  function friendlyError(error) {
    if (error && error.name === 'NotAllowedError') return new Error('浏览器未授予麦克风权限。请允许麦克风后重试。');
    if (error && error.name === 'NotFoundError') return new Error('没有检测到可用麦克风。');
    if (error && error.name === 'NotReadableError') return new Error('麦克风正在被其他应用占用，或设备暂时不可用。');
    if (error && error.name === 'OverconstrainedError') return new Error('麦克风不支持请求的音频设置，请检查输入设备。');
    return error instanceof Error ? error : new Error(String(error || '麦克风初始化失败。'));
  }

  async function requestPermission(dependencies = {}) {
    const scope = dependencies.scope || globalThis;
    const nav = dependencies.navigator || scope.navigator;
    const mediaDevices = dependencies.mediaDevices || (nav && nav.mediaDevices);
    const AudioContextCtor = dependencies.AudioContextCtor || scope.AudioContext || scope.webkitAudioContext;
    const AudioWorkletNodeCtor = dependencies.AudioWorkletNodeCtor || scope.AudioWorkletNode;
    const protocol = dependencies.protocol || (scope.location && scope.location.protocol) || '';
    const hostname = dependencies.hostname || (scope.location && scope.location.hostname) || '';
    const secure = dependencies.isSecureContext !== undefined ? dependencies.isSecureContext : scope.isSecureContext;
    const localhost = protocol === 'http:' && isLocalhost(hostname);
    if (protocol === 'file:' || (!localhost && protocol !== 'https:') || secure === false) {
      throw new Error('麦克风模式需要 HTTPS 或 localhost。文件双击模式仍支持 WAV 文件收发。');
    }
    if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') throw new Error('此浏览器不支持麦克风访问。');
    if (typeof AudioContextCtor !== 'function' || typeof AudioWorkletNodeCtor !== 'function') throw new Error('此浏览器不支持所需的 Web Audio/AudioWorklet 功能，请使用桌面 Edge 或 Chrome。');

    const context = new AudioContextCtor({latencyHint:'interactive'});
    let stream = null, source = null, worklet = null, silent = null;
    try {
      // Invoke resume synchronously during the permission button's gesture.
      const resume = context.resume();
      stream = await mediaDevices.getUserMedia({
        audio: {echoCancellation:false, autoGainControl:false, noiseSuppression:false, channelCount:{ideal:1}},
        video: false
      });
      await resume;
      if (!Number.isInteger(context.sampleRate) || context.sampleRate < MIN_SAMPLE_RATE || context.sampleRate > MAX_SAMPLE_RATE) {
        throw new Error('AudioContext 采样率不在当前解调器支持的 8000–96000 Hz 范围内。');
      }
      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error('没有可用的麦克风音轨。');
      const trackSettings = typeof track.getSettings === 'function' ? {...track.getSettings()} : {};
      if (!context.audioWorklet || typeof context.audioWorklet.addModule !== 'function') throw new Error('此浏览器不支持 AudioWorklet。请更新浏览器后重试。');
      const baseURI = dependencies.baseURI || (scope.document && scope.document.baseURI);
      const workletUrl = dependencies.workletUrl || (baseURI ? new URL(WORKLET_URL, baseURI).href : WORKLET_URL);
      await context.audioWorklet.addModule(workletUrl);
      worklet = new AudioWorkletNodeCtor(context, AUDIO_PROCESSOR_NAME, {
        numberOfInputs:1, numberOfOutputs:1, outputChannelCount:[1], channelCount:2, channelCountMode:'max'
      });
      source = context.createMediaStreamSource(stream);
      silent = context.createGain();
      silent.gain.value = 0;
      source.connect(worklet);
      worklet.connect(silent);
      silent.connect(context.destination);
      return createSession({context, stream, track, trackSettings, source, worklet, silent, onEnded:dependencies.onEnded});
    } catch (error) {
      if (worklet) { try { worklet.disconnect(); } catch (_) {} }
      if (source) { try { source.disconnect(); } catch (_) {} }
      if (silent) { try { silent.disconnect(); } catch (_) {} }
      if (stream) for (const track of stream.getTracks()) { try { track.stop(); } catch (_) {} }
      try { await context.close(); } catch (_) {}
      throw friendlyError(error);
    }
  }

  function createSession({context, stream, track, trackSettings, source, worklet, silent, onEnded}) {
    let disposed = false;
    let activeRun = null;
    let runSequence = 0;
    const sampleRate = context.sampleRate;
    const onTrackEnded = () => {
      if (activeRun) activeRun.fail(new Error('麦克风连接已中断，请重新启用麦克风。'));
      void dispose();
      if (typeof onEnded === 'function') onEnded();
    };
    if (typeof track.addEventListener === 'function') track.addEventListener('ended', onTrackEnded);

    async function stopRun(run) {
      if (!run || run.stopSent) return;
      run.stopSent = true;
      try {
        worklet.port.postMessage({type:'capture-stop'});
        await Promise.race([run.flush.promise, delay(1000)]);
      } catch (_) {}
    }

    async function runLoopback(transmitSamples, transmitSampleRate, options = {}) {
      if (disposed) throw new Error('麦克风会话已关闭，请重新启用。');
      if (activeRun) throw new Error('回环测试正在进行。');
      if (!(transmitSamples instanceof Float32Array) || !transmitSamples.length) throw new Error('请先生成有效的待发送音频。');
      if (!Number.isInteger(transmitSampleRate) || transmitSampleRate < MIN_SAMPLE_RATE || transmitSampleRate > MAX_SAMPLE_RATE) throw new Error('发送音频采样率无效。');
      const preRollMs = options.preRollMs === undefined ? 300 : options.preRollMs;
      const postRollMs = options.postRollMs === undefined ? 500 : options.postRollMs;
      const maxSeconds = options.maxSeconds === undefined ? MAX_CAPTURE_SECONDS : options.maxSeconds;
      const playbackGain = Math.max(0.05, Math.min(1, Number(options.playbackGain === undefined ? 0.6 : options.playbackGain)));
      if (![preRollMs, postRollMs].every(value => Number.isFinite(value) && value >= 0) || maxSeconds <= 0 || maxSeconds > MAX_CAPTURE_SECONDS) throw new Error('回环测试的时序或时长设置无效。');
      if (context.state !== 'running') {
        try { await context.resume(); }
        catch (_) { throw new Error('AudioContext 无法启动。请保持页面在前台并重新点击测试。'); }
      }
      const buffer = new CaptureBuffer(sampleRate, maxSeconds);
      const run = {id:++runSequence, buffer, firstBlock:deferred(), flush:deferred(), ended:deferred(), failed:deferred(), stopSent:false, sourceNode:null, gainNode:null};
      run.fail = error => {
        if (run.error) return;
        run.error = error instanceof Error ? error : new Error(String(error));
        run.failed.reject(run.error);
      };
      activeRun = run;
      const onMessage = event => {
        if (activeRun !== run) return;
        const data = event.data || {};
        try {
          if (data.type === 'pcm') {
            run.buffer.append(new Float32Array(data.samples));
            run.firstBlock.resolve();
          } else if (data.type === 'capture-ready') {
            // The first PCM block, not the ready handshake, starts the 300 ms pre-roll.
          } else if (data.type === 'flush-complete') {
            run.flush.resolve();
          } else if (data.type === 'capture-error') {
            run.fail(new Error(data.message || '麦克风采集失败。'));
          }
        } catch (error) { run.fail(error); }
      };
      worklet.port.onmessage = onMessage;
      let timeoutId = null;
      try {
        worklet.port.postMessage({type:'capture-start'});
        await Promise.race([run.firstBlock.promise, run.failed.promise, delay(3000).then(() => {throw new Error('麦克风没有返回 PCM 样本，请检查输入设备。');})]);
        const audioBuffer = context.createBuffer(1, transmitSamples.length, transmitSampleRate);
        audioBuffer.copyToChannel(transmitSamples, 0);
        const playback = context.createBufferSource();
        const gain = context.createGain();
        gain.gain.value = playbackGain;
        playback.buffer = audioBuffer;
        playback.connect(gain);
        gain.connect(context.destination);
        run.sourceNode = playback;
        run.gainNode = gain;
        playback.onended = () => run.ended.resolve();
        const startAt = context.currentTime + preRollMs / 1000;
        timeoutId = setTimeout(() => run.fail(new Error('回环测试超过时长上限并已停止。')), (maxSeconds + 2) * 1000);
        playback.start(startAt);
        await Promise.race([run.ended.promise, run.failed.promise]);
        await Promise.race([delay(postRollMs), run.failed.promise]);
        await stopRun(run);
        const samples = run.buffer.toFloat32Array();
        return {samples, sampleRate, duration:samples.length / sampleRate, trackSettings:{...trackSettings}};
      } catch (error) {
        try { run.sourceNode && run.sourceNode.stop(); } catch (_) {}
        await stopRun(run);
        throw friendlyError(error);
      } finally {
        if (timeoutId !== null) clearTimeout(timeoutId);
        worklet.port.onmessage = null;
        try { run.sourceNode && run.sourceNode.disconnect(); } catch (_) {}
        try { run.gainNode && run.gainNode.disconnect(); } catch (_) {}
        run.buffer.dispose();
        if (activeRun === run) activeRun = null;
      }
    }

    async function startRecording(options = {}) {
      if (disposed) throw new Error('麦克风会话已关闭，请重新启用。');
      if (activeRun) throw new Error('麦克风采集正在进行。');
      const maxSeconds = options.maxSeconds === undefined ? MAX_CAPTURE_SECONDS : options.maxSeconds;
      if (!Number.isFinite(maxSeconds) || maxSeconds <= 0 || maxSeconds > MAX_CAPTURE_SECONDS) {
        throw new Error('录音时长上限必须大于 0 且不超过 15 秒。');
      }
      if (context.state !== 'running') {
        try { await context.resume(); }
        catch (_) { throw new Error('AudioContext 无法启动。请保持页面在前台并重新点击接收。'); }
      }

      const run = {id:++runSequence, buffer:new CaptureBuffer(sampleRate, maxSeconds), firstBlock:deferred(), flush:deferred(), failed:deferred(), stopSent:false, error:null, stopped:false};
      run.fail = error => {
        if (run.error) return;
        run.error = error instanceof Error ? error : new Error(String(error));
        run.failed.reject(run.error);
      };
      activeRun = run;
      worklet.port.onmessage = event => {
        if (activeRun !== run) return;
        const data = event.data || {};
        try {
          if (data.type === 'pcm') {
            run.buffer.append(new Float32Array(data.samples));
            run.firstBlock.resolve();
          } else if (data.type === 'flush-complete') {
            run.flush.resolve();
          } else if (data.type === 'capture-error') {
            run.fail(new Error(data.message || '麦克风采集失败。'));
          }
        } catch (error) { run.fail(error); }
      };
      worklet.port.postMessage({type:'capture-start'});
      try {
        await Promise.race([run.firstBlock.promise, run.failed.promise, delay(3000).then(() => {throw new Error('麦克风没有返回 PCM 样本，请检查输入设备。');})]);
      } catch (error) {
        await stopRun(run);
        run.buffer.dispose();
        worklet.port.onmessage = null;
        if (activeRun === run) activeRun = null;
        throw friendlyError(error);
      }

      async function stop() {
        if (run.stopped) throw new Error('麦克风采集已经停止。');
        run.stopped = true;
        await stopRun(run);
        if (run.error) throw friendlyError(run.error);
        const samples = run.buffer.toFloat32Array();
        run.buffer.dispose();
        worklet.port.onmessage = null;
        if (activeRun === run) activeRun = null;
        return {samples, sampleRate, duration:samples.length / sampleRate, trackSettings:{...trackSettings}};
      }

      async function cancel() {
        if (run.stopped) return;
        run.stopped = true;
        await stopRun(run);
        run.buffer.dispose();
        worklet.port.onmessage = null;
        if (activeRun === run) activeRun = null;
      }

      return Object.freeze({stop, cancel, failure:run.failed.promise.then(() => null, error => friendlyError(error))});
    }

    async function dispose() {
      if (disposed) return;
      disposed = true;
      if (typeof track.removeEventListener === 'function') track.removeEventListener('ended', onTrackEnded);
      if (activeRun) activeRun.fail(new Error('麦克风已关闭。'));
      await stopRun(activeRun);
      if (activeRun) activeRun.buffer.dispose();
      worklet.port.onmessage = null;
      try { for (const item of stream.getTracks()) item.stop(); } catch (_) {}
      try { source.disconnect(); } catch (_) {}
      try { worklet.disconnect(); } catch (_) {}
      try { silent.disconnect(); } catch (_) {}
      try { await context.close(); } catch (_) {}
    }

    return Object.freeze({
      get enabled() { return !disposed && track.readyState !== 'ended'; },
      trackSettings:Object.freeze({...trackSettings}),
      contextSampleRate:sampleRate,
      runLoopback,
      startRecording,
      dispose
    });
  }

  return Object.freeze({ CaptureBuffer, requestPermission, MAX_CAPTURE_SECONDS, WORKLET_URL, AUDIO_PROCESSOR_NAME });
});
