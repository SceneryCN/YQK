# 一起看

桌面 Chrome 116+ 扩展。房主共享一个标签页的画面与该标签页播放的声音，朋友输入 12 位房间号观看。每个房间容纳一位房主和一位观众。关掉扩展弹窗后共享会继续，关闭共享标签页或点击「停止共享」即可结束。

## 本机试用

1. 在项目目录运行 `bun signaling/local.mjs`。本机信令默认监听 `127.0.0.1:18787`。
2. 打开 Chrome 的 `chrome://extensions`，开启「开发者模式」，选择「加载已解压的扩展程序」，选择项目里的 `extension` 目录。
3. 房主打开正在播放声音的普通网页，点击 Chrome 工具栏中的「一起看」，点击「创建房间」，复制房间号。
4. 重新打开扩展，粘贴房间号加入。用同一台电脑的两个 Chrome 配置文件，也可以模拟房主和朋友分别安装。如果浏览器拦截有声自动播放，点击「播放画面与声音」。

Chrome 扩展和安卓的「连接设置 → 测试服务」会从当前设备尝试连接实际房间 WebSocket。若通过 `WATCH_PORT` 修改本机端口，请同步修改扩展里的房间服务地址。

「界面缩放」提供 90% 到 150% 的档位，保存后应用到同一浏览器配置文件里的弹窗、设置页和播放室。安卓观看端可以独立保存缩放，并跟随系统字体大小。

## 两台电脑远程使用

本机服务只监听回环地址。异地使用时，将仓库里已经配置好的 Worker 部署到 Cloudflare Workers Free。

```sh
npx wrangler login
npx wrangler deploy
```

将部署输出的 HTTPS 域名改成同域名的 WSS 地址，例如 `wss://yiqikan-rooms.<你的子域名>.workers.dev`。两台电脑安装扩展后，在「连接设置」填入同一个地址并保存。之后每次只需发送新房间号。

WebSocket 服务只交换房间状态、WebRTC 会话描述和 ICE 候选信息。音视频经 WebRTC 加密传输，默认优先在设备之间直连，服务端没有录制或回看功能。房间号就是邀请凭据，请只发给要一起观看的人。

### 中国大陆网络连接排查

