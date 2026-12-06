(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const encoder = new TextEncoder();
  const plot = WLPlot($('waveform'));
  let transmission = null;
  let generating = false;
  let receiving = false;
  let objectUrl = null;
  let receivedText = '';
  let captureSession = null;
  let captureObjectUrl = null;
  let microphoneRecording = null;
  let recordingTimer = null;
  let micBusy = false;
  const pauseForPaint = () => new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  function updateInput() {
    const text = $('message').value;
    const bytes = encoder.encode(text).length;
    const valid = text.trim().length > 0 && bytes <= WLProtocol.MAX_BYTES;
    $('byte-count').textContent = bytes + ' / 256 字节';
    $('byte-count').classList.toggle('invalid', bytes > WLProtocol.MAX_BYTES);
    $('message').setAttribute('aria-invalid', String(bytes > WLProtocol.MAX_BYTES));
    $('message-hint').textContent = bytes > WLProtocol.MAX_BYTES ? '超出长度限制，请缩短消息' : '支持中文、英文和 Emoji';
    $('duration-estimate').textContent = valid ? '预计 ' + ((12 + 9 + bytes) * 8 / WLModem.BIT_RATE + 0.24).toFixed(2) + ' s' : '';
    $('generate').disabled = !valid || generating;
    $('receive-generated').disabled = !transmission || generating || receiving;
    micControls();
    if (transmission && !generating) {
      const changed = text !== transmission.original;
      $('send-status').className = 'status-text' + (changed ? '' : ' success');
      $('send-status').textContent = changed ? '输入已更改；下方音频仍是上一次生成的内容。' : '音频已生成。可以试听、下载，或在右侧接收。';
    }
  }
  async function generate() {
    if (generating || micBusy) return;
    generating = true;
    const text = $('message').value;
    updateInput();
    $('generate').querySelector('span').textContent = '正在生成…';
    $('send-status').textContent = '正在将消息编码为声音…';
    $('send-status').className = 'status-text';
    await pauseForPaint();
    try {
      const audio = WLModem.encode(text);
      const buffer = WLWav.encode(audio.samples, audio.sampleRate);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      objectUrl = URL.createObjectURL(new Blob([buffer], {type:'audio/wav'}));
      transmission = {...audio, buffer, original:text};
      $('download').href = objectUrl;
      $('audio-player').src = objectUrl;
      $('audio-player').volume = 0.2;
      $('audio-description').textContent = (buffer.byteLength / 1024).toFixed(1) + ' KiB · ' + audio.duration.toFixed(2) + ' s · PCM 16-bit';
      $('audio-output').hidden = false;
      $('waveform-empty').hidden = true;
      $('stat-duration').replaceChildren(document.createTextNode(audio.duration.toFixed(2)), unit('s'));
      $('stat-rate').replaceChildren(document.createTextNode(String(audio.sampleRate / 1000)), unit('kHz'));
      $('stat-bytes').replaceChildren(document.createTextNode(String(audio.byteLength)), unit('bytes'));
      $('stat-crc').textContent = audio.crc;
      plot.setAudio(audio);
    } catch (error) {
      $('send-status').className = 'status-text error';
      $('send-status').textContent = error.message;
    } finally {
      generating = false;
      $('generate').querySelector('span').textContent = '生成音频';
      updateInput();
    }
  }
  function unit(text) {const small = document.createElement('small'); small.textContent = text; return small;}
  function setMicStatus(text, state='idle') {
    const panel = $('loopback-panel');
    if (panel) panel.dataset.state = state;
    $('mic-status').textContent = text;
    $('mic-status').className = 'status-text' + (state === 'error' ? ' error' : state === 'success' ? ' success' : '');
  }
  function revealMobileReceiveResult() {
    if (window.matchMedia('(max-width: 620px)').matches) {
      $('receive-panel').scrollIntoView({behavior:'smooth', block:'start'});
    }
  }
  function micControls() {
    const enabled = Boolean(captureSession && captureSession.enabled);
    $('mic-enable').hidden = enabled;
    $('mic-enable').disabled = micBusy;
    $('mic-disable').hidden = !enabled;
    const taskBusy = micBusy || receiving || Boolean(microphoneRecording);
    $('mic-disable').disabled = taskBusy && !captureSession;
    const recording = Boolean(microphoneRecording);
    $('mic-test').disabled = !enabled || taskBusy || generating || !transmission;
    $('mic-receive-start').disabled = !enabled || taskBusy || generating;
    $('mic-receive-stop').hidden = !recording;
    $('mic-receive-stop').disabled = !recording || micBusy;
    const text = $('message').value;
    const validMessage = text.trim().length > 0 && encoder.encode(text).length <= WLProtocol.MAX_BYTES;
    $('generate').disabled = generating || taskBusy || !validMessage;
    $('receive-generated').disabled = !transmission || generating || taskBusy;
    $('choose-file').disabled = taskBusy;
    $('wav-file').disabled = taskBusy;
  }
  function describeTrack(settings, contextRate) {
    const yesNo = value => value === true ? '开' : value === false ? '关' : '未知';
    $('capture-context-rate').replaceChildren(document.createTextNode((contextRate / 1000).toFixed(1)), unit('kHz'));
    $('capture-track-rate').replaceChildren(document.createTextNode(Number.isFinite(settings.sampleRate) ? (settings.sampleRate / 1000).toFixed(1) : '未知'), ...(Number.isFinite(settings.sampleRate) ? [unit('kHz')] : []));
    const channel = Number.isFinite(settings.channelCount) ? settings.channelCount + ' 声道' : '声道未知';
    const flags = 'AEC ' + yesNo(settings.echoCancellation) + ' · AGC ' + yesNo(settings.autoGainControl) + ' · 降噪 ' + yesNo(settings.noiseSuppression);
    $('mic-settings').textContent = channel + ' · 浏览器请求关闭音频处理；实际设置：' + flags + '。系统/驱动增强不受网页约束控制。';
    $('capture-constraints').textContent = 'track.getSettings()：采样率 ' + (settings.sampleRate || '未知') + ' Hz，声道 ' + (settings.channelCount || '未知') + '，AEC ' + yesNo(settings.echoCancellation) + '，AGC ' + yesNo(settings.autoGainControl) + '，降噪 ' + yesNo(settings.noiseSuppression) + '。AudioWorklet 输出以 AudioContext.sampleRate=' + contextRate + ' Hz 解调。' + ((settings.echoCancellation === true || settings.autoGainControl === true || settings.noiseSuppression === true) ? ' 有浏览器音频处理仍开启；Windows 麦克风增强/驱动处理也可能改变信号。' : ' 设置未报告开启，但系统级增强仍可能影响信号。');
  }
  function showCaptureDiagnostics(capture, diag) {
    $('mic-diagnostics').hidden = false;
    WLCapturePlot.waveform($('capture-waveform'), capture.samples, capture.sampleRate);
    WLCapturePlot.energy($('capture-energy'), diag.energyTrace);
    $('capture-duration').textContent = capture.duration.toFixed(2) + ' s';
    describeTrack(capture.trackSettings, capture.sampleRate);
    $('capture-level').textContent = diag.peak.toFixed(3) + ' / ' + diag.rms.toFixed(3);
    $('capture-snr').textContent = diag.estimatedSnrDb === null ? '不可估计' : diag.estimatedSnrDb.toFixed(1) + ' dB';
  }
  function clearCaptureDownload() {
    if (captureObjectUrl) URL.revokeObjectURL(captureObjectUrl);
    captureObjectUrl = null;
    $('capture-download').removeAttribute('href');
    $('capture-download').hidden = true;
  }
  function prepareCaptureDownload(capture) {
    const wav = WLWav.encode(capture.samples, capture.sampleRate);
    captureObjectUrl = URL.createObjectURL(new Blob([wav], {type:'audio/wav'}));
    $('capture-download').href = captureObjectUrl;
    $('capture-download').hidden = false;
  }
  function loopbackFailureMessage(error, diag) {
    const score = Number.isFinite(error.bestSyncScore)
      ? '最高同步分 ' + (error.bestSyncScore * 100).toFixed(1) + '%（同步阈值 ' + Math.round(WLModem.SYNC_THRESHOLD * 100) + '%）。'
      : '';
    const reason = error.code === 'NO_SYNC' ? '录音中未找到完整的消息同步序列。'
      : error.code === 'CRC_FAILURE' ? '已找到同步序列，但数据帧未通过 CRC 校验。'
        : (error.message || '回环失败。');
    let nextStep = '';
    if (error.code === 'NO_SYNC') nextStep = '请确认声音从扬声器播放，并检查音量、麦克风位置及系统音频增强。';
    if (error.code === 'CRC_FAILURE') nextStep = '请保持正常播放速度，减小环境噪声后重试。';
    const level = diag ? '峰值/RMS ' + diag.peak.toFixed(3) + ' / ' + diag.rms.toFixed(3) + '。' : '';
    return [reason, score, level, nextStep].filter(Boolean).join(' ');
  }
  function clearCaptureDiagnostics() {
    $('mic-diagnostics').hidden = true;
    clearCaptureDownload();
  }
  async function enableMic() {
    if (captureSession || micBusy) return;
    micBusy = true; micControls(); setMicStatus('正在请求麦克风权限…','busy');
    try {
      captureSession = await WLCapture.requestPermission({onEnded:() => {
        captureSession = null;
        micBusy = false;
        microphoneRecording = null;
        if (recordingTimer !== null) clearTimeout(recordingTimer);
        recordingTimer = null;
        clearCaptureDiagnostics();
        micControls();
        setMicStatus('麦克风连接已中断，请重新启用。', 'error');
      }});
      describeTrack(captureSession.trackSettings, captureSession.contextSampleRate);
      setMicStatus('麦克风已启用。扬声器应可听见；先生成消息，再运行回环测试。','success');
    } catch (error) {
      setMicStatus(error.message || '麦克风启用失败。', 'error');
    } finally { micBusy = false; micControls(); }
  }
  async function disableMic() {
    if (micBusy && !captureSession) return;
    micBusy = true; micControls();
    const current = captureSession; captureSession = null;
    if (recordingTimer !== null) clearTimeout(recordingTimer);
    recordingTimer = null;
    const recording = microphoneRecording; microphoneRecording = null;
    if (recording) await recording.cancel();
    clearCaptureDiagnostics();
    if (current) await current.dispose();
    setMicStatus('麦克风已关闭。本机录音数据已清除。','idle');
    micBusy = false; micControls();
  }
  async function runLoopback() {
    if (!captureSession || !captureSession.enabled || !transmission || micBusy || generating || receiving || microphoneRecording) return;
    const session = captureSession;
    micBusy = true;
    clearCaptureDiagnostics();
    receivedText = '';
    $('received-text').textContent = ''; $('receive-meta').textContent = ''; $('receive-result').hidden = true;
    setReceiveState('idle'); $('receive-status').textContent = '';
    setMicStatus('开始捕获麦克风 PCM；300 ms 后播放，结束后再录 500 ms…','busy');
    let captured = null;
    try {
      await pauseForPaint();
      if (captureSession !== session) return;
      const capture = await session.runLoopback(transmission.samples, transmission.sampleRate, {preRollMs:300,postRollMs:500,maxSeconds:15,playbackGain:Number($('playback-volume').value)});
      if (captureSession !== session) return;
      captured = capture;
      const decoded = WLModem.decode(capture.samples, capture.sampleRate);
      const diag = WLModem.diagnose(capture.samples, capture.sampleRate, decoded);
      showCaptureDiagnostics(capture, diag);
      const txBytes = encoder.encode(transmission.original);
      const rxBytes = encoder.encode(decoded.text);
      const identical = txBytes.length === rxBytes.length && txBytes.every((byte,i)=>byte===rxBytes[i]);
      const clockCorrection = Math.abs(decoded.sampleRateCorrectionPercent || 0) >= 0.025
        ? ' · 时钟校正 ' + (decoded.sampleRateCorrectionPercent > 0 ? '+' : '') + decoded.sampleRateCorrectionPercent.toFixed(2) + '%'
        : '';
      receivedText = decoded.text;
      $('received-text').textContent = decoded.text;
      $('receive-meta').textContent = decoded.byteLength + ' bytes · CRC ' + decoded.crc + ' · 捕获 ' + (capture.sampleRate/1000).toFixed(1) + ' kHz · 同步 ' + (decoded.syncScore*100).toFixed(1) + '%' + clockCorrection;
      $('receive-result').hidden = false;
      setReceiveState('success');
      $('receive-status').textContent = identical ? '真实麦克风回环成功：恢复文本与发送文本逐字节一致。' : '消息已通过 CRC，但与当前发送文本不同；请确认期间未更改消息。';
      setMicStatus(identical ? '回环成功。结果来自麦克风捕获的 PCM 样本。' : '收到有效帧，但发送和接收文本不同。', identical ? 'success' : 'error');
      revealMobileReceiveResult();
    } catch (error) {
      if (captureSession !== session) return;
      let message = loopbackFailureMessage(error, null);
      if (captured?.samples.length) {
        try {
          const diag = WLModem.diagnose(captured.samples, captured.sampleRate);
          showCaptureDiagnostics(captured, diag);
          message = loopbackFailureMessage(error, diag);
          prepareCaptureDownload(captured);
        } catch (_) {
          message += ' 本次采集无法导出。';
        }
      }
      setMicStatus(message, 'error');
    } finally {
      if (captureSession === session) { micBusy = false; micControls(); }
    }
  }
  async function startMicrophoneReceive() {
    if (!captureSession || !captureSession.enabled || micBusy || receiving || microphoneRecording) return;
    const session = captureSession;
    micBusy = true;
    clearCaptureDiagnostics();
    receivedText = '';
    $('received-text').textContent = '';
    $('receive-meta').textContent = '';
    $('receive-result').hidden = true;
    setReceiveState('idle');
    $('receive-status').textContent = '';
    setMicStatus('正在启动麦克风接收…','busy');
    micControls();
    try {
      const controller = await session.startRecording({maxSeconds:15});
      if (captureSession !== session) { await controller.cancel(); return; }
      microphoneRecording = controller;
      setMicStatus('正在监听。请在另一台设备播放消息，播放结束后点击「停止并解码」。','success');
      recordingTimer = setTimeout(() => { void stopMicrophoneReceive(true); }, 14500);
      controller.failure.then(error => {
        if (!error || microphoneRecording !== controller) return;
        microphoneRecording = null;
        micBusy = true;
        if (recordingTimer !== null) clearTimeout(recordingTimer);
        recordingTimer = null;
        micControls();
        void controller.cancel().finally(() => {
          micBusy = false;
          if (captureSession === session) setMicStatus(error.message + ' 请重新开始接收。','error');
          micControls();
        });
      });
    } catch (error) {
      setMicStatus(error.message || '启动麦克风接收失败。','error');
    } finally {
      micBusy = false;
      micControls();
    }
  }
  async function stopMicrophoneReceive(timedOut = false) {
    const controller = microphoneRecording;
    const session = captureSession;
    if (!controller || !session || micBusy) return;
    microphoneRecording = null;
    if (recordingTimer !== null) clearTimeout(recordingTimer);
    recordingTimer = null;
    micBusy = true;
    micControls();
    setMicStatus(timedOut ? '接收时限已到，正在解码已捕获的数据…' : '正在停止采集并解码…','busy');
    let captured = null;
    try {
      captured = await controller.stop();
      const decoded = WLModem.decode(captured.samples, captured.sampleRate);
      const diag = WLModem.diagnose(captured.samples, captured.sampleRate, decoded);
      showCaptureDiagnostics(captured, diag);
      const correction = Math.abs(decoded.sampleRateCorrectionPercent || 0) >= 0.025
        ? ' · 时钟校正 ' + (decoded.sampleRateCorrectionPercent > 0 ? '+' : '') + decoded.sampleRateCorrectionPercent.toFixed(2) + '%'
        : '';
      receivedText = decoded.text;
      $('received-text').textContent = decoded.text;
      $('receive-meta').textContent = decoded.byteLength + ' bytes · CRC ' + decoded.crc + ' · 捕获 ' + (captured.sampleRate / 1000).toFixed(1) + ' kHz · 同步 ' + (decoded.syncScore * 100).toFixed(1) + '%' + correction;
      $('receive-result').hidden = false;
      setReceiveState('success');
      $('receive-status').textContent = '双设备声学接收成功。结果来自本机麦克风捕获的 PCM 样本。';
      setMicStatus('消息已完整解码。可以在接收结果中核对文本、CRC 和时钟校正量。','success');
      revealMobileReceiveResult();
    } catch (error) {
      receivedText = '';
      $('received-text').textContent = '';
      $('receive-meta').textContent = '';
      $('receive-result').hidden = true;
      setReceiveState('idle');
      const message = loopbackFailureMessage(error, null);
      if (captured?.samples.length) {
        const diag = WLModem.diagnose(captured.samples, captured.sampleRate);
        showCaptureDiagnostics(captured, diag);
        prepareCaptureDownload(captured);
        setMicStatus(loopbackFailureMessage(error, diag),'error');
      } else {
        setMicStatus(message,'error');
      }
    } finally {
      micBusy = false;
      micControls();
    }
  }
  $('mic-enable').addEventListener('click', enableMic);
  $('mic-disable').addEventListener('click', disableMic);
  $('mic-test').addEventListener('click', runLoopback);
  $('mic-receive-start').addEventListener('click', startMicrophoneReceive);
  $('mic-receive-stop').addEventListener('click', () => stopMicrophoneReceive(false));
  $('playback-volume').addEventListener('input', () => { $('playback-volume-value').textContent = Math.round(Number($('playback-volume').value)*100) + '%'; });
  window.addEventListener('pagehide', event => {
    if (captureSession) void disableMic();
    if (!event.persisted && objectUrl) URL.revokeObjectURL(objectUrl);
  });
  function setReceiveState(state) {
    receiving = state === 'busy';
    $('receive-panel').dataset.state = state;
    $('receive-feedback').setAttribute('aria-busy', String(receiving));
    $('choose-file').disabled = receiving;
    $('wav-file').disabled = receiving;
    $('receive-generated').disabled = receiving || generating || micBusy || !transmission;
    micControls();
  }
  async function receive(bufferProvider, filename) {
    if (receiving) return;
    setReceiveState('busy');
    receivedText = '';
    $('received-text').textContent = '';
    $('receive-meta').textContent = '';
    $('receive-result').hidden = true;
    $('receive-status').textContent = '正在读取并解调：' + filename;
    await pauseForPaint();
    try {
      const buffer = await bufferProvider();
      const audio = WLWav.decode(buffer);
      const result = WLModem.decode(audio.samples, audio.sampleRate);
      receivedText = result.text;
      $('received-text').textContent = result.text;
      const clockCorrection = Math.abs(result.sampleRateCorrectionPercent || 0) >= 0.025
        ? ' · 时钟校正 ' + (result.sampleRateCorrectionPercent > 0 ? '+' : '') + result.sampleRateCorrectionPercent.toFixed(2) + '%'
        : '';
      $('receive-meta').textContent = result.byteLength + ' bytes · CRC ' + result.crc + ' · ' + (audio.sampleRate / 1000) + ' kHz' + clockCorrection;
      $('receive-result').hidden = false;
      $('receive-status').textContent = '已接收 ' + filename + ' · ' + audio.duration.toFixed(2) + ' s';
      setReceiveState('success');
    } catch (error) {
      $('receive-status').textContent = error.message || '接收失败，请检查文件后重试。';
      setReceiveState('error');
    }
  }
  function loadFile(file) {
    if (!file || receiving || micBusy) return;
    receive(async () => {
      if (file.size > WLWav.MAX_FILE_BYTES) throw new Error('WAV 文件不能超过 16 MiB，请选择更小的文件。');
      return file.arrayBuffer();
    }, file.name);
  }
  $('message').addEventListener('input', updateInput);
  document.querySelectorAll('[data-preset]').forEach(button => button.addEventListener('click', () => {
    $('message').value = button.dataset.preset; updateInput(); $('message').focus();
  }));
  $('generate').addEventListener('click', generate);
  $('choose-file').addEventListener('click', () => $('wav-file').click());
  $('wav-file').addEventListener('change', event => {loadFile(event.target.files[0]); event.target.value = '';});
  $('receive-generated').addEventListener('click', () => {
    if (!transmission) return;
    const buffer = transmission.buffer;
    receive(async () => buffer, 'wave-lab-message.wav');
  });
  const zone = $('drop-zone');
  let dragDepth = 0;
  zone.addEventListener('dragenter', event => {event.preventDefault(); dragDepth++; zone.classList.add('dragging');});
  zone.addEventListener('dragover', event => event.preventDefault());
  zone.addEventListener('dragleave', event => {event.preventDefault(); if (--dragDepth <= 0) {dragDepth = 0; zone.classList.remove('dragging');}});
  zone.addEventListener('drop', event => {
    event.preventDefault(); dragDepth = 0; zone.classList.remove('dragging'); loadFile(event.dataTransfer.files[0]);
  });
  // Prevent an accidental drop outside the target from navigating away from the workbench.
  window.addEventListener('dragover', event => {if ([...event.dataTransfer.types].includes('Files')) event.preventDefault();});
  window.addEventListener('drop', event => {if ([...event.dataTransfer.types].includes('Files')) event.preventDefault();});
  $('copy-message').addEventListener('click', async () => {
    try {
      if (!receivedText) return;
      await navigator.clipboard.writeText(receivedText);
      $('receive-status').textContent = '已复制恢复的消息。';
    } catch (_) { $('receive-status').textContent = '浏览器未允许自动复制，请选中消息手动复制。'; }
  });
  function setDetail(detail) {
    $('view-full').classList.toggle('selected', !detail); $('view-full').setAttribute('aria-pressed', String(!detail));
    $('view-detail').classList.toggle('selected', detail); $('view-detail').setAttribute('aria-pressed', String(detail));
    plot.setDetail(detail);
  }
  $('view-full').addEventListener('click', () => setDetail(false));
  $('view-detail').addEventListener('click', () => setDetail(true));
  updateInput();
  micControls();
})();
