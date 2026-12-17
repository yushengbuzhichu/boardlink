# 同一排插座，插错一只会发生什么

控制柜的阀、编码器和风扇都用二针接插件。三路按设计连接时都正确。检修时拿错一根线，24 V 电源却可能通过另一条线束回到地。看一块板的 DRC 或单独检查每条线序都看不到这条路径。

在仓库根目录运行 `node bin/boardlink.mjs serve --open`，进入「端子防呆」。先选「三路电源」，点击「追踪电气路径」。选择第 02 项，沿 J3、J2 回查电源地。可点「导出此装配」得到可独立复算的整机输入。

![一只插头错座，经过另一条线束形成电源与地的通路](evidence/keying-short.png)

## 两个可以重放的现场问题

### 共地面板

[整机声明](../examples/field/panel-system.json)和[装配清单](../examples/field/panel-keys.json)描述 24 V 阀、5 V 编码器和针序相反的 12 V 风扇。面板的三只 PSI A 键线壳相互够得到，电源侧三只插头固定在各自位置。这里使用声明数据，没有面板实物。

```sh
node bin/boardlink.mjs keying panel
node bin/boardlink.mjs keying panel --fix --out reports/panel-01
node bin/boardlink.mjs system reports/panel-01/replay/02.json
node bin/boardlink.mjs keying reports/panel-01/system.json --profile reports/panel-01/keying.json
```

依次退出 2、0、2、0。第二条命令保留原装清单、矩阵及错误装配，另外生成目标清单。第三条重算原装误插，第四条检验正常接线下的新选型。换件工单只说明要更换哪些物料。

- 单插 6 次。第 02 项把 L1 的 B 端从 J1 改插 J3，L3 的 B 端悬空。短路路径为 `SUP/P1.1 → PANEL/J3.1 → PANEL/J2.2 → SUP/P2.2`，涉及 `L1:1` 和 `L2:2`。两只面板端子之间通过板内共地铜线相连。
- 互换 3 次。原位置不留空，两根插头交换板座。9 种装配的首要冲突中，6 项为 `POWER_SHORT`，3 项为 `VOLTAGE_RANGE`。单个事件还可能包含断路等其他问题。
- 锁定 J1，在给定备料范围内 J2 换成 B 键、J3 换成 C 键。每端各换一只板座和一只线壳，共 4 件，6 个错误方向都有厂家异键依据。若把 J2 线壳也锁住，至少要隔离 1 对。

### 50 m 采集干线

[三块采集板](stations.md)共 88 个器件。按 `CTRL/J2、LINE/J1、LINE/J2、END/J1` 的顺序，原装板座为 B、A、B、A。它们来自专业版原理图网表。线壳、线材、锁定条件和检修时插头能伸到哪里由装配人员声明。相同工程在下面四种场景中的结果不同。

|`--scenario`|能碰到的其他板座|原装错误方向|求解结果|
|---|---|---|---|
|`installed`|只有中间站两端互达|2 个，均受阻|保留原装，退出 0|
|`service`|主站与中间站的三只插头同台|6 个，其中 2 个能插入|有 1 对可误插，唯一方案换 2 件。原装退出 2|
|`bench`|四只全都互达，板座与线壳均可换|12 个，其中 4 个能插入|至少仍有 1 对，4 种并列最优方案，退出 2|
|`locked`|与 `service` 相同，旧线壳全部固定|6 个，其中 2 个能插入|至少仍有 1 对，退出 2|

![同台检修时，两只 B 键会接纳对方的插头](evidence/keying-service.png)

在 `service` 中，保持主站和末站不变。LINE 的 J1 仍用 A 键，只改以下两件。W2 的 A 端表示线束的起始端，其机械键由 B 改为 C，两个字母的含义要分开。

|位置|原装|改版|
|---|---|---|
|LINE/J2 板座|`B06B-BNIMK-B-1`|`B06B-BNIEK-C-1`|
|W2:A 线壳|`BNIRP-06V-B-M`|`BNIRP-06V-C-E`|

```sh
node bin/boardlink.mjs keying field --scenario service
node bin/boardlink.mjs keying field --scenario bench
node bin/boardlink.mjs keying field --scenario locked
node bin/boardlink.mjs keying examples/stations/keyed/field.json --profile examples/stations/keyed/keying.json
```

前三条预期退出 2。第四条使用随仓库提供的新版绑定和选型，预期退出 0，6 个错误方向全部受阻，不用再换件。四只全部互达时只有三种键，至少有两只共用同一种键。可以加隔板或改变线缆固定点，重新核实可达范围。未确认实际结构前应保留风险。

![四只同台，比较哪一对还需要隔离](evidence/keying-bench.png)

## 从清单到可编辑工程

先打开嘉立创 EDA 专业版。工作台选择「三只插头同台检修」，在「换型方案」里点「采用方案 1 并复查」。这一步只在内存里复核目标清单。再次进入「换型方案」，点「生成并实读改版工程」。等待原装三站和新版工程逐份读完，下载 ZIP 后整体解压。

```sh
node bin/boardlink.mjs doctor
node bin/boardlink.mjs keying field --scenario service --fix --native --build --out reports/keys-01
node bin/boardlink.mjs keying reports/keys-01/field.json --profile reports/keys-01/keying.json --native
node bin/boardlink.mjs rs485 reports/keys-01/field.json
```

每次导出使用新目录。第二条命令为初始三站核对工程摘要与离线网表，在新目录生成中间站，核对板座、结构、原理图和 PCB 双网表。第三条独立重开交付的三份工程。第四条复算线序、供电和终端。换型后只拿新版选型配旧网表会因料号不符被拒绝。

![工作台经过 CLI 生成并读回新版工程](evidence/keying-ready.png)

