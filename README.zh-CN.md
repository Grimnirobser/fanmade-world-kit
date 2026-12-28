<div align="center">
  <table>
    <thead>
      <tr>
        <th align="center" width="120"><a href="./README.md" title="English">&nbsp;English&nbsp;</a></th>
        <th align="center" width="120"><a href="./README.zh-CN.md" title="简体中文">&nbsp;✓ 简体中文&nbsp;</a></th>
      </tr>
    </thead>
  </table>
</div>

<h1 align="center">FanMade World Kit</h1>
<p align="center"><strong>建一间房，接上别人的走廊，亲自走一遍。</strong></p>
<p align="center">
  <a href="#快速上手">快速上手</a> ·
  <a href="#空间模板">空间模板</a> ·
  <a href="./docs/SDK.zh-CN.md">开发接口</a> ·
  <a href="#投稿与审核">投稿与审核</a>
</p>

FanMade World Kit 是一套在本机运行的 3D 编辑器和 JavaScript SDK。打开示例校园，可以从林荫步道走进教学楼，穿过连廊到达教室。先试走一次，再换上你自己的 GLB 模型。

<p align="center"><a href="./assets/studio-desktop.jpg">桌面工作台预览</a> · <a href="./assets/studio-touch.jpg">手机界面预览</a></p>

门位对齐了，门后也可能有堵墙。工具会检查门位标记、地板网格和实际通行空间。以双门房间为例，先对齐西门，再看东门还差多少。

<div align="center">
<table>
  <thead>
    <tr><th width="220" align="center">样例</th><th width="175" align="center">门距</th><th width="200" align="center">偏差</th></tr>
  </thead>
  <tbody>
    <tr><td align="center"><a href="./examples/rotated.json">旋转 90°</a></td><td align="center"><code>4.00 m</code></td><td align="center"><strong>✓ 0 cm</strong></td></tr>
    <tr><td align="center"><a href="./examples/drift.json">东门外移</a></td><td align="center"><code>4.20 m</code></td><td align="center"><strong>✗ 20 cm</strong></td></tr>
  </tbody>
</table>
<p><a href="./assets/doorways-zh.svg">查看三维示意图</a> · <a href="./assets/doorways-compact-zh.svg">竖版示意图</a></p>
</div>

## 快速上手

需要 Node.js 20 或更高版本，以及支持 WebGL 2 的浏览器。工作台从本机读取渲染器。

```sh
git clone https://github.com/Grimnirobser/fanmade-world-kit.git
cd fanmade-world-kit
npm ci
npm run studio
```

