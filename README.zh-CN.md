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
<p align="center"><strong>你建的房间，能和别人建的走廊对上吗？</strong></p>
<p align="center">
  <a href="#快速上手">快速上手</a> ·
  <a href="./examples/studio.glb">模型模板</a> ·
  <a href="#入口格式">入口格式</a> ·
  <a href="#参与共建">参与共建</a>
</p>

不同作者可以分别建造房间和走廊。拿到走廊的入口表后，你就能在本机检查房间的门位。即使两边的坐标原点和朝向不同，也可以直接比较。

假设走廊两扇门的中心距为 **4 米**。西门对齐后，东门还有多大偏差？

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

需要 **Node.js 20 或更高版本**。克隆后无需安装依赖、注册账号或联网。

```sh
git clone https://github.com/Grimnirobser/fanmade-world-kit.git
cd fanmade-world-kit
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
> 这个工具只检查**入口标记**。网格有没有开门洞、通道是否被挡、贴图和画面质量、素材能否使用，都需要另行核对。即使标记完全对齐，门后仍可能有一堵墙。接入前请打开导出的模型，从两扇门实际走一遍。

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

检查时，每两扇门互为参照，分别从两端计算相对位置。允许的误差为**水平 20 毫米、竖向 10 毫米、净宽和净高各 10 毫米、相对朝向 1°**。两门距离越远，微小角度偏差产生的水平错位也可能越大。只有一扇门时，工具只能核对宽高。

最多支持 64 个入口标记。JSON 文件不超过 1 MiB，GLB 文件不超过 24 MiB，其中 JSON 数据块不超过 1 MiB。状态码 `0` 表示通过，`1` 表示测得偏差超限，`2` 表示输入不兼容或命令有误。

## 参与共建

可以从一个小型虚构房间开始，复现一次测量或导出问题。在 [`test/`](./test/) 下添加测试，运行 `node --test`。也可以[提交问题](https://github.com/Grimnirobser/fanmade-world-kit/issues)，附上使用的命令、预期结果和实际输出。

公开示例请使用虚构数据。请勿在问题和合并请求中附上私人平面图、个人信息、受限地点或原始拍摄资料。检查过程在本机完成，不会上传文件。
