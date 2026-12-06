# Wave Lab · 声学通信实验室

**把一句话变成声音，再从声音里读回文字。**

Wave Lab 是一个在浏览器中运行的开源声学通信实验工作台。v0.1 提供完整的**文件收发**；v0.2 增加**单机扬声器→麦克风回环实验**；v0.3 增加**双设备麦克风接收**和有界采样时钟偏差搜索。

无需安装或构建。文件模式双击 `index.html` 即可离线使用。麦克风回环请通过 GitHub Pages HTTPS 或 `http://localhost` 打开并明确授权；采样只保留在本机内存，不上传。

![Wave Lab 工作台](docs/images/workbench.png)

## 现在就试试

1. 下载项目并解压，双击 **`index.html`**。
2. 保留默认中文消息，点击 **生成音频**。
3. 点击右侧 **接收刚生成的音频**，查看恢复的消息和 CRC 校验结果。
4. 要验证完整文件流程，点击音频卡片的下载图标保存 WAV，再通过右侧导入；你也可以先清空发送框，接收结果仍来自文件中的声音。
5. 要验证真实声学回环，用 HTTPS/localhost 打开页面，点击“启用麦克风”，再点击“运行回环测试”。将播放音量调到合适水平，确认使用扬声器而非耳机。
6. 要试 v0.3 双设备接收，在两台设备打开同一页面；接收端先点击“启用麦克风”和“开始双设备接收”，发送端生成并通过扬声器播放 WAV，接收端播放结束后点击“停止并解码”。

项目附带可直接导入的示例：`examples/hello-wave-lab.wav`。接收后应显示：

> 你好，世界！这是我的第一条声学消息。

音频会发出可听见的通信音调。页面默认播放音量 20%，不会自动播放。

## 已有功能

- 中文、英文、Emoji 和换行，最长 256 个 **UTF-8 字节**，不是 256 个字符。
- 生成、试听、下载 48 kHz / 16-bit / 单声道 WAV。
- 上传或拖入 WAV，实际读取 PCM 样本、搜索同步序列、解调并校验消息。
- 时域波形总览与局部放大；显示真实时长、消息字节数和 CRC-32。
- 对错误格式、超限、截断、无有效帧和校验失败给出提示；接收失败不会保留上一次的成功结果。
- 单机声学回环：浏览器请求关闭 AEC/AGC/降噪，通过 AudioWorklet 捕获原始 PCM；一键执行 300 ms 预录、扬声器播放与 500 ms 后录。
- 回环诊断显示时域波形、1200/2200 Hz 能量、AudioContext 与 track 报告采样率、峰值、RMS、同步分数和静音基准 SNR 估计。
- 回环解调失败时会显示失败原因和可用的诊断数据。获得有效采样后，可主动下载本轮采集的 WAV 供本地排障。
- 解调失败时会尝试在声明采样率附近搜索 ±1% 的采样时钟偏差；成功恢复时显示估算校正量。搜索范围外的偏差和任意变速仍不保证可解码。
- 桌面和窄屏布局，不依赖网络字体、CDN、服务器或第三方运行库。

**当前边界：** 双设备回环已在一套笔记本/手机组合中实测 5/5 成功，约 10 cm 距离、笔记本扬声器音量约 10%。这是受控单一设备组合，不代表其他设备或距离的成功率。接收器在首个解调失败后搜索声明采样率 ±1% 内的等效采样率；这不是连续时钟恢复。浏览器音频约束不一定能关闭系统/驱动增强；SNR 是应用估计，不是校准测量。普通音乐和语音不会被转换成文字，本项目不是语音识别工具。

支持导入：标准 RIFF WAVE、PCM 格式码 1、16-bit、单声道或双声道、8–96 kHz、最长 30 秒、文件最大 16 MiB。双声道先取均值；相反极性的左右声道可能相互抵消。暂不支持 MP3、浮点 WAV、WAVE_FORMAT_EXTENSIBLE、RF64、多数据区块或批量多帧接收。

## 为什么做这个项目

希望为缺少专用通信实验设备的学习者提供一个容易上手、可重复验证的实验起点。先把文件收发闭环做可靠，再用单机扬声器/麦克风回环观察真实设备与环境对信号的影响。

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

浏览器文件回归、虚拟麦克风诊断与双设备接收流程测试分别运行：

```sh
node tests/browser-smoke.cjs
node tests/browser-mic-smoke.cjs
node tests/browser-device-receive-smoke.cjs
```

测试默认用 Chromium。可用 `WAVE_LAB_BROWSER=msedge` 切换已安装的 Edge，也可通过 `WAVE_LAB_PLAYWRIGHT` 指定现有 Playwright 包路径。双设备接收测试使用虚拟麦克风预录 PCM，并加入 +0.5% 采样时钟偏差。虚拟设备测试不代表真实扬声器/空气/麦克风实测。截图写入忽略目录 `.qa/`。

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
  capture.js               麦克风权限、捕获时序与资源清理
  capture-worklet.js       AudioWorklet 原始 PCM 捕获
  capture-plot.js          回环波形与双音能量诊断
  modem.js                  BFSK 调制、同步搜索、双频能量解调
  plot.js                   实际音频样本的 Canvas 波形
  app.js                    文件、播放、下载与界面状态
  styles.css                响应式页面样式
examples/                   可以直接接收的示例音频
tests/                      Node 测试、独立夹具、浏览器验收
tools/                      示例生成与独立 Python 验证
docs/PROTOCOL.md            可复现的协议说明
docs/VALIDATION.md          自动测试、人工实测记录与已知限制
docs/archive/              原始信号演示存档，未作为本版验证功能
CONTRIBUTING.md             贡献方式
```

## 放到 GitHub

这是一个静态项目。将项目文件上传到自己的仓库即可；不要上传 `node_modules/` 或 `.qa/`。

项目的 [在线演示](https://leo-7421.github.io/wave-lab/) 由 GitHub Pages 提供。部署工作流会先运行 Node.js 单元测试，测试通过后才部署。Fork 后如需启用在线演示，请在仓库的 **Settings → Pages** 中选择 **GitHub Actions** 作为来源。

## 后续方向

- 对双设备接收进行真实设备、房间和距离实测。
- 增加时钟偏移搜索之外的定时跟踪与误码/帧成功率实验。
- 可重复的噪声、回声对照实验，以及误码率、帧成功率统计。

这些是后续方向。v0.3 已完成一套笔记本—手机配置的首轮双设备实测，更多设备、距离与环境尚待验证。

欢迎报告可复现的问题、改进测试和说明、提交代码。详见 [贡献指南](CONTRIBUTING.md)。

## License

MIT，保留原项目许可证。详见 [LICENSE](LICENSE)。
