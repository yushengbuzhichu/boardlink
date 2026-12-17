# 选端子、核对压接件和防止错插

## 先确定哪一端不能动

返修灌封线束时，先查旧插头的系列、针数、键位和针号视角。板端 J51 必须能接旧插头。再为 J52 选择新板一侧的配套插头。程序按输入针号保留电气映射。选了不同线壳不代表手中的旧线束会自动变成新规格。

新设计有两件事要分别做。用有方向的护壳防反插，用互不兼容的机械键位防止相邻的同针数插头接错座。锁扣用于保持插合，PCB 定位柱用于限制焊接方向，丝印和颜色便于人眼识别。同款插头转动后仍可能插入另一只同款座。

![两端独立选择压接件、节距和针 1 朝向，点击针号追踪铜线](evidence/connector-selection.png)

## 已支持的单排直插板端

J51 与 J52 共用电气针数，可独立选择系列和方向。以下尺寸均以 mm 计。孔径是手册给出的参考范围和本程序的设计目标。打样前请让板厂按实际插针截面、孔铜和成品孔公差确认，外径是程序选用的圆焊盘尺寸。

|代号和资料|针数|板端 → 配套线端举例|节距|图纸参考孔径 → 设计目标|焊盘外径|
|---|---|---|---:|---|---:|
|`header` / `socket`|2–16|通用排针 / 排母，需核对方针、插入深度和高度|2.54|示例孔径 1.016|1.524|
|[`ph`](https://www.jst-mfg.com/product/pdf/eng/ePH.pdf)|2–16|`B8B-PH-K-S` → `PHR-8`|2.00|0.70–0.80 → 0.75|1.32|
|[`xh`](https://www.jst-mfg.com/product/pdf/eng/eXH.pdf)|2–16|`B8B-XH-A` → `XHP-8`，无定位柱|2.50|两针 1.00 ± 0.05 → 1.00，其他 0.90–1.00 → 0.95|1.60|
|[`xa`](https://www.jst-mfg.com/product/pdf/eng/eXA-WB.pdf)|2–15|`B06B-XASK-1` → `XAP-06V-1`，带锁扣，无定位柱|2.50|0.90–1.00 → 0.95|1.60|
|[`vh`](https://www.jst-mfg.com/product/pdf/eng/eVH.pdf)|2–10|`B6P-VH` → `VHR-6N`|3.96|1.65–1.75 → 1.70|2.40|
|[`mkds`](https://www.phoenixcontact.com/en-pc/products/pcb-terminal-block-mkds-15-6-508-1710726)|2–10、12|`MKDS 1,5/6-5,08`，订货号 `1710726`，导线直接接入|5.08|1.30 → 1.30|2.10|

## 使用方法

1. 在工作台的「EDA 联动」中进入手工出板，或从双板、整机检查进入自动出板。手工模式需按 J51 的 1 至 N 针顺序填写各自要接的 J52 针号，点「重新布线」。
2. 选系列和针 1 朝向。按 PCB 元件面俯视，金环表示针 1，虚线表示预留外形。翻转整个连接器会重新布线，电气针号保持原义。若输入针数不受原系列支持，请手动换系列后重算。
3. 展开「线端压接件」。填写每端采用的 AWG 和绝缘外径，再从交集内选定压接件。若要换线材，可先把压接件改回「待选择」。同一端默认使用同一种线材，混装线径请逐芯另核。未填全时保持待确认。螺钉端子另核对剥线、线径、扭矩和进线空间。
4. 生成并用专业版复核，下载后解压整个工程包。`connectors.csv` 给出板端、线壳、所选压接件和数量、线材尺寸、孔径及厂家链接。`pin-map.csv` 给出逐线连接。`review.json` 中的 `mating` 单列错座风险，`native/connector-pads.json` 保存专业版实际读取的数据，单位为 mil。`--draft` 只检查落盘文件，退出码 3。

```sh
node bin/boardlink.mjs connectors 6
node bin/boardlink.mjs connectors 8 --json
node bin/boardlink.mjs design pins --order 4,8,1,3,6,2,7,5 --j51 'ph:top,awg=24,od=1.2,contact=SPH-002T-P0.5S' --j52 'xh:bottom,awg=24,od=1.3,contact=SXH-001T-P0.6' --trace 28 --out reports/connector-ph-xh
node bin/boardlink.mjs design sealed --harness H2 --j51 'xa:top,awg=24,od=1.2,contact=SXA-001T-P0.6' --j52 'vh:bottom,awg=22,od=1.8,contact=SVH-21T-P1.1' --trace 24 --out reports/connector-xa-vh
node scripts/verify-connectors.mjs
```

以上示例适用 PowerShell 或 POSIX shell。使用 Windows cmd 时把带逗号参数外的单引号换成双引号。输出目录须为新目录。

## 验收与边界

八芯 PH → XH 样例有 80 段铜线、8 个过孔。原理图与 PCB 双 DRC 均为 0。16 个实际焊盘的坐标、钻径、铜盘两轴与设计值最大绝对偏差约 0.04942 mil。打开 [PCB](evidence/connector-ph-xh-pcb.png)、[原理图](evidence/connector-ph-xh-schematic.png) 和[独立读数](evidence/connector-ph-xh-pads.json)复核。六芯 XA → VH 样例有 51 段线、3 个过孔，保留旧针序后整机电气冲突从 3 项降至 0，待确认 0 项。样例中的线端用来演示配套选型，未对实物旧插头做鉴定。

[布线与工艺检查](routing.md)使用原创简化符号和尺寸规划封装。外形预留不包含插拔行程、线缆弯曲、卡扣操作、干涉和公差叠加。线规、外径落在压接件范围内也不能证明载流、耐压、压接拉力、温升或可靠性合格。

可插拔螺钉端子如需分组编码，可进一步查 [MSTBV 2,5/6-G-5,08](https://www.phoenixcontact.com/us/products/1758050/pdf)、[MSTB 配套插头](https://www.phoenixcontact.com/en-gb/products/pcb-plug-mstb-25-6-st-508-1757051) 与 [CP-MSTB 编码件](https://www.phoenixcontact.com/en-us/products/coding-element-cp-mstb-1734634)。这组仍需按实际槽位和配对图复核，尚未进入生成器。
