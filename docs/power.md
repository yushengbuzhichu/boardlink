# 回地还通，为什么驱动板仍然欠压

巡检小车的 5 V 主电源可提供 900 mA，驱动板与传感板最多共用 810 mA。只看电流，还剩 90 mA。再用源端最低电压 4.85 V 减去正线和回流压降，八芯版的驱动板只能得到 **4.7418 V**，低于 4.75 V 下限。辅助电源的 35 mA 也从公共地返回。

这里的原理图网表由嘉立创 EDA 专业版 CLI 读取。[接口清单](../examples/system/)给出各板的电气声明，[线束参数](../examples/system/power/rover.json)、[备料与储备要求](../examples/system/power/stock.json)是示例假设。没有实物线阻、温升或通电测量。读取工程无法自动获知现场线长或压接质量。

## 断线后电压合格，触点还够用吗

[循环泵装配](../examples/field/pump-system.json)是一个可手算的 24 V、1.8 A 声明示例。六针座的 1、2 并联供电，5、6 并联回流，中间两针传信号。每根铜线长 850 mm，导体按 50 °C，两端各计 6 mΩ。下面的 70% 是示例给出的设计选择。实际选值要结合工况、温升、压接质量及供应商指导。

|运行条件|承载最大电流的触点|单触点表值|设计上限|触点余量|负载最低电压裕量|
|---|---:|---:|---:|---:|---:|
|原装 AWG 24，正常|900 mA|2 A|1.4 A|+500 mA|+1334.39 mV|
|原装断开 W:1|1800 mA|2 A|1.4 A|−400 mA|+1251.58 mV|
|四芯换成 AWG 22 后断开 W:1|1800 mA|3 A|2.1 A|+300 mA|+1331.11 mV|

打开「供电复核」，选「循环泵 · 断芯与触点」，在断线试验中选 W:1。负载图显示电压裕量，右侧列表切换到触点余量，单位为 mA。点击「触点选型」可按实际板座分别配置两端。将控制板一端改为 90%，另一端保留 70%，会只剩泵端超限。恢复原值，点击「求最少换芯」和「采用并复算」，对比同一断线工况。

![断开第一根正线时，负载电压仍达标，第二根正线两端都超过设计上限](evidence/contact-fault.png)

![两端分别选择实际板座和压接端子，再逐芯核实绝缘外径](evidence/contact-selector.png)

![保留相同断芯目标，换四根后逐项对照触点余量](evidence/contact-fixed.png)

使用自己的整机时，先补全供电参数，再点「启用触点核对」。如果某个参与供电的端口没有收录其对应孔数的通流表，页面会列出缺口，不能借用邻近针数的额定值。普通供电复核可单独使用。

在仓库根目录执行。第一条应返回 2，第二条和第三条应返回 0。把供电配置的 `terminals` 整项省去时只复核原有项目，漏掉其中一端则会拒绝输入。

```sh
node bin/boardlink.mjs power examples/field/pump-system.json --profile examples/field/pump-power.json
node bin/boardlink.mjs power examples/field/pump-system.json --profile examples/field/pump-power.json --stock examples/field/pump-stock.json --fix --out reports/pump
node bin/boardlink.mjs power reports/pump/system.json --profile reports/pump/profile.json
node scripts/verify-contact-current.mjs
```

线束备料只有保持、W22、W20 三种选择。四根导体有 81 种组合，其中 16 种同时满足正常及四个单断目标，最少需更换四根，同根数优先取额外标称铜体积更小的方案。独立脚本用两支路并联分流公式核对 405 个工况、2,592 个触点读数。`terminal-current.csv` 逐针列出改前、当前及并联复核信息。断路工况不会产生虚构读数，可在 `loads.csv` 和报告查看原因。

