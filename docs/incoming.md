# 成品线与双板接法是否一致

先确定两板要怎么接，再检查手里的线是否符合那一版图纸。适用于断电后已从两端设备取下、内部没有电子元件的无源一对一线束。按模壳标记核实孔号、观察方向和测试条件。接在板上时，并联地、保护器件或上下拉电阻会改变读数，不能套用本模型。

通断表来自用户录入、导入或明确标注的模拟器。专业版 CLI 负责读取设计，没有连接实物测试仪。总览分别显示目标设计、线束读数、把该记录代入装配后的结果。无论哪一项通过，都不能证明实物质量或可以安全上电。

## 在工作台核对手里的线

1. 打开「两板互联」，选好 A、B 两块板的接口与目标线序，点「验收成品线」。也能在「整机检查 → 线束与端子」选定一根线，或从一份返工单带入复测记录。
2. 填入非个人的样件编号，先确定要检查的孔。按模壳孔号核对两个测点。点「通」「断」，或勾选键盘录入后按 1、0。无法测量时点「未测跳过」，软件仍把它计入未测。点矩阵可回到任一对测点，录错时可撤回。
3. 批量记录可用空白 CSV 或矩阵，填好后导入。只有完整且自洽的记录才能回放装机后果。需要演示时选「两芯压反」或「错位、断开与多点互通」。演示会保留当前自录记录，点「恢复自录」可返回。
4. 如需返工，先核对两端的识别条件和锁定状态。下载工单后，用「再测一轮」记录同一根线的复测。换到下一根线请点「新样件」。记录保留在当前页面，刷新或关页前请「保存记录」，下次用「打开档案」重算。

## 从两块板或整机开始

```sh
node bin/boardlink.mjs connect drive --out reports/motor
node bin/boardlink.mjs incoming reports/motor/project.json --unit M-017 --out reports/inbox
node bin/boardlink.mjs incoming reports/inbox/inspection.json --read readings.csv --out reports/measured
node bin/boardlink.mjs incoming v1 --harness H2 --unit L-03 --out reports/rover
node bin/boardlink.mjs incoming field --native --out reports/two-boards
```

第二条直接使用九针对六针的接线，等价于 `incoming drive`。首次建档有 105 个空白读数，以 3 退出。将 `blank.csv` 另存为 `readings.csv`，保留测点和行序，只填最后一列。也可以填 `matrix.csv` 后给 `--read`。第四条从四板巡检车的 H2 生成 66 对测点。最后一条在专业版实际打开两份独立副本，按实读接法生成空表。也支持双板配置、整机绑定清单和板间通工单 JSON。

现场请给一根线一个不含私人信息的 `--unit` 编号。图纸号绑定规范化后的两端设计、来源摘要、针号、锁定、线束以及检测范围。换目标、换工单或改版后重新建表。要继续测同一件物料，请输入原 `inspection.json`，避免用第二轮覆盖第一轮。每份档案最多 32 轮。

|文件|用途|
|---|---|
|`blank.csv`|逐行表，1 或通为导通，0 或断为不通，? 或空白表示未测|
|`matrix.csv`|带图纸号、样件和实际针号的矩阵。保留对角线的短横线，上、下三角可只填一侧，两侧都填必须一致|
|`screen.json`|按图快速筛查的直接测点清单，序号对应全表|
|`inspection.html`|可打印的通断结论、异常行、直接证据、跨轮变化和摘要|
|`inspection.json`|可以复算的目标与历次读数。重新打开时逐项重算，拒绝改过的结果和断裂的摘要链|
|`readings.csv`、`readings-matrix.csv`|已填写的表格。模拟出口增加 `simulated-` 文件名前缀，并写入独立来源标记|
|`sources.json`|使用 CLI 实读时另存编辑器版本、会话关闭情况和原始工程读取前后的摘要|

没有金属触点的空孔不能假装测成断开。能探测全部孔位的夹具可用完整表。只有已接触点可测时使用 `--populated` 建立另一份记录，报告会逐一列出未测的预留孔。此模式下只要存在排除孔位，就不会得到全孔一致结论。

## 复现一次混合故障

```sh
node bin/boardlink.mjs incoming v1 --harness H2 --scenario mixed --out reports/mixed
node bin/boardlink.mjs incoming field --scenario swap
node bin/boardlink.mjs incoming field --scenario contradiction
node bin/boardlink.mjs incoming field --scenario screen
```

- `mixed` 同时交换前两芯、断开第三芯、连通第四与第五芯。H2 的 66 对读数有 9 对与图纸不符。能看到两组错位、A.3 和 B.3 各自孤立、A.4 / A.5 / B.4 / B.5 在同一连通组。保留主控、转接板、驱动板的网表后，能从电源追到地。存在断开和多点连接，不能用简单换位解决。
- `field --scenario swap` 对调并联供电的两芯。按电气网表复核仍能通过，但指定孔位有 4 项不符，验收仍报冲突。区分电气等效和采购图纸很重要。
- `contradiction` 让三角形上的两条边记为通、第三条记为断。软件给出实际行号和最短通路。优先复核多条矛盾链共享的测点，也要检查夹具和读数稳定性。此时不恢复实物接法。
- `screen` 仅填写快筛读数，六芯为 21 / 66，退出码 3。前三例为 2。`intact`、`open`、`bridge` 可分别演示按图、单开路及两芯桥接。模拟不写入自录档案。

