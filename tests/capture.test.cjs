const test = require('node:test');
const assert = require('node:assert/strict');
const { CaptureBuffer, requestPermission } = require('../src/capture.js');

test('concatenates real PCM blocks in order and preserves a final partial block', () => {
  const buffer = new CaptureBuffer(48000, 1);
  buffer.append(Float32Array.from([0.1, 0.2, 0.3]));
  buffer.append(Float32Array.from([0.4, 0.5]));
  assert.deepEqual(buffer.toFloat32Array(), Float32Array.from([0.1, 0.2, 0.3, 0.4, 0.5]));
});
test('keeps copied capture blocks independent from worklet-owned buffers', () => {
  const block = Float32Array.from([0.25, -0.25]);
  const buffer = new CaptureBuffer(48000, 1);
  buffer.append(block);
  block.fill(0);
  assert.deepEqual(buffer.toFloat32Array(), Float32Array.from([0.25, -0.25]));
});
test('rejects sample blocks that would exceed the configured capture duration', () => {
  const buffer = new CaptureBuffer(8000, 0.01);
  buffer.append(new Float32Array(40));
  assert.throws(() => buffer.append(new Float32Array(41)), /录音时长/);
});
test('dispose is idempotent, releases retained blocks and prevents reuse', () => {
  const buffer = new CaptureBuffer(48000, 1);
  buffer.append(Float32Array.from([1, 2]));
  buffer.dispose(); buffer.dispose();
  assert.equal(buffer.sampleCount, 0);
  assert.deepEqual(buffer.toFloat32Array(), new Float32Array(0));
  assert.throws(() => buffer.append(new Float32Array([1])), /已释放/);
});
test('rejects invalid sample rates and non-float blocks', () => {
  assert.throws(() => new CaptureBuffer(7000, 1), /采样率/);
  const buffer = new CaptureBuffer(48000, 1);
  assert.throws(() => buffer.append(new Int16Array([1, 2])), /Float32Array/);
});

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {resolve = res; reject = rej;});
  return {promise, resolve, reject};
}
function makePlatform({contextRate=44100, trackRate=48000, playbackFails=false, addModuleFails=false}={}) {
  const calls = [];
  const settings = {sampleRate:trackRate, channelCount:1, echoCancellation:false, autoGainControl:false, noiseSuppression:false};
  const track = {
    stopped:0, handlers:{}, getSettings:() => settings,
    addEventListener(name,fn){this.handlers[name]=fn;}, removeEventListener(name){delete this.handlers[name];},
    stop(){this.stopped++;}
  };
  const stream = {getAudioTracks:()=>[track], getTracks:()=>[track]};
  class Port {
    constructor(){this.onmessage=null;}
    postMessage(message){
      calls.push(message.type);
      if(message.type==='capture-start') setTimeout(()=>this.onmessage?.({data:{type:'pcm', samples:Float32Array.from([0.25,0.5,-0.25]).buffer}}),0);
      if(message.type==='capture-flush' || message.type==='capture-stop') setTimeout(()=>this.onmessage?.({data:{type:'flush-complete'}}),0);
      
    }
  }
  class WorkletNode {
    constructor(){this.port=new Port();this.connections=[];}
    connect(target){this.connections.push(target);}
    disconnect(){this.disconnected=true;}
  }
  let lastContext;
  class AudioContext {
    constructor(){lastContext=this;this.sampleRate=contextRate;this.currentTime=1;this.destination={};this.state='running';this.audioWorklet={addModule:async()=>{if(addModuleFails)throw new Error('worklet load failed');}};this.closed=0;}
    resume(){return Promise.resolve();}
    close(){this.closed++;this.state='closed';return Promise.resolve();}
    createMediaStreamSource(){return {connect(target){calls.push('source-connect');this.target=target;},disconnect(){calls.push('source-disconnect');}};}
    createGain(){return {gain:{value:1},connect(){},disconnect(){}};}
    createBuffer(channels,length,rate){return {channels,length,sampleRate:rate,data:new Float32Array(length),copyToChannel(data){this.data.set(data);}};}
    createBufferSource(){return {buffer:null,onended:null,connect(){},disconnect(){},start(when){calls.push({type:'playback-scheduled',when,rate:this.buffer.sampleRate,first:this.buffer.data[0]});if(playbackFails)throw new Error('playback start denied');setTimeout(()=>this.onended?.(),0);},stop(){calls.push('playback-stop');}};}
  }
  const mediaDevices={getUserMedia:async constraints=>{calls.push(constraints);return stream;}};
  const deps={mediaDevices,AudioContextCtor:AudioContext,AudioWorkletNodeCtor:WorkletNode,isSecureContext:true,protocol:'https:',workletUrl:'/src/capture-worklet.js'};
  return {deps,calls,track,settings,AudioContext,get lastContext(){return lastContext;}};
}

