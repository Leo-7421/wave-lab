# Wave Lab v1.0.0 — Acoustic Communication Lab / 声学通信实验室

## Highlights / 主要功能

- Encode UTF-8 messages as BFSK WAV and recover them from imported audio or captured microphone PCM.
- 将 UTF-8 消息编码为 BFSK WAV，并从导入音频或麦克风 PCM 中恢复文本。

- Send messages through a speaker to a second device's microphone, with a bounded sample-rate mismatch search and CRC verification.
- 支持扬声器向另一台设备的麦克风传输消息，具备有界采样率偏差搜索与 CRC 校验。

- Inspect captured waveforms, tone energy, sample rates, synchronization, and capture levels.
- 查看捕获波形、双音能量、采样率、同步分数和录音电平。

- Added mobile quick navigation, larger touch targets, readable capture diagnostics, and automatic navigation to received results.
- 新增手机快速导航、较大的触控区域、更易读的采集诊断，以及接收成功后自动定位到结果卡片。

## Validation / 验证

- 43 Node.js tests and three Edge browser smoke tests passed.
- 43 项 Node.js 测试和三项 Edge 浏览器冒烟测试通过。

- User-reported laptop-speaker to phone-microphone testing succeeded in 5/5 attempts at about 10 cm and 10% laptop speaker volume.
- 用户报告笔记本扬声器到手机麦克风在约 10 cm、笔记本扬声器音量约 10% 时测试 5/5 成功。

## Scope / 范围

The physical result covers one device pair and one environment. Results for other devices, distances, rooms, and operating systems have not been measured. Sample-rate search is bounded to ±1% and is not continuous clock recovery.

真实设备结果只覆盖一套设备和一个环境。其他设备、距离、房间和操作系统尚未测量。采样率搜索范围为 ±1%，不提供连续时钟恢复。