- 如果「测试服务」失败，请从遇到问题的手机或电脑上分别用 Wi‑Fi 和移动网络测试。可以先为同一个 Worker 绑定[自定义域名](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)，再从目标网络验证。原来的 `workers.dev` 地址和新域名只要指向同一个 Worker 实例，就能访问同一批房间。Cloudflare 的[中国网络需要单独订阅企业服务](https://developers.cloudflare.com/china-network/get-started/)，绑定域名本身不会启用这项服务。
- 如果 Worker 在目标网络仍不可达，可以在目标用户能稳定访问的服务器上运行现有信令 `bun signaling/local.mjs`。设置域名指向该服务器，用 Caddy 提供有效证书并转发 WebSocket。将下面的域名替换成实际域名，并开放 Caddy 所用的 80 和 443 端口。若选择中国大陆境内服务器，部署前请向接入服务商确认适用的备案要求。 [Caddy HTTPS](https://caddyserver.com/docs/automatic-https) · [工信部备案指南](https://hunca.miit.gov.cn/bsfw/bszn/art/2024/art_7ef0d8bd3b0d433ba4b9b277f883f74d.html)

  ```caddyfile
  rooms.example.com {
      reverse_proxy 127.0.0.1:18787
  }
  ```

  切换到自托管服务时，两端都填同一个 `wss://rooms.example.com`，再建新房间。独立部署的信令服务各自管理自己的房间。

- 如果测试服务通过，但能进房后一直收不到音视频，排查直连和 TURN。Cloudflare Realtime TURN 的大陆流量会接入境外节点，可以用受影响的网络对照测试其他可达的 TURN 服务。 [Cloudflare TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/)

## 加密 DNS

安卓可在「连接设置」开启「加密 DNS」。开关会自动保存，下一次测试服务或加入房间时会使用选中的方式。开启时仅房间信令通过 Cloudflare 的加密 DNS 解析，关闭时使用原有连接。音视频仍使用 WebRTC。Chrome 扩展可从「打开 Chrome 安全 DNS」直达浏览器设置，并在设定后用「测试服务」验证。

## 安卓观看端

安装 `android/dist/yiqikan-android.apk` 后，打开「连接设置」，填入与 Chrome 房主相同的 `wss://` 房间服务地址。保存后，输入房主发来的 12 位房间号。安卓端只提供观看入口，支持暂停、静音、全屏和离开房间。

APK 适用于 Android 8.0 及以上版本，请使用更新的 Android System WebView。当前安装包使用本地调试签名，可直接侧载试用。需要重新构建时，安装 JDK 17、Android SDK Platform 35 和 Build Tools 36.0.0，设置 `JAVA_HOME` 和 `ANDROID_HOME`，运行 `./android/build.sh`。构建时会将 Chrome 与安卓共用的播放室页面打入 APK。

播放室的影院背景保存在 `extension/cinema-backdrop.jpg`，由内置 ImageGen 生成。

> 3:2 landscape photorealistic backdrop plate for a private watch-room video player UI. View from the rear of a completely empty intimate art-house cinema, a single warm amber projector beam shines diagonally through dusty air, low dark plum velvet seat silhouettes along the bottom edge. Fine 35mm grain, controlled shadows and midnight plum blacks with apricot highlights. No visible movie screen or center subject; negative space dark enough for overlay. Tactile, architectural, restrained. Full bleed. No text, logos, people, UI, symbols, buttons, lettering or watermarks.

## GitHub Actions 打包

推送到 GitHub 后，「Package 一起看」工作流会构建 Chrome 和安卓安装包，也可以在 Actions 页面手动运行。打开该次运行，在 Artifacts 下载 `yiqikan-chrome.zip` 和 `yiqikan-android.apk`。

本地可用 `python3 scripts/package-chrome.py` 生成 `dist/yiqikan-chrome.zip`。将 ZIP 解压后，在 Chrome 中加载包含 `manifest.json` 的文件夹。安卓使用 `bash android/build.sh` 生成 `android/dist/yiqikan-android.apk`。GitHub 构建的 APK 使用 runner 生成的调试签名。安卓覆盖安装要求构建使用相同的签名密钥。

## 画质、音质与费用

| 档位 | 视频采集上限 | 视频发送码率上限 | Opus 音频发送码率上限 |
| --- | --- | ---: | ---: |
| 高清（默认） | 1920 × 1080，60 fps | 8 Mb/s | 192 kb/s |
| 省带宽 | 1280 × 720，30 fps | 3 Mb/s | 128 kb/s |

- 扩展采集标签页原声，用 Opus 协商双声道，房主本地也继续播放。立体声效果取决于源内容是否有分离的左右声道。
- 码率、分辨率和帧率上限是配置目标。实际表现取决于源画面、上传网络、延迟和浏览器编码器。高清档希望接近码率上限时，房主最好有约 10 Mb/s 或更多的稳定上传带宽。播放器显示实收分辨率、浏览器可用的帧率统计以及直连或中继路径。
- P2P 直连使用双方已有网络，信令可以使用 [Workers Free 的 Durable Objects 免费额度](https://developers.cloudflare.com/durable-objects/platform/pricing/)。直连失败时，可在扩展设置填写可用的 TURN 地址及其临时用户名和密码，然后重新创建、加入房间。可用自建 coturn，也可用托管服务提供的临时凭据。请勿把运营商 API 密钥填入扩展。
- 托管 TURN 会产生实际中继流量。按 Cloudflare Realtime 当前公开价格，TURN 与 SFU 共享每月前 1,000 GB 免费出站，超出后按 $0.05/GB 计费。套餐和网络可达性请以服务商为准。默认配置仅使用 STUN，无 TURN 账单。如果双方网络都无法直连，需要配置可用的 TURN。 [Cloudflare Realtime 价格](https://developers.cloudflare.com/realtime/sfu/platform/pricing/)
- 受保护的媒体和浏览器限制可能让采集返回黑屏或静音。请先用普通网页验证。

## STUN 节点测试

Chrome 和安卓的「连接设置 → STUN / TURN」提供节点下拉菜单和「测试全部」按钮。列表来自 [Active_WebRTC_STUN_Servers](https://github.com/ppijbb/Active_WebRTC_STUN_Servers)。本次对去重后的 403 个端点逐个测试，保留了 178 个无需凭据、能返回 STUN Binding 成功响应且 Chrome 能收集到公网映射候选的地址。

点击「测试全部」后，应用从当前设备探测列表和当前配置中的额外地址，显示连通率与节点耗时。有响应的节点在测试结束后按耗时排序。耗时包括从开始 ICE 收集到收到 STUN 候选，随设备和网络变化。旧的自定义地址仍可通过「自定义地址」保存。

## 测试 P2P 和 IPv6

Chrome 和安卓的 WebRTC 会自动交换和检查 ICE 候选。IPv4 打洞与 IPv6 直连使用同一套协商。默认 STUN 有 Cloudflare 和 Google 两个入口，可以在「连接设置 → STUN / TURN」替换成目标网络可达的 STUN 地址。

测试纯直连时，两端先清空 TURN 并保存，保持相同的房间服务地址，然后重新建房和入房。先在同一 Wi‑Fi 测试，再用手机移动数据跨网试一次。播放室在双方通道地址可见时会显示「设备直连 · IPv4」或「设备直连 · IPv6」，使用中继时会显示「TURN 中继」。浏览器隐藏候选地址时，只显示「设备直连」。有 IPv6 地址的设备仍需要两端的 IPv6 路由和防火墙允许媒体通行。
# YQK
