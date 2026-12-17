# 三站温度采集 · Field 485

一条 12 V 主干沿设备穿过两处测温点。控制柜有主站，每个测温点使用本地 5 V 电源、独立 MCU 和半双工收发器。中间站需要把电源、公共参考地和差分线继续引向下一站。末站只接入线。下面是三套原创的嘉立创 EDA 专业版目录工程，保留了原理图、元件库、布线 PCB 和装配清单。

在[三站干线检查与返工](rs485.md)里，这三份原理图分别映射到 CTRL、LINE、END。可把三站接成同一条 50 m 干线，复核极性、实际绞对、终端、回流和测阻表。

|站点与原生索引|接口与终端|器件|电气焊盘|走线段|过孔|专业版画布|
|---|---|---:|---:|---:|---:|---|
|[主站](../examples/stations/eda/master/BL-field-master.eprj3)|J0 电源、J2 出线、R3|30|113|222|10|[原理图](../examples/stations/evidence/master-schematic.png) · [PCB](../examples/stations/evidence/master-pcb.png)|
|[中间站](../examples/stations/eda/relay/BL-field-relay.eprj3)|J1 进线、J2 出线，无 R3|29|115|213|6|[原理图](../examples/stations/evidence/relay-schematic.png) · [PCB](../examples/stations/evidence/relay-pcb.png)|
|[末站](../examples/stations/eda/end/BL-field-end.eprj3)|J1 进线、R3|29|111|196|3|[原理图](../examples/stations/evidence/end-schematic.png) · [PCB](../examples/stations/evidence/end-pcb.png)|

下载整个仓库并保留索引旁的 `sch`、`pcb` 目录。在专业版打开本地副本，放大到 U2、J1、J2 观察网络。源代码里的 `relay` 表示干线经过的中间站。两接口间由铜线直通，没有有源中继、隔离或信号再生。

![中间采集站原理图，包括电源、收发器、主控、传感和扩展接口](../examples/stations/evidence/relay-schematic.png)

![中间站的双层布线、两个异键板座、四个固定孔与器件轮廓](../examples/stations/evidence/relay-pcb.png)

## 从零生成与原生回读

在仓库根目录运行下列命令。每次使用新目录。第一条只生成与本地复查，第二条再调用已打开的嘉立创 EDA 专业版。第三条对仓库中的三份原件制作独立副本并重读。可加 `--station master`、`--station relay` 或 `--station end` 只运行一站。

```sh
node scripts/build-stations.mjs --out reports/field-offline
node scripts/build-stations.mjs --native --out reports/field-built
node scripts/build-stations.mjs --native --read examples/stations --out reports/field-reread
node scripts/verify-through-route.mjs
```

- 生成时写入 `eda` 和 `design`。每块板附记录器件位置、型号、封装和针数的 BOM。每次工程有独立 ID 和时间，比较连接、布线几何和读回结果。工程二进制摘要仅用于核对**同一份原件**在读取前后没有改变。
- 实读时另存 `netlists`、`evidence`、`summary.json`。客户端工作副本在 `copies`。公开示例只保留原创源工程、设计、简化网表、几何和核对证据，未收录客户端缓存或个人目录。
- 三份[实读凭证](../examples/stations/evidence/)分别保存原件 SHA-256、格式校验、会话关闭、两项 DRC、焊盘及选中走法。程序会比对**原理图和 PCB 两侧的型号、封装、位号、针号与网络**。每个焊盘还要匹配坐标、铜环、孔径、层号与金属化状态。对直读接口中的显示舍入，坐标与直径允许小于 0.11 mil 的差值。四个独立安装孔和端子定位孔分开复核。
- 归档批次的专业版为 4.1.128。3 块板共 88 个器件、339 个电气焊盘、4 个端子定位孔、12 个安装孔。原理图与 PCB 各跑 3 次 DRC，返回记录数均为零。文档格式检查中保留客户端返回的参考信息，未将单独文件的引用提示当成跨文档复核。

## 线束和板内连接

每段六芯线均从 B 键出线接至下一站的 A 键进线。J1 为 B06B-BNISK-A-1，J2 为 B06B-BNIMK-B-1，使用相应的配对线壳，针号按板座数字核对。键位可区分同一板上的进、出端，仍需核对同类插头跨站误插。外形、线壳及定位孔依据见[端子库说明](connectors.md)。