test('requests disabled browser DSP, records actual track settings and uses AudioContext sample rate for PCM', async () => {
  const env=makePlatform({contextRate:44100,trackRate:48000});
  const session=await requestPermission(env.deps);
  assert.equal(session.contextSampleRate,44100);
  assert.equal(session.trackSettings.sampleRate,48000);
  const constraints=env.calls[0].audio;
  assert.equal(constraints.echoCancellation,false);
  assert.equal(constraints.autoGainControl,false);
  assert.equal(constraints.noiseSuppression,false);
  assert.deepEqual(constraints.channelCount,{ideal:1});
  await session.dispose();
});
test('requires HTTPS or localhost before asking for microphone permission', async () => {
  const env=makePlatform();
  env.deps.protocol='file:';
  await assert.rejects(requestPermission(env.deps),/HTTPS|localhost/);
  assert.equal(env.calls.length,0);
});
test('a single run starts capture, plays audio, returns Float32 PCM at context rate and keeps session enabled', async () => {
  const env=makePlatform({contextRate:44100,trackRate:48000});
  const session=await requestPermission(env.deps);
  const result=await session.runLoopback(Float32Array.from([0.5,0.25]),48000,{postRollMs:0,maxSeconds:1});
  assert.equal(result.sampleRate,44100);
  assert.equal(result.trackSettings.sampleRate,48000);
  assert.deepEqual(result.samples,Float32Array.from([0.25,0.5,-0.25]));
  assert.deepEqual(env.calls.filter(c=>typeof c==='string').slice(-2),['capture-start','capture-stop']);
  const scheduled=env.calls.find(c=>c && c.type==='playback-scheduled');
  assert.equal(scheduled.when,1.3); assert.equal(scheduled.rate,48000); assert.equal(scheduled.first,0.5);
  assert.equal(env.track.stopped,0);
  await session.dispose();
  assert.equal(env.track.stopped,1);
});
test('independent recording starts capture and returns PCM only when the user stops it', async () => {
  const env=makePlatform({contextRate:44100,trackRate:48000});
  const session=await requestPermission(env.deps);
  const recording=await session.startRecording({maxSeconds:2});
  assert.deepEqual(env.calls.filter(c=>typeof c==='string').slice(-1),['capture-start']);
  const capture=await recording.stop();
  assert.equal(capture.sampleRate,44100);
  assert.equal(capture.trackSettings.sampleRate,48000);
  assert.deepEqual(capture.samples,Float32Array.from([0.25,0.5,-0.25]));
  assert.deepEqual(env.calls.filter(c=>typeof c==='string').slice(-2),['capture-start','capture-stop']);
  await session.dispose();
  assert.equal(env.track.stopped,1);
});
test('canceling an independent recording releases its PCM buffer and allows another capture', async () => {
  const env=makePlatform();
  const session=await requestPermission(env.deps);
  const recording=await session.startRecording({maxSeconds:2});
  await recording.cancel();
  const next=await session.startRecording({maxSeconds:2});
  const result=await next.stop();
  assert.deepEqual(result.samples,Float32Array.from([0.25,0.5,-0.25]));
  await session.dispose();
});
test('stopping the microphone session during independent recording rejects the pending stop', async () => {
  const env=makePlatform();
  const session=await requestPermission(env.deps);
  const recording=await session.startRecording({maxSeconds:2});
  const pending=recording.stop();
  await session.dispose();
  await assert.rejects(pending,/麦克风已关闭/);
});
test('independent microphone recording enforces the documented 15-second bound', async () => {
  const session=await requestPermission(makePlatform().deps);
  await assert.rejects(session.startRecording({maxSeconds:16}),/不超过 15 秒/);
  await session.dispose();
});
test('failed playback clears the test buffer while the user-enabled microphone session remains disposable', async () => {
  const env=makePlatform({playbackFails:true});
  const session=await requestPermission(env.deps);
  await assert.rejects(session.runLoopback(Float32Array.from([0.5]),48000,{postRollMs:0,maxSeconds:1}),/playback start denied/);
  assert.equal(env.track.stopped,0);
  await session.dispose();
  assert.equal(env.track.stopped,1);
});
test('worklet setup failure stops a partially opened microphone and closes its context', async () => {
  const env=makePlatform({addModuleFails:true});
  await assert.rejects(requestPermission(env.deps),/worklet load failed/);
  assert.equal(env.track.stopped,1);
  assert.equal(env.lastContext.closed,1);
});
test('disabling the microphone during post-roll aborts the run instead of returning empty PCM', async () => {
  const env=makePlatform();
  const session=await requestPermission(env.deps);
  const pending=session.runLoopback(Float32Array.from([0.5]),48000,{preRollMs:0,postRollMs:800,maxSeconds:1}).then(()=>null,error=>error);
  await new Promise(resolve=>setTimeout(resolve,40));
  await session.dispose();
  const error=await pending;
  assert.match(error.message,/麦克风已关闭/);
  assert.equal(env.track.stopped,1);
});

