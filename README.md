# 板间通 · BoardLink

嘉立创 EDA 多板互联与线束检查工具，工具生态赛道。

#嘉立创EDA AI生态热身赛

**三块板各自通过 DRC，接上线束就能正常工作吗？** 板间通从嘉立创 EDA 专业版网表沿真实针号追踪跨板连接。它把板内的网络、板间的线序和用户声明的装配条件放在一起核对，给出能复算的返工方案。

|现场问题|可运行的案例|可以核对的结果|
|---|---|---|
|拿到两块板，只知道要接哪路电源和收发器|[从芯片引脚找到插座](docs/connect.md)|实读主站和末站，从 30 对候选中找到 J2 → J1。九针主控可选六芯直连驱动，单回地版则指出缺一个地触点|
|成品线与指定孔位一致吗|[来料验收与二次返工](docs/incoming.md)|同时标出错位、孤立和桥接，回放跨板电气影响。确认是单纯错位时复演 B 端调整并生成空白复测表|
|同壳插头误入相邻板座|[共地控制柜与三站检修](docs/keying.md)|重放单插和互换，找到跨线束短路路径。换中间站 J2 和配套线壳，生成并回读改版工程|
|末站极性正确，中间站却反接|[50 m 温度采集干线](docs/rs485.md)|两段交叉互相抵消。定位到 LINE，保留 A 端，调整 B 端 4 个触点|
|驱动板改版，旧线束两端已封胶|[四板巡检车](docs/routing.md)|生成可编辑的原理图和已布线 PCB，回读两侧网表和 DRC，插回整机后冲突从 3 项降到 0 项|
|手里有多根成品线，不知道哪根能接两块板|[成品线库存比对](docs/stock.md)|按物理孔位逐根筛出直用、调头、退针或保留原线加转接板，缺芯直接拒绝|
|断芯后仍有足够电压，端子是否超限|[24 V 循环泵声明示例](docs/power.md)|按板座总孔数与实际线规查表。四根改为 AWG 22 后，目标触点最小余量从 −400 变为 +300 mA|
|两条回地都通，断一根后电压还够吗|[巡检车与阀组的供电复核](docs/power.md)|按各芯线阻和负载重算，受备料与压接件限制，找出最少换芯方案|

从双板逐芯检查到四板整机复查，核心计算均在本地执行，无需模型密钥。可查看[最初的目标和预期](docs/scope.md)、[开发与调试记录](docs/development.md)和[专业版实测证据](docs/evidence/native-system.json)。

![通过专业版 CLI 读取巡检小车的整机网表并重算](docs/evidence/03-rig.png)

## 运行

安装 Node.js 22 或更高版本，下载并解压完整仓库，保留工程文件夹结构。没有运行时第三方依赖。Windows 双击「启动板间通.cmd」，或在仓库根目录运行以下命令。

```sh
node bin/boardlink.mjs serve --open
```

初始页面回放的是专业版导出的真实网表。需要直读工程时，先打开嘉立创 EDA 专业版，运行 `node bin/boardlink.mjs doctor`。点击「从专业版重读」可通过 CLI 打开独立工程副本并重算，点故障路径上的针脚可在原理图和 PCB 中交叉定位。另可在「EDA 联动」中选择自有工程。供电页也可从端子防呆交接两端板座与压接件，实测客户端为 4.1.128。

![用实际的原理图针脚和焊盘位置回查 J30.1](docs/evidence/04-live-focus.png)

## 一键验收

运行 `npm run verify` 可离线复核 20 项，包括立项案例、整机诊断、断线与供电、成品线库存选择、三站返工和误插重放。打开嘉立创 EDA 专业版后，运行 `npm run verify -- --native --full --out reports/full-01` 做完整 27 项验收，含转接板与异键中间站的生成、实读、重新打开交付工程和独立穷举。请使用新目录。查看[中文验收表、实测记录与复现步骤](docs/acceptance.md)。

## 可复现实验

成品线库存可以先按目标接法筛选，再进入全孔验收。示例命令是 node bin/boardlink.mjs reuse drive --stock examples/stock/drive-stock.json --out reports/stock。

使用自己的工程时，按[装配与绑定指南](docs/assembly.md)选择多个连接器，声明供电、通道和针脚要求。整机检查支持从空白组建新项目，也可以参考[四板实读清单](examples/system/live-assembly.json)。

在「故障诊断 → 容错测点表」中模拟一次误记，或直接导入[错在第 17 行的模拟记录](examples/system/measurements/simulated-one-error.csv)。原装时连通表无法区分的双回地故障，在保留原装读数并拔开指定三端后，可以定位到 H2 第 6 芯。参见[判断依据、最少测试表与独立复算](docs/measurement.md)。

