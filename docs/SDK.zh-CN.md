<div align="center">
<table><thead><tr>
<th width="120"><a href="./SDK.md">English</a></th>
<th width="120"><a href="./SDK.zh-CN.md">✓ 简体中文</a></th>
</tr></thead></table>
</div>

# World Kit 开发接口

[工作台用法](../README.zh-CN.md) · [类型声明](../src/index.d.mts) · [示例连接表](../examples/campus/layout.json)

从本地工程引用 ES 模块，或将克隆下来的目录作为本地依赖安装。几何接口可以在 Node.js 20 以上版本和现代浏览器中独立使用。浏览器工作台使用本机安装的渲染器。以下命令从仓库根目录执行。

## 连接两个空间

把代码保存为根目录下的 `join.mjs`，运行 `node join.mjs`。请确保目录里没有同名的 `pair.worldkit` 和 `pair.glb`。

```js
import { writeFileSync } from 'node:fs'
import {
  templateGLB, space, createProject, addSpace, assemble,
  saveProject, exportGLB, summary
} from './src/index.mjs'

const a = space('foyer', '门厅', templateGLB('hall'))
const b = space('link', '连廊', templateGLB('passage'))
const project = addSpace(createProject('两间试接', a), b, {
  from: 'foyer', exit: 'east', entry: 'west'
})
const result = assemble(project)
console.log(summary(result))
writeFileSync('pair.worldkit', saveProject(project), { flag: 'wx' })
if (result.ok) writeFileSync('pair.glb', exportGLB(result), { flag: 'wx' })
```

把模板换成 `readFileSync('my-room.glb')` 或浏览器的 `File.arrayBuffer()` 结果，即可使用自己的模型。首个空间作为布局基准，按编号排序的第一扇门放在原点并朝向 +Z，避免导出时的整体旋转改变通行网格。相邻模块整体移动，使两侧门心重合、向内的轴相反。求出每个空间的位置后，会再检查所有连接，包括闭环上额外的门。所有空间都应使用米制尺度。

## 常用接口

