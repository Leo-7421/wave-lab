# Wave Lab v0.3.0-dev.1 — Two-Device Receiver Preview / 双设备接收开发预览

## Included / 本次包含

- Added an independent microphone receive flow. Start listening on the receiver, play the generated WAV on another device, then stop and decode.
- 新增独立麦克风接收流程。接收端先开始监听，另一台设备播放生成的 WAV，播放结束后停止并解码。

- Added a bounded ±1% equivalent sample-rate search in 0.05% steps after the nominal decode fails. Successful correction is shown in the receive result.
- 名义采样率解调失败后，增加 ±1%、0.05% 步进的等效采样率搜索；成功时在接收结果中显示估算校正量。

- Kept the v0.2 WAV workflow and single-device acoustic loopback.
- 保留 v0.2 WAV 收发与单机声学回环。

## Development verification / 开发验证

- 43 Node.js tests passed.
- 43 项 Node.js 测试通过。

- Edge browser smoke tests passed for file handling, microphone failure diagnostics, and independent receiver decode from prerecorded virtual PCM stretched by +0.5%.
- Edge 浏览器测试覆盖文件流程、麦克风失败诊断，以及从 +0.5% 时间伸缩的预录虚拟 PCM 中独立接收解码。

- A subsequent user-reported laptop-speaker to phone-microphone trial succeeded in 5/5 attempts at about 10 cm and 10% speaker volume. This validates one setup only.
- 后续用户报告笔记本扬声器到手机麦克风的 5 轮测试均成功，距离约 10 cm、扬声器音量约 10%。该结果仅验证这一套设备和条件。