[新版中间站目录](../examples/stations/keyed/relay)内的 `BL-field-relay-keys-AC.eprj3` 须与 `sch`、`pcb` 目录一起保存。主站和末站引用原有样例。[本次实读凭证](evidence/keying-live.json)记录输入摘要、换件、回插和重新打开的结果。可对照[原理图](evidence/keying-schematic.png)和 [PCB](evidence/keying-pcb.png)右侧的 J2 与 KEY C。

本次在 4.1.128 上实读。新版有 29 个器件、115 个电气焊盘、213 段走线、6 个过孔、33 个网络。几何检查逐项比较器件位置、方向、外形预留、焊盘、机械孔、走线和过孔。两项 DRC 均为 0。回插后整机接线、供电和测阻结果保持一致。ZIP 只收录显式列出的交付文件，浏览器逐包核对 SHA-256。重新生成会分配新的工程标识和时间，跨次应比较型号、几何、网表与复核结果。

**自动改版本轮仅支持内置三站、已核对几何的六针 BNI 板座。** 其他装配可计算风险、重放、选型、导出清单。自定义 JSON 不会继承实读凭证。未做实物试插、热测试、线束工艺或装机验证。

## 导入自己的装配

工作台可从「输入数据」选择当前整机，也可导入 [system.json 格式的多板装配](assembly.md)。勾选要联检的端子，选择已装板座与线壳。默认所有选中的端子互相可达。打开「选型与锁定」逐端填线材与工艺参数，最后导出 `assembly.json`。若实际孔序不连续，请直接编写组合包。组合包只包含 `project` 和 `profile` 两项，分别为整机与下述配对清单。

```sh
node bin/boardlink.mjs keying examples/field/panel-system.json --profile examples/field/panel-keys.json
node bin/boardlink.mjs connectors 6
```

`profile` 的 `schema` 是 `boardlink-keying/1`，`title` 可选，`seats` 为 2–64 只不重复的板座。每一只必须对应整机中已有线束的端点。范围外端点单独计数。完整实例见[配对清单](../examples/field/panel-keys.json)。

|字段|含义和缺省行为|
|---|---|
|`port`、`family`、`housing`|例如 `LINE/J2`、`bni-b`、`BNIRP-06V-B-M`。须提供实际线壳，否则无法区分原装错配。对三站和有料号的干线绑定额外比对原理图|
|`contact`、`awg`、`od`|压接件、线规与绝缘外径 mm。尺寸不符拒绝，资料不足保留待确认。混装线径须逐芯核实|
|`pin1`、`cavities`|元件面俯视的针 1 方向 `top` 或 `bottom`。孔序数组逐孔指明对应的板端针号，默认 `["1","2",...]`，每个针号恰好一次。旋转整只板座不改变孔序|
|`reach`|这只插头能碰到的其他板座。省略表示全部其他座，空数组表示其余均不可达。反方向单独声明，不以板上直线距离推断|
|`allowed`|同系列、同针数允许替换的键位，例如 `["bni-b","bni-c"]`。省略时按目录，不能填空数组|
|`lockBoard`、`lockPlug`|独立锁定板座和线壳。默认都可换。已封胶的线壳可只锁这一端|
|`boardCost`、`plugCost`|每件的更换成本，0–1,000,000 的整数，默认各为 1，单位由同一张清单统一约定|

## 判断依据及计算边界

1. **机械判断。** 同一配套线壳可误插。同系列同针数仅在厂家明确提供不同机械键位时判为阻挡。见 [JST BNI](https://www.jst-mfg.com/product/pdf/eng/eBNI.pdf) 与 [JST PSI](https://www.jst-mfg.com/product/pdf/eng/ePSI.pdf)。跨系列、其他针数组合或证据不足保留未知。定位柱、颜色和锁扣各有作用，不能单独证明两只插头互斥。详见[系列及型号表](connectors.md)。
2. **误插重放。** 插头带着线芯按腔位移动。单只误插时被挤出的线端悬空，原座没有电气接通。两只互换要求两个方向都够得到且配套。预期插合本身不成立时停止重放。每次重新计算整机，未触发电气规则的同壳错座仍是机械风险。暂不模拟偏插、中途接触、强插或三个以上同时错位。
3. **最少换件。** 只要一个方向可达，就为该座对建立约束。按剩余可误插座对数、总成本、更换件数依次最小化。求解器按局部候选数量与新增邻接关系安排变量消元，逐项合并成本，用大整数累计全部并列最优解。每座最多 3 种键。CLI 默认示出 6 个方案，工作台最多 16 个。并列方案需明确选择，CLI 用 `--fix --use 方案号 --out 新目录`。有未知项、电气异常或仍需隔离时不会自动采用。
4. **计算规模。** 默认预算 350,000 个局部赋值，`--budget` 最大 2,000,000。超限显示未完成，不声称无解。电气重放上限为 512 项，并按针脚与线芯总量缩减。记录实际计算数与事件总数。CLI 导出前 12 份原装重放输入，工作台可单独下载已计算的其他事件。高密度场景应按有实物隔离依据的区域拆分。
5. **结果复核。** `node scripts/verify-keying.mjs` 对 1,400 组固定种子小图穷举 1,780,361 种分配，比较残留座对、成本、件数、并列计数和返回的每个代表方案。含 283 组并列最优和 590 组仍须隔离。详见[开发记录](development.md)。

报告中的 `matrix.csv` 和 `seats.csv` 对应当前装配，`events.csv` 对应原装事件。采用后会额外保留 `original-keying.json`、`original-matrix.csv` 和 `changes.csv`。工单的「实物料号核对」「试插复核」由现场人员完成。软件结果只用于设计复核。
