# 选端子、核对压接件和防止错插

## 先确定哪一端不能动

返修灌封线束时，先查旧插头的系列、针数、键位和针号视角。板端 J51 必须能接旧插头。再为 J52 选择新板一侧的配套插头。程序按输入针号保留电气映射。选了不同线壳不代表手中的旧线束会自动变成新规格。

新设计有两件事要分别做。用有方向的护壳防反插，用互不兼容的机械键位防止相邻的同针数插头接错座。锁扣用于保持插合，PCB 定位柱用于限制焊接方向，丝印和颜色便于人眼识别。同款插头转动后仍可能插入另一只同款座。

![两端独立选择压接件、节距和针 1 朝向，点击针号追踪铜线](evidence/connector-selection.png)

要核对一整台设备时，打开[多座防呆与误插重放](keying.md)。该页按每只插头的实际可达范围检查 2–64 个板座，能重放一端悬空和两只互换，支持分别锁定每个板座与线壳。下面的 J51、J52 操作适用于转接板生成器。

## 如何区分相邻的同针数插头

两根六芯线分别通向驱动板和主控，电气针数相同。若两只板座都用 A 键，J52 在 PCB 上旋转半圈仍能接纳 A 键插头。先核对已灌封的插头，若它是 A 键，在 J51 选择 BNI A。预览建议只换 J52 为 B 键，线端配相应的 B 键线壳。**换座时要一起考虑线壳，不能只换板端。**

![同款线壳仍可能误插，固定 J51 后只建议换另一端](evidence/keyed-same-key.png)

|系列与适用针数|机械键|板座举例|配套线壳|线端和出处|
|---|---|---|---|---|
|BNI 单排 2、3、6 针|A 本色|`B06B-BNISK-A-1`|`BNIRP-06V-A-S`|[JST BNI 手册](https://www.jst-mfg.com/product/pdf/eng/eBNI.pdf) 第 2–6 页|
|同上|B 绿|`B06B-BNIMK-B-1`|`BNIRP-06V-B-M`|`SBNI-01T-P0.5`|
|同上|C 蓝|`B06B-BNIEK-C-1`|`BNIRP-06V-C-E`|六芯可选保持器 `BNIS-06V`|
|PSI 顶入单排 2、3、4 针|A 浅蓝|`B04B-PSILE-A1`|`PSIP-04V-LE-A`|[JST PSI 手册](https://www.jst-mfg.com/product/pdf/eng/ePSI.pdf) 第 2、3、6 页|
|同上|B 黄|`B04B-PSIY-B1`|`PSIP-04V-Y-B`|`SPSI-001T-M1.1`|
|同上|C 红|`B04B-PSIR-C1`|`PSIP-04V-R-C`|`SPSI-41T-M1.1`|

BNI 按[厂商列举的 AWG 20、22、24](https://www.jst-mfg.com/product/index.php?lang=2&series=703)筛选，绝缘外径 1.3–2.5 mm。PSI 两种压接件分别适配 AWG 22–26、外径 1.3–2.4 mm 与 AWG 16–20、外径 1.7–3.2 mm。BNI 4 针为双排，PSI 6 针没有这里的单排 A/B/C 组合，程序均不提供这些选项。目录中的型号不代表实时库存。

自动修复的推荐器固定 J51。手工新装允许改两端，逐一比较同一系列的有效异键组合，优先更换更少的端子，再优先保留 J51。推荐保留原有方向、AWG、外径和已指定的压接件，找不到匹配项时不提供替换按钮。点击「预览」后才改动当前方案，原工程和已灌封的线束不会被改写。不同系列之间没有经过厂家明确验证的防互插关系，程序只提示复核。

![保留 J51，预览 BNI A/B，青色十字圆是非金属化定位孔](evidence/keyed-selected.png)

### 如何核对定位孔

厂商安装图按元件面俯视。下表约定针 1 朝上、向右和向上为正，偏移相对于针 1。框选朝下时，两个偏移分量一起反号。电气孔有镀铜焊环，定位孔无编号、无网络、无铜环。单位为 mm。

|代号|节距|电气孔范围 → 目标|焊盘外径|定位孔范围 → 目标|向右|向上|
|---|---:|---|---:|---|---:|---:|
|`bni-a`、`bni-b`、`bni-c`|3.30|0.75–0.80 → 0.775|1.40|1.70–1.80 → 1.75|2.70|1.40|
|`psi-a`、`psi-b`、`psi-c`|4.00|1.65–1.75 → 1.70|2.40|1.30–1.40 → 1.35|4.50|1.65|
|[`xa-boss`](https://www.jst-mfg.com/product/pdf/eng/eXA-WB.pdf) 第 1、4 页|2.50|0.90–1.00 → 0.95|1.60|1.20–1.30 → 1.25|−1.60|1.60|

`xa-boss` 对应 `B06B-XASK-1-A` 等带柱板端，与不带柱型号使用相同的 `XAP-06V-1` 线壳。程序将这对识别为可互插。`review.json` 的 `locatingPads` 和 `native/locating-holes.json` 保存定位孔实读，电气焊盘仍单独计数。PCB 网表的空针号只能由逐一匹配的无网非金属化圆孔解释。普通缺号、错网或镀铜孔继续报错。

```sh
node bin/boardlink.mjs design sealed --harness H2 --j51 'bni-a:top,awg=22,od=1.6,contact=SBNI-01T-P0.5' --j52 'bni-b:bottom,awg=22,od=1.6,contact=SBNI-01T-P0.5' --trace 28 --out reports/bni-ab
node bin/boardlink.mjs design C02 --j51 'psi-a:bottom,awg=20,od=2.0,contact=SPSI-41T-M1.1' --j52 'psi-c:top,awg=20,od=2.0,contact=SPSI-41T-M1.1' --trace 28 --out reports/psi-ac
node bin/boardlink.mjs design pins --order 4,8,1,3,6,2,7,5 --j51 'xa-boss:bottom,awg=24,od=1.3,contact=SXA-001T-P0.6' --j52 'xa:top,awg=24,od=1.3,contact=SXA-001T-P0.6' --trace 28 --out reports/xa-same
```

|专业版实读|电气焊盘 / 定位孔|结果|
|---|---|---|
|六芯 [BNI A/B 原理图](evidence/keyed-bni-schematic.png) 与 [PCB](evidence/keyed-bni-pcb.png)|12 / [2](evidence/keyed-bni-holes.json)|51 段线、3 个过孔，整机电气冲突 3 → 0|
|四芯 [PSI A/C](evidence/keyed-psi-pcb.png)|8 / [2](evidence/keyed-psi-holes.json)|20 段线、0 个过孔，双板冲突 4 → 0|
|八芯 [XA 带柱与无柱](evidence/keyed-xa-boss-pcb.png)|16 / [1](evidence/keyed-xa-boss-holes.json)|81 段线、7 个过孔，仍提示同款线壳互插|

三块板的两份网表逐针一致，原理图和 PCB 的 DRC 均为 0。键位依据来自厂商图纸，尚未进行样件试插与压接拉力测试。下单前应核对具体后缀、成品孔公差和定位柱装配余量。

## 其他可选单排直插板端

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