额定值取自 JST [BNI 规格书第 1 页](https://www.jst-mfg.com/product/pdf/eng/eBNI.pdf)和 [PSI 规格书第 1 页](https://www.jst-mfg.com/product/pdf/eng/ePSI.pdf)，仅用于已收录的单排板座。按总孔数和每芯实际 AWG 查全回路通流表，不折算成在用针数，不插值。单芯电流上限和触点设计上限分别检查。对同束且两端节点相同的并联线，若合计峰值超过组内最小单触点表值，本工具采取保守策略，暂停采用并要求专门复核均流。没有将表值乘以并联数。跨束并联、动态电机浪涌、温升和实际工艺需要另验。

[三站原装清单](../examples/stations/current-power.json)和[换键后清单](../examples/stations/keyed/current-power.json)给出两套工程的复现方式。`rs485` 还会核对板端利旧或改版后的网表料号。装配独立执行 `power` 时按输入声明计算。插头、绝缘外径与使用比例仍须用户提供。

```sh
node bin/boardlink.mjs rs485 field --native --profile examples/stations/current-power.json --out reports/field-current
node bin/boardlink.mjs rs485 examples/stations/keyed/field.json --native --profile examples/stations/keyed/current-power.json --out reports/keyed-current
```

## 在工作台重现

1. 运行 `node bin/boardlink.mjs serve --open`，打开「供电复核」。先选「八芯单回地 · 演示」，查看 DRV/J30.1 的正线和回地。点击针脚可查看原理图与 PCB 定位信息。
2. 切换「九芯双回地 · 演示」，点击「从专业版重读」可在已安装客户端的机器上读取四个独立副本。不连接客户端时可以用随包网表回放。
3. 在「断线试验」选 H1:2。此时还有 H1:9 回流，[连通性检查](resilience.md)能找到绕行通路，剩余地线承担更大电流。驱动板欠压 8.22 mV。
4. 检查「最少换芯方案」的排除依据，点「采用并复算」。同一处断线下，驱动板电压回升到 4.7606 V。可撤回改动，或导出改前改后参数与工单。演示工况不会改写整机检查页的输入，也不会修改原生工程。

![原装时 H1 第 2 芯断开，驱动板欠压，列出三根换芯候选](evidence/power-before.png)

![由专业版读取四份工程，复算后一项正常和四项断线目标均达标](evidence/power-after.png)

## 从命令行重现

以下四条在仓库根目录执行，预期退出码依次是 2、0、2、0。第四条须先打开专业版，离线可去掉 `--native`。输出目录须为新路径。

```sh
node bin/boardlink.mjs power v1 --profile examples/system/power/rover.json --scan
node bin/boardlink.mjs power redundant --profile examples/system/power/rover.json
node bin/boardlink.mjs power redundant --profile examples/system/power/rover.json --watch H1:2,H1:9,H2:2,H2:6 --stock examples/system/power/stock.json --scan
node bin/boardlink.mjs power redundant --native --profile examples/system/power/rover.json --watch H1:2,H1:9,H2:2,H2:6 --stock examples/system/power/stock.json --scan --fix --out reports/rover-power
```

- `--watch` 将列出的芯**分别**断开，每种状态独立计入验收，并覆盖工况文件中的同名列表。
- `--disconnect H1:2,H1:9` 表示**同时**断两芯，也计入验收。此时回路已断，加粗其余线材无法恢复。软件列出受影响的负载，不给浮地端编造电压。
- `--scan` 逐根排查供电与回流线芯。未指定的故障单独列示，不改变验收范围。九芯版额外排查的六种断芯仍会导致断路。
- `--stock` 加入工况的电压与逻辑储备要求，并搜索备料。仅找到方案时，原始输入的结论保持不变。`--fix` 需要备料与输出目录，只有完整搜索并复核通过的方案才会写入新配置。

|九芯版工况|换前最低负载裕量|换后最低负载裕量|
|---|---:|---:|
|正常|+10.31 mV|+29.13 mV|
|断 H1:2|−8.22 mV|+10.60 mV|
|断 H1:9|−8.22 mV|+10.60 mV|
|断 H2:2|−1.57 mV|+15.34 mV|
|断 H2:6|−1.57 mV|+21.94 mV|

改动为 H1:1、H2:1、H2:2 由 AWG 22 加粗到 20。正常工况最低裕量负载得到 4.7791 V，满载线损从 70.46 降至 56.83 mW。五个目标工况中最小逻辑裕量为 12.98 mV。最差负载裕量距 10 mV 要求仅有 **0.60 mV**，接触电阻或温度变化就可能使它失效。签发实物工单前应改用元件极限值并实测。

在这批指定的六根备选芯中，两端拟选的 XA、BNI 压接件均排除了 W18。余下 W20 候选按换 0、1、2、3 根依次完整核算 1、6、15、20 种组合。前三层均无解，三根层有三解。先取换芯根数最少，再取额外标称铜体积最小，示例为 286.65 mm³，平局按编号确定。锁定芯不动，原支路限流不放宽。原线指定过线阻时，新线同样须提供线阻。同组的两端按[可选板座和压接件](connectors.md)检查针数、线规、绝缘外径。选型由备料清单提供，真实装机型号、载流降额和装配空间仍需核对。

`--budget` 默认 12000，最高 50000。耗尽之前没有完整检查当前层时，不能证明最优，不生成可采用的最少换芯工单。没有允许的换线能恢复通路、候选全部不合格、预算不足，会分别说明。

## 换成自己的设备

先按[装配与绑定](assembly.md)导入整机，再在「供电复核」选择「使用整机检查中的装配」。可用「线束参数」逐项填写或从「供电配置」导入 JSON。先试[独立两米阀组](../examples/field/valve.md)，正常与欠压两种结果均可手算。

|字段|输入与检查|
|---|---|
|`returns`|每个源、负载及待复核信号端的本板地针，以 `板/位号.针号` 索引。各板按实际网络分别建模，跨板同名不会自动短接。|
|`cables`|按线束填写单程 `lengthMm`、导体 `temperatureC`、两端各自 `endsMohm`，以及 `awg` 或 20 °C 线阻 `dcr20`，单位 mΩ/m。后者优先。|
|`cores`|按 `线束:芯号` 覆盖局部参数。可用 `maxMa` 限制单芯峰值，省略时列为未核对。|
|`terminals`|可选。按每个参与供电或回流的线端填写 `family`、压接件 `contact` 和 `usePct`（大于 0、至多 100）。线束或逐芯需填 `awg` 和绝缘外径 `odMm`。详见[示例](../examples/field/pump-power.json)。|
|`mating`|按固定插合编号给出每条插合支路的 `mohm` 与可选 `maxMa`。不要把同一个接点重复计阻。|
|`signals`|显式列出收发针脚与驱动、接收的低电平上限和高电平下限，单位 V。若装配中已有阈值，二者必须一致。|
|`watch`|要求独立模拟断开的线芯编号。列表为空时只要求正常运行，命令行仍可额外指定断开。|

原装电气检查冲突或待确认时中止数值分析。每条供电网络要求单一正直流源，须有输出范围、供电能力、负载范围和最大电流。最多 128 个负载、2048 条支路和 512 组信号测点，每个连通片至多 256 个板内节点，一次最多逐芯重放 128 根。

## 计算与独立验证

单芯电阻采用 `R = 长度(m) × dcr20 × [1 + 0.00393 × (导体温度 − 20)] + 两端接触电阻`。AWG 10–32 的参考值见 [NBS Handbook 100 表 10](https://nvlpubs.nist.gov/nistpubs/Legacy/hb/nbshandbook100.pdf#page=29)。例如 AWG 20、22、24 在 20 °C 时分别按 33.2、53.2、84.2 mΩ/m。压接电阻独立输入。实际绞合导体优先使用对应线材资料。

[直流求解器](../src/dc.mjs)按板内网络合并等电位节点，按支路电导建立[节点方程](https://ocw.mit.edu/courses/6-071j-introduction-to-electronics-signals-and-measurement-spring-2006/9d19116cbabeada1c98004a4367a0ee0_nodal_mesh_methd.pdf)。各连通片分别选取参考点，对约化矩阵作 Cholesky 分解。每个负载从 0 到声明上限独立变化。按贡献符号分别累加得到每项极值。所有负载全开时，某支路电流可能因方向相反而部分抵消，所以还须核对更大的局部峰值。程序另解满载工作点，检查电流平衡和功率守恒。

负载脚电压要扣除正线及回流两侧压降。对单端信号，接收端看到的电平等于驱动端电平加发送端地电位再减接收端地电位，分别检查高、低电平裕量。可参照 [ADI 远端负载压降](https://www.analog.com/en/resources/design-notes/2017/09/14/04/06/control-the-voltage-of-a-remote-load-over-any-length-of-copper-wire.html)和 [TI 地电位差说明](https://www.ti.com/document-viewer/lit/html/SBAA822/GUID-195F4C10-9C64-49C3-8486-E4260C9F0BD5)。

```sh
node --test test/dc.test.mjs test/power.test.mjs test/power-plan.test.mjs
python scripts/verify-dc.py
```

第二条使用 Python 标准库有理数，另建支路电流方程并枚举全部负载角点。固定种子的 240 张网络共 2976 个角点、20995 项数值对照，332 条支路的峰值高于满载绝对电流。查看[独立核验记录](evidence/dc-oracle.json)和[专业版两版四板读取、摘要、换线及断芯记录](evidence/power-live.json)。后者记录工程读取和软件计算，不能替代台架测试。

## 导出与边界

采用三根换芯的命令会写出 `index.html`、`report.json`、`system.json`、`profile.json`、`before-profile.json`、`stock.json`、`loads.csv`、`currents.csv` 与 `wire-changes.csv`。读取 `system.json` 和任一工况文件可复算。线芯电流正方向为 A 到 B，负数表示反向。工单留有空白实测栏。

本模型限定为稳态直流、独立有界电流负载。尚未包含 PCB 铜箔电阻、机壳等寄生回流、负载随电压变化、启动浪涌、自热耦合、信号波形或接触老化。不能据此给出整机安全、产品认证、可量产或允许上电的结论。
