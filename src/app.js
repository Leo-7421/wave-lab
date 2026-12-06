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
    if (transmission && !generating) {
      const changed = text !== transmission.original;
      $('send-status').className = 'status-text' + (changed ? '' : ' success');
      $('send-status').textContent = changed ? '输入已更改；下方音频仍是上一次生成的内容。' : '音频已生成。可以试听、下载，或在右侧接收。';
    }
  }
  async function generate() {
    if (generating) return;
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
  function setReceiveState(state) {
    receiving = state === 'busy';
    $('receive-panel').dataset.state = state;
    $('receive-feedback').setAttribute('aria-busy', String(receiving));
    $('choose-file').disabled = receiving;
    $('wav-file').disabled = receiving;
    $('receive-generated').disabled = receiving || generating || !transmission;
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
      $('receive-meta').textContent = result.byteLength + ' bytes · CRC ' + result.crc + ' · ' + (audio.sampleRate / 1000) + ' kHz';
      $('receive-result').hidden = false;
      $('receive-status').textContent = '已接收 ' + filename + ' · ' + audio.duration.toFixed(2) + ' s';
      setReceiveState('success');
    } catch (error) {
      $('receive-status').textContent = error.message || '接收失败，请检查文件后重试。';
      setReceiveState('error');
    }
  }
  function loadFile(file) {
    if (!file || receiving) return;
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
  window.addEventListener('pagehide', () => {if (objectUrl) URL.revokeObjectURL(objectUrl);});
  updateInput();
})();
