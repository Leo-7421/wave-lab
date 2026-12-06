const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const Wav = require('../src/wav.js');
const {chromium} = require(process.env.WAVE_LAB_PLAYWRIGHT || 'playwright');

(async () => {
  const qaDirectory = path.join(__dirname, '../.qa');
  await fs.mkdir(qaDirectory, {recursive:true});
  const silenceFile = path.join(qaDirectory, 'virtual-microphone-silence.wav');
  const silence = Wav.encode(new Float32Array(48000 * 10), 48000);
  await fs.writeFile(silenceFile, Buffer.from(silence));

  const launchOptions = {
    headless:true,
    args:[
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${silenceFile}`
    ]
  };
  if (process.env.WAVE_LAB_BROWSER) launchOptions.channel = process.env.WAVE_LAB_BROWSER;
  const browser = await chromium.launch(launchOptions);
  try {
    const context = await browser.newContext({permissions:['microphone'], viewport:{width:1440,height:1100}});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(process.env.WAVE_LAB_URL || 'http://127.0.0.1:8765');
    await page.locator('#generate').click();
    await page.locator('#mic-enable').click();
    await page.waitForFunction(() => document.querySelector('#mic-disable').hidden === false);
    assert.equal(await page.locator('#mic-test').isDisabled(), false);
    assert.match(await page.locator('#mic-settings').innerText(), /AEC/);

    await page.locator('#mic-test').click();
    await page.waitForFunction(
      () => document.querySelector('#loopback-panel').dataset.state === 'error',
      null,
      {timeout:12000}
    );
    assert.equal(await page.locator('#receive-result').isVisible(), false);
    assert.equal(await page.locator('#mic-diagnostics').isVisible(), true);
    assert.match(await page.locator('#mic-status').innerText(), /未找到|同步|音频/);
    assert.match(await page.locator('#capture-context-rate').innerText(), /kHz/);
    assert.match(await page.locator('#capture-track-rate').innerText(), /kHz/);
    assert.equal(await page.locator('#capture-snr').innerText(), '不可估计');
    assert.ok(await page.locator('#capture-waveform').evaluate(canvas => canvas.width > 0 && canvas.height > 0));
    assert.ok(await page.locator('#capture-energy').evaluate(canvas => canvas.width > 0 && canvas.height > 0));
    await page.screenshot({path:path.join(qaDirectory, 'mic-diagnostics.png'), fullPage:true});

    await page.locator('#mic-disable').click();
    await page.waitForFunction(() => document.querySelector('#mic-disable').hidden === true);
    assert.equal(await page.locator('#mic-enable').isVisible(), true);
    assert.deepEqual(errors, []);
    console.log('PASS: virtual microphone permission/capture, sample-rate diagnostics, safe failure, no false decode, and device cleanup. This is not physical acoustic validation.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
