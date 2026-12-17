# 板间通 · BoardLink

嘉立创 EDA 多板互联与线束检查工具，工具生态赛道。

#嘉立创EDA AI生态热身赛

**驱动板换了版本，手里的四芯线还能用吗？** 板间通把两份原理图网表与实际线序放在一起核对。每个结论都能追溯到两端的连接器、针号、网络和接口声明。

从双板逐芯检查到四板整机复查，核心计算均在本地执行，无需模型密钥。可查看[最初的目标和预期](docs/scope.md)、[开发与调试记录](docs/development.md)和[专业版实测证据](docs/evidence/native-system.json)。

![通过专业版 CLI 读取巡检小车的整机网表并重算](docs/evidence/03-rig.png)

## 运行

安装 Node.js 22 或更高版本，下载并解压完整仓库，保留工程文件夹结构。没有运行时第三方依赖。Windows 双击「启动板间通.cmd」，或在仓库根目录运行以下命令。

```sh
node bin/boardlink.mjs serve --open
```

初始页面回放的是专业版导出的真实网表。需要直读工程时，先打开嘉立创 EDA 专业版，运行 `node bin/boardlink.mjs doctor`。点击「从专业版重读」可通过 CLI 打开独立工程副本并重算，点故障路径上的针脚可在原理图和 PCB 中交叉定位。另可在「EDA 联动」中选择自有工程。实测客户端为 4.1.128。

![用实际的原理图针脚和焊盘位置回查 J30.1](docs/evidence/04-live-focus.png)

## 可复现实验

使用自己的工程时，按[装配与绑定指南](docs/assembly.md)选择多个连接器，声明供电、通道和针脚要求。整机检查支持从空白组建新项目，也可以参考[四板实读清单](examples/system/live-assembly.json)。

在「故障诊断 → 容错测点表」中模拟一次误记，或直接导入[错在第 17 行的模拟记录](examples/system/measurements/simulated-one-error.csv)。原装时连通表无法区分的双回地故障，在保留原装读数并拔开指定三端后，可以定位到 H2 第 6 芯。参见[判断依据、最少测试表与独立复算](docs/measurement.md)。

|运行命令|预期结果|
|---|---|
|`node bin/boardlink.mjs demo C01`|四芯直连通过|
|`node bin/boardlink.mjs demo C02`|反接产生四处冲突|
|`node bin/boardlink.mjs demo C03 --native`|实读专业版工程，2、3 芯 UART 同向|
|`node bin/boardlink.mjs demo C04 --fix`|B 端调整为 2、1、3、4，解除两处冲突|
|`node bin/boardlink.mjs demo C05`|传感器输入范围缺失，1 芯待确认|
|`node bin/boardlink.mjs system v2 --solve H2`|发现跨板短路及两项信号冲突。720 种排列中两种可行，最少移动四端|
|`node bin/boardlink.mjs system locked --solve H2`|锁定首芯后，120 种候选均无解|
|`node bin/boardlink.mjs system v1 --batch --diagnose`|72 个变体和 126 种单故障状态，遮挡转接板后穷举 64 种拆接配置|
|`node bin/boardlink.mjs probe v1 --distance 3 --read examples/system/measurements/simulated-one-error.csv`|184 次固定测量，找到 H2 第 6 芯断开并建议复测第 17 行|
|`node --test`|在没有专业版的环境下复测本地解析、求解、诊断与报表|

退出码 0 表示通过，1 表示操作失败，2 表示发现冲突，3 表示待确认。可用 `--out 新目录` 导出配置、CSV 和可打印 HTML 报告。双板与整机均可加 `--native` 读取配套样板。工程是可编辑、已布线的接口验证板，未装配通电。通过仅说明已声明规则得到满足。

## 许可

[MIT](LICENSE)
