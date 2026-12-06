# Wave Lab v0.3.0 — Two-Device Acoustic Receiver / 双设备声学接收

## Highlights / 主要更新

- Added independent microphone reception. Start listening on the receiver, play the generated WAV on another device, then stop and decode.
- 新增独立麦克风接收。接收端先开始监听，另一台设备播放生成的 WAV，播放结束后停止并解码。

- Added bounded sample-rate mismatch search from -1% to +1% in 0.05% steps after nominal decoding fails. Successful correction is displayed with the result.
- 名义采样率解调失败后，增加 -1% 到 +1%、0.05% 步进的采样率偏差搜索；成功时显示估算校正量。

- Preserved file-based WAV send/receive and the v0.2 single-device acoustic loopback.
- 保留 WAV 文件收发和 v0.2 单机声学回环。

## Validation / 验证

- 43 Node.js tests passed. Edge browser smoke tests passed for file handling, microphone diagnostics, and independent receiver decoding with a prerecorded +0.5% time-stretched signal.
- 43 项 Node.js 测试通过。Edge 浏览器测试覆盖文件流程、麦克风诊断及 +0.5% 时间伸缩预录信号的独立接收解码。

- User-reported physical laptop-speaker to phone-microphone trial succeeded in 5/5 attempts at about 10 cm and 10% laptop speaker volume. Screenshots show exact message recovery and CRC success.
- 用户报告笔记本扬声器到手机麦克风的真实设备测试 5/5 成功，距离约 10 cm、笔记本扬声器音量约 10%。截图显示文本准确恢复且 CRC 校验通过。

## Scope / 版本范围

The physical result covers one device pair and placement. Other rooms, devices, distances, and operating systems have not been characterized. Clock correction uses a bounded search, not continuous clock recovery.

真实测试只覆盖一套设备与摆位。其他房间、设备、距离和操作系统尚未测量。时钟校正使用有界搜索，不是连续时钟恢复。