浏览器会打开 [127.0.0.1:4173](http://127.0.0.1:4173/)。请保留终端窗口。端口被占用时，运行 `npm run studio -- --port=4180`。完成安装后可离线使用。

1. 点**自动试走**穿过三个接缝，也可以反向走回来。选**自由漫游**后，用 WASD 或触屏摇杆移动，拖动环视，按 Esc 退出。
2. 点**加空间**创建模板，或用**导入 GLB**加入自己的静态模型。选择一对空闲入口后，系统自动旋转、平移整个模型，保留原始尺度。
3. 点房间可调整门位、更换模型或单独导出 GLB。文件没有标记时，先独立摆放，再选**点选门槛**，核对原模型坐标、宽高和朝向。
4. **通行**视图用绿色表示可走地面，橙色表示需要留出的空间，红色表示障碍。打开**检查**可查看拼接偏差、可达面积、贴图和网格预算，以及完整试走后的实测帧率。
5. 点**导出**保存可编辑的 `.worldkit` 工程、合并后的 GLB 或检查报告。关闭页面前请先保存工程。合并后的 GLB 只保留空闲入口。

## 空间模板

这些是用来验证拼接的虚构模型。可以在工作台调整宽度、进深和门洞尺寸。教学楼和门厅可以分别作为建模起点。

| GLB 模板 | 默认尺寸 | 入口 |
| --- | --- | --- |
| [校园步道](./examples/campus/walk.glb) | 6 × 8 米 | 北、南 |
| [单层教学楼](./examples/campus/building.glb) | 12 × 9 米 | 北、南 |
| [教学楼门厅](./examples/campus/hall.glb) | 8 × 7 米 | 南、东、北 |
| [玻璃连廊](./examples/campus/passage.glb) | 10 × 4 米 | 西、东、南 |
| [研讨教室](./examples/campus/class.glb) | 9 × 8 米 | 北 |

[示例连接表](./examples/campus/layout.json)描述默认校园的四个空间。五种新模板的门洞默认宽 1.40 米、高 2.35 米。原有[双门工作室](./examples/studio.glb)的门洞宽 1.20 米、高 2.20 米。接入时请为相邻模板设置匹配的门宽和门高。

## 投稿与审核

独立运行时，投稿进入**这台电脑的本机审核箱**。请先核对接收方，填写署名、素材依据和改动，确认有权提交模型与内嵌图片。接收端会重新解析整个工程并复核几何。

- `npm run studio` 会在终端给出一条五分钟内有效的一次性审核链接。在新标签页中打开，请勿转发。只需要作者入口时，运行 `npm start`。
- 审核者可以打开投稿原版、复走、通过或写明理由退回。审核通过只记录结果，不会自动发布场景。
- 作者可撤回投稿。撤回会删除该审核箱中的工程文件，保留收据。请先自行导出副本。
- 独立服务只监听本机地址。保留原浏览器身份，使用相同端口，就能查看自己的投稿。运营方也可以[接入独立审核箱](./docs/SDK.zh-CN.md#审核端适配)。仓库本身不提供公网上传账号。

## 命令行

几何工具只需要 Node.js。下列命令会创建新文件，遇到同名文件会停止。

```sh
node kit.mjs starter my-campus
node kit.mjs join my-campus/layout.json my-campus/joined.worldkit
node kit.mjs check my-campus/joined.worldkit --json
node kit.mjs export my-campus/joined.worldkit my-campus/joined.glb
```

在自己的项目里可用 [SDK](./docs/SDK.zh-CN.md) 拼接模型，或在接收投稿前运行同样的检查。

### 比较两份入口表

```sh
node check.mjs examples/studio.json examples/rotated.json
```

[待测房间](./examples/rotated.json)相对[参考模板](./examples/studio.json)整体平移并旋转了 90°，两扇门的相对位置保持不变。

```text
PASS  2 openings | 0.0 mm max horizontal error
```

再试一下[故意挪动东门的样例](./examples/drift.json)。这条命令应以状态码 `1` 退出。

```sh
node check.mjs examples/studio.json examples/drift.json
```

```text
FAIL  west -> east | horizontal 200.0 mm | limit 20.0 mm
```

## 检查自己的模型

1. 在 Blender 中导入 [`examples/studio.glb`](./examples/studio.glb)。这间虚构工作室长 8 米、宽 6 米，有两个空节点，分别是 `PORTAL_west` 和 `PORTAL_east`。
2. 把每个标记放在对应的门槛正中央。移动或旋转整个房间时，连同标记一起操作，保持标记缩放为 1。
3. 将一个静态场景导出为 GLB。勾选**自定义属性（Custom Properties）**，保留 `width` 和 `height`。将文件保存到项目根目录，命名为 `my-room.glb`。
4. 用同一份参考模板检查导出结果。

```sh
node check.mjs examples/studio.json my-room.glb
```

如果建模工具在导出时丢失了空节点，也可以按模型中的实际坐标填写 [JSON 入口表](./examples/rotated.json)。检查其他地点时，请换成对应地点的参考模板。

> [!IMPORTANT]
> 比较两份 JSON 时只核对标记。传入 GLB 后还会检查地板、门洞净空和通行。4 厘米网格是针对平层的近似检查。还需要人工核实实景依据、素材使用权和目标设备效果，再决定是否接收。

## 入口格式

每份 `world-openings/1` 入口表都对应一个地点和一版模板。每扇门有固定编号、位置、朝向和净尺寸。坐标单位为米，**Y 轴向上**，标记的局部 **+Z 轴指向室内**。

```json
{
  "format": "world-openings/1",
  "place": "demo.campus.studio",
  "revision": "0000000000000001",
  "openings": [
    { "id": "west", "frame": [-2, 0, 3, 3.141592653589793], "width": 1.2, "height": 2.2 },
    { "id": "east", "frame": [2, 0, 3, 3.141592653589793], "width": 1.2, "height": 2.2 }
  ]
}
```

| 字段 | 含义 |
| --- | --- |
| `place`、`revision` | 地点和模板版本。两份 JSON 必须一致。检查 GLB 时使用参考模板里的值。 |
| `id` | 房间内唯一的门编号。例如 `west` 对应空节点 `PORTAL_west`。 |
| `frame` | 门槛中央的 `[x, y, z, yaw]`。最后一项为绕 +Y 轴的旋转角，单位是弧度。 |
| `width`、`height` | 门洞净宽和净高。GLB 将两项数值保存在节点的 `extras` 中。 |

检查时，每两扇门互为参照，分别从两端计算相对位置。允许的误差为**水平 20 毫米、竖向 10 毫米、净宽和净高各 10 毫米、相对朝向 1°**。两门距离越远，微小角度偏差产生的水平错位也可能越大。只有一个入口标记时，入口表只能校核宽高，无法验证房间相对布局。

最多支持 64 个入口标记。JSON 文件不超过 1 MiB，GLB 文件不超过 24 MiB，其中 JSON 数据块不超过 1 MiB。状态码 `0` 表示通过，`1` 表示测得偏差超限，`2` 表示输入不兼容或命令有误。

## 参与共建

可以从一个小型虚构房间开始，复现一次测量或导出问题。在 [`test/`](./test/) 下添加测试，运行 `node --test`。也可以[提交问题](https://github.com/Grimnirobser/fanmade-world-kit/issues)，附上使用的命令、预期结果和实际输出。

公开示例请使用虚构数据。请勿在问题和合并请求中附上私人平面图、个人信息、受限地点或原始拍摄资料。命令行检查全程在本机完成。只有确认投稿才会把工程发送给所选的本机接收方。