|接点|网络|用途|
|---|---|---|
|1、2|BUS12|主干正线，两芯并联，任一芯断开后剩余一芯须单独验流|
|3|D1_POS|本设计定义的逻辑高正端，连接 U2.6|
|4|D0_NEG|互补端，连接 U2.7。两根信号芯应属于同一双绞对|
|5、6|GND|公共参考地和直流回流，线阻与接触电阻决定分流|

- U2 采用 [TI SN65HVD3082E，数据手册第 5 和 8 节](https://www.ti.com/lit/ds/symlink/sn65hvd3082e.pdf)。U2.1 到 MCU RXD，U2.4 接 TXD，低有效接收使能与高有效发送使能共同接 DIR，R2 下拉，复位时优先接收。以驱动真值表核对 U2.6 与 U2.7 极性，不能仅凭另一厂商标的 A/B 字母判定同向。
- 按 [TI RS-485 设计指南第 6 节](https://www.ti.com/lit/an/slla272d/slla272d.pdf)，本案例选用标称 120 Ω 的双绞线和两个 120 Ω 的并联终端。R3 只跨接在主站及末站，断电无其他负载的理想终端并联值是 60 Ω。两个终端即使数量正确，位置错在中间站也会改变传输条件。实际阻值受导线、收发器、偏置和仪表影响。
- [ATmega328P 28 针 PDIP 引脚表](https://docs.arduino.cc/resources/datasheets/Atmel-42735-8-bit-AVR-Microcontroller-ATmega328-328P_Datasheet.pdf#page=14)对应 U1。晶振接 9、10 脚，AVCC 经磁珠和电容滤波，21 脚 AREF 去耦。J3 为六针 ISP，J4 预留模拟输入，J5 引出 SDA、SCL，J6 引出数字 IO。按 [ADI TMP36 的 TO-92 引脚图](https://www.analog.com/media/en/technical-documentation/data-sheets/TMP35_36_37.pdf)将模拟输出送到 U1.23 的 ADC0。示例采用整形引脚，装配方向要按底视图和实际封装确认。
- 每站的 F1、D1 串在本板降压输入支路，U3 采用 [RECOM R-78E5.0-0.5](https://recom-power.com/pdf/Innoline/R-78E-0.5.pdf)，1、2、3 脚依次是输入、公共地、输出。额定输入范围 7–28 V，输出 5 V、0.5 A，使用时还要计入串联压降、温度降额和启动需求。该支路的 PTC 无法代替主干电源侧保护。

## 多端布线怎么检查

三站采用适配板上器件的固定布局模板，优先保留差分主干，其他网络按已连通的树搜索下一段路径。两层栅格的邻接包含水平、垂直、45° 和换层。给拐弯、过孔与靠近异网的路线增加代价。针脚和导线可以有多个分支，不能用一对一转接板的判断来核查。

同一布局复算四种顺序，在总长度、供电线长度、过孔、关键网过孔和线段数之间取舍。三块板按基准顺序合计 30 个过孔，选中方案共 19 个。代价只用于这组候选的排序，未证明全局最优，也未计算阻抗。最小异网铜距约 13.50 mil。几何复查按整段圆头导线与通孔计算间距，焊盘或过孔才允许跨层连接，额外检查无铜环孔、器件外形、安装工具空间与悬空线端。

独立重放使用固定种子 485 生成 100 块三连接器板。另一个检查器沿两层栅格逐点遍历 600 个网络、1800 个焊盘，复核各端点和孤立分支。参见[布线器](../src/through-route.mjs)、[连续几何复核](../src/through-audit.mjs)、[工程记录复核](../src/station-audit.mjs)和[独立逐点遍历](../scripts/verify-through-route.mjs)。

## 使用边界

这些板用于验证复杂多板工程的导入、识别和装配检查。器件型号按手册选取，封装和符号为本项目自绘。未打样、未装配、未测温或联机通讯。电气类型、保护参数、误接耐受、整机降额、外壳与焊接空间、接地与屏蔽、共模范围、ESD、EMC、传输波形和机械配合均需另行复核。图中保护只作用于本地支路。示例布局未做连续地平面与受控阻抗设计。文件一致和 DRC 通过不能作为量产或上电许可。