## 有充分证据时生成返工单

```sh
node bin/boardlink.mjs incoming drive --scenario swap --unit M-017 --repin --anchor-a --out reports/return
node bin/boardlink.mjs retest reports/return/work-order.json --read reports/return/retest.csv
node bin/boardlink.mjs incoming reports/return/inspection.json --scenario intact --out reports/recheck
node bin/boardlink.mjs incoming reports/recheck/inspection.json --scenario intact --out reports/confirm
```

第一条发现故障，退出码仍为 2。按 A 端识别芯号，复演在 B 端调整两个端子的三步操作，原接法保持不变。第二条新复测表有 105 个空白读数，返回 3。第三条保留异常轮次，首次恢复一致仍提示独立复测，返回 3。第四条第二次一致返回 0，历史中的变化仍可查看。这里是软件演示，模拟形成的工单有醒目标识。

现场使用时去掉 `--scenario`，改为导入当前档案的实际读数。`--anchor-a` 代表已核实 A 端芯号、B 端具备退针条件。只有全表一致自洽、所有已接点组成 A 到 B 的一对一排列、预留孔保持独立、不会移动任何锁定线芯、目标设计通过时才允许出单。通断本身不能区分 A 端压错还是 B 端压错，不能确定断点在哪一厘米。压接工艺、机械锁止和额定性能仍需另行核对。

## 封胶线不能退针时

### 多根成品线先比对再验收

两块板的接法确定后，可以先把现有线束整理成库存档案，避免只凭外观挑线。每根线声明两端针数、针 1 方向、实际映射、是否封胶、是否允许退针以及插合是否已核配。

    node bin/boardlink.mjs reuse drive --stock examples/stock/drive-stock.json --out reports/stock

程序按物理孔号比较目标映射。映射一致且插合已确认才标为 direct。映射一致但未核配端子会标 direct-review。可退针的线进入返工路径。封胶错位线会调用已有的 bridgeRequest 计算出口换序板，并保留模拟来源。某根目标线芯缺失时标 unusable，不会把转接板当成断芯修复。

库存档案的 source: demo 仅用于受控演示。库存比对不是通断验收，选中的线仍需按全孔测量复测。插合、防呆、长度、压接、接触电阻、绝缘和载流需按实物与厂家资料核对。

双板模式下，如果全孔测量只有稳定的跨端错位，可保留现有接头，在成品线出口增加一块无源换序板。给 `design` 传入验收档案和 `--retain`，详见[直接出板与保留成品线](routing.md)。转接后不可再按原方案退针，否则会再次改变接法。见到断芯、多点互通或不稳定读数时，请先处理线束本身。

## 为什么能减少重复测量

把每个孔位画成一个点。所有记录为通的点对组成无向图。在稳定、理想、无源等电位模型下，连通分量必须与记录为断的点对互斥。若同一分量内记录了断，广度优先搜索给出一条最短导通链。若没有矛盾，当前连通分量本身就是一种可行补全，但不代表唯一接法。已知互不连通的分量间无需再次询问就能推断其他点对，仍保留未测标记。界面优先推荐尚能区分不同补全的测点。

设目标有 n 根线和 u 个独立预留孔，总共 p = 2n + u 个触点。全表为 p(p−1)/2 项。正常快筛先证实 n 条应通，再在 n+u 个目标分量的每两组之间各测一对，合计 n+(n+u)(n+u−1)/2 项。对于纯二值点对询问，少测某根线可能漏掉该芯断开，两个分量之间没测任何一对则可能漏掉它们合并。因此在目标接法完全符合时，这是此模型的下界。快筛不验证模型本身，异常、接触不稳或要做严格验收都需要追加直接测量。

运行 `node scripts/verify-continuity.mjs` 独立枚举六个触点的全部 32,768 份二值全表，只有 203 份符合稳定连通关系。逐一核验其余 32,565 份中的 208,200 条矛盾证据。另枚举十个触点的 115,975 种集合划分，目标快筛 15 项只接受一种，移除任何一项都能构造反例。运行 `node --test test/incoming.test.mjs test/repair.test.mjs` 核对矩阵、模拟数据隔离、跨板路径、锁定与返工。

参考 [Fluke 27 II / 28 II 仪表手册的通断测试章节](https://media.fluke.com/c76bf351-08cb-414e-90f8-b10800c17061_original%20file.pdf#page=21)和 [Cirris 的线束间歇性异常说明](https://cirris.com/testing-for-intermittent-errors-in-cable-and-harness-assemblies/)。应遵循手中具体仪表与夹具说明。同一测点反复变化可能源于样件、探头、接触或操作。二值模型无法替代低阻、绝缘、耐压或动态测试。摘要用于发现意外改动，不是数字签名。