| 调用 | 结果 |
| --- | --- |
| `templateGLB(kind, { size, opening })` | 产生 GLB 数据。size 是可选的宽度与进深数组，opening 是全部门洞的净宽和净高数组，单位为米。详见[模板尺寸](../src/templates/campus.mjs)。 |
| `space(id, name, bytes)` | 读取静态模型。编号以小写字母开头，只含小写字母、数字或连字符，最长 32 位。 |
| `withMarkers(space, markers)` | 在原始模型坐标下设置[入口标记](../README.zh-CN.md#入口格式)，返回新空间。 |
| `available(project)`、`candidates(project, space, preferredId)` | 查询空闲入口和按优先级排序的候选连接。候选只代表尺寸匹配，仍需作者确认。 |
| `addSpace(project, space, pair)`、`removeSpace(project, id)` | 返回新工程。添加时可省略连接，先独立摆放。未全部连接的工程可以保存，不能试走、合并或投稿。 |
| `layout(project)` | 返回各空间的姿态、已变换几何、接缝偏差和边界。 |
| `assemble(project)` | 进一步检查地板、门洞净空、碰撞和可达范围，计算路线。读取 ok 和 issues 判断结果。 |
| `worldPoint(pose, point)`、`localPoint(pose, point)` | 在局部坐标和工程坐标间转换。pose 依次为 x、y、z 和朝向弧度，point 可以省略朝向。 |
| `saveProject(project)`、`openProject(bytes)` | 保存和重新打开可编辑工程。允许保存未通过检查的草稿。 |
| `exportGLB(result)`、`encodeModel(space.model)` | 导出已通过检查的合并模型或某个独立空间。合并后移除已配对标记，重命名剩余入口避免撞名。 |
| `summary(result)` | 导出可序列化的检查摘要，含每个空间的位置、门位状态和路线。 |

`result.walk.route` 是由 [x, z] 组成的路径。每次移动前调用 `result.walk.canTravel(previous, next)` 检查整条移动线段。通过 `result.walk.roomAt(x, z)` 读取所在空间。示例的眼高是 1.62 米。跨门时也会持续检查附近墙壁和转角。

## 文件与范围

- **模型** 见[输入支持与转换](./Import.zh-CN.md)。底层 `decodeModel` 只读独立的静态 GLB。用于作者导入的 `await ingestFiles(files)` 还会处理配套数据、解压及静态转换。保留源文件和自己的交互实现。
- **可编辑工程** 按 UTF-8 JSON 写入，格式为 `world-kit/1`，包括 title、parts 和 links。每个 part 有 id、name 和以 base64 编码的 glb。每条 link 包含 from、exit、to 和 entry。位置及通行情况由接收端重新计算。
- **文件连接表** 使用 `world-layout/1`，每个 part 用 file 指定同目录下的本地 GLB 文件名。运行 `node kit.mjs join examples/campus/layout.json campus.worldkit`，再到浏览器打开生成的工程。
- **容量** 每个工程最多 12 个空间、64 条连接、96 个入口、30 万个三角面、55 万个顶点、其中扫描点最多 25 万个、384 个网格批次、24 张图片。图片总计最多 16 × 1024² 像素，单边最多 4096。单个 GLB 不超过 24 MiB，其中 JSON 数据块不超过 1 MiB。工程文件含 base64 编码，最多 48 MiB。工程可以保存，但合并后仍有可能超出单个 GLB 的大小或入口数量限制。
- **通行** 入口和障碍物附近使用 4 厘米网格，身体半径 21 厘米，站立净高 2.02 米，净宽至少 70 厘米。网格上限为 150 万格，每轴不超过 3500 格。稀疏平地用 `grid.axisX`、`grid.axisZ` 储存非均匀边界。用 `cell` 和 `coord` 做坐标换算。高程模式下用 `walk.groundAt(x,z)` 取地面高度，路线长度仍为水平路程。
- **画面** 自动提示帮助定位过重的场景或缺少贴图的模型。示例使用顶点色，不要求每个物件都有贴图。请实际检查尺度、光照、遮挡和目标设备表现。帧率只代表刚完成的本机试走。

## 从现有作品接入

把示例保存到仓库根目录运行。先执行 `node examples/build-streets.mjs demo-source`，保持生成的英文文件名。输入文件用 `{ name, data }` 表示，data 为 Uint8Array 或 ArrayBuffer。所有配套文件都需要显式传入。

```js
import { readFileSync } from 'node:fs'
import { ingestFiles, suggestJoin, sampleProject, assemble } from './src/index.mjs'

const name = 'Willow Market.glb'
const guest = await ingestFiles([{ name, data: readFileSync('demo-source/' + name) }])
if (!guest.project || !guest.info.ready) throw Error(JSON.stringify(guest.info))
const result = suggestJoin(sampleProject(), guest.project, { source: 'hall/north' })
if (!result.project) throw Error(result.reason)
const scene = assemble(result.project)
console.log(result.choice, scene.ok, scene.walk.length)
```

- `importScene(files, options)` 同步读取无需解压的模型，`ingestFiles` 增加 ZIP、FBX 和压缩几何。传入 `{ up: 'Z', scale: 0.01 }` 将 Z 朝上的厘米制模型换算为米。单位先转换，区域中心和开门尺寸按米填写。
- `info.ok` 表示作品内部通行通过，`info.ready` 还要求存在可用的空闲入口。超出地面范围时可能返回 `project: null`。请向作者展示 `info.errors` 和 `info.notices`。实际接入还需再验宿主。
- `inferEntrances(part)` 只返回候选标记。用 `withMarkers` 写入副本。`suggestJoin` 尝试接法并逐次检查。可选 `source` 和 `target` 都用 `空间编号/门编号`。结果里的 `choice.bridge` 是独立长廊的长度，0 表示直接相接。明确指定 `joinProjects(host, guest, choice)` 时，请另行 `assemble` 检查。
- `mode` 可以是 `auto`、`original`、`repair`、`doorway`、`exhibit` 或 `district`。后四种会替换标记、开门、缩放展示或裁剪区域。先预览，再由作者确认。高程单独用 `terrain: true`。用 `space.model.look` 选择 `day`、`evening` 或 `night`。`world-kit/1` 保存各空间光线。

## 审核端适配

运行 `npm run studio` 会启动本机审核箱，并在终端输出一次性审核链接。请在新标签页打开。审核授权仅保存在该页面的内存里，四小时后失效，刷新也会失效。重新运行带 `--review` 的服务可取得新邀请。作者身份使用浏览器 Cookie，想继续查看自己的投稿，请使用相同浏览器身份和端口。

要连接已有平台，请在可信的服务端通过 [Node 服务模块](../studio/server.mjs) 调用 `serveStudio({ inbox, receiverName, port })`。运营方负责提供可信收件箱及身份配置。工程文件不能指定接收地址或执行程序。提交的模型先由独立工作线程检查，再交给收件箱。

| 方法 | 职责 |
| --- | --- |
| `put(actor, { title, credit, note, consent, bytes })` | 保存重新校验后的工程，识别重试，返回待审核收据。 |
| `list(actor)`、`read(actor, id)` | 返回该身份可见的收据或通过校验的文件。作者只能看自己的记录。 |
| `decide(actor, { id, action, reason })` | 审核员可通过或写明理由退回待审版本。仅作者可撤回本人投稿。 |
| `close()` | 关闭存储。 |

收据字段有 id、title、credit、note、state、reason、created、digest、size。请勿在响应中附带作者身份标识。独立版默认目录为 `~/.fanmade-world-kit/inbox`，最多 512 MiB 工程内容和 2,000 条收据。一个目录只运行一个服务。需要单独的本地目录时用 `--data=/your/folder`。撤回不会移除已经导出的副本或备份。

服务仅面向可信的本机使用环境。开放公网还需要正式账号、隔离转换、素材权利审查、滥用防护和存储政策。分享前核对内嵌图片并移除敏感元数据。

## 对接本机 World

使用 `serveStudio({ world: true, dir })` 可以启用单进程示例。该示例的操作记录保存在收件箱目录内。生产对接时由宿主自己提供 `serveStudio({ inbox, world, receiverName, port })`。参考[示例存储](../studio/local-world.mjs)和[接入校验](../studio/gateway.mjs)。

- `world.host` 是可信的宿主工程字节。`world.slots` 是最多六个 `{ slot, exit, label, cn }`，每个出口只能绑定一次。出口用 `part-id/marker-id`。`world.catalog()` 只提供当前授权且开放的入口、版本和标题。`world.back?.()` 可返回宿主的本机地址。嵌入仅允许显式配置的回环来源。
- `put` 的可选 `share` 只有布尔值 true 才允许本机展示。旧收据默认为未授权。重试去重必须包含授权状态。展示副本不包含投稿说明和署名。请在提交之前确认是否需要在作品画面内署名。
- 收件箱增加 `mounts(actor)`、`mountHistory(actor, slot)`、`mount(actor, { slot, revision, id, entry })`。它们只接受审核员。未使用入口从 0 开始，写入时比较版本。清空时 id 和 entry 都为 null。切换需要重新验证作品和授权。撤回应当令所有相关入口失效并推进版本。
- `resolveMount(slot, revision)` 仅限服务内部，返回当前入口、标题、版本、门位与校验过的字节。不能直接暴露给访客。生成访问副本前会重做拼接，之后再次检查当前版本。访客从 `/world` 进入。

## 复测

```sh
npm ci
npm test
npm run check:editor
npm run check:import
npm run check:import -- --touch
npm run check:studio
npm run check:editor -- --touch
npm run check:studio -- --touch
```

浏览器验收使用本机 Chrome 和临时收件箱。附加 `--out=NEW_FOLDER` 可保存截图。触屏选项是手机视口模拟。