|运行命令|预期结果|
|---|---|
|`node bin/boardlink.mjs connect field --native`|实读两站共 59 个器件，沿供电、收发器与地线查到主站 J2 和末站 J1|
|`node bin/boardlink.mjs connect drive`|九针主控的 1、2、3、4、5、9 接驱动的 2、1、4、3、5、6|
|`node bin/boardlink.mjs connect drive8`|主控少一个地线触点，停止生成接线表|
|`node bin/boardlink.mjs design drive --direct --native --out reports/direct`|从两块板生成九转六原理图和 PCB，保留三个独立焊盘，再实读恢复接法|
|`node bin/boardlink.mjs design inspection.json --retain --out reports/keep`|按[成品线验收档案](docs/incoming.md)保留稳定错位的线束，生成出口换序板并复算|
|`node bin/boardlink.mjs incoming v1 --harness H2 --scenario mixed`|模拟同时错位、断开和桥接，66 对中 9 对不符，显示跨三板的电源到地通路|
|`node bin/boardlink.mjs demo C01`|四芯直连通过|
|`node bin/boardlink.mjs demo C02`|反接产生四处冲突|
|`node bin/boardlink.mjs demo C03 --native`|实读专业版工程，2、3 芯 UART 同向|
|`node bin/boardlink.mjs demo C04 --fix`|B 端调整为 2、1、3、4，解除两处冲突|
|`node bin/boardlink.mjs demo C05`|传感器输入范围缺失，1 芯待确认|
|`node bin/boardlink.mjs system v2 --solve H2`|发现跨板短路及两项信号冲突。720 种排列中两种可行，最少移动四端|
|`node bin/boardlink.mjs system locked --solve H2`|锁定首芯后，120 种候选均无解|
|`node bin/boardlink.mjs system v1 --batch --diagnose`|72 个变体和 126 种单故障状态，遮挡转接板后穷举 64 种拆接配置|
|`node bin/boardlink.mjs probe v1 --distance 3 --read examples/system/measurements/simulated-one-error.csv`|184 次固定测量，找到 H2 第 6 芯断开并建议复测第 17 行|
|`node scripts/verify-contact-current.mjs`|用独立分流方程复核循环泵 81 种组合、405 个工况和 2,592 条触点数据|
|`node --test`|在没有专业版的环境下复测本地解析、求解、诊断与报表|

退出码 0 表示通过，1 表示操作失败，2 表示发现冲突，3 表示待确认。可用 `--out 新目录` 导出配置、CSV 和可打印 HTML 报告。双板与整机均可加 `--native` 读取配套样板。工程是可编辑、已布线的接口验证板，未装配通电。通过仅说明已声明规则得到满足。

## 三站 RS-485 温度采集

控制柜主站经中间测温点连接末站，电源和数据共用六芯线束。三份原创工程包括 ATmega328P、半双工收发器、温度传感器、本地降压、保护、时钟和 ISP。共 88 个器件、339 个电气焊盘，首尾有终端电阻，中间站用 A、B 两种机械键位区分进出线。

```sh
node bin/boardlink.mjs rs485 field --scenario crossed
node bin/boardlink.mjs rs485 field --scenario crossed --fix --out reports/field-fixed
node bin/boardlink.mjs rs485 reports/field-fixed/kit.json --read examples/stations/readings/returned-normal.csv
node scripts/build-stations.mjs --native --read examples/stations --out reports/field-reread
```

前三条命令依次检出两次交叉、复核返工副本、核对与副本匹配的模拟回填表，退出码为 2、0、0。工作台「RS-485」可重放[七种工况与断电测阻](docs/rs485.md)，也可从专业版三站实读。最后一条命令要求安装并打开专业版。

![实读 U2 第 6 脚，在原理图和 PCB 同时核对 D1_POS](docs/evidence/field-focus.png)

[查看三份可编辑工程、原理图与 PCB 实读证据](docs/stations.md)。也可去掉 `--read examples/stations` 在新目录从零生成。六项 DRC 和两侧网表已核对，尚未打样或实机通信。

![中间站实际 PCB 画布](examples/stations/evidence/relay-pcb.png)

## 断一芯之后还能连通吗

巡检小车驱动端有两根地线，但上游 H1 第 2 芯仍是单点。换上九芯主控和转接板，回地可承受任意一芯断开。整束 H1 或 H2 脱落仍会失联。打开「断线容错」点选线芯，查看绕行路径或分离两端。参见[两版装配、专业版实读报告与独立核验](docs/resilience.md)。

```sh
node bin/boardlink.mjs resilience v1 --from CTRL/J10.2 --to DRV/J30.2
node bin/boardlink.mjs resilience redundant --from CTRL/J10.2 --to DRV/J30.2
node bin/boardlink.mjs resilience redundant --from CTRL/J10.2 --to DRV/J30.2 --bundles 1
```

上述命令按容错条件依次返回 2、0、2。

## 连通以后，电压还够吗

