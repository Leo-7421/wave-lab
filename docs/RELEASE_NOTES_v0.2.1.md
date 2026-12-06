# Wave Lab v0.2.1 — Reliability Update / 可靠性改进

## Improvements / 改进

- Failed loopback attempts show the failure reason and available diagnostics, including the best synchronization score, its 82% threshold, and peak/RMS.
- 回环失败时会显示原因和可用的诊断数据，包括最高同步分、82% 同步阈值和峰值/RMS。

- When decoding fails after a complete capture, users can save the recording locally as a PCM16 WAV for debugging.
- 采集完成后若解调失败，用户可将本轮录音保存为本地 PCM16 WAV，用于排障。

- Loopback failures no longer leave an empty error state in the file receiver panel.
- 回环失败不再让文件接收卡片显示空白错误状态。

- GitHub Pages deployment now waits for the Node.js unit test job to pass.
- GitHub Pages 部署前会先运行 Node.js 单元测试。

- Updated historical v0.1 notes and current v0.2 contribution/protocol documentation.
- 更新 v0.1 历史记录及当前 v0.2 贡献与协议说明。

## Validation / 验证

- 37 Node.js tests passed.
- 37 项 Node.js 测试通过。

- Edge browser smoke tests passed on localhost, including virtual-silence loopback failure diagnosis and exported WAV parsing.
- Edge localhost 浏览器冒烟测试通过，覆盖虚拟静音回环失败诊断与导出 WAV 解析。

- Follow-up physical-device checks on localhost showed two successful normal-volume attempts and one CRC failure across three normal-volume attempts. Muting the speaker produced the expected no-sync result; restoring volume succeeded again.
- 后续 localhost 真实设备测试中，正常音量回环 3 次有 2 次成功、1 次 CRC 失败。扬声器静音时出现预期的未找到同步，恢复音量后再次成功。
- The muted-speaker capture was imported back into the localhost app and reproduced the expected no-sync result without browser errors. GitHub Actions tests and Pages deployment passed after publication.
- 静音扬声器时导出的捕获 WAV 已重新导入 localhost 页面，并复现预期的“未找到同步”结果，浏览器无异常。发布后的 GitHub Actions 测试和 Pages 部署均已通过。
