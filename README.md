# Wave Lab · 声学通信实验室

**把一句话变成声音，再从声音里读回文字。**

Wave Lab 是一个在浏览器中运行的开源声学通信实验工作台。v0.1 已实现完整的**文件收发**：UTF-8 消息 → BFSK 音频 → PCM WAV → 同步与解调 → CRC 校验 → 恢复消息。

无需安装、构建或联网。双击 `index.html` 即可使用，数据始终在本机处理。

![Wave Lab 工作台](docs/images/workbench.png)

## 现在就试试

1. 下载项目并解压，双击 **`index.html`**。
2. 保留默认中文消息，点击 **生成音频**。
3. 点击右侧 **接收刚生成的音频**，查看恢复的消息和 CRC 校验结果。
4. 要验证完整文件流程，点击音频卡片的下载图标保存 WAV，再通过右侧导入；你也可以先清空发送框，接收结果仍来自文件中的声音。

项目附带可直接导入的示例：`examples/hello-wave-lab.wav`。接收后应显示：

> 你好，世界！这是我的第一条声学消息。

音频会发出可听见的通信音调。页面默认播放音量 20%，不会自动播放。

## 已有功能

- 中文、英文、Emoji 和换行，最长 256 个 **UTF-8 字节**，不是 256 个字符。
- 生成、试听、下载 48 kHz / 16-bit / 单声道 WAV。
- 上传或拖入 WAV，实际读取 PCM 样本、搜索同步序列、解调并校验消息。
- 时域波形总览与局部放大；显示真实时长、消息字节数和 CRC-32。
- 对错误格式、超限、截断、无有效帧和校验失败给出提示；接收失败不会保留上一次的成功结果。
- 桌面和窄屏布局，不依赖网络字体、CDN、服务器或第三方运行库。

**当前边界：** v0.1 不接入麦克风、不声称实现跨设备声学传输。导入音频必须包含本项目协议的消息；普通音乐、语音录音不会被转换成文字。本项目不是语音识别工具。

支持导入：标准 RIFF WAVE、PCM 格式码 1、16-bit、单声道或双声道、8–96 kHz、最长 30 秒、文件最大 16 MiB。双声道先取均值；相反极性的左右声道可能相互抵消。暂不支持 MP3、浮点 WAV、WAVE_FORMAT_EXTENSIBLE、RF64、多数据区块或批量多帧接收。

## 为什么做这个项目

希望为缺少专用通信实验设备的学习者提供一个容易上手、可重复验证的实验起点。第一版先把文件收发闭环做可靠，之后再逐步接入真实声音传输。

项目采用已有的通信方法和文件格式，不把 BFSK、Goertzel 或 CRC 包装成原创算法。开发过程使用 AI 辅助；代码、测试和验证脚本公开，方便复核、学习和改进。

## 开发与验证

日常使用不需要 Node.js。运行自动测试需要 Node.js 20 或更新版本，无需安装 npm 依赖：

```sh
node --test tests/*.test.cjs
node tools/generate-example.cjs
```

如果安装了 npm，也可以使用等价命令 `npm test` 和 `npm run example`。

使用 Python 3 标准库做独立交叉验证，不需 pip 安装：

```sh
# 独立 Python 发送端产生带相位偏移、非对齐静音的 44.1 kHz 测试音频
python tools/independent-fixture.py generate tests/fixtures/independent.wav
# 独立 DFT 接收器验证 JavaScript 发送端导出的标准示例
python tools/independent-fixture.py receive examples/hello-wave-lab.wav
```

可选的浏览器验收测试（Playwright 仅用于开发测试，不是产品运行依赖）：

```sh
npm install --no-save playwright
npx playwright install chromium
npm run test:browser
```

浏览器测试默认用 Chromium。可用 `WAVE_LAB_BROWSER=msedge` 切换已安装的 Edge，也可通过 `WAVE_LAB_PLAYWRIGHT` 指定现有 Playwright 包路径。测试覆盖下载后重新导入、发送框内容独立性、错误状态清理、输入限制和窄屏布局，截图写入忽略目录 `.qa/`。

可选 HTTP 预览：

```sh
python -m http.server 8000 --bind 127.0.0.1
```

然后打开 `http://127.0.0.1:8000`。设置 `WAVE_LAB_URL=http://127.0.0.1:8000` 可让浏览器测试验证 HTTP 入口。

## 项目结构

```text
index.html                  工作台入口
src/
  protocol.js               UTF-8 数据帧、长度校验、CRC-32
  wav.js                    有边界检查的 PCM16 WAV 读写
  modem.js                  BFSK 调制、同步搜索、双频能量解调
  plot.js                   实际音频样本的 Canvas 波形
  app.js                    文件、播放、下载与界面状态
  styles.css                响应式页面样式
examples/                   可以直接接收的示例音频
tests/                      Node 测试、独立夹具、浏览器验收
tools/                      示例生成与独立 Python 验证
docs/PROTOCOL.md            可复现的协议说明
docs/VALIDATION.md          实测结果与已知限制
docs/archive/              原始信号演示存档，未作为本版验证功能
CONTRIBUTING.md             贡献方式
```

## 放到 GitHub

这是一个静态项目。将项目文件上传到自己的仓库即可；不要上传 `node_modules/` 或 `.qa/`。

如果要提供在线演示，可以用仓库的 GitHub Pages 功能发布根目录。项目保留原有 `.github/workflows/deploy.yml`，是否启用 Actions/Pages 取决于仓库权限和设置；本地打开不依赖它。当前交付没有推送远程、创建发布版本或验证线上网址。

## 后续方向

- 真实扬声器/麦克风收发与设备录音样本。
- 可重复的噪声、回声对照实验，以及误码率、帧成功率统计。
- 帧同步与接收判决方法的对比和改进。

这些是后续工作，不属于 v0.1 已实现功能。

欢迎报告可复现的问题、改进测试和说明、提交代码。详见 [贡献指南](CONTRIBUTING.md)。

## License

MIT，保留原项目许可证。详见 [LICENSE](LICENSE)。
