# 从两块板找到接法

有两种入口。手里有完整网表、知道要连哪颗芯片时，用互联需求反查连接器。已经确定 A、B 两个口时，直接输入板间通双板配置，逐芯求解。两者都在本机重算，输出可以继续用 `check` 复核。

## 先试三组真实工程

在仓库根目录运行，每次选择新的输出目录。加 `--native` 后，板间通通过 CLI 在独立副本中读取嘉立创 EDA 专业版原理图，核对原工程前后摘要与离线针脚表，关闭专用会话。

```sh
node bin/boardlink.mjs connect field --out reports/link-bus
node bin/boardlink.mjs connect drive --out reports/link-motor
node bin/boardlink.mjs check reports/link-motor/project.json
node bin/boardlink.mjs connect drive8 --out reports/link-short
node bin/boardlink.mjs connect field --from J3 --to J3
node bin/boardlink.mjs connect field --native --out reports/link-live
```

|输入|用户要做的事|预期结果|
|---|---|---|
|[field](../examples/connect/field.json)|只接控制柜和末端测温板，寻找供电和通信口|主站 30 个器件，末站 29 个器件。6 × 5 对候选中只有 J2 → J1 同时满足 6 个触点的要求。退出码 0|
|[drive](../examples/connect/drive.json)|不经原转接板，九针主控直接带六针电机驱动板 V2|J10 的 1、2、3、4、5、9 分别接 J30 的 2、1、4、3、5、6。主控的 6、7、8 留空。退出码 0|
|[drive8](../examples/connect/drive8.json)|保留两个独立 GND 触点的需求，换单回地主控|J10 缺一个 GND 触点。不能拿备用串口或 3.3 V 电源凑数。退出码 2|
|field 限定 J3 → J3|两个六针口外观和位号都相似，能否直接使用|不满足指定信号。每端仅有一个需要的地触点，另缺五个，退出码 2|

这是已有工程的另一种装配需求。两站例仅核对接线，不沿用三站示例的长度、供电、终端或通信验收结果。驱动例中供电上限和峰值需求是示例声明，不能由网名推断。两端各有两个同网触点的电源仍是一条电源轨，不能把容量乘二。

## 使用自己的板

1. 复制 `examples/connect/field.json` 到自己的工作目录。将每端的 `netlist` 指向本地 JLCEDA 原理图网表 JSON，`project` 指向可选的 `.eprj3` 目录工程索引。相对路径以清单为准。多份原理图请补 `schematic`。
2. 每个需要传输的功能写一条 `signals`。`ref`、`number` 指向能证明该网络用途的器件引脚，可以是芯片、已核实的测试点或连接器。`model` 和 `net` 是可选的基线断言。改版后若型号、针脚或网络不符，程序停止沿用声明。
3. `role`、`voltage`、`logic`、`maxMa` 或 `drawMa` 根据器件资料和设计预算填写。`service` 在两端填同一功能名，可区分电平相同的多个 UART。例如主控 M_TX 和驱动 DRV_RX 都写 M_CMD，反方向另写 M_RSP。差分正负用同一通道名分别标 `diff+`、`diff-`。不根据 A、B 字母猜正负。
4. `contacts` 指一端同一网络要求使用的最少触点数，默认 1。重复针先按网表的针号排序选取所需数量，其余留作可选。要指定某一个物理孔位，请在双板配置中锁定它，再按该配置规划。未列入功能需求的网络仅在本次连线中禁止接入，不代表器件手册定义 NC。
5. 默认搜索 J、P、CN、CON、X、H、XS、XP、JP、HDR 加数字的位号。非标准命名或需要排除排针、调试口时，在每端写 `"refs": ["X_A", "P-OUT"]`。位号匹配只产生候选，不证明机械配合。
6. 运行 `node bin/boardlink.mjs connect 自己的需求.json --out reports/first`。多组可行时明确用 `--from` 和 `--to` 选定连接器再运行。实读时加 `--native`。如果保留离线网表，程序要求所有器件位号、针号、网络与实读一致。

`connection.html` 显示参考器件、网名、每个候选端口的孔位和缺口。`connection.json` 记录选择依据和状态。通过后才输出 `project.json`、`wiring.csv` 与 `check.html`。无解返回 2，输入缺失、通道歧义或待选接口返回 3，参数或读入失败返回 1。输出不会包含绑定文件路径。私有设计网名、型号、位号仍属于用户数据，请自行决定分享范围。

## 已经知道两端连接器

```sh
node bin/boardlink.mjs connect C04
node bin/boardlink.mjs connect C05
node bin/boardlink.mjs connect B01
node bin/boardlink.mjs connect examples/input.json
```

C04 应显示换序 2、1、3、4。C05 缺输入允许电压，等待补充。B01 输出电压超过负载范围，无源换序不能降压。已知端口允许不同针数与非数字针号。`required: true` 必接，`false` 可不接，未声明时请先确认。`locked: true` 固定原线芯的两个端点，空端也受保护。新规划可要求增减线芯，旧线束退针另用[改线工单](repair.md)。自动生成无源转接板仍限原功能支持的等针数、满接范围。

## 为什么不给所有同电平针脚随便配一对

求解分两层。组内对同一个 PCB 网络的并联触点做最小费用二分匹配，组间再匹配必须接通的独立网络。每个触点最多占用一次，两端必接点都必须覆盖，可选点有专属的空位。默认不允许两条独立 PCB 网络借对侧公共针脚并网。需要有意短接、隔离、电平转换、定制分支时，请单独设计。

程序先使实际连接芯数最少。对于同网同功能触点，在不增芯的前提下优先保留现有 B 孔，再优先同号。不同网络的选择不能靠孔号接近来消除歧义。利用最优匹配的零约化费用边与交替环，可以找出所有同样最优的真实选择，排除虚拟空位自身的排列。不同功能仍有选择时展示可选网络，请用户指定。无解时用增广路径生成一组必接触点和它们所有可用的对侧触点，说明为什么数量不够。先用完整证据求解，必要时放宽待确认项仅用于解释缺项。

模型每端最多 64 针，候选组合通过功能筛选后最多 128 对。只沿实际同网关系查找，不跨串联电阻、保险丝、隔离器或电平转换芯片。功能参考点应选在要测试的同一侧。单端信号与供电缺少返回路径时默认停下。仅在已独立确认外部回路后才可在互联需求中显式写 `"externalReturn": true`。电源轨电流只在有声明时核对，两端均未声明时不会计算。仍需单独进行整机供电、端子载流、保护、时序、抗扰度和实物复核。

独立测试 `node --test test/contact-matching.test.mjs test/connect.test.mjs` 枚举全部 3 × 3 边集及两端必接集，共 32,768 组，再测 1,200 组不等长或带权矩阵。每组独立列举真实的部分一对一映射，核对可行性、最优代价、全部等价可选边和无解证书。另有 64 针、跨板同网、锁定、错误声明及命令退出码回归。
