/* Real waveform plot: sample extrema for the overview, samples for detail. */
(function (root) {
  'use strict';
  root.WLPlot = function (canvas) {
    const context = canvas.getContext('2d');
    let audio = null;
    let detail = false;
    let pending = false;
    function schedule() {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {pending = false; draw();});
    }
    function draw() {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = Math.min(root.devicePixelRatio || 1, 3);
      const width = Math.round(rect.width * dpr), height = Math.round(rect.height * dpr);
      if (canvas.width !== width || canvas.height !== height) {canvas.width = width; canvas.height = height;}
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = rect.width, h = rect.height, left = 29, right = w - 12, top = 10, bottom = h - 26;
      const mid = (top + bottom) / 2, scale = (bottom - top) / 2;
      context.clearRect(0, 0, w, h);
      context.lineWidth = 1; context.font = (root.innerWidth <= 620 ? '10px' : '9px') + ' Consolas, monospace';
      context.textAlign = 'right'; context.textBaseline = 'middle';
      for (const value of [-1, 0, 1]) {
        const y = mid - value * scale;
        context.strokeStyle = value ? '#edf1e7' : '#dfe7d6'; context.beginPath(); context.moveTo(left,y); context.lineTo(right,y); context.stroke();
        context.fillStyle = '#65735f'; context.fillText(String(value), left - 9, y);
      }
      const begin = audio && detail ? Math.round(audio.sampleRate * 0.12) : 0;
      const finish = !audio ? 0 : detail ? Math.min(audio.samples.length, begin + Math.round(audio.sampleRate * 0.04)) : audio.samples.length;
      const duration = audio ? (finish - begin) / audio.sampleRate : 1;
      for (let i = 0; i <= 5; i++) {
        const x = left + (right - left) * i / 5;
        context.strokeStyle = '#edf1e7'; context.beginPath(); context.moveTo(x,top); context.lineTo(x,bottom); context.stroke();
        context.textAlign = i === 0 ? 'left' : i === 5 ? 'right' : 'center';
        context.fillStyle = '#65735f';
        const label = !audio ? '' : detail ? (duration * 1000 * i / 5).toFixed(0) + ' ms' : (duration * i / 5).toFixed(2) + ' s';
        context.fillText(label, x, h - 8);
      }
      if (!audio) return;
      const samples = audio.samples;
      context.strokeStyle = '#67906b'; context.lineWidth = detail ? 1.25 : 1;
      if (detail) {
        context.beginPath();
        for (let i = begin; i < finish; i++) {
          const x = left + (i - begin) / Math.max(1, finish - begin - 1) * (right - left);
          const y = mid - samples[i] * scale;
          if (i === begin) context.moveTo(x,y); else context.lineTo(x,y);
        }
        context.stroke();
      } else {
        const columns = Math.floor(right - left);
        context.beginPath();
        for (let x = 0; x < columns; x++) {
          const start = Math.floor(begin + x * (finish - begin) / columns);
          const end = Math.max(start + 1, Math.floor(begin + (x + 1) * (finish - begin) / columns));
          let min = 1, max = -1;
          for (let i = start; i < end && i < finish; i++) {min = Math.min(min,samples[i]); max = Math.max(max,samples[i]);}
          context.moveTo(left + x + 0.5, mid - max * scale); context.lineTo(left + x + 0.5, mid - min * scale);
        }
        context.stroke();
      }
    }
    if (typeof ResizeObserver === 'function') new ResizeObserver(schedule).observe(canvas);
    root.addEventListener('resize', schedule);
    schedule();
    return { setAudio(value) {audio = value; schedule();}, setDetail(value) {detail = value; schedule();} };
  };
})(globalThis);
