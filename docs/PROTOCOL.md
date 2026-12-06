# Wave Lab v1 文件协议

本文件描述已实现的线格式；产品版本为 v0.1，数据帧版本为 0x01。

## 音频

| 项目 | 定义 |
|---|---|
| 调制 | 二进制频移键控 BFSK |
| 0 / 1 | 1200 / 2200 Hz |
| 比特率 | 200 bit/s，每符号携带 1 bit |
| 导出 | 48,000 Hz、16-bit PCM、单声道、RIFF WAV |
| 幅度 | 正弦峰值 0.65（归一化满幅为 1） |
| 前后静音 | 各 120 ms |
| 字节内顺序 | 最高位先发送 |

48000/200 = 240 样本/符号；两种音调在一个符号中分别有 6 和 11 个完整周期。导出每个符号从相位 0 开始；接收端基于能量判决，不要求载波相位为 0。

## 帧结构

| 顺序 | 长度 | 内容 |
|---|---:|---|
| 训练段 | 4 bytes | AA AA AA AA |
| 同步字 | 8 bytes | D3 91 5A C7 2E B4 68 0F |
| 魔数 | 2 bytes | 57 4C，即 ASCII WL |
| 版本 | 1 byte | 01 |
| 负载字节数 | 2 bytes | 无符号大端，范围 1–256 |
| 负载 | 可变 | UTF-8 文本 |
| CRC | 4 bytes | 大端 CRC-32，覆盖魔数、版本、长度、负载；不覆盖训练段/同步字 |

CRC 模型为 CRC-32/ISO-HDLC：poly 0x04C11DB7、反射算法使用 0xEDB88320、init 0xFFFFFFFF、refin/refout true、xorout 0xFFFFFFFF。标准检查输入 ASCII `123456789` 的结果为 `CBF43926`；Python `zlib.crc32` 用于独立校验。

负载为 L 字节时，生成文件时长为 `0.24 + (12 + 5 + L + 4) × 8 / 200` 秒。默认示例 L=54，时长 3.24 秒，CRC 为 D9953A91。有效文本吞吐率低于 200 bit/s，因为同步、帧头、校验和静音也消耗时间。

## 接收步骤

1. 校验 RIFF 容器和每个区块的边界，仅接受格式码 1 的 PCM16，解析声道和采样率。
2. 双声道按 `(left + right) / 2` 转为单声道；不偷偷改变文件采样率。
3. 以 1/8 符号间隔滑动，每次分别用 Goertzel 递推计算两种频率在一个符号窗口内的能量。
4. 用 `(E1−E0)/(E1+E0+ε)` 作为软判决，与 96-bit 训练和同步序列比较。平均相关度至少 0.82 才成为候选。
5. 按相关度排序尝试最多 64 个候选时刻；解析魔数、版本、长度与负载，CRC 和 UTF-8 均通过才返回文本。
6. 只返回首个校验通过的候选帧；本版不提供多帧分离或批量接收。

CRC 碰撞在理论上存在；通过 CRC 不等于加密安全、数字签名或发送者身份认证。

## WAV 范围和资源限制

输入必须是标准 RIFF/WAVE、PCM16、单/双声道、8–96 kHz，最长 30 秒且不超过 16 MiB。未知区块被跳过并正确处理奇数字节填充；结构截断、块越界、错误的 byteRate/blockAlign、重复 fmt/data 块被拒绝。

解析器识别该格式范围，不代表验证过所有设备、所有音频处理链或所有采样时钟误差。采样时间按文件头的采样率解释，本版没有时钟偏移跟踪、回声均衡或纠错编码。

## 参考实现与验证

- `src/protocol.js`、`src/modem.js`、`src/wav.js` 是产品实现。
- `tools/independent-fixture.py generate ...` 不调用 JavaScript，独立构造帧、CRC 和带相位偏移的 44.1 kHz 音频，用于验证接收端。
- 同脚本 `receive ...` 使用复指数直接 DFT，与产品 Goertzel 接收实现不同；它只校验本项目标准 48 kHz、120 ms 前置静音的未偏移导出，不作为通用接收机。
- 接收结果必须由 PCM 样本得出。WAV 不包含承载原文的自定义元数据块。

CRC、BFSK、Goertzel 和 RIFF 均为已有方法/格式，本项目的贡献在于组合、实现、界面和可重复验证，不主张发明这些算法。


## v0.2 浏览器声学回环

v0.2 不改变上述 v1 数据帧、1200/2200 Hz 音调和 200 bit/s 线路格式。通过 HTTPS 或 localhost 用户显式授权后，浏览器请求关闭 `echoCancellation`、`autoGainControl`、`noiseSuppression`；这些设置是浏览器层请求，不代表操作系统或硬件 DSP 已关闭。

AudioWorklet 将输入通道平均成单声道 Float32 PCM，仅在测试期间写入内存缓冲。每次回环从 `AudioContext.sampleRate` 生成接收样本时间轴，不将 `MediaStreamTrack.getSettings().sampleRate` 冒充 Web Audio 图采样率。发送 PCM 通过 AudioBufferSourceNode 排程于同一 AudioContext 当前时间 + 300 ms；等待播放结束后再捕获 500 ms。单次采集最长 15 秒。每次结束清除 PCM 缓冲；显式授权仍保持到用户关闭麦克风。

诊断波形是本次麦克风捕获；1200/2200 Hz 曲线显示 Goertzel 频点窗能量，非 SNR。静音基准 SNR 估计使用同步帧活动窗均方功率 `Pactive` 与排除消息前后各 120 ms 的静音参考窗均方功率 `Pnoise`：`10 log10(max(Pactive-Pnoise,1e-12)/max(Pnoise,1e-12)) dB`。估计受 AEC、AGC、噪声抑制及非平稳背景噪声影响；未同步、削顶、参考窗不足或噪声功率过低时不报告数值。此值供排障，不是校准的声学测量。
