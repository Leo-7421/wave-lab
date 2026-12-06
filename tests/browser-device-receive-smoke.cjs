const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const Modem = require('../src/modem.js');
const Wav = require('../src/wav.js');
const {chromium} = require(process.env.WAVE_LAB_PLAYWRIGHT || 'playwright');

function stretch(samples, factor) {
  const output = new Float32Array(Math.round(samples.length * factor));
  for (let i = 0; i < output.length; i++) {
    const position = i / factor;
    const left = Math.floor(position);
    const right = Math.min(samples.length - 1, left + 1);
    const fraction = position - left;
    output[i] = samples[left] * (1 - fraction) + samples[right] * fraction;
  }
  return output;
}

(async () => {
  const qaDirectory = path.join(__dirname, '../.qa');
  await fs.mkdir(qaDirectory, {recursive:true});
  const signalFile = path.join(qaDirectory, 'virtual-microphone-message.wav');
  const text = '双设备接收独立验证 🌊';
  const encoded = Modem.encode(text);
  const preRoll = Math.round(encoded.sampleRate * 2);
  const stretched = stretch(encoded.samples, 1.005);
  const samples = new Float32Array(preRoll + stretched.length + encoded.sampleRate * 3);
  samples.set(stretched, preRoll);
  await fs.writeFile(signalFile, Buffer.from(Wav.encode(samples, encoded.sampleRate)));

  const launchOptions = {
    headless:true,
    args:[
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${signalFile}`
    ]
  };
  if (process.env.WAVE_LAB_BROWSER) launchOptions.channel = process.env.WAVE_LAB_BROWSER;
  const browser = await chromium.launch(launchOptions);
  try {
    const context = await browser.newContext({permissions:['microphone'], viewport:{width:390,height:844}});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(process.env.WAVE_LAB_URL || 'http://127.0.0.1:8768');
    await page.locator('#message').fill('接收端本机文本与发射内容不同');
    await page.locator('#mic-enable').click();
    await page.waitForFunction(() => document.querySelector('#mic-disable').hidden === false);
    await page.locator('#mic-receive-start').click();
    await page.waitForFunction(() => document.querySelector('#mic-receive-stop').hidden === false);
    await page.waitForTimeout(7000);
    await page.locator('#mic-receive-stop').click();
    await page.waitForFunction(() => document.querySelector('#receive-panel').dataset.state === 'success');
    await page.waitForFunction(() => document.querySelector('#receive-panel').getBoundingClientRect().top < 120);
    assert.equal(await page.locator('#received-text').innerText(), text);
    assert.match(await page.locator('#receive-meta').innerText(), /CRC/);
    assert.match(await page.locator('#receive-meta').innerText(), /时钟校正/);
    assert.match(await page.locator('#receive-status').innerText(), /双设备声学接收成功/);
    assert.equal(await page.locator('#capture-download').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('PASS: independent receiver decoded prerecorded acoustic PCM, recovered exact UTF-8, and passed CRC without using local sender state.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