八芯版的 5 V 电源还有 90 mA 余量，驱动板在示例负载下却欠压 8.22 mV。九芯版多了一根地线，正常运行合格，断掉任一条指定回地仍会欠压。「供电复核」按两端压接件和备料搜索换芯方案，换三根后再算正常与四个单断工况。最差电压裕量为 10.60 mV。输入取自专业版网表与演示工况，未进行实物测量。

```sh
node bin/boardlink.mjs power redundant --profile examples/system/power/rover.json --watch H1:2,H1:9,H2:2,H2:6 --stock examples/system/power/stock.json --scan --fix --out reports/rover-power
```

查看[供电复核方法与两版实读证据](docs/power.md)，或试用另一套[两米阀组支线](examples/field/valve.md)。

![九芯版换线后复查驱动板电压和回地压降](docs/evidence/power-after.png)

## 从故障到修复

可以退针时，生成[逐步改线工单与回填复测表](docs/repair.md)。线束已封胶时，在「整机检查」选择 V2 封胶小车与 H2，打开[自动生成转接板与布线](docs/routing.md)。预览每条线路后，新建独立的嘉立创工程，用客户端读取原理图和 PCB 两份网表、检查两项 DRC，再把转接板接回原装配复算。示例中原线束保留，3 项冲突降至 0 项。

```sh
node bin/boardlink.mjs repair v2 --harness H2 --out reports/repair-v2
node bin/boardlink.mjs design sealed --harness H2 --native --out reports/sealed-board
node bin/boardlink.mjs system reports/sealed-board/assembly/system.json
```

## 误插重放与多座防呆

在「端子防呆」打开共地控制柜，追踪 24 V 阀线误插反序风扇座时经过另一条线束形成的短路。用自己的整机接线表也可以指定实际线壳、单向可达范围、锁定和物料成本，计算最少还需隔离几对。见[现场案例、输入格式与原生改版](docs/keying.md)。

```sh
node bin/boardlink.mjs keying panel --fix --out reports/panel-01
node bin/boardlink.mjs system reports/panel-01/replay/02.json
node bin/boardlink.mjs keying field --scenario bench
node bin/boardlink.mjs keying field --scenario service --fix --native --build --out reports/keyed-01
node bin/boardlink.mjs keying reports/keyed-01/field.json --profile reports/keyed-01/keying.json --native
```

前 3 条可离线运行。面板调整后 6 个错误方向受阻，原装误插仍可独立重现短路。四只插头同台且都能互达时，三种机械键至少留下 1 对可误插。后两条调用专业版，对三只同台的检修情况，只更换中间站 J2 与对应线壳，重开三份交付工程，6 个错误方向全部受阻。依次退出 0、2、2、0、0。另有[已生成的中间站工程](examples/stations/keyed/relay)与[实读凭证](docs/evidence/keying-live.json)。尚未实物试插。

![中间站右侧 J2 换为 C 键，保留原布局布线后经专业版回读](docs/evidence/keying-ready.png)

## 端子选型与物理防呆

工作台和 CLI 支持两端独立选用端子系列、节距、针 1 方向和压接线端校验。当前收录直插排针、排母、JST PH、XH、XA、VH、BNI、PSI 与 Phoenix Contact MKDS。可按 AWG 和绝缘外径筛选压接件，导出 `connectors.csv`。同款线壳即使方向相反也会提示错座风险。参见[端子选型说明](docs/connectors.md)。

```sh
node bin/boardlink.mjs connectors 6
node bin/boardlink.mjs design sealed --harness H2 --j51 bni-a:top --j52 bni-b:bottom --trace 28 --out reports/keys
node bin/boardlink.mjs design pins --order 4,8,1,3,6,2,7,5 --j51 'ph:top,awg=24,od=1.2,contact=SPH-002T-P0.5S' --j52 'xh:bottom,awg=24,od=1.3,contact=SXH-001T-P0.6' --trace 28 --out reports/connector-ph-xh
node scripts/verify-connectors.mjs
```

这次八芯代表工程用嘉立创 EDA 专业版复核了 16 个实际焊盘、两份网表和两项 DRC，输出端针 1 朝下。可查看 [PCB 画布](docs/evidence/connector-ph-xh-pcb.png)、[原理图画布](docs/evidence/connector-ph-xh-schematic.png) 和[焊盘读回记录](docs/evidence/connector-ph-xh-pads.json)。

六芯 BNI 和四芯 PSI 可选 A/B/C 机械键位。根据[原厂图纸与实测](docs/connectors.md#如何区分相邻的同针数插头)，工作台会提醒同款插头可互插，优先保留现有线束端，推荐少换端子的异键组合。专业版逐个核对非金属化定位孔。板上有定位柱的 XA 仍可能与普通 XA 共用线壳。实物插合需另做确认。

![六芯 BNI 机械异键与偏心定位孔预览](docs/evidence/keyed-selected.png)

## 许可

[MIT](LICENSE)
